import React, { useState, useRef, useEffect } from 'react';
import { Upload, Plus, Check, FileText } from '../../../components/shared/icons';
import { apiFetch } from '../../../lib/apiClient';
import { useToast } from '../../../components/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Button, DataTable, HiddenFileInput, Modal, Tag, TextField } from '../../../components/shared';

export interface ImportLeadItem {
  id?: string;
  name?: string;
  firstName?: string;
  lastName?: string;
  businessName?: string;
  phone?: string;
  email?: string;
  website?: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  category?: string;
  location?: string;
  tags?: string[];
  notes?: string;
}

interface ImportContactsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialLeads?: ImportLeadItem[];
  initialJobTitle?: string;
  defaultTags?: string[];
}

/**
 * Robust RFC-4180 CSV parser handling quoted strings, internal commas, and escaped quotes.
 */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentVal = '';
  let insideQuote = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];

    if (char === '"') {
      if (insideQuote && nextChar === '"') {
        currentVal += '"';
        i++; // skip escaped quote
      } else {
        insideQuote = !insideQuote;
      }
    } else if (char === ',' && !insideQuote) {
      currentRow.push(currentVal.trim());
      currentVal = '';
    } else if ((char === '\r' || char === '\n') && !insideQuote) {
      if (char === '\r' && nextChar === '\n') i++; // CRLF
      currentRow.push(currentVal.trim());
      if (currentRow.some(c => c.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentVal = '';
    } else {
      currentVal += char;
    }
  }

  if (currentVal.length > 0 || currentRow.length > 0) {
    currentRow.push(currentVal.trim());
    if (currentRow.some(c => c.length > 0)) {
      rows.push(currentRow);
    }
  }

  return rows;
}

export function ImportContactsModal({
  isOpen,
  onClose,
  initialLeads,
  initialJobTitle,
  defaultTags = []
}: ImportContactsModalProps) {
  const { toast } = useToast();
  const qc = useQueryClient();

  const [tags, setTags] = useState<string[]>(defaultTags);
  const [tagInput, setTagInput] = useState('');
  const [parsedContacts, setParsedContacts] = useState<ImportLeadItem[]>(initialLeads || []);
  const [fileName, setFileName] = useState<string | null>(initialJobTitle ? `${initialJobTitle} (Lead Studio)` : null);
  const [isImporting, setIsImporting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sync initial leads if provided
  useEffect(() => {
    if (initialLeads && initialLeads.length > 0) {
      setParsedContacts(initialLeads);
      if (initialJobTitle) setFileName(`${initialJobTitle} (Lead Studio)`);
    }
  }, [initialLeads, initialJobTitle]);

  // Sync default tags
  useEffect(() => {
    if (defaultTags && defaultTags.length > 0) {
      setTags(Array.from(new Set([...tags, ...defaultTags])));
    }
  }, [defaultTags]);

  if (!isOpen) return null;

  const handleAddTag = (newTag: string) => {
    const clean = newTag.trim().replace(/,/g, '');
    if (clean && !tags.includes(clean)) {
      setTags(prev => [...prev, clean]);
    }
    setTagInput('');
  };

  const handleRemoveTag = (indexToRemove: number) => {
    setTags(prev => prev.filter((_, i) => i !== indexToRemove));
  };

  const handleFileProcess = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      if (!text) return;

      const rawRows = parseCsv(text);
      if (rawRows.length < 2) {
        toast('warning', 'Invalid File', 'No data rows detected in CSV.');
        return;
      }

      const headers = rawRows[0].map(h => h.toLowerCase().replace(/["_\s]+/g, ' ').trim());
      const normalized: ImportLeadItem[] = [];

      for (let r = 1; r < rawRows.length; r++) {
        const row = rawRows[r];
        const contact: ImportLeadItem = {};

        headers.forEach((h, idx) => {
          const val = (row[idx] || '').trim();
          if (!val) return;

          if (h.includes('business') || h.includes('company') || h.includes('organization')) {
            contact.businessName = val;
          } else if (h === 'first name' || h === 'firstname' || h === 'fname') {
            contact.firstName = val;
          } else if (h === 'last name' || h === 'lastname' || h === 'lname') {
            contact.lastName = val;
          } else if (h === 'name' || h === 'full name' || h === 'contact name' || h === 'contact') {
            contact.name = val;
          } else if (h.includes('email') || h === 'mail') {
            contact.email = val;
          } else if (h.includes('phone') || h.includes('mobile') || h.includes('tel') || h.includes('cell')) {
            contact.phone = val;
          } else if (h.includes('website') || h === 'url' || h === 'web') {
            contact.website = val;
          } else if (h.includes('city')) {
            contact.city = val;
          } else if (h.includes('state')) {
            contact.state = val;
          } else if (h.includes('address') || h.includes('street')) {
            contact.address = val;
          } else if (h.includes('zip') || h.includes('postal')) {
            contact.postalCode = val;
          } else if (h.includes('category') || h.includes('industry') || h.includes('niche')) {
            contact.category = val;
          } else if (h.includes('tag')) {
            const rowTags = val.split(/[,;|]/).map(t => t.trim()).filter(Boolean);
            contact.tags = Array.from(new Set([...(contact.tags || []), ...rowTags]));
          } else if (h.includes('note') || h.includes('about')) {
            contact.notes = val;
          }
        });

        // Ensure we have some identifying info
        if (contact.firstName || contact.name || contact.email || contact.phone || contact.businessName) {
          normalized.push(contact);
        }
      }

      setFileName(file.name);
      setParsedContacts(normalized);
      toast('success', 'File Parsed', `Found ${normalized.length} contacts in ${file.name}`);
    };
    reader.readAsText(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFileProcess(file);
  };

  const handleImportSubmit = async () => {
    if (parsedContacts.length === 0) {
      toast('warning', 'No Contacts', 'Please select or upload contacts first.');
      return;
    }

    setIsImporting(true);
    try {
      const res = await apiFetch('/api/crm/contacts/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contacts: parsedContacts,
          tags: tags,
        }),
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || 'Import failed');
      }

      const data = await res.json();
      toast(
        'success',
        'Import Successful! 🎉',
        `Imported ${data.imported || parsedContacts.length} contacts with tags: ${tags.length > 0 ? tags.join(', ') : 'None'}`
      );
      qc.invalidateQueries({ queryKey: ['contacts'] });
      qc.invalidateQueries({ queryKey: ['smart-lists'] });
      onClose();
    } catch (err: any) {
      console.error('Import error:', err);
      toast('error', 'Import Failed', err.message || 'Failed to import contacts');
    } finally {
      setIsImporting(false);
    }
  };

  const quickTagSuggestions = ['Lead', 'Prospect', 'Cold Outreach', 'Lead Studio', 'VIP', 'Partner', 'Needs Follow-up'];

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      title="Import Contacts"
      subtitle="Import a CSV file, with tags applied to every imported contact."
      maxWidth={672}
      footer={
        <>
          <Button variant="quiet" onClick={onClose} disabled={isImporting}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={isImporting}
            disabled={parsedContacts.length === 0}
            onClick={handleImportSubmit}
            icon={!isImporting ? <Check className="w-4 h-4" aria-hidden /> : undefined}
          >
            {isImporting
              ? `Importing ${parsedContacts.length} contacts…`
              : `Import ${parsedContacts.length} contact${parsedContacts.length === 1 ? '' : 's'}`}
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        <section>
          <h3 className="text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)] mb-2">
            1. Source data
          </h3>
          {parsedContacts.length > 0 ? (
            <div className="px-3.5 py-3 rounded-[var(--radius-panel)] border border-[var(--border)] bg-[var(--bg)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <FileText className="w-5 h-5 text-[var(--text-muted)] shrink-0" aria-hidden />
                <div className="min-w-0">
                  <p className="text-body font-semibold text-[var(--text-main)] truncate">{fileName || 'Contacts data'}</p>
                  <p className="text-caption text-[var(--ds-success)] font-medium">
                    {parsedContacts.length} contacts ready to import
                  </p>
                </div>
              </div>
              <Button
                variant="quiet"
                onClick={() => {
                  setParsedContacts([]);
                  setFileName(null);
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
              >
                Change file
              </Button>
            </div>
          ) : (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`border border-dashed rounded-[var(--radius-panel)] px-6 py-10 text-center cursor-pointer transition-colors flex flex-col items-center gap-2 ${
                isDragging
                  ? 'border-[var(--text-muted)] bg-[var(--surface-hover)]'
                  : 'border-[var(--border)] hover:bg-[var(--surface-hover)]'
              }`}
            >
              <HiddenFileInput
                ref={fileInputRef}
                accept=".csv"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFileProcess(file);
                }}
              />
              <Upload className="w-6 h-6 text-[var(--text-muted)]" aria-hidden />
              <p className="text-body-lg font-medium text-[var(--text-main)]">Click to upload or drag &amp; drop a CSV</p>
              <p className="text-caption text-[var(--text-muted)]">
                Supports exports from Lead Studio, Google Sheets, HubSpot, or any custom CSV
              </p>
            </div>
          )}
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
              2. Tags for all imported contacts
            </h3>
            <span className="text-caption text-[var(--text-muted)]">
              {tags.length} tag{tags.length === 1 ? '' : 's'} selected
            </span>
          </div>
          <p className="text-caption text-[var(--text-muted)]">
            Assigned to every contact in this import, in addition to any row-specific tags.
          </p>
          <div className="flex flex-wrap gap-1.5 min-h-[var(--ds-control-h)] px-2.5 py-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--bg)] items-center">
            {tags.length === 0 ? (
              <span className="text-caption text-[var(--text-muted)]">No tags yet. Type below or pick a suggestion.</span>
            ) : (
              tags.map((tag, idx) => (
                <Tag key={idx} onRemove={() => handleRemoveTag(idx)} removeLabel={`Remove tag ${tag}`}>
                  {tag}
                </Tag>
              ))
            )}
          </div>
          <div className="flex gap-2">
            <TextField
              placeholder="Type a tag and press Enter (e.g. Roofers, San Jose, Q3-Leads)…"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ',') {
                  e.preventDefault();
                  if (tagInput.trim()) handleAddTag(tagInput);
                }
              }}
              className="flex-1"
            />
            <Button
              variant="secondary"
              icon={<Plus className="w-4 h-4" aria-hidden />}
              onClick={() => {
                if (tagInput.trim()) handleAddTag(tagInput);
              }}
            >
              Add Tag
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-caption text-[var(--text-muted)] mr-1">Quick tags:</span>
            {quickTagSuggestions.map((st) => (
              <Tag key={st} tone={tags.includes(st) ? 'success' : 'neutral'} onClick={() => handleAddTag(st)}>
                + {st}
              </Tag>
            ))}
          </div>
        </section>

        {parsedContacts.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
              3. Preview (first {Math.min(5, parsedContacts.length)} of {parsedContacts.length})
            </h3>
            <div className="border border-[var(--border)] rounded-[var(--radius-panel)] overflow-hidden flex flex-col max-h-56">
              <DataTable legacyHeader
                ariaLabel="Import preview"
                rows={parsedContacts.slice(0, 5).map((c, i) => ({ ...c, _previewKey: String(i) }))}
                rowKey={(c) => c._previewKey}
                columns={[
                  {
                    key: 'name',
                    label: 'Name',
                    render: (c) => (
                      <span className="font-medium whitespace-nowrap">
                        {c.firstName || c.name || (c.lastName ? `Unknown ${c.lastName}` : 'Unknown')}
                      </span>
                    ),
                  },
                  { key: 'company', label: 'Company', hideBelow: 'sm', render: (c) => <span className="text-[var(--text-muted)]">{c.businessName || '—'}</span> },
                  { key: 'phone', label: 'Phone', hideBelow: 'md', render: (c) => <span className="text-[var(--text-muted)] whitespace-nowrap">{c.phone || '—'}</span> },
                  { key: 'email', label: 'Email', hideBelow: 'sm', render: (c) => <span className="text-[var(--text-muted)]">{c.email || '—'}</span> },
                  {
                    key: 'location',
                    label: 'Location',
                    hideBelow: 'lg',
                    render: (c) => (
                      <span className="text-[var(--text-muted)]">
                        {[c.city, c.state].filter(Boolean).join(', ') || c.location || '—'}
                      </span>
                    ),
                  },
                ]}
              />
            </div>
          </section>
        )}
      </div>
    </Modal>
  );
}
