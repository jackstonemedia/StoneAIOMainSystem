/**
 * Parked-surface gate (Unified Slice G, roadmap A2).
 *
 * Customer landing pages + funnels are parked for launch (Lead Capture
 * Kit instead — Jack's decision: customer links must not show Stone
 * AIO). The builders, public pages, APIs, and data stay in place so
 * un-parking is one flag flip, but while parked the APIs answer 410
 * Gone — the same honest pattern as the SMS/Outlook/Meta channel
 * gates in server.ts — instead of staying silently URL-reachable.
 */
import type { NextFunction, Request, Response } from 'express';

export function parkedGate(enabled: boolean, label: string) {
  return (_req: Request, res: Response, next: NextFunction) => {
    if (enabled) return next();
    return res.status(410).json({ error: `${label} — not available at launch.` });
  };
}
