/**
 * Campaign audience display — the editor's TARGET AUDIENCE count.
 *
 * A campaign whose real recipients are direct CampaignRecipient rows (e.g. a
 * CRM bulk-email draft, built from the contacts the user selected) shows
 * that count — never a smart list's count. The rule matches the send-side
 * resolution in `resolveCampaignRecipientContactIds`
 * (api/services/email-marketing/campaigns.service.ts): direct rows count
 * only when no list / segment / smartList audience is set. A set audience
 * always wins, so picking a list in the editor switches both the display
 * and the send to that list.
 *
 * Phase 0: the count is NEVER 'All'. An empty or unchosen audience is not
 * "everyone" — the send blocks. Only a selected smart list contributes its
 * count; a list/segment audience (or none) returns null = not counted in
 * the editor, and the server-resolved count at send/schedule is the truth.
 */

export type AudienceCount = { count: number | null; isDirect: boolean };

export function getDirectRecipientCount(campaign: unknown): number {
  const recipients = (campaign as any)?.recipients;
  return Array.isArray(recipients) ? recipients.length : 0;
}

export function deriveAudienceCount(
  campaign: unknown,
  selectedSmartList: { contactCount?: number; _count?: { items?: number } } | undefined,
  audience: { smartListId?: string; segmentId?: string; listId?: string }
): AudienceCount {
  const directCount = getDirectRecipientCount(campaign);
  const hasAudienceId = Boolean(audience.smartListId || audience.segmentId || audience.listId);
  if (directCount > 0 && !hasAudienceId) {
    return { count: directCount, isDirect: true };
  }
  if (audience.smartListId) {
    return {
      count: selectedSmartList?.contactCount ?? selectedSmartList?._count?.items ?? null,
      isDirect: false,
    };
  }
  return { count: null, isDirect: false };
}
