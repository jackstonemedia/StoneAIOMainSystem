import React, { useEffect, useRef, useState } from 'react';
import { MoreHorizontal, Edit3, Pin, Trash2, Share, Check } from 'lucide-react';
import type { AssistantConversation, AssistantMessage } from '../../lib/api/assistant';

/**
 * Thread header menu + context ring.
 * Ring/details use real message token counts. No model context limit is
 * exposed by the API (traced 2026-12-30), so the ring is scaled to a
 * labelled 100k-token reference instead of inventing a limit.
 */
const RING_REFERENCE_TOKENS = 100_000;

interface ThreadMenuProps {
  conversation: AssistantConversation;
  messages: AssistantMessage[];
  mode: string;
  thinking: string;
  onRename: (id: string, title: string) => Promise<void>;
  onTogglePin: (id: string, isPinned: boolean) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onShare: () => void;
  hideRing?: boolean;
}

export function ContextRing({ usedTokens }: { usedTokens: number }) {
  const fraction = Math.min(usedTokens / RING_REFERENCE_TOKENS, 1);
  const r = 8;
  const circumference = 2 * Math.PI * r;
  return (
    <svg
      width="20" height="20" viewBox="0 0 20 20" role="img"
      aria-label={`Context: ${usedTokens.toLocaleString()} tokens used in this chat`}
    >
      <circle cx="10" cy="10" r={r} fill="none" stroke="var(--ma-border)" strokeWidth="2.5" />
      <circle
        cx="10" cy="10" r={r} fill="none"
        stroke="var(--ma-secondary)" strokeWidth="2.5" strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - fraction)}
        transform="rotate(-90 10 10)"
        style={{ transition: 'stroke-dashoffset 120ms ease-out' }}
      />
    </svg>
  );
}

export function ThreadMenu({
  conversation, messages, mode, thinking, onRename, onTogglePin, onDelete, onShare, hideRing = false,
}: ThreadMenuProps) {
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(conversation.title);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setTitle(conversation.title); }, [conversation.title]);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
        setRenaming(false);
        setConfirmDelete(false);
      }
    }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const inputTokens = messages.reduce((sum, m) => sum + (m.inputTokens || 0), 0);
  const outputTokens = messages.reduce((sum, m) => sum + (m.outputTokens || 0), 0);
  const usedTokens = inputTokens + outputTokens;

  const saveRename = async () => {
    const next = title.trim();
    if (next && next.length <= 120) await onRename(conversation.id, next);
    setRenaming(false);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative flex items-center gap-1">
      {!hideRing && (
        <span title={`${usedTokens.toLocaleString()} tokens used in this chat`} className="flex items-center">
          <ContextRing usedTokens={usedTokens} />
        </span>
      )}
      <button
        type="button"
        className="ma-icon-btn"
        style={{ width: 28, height: 28 }}
        aria-label="Thread options"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <MoreHorizontal className="w-4 h-4" />
      </button>

      {open && (
        <div className="ma-menu absolute left-0 top-full mt-1.5 w-[300px] max-w-[calc(100vw-32px)]" role="menu" aria-label="Thread">
          {renaming ? (
            <div className="p-2">
              <label className="block text-[12px] ma-muted mb-1.5">Chat title</label>
              <input
                className="ma-input w-full px-3 py-2"
                style={{ borderRadius: 10 }}
                value={title}
                maxLength={120}
                autoFocus
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') saveRename();
                  if (e.key === 'Escape') setRenaming(false);
                }}
              />
              <div className="flex justify-end gap-2 mt-2.5">
                <button type="button" className="ma-btn-ghost" onClick={() => setRenaming(false)}>Cancel</button>
                <button type="button" className="ma-btn-primary" onClick={saveRename}>
                  <Check className="w-3.5 h-3.5" /> Save
                </button>
              </div>
            </div>
          ) : confirmDelete ? (
            <div className="p-2">
              <p className="text-[13px] ma-text font-medium mb-1">Delete this chat?</p>
              <p className="text-[12px] ma-muted leading-relaxed mb-3">
                This permanently deletes the conversation and all its messages. This can’t be undone.
              </p>
              <div className="flex justify-end gap-2">
                <button type="button" className="ma-btn-ghost" onClick={() => setConfirmDelete(false)}>Cancel</button>
                <button
                  type="button" className="ma-btn-primary"
                  onClick={async () => { setOpen(false); setConfirmDelete(false); await onDelete(conversation.id); }}
                >
                  Delete
                </button>
              </div>
            </div>
          ) : (
            <>
              <button type="button" className="ma-menu-item" style={{ alignItems: 'center' }} onClick={() => setRenaming(true)}>
                <Edit3 className="w-4 h-4" /> Rename
              </button>
              <button type="button" className="ma-menu-item" style={{ alignItems: 'center' }}
                onClick={async () => { setOpen(false); await onTogglePin(conversation.id, !!conversation.pinnedAt); }}>
                <Pin className="w-4 h-4" /> {conversation.pinnedAt ? 'Unpin chat' : 'Pin chat'}
              </button>
              <button type="button" className="ma-menu-item" style={{ alignItems: 'center' }}
                onClick={() => { setOpen(false); onShare(); }}>
                <Share className="w-4 h-4" /> Copy chat link
              </button>
              <button type="button" className="ma-menu-item" style={{ alignItems: 'center' }} onClick={() => setConfirmDelete(true)}>
                <Trash2 className="w-4 h-4" /> Delete chat
              </button>
              <div className="ma-menu-label" style={{ borderTop: '1px solid var(--ma-border)', marginTop: 4, paddingTop: 10 }}>
                Details
              </div>
              <dl className="px-2.5 pb-2 space-y-1.5 text-[12px]">
                <div className="flex justify-between"><dt className="ma-muted">Messages</dt><dd className="ma-secondary">{messages.length}</dd></div>
                <div className="flex justify-between"><dt className="ma-muted">Tokens used</dt><dd className="ma-secondary">{usedTokens.toLocaleString()}</dd></div>
                <div className="flex justify-between"><dt className="ma-muted">Input / output</dt><dd className="ma-secondary">{inputTokens.toLocaleString()} / {outputTokens.toLocaleString()}</dd></div>
                <div className="flex justify-between"><dt className="ma-muted">Context ring</dt><dd className="ma-secondary">scaled to 100k reference</dd></div>
                <div className="flex justify-between"><dt className="ma-muted">Access mode</dt><dd className="ma-secondary">{mode === 'full' ? 'Full autonomy' : mode === 'draft' ? 'Draft' : 'Read-only'}</dd></div>
                <div className="flex justify-between"><dt className="ma-muted">Model tier</dt><dd className="ma-secondary">{thinking === 'extended' ? 'Deep' : 'Auto'}</dd></div>
                <div className="flex justify-between"><dt className="ma-muted">Started</dt><dd className="ma-secondary">{new Date(conversation.createdAt).toLocaleDateString()}</dd></div>
              </dl>
            </>
          )}
        </div>
      )}
    </div>
  );
}
