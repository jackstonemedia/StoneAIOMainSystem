import { Router } from 'express';
import twilio from 'twilio';
import { db } from '../../infrastructure/database/client.js';
import { encryptJson, decryptJson } from '../services/channels/encryption.js';
import { getGmailAuthUrl, exchangeGmailCode, gmailConfigured, backfillGmailInbox, fetchGmailHistory } from '../services/channels/gmail.service.js';
import { getOutlookAuthUrl, exchangeOutlookCode, createOutlookSubscription } from '../services/channels/outlook.service.js';
import { signOAuthState, verifyOAuthState } from '../services/channels/oauth-state.js';
import { subscribeToWorkspace } from '../services/channels/realtime.service.js';

const router = Router();

// ── List all channel connections for the workspace ────────────────────────────
router.get('/connections', async (req, res) => {
  try {
    const connections = await db.channelConnection.findMany({
      where: { workspaceId: req.workspaceId },
      select: {
        id: true, userId: true, provider: true, label: true, email: true,
        twilioPhoneNumber: true, isActive: true, createdAt: true,
        dailySendLimit: true, sentTodayCount: true, status: true,
        lastSentAt: true, lastResetAt: true, consecutiveBounces: true,
        minDelaySeconds: true, maxDelaySeconds: true, warmupDay: true,
        signature: true, autoReply: true, autoReplyText: true,
        archiveOnReply: true, quietHoursEnabled: true,
        allowColdInbound: true, filteredColdCount: true, lastFilteredColdAt: true,
        lastPolledAt: true, gmailBackfillCompletedAt: true, gmailBackfillImported: true,
        gmailBackfillMoreAvailable: true,
        gmailSyncStatus: true, gmailSyncError: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json(connections);
  } catch (e) { console.error('[Channels]', e); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
});


// ── Disconnect a channel connection ───────────────────────────────────────────
// SECURITY: Validates BOTH workspaceId AND userId.
// A workspace member cannot delete another member's connection.
router.delete('/connections/:id', async (req, res) => {
  try {
    const conn = await db.channelConnection.findUnique({ where: { id: req.params.id } });
    if (!conn) return res.status(404).json({ error: 'Not found' });
    if (conn.workspaceId !== req.workspaceId) return res.status(403).json({ error: 'Forbidden' });
    if (conn.userId !== req.userId) return res.status(403).json({ error: 'You can only disconnect your own accounts' });
    await db.channelConnection.delete({ where: { id: req.params.id } });
    res.json({ success: true });
  } catch (e) { console.error('[Channels]', e); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
});

// ── Manual Gmail sync (backfill if never done, else poll + rescan) ──────
router.post('/connections/:id/sync', async (req, res) => {
  try {
    const conn = await db.channelConnection.findUnique({ where: { id: req.params.id } });
    if (!conn) return res.status(404).json({ error: 'Not found' });
    if (conn.workspaceId !== req.workspaceId) return res.status(403).json({ error: 'Forbidden' });
    if (conn.userId !== req.userId) return res.status(403).json({ error: 'You can only sync your own accounts' });
    if (conn.provider !== 'gmail') return res.status(400).json({ error: 'Sync is only available for Gmail accounts' });
    // Completed mailbox: fresh rescan of the window. Incomplete
    // (never done, or a cap-continuation chunk remains): continue
    // where the cursor left off, plus live poll.
    const summary = conn.gmailBackfillCompletedAt
      ? await backfillGmailInbox(conn.id, { force: true, resetCursor: true })
      : await fetchGmailHistory(conn.id);
    const updated = await db.channelConnection.findUnique({
      where: { id: conn.id },
      select: { lastPolledAt: true, gmailBackfillCompletedAt: true, gmailBackfillImported: true, gmailBackfillMoreAvailable: true, gmailSyncStatus: true, gmailSyncError: true },
    });
    const { historyId: _historyId, ...publicSummary } = summary;
    res.json({ success: true, ...publicSummary, connection: updated });
  } catch (e: any) {
    console.error('[Gmail sync]', e);
    res.status(500).json({ error: 'Gmail sync failed. Check the connection and try again.', code: 'GMAIL_SYNC_FAILED' });
  }
});

// ── Gmail OAuth — start ───────────────────────────────────────────────────────
router.get('/gmail/connect', (req, res) => {
  if (!gmailConfigured()) {
    return res.status(400).json({
      error: 'Gmail connect is not switched on yet. You can skip this and connect later in Settings.',
      code: 'GMAIL_NOT_CONFIGURED',
    });
  }
  let state: string;
  try {
    // Tier 2 Fix 1: state is HMAC-signed + expiring. An unsigned state can
    // name any workspace — never issue one.
    state = signOAuthState({
      workspaceId: req.workspaceId,
      userId: req.userId!,
      provider: 'gmail',
    });
  } catch (e: any) {
    // Never leak server env instructions to the UI; same honest code the
    // frontend turns into a plain "not switched on yet" message.
    console.error('[Gmail connect] state signing failed:', e?.message);
    return res.status(400).json({
      error: 'Gmail connect is not switched on yet. You can skip this and connect later in Settings.',
      code: 'GMAIL_NOT_CONFIGURED',
    });
  }
  try {
    res.json({ url: getGmailAuthUrl(state) });
  } catch (e: any) {
    console.error('[Gmail connect]', e);
    res.status(500).json({ error: 'Gmail connect could not start. Please try again or connect later in Settings.', code: 'GMAIL_CONNECT_FAILED' });
  }
});

// ── Gmail OAuth — callback ────────────────────────────────────────────────────
router.get('/gmail/callback', async (req, res) => {
  // Every failure lands back in Settings → Integrations with a plain
  // message the UI toasts — never a bare error page the user is stranded on.
  const fail = (msg: string) =>
    res.redirect(`/settings?tab=integrations&error=${encodeURIComponent(msg)}`);
  try {
    const { code, state: rawState, error } = req.query as Record<string, string>;
    if (error) {
      return fail(error === 'access_denied'
        ? 'Gmail connection was cancelled on Google\'s screen. Nothing was connected — you can try again anytime.'
        : 'Google could not complete the Gmail connection. Nothing was connected — please try again.');
    }
    if (!code || !rawState) {
      return fail('That Gmail connection link was incomplete or expired. Nothing was connected — please try Connect Gmail again.');
    }

    // Tier 2 Fix 1: verify signature + expiry + provider BEFORE trusting the
    // workspace id in the state. This callback has no JWT (browser redirect),
    // so the signed state is the only trust anchor. Tampered/expired state
    // → 400, no binding, no token exchange.
    let state;
    try {
      state = verifyOAuthState(rawState);
    } catch {
      return fail('That Gmail connection link was invalid or expired. Nothing was connected — please try Connect Gmail again.');
    }
    if (state.provider !== 'gmail') {
      return fail('That Gmail connection link was invalid or expired. Nothing was connected — please try Connect Gmail again.');
    }

    const { credentials, email } = await exchangeGmailCode(code);

    // Google only returns a refresh token on first consent (prompt=consent
    // usually forces one, but never wipe a stored refresh token with an
    // undefined one on reconnect — that silently breaks later refresh).
    if (!credentials.refresh_token) {
      const existing = await db.channelConnection.findUnique({
        where: { workspaceId_provider_email: { workspaceId: state.workspaceId, provider: 'gmail', email } },
        select: { credentialsJson: true },
      }).catch(() => null);
      if (existing?.credentialsJson) {
        try {
          const prev = decryptJson<{ refresh_token?: string }>(existing.credentialsJson);
          if (prev.refresh_token) credentials.refresh_token = prev.refresh_token;
        } catch { /* unreadable stored creds — store what Google gave us */ }
      }
    }

    const connection = await db.channelConnection.upsert({
      where: {
        workspaceId_provider_email: {
          workspaceId: state.workspaceId,
          provider: 'gmail',
          email,
        },
      },
      update: { credentialsJson: encryptJson(credentials), email, isActive: true, updatedAt: new Date(), status: 'ACTIVE' },
      create: {
        workspaceId: state.workspaceId,
        userId: state.userId,
        provider: 'gmail',
        label: `Gmail (${email})`,
        email,
        credentialsJson: encryptJson(credentials),
        isActive: true,
        status: 'ACTIVE',
      },
    });

    // Populate the inbox now (recent mail backfill) instead of waiting
    // for the next poll; claim-guarded + idempotent if poller races it.
    void backfillGmailInbox(connection.id, { force: true, resetCursor: true }).catch(err =>
      console.error('[Gmail callback] backfill failed (poller will retry):', err));
    res.redirect('/settings?tab=integrations&channel_connected=gmail');
  } catch (e: any) {
    console.error('[Gmail callback]', e);
    const msg = e?.message?.includes('Gmail API has not been used') || e?.cause?.message?.includes('Gmail API has not been used')
      ? 'Gmail API is not enabled in your Google Cloud Project. Please click Enable on the Gmail API page and retry.'
      : (e?.message || 'Failed to connect Gmail. Check server logs.');
    res.redirect(`/settings?tab=integrations&error=${encodeURIComponent(msg)}`);
  }
});

// ── Outlook OAuth — start ─────────────────────────────────────────────────────
router.get('/outlook/connect', (req,res,next)=>{ if(process.env.ENABLE_OUTLOOK!=='true') return res.status(410).json({error:'Outlook is not available at launch. Connect Gmail instead.'}); next(); }, (req, res) => {
  if (!process.env.OUTLOOK_CLIENT_ID) {
    return res.status(400).json({ error: 'Outlook OAuth is not configured on this server.' });
  }
  let state: string;
  try {
    // Tier 2 Fix 1: same signed-state pattern as Gmail (identical hole).
    state = signOAuthState({
      workspaceId: req.workspaceId,
      userId: req.userId!,
      provider: 'outlook',
    });
  } catch (e: any) {
    return res.status(400).json({ error: e?.message ?? 'OAuth state signing is not configured.' });
  }
  res.json({ url: getOutlookAuthUrl(state) });
});

// ── Outlook OAuth — callback ──────────────────────────────────────────────────
router.get('/outlook/callback', (req,res,next)=>{ if(process.env.ENABLE_OUTLOOK!=='true') return res.status(410).json({error:'Outlook is not available at launch.'}); next(); }, async (req, res) => {
  try {
    const { code, state: rawState, error } = req.query as Record<string, string>;
    if (error) return res.status(400).send(`OAuth error: ${error}`);
    if (!code || !rawState) return res.status(400).send('Missing code or state');

    let state;
    try {
      state = verifyOAuthState(rawState);
    } catch (e: any) {
      return res.status(400).send(`Invalid OAuth state: ${e?.message ?? 'verification failed'}`);
    }
    if (state.provider !== 'outlook') {
      return res.status(400).send('Invalid OAuth state: provider mismatch');
    }

    const { credentials, email } = await exchangeOutlookCode(code);

    const conn = await db.channelConnection.upsert({
      where: {
        workspaceId_provider_email: {
          workspaceId: state.workspaceId,
          provider: 'outlook',
          email,
        },
      },
      update: { credentialsJson: encryptJson(credentials), email, isActive: true, updatedAt: new Date(), status: 'ACTIVE' },
      create: {
        workspaceId: state.workspaceId,
        userId: state.userId,
        provider: 'outlook',
        label: `Outlook (${email})`,
        email,
        credentialsJson: encryptJson(credentials),
        isActive: true,
        status: 'ACTIVE',
      },
    });

    // Only create MS push subscription on a real public URL (not localhost)
    const appUrl = process.env.VITE_APP_URL ?? '';
    if (appUrl.startsWith('https://')) {
      await createOutlookSubscription(conn.id).catch(err =>
        console.error('[Outlook] Subscription creation failed (non-fatal):', err)
      );
    }

    res.redirect('/settings?tab=integrations&channel_connected=outlook');
  } catch (e) {
    console.error('[Outlook callback]', e);
    res.status(500).send('Failed to connect Outlook. Check server logs.');
  }
});

// ── SMS / Twilio — connect a user's own Twilio account ───────────────────────
router.post('/sms/connect', (req,res,next)=>{ if(process.env.ENABLE_SMS!=='true') return res.status(410).json({error:'SMS is not available at launch.'}); next(); }, async (req, res) => {
  const { accountSid, authToken, phoneNumber } = req.body ?? {};

  if (!accountSid || !authToken || !phoneNumber) {
    return res.status(400).json({ error: 'accountSid, authToken, and phoneNumber are required.' });
  }

  // Validate the credentials by making a real Twilio API call before storing anything
  try {
    const client = twilio(accountSid, authToken);
    await client.incomingPhoneNumbers.list({ limit: 1 });
  } catch {
    return res.status(400).json({ error: 'Invalid Twilio credentials. Double-check your Account SID and Auth Token.' });
  }

  try {
    const conn = await db.channelConnection.upsert({
      where: {
        workspaceId_provider_email: {
          workspaceId: req.workspaceId,
          provider: 'twilio',
          email: phoneNumber,
        },
      },
      update: {
        credentialsJson: encryptJson({ accountSid, authToken }),
        twilioPhoneNumber: phoneNumber,
        email: phoneNumber,
        label: `SMS (${phoneNumber})`,
        isActive: true,
        status: 'ACTIVE',
        updatedAt: new Date(),
      },
      create: {
        workspaceId: req.workspaceId,
        userId: req.userId!,
        provider: 'twilio',
        label: `SMS (${phoneNumber})`,
        email: phoneNumber,
        twilioPhoneNumber: phoneNumber,
        credentialsJson: encryptJson({ accountSid, authToken }),
        isActive: true,
        status: 'ACTIVE',
      },
    });
    res.json({ success: true, id: conn.id, label: conn.label, phoneNumber: conn.twilioPhoneNumber });
  } catch (e) {
    console.error('[Channels]', e);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
});

// ── Update channel connection settings ─────────────────────────────────────────
router.patch('/connections/:id', async (req, res) => {
  try {
    const conn = await db.channelConnection.findUnique({ where: { id: req.params.id } });
    if (!conn) return res.status(404).json({ error: 'Not found' });
    if (conn.workspaceId !== req.workspaceId) return res.status(403).json({ error: 'Forbidden' });

    // Tranche A fix 12: the route used to destructure nine behaviour fields
    // (twoWaySync, signature, autoReply, autoReplyText, sharedWithUserIds,
    // archiveOnReply, forwardingNumber, businessHoursAutoReply,
    // teamRoutingId, stopStartHandling, quietHoursEnabled), persist none of
    // them, and echo them back as ?? defaults — the settings vanished on
    // reload and never affected a send. Only the six fields with a real
    // hook are accepted now (allowColdInbound joined in item 3 — the Gmail
    // poller honours it); the rest were removed from the form.
    const {
      label, isActive, dailySendLimit, status,
      signature, autoReply, autoReplyText, archiveOnReply, quietHoursEnabled,
      allowColdInbound,
    } = req.body;

    const data: any = {};
    if (label !== undefined) data.label = label;
    if (isActive !== undefined) data.isActive = isActive;
    if (signature !== undefined) data.signature = signature || null;
    if (autoReply !== undefined) data.autoReply = !!autoReply;
    if (autoReplyText !== undefined) data.autoReplyText = autoReplyText || null;
    if (archiveOnReply !== undefined) data.archiveOnReply = !!archiveOnReply;
    if (quietHoursEnabled !== undefined) data.quietHoursEnabled = !!quietHoursEnabled;
    if (allowColdInbound !== undefined) data.allowColdInbound = !!allowColdInbound;

    if (dailySendLimit !== undefined) {
      const limit = Number(dailySendLimit);
      if (isNaN(limit) || limit < 1 || limit > 50) {
        return res.status(400).json({ error: 'Daily send limit must be between 1 and 50' });
      }
      data.dailySendLimit = limit;
    }

    if (status !== undefined) {
      const validStatuses = ['ACTIVE', 'WARMUP', 'PAUSED', 'DISCONNECTED', 'ERROR'];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({ error: `Status must be one of: ${validStatuses.join(', ')}` });
      }
      data.status = status;
      if (status === 'PAUSED' || status === 'DISCONNECTED') {
        data.isActive = false;
      } else if (status === 'ACTIVE' || status === 'WARMUP') {
        data.isActive = true;
      }
    }

    const updated = await db.channelConnection.update({
      where: { id: req.params.id },
      data,
    });

    // Safe fields only (Phase 2 Slice 5): the raw row carries
    // credentialsJson (encrypted OAuth/Twilio secrets) — it must never
    // leave the server, same select as GET /connections.
    const { credentialsJson: _omit, ...safe } = updated as any;
    res.json(safe);
  } catch (e) { console.error('[Channels]', e); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
});

// ── Search available Twilio numbers by area code ──────────────────────────────
// Live Twilio search using the workspace's own connected Twilio account
// (the creds stored by POST /sms/connect). Without a connection there is
// nothing honest to return — no fake 555 numbers.
router.get('/sms/available-numbers', (req,res,next)=>{ if(process.env.ENABLE_SMS!=='true') return res.status(410).json({error:'SMS is not available at launch.'}); next(); }, async (req, res) => {
  const areaCode = (req.query.areaCode as string) || '415';
  if (!/^\d{3}$/.test(areaCode)) return res.status(400).json({ error: 'areaCode must be a 3-digit US area code' });
  try {
    const conn = await db.channelConnection.findFirst({
      where: { workspaceId: req.workspaceId, provider: 'twilio', isActive: true },
    });
    if (!conn) {
      return res.status(400).json({ error: 'Connect Twilio first (Settings > Integrations) to search for available numbers.' });
    }
    const creds = decryptJson(conn.credentialsJson as string) as { accountSid: string; authToken: string };
    const client = twilio(creds.accountSid, creds.authToken);
    const numbers = await client.availablePhoneNumbers('US').local.list({ areaCode: Number(areaCode), limit: 10 });
    res.json(numbers.map((n) => ({
      phoneNumber: n.phoneNumber,
      friendlyName: n.friendlyName,
      locality: n.locality,
      region: n.region,
    })));
  } catch (e) {
    console.error('[Twilio] Available numbers lookup failed:', e);
    res.status(502).json({ error: 'Could not search for available numbers. Please try again.' });
  }
});

// ── Provision new Twilio number ───────────────────────────────────────────────
// Buys the number from Twilio for real (this charges the Twilio account)
// and stores the connection with the REAL credentials — never 'PROVISIONED'.
router.post('/sms/provision', (req,res,next)=>{ if(process.env.ENABLE_SMS!=='true') return res.status(410).json({error:'SMS is not available at launch.'}); next(); }, async (req, res) => {
  const { phoneNumber, friendlyLabel } = req.body;
  if (!phoneNumber) return res.status(400).json({ error: 'phoneNumber is required' });

  try {
    const conn = await db.channelConnection.findFirst({
      where: { workspaceId: req.workspaceId, provider: 'twilio', isActive: true },
    });
    if (!conn) {
      return res.status(400).json({ error: 'Connect Twilio first (Settings > Integrations) to provision a number.' });
    }
    const creds = decryptJson(conn.credentialsJson as string) as { accountSid: string; authToken: string };
    const client = twilio(creds.accountSid, creds.authToken);
    const purchased = await client.incomingPhoneNumbers.create({ phoneNumber });
    const provisioned = await db.channelConnection.upsert({
      where: { workspaceId_provider_email: { workspaceId: req.workspaceId, provider: 'twilio', email: purchased.phoneNumber } },
      update: {
        credentialsJson: encryptJson(creds),
        twilioPhoneNumber: purchased.phoneNumber,
        label: friendlyLabel || `SMS (${purchased.phoneNumber})`,
        isActive: true,
        status: 'ACTIVE',
        updatedAt: new Date(),
      },
      create: {
        workspaceId: req.workspaceId,
        userId: req.userId ?? 'system',
        provider: 'twilio',
        label: friendlyLabel || `SMS (${purchased.phoneNumber})`,
        email: purchased.phoneNumber,
        twilioPhoneNumber: purchased.phoneNumber,
        credentialsJson: encryptJson(creds),
        isActive: true,
        status: 'ACTIVE',
      },
    });
    const { credentialsJson: _omitCreds, ...safeProvisioned } = provisioned as any;
    res.json({ success: true, connection: safeProvisioned });
  } catch (e) {
    console.error('[Twilio] Provision failed:', e);
    res.status(502).json({ error: 'Could not provision this number. Please try again.' });
  }
});

// ── SSE — real-time conversation updates ──────────────────────────────────────
router.get('/sse', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  res.write(`data: ${JSON.stringify({ type: 'connected' })}\n\n`);

  // Keepalive ping every 25 seconds — prevents reverse proxy timeouts
  const ping = setInterval(() => res.write(':ping\n\n'), 25_000);

  const unsubscribe = subscribeToWorkspace(req.workspaceId, (payload) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  });

  req.on('close', () => {
    clearInterval(ping);
    unsubscribe();
  });
});

export default router;
