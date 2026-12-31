import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Database, Shield, Webhook, ChevronRight, Tag, Plus, Trash2 } from '../../components/shared/icons';
import { motion, AnimatePresence } from 'motion/react';
import { TagsSettings } from './TagsSettings';
import { apiFetch } from '../../lib/apiClient';
import { useToast } from '../../components/ui/Toast';

type SectionId = 'data' | 'tags' | 'security' | 'integrations';

interface Section {
  id: SectionId;
  title: string;
  icon: any;
  description: string;
  /** Real destination for sections that live elsewhere (no fake "Pro" gate). */
  link?: string;
}

// Only sections backed by real behaviour live here (Phase 2 Slice 5).
// General / Users & Teams / Notifications persisted fields (CRM name,
// currency, fiscal year, stage labels, admin email, default role,
// notify toggles, weekly digest) that NO code ever read — saved and
// ignored. They are gone until a consumer exists; team + notification
// settings live in global Settings.
const sections: Section[] = [
  { id: 'data',           title: 'Data Management', icon: Database,   description: 'Import, export, and manage custom fields.' },
  { id: 'tags',           title: 'Tag Management',  icon: Tag,        description: 'Rename, delete, and merge contact tags.' },
  // Security and Integrations live in global Settings — these cards link
  // there instead of showing a "Pro" badge for a plan gate that doesn't exist.
  { id: 'security',       title: 'Security',        icon: Shield,     description: 'Permissions, audit logs, and 2FA.',         link: '/settings?tab=security' },
  { id: 'integrations',   title: 'Integrations',    icon: Webhook,    description: 'Connect external tools and webhooks.',      link: '/settings?tab=integrations' },
];

export default function CrmSettings() {
  const navigate = useNavigate();
  const [activeSection, setActiveSection] = useState<SectionId | null>(null);

  const active = sections.find(s => s.id === activeSection);

  return (
    <div className="h-full flex flex-col">
      {/* Header */}
      <header className="flex items-center justify-between px-8 border-b border-border bg-surface shrink-0 h-[68px]">
        <div>
          <h1 className="text-[20px] font-bold text-text-main">CRM Settings</h1>
          <p className="text-[12px] text-text-muted mt-0.5">Manage your CRM configuration and preferences.</p>
        </div>
      </header>

      {/* Content */}
      <div className="flex-1 overflow-auto p-8">
        <div className="max-w-4xl mx-auto">

          {/* Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {sections.map(section => (
              <button
                key={section.id}
                onClick={() => {
                  if (section.link) { navigate(section.link); return; }
                  setActiveSection(activeSection === section.id ? null : section.id);
                }}
                className={`text-left bg-surface border-2 rounded-xl p-5 transition-all group relative ${
                  activeSection === section.id
                    ? 'border-primary ring-1 ring-primary/20'
                    : 'border-border hover:border-primary/50 cursor-pointer'
                }`}
              >
                <div className="flex items-start gap-4">
                  <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                    activeSection === section.id
                      ? 'bg-primary/10 border border-primary/30'
                      : 'bg-bg border border-border group-hover:bg-primary/5 group-hover:border-primary/20'
                  }`}>
                    <section.icon className={`w-5 h-5 transition-colors ${activeSection === section.id ? 'text-primary' : 'text-text-muted group-hover:text-primary'}`} />
                  </div>
                  <div className="flex-1 min-w-0 text-left">
                    <h3 className={`font-semibold mb-1 transition-colors ${activeSection === section.id ? 'text-primary' : 'group-hover:text-primary'}`}>
                      {section.title}
                    </h3>
                    <p className="text-sm text-text-muted">{section.description}</p>
                  </div>
                </div>
                <ChevronRight className={`w-4 h-4 text-text-muted shrink-0 mt-0.5 transition-transform ${activeSection === section.id ? 'rotate-90 text-primary' : ''}`} />
              </button>
            ))}
          </div>

          {/* Expanded Section */}
          <AnimatePresence>
            {activeSection && (activeSection === 'tags' || activeSection === 'data') && (
              <motion.div
                key={activeSection}
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18 }}
                className="mt-6 bg-surface border border-border rounded-xl p-6"
              >
                <div className="flex items-center justify-between mb-5">
                  <h2 className="text-[15px] font-bold text-text-main">{active?.title} Settings</h2>
                </div>

                <div className="space-y-4">
                  {activeSection === 'tags' ? (
                    <TagsSettings />
                  ) : (
                    <CustomFieldsManager />
                  )}
                </div>

              </motion.div>
            )}
          </AnimatePresence>

        </div>
      </div>
    </div>
  );
}

// Data Management: the real custom fields for this workspace, backed by
// /api/crm/custom-fields. The old "Custom Field 1 / 2" inputs saved nothing.
function CustomFieldsManager() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [newLabel, setNewLabel] = useState('');

  const { data: fields = [], isLoading } = useQuery<any[]>({
    queryKey: ['crm_custom_fields'],
    queryFn: () => apiFetch('/api/crm/custom-fields?entityType=contact').then(r => r.json()),
  });

  const createField = useMutation({
    mutationFn: async (label: string) => {
      const res = await apiFetch('/api/crm/custom-fields', {
        method: 'POST',
        body: JSON.stringify({ entityType: 'contact', label, type: 'text' }),
      });
      if (!res.ok) throw new Error('Could not create the field');
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm_custom_fields'] });
      setNewLabel('');
    },
    onError: () => toast('error', 'Could not create the custom field'),
  });

  const deleteField = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiFetch(`/api/crm/custom-fields/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Could not delete the field');
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['crm_custom_fields'] }),
    onError: () => toast('error', 'Could not delete the custom field'),
  });

  if (isLoading) return <p className="text-[13px] text-text-muted">Loading custom fields…</p>;

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-text-muted">Custom fields on your contacts. Add one here and it appears wherever contact fields are edited.</p>
      {fields.length === 0 ? (
        <div className="text-[13px] text-text-muted text-center py-6 border border-dashed border-border rounded-[8px]">
          No custom fields yet.
        </div>
      ) : (
        fields.map((f: any) => (
          <div key={f.id} className="flex items-center justify-between px-3 py-2 border border-border rounded-[8px] bg-surface-hover">
            <span className="text-[13px] font-medium text-text-main">{f.label}</span>
            <button
              onClick={() => deleteField.mutate(f.id)}
              disabled={deleteField.isPending}
              className="text-text-muted hover:text-[var(--ds-danger)] transition-colors disabled:opacity-40"
              aria-label={`Delete ${f.label}`}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ))
      )}
      <div className="flex gap-2">
        <input
          type="text"
          value={newLabel}
          onChange={e => setNewLabel(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && newLabel.trim()) createField.mutate(newLabel.trim()); }}
          placeholder="New field name…"
          className="flex-1 bg-surface border border-border text-[13px] px-3 py-2 rounded-[6px] focus:border-primary focus:outline-none"
        />
        <button
          onClick={() => { if (newLabel.trim()) createField.mutate(newLabel.trim()); }}
          disabled={!newLabel.trim() || createField.isPending}
          className="flex items-center gap-1.5 px-4 py-2 rounded-[6px] text-[13px] font-semibold text-white disabled:opacity-40"
          style={{ backgroundColor: 'var(--primary)' }}
        >
          <Plus className="w-4 h-4" /> Add Field
        </button>
      </div>
    </div>
  );
}
