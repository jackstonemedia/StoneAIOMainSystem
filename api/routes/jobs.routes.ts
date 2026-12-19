/**
 * Background-job visibility + retry (Unified Slice H).
 * Mounted at /api/jobs behind resolveWorkspace. Workspace-scoped:
 * another workspace's run/recipient is a 404, never a leak or a retry.
 * Enrollment retry already lives at
 * POST /api/email-marketing/automations/:id/enrollments/:id/retry —
 * status here points at it rather than duplicating it.
 */
import { Router, type Request, type Response, type NextFunction } from 'express';
import {
  getJobsStatus,
  retryWorkflowRun,
  retryCampaignRecipient,
} from '../services/jobs-status.service.js';

const router = Router();

function wrap(fn: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };
}

router.get('/status', wrap(async (req, res) => {
  const limit = parseInt(String(req.query.limit ?? '20'), 10) || 20;
  res.json(await getJobsStatus(req.workspaceId!, limit));
}));

router.post('/workflow-runs/:runId/retry', wrap(async (req, res) => {
  try {
    const result = await retryWorkflowRun(req.workspaceId!, req.params.runId, (req as any).userId);
    if (!result) {
      res.status(404).json({ error: 'Workflow run not found' });
      return;
    }
    res.json(result);
  } catch (e: any) {
    if (e?.status === 409) {
      res.status(409).json({ error: e.message });
      return;
    }
    throw e;
  }
}));

router.post('/campaign-recipients/:recipientId/retry', wrap(async (req, res) => {
  try {
    const result = await retryCampaignRecipient(req.workspaceId!, req.params.recipientId);
    if (!result) {
      res.status(404).json({ error: 'Campaign recipient not found' });
      return;
    }
    res.json(result);
  } catch (e: any) {
    if (e?.status === 409) {
      res.status(409).json({ error: e.message });
      return;
    }
    throw e;
  }
}));

export default router;
