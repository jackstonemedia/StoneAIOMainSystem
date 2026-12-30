import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { conversationsApi } from '../../../lib/api/conversations';
import { Plus, Trash2, Loader2, Pencil, MessageSquare } from 'lucide-react';
import type { ConversationTemplate } from '../../../types/conversation';
import { useToast } from '../../../components/ui/Toast';
import { useDialog } from '../../../components/shared/feedback';

const CHANNELS: { value: 'email' | 'sms' | 'both'; label: string }[] = [
  { value: 'email', label: 'Email' },
  { value: 'sms', label: 'SMS' },
  { value: 'both', label: 'Both' },
];

function TemplateForm({
  initial,
  onSave,
  onCancel,
  saving,
}: {
  initial?: Partial<ConversationTemplate>;
  onSave: (data: Partial<ConversationTemplate>) => void;
  onCancel: () => void;
  saving: boolean;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [channel, setChannel] = useState<'email' | 'sms' | 'both'>(initial?.channel ?? 'both');
  const [subject, setSubject] = useState(initial?.subject ?? '');
  const [body, setBody] = useState(initial?.body ?? '');

  const isEmail = channel === 'email' || channel === 'both';
  const canSave = name.trim() && body.trim() && (isEmail ? subject.trim() : true);

  return (
    <div className="mb-6 bg-surface rounded-2xl border border-border p-5 space-y-4">
      <h3 className="text-[14px] font-bold text-text-main">
        {initial?.id ? 'Edit Template' : 'New Template'}
      </h3>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-[12px] font-semibold text-text-muted mb-1.5">Name</label>
          <input
            autoFocus
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="e.g. Follow-up, Greeting"
            className="input-luxury"
          />
        </div>
        <div>
          <label className="block text-[12px] font-semibold text-text-muted mb-1.5">Channel</label>
          <select
            value={channel}
            onChange={e => setChannel(e.target.value as any)}
            className="input-luxury"
          >
            {CHANNELS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </div>
      </div>

      {isEmail && (
        <div>
          <label className="block text-[12px] font-semibold text-text-muted mb-1.5">Subject</label>
          <input
            value={subject}
            onChange={e => setSubject(e.target.value)}
            placeholder="Email subject…"
            className="input-luxury"
          />
        </div>
      )}

      <div>
        <label className="block text-[12px] font-semibold text-text-muted mb-1.5">
          Body
          <span className="ml-2 text-[11px] text-text-muted font-normal">
            Merge fields: <code className="bg-surface-hover px-1 rounded text-text-main">{'{{contact.first_name}}'}</code>, <code className="bg-surface-hover px-1 rounded text-text-main">{'{{contact.last_name}}'}</code>
          </span>
        </label>
        <textarea
          value={body}
          onChange={e => setBody(e.target.value)}
          rows={5}
          placeholder="Template body…"
          className="input-luxury resize-none font-mono"
        />
      </div>

      <div className="flex gap-3">
        <button
          onClick={() => onSave({ name, channel, subject: isEmail ? subject : undefined, body })}
          disabled={!canSave || saving}
          className="flex items-center gap-2 px-4 btn-primary rounded-lg text-[13px] font-semibold transition-colors disabled:opacity-50"
        >
          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          {initial?.id ? 'Save Changes' : 'Create Template'}
        </button>
        <button onClick={onCancel} className="px-4 py-2 text-text-muted rounded-lg text-[13px] font-medium hover:text-text-main">
          Cancel
        </button>
      </div>
    </div>
  );
}

export default function ConversationsTemplatesSettings() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const dialog = useDialog();
  const onError = (fallback: string) => (err: { response?: { data?: { error?: string } }; message?: string }) =>
    toast('error', err?.response?.data?.error || err?.message || fallback);
  const [showCreate, setShowCreate] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [channelFilter, setChannelFilter] = useState<'all' | 'email' | 'sms' | 'both'>('all');

  const { data: templates = [], isLoading } = useQuery({
    queryKey: ['conversations', 'templates'],
    queryFn: () => conversationsApi.listTemplates(),
  });

  const create = useMutation({
    mutationFn: (data: Partial<ConversationTemplate>) => conversationsApi.createTemplate(data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['conversations', 'templates'] }); setShowCreate(false); },
    onError: onError('Failed to create template'),
  });

  const update = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<ConversationTemplate> }) => conversationsApi.updateTemplate(id, data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['conversations', 'templates'] }); setEditId(null); },
    onError: onError('Failed to update template'),
  });

  const del = useMutation({
    mutationFn: (id: string) => conversationsApi.deleteTemplate(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['conversations', 'templates'] }),
    onError: onError('Failed to delete template'),
  });

  const filtered = templates.filter(t => channelFilter === 'all' || t.channel === channelFilter);
  const editingTemplate = templates.find(t => t.id === editId);

  return (
    <div className="max-w-2xl">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h2 className="text-[16px] font-bold text-text-main">Templates</h2>
          <p className="text-[13px] text-text-muted mt-0.5">Canned responses for email. Insert via "/" in the composer.</p>
        </div>
        <button
          onClick={() => { setShowCreate(true); setEditId(null); }}
          className="flex items-center gap-2 px-4 btn-primary rounded-xl text-[13px] font-semibold transition-colors"
        >
          <Plus className="w-4 h-4" /> New Template
        </button>
      </div>

      {showCreate && (
        <TemplateForm
          onSave={data => create.mutate(data)}
          onCancel={() => setShowCreate(false)}
          saving={create.isPending}
        />
      )}
      {editId && editingTemplate && (
        <TemplateForm
          initial={editingTemplate}
          onSave={data => update.mutate({ id: editId, data })}
          onCancel={() => setEditId(null)}
          saving={update.isPending}
        />
      )}

      {/* Channel filter tabs */}
      <div className="flex items-center gap-1 mb-4">
        {(['all', 'email', 'sms', 'both'] as const).map(ch => (
          <button
            key={ch}
            onClick={() => setChannelFilter(ch)}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-colors ${
              channelFilter === ch
                ? 'bg-text-main text-bg'
                : 'text-text-muted hover:text-text-main hover:bg-surface-hover'
            }`}
          >
            {ch === 'all' ? 'All' : ch === 'email' ? 'Email' : ch === 'sms' ? 'SMS' : 'Both'}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="flex justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-text-muted" /></div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-12 bg-surface rounded-2xl border border-border">
          <MessageSquare className="w-10 h-10 text-text-muted mx-auto mb-3" />
          <p className="text-[14px] font-medium text-text-muted">No templates yet</p>
          <p className="text-[12px] text-text-muted mt-1">Create reusable templates to speed up your replies.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map(t => (
            <div key={t.id} className="bg-surface rounded-2xl border border-border p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-[13px] font-bold text-text-main">{t.name}</span>
                    <span className={`text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded border ${
                      t.channel === 'email' ? 'text-text-muted bg-surface-hover border-border'
                        : t.channel === 'sms' ? 'text-text-muted bg-surface-hover border-border'
                        : 'text-text-muted bg-surface-hover border-border'
                    }`}>
                      {t.channel}
                    </span>
                  </div>
                  {t.subject && (
                    <p className="text-[12px] font-semibold text-text-muted truncate mb-0.5">Subject: {t.subject}</p>
                  )}
                  <p className="text-[13px] text-text-muted line-clamp-2">{t.body}</p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button onClick={() => setEditId(t.id)} className="p-1.5 text-text-muted hover:text-text-main rounded-lg transition-colors">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button onClick={async () => { const confirmed = await dialog.confirm({ title: `Delete "${t.name}"?`, body: 'This template is removed permanently.', confirmLabel: 'Delete template', danger: true }); if (confirmed) del.mutate(t.id); }} className="p-1.5 text-text-muted hover:text-red rounded-lg transition-colors">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
