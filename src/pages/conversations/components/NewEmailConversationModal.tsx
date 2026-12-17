/**
 * New conversation — email only (Phase 2 Slice 5).
 *
 * The unified inbox had no way to start a thread. This is the simple
 * version: pick a contact with an email (or type an address), subject,
 * body, send through the legacy create route — whose dispatch failure
 * is now surfaced honestly instead of returning success. On failure
 * the thread exists with a failed message; the modal says so and
 * offers to open it. No SMS (launch is email-only).
 */
import { useState } from 'react';
import { X, Loader2, Search } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { conversationsApi } from '../../../lib/api/conversations';
import { crmApi } from '../../../lib/api/crm';

export default function NewEmailConversationModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (conversationId: string) => void;
}) {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [selectedContact, setSelectedContact] = useState<any>(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [failedConversationId, setFailedConversationId] = useState<string | null>(null);

  const { data: rawContacts } = useQuery({
    queryKey: ['conversations', 'all-contacts'],
    queryFn: () => crmApi.getContacts(),
    staleTime: 60_000,
  });
  const allContacts: any[] = (
    Array.isArray(rawContacts)
      ? rawContacts
      : Array.isArray((rawContacts as any)?.contacts)
        ? (rawContacts as any).contacts
        : []
  ).filter((c: any) => c.email);

  const results =
    search.trim().length >= 2 && !selectedContact
      ? allContacts
          .filter((c) => {
            const q = search.toLowerCase();
            const name = `${c.firstName ?? ''} ${c.lastName ?? ''}`.toLowerCase();
            return name.includes(q) || (c.email ?? '').toLowerCase().includes(q);
          })
          .slice(0, 8)
      : [];

  const recipientEmail = selectedContact?.email ?? (search.includes('@') ? search.trim() : '');
  const canSend = !!recipientEmail && subject.trim() && body.trim();

  const create = useMutation({
    mutationFn: () =>
      conversationsApi.create({
        contactId: selectedContact?.id ?? null,
        channel: 'email',
        subject: subject.trim(),
        body: body.trim(),
        to: recipientEmail,
      }),
    onSuccess: (conv: any) => {
      qc.invalidateQueries({ queryKey: ['unified-inbox', 'list'] });
      onCreated(conv.id);
      onClose();
    },
    onError: (e: any) => {
      // Dispatch failure comes back as 400 { error, conversationId }.
      setError(e?.response?.data?.error || e?.message || 'Send failed');
      setFailedConversationId(e?.response?.data?.conversationId ?? null);
      qc.invalidateQueries({ queryKey: ['unified-inbox', 'list'] });
    },
  });

  const inputCls =
    'w-full px-3 py-2 bg-bg border border-border rounded-lg text-[13px] text-text-main placeholder:text-text-muted focus:outline-none focus:border-primary';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-surface border border-border rounded-2xl shadow-luxury w-full max-w-lg mx-4 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h2 className="text-[15px] font-bold text-text-main">New email</h2>
          <button onClick={onClose} className="p-1 text-text-muted hover:text-text-main" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="relative">
            <label className="block text-[12px] font-semibold text-text-muted mb-1.5">To</label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setSelectedContact(null);
                }}
                placeholder="Search contacts or type an email address…"
                className={`${inputCls} pl-9`}
              />
            </div>
            {results.length > 0 && (
              <div className="absolute z-10 mt-1 w-full bg-surface border border-border rounded-lg shadow-luxury overflow-hidden">
                {results.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      setSelectedContact(c);
                      setSearch(
                        `${c.firstName ?? ''} ${c.lastName ?? ''}`.trim() || c.email,
                      );
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-surface-hover"
                  >
                    <span className="block text-[13px] font-semibold text-text-main">
                      {`${c.firstName ?? ''} ${c.lastName ?? ''}`.trim() || c.email}
                    </span>
                    <span className="block text-[12px] text-text-muted">{c.email}</span>
                  </button>
                ))}
              </div>
            )}
            {selectedContact && (
              <p className="text-[12px] text-text-muted mt-1">{selectedContact.email}</p>
            )}
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-text-muted mb-1.5">Subject</label>
            <input value={subject} onChange={(e) => setSubject(e.target.value)} className={inputCls} />
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-text-muted mb-1.5">Message</label>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={6}
              className={`${inputCls} resize-none`}
            />
          </div>

          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2">
              <p className="text-[12px] text-red-400">{error}</p>
              {failedConversationId && (
                <button
                  onClick={() => {
                    onCreated(failedConversationId);
                    onClose();
                  }}
                  className="text-[12px] font-semibold text-primary hover:underline mt-1"
                >
                  Open the conversation to retry
                </button>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-border text-[13px] font-semibold text-text-muted hover:text-text-main"
            >
              Cancel
            </button>
            <button
              onClick={() => {
                setError(null);
                create.mutate();
              }}
              disabled={!canSend || create.isPending}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-[13px] font-semibold text-white bg-primary hover:bg-primary/90 disabled:opacity-50"
            >
              {create.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Send email
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
