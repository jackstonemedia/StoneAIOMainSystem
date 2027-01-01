import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Edit2, Trash2, Check, X, Plus } from '../../components/shared/icons';
import { Button, ConfirmDialog, Popover, Tag as TagPill, TagColorPicker, TextField } from '../../components/shared';
import { useToast } from '../../components/ui/Toast';
import { apiFetch } from '../../lib/apiClient';
import { getTagColor, resolveTagColor } from '../../lib/tagColors';

/** Every cache that shows tag names/colors — refresh all after a change. */
const TAG_QUERY_KEYS = [['crm_tags'], ['workspace-tags'], ['tags'], ['opportunities-tags'], ['contacts']] as const;

export function TagsSettings() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const invalidate = () => TAG_QUERY_KEYS.forEach((queryKey) => qc.invalidateQueries({ queryKey: [...queryKey] }));

  const { data: tags = [], isLoading } = useQuery<any[]>({
    queryKey: ['crm_tags'],
    queryFn: () => apiFetch('/api/crm/tags').then(r => r.json()),
  });

  const createTag = useMutation({
    mutationFn: async (data: { name: string; color: string }) => {
      const res = await apiFetch('/api/crm/tags', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      if (!res.ok) throw new Error('Could not create tag');
      return res.json();
    },
    onSuccess: () => { invalidate(); toast('success', 'Tag created'); },
    onError: () => toast('error', 'Could not create tag'),
  });

  const updateTag = useMutation({
    mutationFn: async ({ id, name, color }: { id: string; name?: string; color?: string }) => {
      const res = await apiFetch(`/api/crm/tags/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, color }) });
      if (!res.ok) throw new Error('Could not update tag');
      return res.json();
    },
    onSuccess: (_d, v) => { invalidate(); toast('success', v.color && !v.name ? 'Tag color saved' : 'Tag updated'); },
    onError: () => toast('error', 'Could not update tag'),
  });

  const deleteTag = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiFetch(`/api/crm/tags/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Could not delete tag');
      return res.json();
    },
    onSuccess: () => { invalidate(); toast('success', 'Tag deleted'); },
  });

  const mergeTags = useMutation({
    mutationFn: async ({ sourceTagId, targetTagId }: { sourceTagId: string; targetTagId: string }) => {
      const res = await apiFetch('/api/crm/tags/merge', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sourceTagId, targetTagId }) });
      if (!res.ok) throw new Error('Could not merge tags');
      return res.json();
    },
    onSuccess: () => { invalidate(); toast('success', 'Tags merged'); setMergeState(null); },
  });

  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [mergeState, setMergeState] = useState<{ sourceId: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);

  if (isLoading) return <div className="p-4 text-body text-[var(--text-muted)]">Loading tags…</div>;
  const previewColor = newTagColor ?? getTagColor(newTagName || 'Tag');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[200px] flex-1">
          <TextField
            aria-label="New tag name"
            placeholder="New tag name"
            value={newTagName}
            onChange={(e: any) => setNewTagName(e.target.value)}
            onKeyDown={(e: any) => {
              if (e.key === 'Enter' && newTagName.trim()) {
                createTag.mutate({ name: newTagName.trim(), color: previewColor });
                setNewTagName(''); setNewTagColor(null);
              }
            }}
          />
        </div>
        <TagColorPicker value={previewColor} onChange={setNewTagColor} label="New tag color" />
        {newTagName.trim() && <TagPill color={previewColor}>{newTagName.trim()}</TagPill>}
        <Button
          icon={<Plus className="h-4 w-4" aria-hidden />}
          disabled={!newTagName.trim() || createTag.isPending}
          onClick={() => { createTag.mutate({ name: newTagName.trim(), color: previewColor }); setNewTagName(''); setNewTagColor(null); }}
        >
          Add
        </Button>
      </div>
      <p className="text-caption text-[var(--text-muted)]">
        A tag's color is saved with the tag and reused everywhere it appears. Tags you never recolor keep their automatic color.
      </p>

      <div className="overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border)]">
        {tags.length === 0 ? (
          <div className="p-6 text-center text-body text-[var(--text-muted)]">No tags found.</div>
        ) : (
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--surface-hover)]">
                <th className="p-3 text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">Tag</th>
                <th className="p-3 text-right text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">Actions</th>
              </tr>
            </thead>
            <tbody>
              {tags.map((tag) => (
                <tr key={tag.id} className="border-b border-[var(--border)] last:border-0 hover:bg-[var(--surface-hover)]">
                  <td className="p-3">
                    {editingId === tag.id ? (
                      <input
                        type="text"
                        aria-label="Tag name"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="w-full max-w-[220px] rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-body text-[var(--text-main)] outline-none focus:border-[var(--ds-accent)]"
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') { updateTag.mutate({ id: tag.id, name: editName }); setEditingId(null); }
                          else if (e.key === 'Escape') setEditingId(null);
                        }}
                      />
                    ) : (
                      <div className="flex items-center gap-2">
                        <TagPill color={tag.color}>{tag.name}</TagPill>
                        {mergeState?.sourceId === tag.id && (
                          <span className="text-caption font-semibold text-[var(--text-muted)]">Merging…</span>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="p-3">
                    <div className="flex items-center justify-end gap-1">
                      {editingId === tag.id ? (
                        <>
                          <Button variant="quiet" iconOnly aria-label="Save tag name" icon={<Check className="h-4 w-4" aria-hidden />} onClick={() => { updateTag.mutate({ id: tag.id, name: editName }); setEditingId(null); }} />
                          <Button variant="quiet" iconOnly aria-label="Cancel rename" icon={<X className="h-4 w-4" aria-hidden />} onClick={() => setEditingId(null)} />
                        </>
                      ) : mergeState ? (
                        mergeState.sourceId === tag.id ? (
                          <Button variant="quiet" onClick={() => setMergeState(null)}>Cancel merge</Button>
                        ) : (
                          <Button variant="secondary" onClick={() => mergeTags.mutate({ sourceTagId: mergeState.sourceId, targetTagId: tag.id })}>
                            Merge into {tag.name}
                          </Button>
                        )
                      ) : (
                        <>
                          <Popover
                            label={`Color for tag ${tag.name}`}
                            align="right"
                            panelClassName="min-w-[264px] p-3"
                            trigger={({ toggle }) => (
                              <button
                                type="button"
                                aria-label={`Change color of tag ${tag.name}`}
                                aria-haspopup="menu"
                                onClick={toggle}
                                className="h-6 w-6 shrink-0 cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ds-focus-ring)]"
                                style={{ backgroundColor: `color-mix(in srgb, ${resolveTagColor(tag.name, tag.color)} 55%, transparent)` }}
                              />
                            )}
                          >
                            {(close) => (
                              <div className="space-y-2">
                                <p className="text-caption font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]">Tag color</p>
                                <TagColorPicker
                                  value={resolveTagColor(tag.name, tag.color)}
                                  onChange={(hex) => { updateTag.mutate({ id: tag.id, color: hex }); close(); }}
                                  label={`Color for tag ${tag.name}`}
                                />
                              </div>
                            )}
                          </Popover>
                          <Button variant="quiet" onClick={() => setMergeState({ sourceId: tag.id })}>Merge</Button>
                          <Button variant="quiet" iconOnly aria-label={`Rename tag ${tag.name}`} icon={<Edit2 className="h-4 w-4" aria-hidden />} onClick={() => { setEditingId(tag.id); setEditName(tag.name); }} />
                          <Button variant="quiet" iconOnly aria-label={`Delete tag ${tag.name}`} icon={<Trash2 className="h-4 w-4" aria-hidden />} onClick={() => setDeleteTarget(tag)} />
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <ConfirmDialog
        open={!!deleteTarget}
        title="Delete tag?"
        body={deleteTarget ? `Delete "${deleteTarget.name}" from all contacts? This cannot be undone.` : ''}
        confirmLabel="Delete"
        danger
        loading={deleteTag.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => { if (deleteTarget) deleteTag.mutate(deleteTarget.id); setDeleteTarget(null); }}
      />
    </div>
  );
}
