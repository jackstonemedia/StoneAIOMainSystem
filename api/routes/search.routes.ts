/**
 * Global search — GET /api/search?q=&limit=
 * Mounted after resolveWorkspace in server.ts, so req.workspaceId is the
 * authenticated member's workspace; the service scopes every query to it.
 */
import { Router } from 'express';
import { searchWorkspace } from '../services/search.service.js';

const router = Router();

router.get('/', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const out = await searchWorkspace(req.workspaceId, q, req.query.limit);
    res.json(out);
  } catch (err: any) {
    console.error('[Search] error:', err);
    res.status(500).json({ error: 'Search failed' });
  }
});

export default router;
