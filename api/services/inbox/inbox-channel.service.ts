import { db } from '../../../infrastructure/database/client.js';
import { nanoid } from 'nanoid';

export async function listChannels(workspaceId: string) {
  const channels = await db.inboxChannel.findMany({
    where: { workspaceId },
    include: { agents: true },
    orderBy: { createdAt: 'asc' },
  });
  // The embed token is a credential — the list view never needs it. It is
  // available only from the dedicated embed endpoint for one channel.
  return channels.map(({ embedToken, ...rest }: any) => rest);
}

export async function getChannel(workspaceId: string, channelId: string) {
  return db.inboxChannel.findFirst({
    where: { id: channelId, workspaceId },
    include: { agents: true },
  });
}

const CHANNEL_WRITABLE_FIELDS = [
  'name', 'channelType', 'avatarUrl', 'welcomeMessage', 'awayMessage',
  'widgetColor', 'isEnabled',
] as const;

function pickChannelFields(data: Record<string, any>) {
  const out: Record<string, any> = {};
  for (const field of CHANNEL_WRITABLE_FIELDS) {
    if (data?.[field] !== undefined) out[field] = data[field];
  }
  return out;
}

export async function createChannel(workspaceId: string, data: {
  name: string;
  channelType: string;
  avatarUrl?: string;
  welcomeMessage?: string;
  awayMessage?: string;
  widgetColor?: string;
}) {
  const fields = pickChannelFields(data as Record<string, any>);
  const embedToken = fields.channelType === 'live_chat' ? nanoid(32) : undefined;
  return db.inboxChannel.create({
    data: { workspaceId, embedToken, ...fields } as any,
  });
}

export async function updateChannel(workspaceId: string, channelId: string, data: Partial<{
  name: string;
  channelType: string;
  avatarUrl: string;
  welcomeMessage: string;
  awayMessage: string;
  widgetColor: string;
  isEnabled: boolean;
  regenerateToken: boolean;
}>) {
  // Allowlist: a PATCH body must never set workspaceId/embedToken/settings
  // directly (Phase 2 Slice 1). Token rotation is the explicit flag.
  const { regenerateToken } = data as Record<string, any>;
  const fields = pickChannelFields(data as Record<string, any>);
  const extra: Record<string, string> = {};
  if (regenerateToken) extra.embedToken = nanoid(32);

  return db.inboxChannel.update({
    where: { id: channelId, workspaceId },
    data: { ...fields, ...extra },
  });
}

export async function deleteChannel(workspaceId: string, channelId: string) {
  return db.inboxChannel.delete({ where: { id: channelId, workspaceId } });
}

async function assertOwnChannel(workspaceId: string, channelId: string) {
  const channel = await db.inboxChannel.findFirst({ where: { id: channelId, workspaceId }, select: { id: true } });
  if (!channel) throw new Error('Channel not found');
}

export async function listChannelAgents(workspaceId: string, channelId: string) {
  await assertOwnChannel(workspaceId, channelId);
  return db.inboxChannelAgent.findMany({ where: { inboxChannelId: channelId } });
}

export async function addChannelAgent(workspaceId: string, channelId: string, userId: string) {
  await assertOwnChannel(workspaceId, channelId);
  return db.inboxChannelAgent.upsert({
    where: { inboxChannelId_userId: { inboxChannelId: channelId, userId } },
    create: { inboxChannelId: channelId, userId },
    update: {},
  });
}

export async function removeChannelAgent(workspaceId: string, channelId: string, userId: string) {
  await assertOwnChannel(workspaceId, channelId);
  return db.inboxChannelAgent.deleteMany({
    where: { inboxChannelId: channelId, userId },
  });
}

export function buildEmbedCode(channel: { embedToken: string | null }, appUrl: string) {
  const token = channel.embedToken ?? '';
  return {
    token,
    html: `<!-- Live Chat Widget -->
<script>
  (function(d, s, id) {
    var js, fjs = d.getElementsByTagName(s)[0];
    if (d.getElementById(id)) return;
    js = d.createElement(s); js.id = id;
    js.src = "${appUrl}/widget/v1/loader.js";
    js.setAttribute('data-inbox-token', '${token}');
    fjs.parentNode.insertBefore(js, fjs);
  }(document, 'script', 'stone-aio-widget'));
</script>`,
  };
}
