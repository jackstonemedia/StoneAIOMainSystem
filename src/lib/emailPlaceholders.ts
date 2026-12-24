/**
 * One Insert field, one placeholder format (blueprint 5B.4): the UI only
 * ever writes canonical `{{namespace.field | fallback:"..."}}`. Legacy
 * aliases ({{first_name}} etc.) still resolve on read server-side, but
 * unknown/misspelled fields block at Review instead of sending literally.
 */
export const INSERT_FIELDS = [
  { label: 'First name', tag: '{{contact.first_name | fallback:"there"}}' },
  { label: 'Last name', tag: '{{contact.last_name}}' },
  { label: 'Full name', tag: '{{contact.name}}' },
  { label: 'Email', tag: '{{contact.email}}' },
  { label: 'Phone', tag: '{{contact.phone}}' },
  { label: 'Business name', tag: '{{business.name}}' },
  { label: 'Sender name', tag: '{{sender.name}}' },
  { label: 'Booking link', tag: '{{business.booking_link}}' },
] as const;

const KNOWN_FIELDS = new Set([
  'contact.first_name', 'contact.last_name', 'contact.name', 'contact.email',
  'contact.phone', 'business.name', 'sender.name', 'business.booking_link',
  'subject',
]);
const LEGACY_FIELDS = new Set([
  'first_name', 'last_name', 'name', 'email', 'phone', 'business_name',
  'company', 'full_name',
]);

export function unknownFields(text: string): string[] {
  const out: string[] = [];
  for (const m of (text || '').matchAll(/\{\{([^}]+)\}\}/g)) {
    const key = m[1].split('|')[0].trim();
    if (!KNOWN_FIELDS.has(key) && !LEGACY_FIELDS.has(key) && !out.includes(key)) out.push(key);
  }
  return out;
}
