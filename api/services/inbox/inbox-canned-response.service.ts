import { db } from '../../../infrastructure/database/client.js';

function pickWritable(data: any) {
  const out: Record<string, any> = {};
  for (const k of ['name', 'content', 'type', 'folder'] as const) if (data?.[k] !== undefined) out[k] = data[k];
  return out;
}


export async function listCannedResponses(workspaceId: string, q?: string) {
  const where: any = { workspaceId };
  if (q) {
    where.name = { contains: q, mode: 'insensitive' };
  }
  return db.cannedResponse.findMany({
    where,
    orderBy: { name: 'asc' },
  });
}

export async function createCannedResponse(workspaceId: string, data: any) {
  return db.cannedResponse.create({
    data: { ...pickWritable(data), workspaceId } as any,
  });
}

export async function updateCannedResponse(workspaceId: string, id: string, data: any) {
  return db.cannedResponse.update({
    where: { id, workspaceId },
    data: pickWritable(data),
  });
}

export async function deleteCannedResponse(workspaceId: string, id: string) {
  return db.cannedResponse.delete({
    where: { id, workspaceId },
  });
}
