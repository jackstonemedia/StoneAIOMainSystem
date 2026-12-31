/**
 * Automations List — Email Marketing Module
 *
 * Full layout matching Campaigns section 1-to-1:
 * HeaderPortal search, frosted glass background, permanent bordered table headers,
 * status filter pills, and bottom paginator controls.
 */

import { useState, useMemo, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { apiClient, extractApiError } from '../../lib/apiClient';
import { RecipesLibrary, EnrollmentsModal, BulkEnrollModal } from './RecipesLibrary';
import { useToast } from '../../components/ui/Toast';
import { PageFrame } from '../../components/shared/PageFrame';
import { Button } from '../../components/shared/Button';
import { DataTable } from '../../components/shared/DataTable';
import { SearchInput } from '../../components/shared/fields';
import { EmptyState, Tag } from '../../components/shared/panels';
import { Plus, Trash2, Play, Pause, Edit2, UserPlus, X, Users } from '../../components/shared/icons';

const api = {
  getAutomations: () => apiClient.get('/email-marketing/automations').then(r => r.data),
  deleteAutomation: (id: string) => apiClient.delete(`/email-marketing/automations/${id}`),
  activateAutomation: (id: string) => apiClient.patch(`/email-marketing/automations/${id}`, { status: 'ACTIVE' }),
  pauseAutomation: (id: string) => apiClient.patch(`/email-marketing/automations/${id}`, { status: 'PAUSED' }),
  // Slice 1c: manual enrollment for MANUAL_ENROLLMENT automations.
  enrollContact: (automationId: string, contactId: string) =>
    apiClient.post(`/email-marketing/automations/${automationId}/enroll`, { contactId }).then(r => r.data),
  searchContacts: (search: string) =>
    apiClient.get('/crm/contacts', { params: { search, limit: 10 } }).then(r => r.data?.contacts ?? []),
  setStopOnReply: (a: any, stopOnReply: boolean) =>
    apiClient.patch(`/email-marketing/automations/${a.id}`, {
      triggerConfig: { ...(a.triggerConfig ?? {}), stopOnReply },
    }),
};

const STATUS_LABEL: Record<string,string> = { DRAFT:'Draft', ACTIVE:'Active', PAUSED:'Paused', ARCHIVED:'Archived' };

const TRIGGER_LABELS: Record<string, string> = {
  CONTACT_CREATED: 'Contact Created', TAG_ADDED: 'Tag Added', TAG_REMOVED: 'Tag Removed',
  FORM_SUBMITTED: 'Form Submitted', LIST_JOINED: 'List Joined', DEAL_STAGE_CHANGED: 'Deal Stage Changed',
  CUSTOM_FIELD_CHANGED: 'Custom Field Changed', DATE_BASED: 'Date Based',
  EMAIL_OPENED: 'Email Opened', EMAIL_LINK_CLICKED: 'Link Clicked',
  MANUAL_ENROLLMENT: 'Manual Enrollment', API_EVENT: 'API Event',
  APPOINTMENT_REMINDER: 'Appointment Reminder', APPOINTMENT_NO_SHOW: 'Appointment No-Show',
  APPOINTMENT_BOOKED: 'Appointment Booked', APPOINTMENT_CANCELLED: 'Appointment Cancelled',
  DEAL_WON: 'Deal Won', DEAL_LOST: 'Deal Lost',
  TASK_CREATED: 'Task Created', TASK_COMPLETED: 'Task Completed',
  CONVERSATION_REPLY: 'Conversation Reply',
};

export default function AutomationsList() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast } = useToast();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  const { data: automations = [], isLoading, error } = useQuery({
    queryKey: ['email-marketing', 'automations'],
    queryFn: api.getAutomations,
    staleTime: 15_000,
  });

  const deleteMutation = useMutation({
    mutationFn: api.deleteAutomation,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['email-marketing', 'automations'] });
      qc.invalidateQueries({ queryKey: ['email-marketing', 'recipes'] });
      toast('success', 'Automation Deleted', 'The workflow has been removed.');
    },
    onError: (err: any) => toast('error', 'Delete Failed', extractApiError(err)),
  });

  const activateMutation = useMutation({
    mutationFn: api.activateAutomation,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['email-marketing', 'automations'] });
      qc.invalidateQueries({ queryKey: ['email-marketing', 'recipes'] });
      toast('success', 'Automation Activated', 'People held inside by a pause continue from where they stopped.');
    },
    onError: (err: any) => toast('error', 'Activation Failed', extractApiError(err)),
  });

  const pauseMutation = useMutation({
    mutationFn: api.pauseAutomation,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['email-marketing', 'automations'] });
      qc.invalidateQueries({ queryKey: ['email-marketing', 'recipes'] });
      toast('success', 'Automation Paused', 'New contacts will not enter. People already inside are held where they are and continue when you re-activate.');
    },
    onError: (err: any) => toast('error', 'Pause Failed', extractApiError(err)),
  });

  const stopOnReplyMutation = useMutation({
    mutationFn: ({ automation, stopOnReply }: { automation: any; stopOnReply: boolean }) =>
      api.setStopOnReply(automation, stopOnReply),
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ['email-marketing', 'automations'] });
      toast('success', vars.stopOnReply ? 'Stop on reply: on' : 'Stop on reply: off',
        vars.stopOnReply
          ? 'A reply exits this automation for that contact.'
          : 'This automation keeps running even after a reply.');
    },
    onError: (err: any) => toast('error', 'Could Not Save', extractApiError(err)),
  });

  const [enrollmentsTarget, setEnrollmentsTarget] = useState<any | null>(null);
  const [bulkTarget, setBulkTarget] = useState<any | null>(null);

  // Slice 1c: manual enrollment modal state (MANUAL_ENROLLMENT only).
  const [enrollTarget, setEnrollTarget] = useState<any | null>(null);
  const [enrollSearch, setEnrollSearch] = useState('');
  const [enrollResults, setEnrollResults] = useState<any[]>([]);
  const [enrollSearching, setEnrollSearching] = useState(false);

  useEffect(() => {
    if (!enrollTarget) return;
    setEnrollSearching(true);
    const t = setTimeout(() => {
      api.searchContacts(enrollSearch)
        .then(setEnrollResults)
        .catch(() => setEnrollResults([]))
        .finally(() => setEnrollSearching(false));
    }, 300);
    return () => clearTimeout(t);
  }, [enrollTarget, enrollSearch]);

  const enrollMutation = useMutation({
    mutationFn: ({ automationId, contactId }: { automationId: string; contactId: string }) =>
      api.enrollContact(automationId, contactId),
    onSuccess: (data: any) => {
      qc.invalidateQueries({ queryKey: ['email-marketing', 'automations'] });
      if (data?.enrolled) {
        toast('success', 'Contact Enrolled', 'The contact entered the automation.');
      } else {
        toast('info', 'Already Enrolled', data?.reason ?? 'This contact is already in this automation.');
      }
      setEnrollTarget(null);
    },
    onError: (err: any) => {
      toast('error', 'Enrollment Failed', extractApiError(err));
    },
  });

  // Filter automations by search and status pill
  const processedAutomations = useMemo(() => {
    return automations.filter((a: any) => {
      if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const triggerName = (TRIGGER_LABELS[a.triggerType] || a.triggerType || '').toLowerCase();
        return a.name.toLowerCase().includes(q) || triggerName.includes(q);
      }
      return true;
    });
  }, [automations, statusFilter, searchQuery]);

  const countFor = (st: string) => st === 'ALL' ? automations.length : automations.filter((a: any) => a.status === st).length;
  return (
    <PageFrame
      tabs={[
        { id: 'ALL', label: `All (${countFor('ALL')})` },
        { id: 'ACTIVE', label: `Active (${countFor('ACTIVE')})` },
        { id: 'PAUSED', label: `Paused (${countFor('PAUSED')})` },
        { id: 'DRAFT', label: `Drafts (${countFor('DRAFT')})` },
      ]}
      activeTab={statusFilter}
      onTabChange={setStatusFilter}
      count={`${processedAutomations.length} of ${automations.length} automations`}
      search={<SearchInput value={searchQuery} onChange={setSearchQuery} placeholder="Search automations" className="w-[118px] sm:w-[220px]" />}
      mainAction={<Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={() => navigate('/email-marketing/automations/new')}>New automation</Button>}
    >
      <div className="flex-1 overflow-auto min-h-0 flex flex-col">
        {error ? (
          <EmptyState title="Could not load automations" description="Please refresh or try again." />
        ) : (
          <>
            <RecipesLibrary />
            {isLoading ? (
              <p className="px-4 py-10 text-body text-[var(--text-muted)]">Loading automations…</p>
            ) : processedAutomations.length === 0 ? (
              <EmptyState
                title={searchQuery.trim() || statusFilter !== 'ALL' ? 'No automations match' : 'No automations yet'}
                description={searchQuery.trim() || statusFilter !== 'ALL' ? 'Try a different search or filter.' : 'Build automated email sequences triggered by tags, forms, or CRM events.'}
                action={searchQuery.trim() || statusFilter !== 'ALL'
                  ? <Button onClick={() => { setSearchQuery(''); setStatusFilter('ALL'); }}>Clear filters</Button>
                  : <Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={() => navigate('/email-marketing/automations/new')}>New automation</Button>}
              />
            ) : (
              <DataTable
                ariaLabel="Automations"
                rows={processedAutomations}
                rowKey={(a: any) => a.id}
                onRowClick={(a: any) => navigate(`/email-marketing/automations/${a.id}`)}
                columns={[
                  { key: 'name', label: 'Automation', render: (a: any) => <span className="font-medium">{a.name}</span> },
                  { key: 'trigger', label: 'Trigger', hideBelow: 'md', render: (a: any) => <span className="text-[var(--text-muted)]">{TRIGGER_LABELS[a.triggerType] || a.triggerType}</span> },
                  { key: 'status', label: 'Status', render: (a: any) => <Tag>{STATUS_LABEL[a.status] || a.status}</Tag> },
                  { key: 'active', label: 'Active', hideBelow: 'sm', render: (a: any) => (
                    <span className="tabular-nums">{a.activeCount ?? 0}
                      {(a.erroredCount ?? 0) > 0 && <span className="ml-1.5 text-caption font-semibold" title="Enrollments stopped on a step error — open People to see why">{a.erroredCount} error{a.erroredCount === 1 ? '' : 's'}</span>}
                    </span>) },
                  { key: 'completed', label: 'Completed', hideBelow: 'lg', render: (a: any) => <span className="tabular-nums">{a.completedCount ?? 0}</span> },
                  { key: 'actions', label: 'Actions', align: 'right', render: (a: any) => (
                    <span className="flex items-center justify-end gap-1.5 flex-wrap" onClick={(e) => e.stopPropagation()}>
                      {a.status === 'ACTIVE'
                        ? <Button icon={<Pause className="w-3.5 h-3.5" aria-hidden />} onClick={() => pauseMutation.mutate(a.id)}>Pause</Button>
                        : <Button icon={<Play className="w-3.5 h-3.5" aria-hidden />} onClick={() => activateMutation.mutate(a.id)}>Activate</Button>}
                      {a.triggerType === 'MANUAL_ENROLLMENT' && a.status === 'ACTIVE' && (
                        <Button icon={<UserPlus className="w-3.5 h-3.5" aria-hidden />} title="Enroll a contact in this automation"
                          onClick={() => { setEnrollTarget(a); setEnrollSearch(''); setEnrollResults([]); }}>Enroll</Button>
                      )}
                      <Button icon={<Users className="w-3.5 h-3.5" aria-hidden />} title="See who is inside, who finished, and any errors"
                        onClick={() => setEnrollmentsTarget(a)}>People</Button>
                      {a.status === 'ACTIVE' && (
                        <Button title="Enroll everyone with a tag" onClick={() => setBulkTarget(a)}>Enroll by tag</Button>
                      )}
                      <Button
                        title={a.triggerConfig?.stopOnReply === false ? 'Replies do not stop this automation. Click to stop on reply.' : 'A reply exits this automation. Click to keep it running after replies.'}
                        onClick={() => stopOnReplyMutation.mutate({ automation: a, stopOnReply: a.triggerConfig?.stopOnReply === false })}>
                        Stop on reply: {a.triggerConfig?.stopOnReply === false ? 'Off' : 'On'}
                      </Button>
                      <Button iconOnly aria-label="Edit workflow" title="Edit workflow canvas" icon={<Edit2 className="w-4 h-4" aria-hidden />}
                        onClick={() => navigate(`/email-marketing/automations/${a.id}`)} />
                      <Button iconOnly aria-label="Delete automation" title="Delete automation" icon={<Trash2 className="w-4 h-4" aria-hidden />}
                        onClick={() => deleteMutation.mutate(a.id)} />
                    </span>) },
                ]}
              />
            )}
          </>
        )}
      </div>

      {enrollmentsTarget && (
        <EnrollmentsModal automation={enrollmentsTarget} onClose={() => setEnrollmentsTarget(null)} />
      )}
      {bulkTarget && (
        <BulkEnrollModal automation={bulkTarget} onClose={() => setBulkTarget(null)} />
      )}

      {/* Slice 1c: manual enrollment modal */}
      {enrollTarget && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4" onClick={() => setEnrollTarget(null)}>
          <div className="absolute inset-0 bg-[var(--ds-overlay)]" />
          <div
            className="relative w-full max-w-md rounded-[var(--radius-modal)] border border-border bg-surface shadow-2xl p-5"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-body-lg font-semibold text-text-main">Enroll a contact</h3>
                <p className="text-caption text-text-muted mt-0.5">
                  {enrollTarget.name} — the contact enters the automation now.
                </p>
              </div>
              <Button iconOnly aria-label="Close" title="Close" onClick={() => setEnrollTarget(null)} icon={<X className="w-4 h-4" aria-hidden />} />
            </div>
            <div className="mt-4"><SearchInput value={enrollSearch} onChange={setEnrollSearch} placeholder="Search contacts by name or email" className="w-full" /></div>
            <div className="mt-3 max-h-64 overflow-y-auto">
              {enrollSearching ? (
                <p className="text-body text-text-muted py-3 text-center">Searching…</p>
              ) : enrollResults.length === 0 ? (
                <p className="text-body text-text-muted py-3 text-center">No contacts found.</p>
              ) : (
                enrollResults.map((c: any) => (
                  <Button
                    key={c.id}
                    disabled={enrollMutation.isPending}
                    onClick={() => enrollMutation.mutate({ automationId: enrollTarget.id, contactId: c.id })}
                    className="w-full justify-start whitespace-normal h-auto min-h-[var(--ds-control-h)] px-3 py-2 bg-transparent hover:bg-[var(--surface-hover)]"
                  >
                    <span className="block text-body font-medium text-text-main">
                      {c.firstName} {c.lastName}
                    </span>
                    <span className="block text-caption text-text-muted">{c.email ?? c.phone ?? 'No contact details'}</span>
                  </Button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </PageFrame>
  );
}
