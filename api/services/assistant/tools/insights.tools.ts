/**
 * Insight read tools — Stone AIO Assistant (Unified Slice H).
 * Timeline / documents / suppression / slot availability / automation
 * status. All read-only, all workspace-scoped: an id from another
 * workspace resolves as not-found, never as data.
 */

import { db } from '../../../../infrastructure/database/client.js';
import { getContactTimeline } from '../../crm-timeline.service.js';
import type { ToolDefinition } from './types.js';

const clampLimit = (v: unknown, def = 20, max = 50) =>
  Math.min(Math.max(typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : def, 1), max);

export const insightsTools: ToolDefinition[] = [
  {
    name: 'get_contact_timeline',
    description: 'Recent timeline activity for a contact (emails, tasks, deals, appointments, notes, documents, enrollments). Use to answer "what happened with this contact lately?"',
    risk: 'read',
    minimumRole: 'member',
    parameters: {
      type: 'object',
      properties: {
        contactId: { type: 'string', description: 'Contact ID.' },
        limit: { type: 'number', description: 'Max items (default 20, max 50).' },
      },
      required: ['contactId'],
    },
    execute: async (args: { contactId: string; limit?: number }, ctx) => {
      const page = await getContactTimeline(args.contactId, ctx.workspaceId, {
        limit: clampLimit(args.limit),
      });
      if (!page) throw new Error(`Contact ${args.contactId} not found in workspace.`);
      const items = page.items.map((i) => ({
        kind: i.kind,
        title: i.title,
        body: i.body,
        occurredAt: i.occurredAt,
        source: i.source,
      }));
      return { contactId: args.contactId, items, total: items.length };
    },
  },
  {
    name: 'list_documents',
    description: 'List CRM documents in the workspace, optionally for one contact/company/deal. Returns titles and a short content preview, not full bodies.',
    risk: 'read',
    minimumRole: 'member',
    parameters: {
      type: 'object',
      properties: {
        contactId: { type: 'string', description: 'Optional contact ID filter.' },
        companyId: { type: 'string', description: 'Optional company ID filter.' },
        dealId: { type: 'string', description: 'Optional deal ID filter.' },
        limit: { type: 'number', description: 'Max documents (default 20, max 50).' },
      },
    },
    execute: async (
      args: { contactId?: string; companyId?: string; dealId?: string; limit?: number },
      ctx,
    ) => {
      const docs = await db.crmDocument.findMany({
        where: {
          workspaceId: ctx.workspaceId,
          ...(args.contactId ? { contactId: args.contactId } : {}),
          ...(args.companyId ? { companyId: args.companyId } : {}),
          ...(args.dealId ? { dealId: args.dealId } : {}),
        },
        orderBy: { updatedAt: 'desc' },
        take: clampLimit(args.limit),
        select: {
          id: true, title: true, content: true, contactId: true,
          companyId: true, dealId: true, createdAt: true, updatedAt: true,
        },
      });
      return {
        documents: docs.map((d) => ({
          id: d.id,
          title: d.title,
          preview: (d.content ?? '').slice(0, 280),
          contactId: d.contactId,
          companyId: d.companyId,
          dealId: d.dealId,
          updatedAt: d.updatedAt,
        })),
        total: docs.length,
      };
    },
  },
  {
    name: 'check_suppression',
    description: 'Check whether an email address (or a contact) is suppressed / do-not-contact in this workspace before suggesting outreach. Reports suppression-list entry and contact DND state.',
    risk: 'read',
    minimumRole: 'member',
    parameters: {
      type: 'object',
      properties: {
        email: { type: 'string', description: 'Email address to check.' },
        contactId: { type: 'string', description: 'Contact ID to check (uses the contact email + DND flag).' },
      },
    },
    execute: async (args: { email?: string; contactId?: string }, ctx) => {
      let email = args.email?.trim().toLowerCase() || null;
      let contact: { id: string; email: string | null; dndEnabled: boolean } | null = null;
      if (args.contactId) {
        contact = await db.contact.findFirst({
          where: { id: args.contactId, workspaceId: ctx.workspaceId },
          select: { id: true, email: true, dndEnabled: true },
        });
        if (!contact) throw new Error(`Contact ${args.contactId} not found in workspace.`);
        email = email ?? contact.email?.trim().toLowerCase() ?? null;
      }
      if (!email && !contact) throw new Error('Provide an email or a contactId to check.');
      const entry = email
        ? await db.suppressionEntry.findFirst({
            where: { workspaceId: ctx.workspaceId, email },
            select: { email: true, reason: true, createdAt: true },
          })
        : null;
      const dnd = contact?.dndEnabled ?? false;
      return {
        email,
        suppressed: Boolean(entry),
        suppressionReason: entry?.reason ?? null,
        suppressedAt: entry?.createdAt ?? null,
        contactId: contact?.id ?? null,
        dndEnabled: dnd,
        safeToEmail: !entry && !dnd,
      };
    },
  },
  {
    name: 'check_slot_availability',
    description: 'Check whether a proposed appointment slot is free in the workspace calendar, and list any conflicting appointments. Read-only — does not book.',
    risk: 'read',
    minimumRole: 'member',
    parameters: {
      type: 'object',
      properties: {
        startTime: { type: 'string', description: 'ISO start time.' },
        endTime: { type: 'string', description: 'ISO end time.' },
      },
      required: ['startTime', 'endTime'],
    },
    execute: async (args: { startTime: string; endTime: string }, ctx) => {
      const start = new Date(args.startTime);
      const end = new Date(args.endTime);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
        throw new Error('startTime/endTime must be valid ISO times with end after start.');
      }
      const conflicts = await db.appointment.findMany({
        where: {
          workspaceId: ctx.workspaceId,
          status: { notIn: ['cancelled', 'canceled'] },
          startTime: { lt: end },
          endTime: { gt: start },
        },
        orderBy: { startTime: 'asc' },
        take: 20,
        select: { id: true, title: true, startTime: true, endTime: true, status: true },
      });
      return {
        startTime: start.toISOString(),
        endTime: end.toISOString(),
        available: conflicts.length === 0,
        conflicts,
      };
    },
  },
  {
    name: 'list_automations',
    description: 'List email automations in the workspace with status, trigger, and enrollment counts (active/completed/errored).',
    risk: 'read',
    minimumRole: 'member',
    parameters: {
      type: 'object',
      properties: {
        status: { type: 'string', description: 'Optional status filter (e.g. active, paused, draft).' },
      },
    },
    execute: async (args: { status?: string }, ctx) => {
      const status = args.status?.toUpperCase();
      const validStatus = ['DRAFT', 'ACTIVE', 'PAUSED', 'ARCHIVED'].includes(status ?? '')
        ? (status as 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'ARCHIVED')
        : undefined;
      const automations = await db.automation.findMany({
        where: {
          workspaceId: ctx.workspaceId,
          ...(validStatus ? { status: validStatus } : {}),
        },
        orderBy: { updatedAt: 'desc' },
        take: 50,
        include: { _count: { select: { enrollments: true } } },
      });
      const errored = await db.automationEnrollment.groupBy({
        by: ['automationId'],
        where: {
          workspaceId: ctx.workspaceId,
          automationId: { in: automations.map((a) => a.id) },
          lastError: { not: null },
          exitedAt: null,
        },
        _count: { _all: true },
      });
      const erroredById = new Map(errored.map((e) => [e.automationId, e._count._all]));
      return {
        automations: automations.map((a) => ({
          id: a.id,
          name: a.name,
          status: a.status,
          triggerType: a.triggerType,
          enrollments: a._count.enrollments,
          erroredEnrollments: erroredById.get(a.id) ?? 0,
          updatedAt: a.updatedAt,
        })),
        total: automations.length,
      };
    },
  },
  {
    name: 'get_automation_run_status',
    description: 'Recent run status across email automations and workflows: failed/errored enrollments and workflow runs with their errors, plus counts. Use to answer "did my automations run / what failed?"',
    risk: 'read',
    minimumRole: 'member',
    parameters: {
      type: 'object',
      properties: {
        automationId: { type: 'string', description: 'Optional email-automation ID to scope enrollment status.' },
        workflowId: { type: 'string', description: 'Optional workflow ID to scope run status.' },
        limit: { type: 'number', description: 'Max failures per system (default 20, max 50).' },
      },
    },
    execute: async (args: { automationId?: string; workflowId?: string; limit?: number }, ctx) => {
      const limit = clampLimit(args.limit);
      if (args.automationId) {
        const automation = await db.automation.findFirst({
          where: { id: args.automationId, workspaceId: ctx.workspaceId },
          select: { id: true },
        });
        if (!automation) throw new Error(`Automation ${args.automationId} not found in workspace.`);
      }
      if (args.workflowId) {
        const workflow = await db.workflow.findFirst({
          where: { id: args.workflowId, workspaceId: ctx.workspaceId },
          select: { id: true },
        });
        if (!workflow) throw new Error(`Workflow ${args.workflowId} not found in workspace.`);
      }
      const [erroredEnrollments, failedRuns, activeEnrollments, recentRuns] = await Promise.all([
        db.automationEnrollment.findMany({
          where: {
            workspaceId: ctx.workspaceId,
            ...(args.automationId ? { automationId: args.automationId } : {}),
            lastError: { not: null },
            exitedAt: null,
          },
          orderBy: { enrolledAt: 'desc' },
          take: limit,
          select: {
            id: true, automationId: true, contactId: true,
            lastError: true, attempts: true, resumeAt: true, enrolledAt: true,
          },
        }),
        db.workflowRun.findMany({
          where: {
            workspaceId: ctx.workspaceId,
            ...(args.workflowId ? { workflowId: args.workflowId } : {}),
            status: { in: ['FAILED', 'failed', 'error'] },
          },
          orderBy: { startedAt: 'desc' },
          take: limit,
          select: {
            id: true, workflowId: true, status: true,
            errorMessage: true, startedAt: true, finishedAt: true,
          },
        }),
        db.automationEnrollment.count({
          where: {
            workspaceId: ctx.workspaceId,
            ...(args.automationId ? { automationId: args.automationId } : {}),
            exitedAt: null,
          },
        }),
        db.workflowRun.count({
          where: {
            workspaceId: ctx.workspaceId,
            ...(args.workflowId ? { workflowId: args.workflowId } : {}),
            startedAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
          },
        }),
      ]);
      return {
        activeEnrollments,
        workflowRunsLast7Days: recentRuns,
        erroredEnrollments,
        failedWorkflowRuns: failedRuns,
        healthy: erroredEnrollments.length === 0 && failedRuns.length === 0,
      };
    },
  },
];
