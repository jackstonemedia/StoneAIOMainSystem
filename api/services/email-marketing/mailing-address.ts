/**
 * Business postal (mailing) address for campaign + test email — item 1.7.
 *
 * The only home for the address is BusinessProfile.physicalAddress, edited
 * at /email-marketing/profile. Campaign and test sends REQUIRE it: a send
 * without a real address is blocked with a message that says where to add
 * it, and previews show that same honest notice instead of a fake address.
 * When present, the address is appended to the email footer exactly once.
 */
import { db } from '../../../infrastructure/database/client.js';

export const BUSINESS_PROFILE_PATH = '/email-marketing/profile';

export interface WorkspaceMailingAddress {
  businessName: string;
  physicalAddress: string;
}

export class MissingMailingAddressError extends Error {
  code = 'MISSING_MAILING_ADDRESS';
  settingsPath = BUSINESS_PROFILE_PATH;
  constructor() {
    // Settings path early: recipient failure reasons truncate at 100 chars.
    super(
      `Add your business postal address at ${BUSINESS_PROFILE_PATH} ` +
      `(Email Marketing → Profile) before sending — campaign and test emails must include it.`,
    );
    this.name = 'MissingMailingAddressError';
  }
}

/** Real address on file, or null. Never invents one. */
export async function getWorkspaceMailingAddress(
  workspaceId: string,
): Promise<WorkspaceMailingAddress | null> {
  const profile = await (db as any).businessProfile
    ?.findUnique?.({ where: { workspaceId }, select: { businessName: true, physicalAddress: true } })
    .catch(() => null);
  const physicalAddress = typeof profile?.physicalAddress === 'string' ? profile.physicalAddress.trim() : '';
  if (!physicalAddress) return null;
  const businessName = typeof profile?.businessName === 'string' ? profile.businessName.trim() : '';
  return { businessName, physicalAddress };
}

export async function requireWorkspaceMailingAddress(
  workspaceId: string,
): Promise<WorkspaceMailingAddress> {
  const address = await getWorkspaceMailingAddress(workspaceId);
  if (!address) throw new MissingMailingAddressError();
  return address;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function addressLine(address: WorkspaceMailingAddress): string {
  return address.businessName
    ? `${address.businessName} · ${address.physicalAddress}`
    : address.physicalAddress;
}

/** Append the postal-address footer to HTML, once (idempotent). */
export function appendMailingAddressFooterHtml(
  html: string,
  address: WorkspaceMailingAddress,
): string {
  if (!html || html.includes(address.physicalAddress) || html.includes(escapeHtml(address.physicalAddress))) {
    return html;
  }
  const footer =
    `<p style="font-size: 12px; color: #9ca3af; margin-top: 24px;">${escapeHtml(addressLine(address))}</p>`;
  if (html.includes('</body>')) return html.replace('</body>', `${footer}</body>`);
  return `${html}${footer}`;
}

/** Append the postal-address footer to plain text, once (idempotent). */
export function appendMailingAddressFooterText(
  text: string,
  address: WorkspaceMailingAddress,
): string {
  if (!text || text.includes(address.physicalAddress)) return text;
  return `${text.replace(/\s+$/, '')}\n\n---\n${addressLine(address)}`;
}

/** Honest preview notice when no address is on file — never a fake address. */
export function missingMailingAddressPreviewHtml(): string {
  return (
    `<p style="font-size: 12px; color: #b45309; margin-top: 24px;">` +
    `No business postal address on file. Add it in Email Marketing → Profile ` +
    `(${BUSINESS_PROFILE_PATH}) — campaigns and test emails cannot send without it.</p>`
  );
}
