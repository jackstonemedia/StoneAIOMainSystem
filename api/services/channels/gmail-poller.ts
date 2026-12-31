import { db } from '../../../infrastructure/database/client.js';
import { fetchGmailHistory, resetStaleGmailSyncClaims } from './gmail.service.js';

// Overlap guard: a boot run + a cron tick (or a slow backfill chunk
// outliving the 2-min interval) must never poll concurrently in this
// process. Cross-process overlap (deploy rollover) is covered by the
// per-connection sync claim + externalId dedupe.
let pollInFlight = false;

/**
 * Polls all active Gmail connections for new messages. Called by cron
 * every 2 minutes and once shortly after server boot (server.ts), so
 * a deploy immediately unsticks/imports instead of waiting for the
 * next tick. Returns true if this call ran, false if it skipped
 * because a poll was already in flight.
 */
export async function pollAllGmailAccounts(): Promise<boolean> {
  if (pollInFlight) {
    console.log('[Gmail Poller] Skipped — previous poll still running');
    return false;
  }
  pollInFlight = true;
  try {
    // A backfill killed by the last deploy must not block this run.
    await resetStaleGmailSyncClaims().catch(err =>
      console.error('[Gmail Poller] Stale-claim reset failed (continuing):', err));

    const connections = await db.channelConnection.findMany({
      where: { provider: 'gmail', isActive: true },
    });
    if (connections.length > 0) {
      console.log(`[Gmail Poller] Polling ${connections.length} Gmail connection(s)`);
    }

    for (const conn of connections) {
      try {
        const summary = await fetchGmailHistory(conn.id);
        if (summary.imported > 0 || summary.backfilled || summary.moreAvailable || summary.syncing) {
          console.log(
            `[Gmail Poller] connection ${conn.id}: imported ${summary.imported}` +
            `${summary.backfilled ? ' (backfill chunk)' : ''}` +
            `${summary.moreAvailable ? ' — more mail available, next poll continues' : ''}` +
            `${summary.syncing ? ' — backfill already syncing, live poll proceeded' : ''}`,
          );
        }
      } catch (err) {
        // Per-connection failure never stops the loop.
        console.error(`[Gmail Poller] Error for connection ${conn.id}:`, err);
      }
      // M5 (Gmail-only): bounce DSNs arrive as ordinary mail — scan for
      // them on the same cadence. Never breaks reply polling above.
      try {
        const { scanBounceNotifications } = await import('../email-marketing/gmail-bounce.service.js');
        await scanBounceNotifications(conn.id);
      } catch (err) {
        console.error(`[Gmail Poller] Bounce scan error for connection ${conn.id}:`, err);
      }
    }
    return true;
  } finally {
    pollInFlight = false;
  }
}
