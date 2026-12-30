import { describe, expect, it } from 'vitest';
import { DEFAULT_TITLE, titleForRoute } from '../routeTitles';

describe('titleForRoute', () => {
  it('keeps the brand title on the landing page', () => {
    expect(titleForRoute('/')).toBe(DEFAULT_TITLE);
    expect(titleForRoute('/pricing')).toBe(DEFAULT_TITLE);
  });

  it('titles app routes specifically', () => {
    expect(titleForRoute('/dashboard')).toBe('Today · Stone AIO');
    expect(titleForRoute('/crm/contacts')).toBe('Contacts · Stone AIO');
    expect(titleForRoute('/crm/contacts/abc123')).toBe('Contact · Stone AIO');
    expect(titleForRoute('/crm/opportunities/settings/tags')).toBe('Tag settings · Stone AIO');
    expect(titleForRoute('/conversations')).toBe('Inbox · Stone AIO');
    expect(titleForRoute('/conversations/settings/channels')).toBe('Inbox channels · Stone AIO');
    expect(titleForRoute('/email-marketing/campaigns/new')).toBe('New email campaign · Stone AIO');
    expect(titleForRoute('/sales/invoices')).toBe('Invoices · Stone AIO');
    expect(titleForRoute('/assistant/projects/p1')).toBe('AI project · Stone AIO');
    expect(titleForRoute('/automations/wf1')).toBe('Workflow builder · Stone AIO');
  });

  it('includes the settings tab', () => {
    expect(titleForRoute('/settings')).toBe('Settings · Stone AIO');
    expect(titleForRoute('/settings', '?tab=billing')).toBe('Billing & Plans · Stone AIO');
    expect(titleForRoute('/settings', '?tab=security')).toBe('Security · Stone AIO');
    expect(titleForRoute('/settings', '?tab=nope')).toBe('Settings · Stone AIO');
  });

  it('never leaks customer tokens into the title', () => {
    expect(titleForRoute('/estimate/secret-token-123')).toBe('Estimate · Stone AIO');
    expect(titleForRoute('/invoice/secret-token-123')).toBe('Invoice · Stone AIO');
    expect(titleForRoute('/invite/secret-token-123')).toBe('Workspace invite · Stone AIO');
    expect(titleForRoute('/access/secret-token-123')).toBe('Beta access · Stone AIO');
  });

  it('falls back to the default title for unknown routes', () => {
    expect(titleForRoute('/no-such-page')).toBe(DEFAULT_TITLE);
  });
});
