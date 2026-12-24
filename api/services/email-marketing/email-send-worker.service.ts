/**
 * Email Send Worker — Email Marketing Module
 *
 * BullMQ queue "email-marketing-send" processes individual recipient sends for
 * both campaign broadcasts and automation step emails.
 *
 * Per-send pipeline:
 *   1. Verify workspace still exists (tombstone guard)
 *   2. Load contact data
 *   3. Check suppression list & subscription status → skip if suppressed
 *   4. Compile block JSON → MJML → email-safe HTML (per-recipient personalization)
 *   5. Send via the Gmail channel (sendGmailMessage, workspace Gmail OAuth
 *      connection) with the locked footer unsubscribe link
 *   6. Record CampaignRecipient status + EmailEvent
 *
 * Rate limiting: reads RESEND_RATE_LIMIT_PER_SECOND (default 10) from env
 * (vestigial name — the value is a plain send rate limit, not a Resend use).
 * Retries: up to 3 retries with exponential backoff starting at 30 seconds.
 * One failed recipient never blocks the rest of the batch.
 */

import { Queue, Worker, type Job } from 'bullmq';
import Redis from 'ioredis';
import { db } from '../../../infrastructure/database/client.js';
import { env } from '../../../infrastructure/config/env.js';
import { isEmailSuppressed } from './audience.service.js';
import { EmailEventType, SubscriptionStatus } from '@prisma/client';
import { createUnsubscribeToken, createClickTrackingSignature } from '../../lib/crypto-tokens.js';

// ── Queue setup ───────────────────────────────────────────────────────────────

const redisConnection = env.REDIS_URL
  ? new Redis(env.REDIS_URL, { maxRetriesPerRequest: null })
  : null;

const QUEUE_NAME = 'email-marketing-send';
const RATE_LIMIT_PER_SECOND = env.RESEND_RATE_LIMIT_PER_SECOND ?? 10;

/**
 * The BullMQ queue for all email marketing sends.
 * Exported so campaigns.service.ts can enqueue jobs.
 */
export const emailMarketingSendQueue = redisConnection
  ? new Queue(QUEUE_NAME, {
      connection: redisConnection as any,
      defaultJobOptions: {
        attempts: 4, // initial attempt + 3 retries
        backoff: { type: 'exponential', delay: 30_000 },
        removeOnComplete: { count: 200 },
        removeOnFail: false,
      },
    })
  : ({
      // Phase 6: in-process queue when Redis is absent (single-instance
      // deploys). Previously this was a mock that silently dropped every
      // campaign send. Jobs now actually run, serially, in this process;
      // a restart mid-batch loses queued jobs (recipients stay PENDING
      // and campaign resume re-enqueues them). Multi-instance needs Redis.
      add: async (_name: string, data: EmailSendJobData, _opts?: any) => {
        const id = 'inproc-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
        inProcessChain = inProcessChain.then(async () => {
          const result = await processEmailSendJobDirectly(data);
          if (!result.ok && !result.deferred) {
            console.error(`[InProcessEmailQueue] send failed for recipient ${data.campaignRecipientId}: ${result.error ?? 'unknown'}`);
          }
        }).catch((err) => console.error('[InProcessEmailQueue]', err));
        return { id };
      },
    } as any);

let inProcessChain: Promise<void> = Promise.resolve();

// ── Job payload type ──────────────────────────────────────────────────────────

export interface EmailSendJobData {
  workspaceId: string;
  campaignId?: string;
  automationEnrollmentId?: string;
  campaignRecipientId: string;
  contactId: string;
  type: 'CAMPAIGN' | 'AUTOMATION';
  subject?: string;
  fromName?: string;
  fromEmail?: string;
  overrideBody?: string;
  overrideHtml?: string;
  stepIndex?: number;
  threadId?: string;
  inReplyTo?: string;
  references?: string;
}

export async function processEmailSendJobDirectly(data: EmailSendJobData): Promise<{ ok: boolean; error?: string; deferred?: boolean }> {
  // In direct mode we always run as if it's the final attempt so errors mark
  // the recipient FAILED rather than re-throwing and blocking the rest of the batch.
  const fakeJob = {
    id: `direct-${Date.now()}`,
    data,
    attemptsMade: 3,  // treat as last attempt so catch block calls markRecipientFailed
    opts: { attempts: 4 },
  } as any;
  try {
    await processEmailSendJob(fakeJob);
    const recipient = await db.campaignRecipient.findFirst({ where: { id: data.campaignRecipientId }, select: { status: true } }).catch(() => null);
    if (recipient?.status === 'SENT') return { ok: true };
    if (recipient?.status === 'DEFERRED_DAILY_LIMIT' || recipient?.status === 'PENDING') {
      return { ok: false, deferred: true, error: recipient.status };
    }
    return { ok: false, error: recipient?.status || 'Recipient was not sent' };
  } catch (err: any) {
    // Should not reach here since last-attempt catches and marks FAILED, but be safe
    console.error(`[processEmailSendJobDirectly] Unexpected throw for contact ${data.contactId}:`, err.message);
    try {
      await db.campaignRecipient.updateMany({
        where: { id: data.campaignRecipientId },
        data: { status: `FAILED:${String(err.message).slice(0, 100)}` },
      });
    } catch {
      // ignore
    }
    return { ok: false, error: err.message };
  }
}

// ── Worker processor ──────────────────────────────────────────────────────────

async function processEmailSendJob(job: Job<EmailSendJobData>): Promise<void> {
  const {
    workspaceId,
    campaignId,
    campaignRecipientId,
    contactId,
    automationEnrollmentId,
    type,
    subject: overrideSubject,
    fromName,
    fromEmail,
    overrideBody,
    overrideHtml,
    stepIndex,
    threadId,
    inReplyTo,
    references,
  } = job.data;

  // ── 1. Workspace tombstone guard ──────────────────────────────────────────
  const workspace = await db.workspace.findFirst({
    where: { id: workspaceId },
    select: { id: true, name: true },
  });
  if (!workspace) {
    console.warn(`[EmailSendWorker] Workspace ${workspaceId} not found — skipping job ${job.id}`);
    return; // Workspace was deleted — discard silently
  }

  // ── 1b. Create-with-AI pause/cancel guard (M3, spec §13) ──────────────────
  // Pause and cancel stop all unsent emails immediately. The recipient stays
  // PENDING so a resume can re-queue it; nothing is marked sent.
  if (campaignId) {
    const campaign = await db.campaign.findFirst({
      where: { id: campaignId, workspaceId },
      select: { status: true },
    });
    if (campaign && (campaign.status === 'PAUSED' || campaign.status === 'CANCELLED')) {
      console.log(`[EmailSendWorker] Skipping job ${job.id} — campaign ${campaign.status}`);
      return;
    }
  }

  // ── 2. Load contact ───────────────────────────────────────────────────────
  const contact = await db.contact.findFirst({
    where: { id: contactId, workspaceId },
  });
  if (!contact || !contact.email) {
    await markRecipientFailed(campaignRecipientId, 'Contact not found or has no email');
    return;
  }

  // ── 3. Suppression + subscription check ──────────────────────────────────
  const suppressed = await isEmailSuppressed(workspaceId, contact.email);
  if (suppressed) {
    await markRecipientSkipped(campaignRecipientId, 'SUPPRESSED');
    console.log(`[EmailSendWorker] Skipping ${contact.email} — suppressed`);
    return;
  }

  // Check if contact explicitly unsubscribed
  const unsubscribedMembership = await db.contactListMembership.findFirst({
    where: {
      workspaceId,
      contactId,
      status: SubscriptionStatus.UNSUBSCRIBED,
    },
  });
  if (unsubscribedMembership) {
    await markRecipientSkipped(campaignRecipientId, 'UNSUBSCRIBED');
    console.log(`[EmailSendWorker] Skipping ${contact.email} — unsubscribed`);
    return;
  }

  // ── 4. Load campaign & compile HTML ──────────────────────────────────────
  let emailHtml: string;
  let emailSubject: string;
  let sendFromName = fromName || 'Stone AIO';
  let bj: any = null;

  if (type === 'CAMPAIGN' && campaignId) {
    const campaign = await db.campaign.findFirst({
      where: { id: campaignId, workspaceId },
    });
    if (!campaign) {
      await markRecipientFailed(campaignRecipientId, 'Campaign not found');
      return;
    }

    const recipient = await db.campaignRecipient.findFirst({
      where: { id: campaignRecipientId },
      select: { variant: true },
    }).catch(() => null);

    const variant = recipient?.variant || 'A';
    const abConfig = (campaign.abTestConfig as any);
    const isAbTest = abConfig && abConfig.enabled;

    let rawBody = '';
    bj = campaign.blockJson as any;

    if (overrideHtml) {
      rawBody = overrideHtml;
      emailSubject = overrideSubject || campaign.subject;
    } else if (overrideBody) {
      rawBody = overrideBody;
      emailSubject = overrideSubject || campaign.subject;
    } else if (isAbTest && variant === 'B') {
      if (abConfig.bodyHtmlB && abConfig.bodyHtmlB.trim()) {
        rawBody = abConfig.bodyHtmlB;
      } else if (typeof bj === 'string') {
        rawBody = bj;
      } else if (bj?.html) {
        rawBody = bj.html;
      } else if (bj?.body) {
        rawBody = bj.body;
      } else if (bj?.text) {
        rawBody = bj.text;
      }
      emailSubject = overrideSubject || abConfig.subjectB || campaign.subject;
      if (abConfig.fromNameB) {
        sendFromName = abConfig.fromNameB;
      } else if (bj?.sender?.fromName) {
        sendFromName = bj.sender.fromName;
      }
    } else if (isAbTest && variant === 'A') {
      if (abConfig.bodyHtmlA && abConfig.bodyHtmlA.trim()) {
        rawBody = abConfig.bodyHtmlA;
      } else if (typeof bj === 'string') {
        rawBody = bj;
      } else if (bj?.html) {
        rawBody = bj.html;
      } else if (bj?.body) {
        rawBody = bj.body;
      } else if (bj?.text) {
        rawBody = bj.text;
      }
      emailSubject = overrideSubject || abConfig.subjectA || campaign.subject;
      if (abConfig.fromNameA) {
        sendFromName = abConfig.fromNameA;
      } else if (bj?.sender?.fromName) {
        sendFromName = bj.sender.fromName;
      }
    } else {
      if (typeof bj === 'string') {
        rawBody = bj;
      } else if (bj?.html) {
        rawBody = bj.html;
      } else if (bj?.body) {
        rawBody = bj.body;
      } else if (bj?.text) {
        rawBody = bj.text;
      }
      emailSubject = overrideSubject || campaign.subject;
      if (bj?.sender?.fromName) {
        sendFromName = bj.sender.fromName;
      }
    }

    if (!rawBody.trim()) {
      rawBody = emailSubject || campaign.subject || 'Campaign Message';
    }

    // Item 1.8: shared placeholder replacement, incl.
    // {{contact.first_name | fallback:"there"}} in subject and body.
    // A known first name wins; otherwise the author's fallback applies
    // (legacy {{first_name}} with no fallback keeps the old 'there').
    const { replaceEmailPlaceholders } = await import('./mjml-compiler.service.js');
    const unsubscribeUrl = buildUnsubscribeUrl(workspaceId, contactId);
    const placeholderCtx = {
      contact: {
        first_name: contact.firstName || null,
        last_name: contact.lastName || null,
        email: contact.email || null,
        phone: contact.phone || null,
      },
      businessName: (contact as any).company?.name || (contact as any).businessName || null,
      unsubscribeUrl,
    };
    const withLegacyFirstName = (text: string) =>
      replaceEmailPlaceholders(
        text.replace(
          /\{\{\s*(?:contact\.)?(?:first_name|firstName)\s*\}\}/gi,
          '{{contact.first_name | fallback:"there"}}',
        ),
        placeholderCtx,
      );
    emailHtml = withLegacyFirstName(rawBody);
    emailSubject = withLegacyFirstName(emailSubject);

    if (!emailHtml.includes('<') || !emailHtml.includes('>')) {
      emailHtml = `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 15px; color: #111827; line-height: 1.6;">${emailHtml.replace(/\n/g, '<br/>')}</div>`;
    }

    if (type === 'CAMPAIGN') {
      // Item 1.7 final guard: no business postal address = no send, even
      // for resumed/scheduled/queued recipients. Footer carries the real
      // address (once) plus the unsubscribe link.
      const { getWorkspaceMailingAddress, appendMailingAddressFooterHtml, MissingMailingAddressError } =
        await import('./mailing-address.js');
      const mailingAddress = await getWorkspaceMailingAddress(workspaceId);
      if (!mailingAddress) {
        await markRecipientFailed(campaignRecipientId, new MissingMailingAddressError().message);
        return;
      }
      emailHtml = appendMailingAddressFooterHtml(emailHtml, mailingAddress);
      if (!emailHtml.includes(unsubscribeUrl)) {
        const footer = `<p style="font-size: 12px; color: #9ca3af; margin-top: 24px;"><a href="${unsubscribeUrl}" style="color: #9ca3af; text-decoration: underline;">Unsubscribe</a></p>`;
        if (emailHtml.includes('</body>')) {
          emailHtml = emailHtml.replace('</body>', `${footer}</body>`);
        } else {
          emailHtml = `${emailHtml}${footer}`;
        }
      }
    }
  } else {
    // Automation step email — subject and HTML passed directly, with the
    // same placeholder replacement as campaigns (item 1.8) and the postal
    // address appended when on file (item 1.7).
    const { replaceEmailPlaceholders } = await import('./mjml-compiler.service.js');
    const autoCtx = {
      contact: {
        first_name: contact.firstName || null,
        last_name: contact.lastName || null,
        email: contact.email || null,
        phone: contact.phone || null,
      },
      unsubscribeUrl: buildUnsubscribeUrl(workspaceId, contactId),
    };
    emailHtml = replaceEmailPlaceholders(
      overrideHtml || overrideBody || '<p>Automation email content unavailable</p>', autoCtx);
    emailSubject = replaceEmailPlaceholders(overrideSubject || 'Message from Stone AIO', autoCtx);
    const { getWorkspaceMailingAddress, appendMailingAddressFooterHtml } =
      await import('./mailing-address.js');
    const autoAddress = await getWorkspaceMailingAddress(workspaceId).catch(() => null);
    if (autoAddress) emailHtml = appendMailingAddressFooterHtml(emailHtml, autoAddress);
  }

  // ── 4b. Inject Open & Click Tracking ────────────────────────────────────
  const trackingEnabled = (type === 'CAMPAIGN' ? (bj?.tracking?.clicks !== false && bj?.tracking?.opens !== false) : true);
  if (trackingEnabled && emailHtml) {
    const baseUrl = env.PUBLIC_APP_URL || process.env.PUBLIC_APP_URL || env.VITE_APP_URL || 'http://localhost:4000';

    // 0. Auto-convert plain URLs not already inside an <a> tag
    emailHtml = emailHtml.replace(/(^|[^"'>=/])((https?:\/\/|www\.)[a-zA-Z0-9\-._~:/?#[\]@!$&'()*+,;=]+)/gi, (match, prefix, url) => {
      const href = url.startsWith('www.') ? `https://${url}` : url;
      return `${prefix}<a href="${href}">${url}</a>`;
    });

    // 1. Rewrite <a href="..."> links for Click Tracking
    emailHtml = emailHtml.replace(/<a\s+(?:[^>]*?\s+)?href=["']([^"']+)["']([^>]*)>/gi, (match, href, rest) => {
      if (
        !href ||
        href.startsWith('mailto:') ||
        href.startsWith('tel:') ||
        href.startsWith('#') ||
        href.includes('/unsubscribe') ||
        href.includes('/api/email-marketing/track')
      ) {
        return match;
      }

      const encodedUrl = encodeURIComponent(href);
      const sig = createClickTrackingSignature({ url: href, workspaceId, contactId });
      const trackingUrl = `${baseUrl}/api/email-marketing/track/click?url=${encodedUrl}&w=${encodeURIComponent(workspaceId)}&c=${encodeURIComponent(contactId)}&cmp=${encodeURIComponent(campaignId || '')}&ae=${encodeURIComponent(automationEnrollmentId || '')}&sig=${encodeURIComponent(sig)}`;
      return `<a href="${trackingUrl}"${rest}>`;
    });

    // 2. Append Open Tracking 1x1 Pixel
    const openPixelUrl = `${baseUrl}/api/email-marketing/track/open?w=${encodeURIComponent(workspaceId)}&c=${encodeURIComponent(contactId)}&cmp=${encodeURIComponent(campaignId || '')}&ae=${encodeURIComponent(automationEnrollmentId || '')}`;
    const openPixelTag = `<img src="${openPixelUrl}" width="1" height="1" alt="" style="display:none;width:1px;height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;" />`;

    if (emailHtml.includes('</body>')) {
      emailHtml = emailHtml.replace('</body>', `${openPixelTag}</body>`);
    } else {
      emailHtml = `${emailHtml}${openPixelTag}`;
    }
  }

  // ── 5. Select Outbound Mailbox from Multi-Inbox Pool ───────────────────
  const {
    selectNextMailbox,
    recordSendSuccess,
    recordSendBounce,
    recordSendAuthError,
  } = await import('./mailbox-pool.service.js');

  const mailbox = await selectNextMailbox(workspaceId);

  if (mailbox) {
    try {
      let messageId: string | null = null;
      const plainText = emailHtml.replace(/<[^>]*>?/gm, '').trim();
      // M7: cold outreach sends plain text only (no HTML part, no images).
      const { isColdCampaign } = await import('./cold-outreach.service.js');
      const cold = campaignId ? await isColdCampaign(workspaceId, campaignId).catch(() => false) : false;

      if (mailbox.provider === 'outlook') {
        const { sendOutlookMessage } = await import('../channels/outlook.service.js');
        const result = await sendOutlookMessage(
          mailbox.id,
          contact.email,
          emailSubject,
          cold ? plainText : emailHtml,
          threadId,
        );
        messageId = result.conversationId || null;
      } else {
        const { sendGmailMessage } = await import('../channels/gmail.service.js');
        const result = await sendGmailMessage(
          mailbox.id,
          contact.email,
          emailSubject,
          plainText,
          threadId,
          cold ? undefined : emailHtml,
          sendFromName,
          inReplyTo,
          references,
          cold,
          buildUnsubscribeUrl(workspaceId, contactId),
        );
        messageId = result.messageId || null;
      }

      // Record send success & quota increment for this mailbox
      await recordSendSuccess(mailbox.id);
      await markRecipientSent(campaignRecipientId, messageId, mailbox.id);

      await db.emailEvent.create({
        data: {
          workspaceId,
          contactId,
          campaignId: campaignId || null,
          automationEnrollmentId: automationEnrollmentId || null,
          eventType: EmailEventType.SENT,
        },
      });

      try {
        const stepLabel = stepIndex !== undefined ? ` Step ${stepIndex + 1}` : '';
        await db.contactEvent.create({
          data: {
            contactId,
            type: 'email',
            title: `Campaign${stepLabel}: ${emailSubject}`,
            content: emailHtml,
            metadataJson: JSON.stringify({
              campaignId,
              provider: mailbox.provider,
              mailboxEmail: mailbox.email,
              messageId,
              threadId: threadId || messageId,
              stepIndex,
            }),
          },
        });
      } catch {
        // ignore
      }

      await db.contact.updateMany({
        where: { id: contactId, workspaceId },
        data: {
          totalEmailsReceived: { increment: 1 },
          lastContactedAt: new Date(),
        },
      });

      return;
    } catch (sendErr: any) {
      console.error(`[EmailSendWorker] Send failed for ${contact.email} via ${mailbox.email}:`, sendErr.message);

      // Track bounce or auth error
      if (sendErr.message?.toLowerCase().includes('bounce') || sendErr.message?.toLowerCase().includes('undeliver')) {
        await recordSendBounce(mailbox.id);
      } else {
        await recordSendAuthError(mailbox.id, sendErr.message);
      }

      const errorMsg = `Outreach send failed: ${sendErr.message}`;
      if (job.attemptsMade >= (job.opts.attempts ?? 4) - 1) {
        await markRecipientFailed(campaignRecipientId, errorMsg);
        return;
      }
      throw new Error(errorMsg);
    }
  } else {
    // Check if mailboxes exist but all daily quotas are exhausted
    const allMailboxes = await db.channelConnection.findMany({
      where: { workspaceId, provider: { in: ['gmail', 'outlook'] } },
      select: { id: true, dailySendLimit: true, sentTodayCount: true, status: true },
    });

    const isQuotaExhausted = allMailboxes.some(m => m.sentTodayCount >= m.dailySendLimit);

    if (isQuotaExhausted) {
      // Defer to next day instead of failing
      console.warn(`[EmailSendWorker] Workspace ${workspaceId} reached daily mailbox quota. Deferring recipient ${campaignRecipientId}.`);
      await db.campaignRecipient.updateMany({
        where: { id: campaignRecipientId },
        data: { status: 'DEFERRED_DAILY_LIMIT' },
      });
      return;
    }

    const errorMsg = 'No active Gmail or Outlook mailbox connected for this workspace. Please connect a mailbox in Settings.';
    if (job.attemptsMade >= (job.opts.attempts ?? 4) - 1) {
      await markRecipientFailed(campaignRecipientId, errorMsg);
      return;
    }
    throw new Error(errorMsg);
  }
}

export function buildUnsubscribeUrl(workspaceId: string, contactId: string): string {
  const baseUrl = env.PUBLIC_APP_URL || process.env.PUBLIC_APP_URL || env.VITE_APP_URL || 'http://localhost:4000';
  const token = createUnsubscribeToken(workspaceId, contactId);
  return `${baseUrl}/unsubscribe/${token}`;
}

function parseCustomFields(customFieldsJson: string | null | undefined): Record<string, any> {
  if (!customFieldsJson) return {};
  try {
    return JSON.parse(customFieldsJson);
  } catch {
    return {};
  }
}

async function markRecipientSent(recipientId: string, resendMessageId: string | null, channelConnectionId?: string) {
  await db.campaignRecipient.updateMany({
    where: { id: recipientId },
    data: {
      status: 'SENT',
      sentAt: new Date(),
      resendMessageId,
      ...(channelConnectionId ? { channelConnectionId } : {}),
    },
  });
}

async function markRecipientFailed(recipientId: string, reason: string) {
  await db.campaignRecipient.updateMany({
    where: { id: recipientId },
    data: { status: `FAILED:${reason.slice(0, 100)}` },
  });
}

async function markRecipientSkipped(recipientId: string, reason: string) {
  await db.campaignRecipient.updateMany({
    where: { id: recipientId },
    data: { status: `SKIPPED:${reason}` },
  });
}

// ── Worker bootstrap ──────────────────────────────────────────────────────────

/**
 * Starts the email-marketing-send BullMQ worker.
 * Called once at server startup from server.ts.
 */
export function startEmailSendWorker(): void {
  if (!redisConnection) {
    console.warn('[EmailSendWorker] REDIS_URL not set — in-process send queue (single instance only; set REDIS_URL for multi-instance)');
    return;
  }

  const worker = new Worker(QUEUE_NAME, processEmailSendJob, {
    connection: redisConnection as any,
    concurrency: 5,
    limiter: {
      max: RATE_LIMIT_PER_SECOND,
      duration: 1000, // per second
    },
  });

  worker.on('failed', (job, err) => {
    console.error(`[EmailSendWorker] Job ${job?.id} permanently failed:`, err.message);
  });

  worker.on('completed', (job) => {
    if (env.NODE_ENV !== 'production') {
      console.log(`[EmailSendWorker] Job ${job?.id} completed`);
    }
  });

  console.log(`[EmailSendWorker] Started. Rate limit: ${RATE_LIMIT_PER_SECOND} emails/sec`);
}
