import { db } from '../../../infrastructure/database/client.js';

function pickWritable(data: any) {
  const out: Record<string, any> = {};
  for (const k of ['name', 'description'] as const) if (data?.[k] !== undefined) out[k] = data[k];
  return out;
}


export async function listTeams(workspaceId: string) {
  return db.inboxTeam.findMany({
    where: { workspaceId },
    orderBy: { name: 'asc' },
    include: { members: true },
  });
}

export async function createTeam(workspaceId: string, data: any) {
  return db.inboxTeam.create({
    data: { ...pickWritable(data), workspaceId } as any,
  });
}

export async function updateTeam(workspaceId: string, id: string, data: any) {
  return db.inboxTeam.update({
    where: { id, workspaceId },
    data: pickWritable(data),
  });
}

export async function deleteTeam(workspaceId: string, id: string) {
  return db.inboxTeam.delete({
    where: { id, workspaceId },
  });
}

async function assertOwnTeam(workspaceId: string, teamId: string) {
  const team = await db.inboxTeam.findFirst({ where: { id: teamId, workspaceId }, select: { id: true } });
  if (!team) throw new Error('Team not found');
}

export async function listTeamMembers(workspaceId: string, teamId: string) {
  await assertOwnTeam(workspaceId, teamId);
  return db.inboxTeamMember.findMany({
    where: { teamId },
  });
}

export async function addTeamMember(workspaceId: string, teamId: string, userId: string) {
  await assertOwnTeam(workspaceId, teamId);
  return db.inboxTeamMember.upsert({
    where: { teamId_userId: { teamId, userId } },
    create: { teamId, userId },
    update: {},
  });
}

export async function removeTeamMember(workspaceId: string, teamId: string, userId: string) {
  await assertOwnTeam(workspaceId, teamId);
  return db.inboxTeamMember.deleteMany({
    where: { teamId, userId },
  });
}
