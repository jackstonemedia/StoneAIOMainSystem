import { db } from '../../../infrastructure/database/client.js';

function pickWritable(data: any) {
  const out: Record<string, any> = {};
  for (const k of ['crmContactId', 'name', 'email', 'phone', 'avatarUrl', 'externalId', 'additionalAttributes'] as const) if (data?.[k] !== undefined) out[k] = data[k];
  return out;
}

async function assertOwnCrmContact(workspaceId: string, crmContactId: unknown) {
  if (!crmContactId) return;
  const row = await db.contact.findFirst({ where: { id: String(crmContactId), workspaceId }, select: { id: true } });
  if (!row) throw new Error('Contact not found in this workspace');
}


export async function listContacts(workspaceId: string, q?: string) {
  const where: any = { workspaceId };
  if (q) {
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { email: { contains: q, mode: 'insensitive' } },
      { phone: { contains: q, mode: 'insensitive' } },
    ];
  }
  return db.inboxContact.findMany({ where, orderBy: { createdAt: 'desc' }, take: 100 });
}

export async function getContact(workspaceId: string, id: string) {
  return db.inboxContact.findFirst({
    where: { id, workspaceId },
    include: {
      conversations: {
        orderBy: { createdAt: 'desc' },
        take: 10,
      }
    }
  });
}

export async function createContact(workspaceId: string, data: any) {
  const clean = pickWritable(data);
  await assertOwnCrmContact(workspaceId, clean.crmContactId);
  return db.inboxContact.create({
    data: { ...clean, workspaceId }
  });
}

export async function updateContact(workspaceId: string, id: string, data: any) {
  const clean = pickWritable(data);
  await assertOwnCrmContact(workspaceId, clean.crmContactId);
  return db.inboxContact.update({
    where: { id, workspaceId },
    data: clean
  });
}

export async function resolveWidgetContact(workspaceId: string, externalId: string, data: any) {
  const existing = await db.inboxContact.findFirst({
    where: { workspaceId, externalId }
  });
  
  if (existing) {
    return db.inboxContact.update({
      where: { id: existing.id },
      data: { ...pickWritable(data), lastActivityAt: new Date() }
    });
  }
  
  return db.inboxContact.create({
    data: {
      ...pickWritable(data),
      workspaceId,
      externalId,
      lastActivityAt: new Date()
    }
  });
}
