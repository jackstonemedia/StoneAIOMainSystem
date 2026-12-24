/**
 * Public live-chat widget API — Phase 2 Slice 1 hardening.
 *
 * Auth is the channel embed token (resolveInboxChannel). On top of that:
 *  - history never includes private agent notes;
 *  - a conversation must belong to this channel AND workspace, and a
 *    contactId must belong to this workspace, before anything is read or
 *    written (cross-workspace ids are rejected, not trusted);
 *  - email/content are validated and length-capped;
 *  - the first conversation from a visitor links/creates the CRM contact
 *    through the capture spine (source/tag/task/event) and stamps
 *    crmContactId on the inbox contact + conversation, so a chat lead is a
 *    real lead in the CRM, not an inbox-only ghost.
 */
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { resolveInboxChannel } from '../middleware/resolveInboxChannel.js';
import { resolveWidgetContact } from '../services/inbox/inbox-contact.service.js';
import { createConversation } from '../services/inbox/inbox-conversation.service.js';
import { createMessage, listMessages } from '../services/inbox/inbox-message.service.js';
import { subscribeToWidget } from '../services/channels/realtime.service.js';
import { captureLead, normalizeEmail } from '../services/capture/capture.service.js';
import { db } from '../../infrastructure/database/client.js';

const router = Router();
// Note: no Clerk authentication here. Protected by inbox token.
router.use(resolveInboxChannel);
// Widget abuse limits (Phase 6): embed token is public by design, so
// bound conversation/message creation per IP.
const widgetWriteLimiter = rateLimit({ windowMs: 60_000, max: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests, please try again in a minute.' } });
router.use((req, res, next) => (req.method === 'POST' ? widgetWriteLimiter : (_r: any, _s: any, n: any) => n())(req, res, next));

const MAX_NAME = 120;
const MAX_MESSAGE = 4000;

function cleanStr(raw: unknown, max: number): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim();
  return v ? v.slice(0, max) : null;
}

/**
 * Link a widget visitor to the CRM through the capture spine (once per
 * conversation — dedupeScope is the conversation id). Best-effort: a capture
 * failure must not break the visitor's chat, but it is logged, not hidden.
 */
async function linkWidgetLeadToCrm(
  workspaceId: string,
  channel: any,
  inboxContact: { id: string; name?: string | null; email?: string | null; crmContactId?: string | null },
  conversationId: string,
) {
  const email = normalizeEmail(inboxContact.email);
  if (!email) return;
  try {
    const source = await db.captureSource.findFirst({
      where: { workspaceId, kind: 'widget', enabled: true },
      orderBy: { createdAt: 'asc' },
    }).catch(() => null);
    const result = await captureLead({
      workspaceId,
      source,
      kind: 'widget',
      name: inboxContact.name || undefined,
      email,
      tag: source ? undefined : 'website-chat',
      dedupeScope: `conversation:${conversationId}`,
      taskTitle: `Reply to website chat from ${inboxContact.name || email}`,
      metadata: { conversationId, channelId: channel.id, channelName: channel.name },
    });
    const crmContactId = result.contact?.id;
    if (crmContactId) {
      await db.inboxContact.update({
        where: { id: inboxContact.id },
        data: { crmContactId },
      }).catch(() => null);
      await db.inboxConversation.update({
        where: { id: conversationId },
        data: { crmContactId },
      }).catch(() => null);
    }
  } catch (err) {
    console.error('[Widget] CRM capture link failed:', err);
  }
}

async function ownedConversation(req: any, conversationId: string) {
  const conv = await db.inboxConversation.findUnique({ where: { id: conversationId } });
  if (!conv) return null;
  if (conv.inboxChannelId !== req.inboxChannel.id) return null;
  if (conv.workspaceId !== req.workspaceId) return null;
  return conv;
}

// 1. Channel config (name/color/welcome the widget actually applies)
router.get('/channels/current', (req, res) => {
  const channel = (req as any).inboxChannel;
  res.json({
    id: channel.id,
    name: channel.name,
    avatarUrl: channel.avatarUrl,
    welcomeMessage: channel.welcomeMessage,
    awayMessage: channel.awayMessage,
    widgetColor: channel.widgetColor,
  });
});

// 2. Resolve contact
router.post('/contacts', async (req, res) => {
  const externalId = cleanStr(req.body?.externalId, 200);
  if (!externalId) return res.status(400).json({ error: 'externalId required' });
  const email = req.body?.email ? normalizeEmail(req.body.email) : null;
  if (req.body?.email && !email) return res.status(400).json({ error: 'A valid email address is required' });
  const contact = await resolveWidgetContact((req as any).workspaceId, externalId, {
    name: cleanStr(req.body?.name, MAX_NAME),
    email,
  });
  res.json(contact);
});

// 3. Conversations
router.post('/conversations', async (req, res) => {
  const workspaceId = (req as any).workspaceId;
  const channel = (req as any).inboxChannel;
  const { contactId, contact } = req.body || {};

  // Shipped widget posts { contact: { name, email } }.
  if (!contactId && contact?.email) {
    const email = normalizeEmail(contact.email);
    if (!email) return res.status(400).json({ error: 'A valid email address is required' });
    const name = cleanStr(contact.name, MAX_NAME);
    const resolved = await resolveWidgetContact(workspaceId, email, { name, email });
    const conversation = await createConversation(workspaceId, {
      inboxChannelId: channel.id,
      inboxContactId: resolved.id,
    });
    await linkWidgetLeadToCrm(workspaceId, channel, resolved, conversation.id);
    return res.json({ conversation, contact: resolved });
  }

  if (!contactId || typeof contactId !== 'string') {
    return res.status(400).json({ error: 'contactId or contact.email is required' });
  }
  // The contact must belong to this workspace — never trust a bare id.
  const owned = await db.inboxContact.findFirst({
    where: { id: contactId, workspaceId },
  });
  if (!owned) return res.status(403).json({ error: 'Forbidden' });
  const conversation = await createConversation(workspaceId, {
    inboxChannelId: channel.id,
    inboxContactId: owned.id,
  });
  await linkWidgetLeadToCrm(workspaceId, channel, owned, conversation.id);
  res.json(conversation);
});

// 4. Messages — history is the visitor's view: private notes excluded.
router.get('/conversations/:id/messages', async (req, res) => {
  const conv = await ownedConversation(req, req.params.id);
  if (!conv) return res.status(403).json({ error: 'Forbidden' });
  res.json(await listMessages((req as any).workspaceId, req.params.id, 1, 100, { publicOnly: true, latest: true }));
});

router.post('/conversations/:id/messages', async (req, res) => {
  const workspaceId = (req as any).workspaceId;
  const conv = await ownedConversation(req, req.params.id);
  if (!conv) return res.status(403).json({ error: 'Forbidden' });

  const content = cleanStr(req.body?.content, MAX_MESSAGE);
  if (!content) return res.status(400).json({ error: 'Message content is required' });
  if (typeof req.body?.content === 'string' && req.body.content.length > MAX_MESSAGE) {
    return res.status(400).json({ error: `Message is too long (max ${MAX_MESSAGE} characters)` });
  }

  // Sender is the conversation's own contact — a client-supplied contactId
  // is only accepted when it matches, never used to impersonate another.
  const senderId = conv.inboxContactId || null;
  if (req.body?.contactId && senderId && req.body.contactId !== senderId) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  const isFirstMessage = (await db.inboxMessage.count({
    where: { conversationId: conv.id, senderType: 'contact' },
  }).catch(() => 1)) === 0;

  const message = await createMessage(workspaceId, req.params.id, {
    senderType: 'contact',
    senderId,
    content,
  });

  // A conversation created before capture linking existed (or without an
  // email at start) still becomes a CRM lead on its first message.
  if (isFirstMessage && !conv.crmContactId && conv.inboxContactId) {
    const inboxContact = await db.inboxContact.findFirst({
      where: { id: conv.inboxContactId, workspaceId },
    }).catch(() => null);
    if (inboxContact) {
      await linkWidgetLeadToCrm(workspaceId, (req as any).inboxChannel, inboxContact, conv.id);
    }
  }

  res.json(message);
});

// 5. SSE — private notes are never published to the widget channel
// (createMessage only publishes non-private messages there).
router.get('/conversations/:id/sse', async (req, res) => {
  const conv = await ownedConversation(req, req.params.id);
  if (!conv) return res.status(403).end();

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const unsub = subscribeToWidget(req.params.id, (payload) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  });

  req.on('close', () => unsub());
});

export default router;
