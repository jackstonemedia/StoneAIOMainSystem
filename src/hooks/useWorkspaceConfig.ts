import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/apiClient';

/**
 * Canonical workspace config (Unified Slice F) — one read model over
 * Workspace + BusinessProfile + CrmSettings + default booking source.
 * Consumers (Today, calendar, settings) read name/timezone/hours/currency/
 * sender from here instead of guessing from browser state or a single row.
 */
export interface WorkspaceConfig {
  workspaceId: string;
  businessName: string;
  businessType: string | null;
  timezone: string | null;
  hours: { days: number[]; startHour: number; endHour: number };
  currency: string;
  senderName: string;
  replyToEmail: string | null;
  websiteUrl: string | null;
  phone: string | null;
  physicalAddress: string | null;
  serviceArea: string | null;
  bookingTitle: string | null;
  logoUrl: string | null;
  hasBusinessProfile: boolean;
  sources: Record<string, string | null>;
}

export function useWorkspaceConfig() {
  return useQuery<WorkspaceConfig | null>({
    queryKey: ['settings', 'workspace-config'],
    queryFn: async () => {
      const r = await apiFetch('/api/settings/config');
      if (!r.ok) return null;
      return r.json();
    },
    staleTime: 60_000,
  });
}
