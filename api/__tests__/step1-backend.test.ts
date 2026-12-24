import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Completion-outline Step 1 backend items 1.7 + 1.8:
 * postal address on campaign/test email, placeholder replacement in
 * sender/preview. (1.2 lives in recipes.test.ts, 1.3 in
 * middleware/__tests__/workspace-race.test.ts.)
 */

const state = vi.hoisted(() => ({
  profile: null as any,
  campaign: null as any,
  contact: null as any,
  recipientStatus: 'PENDING',
  gmailCalls: [] as any[][],
}));

vi.mock('../../infrastructure/database/client.js', () => ({
  db: {
    workspace: {
      findFirst: async () => ({ id: 'ws1', name: 'Bright Plumbing', plan: 'complete', subscriptionStatus: 'active', ownerId: 'user1' }),
      findUnique: async () => ({ id: 'ws1', name: 'Bright Plumbing', plan: 'complete', subscriptionStatus: 'active', ownerId: 'user1' }),
    },
    businessProfile: { findUnique: async () => state.profile },
    campaign: {
      findFirst: async () => state.campaign,
      updateMany: async () => ({ count: 1 }),
    },
    contact: {
      findFirst: async () => state.contact,
      updateMany: async () => ({ count: 1 }),
    },
    campaignRecipient: {
      findFirst: async () => ({ id: 'rec1', variant: 'A', status: state.recipientStatus }),
      updateMany: async ({ data }: any) => { if (data.status) state.recipientStatus = data.status; return { count: 1 }; },
      deleteMany: async () => ({ count: 0 }),
      count: async () => 0,
    },
    contactListMembership: { findFirst: async () => null },
    suppressionEntry: { findFirst: async () => null },
    channelConnection: { findMany: async () => [], findFirst: async () => null },
    emailEvent: { create: async () => ({}) },
    contactEvent: { create: async () => ({}) },
    campaignEmail: { updateMany: async () => ({ count: 0 }) },
    emailList: { findFirst: async () => null },
    segment: { findFirst: async () => null },
    smartList: { findFirst: async () => null },
    workspaceAccessGrant: { findFirst: async () => null },
  },
}));

vi.mock('../services/email-marketing/mailbox-pool.service.js', () => ({
  selectNextMailbox: vi.fn(async () => ({ id: 'mb1', provider: 'gmail', email: 'owner@example.com' })),
  getWorkspaceOutreachCapacity: vi.fn(async () => ({ activeMailboxes: 1, totalDailyLimit: 100, remainingToday: 100 })),
  recordSendSuccess: vi.fn(async () => undefined),
  recordSendBounce: vi.fn(async () => undefined),
  recordSendAuthError: vi.fn(async () => undefined),
}));
vi.mock('../services/channels/gmail.service.js', () => ({
  sendGmailMessage: vi.fn(async (...args: any[]) => {
    state.gmailCalls.push(args);
    return { messageId: 'msg-1', threadId: null };
  }),
}));

import { replaceEmailPlaceholders } from '../services/email-marketing/mjml-compiler.service';
import {
  appendMailingAddressFooterHtml,
  MissingMailingAddressError,
} from '../services/email-marketing/mailing-address';
import { previewCampaignHtml, sendCampaign, scheduleCampaign } from '../services/email-marketing/campaigns.service';
import { processEmailSendJobDirectly } from '../services/email-marketing/email-send-worker.service';

const ADDRESS = { businessName: 'Bright Plumbing', physicalAddress: '1 Main St, Austin, TX 78701' };

beforeEach(() => {
  state.profile = { ...ADDRESS };
  state.campaign = {
    id: 'camp1', workspaceId: 'ws1', name: 'Promo', status: 'DRAFT',
    subject: 'Hi {{contact.first_name | fallback:"there"}}',
    blockJson: { html: '<p>Hi {{contact.first_name | fallback:"there"}},</p><p>Book now.</p>' },
    listId: null, segmentId: null, smartListId: null, abTestConfig: null,
  };
  state.contact = {
    id: 'ct1', workspaceId: 'ws1', firstName: 'Alice', lastName: 'Freeman',
    email: 'alice@example.com', phone: null,
  };
  state.recipientStatus = 'PENDING';
  state.gmailCalls.splice(0);
});

describe('placeholder replacement (1.8)', () => {
  it('contact.first_name with fallback: name wins, fallback when unknown', () => {
    const tpl = 'Hi {{contact.first_name | fallback:"there"}},';
    expect(replaceEmailPlaceholders(tpl, { contact: { first_name: 'Alice' } })).toBe('Hi Alice,');
    expect(replaceEmailPlaceholders(tpl, { contact: { first_name: null } })).toBe('Hi there,');
    expect(replaceEmailPlaceholders(tpl, { contact: {} })).toBe('Hi there,');
  });

  it('legacy tags resolve; unknown tags stay untouched', () => {
    expect(replaceEmailPlaceholders('Hi {{first_name}} {{bogus}}', { contact: { first_name: 'Al' } }))
      .toBe('Hi Al {{bogus}}');
  });
});

describe('mailing address footer (1.7)', () => {
  it('appends business name + address exactly once', () => {
    const once = appendMailingAddressFooterHtml('<p>Hello</p>', ADDRESS);
    expect(once).toContain('Bright Plumbing · 1 Main St, Austin, TX 78701');
    expect(appendMailingAddressFooterHtml(once, ADDRESS)).toBe(once);
  });

  it('missing-address error names the settings path', () => {
    const err = new MissingMailingAddressError();
    expect(err.message).toContain('/email-marketing/profile');
    expect(err.settingsPath).toBe('/email-marketing/profile');
  });
});

describe('campaign preview (1.7 + 1.8)', () => {
  it('resolves placeholders and shows the real address', async () => {
    const html = await previewCampaignHtml('ws1', 'camp1');
    expect(html).toContain('Hi John,');
    expect(html).not.toContain('{{contact.first_name');
    expect(html).toContain('1 Main St, Austin, TX 78701');
  });

  it('no address on file: honest notice, no fake preview address', async () => {
    state.profile = null;
    const html = await previewCampaignHtml('ws1', 'camp1');
    expect(html).toContain('No business postal address on file');
    expect(html).toContain('/email-marketing/profile');
    expect(html).not.toContain('123 Business St');
  });
});

describe('campaign send blocked without postal address (1.7)', () => {
  it('sendCampaign and scheduleCampaign throw with the settings path', async () => {
    state.profile = null;
    await expect(sendCampaign('ws1', 'camp1')).rejects.toThrow(/\/email-marketing\/profile/);
    await expect(scheduleCampaign('ws1', 'camp1', new Date())).rejects.toThrow(/\/email-marketing\/profile/);
    expect(state.gmailCalls).toHaveLength(0);
  });
});

describe('worker sender (1.7 + 1.8)', () => {
  const job = {
    workspaceId: 'ws1', campaignId: 'camp1', campaignRecipientId: 'rec1',
    contactId: 'ct1', type: 'CAMPAIGN' as const,
  };

  it('sends with resolved placeholder + address footer in html and text', async () => {
    const result = await processEmailSendJobDirectly(job);
    expect(result.ok).toBe(true);
    expect(state.gmailCalls).toHaveLength(1);
    const [, , subject, plainText, , html] = state.gmailCalls[0];
    expect(subject).toBe('Hi Alice');
    expect(html).toContain('Hi Alice,');
    expect(html).not.toContain('{{contact.first_name');
    expect(html).toContain('Bright Plumbing · 1 Main St, Austin, TX 78701');
    expect(plainText).toContain('1 Main St, Austin, TX 78701');
  });

  it('unknown first name uses the author fallback', async () => {
    state.contact = { ...state.contact, firstName: null, lastName: null };
    const result = await processEmailSendJobDirectly(job);
    expect(result.ok).toBe(true);
    expect(state.gmailCalls[0][2]).toBe('Hi there');
    expect(state.gmailCalls[0][5]).toContain('Hi there,');
  });

  it('no postal address: recipient failed with settings path, nothing sent', async () => {
    state.profile = null;
    const result = await processEmailSendJobDirectly(job);
    expect(result.ok).toBe(false);
    expect(state.gmailCalls).toHaveLength(0);
    expect(state.recipientStatus).toContain('FAILED');
    expect(state.recipientStatus).toContain('/email-marketing/profile');
  });
});
