/**
 * New email — shared Modal on the Contacts standard. Pick a contact
 * with an email (or type an address), subject, body, send through the
 * legacy create route. On dispatch failure the thread exists with a
 * failed message; the modal says so and offers to open it.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Field, Modal, TextAreaField, TextField } from '../../../components/shared';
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
      setError(e?.response?.data?.error || e?.message || 'Send failed');
      setFailedConversationId(e?.response?.data?.conversationId ?? null);
      qc.invalidateQueries({ queryKey: ['unified-inbox', 'list'] });
    },
  });

  return (
    <Modal
      open
      title="New email"
      onClose={onClose}
      footer={
        <>
          <span className="flex-1 text-caption text-[var(--text-muted)]">
            {recipientEmail ? `To ${recipientEmail}` : 'Pick a customer or type an email address'}
          </span>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!canSend}
            loading={create.isPending}
            onClick={() => { setError(null); create.mutate(); }}
          >
            Send email
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="To">
          <TextField
            value={search}
            onChange={(e) => { setSearch(e.target.value); setSelectedContact(null); }}
            placeholder="Search contacts or type an email address"
            aria-label="Recipient"
          />
        </Field>
        {results.length > 0 && (
          <div className="space-y-1">
            {results.map((c) => (
              <Button
                key={c.id}
                className="w-full justify-start"
                onClick={() => {
                  setSelectedContact(c);
                  setSearch(`${c.firstName ?? ''} ${c.lastName ?? ''}`.trim() || c.email);
                }}
              >
                {`${c.firstName ?? ''} ${c.lastName ?? ''}`.trim() || c.email} · {c.email}
              </Button>
            ))}
          </div>
        )}
        <Field label="Subject">
          <TextField value={subject} onChange={(e) => setSubject(e.target.value)} />
        </Field>
        <Field label="Message">
          <TextAreaField value={body} onChange={(e) => setBody(e.target.value)} rows={6} />
        </Field>
        {error && (
          <div role="alert" className="rounded-[var(--radius-control)] bg-[var(--ds-danger-bg)] px-3 py-2">
            <p className="text-body text-[var(--text-main)]">{error}</p>
            {failedConversationId && (
              <Button className="mt-2" onClick={() => { onCreated(failedConversationId); onClose(); }}>
                Open the conversation to retry
              </Button>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
