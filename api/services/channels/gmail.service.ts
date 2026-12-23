import { google } from 'googleapis';
import { db } from '../../../infrastructure/database/client.js';
import { stripQuotedReply, stripQuotedReplyHtml } from '../../utils/email-cleaner.js';
import { encryptJson, decryptJson } from './encryption.js';

interface GmailCredentials {
  access_token: string;
  refresh_token: string;
  expiry_date: number;
}

/** True only when all three Gmail OAuth env vars are present. The UI
 *  uses this to show an honest "not switched on yet" state instead of
 *  a Connect button that dead-ends in a raw server error. */
export function gmailConfigured(): boolean {
  return Boolean(
    process.env.GMAIL_CLIENT_ID &&
    process.env.GMAIL_CLIENT_SECRET &&
    process.env.GMAIL_REDIRECT_URI,
  );
}

function makeOAuthClient() {
  return new google.auth.OAuth2(
    process.env.GMAIL_CLIENT_ID,
    process.env.GMAIL_CLIENT_SECRET,
    process.env.GMAIL_REDIRECT_URI,
  );
}

export function getGmailAuthUrl(state: string): string {
  console.log('[Gmail OAuth] Using redirect URI:', process.env.GMAIL_REDIRECT_URI);
  return makeOAuthClient().generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: [
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/gmail.send',
    ],
    state,
  });
}

export async function exchangeGmailCode(
  code: string
): Promise<{ credentials: GmailCredentials; email: string }> {
  const client = makeOAuthClient();
  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);
  const gmail = google.gmail({ version: 'v1', auth: client });
  const profile = await gmail.users.getProfile({ userId: 'me' });
  return {
    credentials: {
      access_token: tokens.access_token!,
      refresh_token: tokens.refresh_token!,
      expiry_date: tokens.expiry_date!,
    },
    email: profile.data.emailAddress!,
  };
}

async function getAuthenticatedGmail(connectionId: string) {
  const conn = await db.channelConnection.findUnique({ where: { id: connectionId } });
  if (!conn) throw new Error(`Gmail connection ${connectionId} not found`);
  const creds = decryptJson<GmailCredentials>(conn.credentialsJson);
  const client = makeOAuthClient();
  client.setCredentials(creds);
  // Persist refreshed tokens automatically
  client.on('tokens', async (newTokens) => {
    const updated = { ...creds, ...newTokens };
    await db.channelConnection.update({
      where: { id: connectionId },
      data: { credentialsJson: encryptJson(updated), updatedAt: new Date() },
    });
  });
  return { gmail: google.gmail({ version: 'v1', auth: client }), conn };
}

/**
 * Pure MIME builder (extracted for unit tests). Default shape is unchanged:
 * multipart/alternative with a plain-text part plus an HTML part. With
 * textOnly, the message is a single text/plain part — no HTML part at all
 * (M7 cold outreach: plain-text style, no images, no heavy layout).
 */
export function buildGmailMime(opts: {
  fromEmail?: string | null;
  fromName?: string | null;
  to: string;
  subject: string;
  body: string;
  htmlBody?: string;
  textOnly?: boolean;
  inReplyTo?: string;
  references?: string;
  listUnsubscribeUrl?: string;
}): string {
  const { fromEmail, fromName, to, subject, body, htmlBody, textOnly, inReplyTo, references, listUnsubscribeUrl } = opts;
  // eslint-disable-next-line no-control-regex -- intentional: strip control chars from email headers
  const cleanHeader = (v: string) => v.replace(/[\r\n]+/g, ' ').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  const encodeHeader = (v: string) => {
    const clean = cleanHeader(v);
    return /^[ -~]*$/.test(clean) ? clean : `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
  };
  const cleanEmail = (v: string) => cleanHeader(v).replace(/[<>"\s]/g, '');
  // RFC 5321: "Display Name <email@domain>" or just the email address
  const fromHeader = fromName && fromEmail
    ? `From: ${encodeHeader(fromName)} <${cleanEmail(fromEmail)}>`
    : fromEmail
      ? `From: ${cleanEmail(fromEmail)}`
      : '';
  const head = [
    ...(fromHeader ? [fromHeader] : []),
    `To: ${cleanEmail(to)}`,
    `Subject: ${encodeHeader(subject)}`,
    'MIME-Version: 1.0',
    ...(inReplyTo ? [`In-Reply-To: ${inReplyTo.startsWith('<') ? inReplyTo : `<${inReplyTo}>`}`] : []),
    ...(references ? [`References: ${cleanHeader(references).startsWith('<') ? cleanHeader(references) : `<${cleanHeader(references)}>`}`] : []),
    ...(listUnsubscribeUrl ? [`List-Unsubscribe: <${cleanHeader(listUnsubscribeUrl)}>`, 'List-Unsubscribe-Post: List-Unsubscribe=One-Click'] : []),
  ];
  if (textOnly) {
    return [...head, 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: 8bit', '', body].join('\r\n');
  }
  // Build a multipart/alternative MIME email so recipients see proper HTML formatting
  // while also having a plain-text fallback for email clients that don't render HTML.
  const boundary = `boundary_${Date.now().toString(36)}`;
  const htmlPart = htmlBody
    ?? body.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
           .replace(/\n/g, '<br>');
  const mimeLines = [
    ...head,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    body,
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    htmlPart.includes('<html') || htmlPart.includes('<!DOCTYPE')
      ? htmlPart
      : `<!DOCTYPE html><html><body style="font-family:sans-serif;font-size:14px;line-height:1.6;color:#222;">${htmlPart}</body></html>`,
    '',
    `--${boundary}--`,
  ];
  return mimeLines.join('\r\n');
}

export async function sendGmailMessage(
  connectionId: string,
  to: string,
  subject: string,
  body: string,
  threadId?: string,
  htmlBody?: string,
  fromName?: string,
  inReplyToOrTextOnly?: string | boolean,
  references?: string,
  textOnly?: boolean,
  listUnsubscribeUrl?: string,
): Promise<{ messageId: string; threadId: string }> {
  let inReplyTo: string | undefined;
  let resolvedTextOnly: boolean | undefined = textOnly;
  if (typeof inReplyToOrTextOnly === 'boolean') {
    resolvedTextOnly = inReplyToOrTextOnly;
  } else {
    inReplyTo = inReplyToOrTextOnly;
  }

  const { gmail, conn } = await getAuthenticatedGmail(connectionId);

  const mime = buildGmailMime({
    fromEmail: conn.email,
    fromName,
    to,
    subject,
    body,
    htmlBody,
    textOnly: resolvedTextOnly,
    inReplyTo,
    references,
    listUnsubscribeUrl,
  });
  const raw = Buffer.from(mime).toString('base64url');
  const res = await gmail.users.messages.send({
    userId: 'me',
    requestBody: { raw, ...(threadId ? { threadId } : {}) },
  });
  return { messageId: res.data.id!, threadId: res.data.threadId! };
}

/**
 * Checks whether an outbound email was ever sent to this recipient address
 * through the software in this workspace (or within this Gmail thread).
 * If the user has not sent an email to this address first through the software,
 * incoming emails from this sender must NOT show up in conversations or auto-create contacts.
 */
/**
 * Cold-inbound rule (complete-platform item 3). The Gmail poller only
 * processes mail from senders the workspace has emailed first — unless the
 * connection opts in to cold inbound. Spam / promotions / list /
 * automated-sender filters still apply either way; this gate is only about
 * the sent-first rule.
 */
export function shouldFilterColdInbound(sentFirst: boolean, allowColdInbound: boolean): boolean {
  return !sentFirst && !allowColdInbound;
}

/**
 * Make a filtered cold message visible instead of silently gone: count it
 * on the connection (shown in channel settings with lastFilteredColdAt).
 * Non-fatal — a failed count must never break inbound polling.
 */
export async function recordFilteredColdInbound(connectionId: string): Promise<void> {
  try {
    await db.channelConnection.update({
      where: { id: connectionId },
      data: { filteredColdCount: { increment: 1 }, lastFilteredColdAt: new Date() },
    });
  } catch (err) {
    console.warn('[Gmail Poller] Failed to record filtered cold inbound (non-fatal):', err);
  }
}

export async function hasSentEmailToRecipient(
  workspaceId: string,
  recipientEmail: string,
  threadId?: string,
): Promise<boolean> {
  const normalized = recipientEmail.trim().toLowerCase();
  if (!normalized) return false;

  try {
    // 1. Thread check: Does this Gmail thread already exist in this workspace with an outbound message?
    if (threadId) {
      const threadOutbound = await db.conversationMessage.findFirst({
        where: {
          direction: 'outbound',
          conversation: {
            workspaceId,
            externalId: threadId,
          },
        },
        select: { id: true },
      });
      if (threadOutbound) return true;
    }

    // 2. Outbound message in conversations tab:
    // Either the conversation's contact has this email, or the message attachments stored this toEmail
    const convoOutbound = await db.conversationMessage.findFirst({
      where: {
        direction: 'outbound',
        conversation: {
          workspaceId,
        },
        OR: [
          {
            conversation: {
              contact: {
                email: { equals: normalized, mode: 'insensitive' },
              },
            },
          },
          {
            attachments: {
              contains: normalized,
            },
          },
        ],
      },
      select: { id: true },
    });
    if (convoOutbound) return true;

    // 3. Sent via CRM actions / Sequences / SDR (ContactEvent with type 'email')
    const contactEvent = await db.contactEvent.findFirst({
      where: {
        type: 'email',
        contact: {
          workspaceId,
          email: { equals: normalized, mode: 'insensitive' },
        },
      },
      select: { id: true },
    });
    if (contactEvent) return true;

    // 4. Sent via Email Marketing / Campaigns
    const campaignSent = await db.campaignRecipient.findFirst({
      where: {
        status: 'SENT',
        contact: {
          workspaceId,
          email: { equals: normalized, mode: 'insensitive' },
        },
      },
      select: { id: true },
    });
    if (campaignSent) return true;
  } catch (err) {
    console.error('[Gmail History] Error checking hasSentEmailToRecipient:', err);
  }

  return false;
}

/** Called by the Gmail poller every 2 minutes for one connection. */
export async function fetchGmailHistory(connectionId: string): Promise<void> {
  const { gmail, conn } = await getAuthenticatedGmail(connectionId);

  // First-ever poll: save current historyId and return (processing starts next run)
  if (!conn.gmailHistoryId) {
    const profile = await gmail.users.getProfile({ userId: 'me' });
    await db.channelConnection.update({
      where: { id: conn.id },
      data: { gmailHistoryId: profile.data.historyId!, lastPolledAt: new Date() },
    });
    return;
  }

  let historyRes;
  try {
    const pages: any[] = [];
    let pageToken: string | undefined;
    do {
      const page = await gmail.users.history.list({
        userId: 'me',
        startHistoryId: conn.gmailHistoryId,
        historyTypes: ['messageAdded'],
        labelId: 'INBOX',
        ...(pageToken ? { pageToken } : {}),
      });
      pages.push(page);
      pageToken = page.data.nextPageToken ?? undefined;
    } while (pageToken);
    historyRes = { data: { history: pages.flatMap((pg: any) => pg.data.history ?? []), historyId: pages[pages.length - 1]?.data.historyId } };
  } catch (err: any) {
    if (err.code === 404) {
      // historyId expired — reset baseline
      const profile = await gmail.users.getProfile({ userId: 'me' });
      await db.channelConnection.update({
        where: { id: conn.id },
        data: { gmailHistoryId: profile.data.historyId!, lastPolledAt: new Date() },
      });
      return;
    }
    throw err;
  }

  const history = historyRes.data.history ?? [];
  const newHistoryId = historyRes.data.historyId ?? conn.gmailHistoryId;

  for (const item of history) {
    for (const added of item.messagesAdded ?? []) {
      const msgId = added.message?.id;
      if (!msgId) continue;

      // Deduplication check
      const alreadyStored = await db.conversationMessage.findFirst({
        where: { externalId: msgId, conversation: { workspaceId: conn.workspaceId } },
      });
      if (alreadyStored) continue;

      let fullMsg: any;
      try {
        fullMsg = await gmail.users.messages.get({
          userId: 'me',
          id: msgId,
          format: 'full',
        });
      } catch (getErr: any) {
        console.warn('[Gmail Poller] Skipping unreadable message', msgId, getErr?.message);
        continue;
      }

      // Skip messages we sent
      if (fullMsg.data.labelIds?.includes('SENT')) continue;

      // Skip promotional, social, update, forum, spam, and trash emails
      const SKIP_LABELS = [
        'CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_UPDATES',
        'CATEGORY_FORUMS', 'SPAM', 'TRASH',
      ];
      if (SKIP_LABELS.some(l => fullMsg.data.labelIds?.includes(l))) continue;

      const headers: Array<{ name: string; value: string }> = fullMsg.data.payload?.headers ?? [];

      // Skip marketing, newsletters, or automated mailing lists
      const hasListHeader = headers.some(h =>
        ['list-unsubscribe', 'list-id', 'list-post', 'list-help', 'x-campaign', 'x-mailer'].includes(h.name.toLowerCase())
      );
      const precedence = headers.find(h => h.name.toLowerCase() === 'precedence')?.value?.toLowerCase();
      const autoSubmitted = headers.find(h => h.name.toLowerCase() === 'auto-submitted')?.value?.toLowerCase();
      const isListMail = hasListHeader || precedence === 'bulk' || precedence === 'list' || (autoSubmitted && autoSubmitted !== 'no');

      const from = headers.find(h => h.name === 'From')?.value ?? '';
      const subject = headers.find(h => h.name === 'Subject')?.value ?? '(no subject)';
      const threadId = fullMsg.data.threadId!;

      const senderEmail = from.match(/<([^>]+)>/)?.[1] ?? (from.includes('@') ? from.trim() : '');
      const sentFirst = senderEmail ? await hasSentEmailToRecipient(conn.workspaceId, senderEmail, threadId) : false;

      // Check sender for marketing/noreply/automated notification patterns or known automated domains
      const isAutomatedSender = /(noreply|no-reply|notifications?|updates?|alerts?|billing|newsletters?|marketing|mailer-daemon|postmaster|donotreply|security|verify|digest|support@|accounts?@|info@|sales@|orders?@|receipts?@|bounce)/i.test(senderEmail);
      const isKnownBotDomain = /(github\.com|xfinity\.com|render\.com|railway\.app|meta\.com|notion\.com|activecampaign\.com|mailchimp\.com|sendgrid\.net|hubspot\.com|slack\.com|intercom\.io)/i.test(senderEmail);
      if (!sentFirst && (isListMail || isAutomatedSender || isKnownBotDomain)) {
        await recordFilteredColdInbound(conn.id);
        continue;
      }

      // Only process inbound email if we have sent an email to this sender address first through the software
      // — unless this connection opts in to cold inbound (item 3).
      // Cold + opt-in off: filter VISIBLY (count it on the connection)
      // instead of silently dropping the message.
      if (shouldFilterColdInbound(sentFirst, conn.allowColdInbound ?? false)) {
        await recordFilteredColdInbound(conn.id);
        continue;
      }

      const { text: bodyText, html: bodyHtml } = extractGmailBody(fullMsg.data.payload);
      const rawBody = bodyText || htmlToText(bodyHtml);
      const bodyStr = stripQuotedReply(rawBody);
      const cleanedHtml = bodyHtml ? stripQuotedReplyHtml(bodyHtml) : null;

      // Find or create conversation keyed by Gmail threadId
      let convo = await db.conversation.findFirst({
        where: { workspaceId: conn.workspaceId, externalId: threadId },
      });

      let contact = senderEmail ? await db.contact.findFirst({
        where: { workspaceId: conn.workspaceId, email: senderEmail },
      }) : null;

      if (!contact && senderEmail) {
        const rawName = from.split('<')[0].trim().replace(/^"|"$/g, '');
        const firstName = rawName.split(' ')[0] || senderEmail.split('@')[0];
        const lastName = rawName.split(' ').slice(1).join(' ') || '';
        contact = await db.contact.create({
          data: {
            workspaceId: conn.workspaceId,
            email: senderEmail,
            firstName,
            lastName,
            status: 'Lead',
          },
        }).catch(() => null);
      }

      if (!convo) {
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
      } else if (!convo.contactId && contact) {
        await db.conversation.update({
          where: { id: convo.id },
          data: { contactId: contact.id },
        }).catch(() => null);
      }

      const date = headers.find(h => h.name === 'Date')?.value ?? new Date().toISOString();

      // Store HTML body + metadata in attachments JSON so the UI can render it properly
      const msgMeta = JSON.stringify({
        fromEmail: from,
        subject,
        date,
        htmlBody: cleanedHtml,
      });

      await db.conversationMessage.create({
        data: {
          conversationId: convo.id,
          sender: from,
          body: bodyStr,
          direction: 'inbound',
          externalId: msgId,
          channel: 'email',
          attachments: msgMeta,
        },
      });

      await db.conversation.update({
        where: { id: convo.id },
        data: { unreadCount: { increment: 1 }, lastMessageAt: new Date(), updatedAt: new Date() },
      });

      // Notification producer (Slice F): inbox reply bell, deduped per
      // conversation so a burst is one notification. Non-fatal.
      try {
        const { notifyInboxReply } = await import('../notifications/producers.service.js');
        const fromLabel = from.split('<')[0].trim().replace(/^"|"$/g, '') || senderEmail || 'a customer';
        await notifyInboxReply(conn.workspaceId, convo.id, fromLabel, subject);
      } catch (notifyErr) {
        console.warn('[Gmail Poller] Inbox-reply notification failed (non-fatal):', notifyErr);
      }

      // ── Stop-on-Reply Hook ────────────────────────────────────────────────
      try {
        const senderEmail = from.match(/<(.+?)>/)?.[1] ?? from.trim();
        const { handleInboundLeadReply } = await import('../email-marketing/stop-on-reply.service.js');
        await handleInboundLeadReply({
          workspaceId: conn.workspaceId,
          senderEmail,
          subject,
          bodySnippet: bodyStr,
          messageId: msgId,
          threadId,
          receivedAt: new Date(date),
        });
      } catch (replyErr) {
        console.warn('[Gmail Poller] Stop-on-reply handler error (non-fatal):', replyErr);
      }

      // ── Auto-Reply Hook (Tranche A fix 12) ──────────────────────────────
      // Replies exactly once per conversation, when no one has answered yet.
      // Non-fatal: a failed auto-reply must never break inbound polling.
      try {
        const senderEmail = from.match(/<(.+?)>/)?.[1] ?? from.trim();
        const { maybeSendAutoReply } = await import('./auto-reply.service.js');
        await maybeSendAutoReply({
          connectionId: conn.id,
          conversationId: convo.id,
          senderEmail,
          subject,
          threadId,
        });
      } catch (autoErr) {
        console.warn('[Gmail Poller] Auto-reply handler error (non-fatal):', autoErr);
      }
    }
  }

  await db.channelConnection.update({
    where: { id: conn.id },
    data: { gmailHistoryId: String(newHistoryId), lastPolledAt: new Date() },
  });
}

function extractGmailBody(payload: any): { text: string; html: string } {
  if (!payload) return { text: '', html: '' };

  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return { text: Buffer.from(payload.body.data, 'base64url').toString('utf-8'), html: '' };
  }
  if (payload.mimeType === 'text/html' && payload.body?.data) {
    return { text: '', html: Buffer.from(payload.body.data, 'base64url').toString('utf-8') };
  }

  // multipart — collect best text and html from all parts
  let text = '';
  let html = '';
  for (const part of payload.parts ?? []) {
    const r = extractGmailBody(part);
    if (!text && r.text) text = r.text;
    if (!html && r.html) html = r.html;
    if (text && html) break;
  }
  return { text, html };
}

/** Strip HTML tags to plain text for storage in `body`. */
function htmlToText(html: string): string {
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * M5 (Gmail-only bounce scanning): search one connection's mailbox.
 * Returns Gmail message ids only; callers fetch what they need.
 */
export async function searchGmailMessages(connectionId: string, query: string, maxResults = 50): Promise<string[]> {
  const { gmail } = await getAuthenticatedGmail(connectionId);
  const res = await gmail.users.messages.list({ userId: 'me', q: query, maxResults });
  return (res.data.messages || []).map((m) => m.id!).filter(Boolean);
}

/** M5: fetch one message in RAW MIME form, base64url-decoded to text. */
export async function getGmailMessageRaw(connectionId: string, messageId: string): Promise<string> {
  const { gmail } = await getAuthenticatedGmail(connectionId);
  const res = await gmail.users.messages.get({ userId: 'me', id: messageId, format: 'RAW' });
  const raw = res.data.raw || '';
  return Buffer.from(raw, 'base64url').toString('utf8');
}

/** M5: resolve a sent message by its RFC Message-ID (exact DSN mapping). */
export async function findGmailMessageByRfcId(connectionId: string, rfcMessageId: string): Promise<string | null> {
  const clean = rfcMessageId.replace(/[<>]/g, '').trim();
  if (!clean) return null;
  const ids = await searchGmailMessages(connectionId, `rfc822msgid:${clean}`, 5);
  return ids[0] || null;
}
