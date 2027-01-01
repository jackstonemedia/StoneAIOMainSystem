/**
 * Saved tag colors (Jack 2027-01-01): PUT color persists workspace-scoped,
 * palette validated, another workspace's tag id is not found, sentinel
 * defaults never override the derived color (frontend resolve).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const state = vi.hoisted(() => ({
  tags: new Map<string, any>(),
  updates: [] as any[],
}));

vi.mock('../../infrastructure/database/client.js', () => ({
  db: {
    tag: {
      findUnique: vi.fn(async ({ where }: any) => {
        const t = state.tags.get(where.id);
        return t && t.workspaceId === where.workspaceId ? t : null;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const t = state.tags.get(where.id);
        if (!t || t.workspaceId !== where.workspaceId) throw new Error('not found');
        Object.assign(t, data);
        state.updates.push({ where, data });
        return t;
      }),
      create: vi.fn(async ({ data }: any) => {
        const t = { id: `tag_${state.tags.size + 1}`, ...data };
        state.tags.set(t.id, t);
        return t;
      }),
    },
    contact: { findMany: vi.fn(async () => []) },
    deal: { findMany: vi.fn(async () => []) },
  },
}));

import { updateTag } from '../services/crm.service.js';
import { createTag as createOppTag, updateTag as updateOppTag } from '../services/opportunities.service.js';
import { validateTagColor } from '../services/tagColor.js';

describe('saved tag colors', () => {
  beforeEach(() => {
    state.tags.clear();
    state.updates = [];
    state.tags.set('t1', { id: 't1', workspaceId: 'ws_a', name: 'VIP', color: '#52677D' });
    state.tags.set('t2', { id: 't2', workspaceId: 'ws_b', name: 'VIP', color: '#52677D' });
  });

  it('PUT color saves and is reused on read-back', async () => {
    const updated = await updateTag('t1', 'ws_a', { color: '#2E9163' });
    expect(updated.color).toBe('#2E9163');
    expect(state.tags.get('t1').color).toBe('#2E9163');
    // rename without color keeps the saved color
    const renamed = await updateTag('t1', 'ws_a', { name: 'VIP Client' });
    expect(renamed.color).toBe('#2E9163');
  });

  it('tenant isolation: another workspace cannot recolor or rename', async () => {
    await expect(updateTag('t2', 'ws_a', { color: '#D95D43' })).rejects.toThrow('Tag not found');
    expect(state.tags.get('t2').color).toBe('#52677D');
    await expect(updateOppTag('t2', 'ws_a', { color: '#D95D43' })).rejects.toThrow('Tag not found');
  });

  it('palette validation rejects arbitrary colors', async () => {
    await expect(updateTag('t1', 'ws_a', { color: '#123456' })).rejects.toThrow(/palette/);
    await expect(updateTag('t1', 'ws_a', { color: 'red; background:url(x)' })).rejects.toThrow(/palette/);
    expect(validateTagColor('#d95d43')).toBe('#D95D43');
    expect(validateTagColor(undefined)).toBeUndefined();
    expect(validateTagColor('#000000')).toBeNull();
  });

  it('new tag created with chosen color saves it; no color = sentinel', async () => {
    const chosen = await createOppTag('ws_a', { name: 'Partner', color: '#8574BA' });
    expect(chosen.color).toBe('#8574BA');
    const plain = await createOppTag('ws_a', { name: 'Cold Lead' });
    expect(plain.color).toBe('#52677D');
    await expect(createOppTag('ws_a', { name: 'Bad', color: '#abcdef' })).rejects.toThrow(/palette/);
  });
});
