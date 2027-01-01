import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { X, ChevronDown, Plus, Check } from '../../../components/shared/icons';
import { apiFetch } from '../../../lib/apiClient';
import { Button, Field, SelectField, Tag, TagColorPicker, TextField, useEscapeClose } from '../../../components/shared';
import { CreateDialog } from '../../../components/ui/CreateDialog';
import { getTagColor } from '../../../lib/tagColors';
import { saveTagColor } from '../../../lib/saveTagColor';

interface NewContactSlideOverProps {
  isOpen: boolean;
  onClose: () => void;
  newContact: any;
  setNewContact: (contact: any) => void;
  newContactTagInput: string;
  setNewContactTagInput: (val: string) => void;
  onSubmit: () => void;
  isPending: boolean;
  error?: string | null;
}

const defaultLifecycleStages = ['Lead', 'Prospect', 'Client'];
const defaultLeadStatuses = ['New', 'In Progress', 'Qualified'];
const defaultTags = ['VIP', 'Prospect', 'Hot Lead', 'Follow-up'];

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="text-body-lg font-semibold text-[var(--text-main)]">{children}</h3>;
}

// ── Inside-dropdown selector with inline add and delete ──
function CustomSelectWithAdd({
  value,
  onChange,
  options,
  onOptionsChange,
  placeholder = 'Select option...',
  addPlaceholder = 'Add custom option...',
}: {
  value: string;
  onChange: (val: string) => void;
  options: string[];
  onOptionsChange: (opts: string[]) => void;
  placeholder?: string;
  addPlaceholder?: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  useEscapeClose(isOpen, () => setIsOpen(false));
  const [newInput, setNewInput] = useState('');

  const handleAdd = () => {
    const trimmed = newInput.trim();
    if (trimmed && !options.includes(trimmed)) {
      const updated = [...options, trimmed];
      onOptionsChange(updated);
      onChange(trimmed);
      setNewInput('');
    }
  };

  const handleDeleteOption = (opt: string) => {
    const updated = options.filter((o) => o !== opt);
    onOptionsChange(updated);
    if (value === opt) onChange(updated[0] || '');
  };

  return (
    <div className="relative w-full">
      <Button
        variant="secondary"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
        className="w-full justify-between bg-[var(--bg)] font-normal"
      >
        <span className={value ? 'text-[var(--text-main)]' : 'text-[var(--text-muted)]'}>{value || placeholder}</span>
        <ChevronDown
          className={`w-4 h-4 text-[var(--text-muted)] transition-transform ${isOpen ? 'rotate-180' : ''}`}
          aria-hidden
        />
      </Button>

      {isOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />
          <div
            role="listbox"
            className="absolute left-0 right-0 top-[calc(100%+4px)] bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-luxury)] rounded-[var(--radius-panel)] p-1.5 z-50 animate-fade-in"
          >
            <div className="max-h-[160px] overflow-y-auto">
              {options.map((opt) => (
                <div
                  key={opt}
                  role="option"
                  aria-selected={value === opt}
                  onClick={() => {
                    onChange(opt);
                    setIsOpen(false);
                  }}
                  className={`group/opt flex items-center justify-between px-2.5 min-h-[var(--ds-control-h)] rounded-[var(--radius-control)] text-body cursor-pointer ${
                    value === opt
                      ? 'bg-[var(--ds-selected)] text-[var(--text-main)] font-semibold'
                      : 'text-[var(--text-main)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    {value === opt && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden />}
                    <span className="truncate">{opt}</span>
                  </span>
                  <Button
                    variant="quiet"
                    iconOnly
                    aria-label={`Remove option ${opt}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteOption(opt);
                    }}
                    className="opacity-0 group-hover/opt:opacity-100 h-6 w-6 hover:text-[var(--ds-danger)]"
                    icon={<X className="w-3.5 h-3.5" aria-hidden />}
                  />
                </div>
              ))}
              {options.length === 0 && (
                <div className="px-3 py-2 text-caption text-[var(--text-muted)] text-center">
                  No options. Add one below.
                </div>
              )}
            </div>
            <div className="pt-1.5 mt-1.5 border-t border-[var(--border)] flex items-center gap-1.5">
              <TextField
                placeholder={addPlaceholder}
                value={newInput}
                onChange={(e) => setNewInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAdd();
                  }
                }}
                className="flex-1"
              />
              <Button
                variant="primary"
                iconOnly
                aria-label="Add option"
                disabled={!newInput.trim()}
                onClick={handleAdd}
                icon={<Plus className="w-4 h-4" aria-hidden />}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export function NewContactSlideOver({
  isOpen,
  onClose,
  newContact,
  setNewContact,
  newContactTagInput,
  setNewContactTagInput,
  onSubmit,
  isPending,
  error,
}: NewContactSlideOverProps) {
  const [lifecycleStages, setLifecycleStages] = useState(defaultLifecycleStages);
  const [leadStatuses, setLeadStatuses] = useState(defaultLeadStatuses);
  const [customTags, setCustomTags] = useState<string[]>(defaultTags);

  // Real workspace members for the owner dropdown — no mock users.
  const { data: members = [] } = useQuery<any[]>({
    queryKey: ['settings', 'team'],
    queryFn: () => apiFetch('/api/settings/team').then((r) => (r.ok ? r.json() : [])),
  });

  // Phone popover state
  const [showPhonePopover, setShowPhonePopover] = useState(false);
  useEscapeClose(showPhonePopover, () => setShowPhonePopover(false));
  const [newTagColor, setNewTagColor] = useState<string | null>(null);
  const [tempPhoneNumber, setTempPhoneNumber] = useState('+1 ');
  const [tempPhoneExt, setTempPhoneExt] = useState('');

  const handleAddTag = () => {
    const tag = newContactTagInput.trim().replace(/,/g, '');
    if (tag) {
      const currentTags = newContact.tags || [];
      if (!currentTags.includes(tag)) {
        setNewContact({ ...newContact, tags: [...currentTags, tag] });
      }
      if (!customTags.includes(tag)) {
        setCustomTags((prev) => [...prev, tag]);
      }
      if (newTagColor) { void saveTagColor(tag, newTagColor); setNewTagColor(null); }
      setNewContactTagInput('');
    }
  };

  const handleDeletePresetTag = (tagToDelete: string) => {
    setCustomTags((prev) => prev.filter((t) => t !== tagToDelete));
  };

  return (
    <CreateDialog
      open={isOpen}
      onClose={onClose}
      title="Add Contact"
      width={460}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={isPending} onClick={onSubmit}>
            {isPending ? 'Saving…' : 'Save Contact'}
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        {error && (
          <p className="text-body font-medium text-[var(--ds-danger)] bg-[var(--ds-danger-bg)] border border-[color-mix(in_srgb,var(--ds-danger)_35%,transparent)] rounded-[var(--radius-control)] px-3 py-2.5">
            {error}
          </p>
        )}

        <div className="space-y-4">
          <Field label="Email address *">
            <TextField
              type="email"
              value={newContact.email || ''}
              onChange={(e) => setNewContact({ ...newContact, email: e.target.value })}
              placeholder="jane@example.com"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="First name *">
              <TextField
                value={newContact.firstName || ''}
                onChange={(e) => setNewContact({ ...newContact, firstName: e.target.value })}
                placeholder="Jane"
              />
            </Field>
            <Field label="Last name">
              <TextField
                value={newContact.lastName || ''}
                onChange={(e) => setNewContact({ ...newContact, lastName: e.target.value })}
                placeholder="Doe"
              />
            </Field>
          </div>
        </div>

        <div className="h-px bg-[var(--border)]" />

        <div className="space-y-4">
          <SectionTitle>Business context</SectionTitle>
          <Field label="Company name">
            <TextField
              value={newContact.businessName || ''}
              onChange={(e) => setNewContact({ ...newContact, businessName: e.target.value })}
              placeholder="Acme Corp"
            />
          </Field>
          <Field label="Job title">
            <TextField
              value={newContact.title || ''}
              onChange={(e) => setNewContact({ ...newContact, title: e.target.value })}
              placeholder="Marketing Director"
            />
          </Field>
          <Field label="Phone number">
            <div className="relative">
              <TextField
                value={newContact.phone || ''}
                onChange={(e) => setNewContact({ ...newContact, phone: e.target.value })}
                onClick={() => {
                  if (!showPhonePopover) {
                    setTempPhoneNumber(newContact.phone || '+1 ');
                    setTempPhoneExt('');
                    setShowPhonePopover(true);
                  }
                }}
                placeholder="+1 (555) 000-0000"
              />
              {showPhonePopover && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setShowPhonePopover(false)} />
                  <div className="absolute left-0 right-0 bottom-[calc(100%+8px)] bg-[var(--surface)] border border-[var(--border)] shadow-[var(--shadow-luxury)] rounded-[var(--radius-panel)] z-50 p-4 space-y-3 animate-fade-in">
                    <div className="flex items-center justify-between">
                      <h4 className="text-body font-semibold text-[var(--text-main)]">Phone details</h4>
                      <Button
                        variant="quiet"
                        iconOnly
                        aria-label="Close phone details"
                        onClick={() => setShowPhonePopover(false)}
                        icon={<X className="w-4 h-4" aria-hidden />}
                      />
                    </div>
                    <TextField
                      value={tempPhoneNumber}
                      onChange={(e) => setTempPhoneNumber(e.target.value)}
                      placeholder="+1 (555) 000-0000"
                    />
                    <TextField
                      value={tempPhoneExt}
                      onChange={(e) => setTempPhoneExt(e.target.value)}
                      placeholder="Extension (optional)"
                    />
                    <div className="flex justify-end gap-2">
                      <Button variant="quiet" onClick={() => setShowPhonePopover(false)}>
                        Cancel
                      </Button>
                      <Button
                        variant="primary"
                        onClick={() => {
                          const finalPhone = tempPhoneExt ? `${tempPhoneNumber} ext ${tempPhoneExt}` : tempPhoneNumber;
                          setNewContact({ ...newContact, phone: finalPhone });
                          setShowPhonePopover(false);
                        }}
                      >
                        Apply
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </Field>
        </div>

        <div className="h-px bg-[var(--border)]" />

        <div className="space-y-4">
          <SectionTitle>CRM details</SectionTitle>
          <Field label="Contact owner">
            <SelectField
              value={newContact.ownerId || ''}
              onChange={(e) => setNewContact({ ...newContact, ownerId: e.target.value })}
            >
              <option value="">— Unassigned —</option>
              {members.map((m: any) => (
                <option key={m.userId} value={m.userId}>
                  {m.displayName || m.userId}
                  {m.role === 'admin' ? ' (Admin)' : ''}
                </option>
              ))}
            </SelectField>
          </Field>
          <Field label="Lifecycle stage">
            <CustomSelectWithAdd
              value={newContact.lifecycleStage || ''}
              onChange={(val) => setNewContact({ ...newContact, lifecycleStage: val, status: val })}
              options={lifecycleStages}
              onOptionsChange={setLifecycleStages}
              placeholder="— Select stage —"
              addPlaceholder="+ Add new stage..."
            />
          </Field>
          <Field label="Lead status">
            <CustomSelectWithAdd
              value={newContact.leadStatus || ''}
              onChange={(val) => setNewContact({ ...newContact, leadStatus: val })}
              options={leadStatuses}
              onOptionsChange={setLeadStatuses}
              placeholder="— Select status —"
              addPlaceholder="+ Add new status..."
            />
          </Field>
        </div>

        <div className="h-px bg-[var(--border)]" />

        <div className="space-y-3">
          <SectionTitle>Tags</SectionTitle>
          <p className="text-caption text-[var(--text-muted)]">Click to select. Remove a preset with its ×.</p>
          <div className="flex flex-wrap gap-1.5">
            {customTags.map((t) => {
              const isSelected = (newContact.tags || []).includes(t);
              return (
                <Tag
                  key={t}
                  selected={isSelected}
                  onClick={() => {
                    const current = newContact.tags || [];
                    setNewContact({
                      ...newContact,
                      tags: isSelected ? current.filter((x: string) => x !== t) : [...current, t],
                    });
                  }}
                  onRemove={() => {
                    handleDeletePresetTag(t);
                    if (isSelected) {
                      setNewContact({ ...newContact, tags: (newContact.tags || []).filter((x: string) => x !== t) });
                    }
                  }}
                  removeLabel={`Delete preset tag ${t}`}
                >
                  {t}
                </Tag>
              );
            })}
          </div>
          <div className="flex gap-2">
            <TextField
              placeholder="Type custom tag..."
              value={newContactTagInput}
              onChange={(e) => setNewContactTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ',') {
                  e.preventDefault();
                  handleAddTag();
                }
              }}
              className="flex-1"
            />
            <Button variant="secondary" disabled={!newContactTagInput.trim()} onClick={handleAddTag}>
              Add Tag
            </Button>
          </div>
          <TagColorPicker value={newTagColor ?? getTagColor(newContactTagInput || 'Tag')} onChange={setNewTagColor} label="New tag color" />
        </div>
      </div>
    </CreateDialog>
  );
}
