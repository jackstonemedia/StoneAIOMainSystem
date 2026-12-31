/**
 * Compose — full-page Macro-standard card. Borderless To/Cc/Bcc/Subject
 * with muted labels, body, toolbar (attach / format / emoji / AI draft /
 * schedule menu), white circular send. Channel toggle Email | Text:
 * Text is a Twilio-ready design preview only — no number is connected,
 * the segment counter is real math, and nothing can send.
 *
 * Honesty rules: Cc/Bcc and attachments have no send path yet, so a
 * filled Cc/Bcc or an attached file blocks Send with the reason on
 * screen instead of silently dropping them. AI draft only exists with
 * a source conversation (the real copilot route); a blank compose says
 * so. Schedule options are disabled until scheduled send exists —
 * "Save draft" is the real action.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, ArrowUp, Bell, Bold, CalendarClock, Clock, Image as ImageIcon, Italic,
  Link2, List, Mail, MessageSquare, Paperclip, Smile, Sparkles, Type, X,
} from 'lucide-react';
import { Button, HiddenFileInput, TextAreaField, TextField, useToast } from '../../../components/shared';
import { conversationsApi } from '../../../lib/api/conversations';
import { crmApi } from '../../../lib/api/crm';
import { smsSegments, type ChannelChip } from './macroInboxModel';

export interface ComposeInit {
  to?: string;
  subject?: string;
  body?: string;
  channel?: 'email' | 'texts';
  /** Forward/reply context label, e.g. "Forwarding from Jane". */
  contextLabel?: string;
}

const EMOJI = ['👍', '🙏', '✅', '📅', '📞', '💬', '⭐', '🔥', '👋', '🤝', '📍', '⏰', '💡', '🎉', '❤️', '😊'];
const DRAFT_KEY = 'stone-inbox-compose-draft';

export default function MacroCompose({
  init,
  onClose,
  onSent,
  onAiDraft,
  fromAccount,
}: {
  init: ComposeInit;
  onClose: () => void;
  onSent: (conversationId: string) => void;
  /** Real copilot draft from a source conversation; null = unavailable. */
  onAiDraft?: (() => Promise<string | null>) | null;
  /** Connected mailbox shown in the From pill; null = none connected. */
  fromAccount?: string | null;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [channel, setChannel] = useState<'email' | 'texts'>(init.channel ?? 'email');
  const [search, setSearch] = useState('');
  type Recipient = { label: string; email: string; contactId?: string | null };
  const [recipients, setRecipients] = useState<Recipient[]>(
    init.to && init.to.includes('@') ? [{ label: init.to, email: init.to }] : [],
  );
  const [autosavedAt, setAutosavedAt] = useState<string | null>(null);
  const [pendingSend, setPendingSend] = useState<number | null>(null); // seconds left
  const sendTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const [showCc, setShowCc] = useState(false);
  const [cc, setCc] = useState('');
  const [bcc, setBcc] = useState('');
  const [phone, setPhone] = useState('');
  const [subject, setSubject] = useState(init.subject ?? '');
  const [body, setBody] = useState(init.body ?? '');
  const [files, setFiles] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);
  const [pop, setPop] = useState<'emoji' | 'schedule' | 'format' | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Restore a saved blank compose draft (not forward/reply inits).
  useEffect(() => {
    if (init.to || init.subject || init.body) return;
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (Array.isArray(d.recipients)) setRecipients(d.recipients);
      else if (d.to) setRecipients([{ label: d.to, email: d.to }]);
      if (d.subject) setSubject(d.subject);
      if (d.body) setBody(d.body);
      if (d.cc) { setCc(d.cc); setShowCc(true); }
      if (d.bcc) { setBcc(d.bcc); setShowCc(true); }
    } catch { /* draft only */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Autosave (device-local) — every edit, debounced; cleared on send.
  useEffect(() => {
    if (pendingSend !== null) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify({ recipients, subject, body, cc, bcc }));
        setAutosavedAt(new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }));
      } catch { /* draft only */ }
    }, 600);
    return () => clearTimeout(t);
  }, [recipients, subject, body, cc, bcc, pendingSend]);
  useEffect(() => () => { if (sendTimer.current) clearInterval(sendTimer.current); }, []);

  const addRecipient = (r: Recipient) => {
    setRecipients((prev) =>
      prev.some((x) => x.email.toLowerCase() === r.email.toLowerCase()) ? prev : [...prev, r]);
    setSearch('');
  };
  const addTypedRecipient = () => {
    const email = search.trim().replace(/,$/, '');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return false;
    addRecipient({ label: email, email });
    return true;
  };

  const { data: rawContacts } = useQuery({
    queryKey: ['conversations', 'all-contacts'],
    queryFn: () => crmApi.getContacts(),
    staleTime: 60_000,
  });
  const allContacts: any[] = useMemo(
    () =>
      (Array.isArray(rawContacts)
        ? rawContacts
        : Array.isArray((rawContacts as any)?.contacts)
          ? (rawContacts as any).contacts
          : []
      ).filter((c: any) => c.email),
    [rawContacts],
  );
  const results =
    channel === 'email' && search.trim().length >= 2
      ? allContacts
          .filter((c) => {
            const q = search.toLowerCase();
            const name = `${c.firstName ?? ''} ${c.lastName ?? ''}`.toLowerCase();
            return name.includes(q) || (c.email ?? '').toLowerCase().includes(q);
          })
          .slice(0, 6)
      : [];

  const recipientEmail = recipients.map((r) => r.email).join(', ');
  const ccBccFilled = !!(cc.trim() || bcc.trim());
  const blockedReason =
    channel === 'texts'
      ? 'Texts are not connected yet — this is a preview and nothing sends.'
      : ccBccFilled
        ? 'Cc/Bcc cannot send yet. Clear them to send, so nobody is silently dropped.'
        : files.length > 0
          ? 'Attachments cannot send yet. Remove the file to send.'
          : null;
  const canSend =
    channel === 'email' && recipients.length > 0 && !!subject.trim() && !!body.trim()
    && !blockedReason && pendingSend === null;
  const segments = smsSegments(body);

  const create = useMutation({
    mutationFn: async () => {
      let first: any = null;
      for (const r of recipients) {
        const conv = await conversationsApi.create({
          contactId: r.contactId ?? null,
          channel: 'email',
          subject: subject.trim(),
          body: body.trim(),
          to: r.email,
        });
        if (!first) first = conv;
      }
      return first;
    },
    onSuccess: (conv: any) => {
      try { localStorage.removeItem(DRAFT_KEY); } catch { /* draft only */ }
      qc.invalidateQueries({ queryKey: ['unified-inbox', 'list'] });
      toast('success', 'Email sent');
      onSent(conv.id);
    },
    onError: (e: any) => {
      setError(e?.response?.data?.error || e?.message || 'Send failed');
      setFailedId(e?.response?.data?.conversationId ?? null);
      qc.invalidateQueries({ queryKey: ['unified-inbox', 'list'] });
    },
  });

  const wrapSelection = (before: string, after = before) => {
    const el = bodyRef.current;
    if (!el) return;
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const selected = body.slice(start, end) || 'text';
    const next = body.slice(0, start) + before + selected + after + body.slice(end);
    setBody(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  };
  const insertAtCursor = (text: string) => {
    const el = bodyRef.current;
    const at = el?.selectionStart ?? body.length;
    setBody(body.slice(0, at) + text + body.slice(at));
    requestAnimationFrame(() => el?.focus());
  };
  const saveDraft = () => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ recipients, subject, body, cc, bcc }));
      toast('success', 'Draft saved on this device');
    } catch {
      toast('error', 'Draft could not be saved');
    }
    setPop(null);
  };
  const runAiDraft = async () => {
    if (!onAiDraft) return;
    setAiLoading(true);
    try {
      const draft = await onAiDraft();
      if (draft) {
        setBody(draft);
        toast('success', 'AI draft added — review before sending');
      }
    } finally {
      setAiLoading(false);
    }
  };

  // Undo send: pressing Send starts a 5-second window; Undo cancels
  // before anything dispatches. After the window the exact text sends.
  const startSend = () => {
    setError(null);
    setPendingSend(5);
    sendTimer.current = setInterval(() => {
      setPendingSend((left) => {
        if (left === null) return null;
        if (left <= 1) {
          if (sendTimer.current) clearInterval(sendTimer.current);
          create.mutate();
          return null;
        }
        return left - 1;
      });
    }, 1000);
  };
  const undoSend = () => {
    if (sendTimer.current) clearInterval(sendTimer.current);
    setPendingSend(null);
    toast('success', 'Send undone — draft kept, nothing was sent');
  };
  const sendNow = () => {
    if (sendTimer.current) clearInterval(sendTimer.current);
    setPendingSend(null);
    create.mutate();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-3 sm:px-6 sm:py-4" aria-label="Compose">
      <div className="mx-auto flex w-full max-w-[920px] flex-1 flex-col">
        <div className="mb-2 flex h-9 items-center gap-2">
          <Button className="mi-icon-btn" iconOnly aria-label="Back to inbox" onClick={onClose}
            icon={<ArrowLeft className="h-4 w-4" aria-hidden />} />
          {init.contextLabel && (
            <h2 className="truncate text-[14px] font-semibold text-[var(--mi-text)]">
              {init.contextLabel}
            </h2>
          )}
          <span className="flex-1" />
          {channel === 'texts' && (
            <div className="mi-segmented" role="group" aria-label="Channel">
              <Button className="mi-segment" aria-pressed={false}
                icon={<Mail className="h-3.5 w-3.5" aria-hidden />}
                onClick={() => setChannel('email')}>Email</Button>
              <Button className="mi-segment" aria-pressed
                icon={<MessageSquare className="h-3.5 w-3.5" aria-hidden />}
                onClick={() => setChannel('texts')}>Text</Button>
            </div>
          )}
        </div>

        {channel === 'texts' && (
          <p role="note" className="mb-3 rounded-[12px] border border-[var(--mi-border)] bg-[var(--mi-card)] px-4 py-3 text-[13px] text-[var(--mi-secondary)]">
            <span className="font-semibold text-[var(--mi-text)]">Texts — coming soon.</span>{' '}
            No texting number is connected, so this is a design preview: type to see the
            segment counter, but nothing can send and no charge can happen.
          </p>
        )}

        <div className="mi-compose-card flex min-h-[520px] flex-col px-5 py-4 sm:px-7 sm:py-5">
          {channel === 'email' ? (
            <>
              <div className="flex items-center gap-2 pb-1">
                <span className="mi-field-label !pt-0">From</span>
                {fromAccount ? (
                  <span className="mi-from-pill" title={fromAccount}>
                    <span aria-hidden className="mi-from-disc">
                      {fromAccount.replace(/[^a-zA-Z]/g, '').slice(0, 2).toUpperCase() || 'S'}
                    </span>
                    <span className="max-w-[320px] truncate">{fromAccount}</span>
                  </span>
                ) : (
                  <span className="text-[13px] text-[var(--mi-muted)]">
                    No mailbox connected — connect Gmail to send
                  </span>
                )}
              </div>
              <div className="flex items-start gap-2 border-b border-[var(--mi-border)]">
                <span className="mi-field-label">To</span>
                <div className="relative min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 py-1">
                    {recipients.map((r) => (
                      <span key={r.email} className="mi-recipient-chip" title={r.email}>
                        <span className="max-w-[220px] truncate">{r.label}</span>
                        <Button className="mi-row-action" iconOnly aria-label={`Remove ${r.email}`}
                          onClick={() => setRecipients(recipients.filter((x) => x.email !== r.email))}
                          icon={<X className="h-3.5 w-3.5" aria-hidden />} />
                      </span>
                    ))}
                    <TextField
                      className="mi-borderless min-w-[180px] flex-1"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.key === 'Enter' || e.key === ',') && addTypedRecipient()) e.preventDefault();
                        if (e.key === 'Backspace' && !search && recipients.length) {
                          setRecipients(recipients.slice(0, -1));
                        }
                      }}
                      onBlur={() => addTypedRecipient()}
                      placeholder={recipients.length ? 'Add another…' : 'Customers or email addresses'}
                      aria-label="Recipient"
                    />
                  </div>
                  {results.length > 0 && (
                    <div className="mi-pop absolute left-0 right-0 top-full z-20 mt-1 p-1.5">
                      {results.map((c) => (
                        <Button key={c.id} className="mi-pop-item"
                          onClick={() => addRecipient({
                            label: `${c.firstName ?? ''} ${c.lastName ?? ''}`.trim() || c.email,
                            email: c.email,
                            contactId: c.id,
                          })}>
                          {`${c.firstName ?? ''} ${c.lastName ?? ''}`.trim() || c.email}
                          <span className="ml-2 text-[var(--mi-muted)]">{c.email}</span>
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
                {!showCc && (
                  <span className="mt-1 flex shrink-0 items-center">
                    <Button className="mi-btn mi-btn-ghost !px-2" onClick={() => setShowCc(true)}>Cc</Button>
                    <Button className="mi-btn mi-btn-ghost !px-2" onClick={() => setShowCc(true)}>Bcc</Button>
                  </span>
                )}
              </div>
              {showCc && (
                <>
                  <div className="flex items-start gap-2 border-b border-[var(--mi-border)]">
                    <span className="mi-field-label">Cc</span>
                    <TextField className="mi-borderless flex-1" value={cc}
                      onChange={(e) => setCc(e.target.value)} aria-label="Cc" placeholder="Cc" />
                  </div>
                  <div className="flex items-start gap-2 border-b border-[var(--mi-border)]">
                    <span className="mi-field-label">Bcc</span>
                    <TextField className="mi-borderless flex-1" value={bcc}
                      onChange={(e) => setBcc(e.target.value)} aria-label="Bcc" placeholder="Bcc" />
                  </div>
                </>
              )}
              <div className="flex items-start gap-2 border-b border-[var(--mi-border)]">
                <span className="mi-field-label">Subject</span>
                <TextField className="mi-borderless flex-1" value={subject}
                  onChange={(e) => setSubject(e.target.value)} aria-label="Subject"
                  placeholder="Subject" />
              </div>
            </>
          ) : (
            <div className="flex items-start gap-2 border-b border-[var(--mi-border)]">
              <span className="mi-field-label">To</span>
              <TextField className="mi-borderless flex-1" value={phone}
                onChange={(e) => setPhone(e.target.value)} aria-label="Phone number"
                placeholder="Phone number (preview only)" inputMode="tel" />
            </div>
          )}

          <TextAreaField
            ref={bodyRef}
            className="mi-borderless mt-2 min-h-[240px] flex-1"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={channel === 'texts' ? 'Text message…' : 'Write your message…'}
            aria-label="Message body"
            rows={10}
          />

          {files.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {files.map((name) => (
                <span key={name} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--mi-border)] bg-[var(--mi-raised)] py-1 pl-3 pr-1.5 text-[12.5px] text-[var(--mi-secondary)]">
                  <Paperclip className="h-3.5 w-3.5" aria-hidden /> {name}
                  <Button className="mi-row-action" iconOnly aria-label={`Remove ${name}`}
                    onClick={() => setFiles(files.filter((f) => f !== name))}
                    icon={<X className="h-3.5 w-3.5" aria-hidden />} />
                </span>
              ))}
            </div>
          )}
          {error && (
            <div role="alert" className="mb-2 rounded-[12px] border border-[var(--mi-border)] bg-[var(--mi-raised)] px-4 py-3">
              <p className="text-[13px] text-[var(--mi-text)]">{error}</p>
              {failedId && (
                <Button className="mi-btn mt-2" onClick={() => onSent(failedId)}>
                  Open the conversation to retry
                </Button>
              )}
            </div>
          )}
          {blockedReason && channel === 'email' && (ccBccFilled || files.length > 0) && (
            <p role="alert" className="mb-2 text-[13px] text-[var(--mi-secondary)]">{blockedReason}</p>
          )}

          {/* Toolbar — bottom right, Jack's screenshot order:
              attach / image / Aa format / schedule / draft / remind,
              white circular ↑ send. AI draft stays visible left. */}
          <div className="relative flex flex-wrap items-center gap-1 pt-3">
            <HiddenFileInput ref={fileRef} multiple aria-label="Attach files"
              onChange={(e) => {
                const names = [...(e.target.files ?? [])].map((f) => f.name);
                if (names.length) setFiles([...files, ...names]);
                e.target.value = '';
              }} />
            <Button className="mi-btn mi-btn-ghost" loading={aiLoading}
              disabled={!onAiDraft}
              title={onAiDraft ? 'Draft with AI from the source conversation' : 'AI draft works inside a conversation — open a thread and use Draft reply'}
              icon={<Sparkles className="h-4 w-4" aria-hidden />}
              onClick={runAiDraft}>
              AI draft
            </Button>
            {channel === 'texts' ? (
              <span className="ml-2 text-[12px] tabular-nums text-[var(--mi-muted)]" aria-live="polite">
                {segments.chars} chars · {segments.segments} segment{segments.segments === 1 ? '' : 's'}
                {' '}({segments.encoding}, {segments.remainingInSegment} left)
              </span>
            ) : autosavedAt ? (
              <span className="ml-2 hidden text-[12px] text-[var(--mi-muted)] sm:inline">
                Autosaved {autosavedAt} on this device
              </span>
            ) : null}
            <span className="flex-1" />
            <Button className="mi-icon-btn" iconOnly aria-label="Attach file"
              title="Attach file (cannot send yet)"
              onClick={() => fileRef.current?.click()}
              icon={<Paperclip className="h-4 w-4" aria-hidden />} />
            <Button className="mi-icon-btn" iconOnly aria-label="Attach image"
              title="Attach image (cannot send yet)"
              onClick={() => fileRef.current?.click()}
              icon={<ImageIcon className="h-4 w-4" aria-hidden />} />
            <Button className="mi-icon-btn" iconOnly aria-label="Formatting"
              title="Formatting" aria-expanded={pop === 'format'}
              onClick={() => setPop(pop === 'format' ? null : 'format')}
              icon={<Type className="h-4 w-4" aria-hidden />} />
            <Button className="mi-icon-btn" iconOnly aria-label="Emoji" aria-expanded={pop === 'emoji'}
              onClick={() => setPop(pop === 'emoji' ? null : 'emoji')}
              icon={<Smile className="h-4 w-4" aria-hidden />} />
            <Button className="mi-icon-btn" iconOnly aria-label="Schedule send"
              title="Schedule send" aria-expanded={pop === 'schedule'}
              onClick={() => setPop(pop === 'schedule' ? null : 'schedule')}
              icon={<CalendarClock className="h-4 w-4" aria-hidden />} />
            <Button className="mi-icon-btn" iconOnly aria-label="Save draft"
              title="Save draft on this device"
              onClick={saveDraft}
              icon={<Clock className="h-4 w-4" aria-hidden />} />
            <Button className="mi-icon-btn" iconOnly aria-label="Remind me (not connected yet)"
              title="Reminders for sent mail are not connected yet — snooze from the inbox instead"
              disabled
              icon={<Bell className="h-4 w-4" aria-hidden />} />
            <Button className="mi-send ml-1" iconOnly
              aria-label={channel === 'texts' ? 'Send text (not connected)' : 'Send email'}
              title={blockedReason ?? 'Send'}
              disabled={!canSend}
              loading={create.isPending}
              onClick={startSend}
              icon={<ArrowUp className="h-4 w-4" aria-hidden />} />

            {pop === 'format' && (
              <div className="mi-pop absolute bottom-full right-40 z-20 mb-2 flex gap-0.5 p-1.5" role="menu" aria-label="Formatting">
                <Button className="mi-icon-btn" iconOnly aria-label="Bold"
                  onClick={() => wrapSelection('**')} icon={<Bold className="h-4 w-4" aria-hidden />} />
                <Button className="mi-icon-btn" iconOnly aria-label="Italic"
                  onClick={() => wrapSelection('*')} icon={<Italic className="h-4 w-4" aria-hidden />} />
                <Button className="mi-icon-btn" iconOnly aria-label="List"
                  onClick={() => insertAtCursor('\n- ')} icon={<List className="h-4 w-4" aria-hidden />} />
                <Button className="mi-icon-btn" iconOnly aria-label="Insert link"
                  onClick={() => wrapSelection('[', '](https://)')}
                  icon={<Link2 className="h-4 w-4" aria-hidden />} />
              </div>
            )}
            {pop === 'emoji' && (
              <div className="mi-pop absolute bottom-full right-24 z-20 mb-2 grid grid-cols-8 gap-0.5 p-2" role="menu" aria-label="Emoji">
                {EMOJI.map((e) => (
                  <Button key={e} className="mi-icon-btn text-[16px]" iconOnly aria-label={`Insert ${e}`}
                    onClick={() => { insertAtCursor(e); setPop(null); }}>
                    {e}
                  </Button>
                ))}
              </div>
            )}
            {pop === 'schedule' && (
              <div className="mi-pop absolute bottom-full right-16 z-20 mb-2 w-[260px] p-1.5" role="menu" aria-label="Schedule send">
                <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--mi-muted)]">
                  Schedule send
                </p>
                {['Tomorrow, 9:00 AM', 'Tomorrow, 1:00 PM', 'Monday, 9:00 AM'].map((label) => (
                  <Button key={label} className="mi-pop-item" disabled
                    title="Scheduled send is not connected yet">
                    {label}
                    <span className="ml-auto text-[11px] text-[var(--mi-muted)]">Soon</span>
                  </Button>
                ))}
                <div className="my-1.5 border-t border-[var(--mi-border)]" />
                <Button className="mi-pop-item" onClick={saveDraft}>Save draft instead</Button>
              </div>
            )}
          </div>
        </div>
        {pendingSend !== null ? (
          <div className="mi-undo-bar mx-auto mt-3" role="status">
            <span className="text-[13px] text-[var(--mi-text)]">
              Sending to {recipientEmail} in {pendingSend}s…
            </span>
            <Button className="mi-btn" onClick={undoSend}>Undo</Button>
            <Button className="mi-btn mi-btn-primary" onClick={sendNow}>Send now</Button>
          </div>
        ) : (
          <p className="mt-3 text-center text-[12px] text-[var(--mi-muted)]">
            Nothing sends until you press the white send button on the exact text above.
          </p>
        )}
      </div>
    </div>
  );
}

export type { ChannelChip };
