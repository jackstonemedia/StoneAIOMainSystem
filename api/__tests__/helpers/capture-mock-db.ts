/**
 * In-memory mock of the Prisma delegates the capture spine / booking /
 * widget paths use (Phase 2 Slice 1 tests). Behavioural, not stubbed:
 * unique dedupeKey/slug/publicKey throw P2002, insensitive email match,
 * overlap queries, groupBy counts — so tests exercise the real logic.
 */
export interface CaptureStores {
  workspaces: Map<string, any>;
  sources: Map<string, any>;
  events: any[];
  contacts: Map<string, any>;
  tasks: any[];
  appointments: any[];
  notifications: any[];
  channelConnections: any[];
  seq: number;
}

export function makeCaptureStores(): CaptureStores {
  return {
    workspaces: new Map(),
    sources: new Map(),
    events: [],
    contacts: new Map(),
    tasks: [],
    appointments: [],
    notifications: [],
    channelConnections: [],
    seq: 0,
  };
}

function matchWhere(row: any, where: any): boolean {
  if (!where) return true;
  for (const [key, cond] of Object.entries<any>(where)) {
    const val = row[key];
    if (cond === null || cond === undefined || typeof cond !== 'object' || cond instanceof Date) {
      if (val !== cond) return false;
      continue;
    }
    if ('equals' in cond) {
      const eq = cond.mode === 'insensitive'
        ? String(val ?? '').toLowerCase() === String(cond.equals).toLowerCase()
        : val === cond.equals;
      if (!eq) return false;
    }
    if ('in' in cond && !cond.in.includes(val)) return false;
    if ('not' in cond && val === cond.not) return false;
    if ('notIn' in cond && cond.notIn.includes(val)) return false;
    if ('gte' in cond && !(new Date(val) >= new Date(cond.gte))) return false;
    if ('gt' in cond && !(new Date(val) > new Date(cond.gt))) return false;
    if ('lt' in cond && !(new Date(val) < new Date(cond.lt))) return false;
    if ('lte' in cond && !(new Date(val) <= new Date(cond.lte))) return false;
  }
  return true;
}

export function createCaptureMockDb(stores: CaptureStores) {
  const nextId = (prefix: string) => `${prefix}_${++stores.seq}`;

  const appointmentDelegate = {
    findMany: async ({ where }: any = {}) =>
      stores.appointments.filter((a) => matchWhere(a, where)),
    findFirst: async ({ where }: any = {}) =>
      stores.appointments.find((a) => matchWhere(a, where)) ?? null,
    findUnique: async ({ where, include }: any) => {
      const appt = stores.appointments.find((a) => a.id === where.id);
      if (!appt) return null;
      if (include?.workspace) {
        return { ...appt, workspace: stores.workspaces.get(appt.workspaceId) };
      }
      return appt;
    },
    create: async ({ data, include }: any) => {
      const row = {
        id: nextId('appt'),
        status: 'scheduled',
        createdAt: new Date(),
        updatedAt: new Date(),
        ...data,
      };
      stores.appointments.push(row);
      return include?.contact
        ? { ...row, contact: stores.contacts.get(row.contactId) }
        : row;
    },
    count: async ({ where }: any = {}) =>
      stores.appointments.filter((a) => matchWhere(a, where)).length,
    groupBy: async ({ by, where }: any) => {
      const rows = stores.appointments.filter((a) => matchWhere(a, where));
      const map = new Map<string, any>();
      for (const a of rows) {
        const key = by.map((b: string) => String(a[b])).join('|');
        if (!map.has(key)) {
          const entry: any = { _count: { _all: 0 } };
          for (const b of by) entry[b] = a[b];
          map.set(key, entry);
        }
        map.get(key)._count._all += 1;
      }
      return [...map.values()];
    },
    update: async ({ where, data }: any) => {
      const row = stores.appointments.find((a) => a.id === where.id);
      Object.assign(row, data);
      return row;
    },
    delete: async ({ where }: any) => {
      stores.appointments = stores.appointments.filter((a) => a.id !== where.id);
    },
  };

  const db: any = {
    $transaction: async (fn: any) =>
      fn({ $executeRaw: async () => 1, appointment: appointmentDelegate }),
    workspace: {
      findUnique: async ({ where }: any) => stores.workspaces.get(where.id) ?? null,
      findFirst: async ({ where }: any = {}) =>
        [...stores.workspaces.values()].find((w) => matchWhere(w, where)) ?? null,
      findMany: async () => [...stores.workspaces.values()],
    },
    captureSource: {
      findUnique: async ({ where }: any) =>
        [...stores.sources.values()].find(
          (s) =>
            (where.publicKey && s.publicKey === where.publicKey) ||
            (where.slug && s.slug === where.slug) ||
            (where.id && s.id === where.id),
        ) ?? null,
      findFirst: async ({ where }: any = {}) =>
        [...stores.sources.values()].find((s) => matchWhere(s, where)) ?? null,
      findMany: async ({ where }: any = {}) =>
        [...stores.sources.values()].filter((s) => matchWhere(s, where)),
      create: async ({ data }: any) => {
        if ([...stores.sources.values()].some((s) => s.publicKey === data.publicKey)) {
          throw Object.assign(new Error('unique'), { code: 'P2002' });
        }
        if (data.slug && [...stores.sources.values()].some((s) => s.slug === data.slug)) {
          throw Object.assign(new Error('unique'), { code: 'P2002' });
        }
        const row = {
          id: nextId('src'),
          secretHash: null,
          enabled: true,
          tag: null,
          createTask: true,
          taskDueHours: 24,
          allowedOriginsJson: '[]',
          slug: null,
          timezone: 'America/Los_Angeles',
          bookingTitle: null,
          bookingDescription: null,
          hoursJson: '{"days":[1,2,3,4,5],"startHour":9,"endHour":17}',
          durationsJson: '[15,30,45,60]',
          isDefault: false,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        stores.sources.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = stores.sources.get(where.id);
        Object.assign(row, data);
        return row;
      },
      delete: async ({ where }: any) => {
        stores.sources.delete(where.id);
      },
    },
    captureEvent: {
      findFirst: async ({ where }: any = {}) =>
        [...stores.events].reverse().find((e) => matchWhere(e, where)) ?? null,
      create: async ({ data }: any) => {
        if (data.dedupeKey && stores.events.some((e) => e.dedupeKey === data.dedupeKey)) {
          throw Object.assign(new Error('unique dedupeKey'), { code: 'P2002' });
        }
        const row = { id: nextId('evt'), createdAt: new Date(), ...data };
        stores.events.push(row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = stores.events.find((e) => e.id === where.id);
        Object.assign(row, data);
        return row;
      },
      groupBy: async ({ by, where }: any) => {
        const rows = stores.events.filter((e) => matchWhere(e, where));
        const map = new Map<string, any>();
        for (const e of rows) {
          const key = by.map((b: string) => String(e[b])).join('|');
          if (!map.has(key)) {
            const entry: any = { _count: { _all: 0 } };
            for (const b of by) entry[b] = e[b];
            map.set(key, entry);
          }
          map.get(key)._count._all += 1;
        }
        return [...map.values()];
      },
    },
    contact: {
      findFirst: async ({ where }: any = {}) =>
        [...stores.contacts.values()].find((c) => matchWhere(c, where)) ?? null,
      findUnique: async ({ where }: any) => stores.contacts.get(where.id) ?? null,
      create: async ({ data }: any) => {
        const row = {
          id: nextId('contact'),
          tagsJson: '[]',
          source: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        stores.contacts.set(row.id, row);
        return row;
      },
      update: async ({ where, data }: any) => {
        const row = stores.contacts.get(where.id);
        Object.assign(row, data);
        return row;
      },
    },
    task: {
      findFirst: async ({ where }: any = {}) =>
        stores.tasks.find((t) => matchWhere(t, where)) ?? null,
      create: async ({ data }: any) => {
        const row = { id: nextId('task'), createdAt: new Date(), ...data };
        stores.tasks.push(row);
        return row;
      },
    },
    notification: {
      create: async ({ data }: any) => {
        const row = { id: nextId('notif'), createdAt: new Date(), ...data };
        stores.notifications.push(row);
        return row;
      },
    },
    notificationPreference: {
      findUnique: async () => null,
      findMany: async () => [],
    },
    appointment: appointmentDelegate,
    channelConnection: {
      findFirst: async ({ where }: any = {}) =>
        stores.channelConnections.find((c) => matchWhere(c, where)) ?? null,
      findMany: async ({ where }: any = {}) =>
        stores.channelConnections.filter((c) => matchWhere(c, where)),
    },
  };
  return db;
}

export function seedWorkspace(stores: CaptureStores, id = 'ws_1', name = 'Alpha Plumbing') {
  const ws = { id, name, ownerId: 'owner_1', plan: 'complete' };
  stores.workspaces.set(id, ws);
  return ws;
}

export function seedSource(stores: CaptureStores, overrides: Record<string, any> = {}) {
  const row = {
    id: `src_seed_${++stores.seq}`,
    workspaceId: 'ws_1',
    kind: 'form',
    label: 'Website form',
    publicKey: 'cap_testkey123',
    secretHash: null,
    enabled: true,
    tag: 'web-lead',
    createTask: true,
    taskDueHours: 24,
    allowedOriginsJson: '[]',
    slug: null,
    timezone: 'America/Los_Angeles',
    bookingTitle: null,
    bookingDescription: null,
    hoursJson: '{"days":[1,2,3,4,5],"startHour":9,"endHour":17}',
    durationsJson: '[15,30,45,60]',
    isDefault: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  stores.sources.set(row.id, row);
  return row;
}
