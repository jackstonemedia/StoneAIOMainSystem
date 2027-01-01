/**
 * MediaPicker + authenticated media previews (Library, 2027-01-01).
 *
 * File bytes sit behind Bearer auth, so plain <img src="/api/files/…">
 * cannot load them. Everything here fetches through apiFetch and renders
 * object URLs (cached per file id for the session).
 */
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../../lib/apiClient';
import { Button, EmptyState, LoadingState, Modal, SearchInput } from '../shared';
import { FileText, Star, VideoCamera } from '../shared/icons';

export interface LibraryFile {
  id: string;
  purpose: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  folderId: string | null;
  isFavorite: boolean;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  contentUrl: string;
  documentId?: string | null;
}

const blobCache = new Map<string, string>();

export async function fetchFileObjectUrl(fileId: string): Promise<string> {
  const cached = blobCache.get(fileId);
  if (cached) return cached;
  const res = await apiFetch(`/api/files/${fileId}/content`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  blobCache.set(fileId, url);
  return url;
}

export function useFileObjectUrl(fileId: string | null, enabled = true): string | null {
  const [url, setUrl] = useState<string | null>(fileId ? blobCache.get(fileId) ?? null : null);
  useEffect(() => {
    if (!fileId || !enabled) return;
    let live = true;
    fetchFileObjectUrl(fileId)
      .then((u) => { if (live) setUrl(u); })
      .catch(() => { if (live) setUrl(null); });
    return () => { live = false; };
  }, [fileId, enabled]);
  return url;
}

export const isImage = (mime: string) => mime.startsWith('image/');
export const isVideo = (mime: string) => mime.startsWith('video/');

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** Thumbnail for a stored file: real image/video preview, else a file tile. */
export function FileThumb({ file, className = '' }: { file: LibraryFile; className?: string }) {
  const url = useFileObjectUrl(file.id, isImage(file.mimeType) || isVideo(file.mimeType));
  if (isImage(file.mimeType) && url) {
    return <img src={url} alt={file.fileName} className={`object-cover ${className}`} loading="lazy" />;
  }
  if (isVideo(file.mimeType) && url) {
    return <video src={url} className={`object-cover ${className}`} muted playsInline preload="metadata" />;
  }
  return (
    <div className={`flex items-center justify-center bg-[var(--ds-panel)] text-[var(--text-muted)] ${className}`}>
      {isVideo(file.mimeType)
        ? <VideoCamera size={28} aria-hidden />
        : <FileText size={28} aria-hidden />}
    </div>
  );
}

/**
 * Reusable picker over Media Storage. Wired into the document editor's
 * slash menu (insert image); other surfaces can reuse it as-is.
 */
export function MediaPicker({
  open,
  onClose,
  onPick,
  imagesOnly = false,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (file: LibraryFile) => void;
  imagesOnly?: boolean;
}) {
  const [q, setQ] = useState('');
  const { data: files = [], isLoading, isError, error } = useQuery<LibraryFile[]>({
    queryKey: ['library', 'media', q],
    queryFn: async () => {
      const res = await apiFetch(`/api/files?purpose=media${q ? `&q=${encodeURIComponent(q)}` : ''}`);
      return res.json();
    },
    enabled: open,
  });
  const shown = imagesOnly ? files.filter((f) => isImage(f.mimeType)) : files;

  return (
    <Modal open={open} title="Insert from Media Storage" onClose={onClose} maxWidth={720}>
      <div className="flex flex-col gap-3">
        <SearchInput value={q} onChange={setQ} placeholder="Search media" ariaLabel="Search media" />
        {isLoading ? (
          <LoadingState label="Loading media…" />
        ) : isError ? (
          <EmptyState title="Couldn't load media" description={error instanceof Error ? error.message : 'Request failed'} />
        ) : shown.length === 0 ? (
          <EmptyState
            title="No media yet"
            description="Upload photos or video to Media Storage in the Library, then insert them here."
          />
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-3 max-h-[420px] overflow-y-auto pr-1">
            {shown.map((file) => (
              <button
                key={file.id}
                type="button"
                onClick={() => { onPick(file); onClose(); }}
                className="group text-left rounded-[10px] border border-[var(--ds-page-sidebar-border)] overflow-hidden bg-[var(--ds-panel)] hover:border-[var(--ds-border)] transition-colors"
              >
                <FileThumb file={file} className="w-full h-[96px]" />
                <span className="flex items-center gap-1 px-2 py-1.5 text-[12px] text-[var(--text-main)]">
                  <span className="truncate flex-1">{file.fileName}</span>
                  {file.isFavorite && <Star size={12} weight="fill" aria-hidden />}
                </span>
              </button>
            ))}
          </div>
        )}
        <div className="flex justify-end">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
        </div>
      </div>
    </Modal>
  );
}
