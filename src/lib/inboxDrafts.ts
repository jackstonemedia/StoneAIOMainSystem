/**
 * Per-thread inbox reply drafts (Phase 2 Slice 5).
 *
 * One shared draft state across threads was a wrong-recipient risk:
 * type a reply to A, click B, hit Send. Drafts are now keyed
 * workspace:user:source:id in localStorage, restored when the thread
 * is reopened, and cleared on send. Pure key/value helpers so the
 * isolation logic is unit-testable without a DOM.
 */
export interface DraftScope {
  workspaceId: string;
  userId: string;
  source: string;
  threadId: string;
}

export function draftKey(scope: DraftScope): string {
  return `stone-inbox-draft:${scope.workspaceId}:${scope.userId}:${scope.source}:${scope.threadId}`;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadDraft(scope: DraftScope, storage: StorageLike | null = defaultStorage()): string {
  if (!storage) return '';
  try {
    return storage.getItem(draftKey(scope)) ?? '';
  } catch {
    return '';
  }
}

export function saveDraft(scope: DraftScope, text: string, storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try {
    if (text) storage.setItem(draftKey(scope), text);
    else storage.removeItem(draftKey(scope));
  } catch {
    // A failed draft write must never break composing.
  }
}

export function clearDraft(scope: DraftScope, storage: StorageLike | null = defaultStorage()): void {
  saveDraft(scope, '', storage);
}
