import { useMemo, useState } from 'react';
import { Plus, Github } from '../../components/shared/icons';
import { useReleases, useCreateRelease, usePushToGit } from '../../hooks/useReleases';
import { useInfiniteWindow } from '../../hooks/useInfiniteWindow';
import { useToast } from '../../components/ui/Toast';
import {
  PageFrame,
  Button,
  SearchInput,
  TextField,
  DataTable,
  Tag,
  EmptyState,
  LoadingState,
  type TableColumn,
} from '../../components/shared';
import type { Release } from '../../hooks/useReleases';

/**
 * Automations Releases on the Contacts standard (Jack 2026-12-23):
 * PageFrame (count left, no AI button, Search + Create Release + Menu
 * right — Push to Git lives in Menu → Data), top bar = sidebar color,
 * header strip = same color with subtle divider above and no line
 * under the column headers, solid borderless same-color buttons,
 * translucent vibrant status tags, infinite scroll, minimal empty
 * state. The old dead tab state and info box are gone.
 */
export default function AutomationsReleases() {
  const [showNewRelease, setShowNewRelease] = useState(false);
  const [releaseName, setReleaseName] = useState('');
  const [search, setSearch] = useState('');

  const { data: releases = [], isLoading } = useReleases();
  const createRelease = useCreateRelease();
  const pushToGit = usePushToGit();
  const { toast } = useToast();

  const filtered = useMemo(
    () =>
      search
        ? releases.filter((r) => r.name.toLowerCase().includes(search.toLowerCase()))
        : releases,
    [releases, search],
  );
  const { visibleCount, sentinelRef, hasMore } = useInfiniteWindow(filtered.length);
  const visible = filtered.slice(0, visibleCount);

  const handleCreateRelease = async () => {
    try {
      await createRelease.mutateAsync({
        name: releaseName || `Release v${releases.length + 1}.0`,
      });
      setShowNewRelease(false);
      setReleaseName('');
      toast('success', 'Release created successfully');
    } catch (e: any) {
      toast('error', e.message || 'Failed to create release');
    }
  };

  const handlePushToGit = async () => {
    try {
      await pushToGit.mutateAsync();
      toast('success', 'Successfully pushed releases to Git');
    } catch (e: any) {
      toast('error', e.message || 'Failed to push to Git');
    }
  };

  const columns: TableColumn<Release>[] = [
    {
      key: 'name',
      label: 'Version / Name',
      render: (release) => <span className="font-medium">{release.name}</span>,
    },
    {
      key: 'status',
      label: 'Status',
      render: (release) => <Tag>{release.status}</Tag>,
    },
    {
      key: 'created',
      label: 'Created',
      align: 'right',
      hideBelow: 'sm',
      render: (release) => (
        <span className="text-[var(--text-muted)] tabular-nums">
          {new Date(release.createdAt).toLocaleString()}
        </span>
      ),
    },
  ];

  return (
    <PageFrame
      count={`${filtered.length} release${filtered.length === 1 ? '' : 's'}`}
      search={
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search releases"
          className="w-[118px] sm:w-[220px]"
        />
      }
      mainAction={
        <Button
          variant="primary"
          icon={<Plus className="w-4 h-4" aria-hidden />}
          onClick={() => setShowNewRelease(true)}
        >
          <span className="hidden sm:inline">Create Release</span>
          <span className="sm:hidden">Create</span>
        </Button>
      }
      menuGroups={[
        {
          label: 'Data',
          items: [
            {
              id: 'push-git',
              label: pushToGit.isPending ? 'Pushing to Git…' : 'Push to Git',
              icon: <Github className="w-4 h-4" aria-hidden />,
              disabled: pushToGit.isPending,
              onSelect: handlePushToGit,
            },
          ],
        },
      ]}
      banner={
        showNewRelease ? (
          <div className="shrink-0 flex items-center gap-2 px-3 sm:px-4 py-2 bg-[var(--ds-app)] border-b border-[var(--border)]">
            <TextField
              autoFocus
              value={releaseName}
              onChange={(e) => setReleaseName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCreateRelease();
                if (e.key === 'Escape') setShowNewRelease(false);
              }}
              placeholder={`Release v${releases.length + 1}.0`}
              aria-label="Release name"
              className="max-w-[280px]"
            />
            <Button
              variant="primary"
              loading={createRelease.isPending}
              onClick={handleCreateRelease}
            >
              Save Release
            </Button>
            <Button onClick={() => setShowNewRelease(false)}>Cancel</Button>
          </div>
        ) : undefined
      }
    >
      {isLoading ? (
        <LoadingState label="Loading releases…" />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={search ? 'No releases match your search' : 'No releases yet'}
          action={
            search ? (
              <Button onClick={() => setSearch('')}>Clear search</Button>
            ) : (
              <Button
                variant="primary"
                icon={<Plus className="w-4 h-4" aria-hidden />}
                onClick={() => setShowNewRelease(true)}
              >
                Create Release
              </Button>
            )
          }
        />
      ) : (
        <DataTable
          ariaLabel="Releases"
          columns={columns}
          rows={visible}
          rowKey={(r) => r.id}
          footer={
            hasMore ? (
              <div ref={sentinelRef} className="py-4 text-center text-caption text-[var(--text-muted)]">
                Loading more…
              </div>
            ) : undefined
          }
        />
      )}
    </PageFrame>
  );
}
