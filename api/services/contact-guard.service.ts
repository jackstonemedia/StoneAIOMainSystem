'use strict';

// Do-not-contact guard for 1:1 email (Unified slice C).
//
// Contact.dndEnabled is the one real do-not-contact flag. Campaigns and
// sequences already honour suppression; a human (or the Assistant)
// sending a one-to-one Gmail message did not check anything, so a
// contact who asked not to be contacted could still be emailed from
// Conversations, the CRM email action, or the Assistant. Every 1:1
// Gmail path now calls this first and refuses honestly — nothing is
// sent, and the caller records/shows the reason.
//
// Suppression (SuppressionEntry) is deliberately NOT checked here: it
// is a marketing unsubscribe, and blocking a direct reply to a
// customer who unsubscribed from campaigns would break support.
// Suppression is surfaced as a visible warning in the UI instead.

import { db } from '../../infrastructure/database/client.js';

export class ContactDndError extends Error {
  code = 'CONTACT_DND';
  constructor(message: string) {
    super(message);
    this.name = 'ContactDndError';
  }
}

function dndMessage(contact: { firstName?: string | null; lastName?: string | null; email?: string | null }): string {
  const name = [contact.firstName, contact.lastName].filter(Boolean).join(' ').trim();
  const who = name || contact.email || 'This contact';
  return `${who} has Do Not Contact turned on, so this email was not sent. Turn it off on the contact record if they have agreed to hear from you.`;
}

/**
 * Throws ContactDndError when the recipient is a workspace contact with
 * dndEnabled. Identify the recipient by known contact row, contactId,
 * and/or email — whichever the caller has. An email that matches no
 * contact is not blocked (there is no DND flag to honour).
 */
export async function assertEmailRecipientNotDnd(
  workspaceId: string,
  recipient: {
    contact?: { dndEnabled?: boolean | null; firstName?: string | null; lastName?: string | null; email?: string | null } | null;
    contactId?: string | null;
    email?: string | null;
  },
): Promise<void> {
  if (recipient.contact?.dndEnabled) {
    throw new ContactDndError(dndMessage(recipient.contact));
  }
  // Known row already checked and clear, and it is the same person the
  // email would resolve to — no second lookup needed.
  if (recipient.contact && !recipient.email) return;
  if (recipient.contact && recipient.email && recipient.contact.email?.toLowerCase() === recipient.email.toLowerCase()) return;

  let found: any = null;
  if (recipient.contactId) {
    found = await db.contact.findFirst({
      where: { id: recipient.contactId, workspaceId },
      select: { dndEnabled: true, firstName: true, lastName: true, email: true },
    });
  }
  if (!found && recipient.email) {
    found = await db.contact.findFirst({
      where: { workspaceId, email: { equals: recipient.email, mode: 'insensitive' } },
      select: { dndEnabled: true, firstName: true, lastName: true, email: true },
    });
  }
  if (found?.dndEnabled) {
    throw new ContactDndError(dndMessage(found));
  }
}
