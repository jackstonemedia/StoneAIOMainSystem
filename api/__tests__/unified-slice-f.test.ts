/**
 * Unified Slice F — workspace config single source + notification producers.
 *
 * Config: precedence across Workspace / BusinessProfile / CrmSettings /
 * default booking source, write mirroring, validation, and Today using the
 * configured timezone over the viewer's. Producers: every intended event
 * creates one deduped, workspace-scoped, deep-linked notification through
 * notify(); preference off means none. The mock db honours workspaceId in
 * notification dedupe lookups, so a dropped scope filter would leak/fail.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

const state = vi.hoisted(() => ({
  workspaces: [] as any[],
  profiles: [] as any[],
  crmSettings: [] as any[],
  captureSources: [] as any[],
  notifications: [] as any[],
  prefRows: [] as any[],
  tasks: [] as any[],
  grants: [] as any[],
}));

function genericModel() {
  return {
    findMany: vi.fn(async () => []),
    findFirst: vi.fn(async () => null),
    findUnique: vi.fn(async () => null),
    count: vi.fn(async () => 0),
    create: vi.fn(async ({ data }: any) => ({ id: 'x', ...data })),
    update: vi.fn(async ({ data }: any) => ({ ...data })),
    updateMany: vi.fn(async () => ({ count: 0 })),
    upsert: vi.fn(async ({ create }: any) => ({ ...create })),
    delete: vi.fn(async () => ({})),
    deleteMany: vi.fn(async () => ({ count: 0 })),
    aggregate: vi.fn(async () => ({})),
    groupBy: vi.fn(async () => []),
  };
}

vi.mock('../../infrastructure/database/client.js', () => {
  const db: any = new Proxy(
    {
      workspace: {
        findUnique: vi.fn(async ({ where }: any) =>
          state.workspaces.find((w) => w.id === where.id) ?? null),
        update: vi.fn(async ({ where, data }: any) => {
          const row = state.workspaces.find((w) => w.id === where.id);
          Object.assign(row, data);
          return row;
        }),
        updateMany: vi.fn(async ({ where, data }: any) => {
          const rows = state.workspaces.filter((w) => w.id === where.id);
          rows.forEach((r) => Object.assign(r, data));
          return { count: rows.length };
        }),
      },
      businessProfile: {
        findUnique: vi.fn(async ({ where }: any) =>
          state.profiles.find((p) => p.workspaceId === where.workspaceId) ?? null),
        update: vi.fn(async ({ where, data }: any) => {
          const row = state.profiles.find((p) => p.workspaceId === where.workspaceId);
          Object.assign(row, data);
          return row;
        }),
        updateMany: vi.fn(async ({ where, data }: any) => {
          const rows = state.profiles.filter((p) => p.workspaceId === where.workspaceId);
          rows.forEach((r) => Object.assign(r, data));
          return { count: rows.length };
        }),
      },
      crmSettings: {
        findUnique: vi.fn(async ({ where }: any) =>
          state.crmSettings.find((c) => c.workspaceId === where.workspaceId) ?? null),
        upsert: vi.fn(async ({ where, create, update }: any) => {
          const existing = state.crmSettings.find((c) => c.workspaceId === where.workspaceId);
          if (existing) Object.assign(existing, update);
          else state.crmSettings.push({ id: 'crm1', ...create });
          return existing ?? state.crmSettings[state.crmSettings.length - 1];
        }),
      },
      captureSource: {
        findMany: vi.fn(async () => []),
        findFirst: vi.fn(async ({ where }: any) =>
          state.captureSources.find(
            (s) => s.workspaceId === where.workspaceId && s.kind === where.kind && s.isDefault === where.isDefault,
          ) ?? null),
        update: vi.fn(async ({ where, data }: any) => {
          const row = state.captureSources.find((s) => s.id === where.id);
          Object.assign(row, data);
          return row;
        }),
      },
      notification: {
        create: vi.fn(async ({ data }: any) => {
          const row = {
            id: `n_${state.notifications.length + 1}`,
            createdAt: new Date(),
            ...data,
          };
          state.notifications.push(row);
          return row;
        }),
        findFirst: vi.fn(async ({ where }: any) =>
          state.notifications.find(
            (n) =>
              n.workspaceId === where.workspaceId &&
              n.dedupeKey === where.dedupeKey &&
              n.createdAt >= where.createdAt.gte,
          ) ?? null),
        findMany: vi.fn(async ({ where }: any) =>
          state.notifications.filter((n) => n.workspaceId === where.workspaceId)),
        count: vi.fn(async ({ where }: any) =>
          state.notifications.filter(
            (n) => n.workspaceId === where.workspaceId && n.read === where.read,
          ).length),
        updateMany: vi.fn(async () => ({ count: 0 })),
        deleteMany: vi.fn(async () => ({ count: 0 })),
      },
      notificationPreference: {
        findMany: vi.fn(async ({ where }: any) =>
          state.prefRows.filter((r) => r.workspaceId === where.workspaceId)),
        findUnique: vi.fn(async ({ where }: any) => {
          const key = where.workspaceId_key;
          return (
            state.prefRows.find((r) => r.workspaceId === key.workspaceId && r.key === key.key) ??
            null
          );
        }),
        upsert: vi.fn(async ({ where, update, create }: any) => {
          const key = where.workspaceId_key;
          const existing = state.prefRows.find(
            (r) => r.workspaceId === key.workspaceId && r.key === key.key,
          );
          if (existing) Object.assign(existing, update);
          else state.prefRows.push({ id: `np_${state.prefRows.length + 1}`, ...create });
          return existing ?? state.prefRows[state.prefRows.length - 1];
        }),
      },
      task: {
        findMany: vi.fn(async ({ where }: any) =>
          state.tasks.filter(
            (t) =>
              !where.status.notIn.includes(t.status) &&
              t.dueDate &&
              t.dueDate <= where.dueDate.lte,
          )),
        count: vi.fn(async () => 0),
      },
      workspaceAccessGrant: {
        findMany: vi.fn(async () => state.grants),
      },
    },
    {
      get: (target: any, prop: string) => target[prop] ?? genericModel(),
    },
  );
  return { db };
});

import {
  getWorkspaceConfig,
  updateWorkspaceConfig,
  resolveWorkspaceTimezone,
} from '../services/workspace-config.service.js';
import {
  notify,
  notifyInboxReply,
  notifyAppointment,
  notifyAutomationFailed,
  notifyBillingProblem,
  notifyFeedbackReceived,
  sweepTaskDueNotifications,
  sweepBetaExpiryNotifications,
} from '../services/notifications/producers.service.js';
import { getTodayQueue } from '../services/business.service.js';
import settingsRouter from '../routes/settings.routes.js';

function seed() {
  state.workspaces = [
    {
      id: 'ws1', name: 'Workspace Name', ownerId: 'owner1',
      businessType: 'home-services', timezone: null, businessHoursJson: null,
    },
    {
      id: 'ws2', name: 'Other Co', ownerId: 'owner2',
      businessType: null, timezone: 'Europe/London', businessHoursJson: null,
    },
  ];
  state.profiles = [
    {
      id: 'bp1', workspaceId: 'ws1', businessName: 'Profile Plumbing',
      businessType: 'Plumber (free text)', senderName: 'Pat from Profile',
      replyToEmail: 'pat@profile.example', timezone: 'America/Chicago',
      websiteUrl: 'https://profile.example', phone: '555-0100',
      physicalAddress: '1 Main St', serviceArea: 'Austin',
    },
  ];
  state.crmSettings = [
    { id: 'crm1', workspaceId: 'ws1', crmName: 'CRM Label', defaultCurrency: 'eur', adminEmail: 'admin@crm.example' },
  ];
  state.captureSources = [
    {
      id: 'src1', workspaceId: 'ws1', kind: 'booking', isDefault: true,
      timezone: 'America/New_York', bookingTitle: 'Book a visit',
      hoursJson: JSON.stringify({ days: [1, 2, 3, 4], startHour: 8, endHour: 16 }),
    },
  ];
  state.notifications = [];
  state.prefRows = [];
  state.tasks = [];
  state.grants = [];
}

beforeEach(seed);

describe('workspace config read model', () => {
  it('applies documented precedence and reports sources', async () => {
    const config = await getWorkspaceConfig('ws1');
    expect(config).not.toBeNull();
    // Profile name beats workspace name beats CRM label.
    expect(config!.businessName).toBe('Profile Plumbing');
    expect(config!.sources.businessName).toBe('businessProfile');
    // Validated workspace type beats profile free text.
    expect(config!.businessType).toBe('home-services');
    expect(config!.sources.businessType).toBe('workspace');
    // Workspace tz unset → profile tz beats booking source tz.
    expect(config!.timezone).toBe('America/Chicago');
    expect(config!.sources.timezone).toBe('businessProfile');
    // Hours from booking source until canonical hours are set.
    expect(config!.hours).toEqual({ days: [1, 2, 3, 4], startHour: 8, endHour: 16 });
    expect(config!.sources.hours).toBe('bookingSource');
    expect(config!.currency).toBe('EUR');
    expect(config!.senderName).toBe('Pat from Profile');
    expect(config!.replyToEmail).toBe('pat@profile.example');
    expect(config!.logoUrl).toBeNull();
    expect(config!.hasBusinessProfile).toBe(true);
  });

  it('falls back honestly for an unconfigured workspace', async () => {
    const config = await getWorkspaceConfig('ws2');
    expect(config!.businessName).toBe('Other Co');
    expect(config!.timezone).toBe('Europe/London');
    expect(config!.sources.timezone).toBe('workspace');
    expect(config!.hours).toEqual({ days: [1, 2, 3, 4, 5], startHour: 9, endHour: 17 });
    expect(config!.currency).toBe('USD');
    expect(config!.senderName).toBe('Other Co');
    expect(config!.replyToEmail).toBeNull();
    expect(config!.hasBusinessProfile).toBe(false);
  });

  it('returns null for a missing workspace (no fabricated config)', async () => {
    expect(await getWorkspaceConfig('nope')).toBeNull();
  });
});

describe('workspace config writes', () => {
  it('mirrors name/timezone/hours to profile + booking source', async () => {
    const config = await updateWorkspaceConfig('ws1', {
      businessName: 'Renamed Plumbing',
      timezone: 'America/Denver',
      hours: { days: [1, 2, 3, 4, 5, 6], startHour: 7, endHour: 18 },
      currency: 'gbp',
      senderName: 'Pat',
    });
    expect(config.businessName).toBe('Renamed Plumbing');
    expect(state.workspaces[0].name).toBe('Renamed Plumbing');
    expect(state.profiles[0].businessName).toBe('Renamed Plumbing');
    expect(state.workspaces[0].timezone).toBe('America/Denver');
    expect(state.profiles[0].timezone).toBe('America/Denver');
    expect(state.captureSources[0].timezone).toBe('America/Denver');
    expect(JSON.parse(state.captureSources[0].hoursJson)).toEqual({
      days: [1, 2, 3, 4, 5, 6], startHour: 7, endHour: 18,
    });
    expect(config.currency).toBe('GBP');
    expect(config.senderName).toBe('Pat');
    expect(config.sources.timezone).toBe('workspace');
    expect(config.sources.hours).toBe('workspace');
  });

  it('rejects invalid timezone, currency, hours and business type', async () => {
    await expect(updateWorkspaceConfig('ws1', { timezone: 'Not/AZone' })).rejects.toThrow(/IANA/);
    await expect(updateWorkspaceConfig('ws1', { currency: 'DOLLARS' })).rejects.toThrow(/3-letter/);
    await expect(
      updateWorkspaceConfig('ws1', { hours: { days: [], startHour: 9, endHour: 17 } }),
    ).rejects.toThrow(/open day/);
    await expect(
      updateWorkspaceConfig('ws1', { hours: { days: [1], startHour: 17, endHour: 9 } }),
    ).rejects.toThrow(/after the start/);
    await expect(updateWorkspaceConfig('ws1', { businessType: 'wizard' })).rejects.toThrow(
      /Invalid business type/,
    );
    await expect(updateWorkspaceConfig('ws1', { replyToEmail: 'not-an-email' })).rejects.toThrow(
      /valid email/,
    );
  });

  it('refuses sender edits before a profile exists instead of fabricating one', async () => {
    await expect(updateWorkspaceConfig('ws2', { senderName: 'Sam' })).rejects.toThrow(
      /business profile first/,
    );
    expect(state.profiles.find((p) => p.workspaceId === 'ws2')).toBeUndefined();
    // But name/timezone/currency work without a profile.
    const config = await updateWorkspaceConfig('ws2', {
      businessName: 'Other Co Ltd', timezone: 'UTC', currency: 'CAD',
    });
    expect(config.businessName).toBe('Other Co Ltd');
    expect(config.timezone).toBe('UTC');
    expect(config.currency).toBe('CAD');
  });
});

describe('Today timezone resolution', () => {
  it('configured timezone wins over the viewer browser timezone', async () => {
    const resolved = await resolveWorkspaceTimezone('ws1', 'Asia/Tokyo');
    expect(resolved).toEqual({ timezone: 'America/Chicago', source: 'config' });
  });

  it('viewer timezone is only the unconfigured fallback', async () => {
    state.workspaces[1].timezone = null;
    const resolved = await resolveWorkspaceTimezone('ws2', 'Asia/Tokyo');
    expect(resolved).toEqual({ timezone: 'Asia/Tokyo', source: 'viewer' });
    const none = await resolveWorkspaceTimezone('ws2', 'Not/AZone');
    expect(none).toEqual({ timezone: null, source: null });
  });

  it('getTodayQueue reports the configured timezone and its day bounds', async () => {
    // 2026-12-19T05:30Z is Dec 18 23:30 in Chicago (CST) but Dec 19 in Tokyo.
    const today = await getTodayQueue('ws1', 'Asia/Tokyo', new Date('2026-12-19T05:30:00.000Z'));
    expect(today.timezone).toBe('America/Chicago');
    expect(today.timezoneSource).toBe('config');
    expect(today.date).toBe('2026-12-18T06:00:00.000Z'); // Chicago midnight
  });
});

describe('notification producers', () => {
  it('notify dedupes repeats inside the window, per workspace', async () => {
    const input = {
      key: 'inbox_reply' as const, type: 'inbox_reply', title: 'Reply',
      link: '/conversations/c1', dedupeKey: 'inbox_reply:c1',
    };
    expect(await notify('ws1', input)).not.toBeNull();
    expect(await notify('ws1', input)).toBeNull();
    // Same dedupeKey in another workspace is a different notification.
    expect(await notify('ws2', input)).not.toBeNull();
    expect(state.notifications).toHaveLength(2);
  });

  it('preference off suppresses the producer', async () => {
    state.prefRows = [{ id: 'np1', workspaceId: 'ws1', key: 'inbox_reply', enabled: false }];
    await notifyInboxReply('ws1', 'c1', 'Sam', 'Quote');
    expect(state.notifications).toHaveLength(0);
    await notifyInboxReply('ws2', 'c1', 'Sam', 'Quote');
    expect(state.notifications).toHaveLength(1);
    expect(state.notifications[0].link).toBe('/conversations/c1');
  });

  it('appointment, automation, billing and feedback producers deep-link', async () => {
    await notifyAppointment(
      'ws1', 'booked',
      { id: 'a1', title: 'Estimate', startTime: new Date('2026-12-20T17:00:00Z') },
      'Sam Rivera',
    );
    await notifyAppointment(
      'ws1', 'cancelled',
      { id: 'a1', title: 'Estimate', startTime: new Date('2026-12-20T17:00:00Z') },
      'Sam Rivera',
    );
    await notifyAutomationFailed('ws1', 'enr1', 'Welcome flow', 'No mailbox connected');
    await notifyAutomationFailed('ws1', 'enr1', 'Welcome flow', 'No mailbox connected');
    await notifyBillingProblem('ws1', 'Payment failed', 'Card declined', 'billing_problem:invoice:in1');
    await notifyFeedbackReceived('ws1', 'fb1', 'bug', 'Calendar button broken');

    const byType = Object.fromEntries(state.notifications.map((n) => [n.type, n]));
    expect(byType.appointment_booked.link).toBe('/business/calendar');
    expect(byType.appointment_booked.title).toContain('Sam Rivera');
    expect(byType.appointment_cancelled.link).toBe('/business/calendar');
    expect(byType.automation_failed.link).toBe('/email-marketing/automations');
    expect(byType.billing_problem.link).toBe('/settings?tab=billing');
    expect(byType.feedback_received.link).toBe('/settings?tab=feedback');
    expect(byType.feedback_received.title).toBe('New bug report');
    // Automation failure deduped: 5 rows, not 6.
    expect(state.notifications).toHaveLength(5);
    expect(state.notifications.every((n) => n.workspaceId === 'ws1')).toBe(true);
  });

  it('task sweep notifies due-today and overdue once, skips completed/tomorrow', async () => {
    const now = new Date('2026-12-19T18:00:00.000Z'); // noon Chicago
    state.tasks = [
      { id: 't1', workspaceId: 'ws1', title: 'Call Sam', status: 'pending', dueDate: new Date('2026-12-19T23:00:00Z') },
      { id: 't2', workspaceId: 'ws1', title: 'Send quote', status: 'pending', dueDate: new Date('2026-12-18T15:00:00Z') },
      { id: 't3', workspaceId: 'ws1', title: 'Done thing', status: 'completed', dueDate: new Date('2026-12-19T15:00:00Z') },
      { id: 't4', workspaceId: 'ws1', title: 'Tomorrow thing', status: 'pending', dueDate: new Date('2026-12-21T15:00:00Z') },
    ];
    expect(await sweepTaskDueNotifications(now)).toBe(2);
    expect(await sweepTaskDueNotifications(now)).toBe(0); // deduped
    const types = state.notifications.map((n) => n.type).sort();
    expect(types).toEqual(['task_due', 'task_overdue']);
    expect(state.notifications.every((n) => n.link === '/crm/tasks')).toBe(true);
  });

  it('beta sweep notifies ending-soon and ended grants once', async () => {
    const now = new Date('2026-12-19T18:00:00.000Z');
    state.grants = [
      { id: 'g1', workspaceId: 'ws1', status: 'active', endsAt: new Date('2026-12-24T18:00:00Z') },
      { id: 'g2', workspaceId: 'ws2', status: 'expired', endsAt: new Date('2026-12-19T10:00:00Z') },
    ];
    expect(await sweepBetaExpiryNotifications(now)).toBe(2);
    expect(await sweepBetaExpiryNotifications(now)).toBe(0);
    const ws1 = state.notifications.find((n) => n.workspaceId === 'ws1');
    const ws2 = state.notifications.find((n) => n.workspaceId === 'ws2');
    expect(ws1.title).toContain('ends in 5 days');
    expect(ws2.title).toContain('has ended');
    expect(ws1.link).toBe('/settings?tab=billing');
  });
});

describe('settings config API', () => {
  function makeApp(role = 'owner') {
    const app = express();
    app.use(express.json());
    app.use((req: any, _res, next) => {
      req.workspaceId = 'ws1';
      req.userId = 'owner1';
      req.userRole = role;
      next();
    });
    app.use('/api/settings', settingsRouter);
    return app;
  }

  it('GET returns canonical config; PUT round-trips', async () => {
    const app = makeApp();
    const get = await request(app).get('/api/settings/config');
    expect(get.status).toBe(200);
    expect(get.body.businessName).toBe('Profile Plumbing');
    expect(get.body.timezone).toBe('America/Chicago');

    const put = await request(app)
      .put('/api/settings/config')
      .send({ timezone: 'America/Phoenix', currency: 'USD' });
    expect(put.status).toBe(200);
    expect(put.body.timezone).toBe('America/Phoenix');
    expect(state.profiles[0].timezone).toBe('America/Phoenix');
  });

  it('PUT rejects invalid values with 400 and non-admins with 403', async () => {
    const bad = await request(makeApp())
      .put('/api/settings/config')
      .send({ timezone: 'Mars/Olympus' });
    expect(bad.status).toBe(400);

    const member = await request(makeApp('member'))
      .put('/api/settings/config')
      .send({ businessName: 'Nope' });
    expect(member.status).toBe(403);
    expect(state.workspaces[0].name).toBe('Workspace Name');
  });
});
