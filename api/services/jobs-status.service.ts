/**
 * Background-job visibility (Unified Slice H).
 *
 * One workspace-scoped read over the failure state that already persists
 * in the DB — workflow runs, email-automation enrollments, campaign
 * recipients, Assistant scheduled-task runs — plus honest queue mode.
 * No new infra: retries reuse the existing enrollment retry, the
 * workflow queue, and the campaign send path (same call the campaign
 * resume path makes per recipient).
 */

import { db } from '../../infrastructure/database/client.js';
import { env } from '../../infrastructure/config/env.js';

const FAILED_RUN_STATUSES = ['FAILED', 'failed', 'error'];

export async function getJobsStatus(workspaceId: string, limit = 20) {
  const take = Math.min(Math.max(limit, 1), 50);
  const [failedWorkflowRuns, erroredEnrollments, failedRecipients, failedScheduledRuns, counts] =
    await Promise.all([
      db.workflowRun.findMany({
        where: { workspaceId, status: { in: FAILED_RUN_STATUSES } },
        orderBy: { startedAt: 'desc' },
        take,
        select: {
          id: true, workflowId: true, status: true, errorMessage: true,
          startedAt: true, finishedAt: true,
          workflow: { select: { name: true } },
        },
      }),
      db.automationEnrollment.findMany({
        where: { workspaceId, lastError: { not: null }, exitedAt: null },
        orderBy: { enrolledAt: 'desc' },
        take,
        select: {
          id: true, automationId: true, contactId: true, lastError: true,
          attempts: true, resumeAt: true, enrolledAt: true,
          automation: { select: { name: true } },
        },
      }),
      db.campaignRecipient.findMany({
        where: {
          status: { startsWith: 'FAILED' },
          campaign: { workspaceId },
        },
        orderBy: { id: 'desc' },
        take,
        select: {
          id: true, campaignId: true, contactId: true, status: true,
          campaign: { select: { name: true } },
        },
      }),
      db.assistantTaskRun.findMany({
        where: { workspaceId, status: 'failed' },
        orderBy: { startedAt: 'desc' },
        take,
        select: {
          id: true, taskId: true, status: true, error: true,
          startedAt: true, completedAt: true,
          task: { select: { title: true } },
        },
      }),
      Promise.all([
        db.workflowRun.count({ where: { workspaceId, status: { in: FAILED_RUN_STATUSES } } }),
        db.automationEnrollment.count({
          where: { workspaceId, lastError: { not: null }, exitedAt: null },
        }),
        db.campaignRecipient.count({
          where: { status: { startsWith: 'FAILED' }, campaign: { workspaceId } },
        }),
        db.assistantTaskRun.count({ where: { workspaceId, status: 'failed' } }),
        db.automationEnrollment.count({ where: { workspaceId, exitedAt: null } }),
        db.workflowRun.count({ where: { workspaceId, status: { in: ['RUNNING', 'running', 'WAITING', 'waiting'] } } }),
      ]),
    ]);

  const [failedRuns, errored, failedRecips, failedSched, activeEnrollments, runningRuns] = counts;
  return {
    // Honest queue mode: without Redis, BullMQ queues are in-memory /
    // in-process and queued jobs do not survive a restart (DB-derived
    // resumers re-derive waits; see Software Map). Never claim otherwise.
    queueMode: env.REDIS_URL ? 'redis' : 'in-process-fallback',
    counts: {
      failedWorkflowRuns: failedRuns,
      erroredEnrollments: errored,
      failedCampaignRecipients: failedRecips,
      failedScheduledTaskRuns: failedSched,
      activeEnrollments,
      runningOrWaitingWorkflowRuns: runningRuns,
    },
    healthy: failedRuns + errored + failedRecips + failedSched === 0,
    failedWorkflowRuns: failedWorkflowRuns.map((r) => ({
      id: r.id, workflowId: r.workflowId, workflowName: r.workflow?.name ?? null,
      status: r.status, error: r.errorMessage, startedAt: r.startedAt, finishedAt: r.finishedAt,
      retryable: true,
    })),
    erroredEnrollments: erroredEnrollments.map((e) => ({
      id: e.id, automationId: e.automationId, automationName: e.automation?.name ?? null,
      contactId: e.contactId, error: e.lastError, attempts: e.attempts,
      resumeAt: e.resumeAt, enrolledAt: e.enrolledAt, retryable: true,
    })),
    failedCampaignRecipients: failedRecipients.map((r) => ({
      id: r.id, campaignId: r.campaignId, campaignName: r.campaign?.name ?? null,
      contactId: r.contactId, status: r.status, retryable: true,
    })),
    failedScheduledTaskRuns: failedScheduledRuns.map((r) => ({
      id: r.id, taskId: r.taskId, taskTitle: r.task?.title ?? null,
      status: r.status, error: r.error, startedAt: r.startedAt, completedAt: r.completedAt,
      // Scheduled tasks re-run on their next cron tick; no manual retry
      // endpoint exists, so do not pretend one does.
      retryable: false,
    })),
  };
}

/** Re-enqueue a failed workflow run with its original trigger data. */
export async function retryWorkflowRun(workspaceId: string, runId: string, userId?: string) {
  const run = await db.workflowRun.findFirst({ where: { id: runId, workspaceId } });
  if (!run) return null;
  if (!FAILED_RUN_STATUSES.includes(run.status)) {
    throw Object.assign(new Error(`Workflow run is ${run.status}, not failed — nothing to retry.`), { status: 409 });
  }
  let triggerData: Record<string, unknown> = {};
  try {
    triggerData = run.triggerData ? JSON.parse(run.triggerData) : {};
  } catch {
    triggerData = {};
  }
  const { queueService } = await import('./workflow-engine/queue.service.js');
  const result = await queueService.enqueue({
    workspaceId,
    workflowId: run.workflowId,
    triggerData: { ...triggerData, retriedFromRunId: run.id },
    mode: 'manual',
    userId,
  });
  return { retriedFromRunId: run.id, runId: result.runId, status: result.status };
}

/** Re-send one failed campaign recipient through the normal send path. */
export async function retryCampaignRecipient(workspaceId: string, recipientId: string) {
  const recipient = await db.campaignRecipient.findFirst({
    where: { id: recipientId, campaign: { workspaceId } },
    select: { id: true, campaignId: true, contactId: true, status: true },
  });
  if (!recipient) return null;
  if (!recipient.status.startsWith('FAILED')) {
    throw Object.assign(
      new Error(`Recipient is ${recipient.status}, not failed — refusing to re-send.`),
      { status: 409 },
    );
  }
  await db.campaignRecipient.update({
    where: { id: recipient.id },
    data: { status: 'PENDING' },
  });
  const { processEmailSendJobDirectly } = await import(
    './email-marketing/email-send-worker.service.js'
  );
  const result = await processEmailSendJobDirectly({
    workspaceId,
    campaignId: recipient.campaignId,
    campaignRecipientId: recipient.id,
    contactId: recipient.contactId,
    type: 'CAMPAIGN',
  });
  const after = await db.campaignRecipient.findFirst({
    where: { id: recipient.id },
    select: { status: true },
  });
  return { recipientId: recipient.id, ok: result.ok, status: after?.status ?? null, error: result.error ?? null };
}
