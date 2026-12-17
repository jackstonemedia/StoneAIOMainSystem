/**
 * Discord community entry (Phase 2 Slice 3).
 *
 * The invite URL is deployment config, never hardcoded: set
 * VITE_DISCORD_INVITE_URL (see .env.example) once the server invite
 * exists. Until then this is null and NO Discord link renders anywhere —
 * a fake or guessed invite is worse than none.
 */
const raw = ((import.meta as any).env?.VITE_DISCORD_INVITE_URL as string | undefined)?.trim();

export const DISCORD_INVITE_URL: string | null =
  raw && /^https:\/\/(discord\.gg|discord\.com\/invite)\//.test(raw) ? raw : null;
