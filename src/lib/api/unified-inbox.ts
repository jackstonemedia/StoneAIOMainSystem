import { apiClient } from '../apiClient';

export type UnifiedSource = 'legacy' | 'live';

export interface UnifiedThread {
  id: string;
  source: UnifiedSource;
  contactId: string | null;
  contactEmail: string | null;
  contactLabel: string;
  channel: string;
  channelLabel: string;
  subject: string | null;
  preview: string | null;
  lastActivityAt: string | null;
  unreadCount: number;
  status: string;
  assignedUserId: string | null;
  snoozedUntil: string | null;
  /** Contact tags (legacy) / conversation labels (live). */
  tags?: string[];
  starred?: boolean;
  hasOutbound?: boolean;
  /** When the customer last spoke and is still waiting on a reply. */
  waitingSince?: string | null;
  contactAvatarUrl?: string | null;
  priority?: string | null;
}

export interface UnifiedMessage {
  id: string;
  sender: string;
  body: string;
  direction: 'inbound' | 'outbound';
  createdAt: string;
  status: string | null;
  private?: boolean;
}

export interface UnifiedListParams {
  q?: string;
  status?: string;
  unreadOnly?: boolean;
  assignedUserId?: string;
  channel?: 'email' | 'live_chat';
  folder?: string;
  /** 'conversations' = real conversations only; omitted = Inbox, all mail. */
  surface?: 'conversations';
  page?: number;
  pageSize?: number;
}

export const unifiedInboxApi = {
  list: (params: UnifiedListParams = {}) =>
    apiClient
      .get<{ threads: UnifiedThread[]; total: number; unreadTotal: number }>('/inbox/unified', { params })
      .then((r) => r.data),

  unread: () =>
    apiClient.get<{ unread: number }>('/inbox/unified/unread').then((r) => r.data),

  getThread: (source: UnifiedSource, id: string) =>
    apiClient
      .get<{ thread: UnifiedThread; messages: UnifiedMessage[] }>(`/inbox/unified/${source}/${id}`)
      .then((r) => r.data),

  sendMessage: (source: UnifiedSource, id: string, body: string, opts?: { private?: boolean }) =>
    apiClient
      .post(`/inbox/unified/${source}/${id}/messages`, { body, private: opts?.private === true })
      .then((r) => r.data),

  markRead: (source: UnifiedSource, id: string) =>
    apiClient.post(`/inbox/unified/${source}/${id}/mark-read`).then((r) => r.data),

  markUnread: (source: UnifiedSource, id: string) =>
    apiClient.post(`/inbox/unified/${source}/${id}/mark-unread`).then((r) => r.data),

  // Assign / snooze / archive / status / contact link.
  patchThread: (
    source: UnifiedSource,
    id: string,
    patch: { assignedUserId?: string | null; status?: string; snoozedUntil?: string | null; contactId?: string | null; starred?: boolean },
  ) =>
    apiClient
      .patch<{ thread: UnifiedThread }>(`/inbox/unified/${source}/${id}`, patch)
      .then((r) => r.data),

  members: () =>
    apiClient
      .get<{ members: { userId: string; role: string; displayName: string }[] }>('/inbox/unified/members')
      .then((r) => r.data.members),
};

/**
 * Teams + live-chat channels (Macro-standard Conversations tree).
 * These are the REAL existing entities: InboxTeam routes customer
 * conversations to a team; InboxChannel is a customer live-chat
 * channel. There is no internal team-chat / DM API — see NOT_BUILT in
 * pages/conversations/components/macroTree.ts.
 */
export interface InboxTeam {
  id: string;
  name: string;
  description: string | null;
  members?: { teamId: string; userId: string }[];
}

export interface InboxChannelRow {
  id: string;
  name: string;
  channelType: string;
  welcomeMessage: string | null;
  isEnabled: boolean;
  agents?: { inboxChannelId: string; userId: string; availabilityStatus: string }[];
}

export interface RoutedConversation {
  id: string;
  subject: string | null;
  status: string;
  unreadCount: number;
  lastActivityAt: string | null;
  inboxContact?: { name: string | null; email: string | null } | null;
  inboxChannel?: { id: string; name: string; channelType: string } | null;
}

export const conversationsTreeApi = {
  listTeams: () => apiClient.get<InboxTeam[]>('/inbox/teams').then((r) => r.data),
  createTeam: (name: string, description?: string) =>
    apiClient.post<InboxTeam>('/inbox/teams', { name, description }).then((r) => r.data),
  updateTeam: (id: string, patch: { name?: string; description?: string }) =>
    apiClient.patch<InboxTeam>(`/inbox/teams/${id}`, patch).then((r) => r.data),
  addTeamMember: (id: string, userId: string) =>
    apiClient.post(`/inbox/teams/${id}/members`, { userId }).then((r) => r.data),
  removeTeamMember: (id: string, userId: string) =>
    apiClient.delete(`/inbox/teams/${id}/members/${userId}`).then((r) => r.data),

  listChannels: () => apiClient.get<InboxChannelRow[]>('/inbox/channels').then((r) => r.data),
  createChannel: (name: string) =>
    apiClient
      .post<InboxChannelRow>('/inbox/channels', { name, channelType: 'live_chat' })
      .then((r) => r.data),
  updateChannel: (id: string, patch: { name?: string; welcomeMessage?: string }) =>
    apiClient.patch<InboxChannelRow>(`/inbox/channels/${id}`, patch).then((r) => r.data),
  addChannelAgent: (id: string, userId: string) =>
    apiClient.post(`/inbox/channels/${id}/agents`, { userId }).then((r) => r.data),
  removeChannelAgent: (id: string, userId: string) =>
    apiClient.delete(`/inbox/channels/${id}/agents/${userId}`).then((r) => r.data),

  /** Customer conversations routed to a team / through a channel. */
  routedConversations: (filter: { teamId?: string; inboxChannelId?: string }) =>
    apiClient
      .get<{ conversations: RoutedConversation[]; total: number }>('/inbox/conversations', {
        params: { ...filter, pageSize: 25 },
      })
      .then((r) => r.data),
};
