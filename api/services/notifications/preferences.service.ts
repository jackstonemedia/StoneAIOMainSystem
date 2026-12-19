/**
 * In-app notification preferences — Tier 3 Tranche A, Fix 11; producers
 * completed in Unified Slice F.
 *
 * The Settings toggles were local useState that only ever showed a toast:
 * nothing was persisted and no producer read them. Preferences live in
 * NotificationPreference (one row per toggle key; a missing row means the
 * default, enabled). Only keys with a real producer belong in
 * NOTIFICATION_KEYS — a toggle that promises a notification no code ever
 * sends is a lie, not a setting. Every key below has a producer in
 * producers.service.ts (or an existing call site routed through it);
 * keep NOTIF_PREFS in Settings.tsx in sync when adding one.
 */
import { db } from '../../../infrastructure/database/client.js';

export const NOTIFICATION_KEYS = [
  'new_contact',
  'inbox_reply',
  'task_due',
  'appointment',
  'automation_failed',
  'beta_expiry',
  'billing',
  'feedback',
] as const;
export type NotificationKey = (typeof NOTIFICATION_KEYS)[number];

export const NOTIFICATION_DEFAULTS: Record<NotificationKey, boolean> = {
  new_contact: true,
  inbox_reply: true,
  task_due: true,
  appointment: true,
  automation_failed: true,
  beta_expiry: true,
  billing: true,
  feedback: true,
};

export async function getNotificationPreferences(
  workspaceId: string,
): Promise<Record<string, boolean>> {
  const rows = await db.notificationPreference.findMany({ where: { workspaceId } });
  const prefs: Record<string, boolean> = { ...NOTIFICATION_DEFAULTS };
  for (const row of rows) {
    if ((NOTIFICATION_KEYS as readonly string[]).includes(row.key)) {
      prefs[row.key] = row.enabled;
    }
  }
  return prefs;
}

export async function setNotificationPreferences(
  workspaceId: string,
  prefs: Record<string, boolean>,
): Promise<Record<string, boolean>> {
  for (const key of NOTIFICATION_KEYS) {
    if (prefs[key] === undefined) continue;
    await db.notificationPreference.upsert({
      where: { workspaceId_key: { workspaceId, key } },
      update: { enabled: !!prefs[key] },
      create: { workspaceId, key, enabled: !!prefs[key] },
    });
  }
  return getNotificationPreferences(workspaceId);
}

export async function isNotificationEnabled(
  workspaceId: string,
  key: NotificationKey,
): Promise<boolean> {
  const row = await db.notificationPreference.findUnique({
    where: { workspaceId_key: { workspaceId, key } },
  });
  return row ? row.enabled : NOTIFICATION_DEFAULTS[key];
}
