import { Request, Response } from 'express';
import axios from 'axios';
import { db } from '../../infrastructure/database/client.js';

export async function outlookWebhookHandler(req: Request, res: Response): Promise<void> {
  // GET = Microsoft subscription validation challenge
  if (req.method === 'GET' && req.query.validationToken) {
    res.status(200).type('text/plain').send(req.query.validationToken as string);
    return;
  }

  // Respond 202 immediately — Microsoft requires a response in under 30 seconds
  res.status(202).send();

  const notifications: any[] = req.body?.value ?? [];

  for (const notification of notifications) {
    const connectionId: string = notification.clientState ?? '';
    if (!connectionId) continue;

    try {
      const conn = await db.channelConnection.findUnique({ where: { id: connectionId } });
      if (!conn?.isActive) continue;

      // Use getToken() which checks expiry and refreshes automatically.
      // Reading creds.access_token directly would silently break after 1 hour.
      const { getToken } = await import('../services/channels/outlook.service.js');
      const accessToken = await getToken(connectionId);

      const msgRes = await axios.get(
        `https://graph.microsoft.com/v1.0/me/messages/${notification.resourceData?.id}`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      ).catch(() => null);

      if (!msgRes) continue;
      const msg = msgRes.data;
      const fromAddress: string = msg.from?.emailAddress?.address ?? '';

      // Skip drafts and messages sent FROM the connected mailbox itself.
      // Graph sets sentDateTime on received mail too, so it cannot tell
      // inbound from outbound — the sender address can. (The old
      // `msg.sentDateTime` check dropped EVERY received message.)
      if (msg.isDraft) continue;
      if (conn.email && fromAddress.toLowerCase() === conn.email.toLowerCase()) continue;

      const externalId: string = msg.id;
      const threadId: string = msg.conversationId;
      const from: string = fromAddress;
      const subject: string = msg.subject ?? '(no subject)';
      const body: string = msg.body?.content ?? '';

      // Deduplication
      const exists = await db.conversationMessage.findFirst({ where: { externalId } });
      if (exists) continue;

      let convo = await db.conversation.findFirst({
        where: { workspaceId: conn.workspaceId, externalId: threadId },
      });

      if (!convo) {
        const contact = await db.contact.findFirst({
          where: { workspaceId: conn.workspaceId, email: from },
        });
        convo = await db.conversation.create({
          data: {
            workspaceId: conn.workspaceId,
            contactId: contact?.id ?? null,
            channel: 'email',
            status: 'open',
            subject,
            externalId: threadId,
            channelConnectionId: conn.id,
            lastMessageAt: new Date(),
            unreadCount: 0, // first message lands at 1 via the increment below (was 1 + increment = 2)
          },
        });
      }

      await db.conversationMessage.create({
        data: { conversationId: convo.id, sender: from, body, direction: 'inbound', externalId, channel: 'email' },
      });

      await db.conversation.update({
        where: { id: convo.id },
        data: { unreadCount: { increment: 1 }, lastMessageAt: new Date(), updatedAt: new Date() },
      });

      // Notification producer (Slice F): inbox reply bell (deduped).
      try {
        const { notifyInboxReply } = await import('../services/notifications/producers.service.js');
        await notifyInboxReply(conn.workspaceId, convo.id, from, subject);
      } catch (notifyErr) {
        console.warn('[Outlook Webhook] Inbox-reply notification failed (non-fatal):', notifyErr);
      }

      const { publishConversationEvent } = await import('../services/channels/realtime.service.js');
      await publishConversationEvent(conn.workspaceId, { type: 'new_message', conversationId: convo.id });

      // ── Stop-on-Reply Hook ────────────────────────────────────────────────
      try {
        const { handleInboundLeadReply } = await import('../services/email-marketing/stop-on-reply.service.js');
        await handleInboundLeadReply({
          workspaceId: conn.workspaceId,
          senderEmail: from,
          subject,
          bodySnippet: body.replace(/<[^>]*>?/gm, '').slice(0, 500),
          messageId: externalId,
          threadId,
          receivedAt: new Date(),
        });
      } catch (replyErr) {
        console.warn('[Outlook Webhook] Stop-on-reply handler error (non-fatal):', replyErr);
      }

      // ── Auto-Reply Hook (Tranche A fix 12) ──────────────────────────────
      // Replies exactly once per conversation, when no one has answered yet.
      // Non-fatal: a failed auto-reply must never break the webhook.
      try {
        const { maybeSendAutoReply } = await import('../services/channels/auto-reply.service.js');
        await maybeSendAutoReply({
          connectionId: conn.id,
          conversationId: convo.id,
          senderEmail: from,
          subject,
          threadId,
        });
      } catch (autoErr) {
        console.warn('[Outlook Webhook] Auto-reply handler error (non-fatal):', autoErr);
      }
    } catch (err) {
      console.error('[Outlook Webhook] Error:', err);
    }
  }
}
