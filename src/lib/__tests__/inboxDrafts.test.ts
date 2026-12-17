import { describe, it, expect } from 'vitest';
import { draftKey, loadDraft, saveDraft, clearDraft } from '../inboxDrafts';

function fakeStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

const a = { workspaceId: 'ws1', userId: 'u1', source: 'legacy', threadId: 't1' };
const b = { workspaceId: 'ws1', userId: 'u1', source: 'legacy', threadId: 't2' };

describe('per-thread inbox drafts (Phase 2 Slice 5)', () => {
  it('keys drafts by workspace:user:source:id', () => {
    expect(draftKey(a)).toBe('stone-inbox-draft:ws1:u1:legacy:t1');
  });

  it('a draft for thread A never appears in thread B (wrong-recipient guard)', () => {
    const storage = fakeStorage();
    saveDraft(a, 'reply meant for A', storage);
    expect(loadDraft(a, storage)).toBe('reply meant for A');
    expect(loadDraft(b, storage)).toBe('');
  });

  it('isolates by workspace, user, and source too', () => {
    const storage = fakeStorage();
    saveDraft(a, 'hello', storage);
    expect(loadDraft({ ...a, workspaceId: 'ws2' }, storage)).toBe('');
    expect(loadDraft({ ...a, userId: 'u2' }, storage)).toBe('');
    expect(loadDraft({ ...a, source: 'live' }, storage)).toBe('');
  });

  it('clears on send and empty text removes the key', () => {
    const storage = fakeStorage();
    saveDraft(a, 'hello', storage);
    clearDraft(a, storage);
    expect(loadDraft(a, storage)).toBe('');
    saveDraft(a, 'again', storage);
    saveDraft(a, '', storage);
    expect(storage.map.size).toBe(0);
  });
});
