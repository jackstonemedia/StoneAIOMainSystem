import { useState } from 'react';
import { HelpCircle, Loader2, MessageSquarePlus, X } from 'lucide-react';
import { apiFetch } from '../../lib/apiClient';
import { DISCORD_INVITE_URL } from '../../lib/community';

/**
 * In-product feedback entry (Phase 2 Slice 3). Records a real FeedbackItem
 * in this workspace via POST /api/feedback — success is only shown after
 * the server confirms. The Discord community link sits beside it, and
 * only renders when VITE_DISCORD_INVITE_URL is configured.
 */
export function FeedbackButton({ collapsed = false }: { collapsed?: boolean }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<'feedback' | 'bug' | 'support'>('feedback');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const submit = async () => {
    if (!body.trim() || sending) return;
    setSending(true);
    setError(null);
    try {
      const r = await apiFetch('/api/feedback', {
        method: 'POST',
        body: JSON.stringify({
          kind,
          body: body.trim(),
          pageUrl: window.location.pathname,
          source: 'in_app',
        }),
      });
      if (!r.ok) throw new Error(`Request failed (${r.status})`);
      setSent(true);
      setBody('');
    } catch (e: any) {
      setError(e?.message || 'Could not send feedback. Please try again.');
    } finally {
      setSending(false);
    }
  };

  const close = () => {
    setOpen(false);
    setSent(false);
    setError(null);
  };

  return (
    <>
      <div className={collapsed ? 'flex flex-col items-center gap-1' : 'flex items-center gap-1 px-3'}>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={
            collapsed
              ? 'w-8 h-8 rounded-lg flex items-center justify-center transition-colors hover:bg-[var(--sidebar-active)]'
              : 'flex-1 flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] font-medium text-left transition-colors hover:bg-[var(--sidebar-active)]'
          }
          style={{ color: 'var(--sidebar-text-muted)' }}
          title="Send feedback"
        >
          <HelpCircle className="w-4 h-4 shrink-0" strokeWidth={1.75} />
          {!collapsed && <span>Feedback</span>}
        </button>
        {DISCORD_INVITE_URL && (
          <a
            href={DISCORD_INVITE_URL}
            target="_blank"
            rel="noreferrer"
            className={
              collapsed
                ? 'w-8 h-8 rounded-lg flex items-center justify-center transition-colors hover:bg-[var(--sidebar-active)]'
                : 'flex items-center gap-2 px-2.5 py-2 rounded-xl text-[13px] font-medium transition-colors hover:bg-[var(--sidebar-active)]'
            }
            style={{ color: 'var(--sidebar-text-muted)' }}
            title="Join the Discord community"
          >
            <MessageSquarePlus className="w-4 h-4 shrink-0" strokeWidth={1.75} />
            {!collapsed && <span>Discord</span>}
          </a>
        )}
      </div>

      {open && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4" onClick={close}>
          <div
            className="w-full max-w-md rounded-2xl border border-border bg-surface p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-1">
              <h3 className="text-sm font-semibold text-text-main">Send feedback</h3>
              <button type="button" onClick={close} className="text-text-muted hover:text-text-main" aria-label="Close">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[12px] text-text-muted mb-4">
              This is recorded in your workspace so the Stone AIO team can follow up.
              {DISCORD_INVITE_URL && (
                <>
                  {' '}Prefer to talk it through?{' '}
                  <a href={DISCORD_INVITE_URL} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                    Join the Discord community
                  </a>
                  .
                </>
              )}
            </p>

            {sent ? (
              <div className="py-6 text-center">
                <p className="text-sm font-medium text-text-main">Thanks — feedback recorded.</p>
                <button
                  type="button"
                  onClick={close}
                  className="mt-4 px-4 py-2 rounded-lg bg-primary text-white text-xs font-semibold"
                >
                  Done
                </button>
              </div>
            ) : (
              <>
                <div className="flex gap-1.5 mb-3">
                  {([
                    ['feedback', 'Feedback'],
                    ['bug', 'Bug'],
                    ['support', 'Need help'],
                  ] as const).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setKind(k)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                        kind === k
                          ? 'bg-primary text-white border-primary'
                          : 'border-border text-text-muted hover:text-text-main'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <textarea
                  autoFocus
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  rows={5}
                  placeholder="What happened, or what would make this better?"
                  className="w-full px-3 py-2.5 rounded-xl border border-border bg-bg text-sm text-text-main focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
                {error && <p className="text-xs text-rose-400 mt-2">{error}</p>}
                <div className="flex justify-end gap-2 mt-4">
                  <button
                    type="button"
                    onClick={close}
                    className="px-4 py-2 rounded-lg border border-border text-xs font-semibold text-text-muted hover:text-text-main"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={submit}
                    disabled={!body.trim() || sending}
                    className="px-4 py-2 rounded-lg bg-primary text-white text-xs font-semibold disabled:opacity-50 flex items-center gap-1.5"
                  >
                    {sending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Send feedback
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
