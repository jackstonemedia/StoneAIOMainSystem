import { db } from '../../../infrastructure/database/client.js';
import { publishInboxEvent, publishWidgetEvent } from '../channels/realtime.service.js';

export async function createMessage(workspaceId: string, conversationId: string, data: {
  senderType: 'agent' | 'contact' | 'bot' | 'system';
  senderId?: string | null;
  content: string;
  contentType?: string;
  contentAttributes?: any;
  private?: boolean;
}) {
  // Phase 6b (security audit H2): conversation must belong to this
  // workspace before any insert/dispatch/realtime publish.
  const owned = await db.inboxConversation.findFirst({
    where: { id: conversationId, workspaceId },
    select: { id: true },
  });
  if (!owned) throw new Error('Conversation not found');
  // Outbound agent sends need a real delivery path. The dispatch below only
  // covers email/gmail, and live_chat replies reach the visitor through the
  // widget's realtime events. Every other channel (SMS included) has no
  // sender at all, so fail honestly here — before recording a message that
  // was never sent.
  if (data.senderType === 'agent' && !data.private) {
    const target = await db.inboxConversation.findUnique({
      where: { id: conversationId },
      include: { inboxChannel: true },
    });
    const channelType = target?.inboxChannel?.channelType;
    if (
      channelType &&
      channelType !== 'email' &&
      channelType !== 'gmail' &&
      channelType !== 'live_chat'
    ) {
      if (channelType === 'sms') {
        throw new Error('SMS is not available yet. Reply by email instead.');
      }
      throw new Error(`Sending via ${channelType} is not set up from the Conversations UI.`);
    }
  }

  const message = await db.inboxMessage.create({
    data: {
      workspaceId,
      conversationId,
      senderType: data.senderType,
      senderId: data.senderId,
      content: data.content,
      contentType: data.contentType || 'text',
      contentAttributes: data.contentAttributes ? JSON.stringify(data.contentAttributes) : null,
      private: data.private || false,
    },
  });

  if (data.private && data.content.includes('@')) {
    // Basic mention extraction (e.g. @jack)
    const mentions = data.content.match(/@([\w-]+)/g);
    if (mentions) {
      // Create mention records (in a real app we'd map usernames to userIds)
      for (const mention of mentions) {
        const username = mention.substring(1);
        // We'll just store the username as mentionedId for now, 
        // normally we'd look up the userId for this workspace.
        await db.inboxMention.create({
          data: {
            messageId: message.id,
            mentionedId: username, // Stub: storing username instead of userId
          }
        });
      }
    }
  }

  // Automatically update conversation lastActivityAt and status if pending
  // AND dispatch outbound message if it's an email channel
  const convoUpdate: any = { lastActivityAt: new Date() };
  // A visitor message is unread until an agent opens the thread. The
  // legacy webhook inbound path already increments unreadCount; the
  // widget/live-chat path never did, so new chats never badged.
  if (data.senderType === 'contact') {
    convoUpdate.unreadCount = { increment: 1 };
  }
  if (data.senderType === 'agent' && !data.private) {
    const convo = await db.inboxConversation.findUnique({
      where: { id: conversationId },
      include: { inboxChannel: true, inboxContact: true }
    });

    if (convo) {
      if (convo.status === 'pending') convoUpdate.status = 'open';
      if (!convo.firstReplyAt) convoUpdate.firstReplyAt = new Date();

      // Dispatch outbound email if channel is email/gmail
      if (convo.inboxChannel && (convo.inboxChannel.channelType === 'email' || convo.inboxChannel.channelType === 'gmail')) {
        const recipientEmail = convo.inboxContact?.email;
        const subject = convo.subject || '(no subject)';
        const body = data.content;
        const htmlBody = data.contentType === 'html' ? data.content : undefined;

        if (recipientEmail) {
          try {
            // Find the workspace's active Gmail channel connection
            const gmailConn = await db.channelConnection.findFirst({
              where: { workspaceId, provider: 'gmail', isActive: true },
            });

            if (gmailConn) {
              const { sendGmailMessage } = await import('../channels/gmail.service.js');
              let attrs: any = {};
              try { attrs = JSON.parse(convo.additionalAttributes || '{}'); } catch { /* ignore — best-effort */ }

              const sent = await sendGmailMessage(
                gmailConn.id, recipientEmail, subject, body, attrs.threadId, htmlBody
              );

              if (sent && sent.threadId && !attrs.threadId) {
                attrs.threadId = sent.threadId;
                convoUpdate.additionalAttributes = JSON.stringify(attrs);
              }
            } else {
              console.warn('[Inbox Dispatch] No active Gmail connection found.');
              throw new Error('No active Gmail connection found. Please connect your Gmail account in Settings > Integrations.');
            }
          } catch (err: any) {
            console.error('[Inbox Dispatch] Failed to send outbound email:', err.message);
            throw err;
          }
        }
      }
    }
  }

  const updatedConvo = await db.inboxConversation.update({
    where: { id: conversationId },
    data: convoUpdate,
  });

  // Broadcast real-time events
  const eventType = data.private ? 'message.created.private' : 'message.created';
  await publishInboxEvent(workspaceId, { type: eventType, workspaceId, conversationId, payload: message });
  
  if (!data.private) {
    await publishWidgetEvent(conversationId, { type: 'message.created', workspaceId, conversationId, payload: message });
  }

  // Also publish conversation update so badges/sorting update on client
  if (Object.keys(convoUpdate).length > 1) { // more than just lastActivityAt
    await publishInboxEvent(workspaceId, { type: 'conversation.updated', workspaceId, conversationId, payload: updatedConvo });
  }

  return message;
}

export async function listMessages(
  workspaceId: string,
  conversationId: string,
  page: number = 1,
  pageSize: number = 50,
  opts: { publicOnly?: boolean; latest?: boolean } = {},
) {
  // publicOnly is the widget visitor's view: private agent notes must never
  // leave the workspace (Phase 2 Slice 1 — history used to include them).
  const where: any = { workspaceId, conversationId };
  if (opts.publicOnly) where.private = false;
  // latest: the widget reloads history in one shot with no pager, so it
  // must get the NEWEST pageSize messages (oldest-first within the page),
  // not the first pageSize ever sent — a long chat used to lose its most
  // recent messages on reload.
  const fetched = await db.inboxMessage.findMany({
    where,
    orderBy: { createdAt: opts.latest ? 'desc' : 'asc' },
    skip: opts.latest ? 0 : (page - 1) * pageSize,
    take: pageSize,
    include: { mentions: true },
  });
  const messages = opts.latest ? [...fetched].reverse() : fetched;

  const total = await db.inboxMessage.count({ where });

  return {
    messages,
    hasMore: (page * pageSize) < total,
  };
}
