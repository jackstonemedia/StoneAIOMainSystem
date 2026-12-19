import { db } from '../../../infrastructure/database/client.js';

function pickWritable(data: any) {
  const out: Record<string, any> = {};
  for (const k of ['title', 'description', 'color', 'showOnSidebar'] as const) if (data?.[k] !== undefined) out[k] = data[k];
  return out;
}


export async function listLabels(workspaceId: string) {
  return db.inboxLabel.findMany({
    where: { workspaceId },
    orderBy: { title: 'asc' },
  });
}

export async function createLabel(workspaceId: string, data: any) {
  return db.inboxLabel.create({
    data: { ...pickWritable(data), workspaceId } as any,
  });
}

export async function updateLabel(workspaceId: string, id: string, data: any) {
  return db.inboxLabel.update({
    where: { id, workspaceId },
    data: pickWritable(data),
  });
}

export async function deleteLabel(workspaceId: string, id: string) {
  return db.inboxLabel.delete({
    where: { id, workspaceId },
  });
}
