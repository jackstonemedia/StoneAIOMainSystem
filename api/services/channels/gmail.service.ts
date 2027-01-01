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
 * Cold-inbound rule. Jack's decision 2026-12-31 ("all mail comes
 * through for now"): allowColdInbound defaults ON, and while it is on
 * ingest imports ALL Gmail INBOX mail except SPAM/TRASH/SENT — no
 * sent-first gate, no category/list/automated filtering. Turning the
 * toggle off per account restores the previous filtering (sent-first
 * gate via shouldFilterColdInbound + category/list/automated filters).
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

export interface GmailSyncSummary {
  imported: number;
  duplicates: number;
  filtered: number;
  backfilled: boolean;
  /** True when another run holds a fresh sync claim (this run did not
   *  backfill, but live polling still proceeded where possible). */
  syncing?: boolean;
  /** True when the per-run cap was hit and older mail in the window
   *  remains — the next poll / Sync now imports the next chunk. */
  moreAvailable?: boolean;
  /** History baseline captured before listing (internal: lets the
   *  poll that follows a backfill start from the right point). */
  historyId?: string;
}

// Always excluded, even in all-mail mode: Gmail already judged these
// not-inbox. SENT is checked separately (own mail, not inbound).
// Only excluded when the account has turned all-mail OFF
// (allowColdInbound=false), restoring the pre-2026-12-31 filtering.
const GMAIL_CATEGORY_SKIP_LABELS = [
  'CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_UPDATES', 'CATEGORY_FORUMS',
];

// Backfill bound, stated plainly in the UI: the last 90 days of INBOX
// mail, up to 2,000 messages per sync run. If a mailbox has more than
// that in the window, the run records moreAvailable + a date cursor
// and the next poll (2-min) or Sync now imports the next chunk —
// older mail is never silently dropped. (Was 30 days / cap 200 with
// silent truncation, 2026-12-31.)
export const GMAIL_BACKFILL_DAYS = 90;
export const GMAIL_BACKFILL_CAP = 2000;
/** A 'syncing' claim older than this is dead (process killed
 *  mid-backfill, e.g. deploy rollover) and reclaimable. Live runs
 *  heartbeat gmailSyncStartedAt as they progress. */
export const GMAIL_SYNC_CLAIM_STALE_MS = 10 * 60 * 1000;
/** Parallel ingest width for backfill (thread groups; see below). */
export const GMAIL_BACKFILL_CONCURRENCY = 5;

/** Prisma where-fragment: sync claim is free, legacy-stuck (syncing
 *  with no timestamp — pre-2026-12-31 rows), or expired. */
export function gmailClaimFreeWhere(now = new Date()) {
  return {
    OR: [
      { gmailSyncStatus: null },
      { gmailSyncStatus: { not: 'syncing' } },
      { gmailSyncStartedAt: null },
      { gmailSyncStartedAt: { lt: new Date(now.getTime() - GMAIL_SYNC_CLAIM_STALE_MS) } },
    ],
  };
}

/**
 * Reset dead 'syncing' claims (legacy rows with no timestamp, or
 * claims older than the stale window) back to idle. Called by the
 * poller before each run — which includes the boot run — so a
 * crashed backfill never blocks sync across a deploy. Returns the
 * number of claims reset.
 */
export async function resetStaleGmailSyncClaims(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - GMAIL_SYNC_CLAIM_STALE_MS);
  const res = await db.channelConnection.updateMany({
    where: {
      provider: 'gmail',
      gmailSyncStatus: 'syncing',
      OR: [{ gmailSyncStartedAt: null }, { gmailSyncStartedAt: { lt: cutoff } }],
    },
    data: { gmailSyncStatus: 'idle', gmailSyncStartedAt: null },
  });
  if (res.count > 0) {
    console.log(`[Gmail Poller] Reset ${res.count} stale sync claim(s) (crashed/killed run) — backfill will retry`);
  }
  return res.count;
}

// In-process per-workspace mutex around contact/conversation
// resolve+create+message insert. Backfill ingests thread groups in
// parallel (Gmail fetch is the slow part and stays outside the lock);
// without this, two messages from one new sender — or a poll racing a
// backfill on the same message — could create duplicate contacts,
// duplicate conversations, or duplicate message rows. Cross-process
// (deploy overlap) races still rely on externalId dedupe, as before.
const ingestLocks = new Map<string, Promise<unknown>>();
export function withWorkspaceIngestLock<T>(workspaceId: string, fn: () => Promise<T>): Promise<T> {
  const prev = ingestLocks.get(workspaceId) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  ingestLocks.set(workspaceId, run.then(() => undefined, () => undefined));
  return run;
}

/**
 * Shared ingestion for one Gmail message — used by BOTH the live poller
 * (mode 'poll') and the one-time connect backfill (mode 'backfill') so
 * dedupe, conversation/contact linking and storage can never drift.
 *
 * All-mail rule (Jack, 2026-12-31, "all mail comes through for now"):
 * allowColdInbound defaults ON for new and existing connections. While
 * ON, both poll and backfill import everything Gmail put in INBOX
 * except SPAM/TRASH/SENT — cold, promo/social/updates/forums category,
 * list and automated mail all come through. While OFF (per-account
 * toggle), the previous filtering applies in both modes: category/
 * list/automated excluded, and live polling additionally applies the
 * sent-first gate (backfill still imports cold human mail so a
 * reconnect populates). Backfill skips live-only side effects
 * (auto-reply, stop-on-reply, reply notifications) for old mail.
 */
export async function ingestGmailMessage(
  gmail: any,
  conn: any,
  msgId: string,
  mode: 'poll' | 'backfill',
): Promise<'imported' | 'duplicate' | 'filtered' | 'skipped'> {
  const alreadyStored = await db.conversationMessage.findFirst({
    where: { externalId: msgId, conversation: { workspaceId: conn.workspaceId } },
    select: { conversationId: true },
  });
  if (alreadyStored) {
    // Folder-flag sync for mail imported before folder sync existed
    // (2027-01-01): a rescan refreshes starred/spam/trash/draft state
    // from Gmail labels instead of skipping the thread entirely.
    try {
      const meta = await gmail.users.messages.get({ userId: 'me', id: msgId, format: 'metadata' });
      const labels: string[] = meta.data.labelIds ?? [];
      const data: Record<string, unknown> = {};
      if (labels.includes('STARRED')) data.starred = true;
      if (labels.includes('SPAM')) data.status = 'spam';
      else if (labels.includes('TRASH')) data.status = 'trash';
      else if (labels.includes('DRAFT')) data.status = 'draft';
      if (Object.keys(data).length > 0) {
        await db.conversation.updateMany({
          where: { id: alreadyStored.conversationId, workspaceId: conn.workspaceId },
          data,
        }).catch(() => null);
      }
    } catch { /* flag sync is best-effort on duplicates */ }
    return 'duplicate';
  }

  let fullMsg: any;
  try {
    fullMsg = await gmail.users.messages.get({ userId: 'me', id: msgId, format: 'full' });
  } catch (getErr: any) {
    console.warn('[Gmail] Skipping unreadable message', msgId, getErr?.message);
    return 'skipped';
  }

  const labelIds: string[] = fullMsg.data.labelIds ?? [];
  // Folder sync (2027-01-01, Jack: Favorites/Drafts/Sent/Spam/Trash
  // must load their proper mail): Gmail labels decide direction and
  // folder status. Readonly scope already covers reading all labels.
  const isSent = labelIds.includes('SENT');
  const isDraft = labelIds.includes('DRAFT');
  const folderStatus = labelIds.includes('SPAM') ? 'spam'
    : labelIds.includes('TRASH') ? 'trash'
    : isDraft ? 'draft' : 'open';
  const isStarred = labelIds.includes('STARRED');

  const headers: Array<{ name: string; value: string }> = fullMsg.data.payload?.headers ?? [];
  const from = headers.find(h => h.name === 'From')?.value ?? '';
  const subject = headers.find(h => h.name === 'Subject')?.value ?? '(no subject)';
  const threadId = fullMsg.data.threadId!;
  const senderEmail = from.match(/<([^>]+)>/)?.[1] ?? (from.includes('@') ? from.trim() : '');
  const to = headers.find(h => h.name === 'To')?.value ?? '';
  const recipientEmail = to.match(/<([^>]+)>/)?.[1] ?? (to.includes('@') ? to.split(',')[0].trim() : '');
  const contactEmail = isSent || isDraft ? recipientEmail : senderEmail;
  const contactHeader = isSent || isDraft ? to : from;

  // All-mail mode (default since 2026-12-31): everything Gmail put in
  // INBOX comes through. Only an explicit per-account opt-out
  // (allowColdInbound=false) re-enables the old filters below.
  const allMail = conn.allowColdInbound ?? true;
  if (!allMail && !isSent && !isDraft && folderStatus === 'open') {
    if (GMAIL_CATEGORY_SKIP_LABELS.some(l => labelIds.includes(l))) return 'filtered';

    const hasListHeader = headers.some(h =>
      ['list-unsubscribe', 'list-id', 'list-post', 'list-help', 'x-campaign', 'x-mailer'].includes(h.name.toLowerCase())
    );
    const precedence = headers.find(h => h.name.toLowerCase() === 'precedence')?.value?.toLowerCase();
    const autoSubmitted = headers.find(h => h.name.toLowerCase() === 'auto-submitted')?.value?.toLowerCase();
    const isListMail = hasListHeader || precedence === 'bulk' || precedence === 'list' || (autoSubmitted && autoSubmitted !== 'no');

    const sentFirst = isSent || isDraft || folderStatus !== 'open' ? true : senderEmail ? await hasSentEmailToRecipient(conn.workspaceId, senderEmail, threadId) : false;
    const isAutomatedSender = /(noreply|no-reply|notifications?|updates?|alerts?|billing|newsletters?|marketing|mailer-daemon|postmaster|donotreply|security|verify|digest|support@|accounts?@|info@|sales@|orders?@|receipts?@|bounce)/i.test(senderEmail);
    const isKnownBotDomain = /(github\.com|xfinity\.com|render\.com|railway\.app|meta\.com|notion\.com|activecampaign\.com|mailchimp\.com|sendgrid\.net|hubspot\.com|slack\.com|intercom\.io)/i.test(senderEmail);
    if (!sentFirst && (isListMail || isAutomatedSender || isKnownBotDomain)) {
      if (mode === 'poll') await recordFilteredColdInbound(conn.id);
      return 'filtered';
    }

    if (mode === 'poll' && shouldFilterColdInbound(sentFirst, false)) {
      await recordFilteredColdInbound(conn.id);
      return 'filtered';
    }
  }

  const { text: bodyText, html: bodyHtml } = extractGmailBody(fullMsg.data.payload);
  const rawBody = bodyText || htmlToText(bodyHtml);
  const bodyStr = stripQuotedReply(rawBody);
  const cleanedHtml = bodyHtml ? stripQuotedReplyHtml(bodyHtml) : null;
  const date = headers.find(h => h.name === 'Date')?.value ?? new Date().toISOString();
  const messageDate = new Date(date);
  const validDate = Number.isNaN(messageDate.getTime()) ? new Date() : messageDate;

  const convo = await withWorkspaceIngestLock(conn.workspaceId, async () => {
    // Dedupe recheck inside the lock: a parallel run (poll racing
    // backfill) may have stored this message since the first check.
    const recheck = await db.conversationMessage.findFirst({
      where: { externalId: msgId, conversation: { workspaceId: conn.workspaceId } },
    });
    if (recheck) return null;
    let convo = await db.conversation.findFirst({
      where: { workspaceId: conn.workspaceId, externalId: threadId },
    });
    // No auto-contacts from email (Jack, 2027-01-01): random inbound
    // senders were populating Contacts. Mail still imports exactly
    // as before; an EXISTING contact still matches/links, an unknown
    // sender stays unlinked with their name/email on the thread
    // (participantName/Email) until manually added from the thread.
    const contact = contactEmail ? await db.contact.findFirst({
      where: { workspaceId: conn.workspaceId, email: contactEmail },
    }) : null;
    const participantName = contactHeader.split('<')[0].trim().replace(/^"|"$/g, '')
      || (contactEmail ? contactEmail.split('@')[0] : null);
    if (!convo) {
      convo = await db.conversation.create({
        data: {
          workspaceId: conn.workspaceId,
          contactId: contact?.id ?? null,
          channel: 'email',
          status: folderStatus,
          starred: isStarred,
          subject,
          externalId: threadId,
          channelConnectionId: conn.id,
          participantName,
          participantEmail: contactEmail || null,
          lastMessageAt: validDate,
          unreadCount: 0,
        },
      });
    } else if ((!convo.contactId && contact) || (!convo.participantEmail && contactEmail)) {
      await db.conversation.update({
        where: { id: convo.id },
        data: {
          ...(!convo.contactId && contact ? { contactId: contact.id } : {}),
          ...(!convo.participantEmail && contactEmail
            ? { participantName, participantEmail: contactEmail }
            : {}),
        },
      }).catch(() => null);
    }

    const msgMeta = JSON.stringify({ fromEmail: from, subject, date, htmlBody: cleanedHtml });
    await db.conversationMessage.create({
      data: {
        conversationId: convo.id,
        sender: from,
        body: bodyStr,
        direction: isSent || isDraft ? 'outbound' : 'inbound',
        status: isDraft ? 'draft' : 'sent',
        externalId: msgId,
        channel: 'email',
        attachments: msgMeta,
        createdAt: validDate,
      },
    });

    // Backfill respects Gmail read state; live mail is new by definition.
    const countUnread = !isSent && !isDraft && folderStatus === 'open' && (mode === 'poll' || labelIds.includes('UNREAD'));
    // Never move lastMessageAt backwards (a continuation chunk imports
    // older mail into threads that may already hold newer messages).
    const prevLast = convo.lastMessageAt ? new Date(convo.lastMessageAt).getTime() : 0;
    await db.conversation.update({
      where: { id: convo.id },
      data: {
        ...(isStarred ? { starred: true } : {}),
        ...(folderStatus !== 'open' ? { status: folderStatus } : {}),
        ...(countUnread ? { unreadCount: { increment: 1 } } : {}),
        ...(validDate.getTime() >= prevLast ? { lastMessageAt: validDate } : {}),
        updatedAt: new Date(),
      },
    });
    return convo;
  });
  if (!convo) return 'duplicate';

  try {
    const { publishConversationEvent } = await import('./realtime.service.js');
    await publishConversationEvent(conn.workspaceId, { type: 'message', conversationId: convo.id, channel: 'email' });
  } catch { /* realtime is best-effort */ }

  if (mode === 'poll') {
    try {
      const { notifyInboxReply } = await import('../notifications/producers.service.js');
      const fromLabel = from.split('<')[0].trim().replace(/^"|"$/g, '') || senderEmail || 'a customer';
      await notifyInboxReply(conn.workspaceId, convo.id, fromLabel, subject);
    } catch (notifyErr) {
      console.warn('[Gmail Poller] Inbox-reply notification failed (non-fatal):', notifyErr);
    }
    try {
      const { handleInboundLeadReply } = await import('../email-marketing/stop-on-reply.service.js');
      await handleInboundLeadReply({
        workspaceId: conn.workspaceId, senderEmail, subject,
        bodySnippet: bodyStr, messageId: msgId, threadId, receivedAt: validDate,
      });
    } catch (replyErr) {
      console.warn('[Gmail Poller] Stop-on-reply handler error (non-fatal):', replyErr);
    }
    try {
      const { maybeSendAutoReply } = await import('./auto-reply.service.js');
      await maybeSendAutoReply({ connectionId: conn.id, conversationId: convo.id, senderEmail, subject, threadId });
    } catch (autoErr) {
      console.warn('[Gmail Poller] Auto-reply handler error (non-fatal):', autoErr);
    }
  }

  return 'imported';
}

/**
 * Backfill of existing INBOX mail: last 90 days, up to 2,000 messages
 * per run, paginated, oldest first within the chunk. Runs on connect
 * and — via the poller — for already-connected mailboxes that never
 * got one (completedAt null), including continuation chunks.
 *
 * Reliability (2026-12-31, "still not showing all my emails"):
 * - The 'syncing' claim carries gmailSyncStartedAt and expires after
 *   GMAIL_SYNC_CLAIM_STALE_MS (heartbeat while running), so a run
 *   killed mid-backfill by a deploy rollover is reclaimable instead
 *   of blocking sync forever. Legacy stuck rows (syncing, no
 *   timestamp) are reclaimable immediately.
 * - Cap continuation: if the window holds more than the per-run cap,
 *   the run stores gmailBackfillMoreAvailable + a date cursor (oldest
 *   listed message) and leaves completedAt null, so the next poll /
 *   Sync now imports the next older chunk (deduped by externalId)
 *   until the window is exhausted. Nothing truncates silently.
 * - Ingest runs GMAIL_BACKFILL_CONCURRENCY thread groups in parallel
 *   (messages within a thread sequential, oldest first); the
 *   per-workspace ingest lock guards contact/conversation creation.
 * Baseline: historyId is captured BEFORE listing and stored after, so
 * mail arriving during backfill is picked up by the poll that follows
 * and nothing double-imports (dedupe covers overlap either way).
 */
export async function backfillGmailInbox(
  connectionId: string,
  opts: { force?: boolean; resetCursor?: boolean; cap?: number } = {},
): Promise<GmailSyncSummary> {
  const summary: GmailSyncSummary = { imported: 0, duplicates: 0, filtered: 0, backfilled: false };
  const cap = opts.cap ?? GMAIL_BACKFILL_CAP;
  // Claim: only one backfill/sync at a time per connection, unless the
  // previous claim is dead (expired or legacy timestamp-less).
  const claim = await db.channelConnection.updateMany({
    where: {
      id: connectionId,
      provider: 'gmail',
      ...(opts.force ? {} : { gmailBackfillCompletedAt: null }),
      ...gmailClaimFreeWhere(),
    },
    data: {
      gmailSyncStatus: 'syncing',
      gmailSyncError: null,
      gmailSyncStartedAt: new Date(),
      ...(opts.resetCursor
        ? { gmailBackfillCursorAt: null, gmailBackfillMoreAvailable: false }
        : {}),
    },
  });
  if (claim.count === 0) {
    // Distinguish "another run holds a fresh claim" from "already
    // completed" so callers can say syncing instead of no-new-mail —
    // and so live polling still proceeds behind a held claim.
    const row = await db.channelConnection.findUnique({
      where: { id: connectionId },
      select: { gmailSyncStatus: true, gmailSyncStartedAt: true, gmailBackfillMoreAvailable: true },
    }).catch(() => null);
    const startedAt = row?.gmailSyncStartedAt ? new Date(row.gmailSyncStartedAt).getTime() : null;
    summary.syncing = row?.gmailSyncStatus === 'syncing'
      && startedAt !== null
      && Date.now() - startedAt < GMAIL_SYNC_CLAIM_STALE_MS;
    summary.moreAvailable = Boolean(row?.gmailBackfillMoreAvailable);
    return summary;
  }

  try {
    const { gmail, conn } = await getAuthenticatedGmail(connectionId);
    const profile = await gmail.users.getProfile({ userId: 'me' });
    const baselineHistoryId = String(profile.data.historyId);
    summary.historyId = baselineHistoryId;

    // All-mail mode lists the whole INBOX (spam/trash are never in
    // INBOX; excluded explicitly anyway). Opted-out accounts keep the
    // category exclusions so their backfill matches their poll filter.
    const allMail = conn.allowColdInbound ?? true;
    const cursorAt = opts.resetCursor ? null : (conn.gmailBackfillCursorAt ?? null);
    const cursorEpoch = cursorAt ? Math.floor(new Date(cursorAt).getTime() / 1000) : null;
    // Continuation: resume strictly older than the previous chunk's
    // oldest message. before:<epoch+1> re-includes that boundary
    // second; dedupe skips what already imported.
    const beforeClause = cursorEpoch !== null ? ` before:${cursorEpoch + 1}` : '';
    // in:anywhere so Sent/Starred/Drafts/Spam/Trash sync too, not
    // just INBOX (2027-01-01 folder fix). Opted-out accounts keep the
    // category exclusions for inbox mail; their own sent/starred
    // still comes through via label handling in ingest.
    const listQuery = (allMail
      ? `in:anywhere newer_than:${GMAIL_BACKFILL_DAYS}d`
      : `in:anywhere newer_than:${GMAIL_BACKFILL_DAYS}d -category:promotions -category:social -category:updates -category:forums`)
      + beforeClause;

    const listed: Array<{ id: string; threadId: string }> = [];
    let pageToken: string | undefined;
    let hasMorePages = false;
    while (listed.length < cap) {
      const page = await gmail.users.messages.list({
        userId: 'me',
        q: listQuery,
        maxResults: Math.min(100, cap - listed.length),
        ...(pageToken ? { pageToken } : {}),
      });
      for (const m of page.data.messages ?? []) {
        if (m.id) listed.push({ id: m.id, threadId: m.threadId ?? m.id });
      }
      pageToken = page.data.nextPageToken ?? undefined;
      hasMorePages = Boolean(pageToken);
      if (!pageToken) break;
    }
    const capHit = hasMorePages && listed.length >= cap;

    // Group by thread (list is newest-first): threads ingest in
    // parallel, messages within a thread oldest-first, so a thread's
    // conversation is created once and lastMessageAt ends newest.
    const byThread = new Map<string, string[]>();
    for (const m of listed) {
      const group = byThread.get(m.threadId) ?? [];
      group.push(m.id);
      byThread.set(m.threadId, group);
    }
    const groups = [...byThread.values()].map(ids => ids.reverse());
    let processed = 0;
    let nextGroup = 0;
    const worker = async () => {
      while (nextGroup < groups.length) {
        const group = groups[nextGroup++];
        for (const msgId of group) {
          const result = await ingestGmailMessage(gmail, conn, msgId, 'backfill');
          if (result === 'imported') summary.imported++;
          else if (result === 'duplicate') summary.duplicates++;
          else if (result === 'filtered') summary.filtered++;
          processed++;
          if (processed % 100 === 0) {
            // Heartbeat: a long chunk must not look like a dead claim.
            await db.channelConnection.updateMany({
              where: { id: connectionId, gmailSyncStatus: 'syncing' },
              data: { gmailSyncStartedAt: new Date() },
            }).catch(() => null);
          }
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(GMAIL_BACKFILL_CONCURRENCY, groups.length) }, worker),
    );

    // Cap continuation cursor: internalDate of the oldest listed
    // message (last in newest-first order). If that lookup fails we
    // still flag moreAvailable; the next run rescans deduped rather
    // than pretending the window is done.
    let nextCursorAt: Date | null = null;
    if (capHit && listed.length > 0) {
      try {
        const oldest = await gmail.users.messages.get({
          userId: 'me', id: listed[listed.length - 1].id, format: 'metadata',
        });
        const internal = Number(oldest.data.internalDate);
        if (Number.isFinite(internal) && internal > 0) {
          nextCursorAt = new Date(internal);
          // Guarantee progress even if >cap messages share one second.
          if (cursorEpoch !== null && Math.floor(internal / 1000) >= cursorEpoch) {
            nextCursorAt = new Date((cursorEpoch - 1) * 1000);
            console.warn(`[Gmail Backfill] connection ${connectionId}: continuation cursor forced past a >${cap}-message second`);
          }
        }
      } catch (cursorErr: any) {
        console.warn(`[Gmail Backfill] connection ${connectionId}: cursor lookup failed, next run rescans deduped:`, cursorErr?.message);
      }
    }

    await db.channelConnection.update({
      where: { id: connectionId },
      data: {
        gmailHistoryId: baselineHistoryId,
        // completedAt only when the whole window is in; while more
        // remains it stays null so the poller auto-continues.
        gmailBackfillCompletedAt: capHit ? null : new Date(),
        gmailBackfillMoreAvailable: capHit,
        gmailBackfillCursorAt: capHit ? nextCursorAt : null,
        gmailBackfillImported: { increment: summary.imported },
        gmailSyncStatus: 'idle',
        gmailSyncError: null,
        gmailSyncStartedAt: null,
        lastPolledAt: new Date(),
      },
    });
    summary.backfilled = true;
    summary.moreAvailable = capHit;
    console.log(`[Gmail Backfill] connection ${connectionId}: imported ${summary.imported}, duplicates ${summary.duplicates}, filtered ${summary.filtered}${capHit ? `, cap ${cap} hit — more mail available, next sync continues` : ''}`);
    return summary;
  } catch (err: any) {
    console.error(`[Gmail Backfill] connection ${connectionId} failed:`, err);
    await db.channelConnection.update({
      where: { id: connectionId },
      data: {
        gmailSyncStatus: 'error',
        gmailSyncError: String(err?.message ?? err).slice(0, 500),
        gmailSyncStartedAt: null,
        lastPolledAt: new Date(),
      },
    }).catch(() => null);
    throw err;
  }
}

/** Called by the Gmail poller every 2 minutes (and once on boot). */
export async function fetchGmailHistory(connectionId: string): Promise<GmailSyncSummary> {
  const summary: GmailSyncSummary = { imported: 0, duplicates: 0, filtered: 0, backfilled: false };
  const { gmail, conn } = await getAuthenticatedGmail(connectionId);

  let startHistoryId: string | null = conn.gmailHistoryId ?? null;

  // Never backfilled (new connect, connected before backfill shipped,
  // marker reset by migration, or a cap-continuation chunk remains):
  // import existing mail first. Live polling then STILL proceeds from
  // the baseline — including when another run holds the backfill
  // claim, so a long/stuck backfill can never stall new mail.
  if (!conn.gmailBackfillCompletedAt) {
    const backfill = await backfillGmailInbox(connectionId);
    summary.imported += backfill.imported;
    summary.duplicates += backfill.duplicates;
    summary.filtered += backfill.filtered;
    summary.backfilled = backfill.backfilled;
    summary.syncing = backfill.syncing;
    summary.moreAvailable = backfill.moreAvailable;
    if (backfill.historyId) startHistoryId = backfill.historyId;
    if (!startHistoryId) return summary; // claim held, no baseline yet
  }

  if (!startHistoryId) {
    const profile = await gmail.users.getProfile({ userId: 'me' });
    await db.channelConnection.update({
      where: { id: conn.id },
      data: { gmailHistoryId: profile.data.historyId!, lastPolledAt: new Date() },
    });
    return summary;
  }

  let historyRes;
  try {
    const pages: any[] = [];
    let pageToken: string | undefined;
    do {
      const page = await gmail.users.history.list({
        userId: 'me',
        startHistoryId,
        historyTypes: ['messageAdded'],
        ...(pageToken ? { pageToken } : {}),
      });
      pages.push(page);
      pageToken = page.data.nextPageToken ?? undefined;
    } while (pageToken);
    historyRes = { data: { history: pages.flatMap((pg: any) => pg.data.history ?? []), historyId: pages[pages.length - 1]?.data.historyId } };
  } catch (err: any) {
    if (err.code === 404) {
      // historyId expired — re-baseline via a forced fresh backfill
      // scan so the gap window is imported (deduped) instead of
      // silently skipped.
      const backfill = await backfillGmailInbox(connectionId, { force: true, resetCursor: true });
      summary.imported += backfill.imported;
      summary.duplicates += backfill.duplicates;
      summary.filtered += backfill.filtered;
      summary.backfilled = backfill.backfilled;
      summary.syncing = backfill.syncing;
      summary.moreAvailable = backfill.moreAvailable;
      return summary;
    }
    // Record the error without clobbering a concurrent backfill's
    // live 'syncing' claim.
    await db.channelConnection.updateMany({
      where: { id: conn.id, OR: [{ gmailSyncStatus: null }, { gmailSyncStatus: { not: 'syncing' } }] },
      data: { gmailSyncStatus: 'error', gmailSyncError: String(err?.message ?? err).slice(0, 500), lastPolledAt: new Date() },
    }).catch(() => null);
    throw err;
  }

  const history = historyRes.data.history ?? [];
  const newHistoryId = historyRes.data.historyId ?? startHistoryId;
  for (const item of history) {
    for (const added of item.messagesAdded ?? []) {
      const msgId = added.message?.id;
      if (!msgId) continue;
      const result = await ingestGmailMessage(gmail, conn, msgId, 'poll');
      if (result === 'imported') summary.imported++;
      else if (result === 'duplicate') summary.duplicates++;
      else if (result === 'filtered') summary.filtered++;
    }
  }

  await db.channelConnection.update({
    where: { id: conn.id },
    data: { gmailHistoryId: String(newHistoryId), lastPolledAt: new Date() },
  });
  // Clear sync status only if no backfill claim is live — a poll must
  // never mark a running backfill idle (that would reopen the claim).
  await db.channelConnection.updateMany({
    where: { id: conn.id, OR: [{ gmailSyncStatus: null }, { gmailSyncStatus: { not: 'syncing' } }] },
    data: { gmailSyncStatus: 'idle', gmailSyncError: null, gmailSyncStartedAt: null },
  }).catch(() => null);
  return summary;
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
