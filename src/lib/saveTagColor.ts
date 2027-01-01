import { apiFetch } from './apiClient';

/**
 * Persist a user-picked color for a tag name in this workspace.
 * Creates the tag row if needed; if it already exists, updates its
 * color. Best-effort: tagging itself must not fail on a color save.
 */
export async function saveTagColor(name: string, color: string): Promise<void> {
  const clean = name.trim();
  if (!clean || !color) return;
  try {
    const res = await apiFetch('/api/crm/tags', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: clean, color }),
    });
    if (res.ok) return;
    // Already exists (unique workspace+name): find it and PUT the color.
    const list = await apiFetch('/api/crm/tags').then((r) => (r.ok ? r.json() : []));
    const existing = (Array.isArray(list) ? list : []).find(
      (t: any) => String(t?.name || '').trim().toLowerCase() === clean.toLowerCase(),
    );
    if (existing?.id) {
      await apiFetch(`/api/crm/tags/${existing.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ color }),
      });
    }
  } catch { /* best-effort */ }
}
