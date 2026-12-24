import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/apiClient';

/**
 * Business logo upload hook (Step 5.4) — the Settings/Business Profile
 * screen wires this to a file picker; the endpoint is admin/owner-only
 * and returns an honest 503 when no storage driver is configured, which
 * the UI should surface via useStorageStatus() instead of offering a
 * picker that can only fail.
 */
export interface StorageStatus {
  available: boolean;
  driver: 's3' | 'local' | 'none';
  reason: string | null;
  maxLogoBytes: number;
  maxFileBytes: number;
}

export function useStorageStatus() {
  return useQuery<StorageStatus | null>({
    queryKey: ['files', 'storage-status'],
    queryFn: async () => {
      const r = await apiFetch('/api/files/status');
      if (!r.ok) return null;
      return r.json();
    },
    staleTime: 60_000,
  });
}

export function useLogoUpload() {
  const queryClient = useQueryClient();
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['settings', 'workspace-config'] });
  };
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const r = await apiFetch(
        `/api/files/logo?fileName=${encodeURIComponent(file.name)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': file.type || 'application/octet-stream' },
          body: file,
        },
      );
      return r.json() as Promise<{ logoUrl: string }>;
    },
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: async () => {
      const r = await apiFetch('/api/files/logo', { method: 'DELETE' });
      return r.json();
    },
    onSuccess: invalidate,
  });
  return { upload, remove };
}
