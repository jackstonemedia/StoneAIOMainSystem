import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronUp, Plus, X, Check, Loader2, Send, Bot, Sparkles, FileText, CheckSquare,
  ShieldAlert, Link2, UserPlus, ExternalLink,
} from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { conversationsApi } from '../../../lib/api/conversations';
import { crmApi } from '../../../lib/api/crm';
import { queryKeys } from '../../../lib/queryKeys';
import { useToast } from '../../../components/ui/Toast';
import { apiFetch } from '../../../lib/apiClient';
import { useConversationsCtx } from '../context/ConversationsContext';
import type { Conversation } from '../../../types/conversation';
import type { UpdateContactInput } from '../../../types/crm';
import CrmTimeline from '../../../components/crm/CrmTimeline';
import ContactDealsTab from '../../../components/crm/ContactDealsTab';
import ContactTasksTab from '../../../components/crm/ContactTasksTab';
import ContactAppointmentsTab from '../../../components/crm/ContactAppointmentsTab';
import { unifiedInboxApi } from '../../../lib/api/unified-inbox';

function Accordion({
  title,
  children,
  defaultOpen = false,
}: {
  title: string;
  children?: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-border/40">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-4 py-3 text-[12px] font-bold text-text-main hover:bg-surface-hover transition-colors"
      >
        <span>{title}</span>
        {open ? <ChevronUp className="w-3.5 h-3.5 text-text-muted" /> : <Plus className="w-3.5 h-3.5 text-text-muted" />}
      </button>
      {open && <div className="px-4 pb-4">{children}</div>}
    </div>
  );
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: Date;
}

export interface ThreadInfoPanelThread {
  source: 'legacy' | 'live';
  id: string;
  contactId: string | null;
  contactEmail: string | null;
  contactLabel: string;
  assignedUserId: string | null;
  subject: string | null;
}

type PanelTab = 'customer' | 'timeline' | 'deals' | 'tasks' | 'appointments' | 'notes' | 'ai';

/**
 * Customer context panel for a conversation thread (Unified slice C).
 * Mounted in the live UnifiedInbox with a normalized `thread`, and in
 * the legacy ThreadPane with `conv`. Timeline/deals/tasks/appointments
 * are the existing contact-record components, mounted compact.
 */
export default function ThreadInfoPanel({ conv, thread, members: membersProp, onAssign, onLinkContact, onClose, initialTab }: {
  conv?: Conversation;
  thread?: ThreadInfoPanelThread;
  members?: { userId: string; displayName: string }[];
  onAssign?: (userId: string | null) => void;
  onLinkContact?: (contactId: string | null) => Promise<void> | void;
  onClose?: () => void;
  initialTab?: 'contact' | 'notes' | 'ai' | PanelTab;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast } = useToast();
  const {
    composerDraft, setComposerDraft,
    composerSubject, setComposerSubject,
    setIsComposerOpen,
  } = useConversationsCtx();

  const normalizeTab = (t?: string): PanelTab => (t === 'contact' || !t ? 'customer' : (t as PanelTab));
  const [tab, setTab] = useState<PanelTab>(normalizeTab(initialTab));
  useEffect(() => {
    if (initialTab) setTab(normalizeTab(initialTab));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTab]);
  // Contextual-action signals: remount the tab component with its
  // create form open.
  const [taskFormSignal, setTaskFormSignal] = useState(0);
  const [dealFormSignal, setDealFormSignal] = useState(0);
  const [tagInput, setTagInput] = useState('');
  const [isAddingTag, setIsAddingTag] = useState(false);
  const [newInternalNote, setNewInternalNote] = useState('');

  // AI Assistant Chat State
  const [aiChatMessages, setAiChatMessages] = useState<ChatMessage[]>([
    {
      id: 'initial-draft',
      role: 'assistant',
      text: "I'm your AI Copilot. I read the full conversation thread to craft accurate, contextual replies. Click 'Draft Reply' or type an instruction below.",
      timestamp: new Date(),
    }
  ]);
  const [aiInput, setAiInput] = useState('');
  const [isAiGenerating, setIsAiGenerating] = useState(false);
  const [copilotOutput, setCopilotOutput] = useState<{ type: string; content: string } | null>(null);
  const [isCopilotLoading, setIsCopilotLoading] = useState(false);
  const chatBottomRef = useRef<HTMLDivElement>(null);

  const threadKey = thread ? `${thread.source}:${thread.id}` : conv?.id ?? '';
  const [linkedOverride, setLinkedOverride] = useState<{ key: string; contactId: string | null } | null>(null);
  const contactId = (linkedOverride && linkedOverride.key === threadKey
    ? linkedOverride.contactId
    : thread?.contactId ?? conv?.contactId ?? conv?.contact?.id) || undefined;
  const threadEmail = thread?.contactEmail ?? conv?.contact?.email ?? null;
  const assignedUserId = thread?.assignedUserId ?? conv?.assignedUserId ?? null;

  // Workspace members for the Assign picker (parent may pass them).
  const { data: fetchedMembers = [] } = useQuery({
    queryKey: ['unified-inbox', 'members'],
    queryFn: () => unifiedInboxApi.members(),
    enabled: !membersProp,
    staleTime: 60_000,
  });
  const members = membersProp ?? fetchedMembers;

  // Fetch full CRM Contact details
  const { data: crmContact } = useQuery({
    queryKey: ['crm-contact', contactId],
    queryFn: () => (contactId ? crmApi.getContact(contactId) : null),
    enabled: !!contactId,
    staleTime: 30_000,
  });

  // Fetch workspace tags for autocomplete/presets
  const { data: workspaceTags = [] } = useQuery<string[]>({
    queryKey: ['workspace-tags'],
    queryFn: () => apiFetch('/api/crm/tags').then(r => r.ok ? r.json() : []),
  });

  // Fetch contact events / notes
  const { data: events = [], isLoading: eventsLoading } = useQuery<any[]>({
    queryKey: ['contact-events', contactId],
    queryFn: () => (contactId ? apiFetch(`/api/crm/contacts/${contactId}/events`).then(r => r.ok ? r.json() : []) : []),
    enabled: !!contactId,
  });

  // Conversation mutation
  const patchConv = useMutation({
    mutationFn: (data: Parameters<typeof conversationsApi.patch>[1]) => conversationsApi.patch(conv!.id, data),
    onSuccess: () => {
      if (conv) qc.invalidateQueries({ queryKey: queryKeys.conversations.detail(conv.id) });
      qc.invalidateQueries({ queryKey: queryKeys.conversations.list() });
    },
  });

  // Link/unlink the CRM customer. Unified threads go through the
  // parent's patch (both stores); the legacy pane patches directly.
  const linkContact = useMutation({
    mutationFn: async (nextContactId: string | null) => {
      if (onLinkContact) await onLinkContact(nextContactId);
      else if (conv) await conversationsApi.patch(conv.id, { contactId: nextContactId });
      else throw new Error('No thread to link');
      return nextContactId;
    },
    onSuccess: (nextContactId) => {
      setLinkedOverride({ key: threadKey, contactId: nextContactId });
      qc.invalidateQueries({ queryKey: ['unified-inbox'] });
      qc.invalidateQueries({ queryKey: queryKeys.conversations.list() });
      toast('success', nextContactId ? 'Customer linked' : 'Customer unlinked',
        nextContactId ? 'This thread now shows that customer’s context.' : 'This thread is no longer linked to a customer.');
    },
    onError: (e: any) => toast('error', 'Link failed', e?.response?.data?.error || e?.message || 'Could not link that contact.'),
  });

  // Unlinked identity: search existing contacts, or create-and-link.
  const [linkSearch, setLinkSearch] = useState('');
  const [createForm, setCreateForm] = useState({ firstName: '', lastName: '', email: '' });
  useEffect(() => {
    if (!contactId) {
      const label = thread?.contactLabel && !thread.contactLabel.includes('@') ? thread.contactLabel : '';
      const [first, ...rest] = label.split(' ');
      setCreateForm({ firstName: first || '', lastName: rest.join(' '), email: threadEmail || '' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadKey, contactId]);
  const { data: linkResults = [] } = useQuery<any[]>({
    queryKey: ['link-contact-search', linkSearch],
    queryFn: () => apiFetch(`/api/crm/contacts?search=${encodeURIComponent(linkSearch)}&limit=8`)
      .then(r => (r.ok ? r.json() : { contacts: [] }))
      .then((d: any) => d.contacts || d || []),
    enabled: !contactId && linkSearch.trim().length >= 2,
  });
  const createAndLink = useMutation({
    mutationFn: async () => {
      const created: any = await crmApi.createContact({
        firstName: createForm.firstName.trim() || 'Unknown',
        lastName: createForm.lastName.trim(),
        email: createForm.email.trim() || null,
        source: 'Conversations',
      } as any);
      if (!created?.id) throw new Error('Contact was not created');
      if (onLinkContact) await onLinkContact(created.id);
      else if (conv) await conversationsApi.patch(conv.id, { contactId: created.id });
      return created.id as string;
    },
    onSuccess: (id) => {
      setLinkedOverride({ key: threadKey, contactId: id });
      qc.invalidateQueries({ queryKey: ['unified-inbox'] });
      qc.invalidateQueries({ queryKey: ['contacts'] });
      toast('success', 'Customer created and linked');
    },
    onError: (e: any) => toast('error', 'Create failed', e?.response?.data?.error || e?.message || 'Could not create that contact.'),
  });

  // CRM Contact mutation
  const updateCrmContact = useMutation({
    mutationFn: (data: UpdateContactInput) => crmApi.updateContact(contactId!, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm-contact', contactId] });
      qc.invalidateQueries({ queryKey: ['contacts'] });
      if (conv) qc.invalidateQueries({ queryKey: queryKeys.conversations.detail(conv.id) });
      toast('success', 'Contact updated', 'CRM record has been synchronized.');
    },
    onError: () => {
      toast('error', 'Update failed', 'Could not save changes to CRM contact.');
    }
  });

  // Add internal note mutation
  const addInternalNote = useMutation({
    mutationFn: async (content: string) => {
      if (!contactId) throw new Error('No contact linked');
      const res = await apiFetch(`/api/crm/contacts/${contactId}/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'internal_comment',
          title: 'Internal Note',
          content,
        })
      });
      if (!res.ok) throw new Error();
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['contact-events', contactId] });
      setNewInternalNote('');
      toast('success', 'Note saved', 'Internal note logged on contact record.');
    },
    onError: () => {
      toast('error', 'Error', 'Failed to log note.');
    }
  });

  // Contact display calculations
  const rawContact = crmContact || conv?.contact;
  const firstName = crmContact?.firstName ?? conv?.contact?.firstName ?? '';
  const lastName = crmContact?.lastName ?? conv?.contact?.lastName ?? '';
  const fullName = `${firstName} ${lastName}`.trim();
  const displayName = fullName || rawContact?.email || thread?.contactLabel || conv?.subject || thread?.subject || 'Unknown Contact';
  const email = crmContact?.email ?? conv?.contact?.email ?? '';
  const phone = crmContact?.phone ?? conv?.contact?.phone ?? '';
  const companyName = crmContact?.company?.name ?? '';
  const contactStatus = crmContact?.status ?? 'Lead';
  const contactTags: string[] = crmContact?.tags ?? (Array.isArray(conv?.tags) ? conv.tags : (conv?.tagsJson ? JSON.parse(conv.tagsJson as any) : []));

  // Form state for editing contact details
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    dateOfBirth: '',
    source: '',
    status: '',
    businessName: '',
    website: '',
    location: '',
    title: '',
  });

  useEffect(() => {
    if (crmContact || conv?.contact) {
      setFormData({
        firstName: crmContact?.firstName ?? conv?.contact?.firstName ?? '',
        lastName: crmContact?.lastName ?? conv?.contact?.lastName ?? '',
        email: crmContact?.email ?? conv?.contact?.email ?? '',
        phone: crmContact?.phone ?? conv?.contact?.phone ?? '',
        dateOfBirth: (crmContact as any)?.dateOfBirth ? new Date((crmContact as any).dateOfBirth).toISOString().split('T')[0] : '',
        source: crmContact?.source ?? '',
        status: crmContact?.status ?? 'Lead',
        businessName: (crmContact as any)?.businessName ?? crmContact?.company?.name ?? '',
        website: (crmContact as any)?.socialProfilesJson ? (JSON.parse((crmContact as any).socialProfilesJson).website || '') : '',
        location: crmContact?.location ?? '',
        title: crmContact?.title ?? '',
      });
    }
  }, [crmContact, conv?.contact]);

  // Set reply subject if empty on thread load
  useEffect(() => {
    if (conv && !composerSubject && conv.subject) {
      setComposerSubject(conv.subject.startsWith('Re:') ? conv.subject : `Re: ${conv.subject}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conv?.id, conv?.subject]);

  useEffect(() => {
    if (tab === 'ai') {
      chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [aiChatMessages.length, isAiGenerating, tab]);

  const handleSaveContactForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactId) return;

    const patchPayload: any = {
      firstName: formData.firstName || '',
      lastName: formData.lastName || '',
      email: formData.email || null,
      phone: formData.phone || null,
      title: formData.title || null,
      location: formData.location || null,
      source: formData.source || null,
      status: formData.status || 'Lead',
      businessName: formData.businessName || null,
    };

    if (formData.dateOfBirth) {
      patchPayload.dateOfBirth = new Date(formData.dateOfBirth).toISOString();
    }
    if (formData.website) {
      patchPayload.socialProfilesJson = JSON.stringify({ website: formData.website });
    }

    updateCrmContact.mutate(patchPayload);
  };

  const addTag = (tag: string) => {
    const trimmed = tag.trim();
    if (!trimmed || contactTags.includes(trimmed)) return;
    const newTags = [...contactTags, trimmed];

    if (contactId) {
      updateCrmContact.mutate({ tags: newTags });
    }
    if (conv) patchConv.mutate({ tags: newTags });
    setTagInput('');
    setIsAddingTag(false);
  };

  const removeTag = (tag: string) => {
    const newTags = contactTags.filter(t => t !== tag);
    if (contactId) {
      updateCrmContact.mutate({ tags: newTags });
    }
    if (conv) patchConv.mutate({ tags: newTags });
  };

  // ── AI Assistant Real-Time Chat Handler ──────────────────────────────────────
  const handleSendAiPrompt = async (promptText: string) => {
    const prompt = promptText.trim();
    if (!prompt || isAiGenerating) return;

    const userMessage: ChatMessage = {
      id: 'user-' + Date.now(),
      role: 'user',
      text: prompt,
      timestamp: new Date(),
    };

    setAiChatMessages(prev => [...prev, userMessage]);
    setAiInput('');
    setIsAiGenerating(true);

    try {
      const data = await conversationsApi.generateAiReply(conv!.id, prompt);

      if (data?.draft) {
        setComposerDraft(data.draft);
        setIsComposerOpen(true);
        if (!composerSubject && conv?.subject) {
          setComposerSubject(conv.subject.startsWith('Re:') ? conv.subject : `Re: ${conv.subject}`);
        }
      }


      setAiChatMessages(prev => [
        ...prev,
        {
          id: 'ai-' + Date.now(),
          role: 'assistant',
          text: data?.explanation || "I've drafted a reply based on the conversation thread and updated your email composer.",
          timestamp: new Date(),
        }
      ]);
    } catch (e: any) {
      console.error('AI reply generation failed:', e);
      setAiChatMessages(prev => [
        ...prev,
        {
          id: 'ai-' + Date.now(),
          role: 'assistant',
          text: "I was unable to generate an AI reply right now. Please verify your connection or AI key and try again.",
          timestamp: new Date(),
        }
      ]);
    } finally {
      setIsAiGenerating(false);
    }
  };

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    toast('info', `${label} copied to clipboard`);
  };

  // Phase 0: real Qwen-backed copilot — the old setTimeout canned text is gone.
  const handleCopilotAction = async (actionType: 'reply' | 'summary' | 'action_items') => {
    setIsCopilotLoading(true);
    setCopilotOutput(null);
    try {
      const endpoint = actionType === 'reply' ? 'draft' : actionType === 'summary' ? 'summarize' : 'action-items';
      const res = await apiFetch(`/api/conversations/copilot/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversationId: conv!.id }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Copilot request failed');
      const title = actionType === 'reply' ? 'Smart Reply Draft' : actionType === 'summary' ? 'Thread Summary' : 'Extracted Action Items';
      const content = body.draft ?? body.summary ?? body.actionItems ?? '';
      setCopilotOutput({ type: title, content });
    } catch (err: any) {
      setCopilotOutput({ type: 'Copilot error', content: err.message || 'Copilot request failed' });
    } finally {
      setIsCopilotLoading(false);
    }
  };

  const tabs: { id: PanelTab; label: string }[] = [
    { id: 'customer', label: 'Customer' },
    { id: 'timeline', label: 'Timeline' },
    { id: 'deals', label: 'Deals' },
    { id: 'tasks', label: 'Tasks' },
    { id: 'appointments', label: 'Appointments' },
    { id: 'notes', label: 'Notes' },
    // The AI tab drafts into the legacy composer's context; the unified
    // inbox has its own composer, so the tab only mounts there.
    ...(conv ? [{ id: 'ai' as PanelTab, label: 'AI Assistant' }] : []),
  ];
  const dndEnabled = !!(crmContact as any)?.dndEnabled;
  const suppression = (crmContact as any)?.suppression as { email: string; reason: string; createdAt: string } | null | undefined;

  return (
    <div className="w-[360px] shrink-0 border-l border-border/60 bg-surface/85 flex flex-col h-full font-inter overflow-hidden backdrop-blur-md" data-testid="thread-info-panel">
      {/* Panel Top Header: Tabs & Fold Button */}
      <div className="flex items-center justify-between p-2 bg-surface/60 border-b border-border/50 shrink-0 gap-1">
        <div className="flex flex-1 gap-1 overflow-x-auto custom-scrollbar">
          {tabs.map(t => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-2.5 py-1.5 text-[12px] font-bold rounded-lg transition-all text-center whitespace-nowrap ${
                tab === t.id ? 'bg-primary text-white shadow-xs' : 'text-text-muted hover:text-text-main hover:bg-surface-hover'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {onClose && (
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-text-muted hover:text-text-main hover:bg-surface-hover transition-colors shrink-0"
            title="Fold panel"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto custom-scrollbar flex flex-col">
        {/* ─── CONTACT TAB ────────────────────────────────────────── */}
        {tab === 'customer' && (
          <div className="flex flex-col flex-1">
            {/* Contact profile header card (no photo avatar, no lead badge, moved over) */}
            <div className="p-4 border-b border-border/40 bg-surface/40">
              <div className="min-w-0">
                <h3 className="text-[15px] font-bold text-text-main leading-tight truncate">{displayName}</h3>
                <p className="text-[12px] text-text-muted mt-0.5 truncate">
                  {formData.title || 'No Title'} {companyName ? `at ${companyName}` : ''}
                </p>
              </div>

              {/* Suppression / Do Not Contact — visible before anyone replies */}
              {contactId && dndEnabled && (
                <div className="mt-3 flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2" role="alert">
                  <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <p className="text-[12px] text-red-300 leading-snug">
                    <span className="font-bold">Do Not Contact is on.</span> 1:1 email to this customer is blocked until it is turned off on the contact record.
                  </p>
                </div>
              )}
              {contactId && suppression && (
                <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2" role="alert">
                  <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <p className="text-[12px] text-amber-300 leading-snug">
                    <span className="font-bold">Email suppressed</span> ({suppression.reason}). Campaigns and sequences will not email {suppression.email}.{' '}
                    <button type="button" onClick={() => navigate('/email-marketing/suppression')} className="underline underline-offset-2 font-semibold">View suppression list</button>
                  </p>
                </div>
              )}

              {/* Contextual actions */}
              {contactId ? (
                <div className="mt-3 pt-3 border-t border-border/30 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => navigate(`/crm/contacts/${contactId}`)}
                      className="col-span-2 py-1.5 px-3 text-[12px] font-semibold text-text-main bg-primary/20 hover:bg-primary/30 border border-primary/40 rounded-lg flex items-center justify-center gap-1.5 transition-colors shadow-xs"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Open customer
                    </button>
                    <button
                      onClick={() => { setTaskFormSignal(n => n + 1); setTab('tasks'); }}
                      className="py-1.5 px-2 text-[12px] font-semibold text-text-main bg-surface-hover border border-border rounded-lg hover:border-primary/50 transition-colors"
                    >
                      Create task
                    </button>
                    <button
                      onClick={() => { setDealFormSignal(n => n + 1); setTab('deals'); }}
                      className="py-1.5 px-2 text-[12px] font-semibold text-text-main bg-surface-hover border border-border rounded-lg hover:border-primary/50 transition-colors"
                    >
                      Create opportunity
                    </button>
                    <button
                      onClick={() => setTab('notes')}
                      className="py-1.5 px-2 text-[12px] font-semibold text-text-main bg-surface-hover border border-border rounded-lg hover:border-primary/50 transition-colors"
                    >
                      Add note
                    </button>
                    <button
                      onClick={() => setTab('appointments')}
                      className="py-1.5 px-2 text-[12px] font-semibold text-text-main bg-surface-hover border border-border rounded-lg hover:border-primary/50 transition-colors"
                    >
                      Appointments
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-[12px] font-semibold text-text-muted shrink-0" htmlFor="thread-assign">Assign</label>
                    <select
                      id="thread-assign"
                      value={assignedUserId ?? ''}
                      onChange={e => {
                        const v = e.target.value || null;
                        if (onAssign) onAssign(v);
                        else if (conv) patchConv.mutate({ assignedUserId: v });
                      }}
                      className="flex-1 min-w-0 bg-surface-hover border border-border rounded-lg px-2 py-1.5 text-[12px] text-text-main focus:outline-none focus:border-primary"
                    >
                      <option value="">Unassigned</option>
                      {members.map(m => (
                        <option key={m.userId} value={m.userId}>{m.displayName}</option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={() => linkContact.mutate(null)}
                    disabled={linkContact.isPending}
                    className="text-[11px] font-semibold text-text-muted hover:text-red-400 transition-colors disabled:opacity-50"
                  >
                    Unlink customer from this thread
                  </button>
                </div>
              ) : (
                <div className="mt-3 pt-3 border-t border-border/30 space-y-3">
                  <p className="text-[12px] text-text-muted leading-snug">
                    No customer linked to this thread yet. Link an existing contact, or create one, to see their timeline, deals, tasks, and appointments here.
                  </p>
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-text-muted uppercase tracking-wider flex items-center gap-1">
                      <Link2 className="w-3 h-3" /> Link existing contact
                    </label>
                    <input
                      value={linkSearch}
                      onChange={e => setLinkSearch(e.target.value)}
                      placeholder="Search contacts by name or email…"
                      className="w-full bg-surface-hover border border-border text-text-main text-[12px] px-3 py-2 rounded-lg focus:outline-none focus:border-primary placeholder:text-text-muted"
                    />
                    {linkResults.length > 0 && (
                      <ul className="border border-border rounded-lg overflow-hidden divide-y divide-border/50">
                        {linkResults.map((c: any) => (
                          <li key={c.id}>
                            <button
                              type="button"
                              disabled={linkContact.isPending}
                              onClick={() => linkContact.mutate(c.id)}
                              className="w-full text-left px-3 py-2 text-[12px] text-text-main hover:bg-surface-hover transition-colors disabled:opacity-50"
                            >
                              <span className="font-semibold">{`${c.firstName || ''} ${c.lastName || ''}`.trim() || c.email || c.id}</span>
                              {c.email && <span className="text-text-muted"> · {c.email}</span>}
                              {c.dndEnabled && <span className="text-red-400 font-bold"> · Do Not Contact</span>}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    {linkSearch.trim().length >= 2 && linkResults.length === 0 && (
                      <p className="text-[11px] text-text-muted italic">No contacts match that search.</p>
                    )}
                  </div>
                  <div className="space-y-1.5 pt-2 border-t border-border/30">
                    <label className="text-[11px] font-bold text-text-muted uppercase tracking-wider flex items-center gap-1">
                      <UserPlus className="w-3 h-3" /> Or create a new contact
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        value={createForm.firstName}
                        onChange={e => setCreateForm({ ...createForm, firstName: e.target.value })}
                        placeholder="First name"
                        className="bg-surface-hover border border-border text-text-main text-[12px] px-3 py-2 rounded-lg focus:outline-none focus:border-primary placeholder:text-text-muted"
                      />
                      <input
                        value={createForm.lastName}
                        onChange={e => setCreateForm({ ...createForm, lastName: e.target.value })}
                        placeholder="Last name"
                        className="bg-surface-hover border border-border text-text-main text-[12px] px-3 py-2 rounded-lg focus:outline-none focus:border-primary placeholder:text-text-muted"
                      />
                    </div>
                    <input
                      type="email"
                      value={createForm.email}
                      onChange={e => setCreateForm({ ...createForm, email: e.target.value })}
                      placeholder="name@example.com"
                      className="w-full bg-surface-hover border border-border text-text-main text-[12px] px-3 py-2 rounded-lg focus:outline-none focus:border-primary placeholder:text-text-muted"
                    />
                    <button
                      type="button"
                      disabled={createAndLink.isPending || (!createForm.firstName.trim() && !createForm.email.trim())}
                      onClick={() => createAndLink.mutate()}
                      className="w-full py-2 bg-primary hover:bg-primary-hover disabled:opacity-50 text-white text-[12px] font-bold rounded-lg transition-colors flex items-center justify-center gap-1.5"
                    >
                      {createAndLink.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
                      Create contact and link thread
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-[12px] font-semibold text-text-muted shrink-0" htmlFor="thread-assign-unlinked">Assign</label>
                    <select
                      id="thread-assign-unlinked"
                      value={assignedUserId ?? ''}
                      onChange={e => {
                        const v = e.target.value || null;
                        if (onAssign) onAssign(v);
                        else if (conv) patchConv.mutate({ assignedUserId: v });
                      }}
                      className="flex-1 min-w-0 bg-surface-hover border border-border rounded-lg px-2 py-1.5 text-[12px] text-text-main focus:outline-none focus:border-primary"
                    >
                      <option value="">Unassigned</option>
                      {members.map(m => (
                        <option key={m.userId} value={m.userId}>{m.displayName}</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* CRM Contact Form — linked customer only; unlinked threads
                get the create/link identity block above instead. */}
            {contactId && (<>
            <form onSubmit={handleSaveContactForm} className="p-4 space-y-5">
              {/* Contact Details Fields */}
              <div className="space-y-3">
                <span className="text-[13px] font-bold text-text-main">
                  Contact Details
                </span>

                {[
                  { label: 'First Name', key: 'firstName', value: formData.firstName, type: 'text', placeholder: 'First name' },
                  { label: 'Last Name', key: 'lastName', value: formData.lastName, type: 'text', placeholder: 'Last name' },
                  { label: 'Email', key: 'email', value: formData.email, type: 'email', placeholder: 'name@example.com' },
                  { label: 'Phone', key: 'phone', value: formData.phone, type: 'text', placeholder: '+1 (555) 000-0000' },
                  { label: 'Date of Birth', key: 'dateOfBirth', value: formData.dateOfBirth, type: 'date', placeholder: '' },
                  { label: 'Contact Source', key: 'source', value: formData.source, type: 'text', placeholder: 'Website, referral...' },
                  { label: 'Contact Type', key: 'status', value: formData.status, type: 'text', placeholder: 'Lead' },
                ].map((field) => (
                  <div key={field.key} className="space-y-1">
                    <label className="text-[11px] font-semibold text-text-muted">{field.label}</label>
                    <input
                      type={field.type}
                      value={field.value}
                      placeholder={field.placeholder}
                      onChange={e => setFormData({ ...formData, [field.key]: e.target.value })}
                      className="w-full bg-surface-hover border border-border text-text-main text-[12px] px-3 py-2 rounded-lg focus:outline-none focus:border-primary transition-colors placeholder:text-text-muted"
                    />
                  </div>
                ))}
              </div>

              {/* Advanced Details Fields */}
              <div className="space-y-3 pt-3 border-t border-border/40">
                <span className="text-[13px] font-bold text-text-main">
                  Advanced Details
                </span>

                {[
                  { label: 'Business Name', key: 'businessName', value: formData.businessName, placeholder: 'Company name' },
                  { label: 'Job Title', key: 'title', value: formData.title, placeholder: 'Executive, Owner...' },
                  { label: 'Website', key: 'website', value: formData.website, placeholder: 'https://example.com' },
                  { label: 'Location', key: 'location', value: formData.location, placeholder: 'City, State' },
                ].map((field) => (
                  <div key={field.key} className="space-y-1">
                    <label className="text-[11px] font-semibold text-text-muted">{field.label}</label>
                    <input
                      type="text"
                      value={field.value}
                      placeholder={field.placeholder}
                      onChange={e => setFormData({ ...formData, [field.key]: e.target.value })}
                      className="w-full bg-surface-hover border border-border text-text-main text-[12px] px-3 py-2 rounded-lg focus:outline-none focus:border-primary transition-colors placeholder:text-text-muted"
                    />
                  </div>
                ))}
              </div>

              {contactId && (
                <button
                  type="submit"
                  disabled={updateCrmContact.isPending}
                  className="w-full py-2 bg-primary hover:bg-primary-hover text-white text-[12px] font-bold rounded-lg transition-colors flex items-center justify-center gap-1.5 shadow-xs"
                >
                  {updateCrmContact.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  Save Contact Information
                </button>
              )}
            </form>

            {/* Tags & Labels Accordion */}
            <Accordion title="Tags & Labels" defaultOpen>
              <div className="flex flex-wrap gap-1.5 mb-2.5">
                {contactTags.map(tag => (
                  <span
                    key={tag}
                    className="flex items-center gap-1 text-[11px] px-2 py-0.5 bg-surface text-text-main rounded-md border border-border font-semibold shadow-xs"
                  >
                    {tag}
                    <button
                      onClick={() => removeTag(tag)}
                      className="text-text-muted hover:text-red-400 transition-colors ml-0.5"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
                {contactTags.length === 0 && !isAddingTag && (
                  <p className="text-[11px] text-text-muted italic">No tags assigned</p>
                )}
              </div>

              {isAddingTag ? (
                <div className="space-y-2">
                  <div className="flex gap-1.5">
                    <input
                      value={tagInput}
                      onChange={e => setTagInput(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') addTag(tagInput); }}
                      placeholder="Type tag & press enter…"
                      autoFocus
                      className="flex-1 bg-surface-hover border border-primary text-text-main text-[12px] px-2.5 py-1 rounded-lg focus:outline-none"
                    />
                    <button
                      onClick={() => addTag(tagInput)}
                      className="px-2.5 py-1 bg-primary text-white rounded-lg text-[11px] font-semibold"
                    >
                      Add
                    </button>
                    <button
                      onClick={() => { setTagInput(''); setIsAddingTag(false); }}
                      className="p-1 text-text-muted hover:text-text-main"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {/* Preset quick workspace tags */}
                  {workspaceTags.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {workspaceTags.filter(t => !contactTags.includes(t)).slice(0, 6).map(t => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => addTag(t)}
                          className="text-[10px] bg-surface-hover hover:bg-surface border border-border text-text-muted hover:text-text-main px-1.5 py-0.5 rounded transition-colors"
                        >
                          + {t}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsAddingTag(true)}
                  className="text-[12px] font-semibold text-white hover:text-white/80 transition-colors flex items-center gap-1"
                >
                  + Add Tag
                </button>
              )}
            </Accordion>

            </>)}
          </div>
        )}

        {/* ─── CONTEXT TABS: existing contact-record components ──── */}
        {(tab === 'timeline' || tab === 'deals' || tab === 'tasks' || tab === 'appointments') && (
          <div className="p-4 flex flex-col flex-1">
            {!contactId ? (
              <div className="p-6 text-center text-text-muted text-[12px] bg-surface/30 rounded-xl border border-border/40 space-y-2">
                <p>No customer linked to this thread yet.</p>
                <button type="button" onClick={() => setTab('customer')} className="text-primary font-bold hover:underline">
                  Link or create a customer
                </button>
              </div>
            ) : tab === 'timeline' ? (
              <CrmTimeline endpoint={`/api/crm/contacts/${contactId}/timeline`} queryKey={['contact', contactId]} />
            ) : tab === 'deals' ? (
              <ContactDealsTab key={`deals-${dealFormSignal}`} contactId={contactId} compact autoOpenCreate={dealFormSignal > 0} />
            ) : tab === 'tasks' ? (
              <ContactTasksTab key={`tasks-${taskFormSignal}`} contactId={contactId} compact autoOpenForm={taskFormSignal > 0} />
            ) : (
              <ContactAppointmentsTab contactId={contactId} compact />
            )}
          </div>
        )}

        {/* ─── NOTES TAB ─────────────────────────────────────────── */}
        {tab === 'notes' && (
          <div className="p-4 flex flex-col flex-1">
            {/* Create Internal Note Form */}
            <div className="p-3.5 bg-surface/80 border border-border/70 rounded-xl space-y-3 shadow-xs">
              <span className="text-[12px] font-bold text-white block">
                Write an internal note or account comment
              </span>
              <textarea
                value={newInternalNote}
                onChange={e => setNewInternalNote(e.target.value)}
                placeholder="Write an internal note or account comment…"
                rows={3}
                className="w-full bg-surface-hover/80 border border-border/80 rounded-lg p-3 text-[12px] text-white placeholder:text-text-muted focus:outline-none focus:border-white/40 resize-none transition-colors"
              />
              <div className="flex justify-between items-center pt-1">
                <span className="text-[10px] text-text-muted italic">{contactId ? 'Visible to team' : 'Link a customer first to save notes'}</span>
                <button
                  onClick={() => {
                    if (newInternalNote.trim()) {
                      addInternalNote.mutate(newInternalNote.trim());
                    }
                  }}
                  disabled={!newInternalNote.trim() || addInternalNote.isPending || !contactId}
                  className="px-3 py-1.5 bg-primary hover:bg-primary-hover disabled:opacity-40 text-white rounded-lg text-[12px] font-bold flex items-center gap-1.5 shadow-xs transition-colors"
                >
                  {addInternalNote.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  Save Note
                </button>
              </div>
            </div>

            {/* Events / Notes List with generous spacing */}
            <div className="mt-6 space-y-3.5 flex-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-white/70 block px-0.5">
                Activity &amp; Notes History
              </span>

              {eventsLoading && (
                <div className="p-6 text-center text-text-muted text-xs flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-primary" /> Loading notes…
                </div>
              )}

              {!eventsLoading && events.length === 0 && (
                <div className="p-6 text-center text-text-muted text-[12px] italic bg-surface/30 rounded-xl border border-border/40">
                  No internal notes logged for this contact yet.
                </div>
              )}

              {events.map((ev: any) => (
                <div key={ev.id} className="p-3.5 bg-surface border border-border/70 rounded-xl space-y-1.5 shadow-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-bold text-white">
                      {ev.title || 'Internal Note'}
                    </span>
                    <span className="text-[10px] text-text-muted">
                      {ev.createdAt ? new Date(ev.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}
                    </span>
                  </div>
                  <div
                    className="text-[12px] text-white/90 whitespace-pre-wrap leading-relaxed pt-0.5"
                    dangerouslySetInnerHTML={{ __html: ev.content }}
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ─── AI ASSISTANT CHAT TAB (Straight Chat Box) ──────────────── */}
        {tab === 'ai' && (
          <div className="flex flex-col flex-1 h-full min-h-0">

            {/* Chat Timeline */}
            <div className="flex-1 p-3 space-y-2.5 overflow-y-auto custom-scrollbar">
              {aiChatMessages.map(msg => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] px-3.5 py-2 rounded-2xl text-[12px] leading-relaxed shadow-xs ${
                      msg.role === 'user'
                        ? 'bg-white text-slate-900 font-medium rounded-tr-none'
                        : 'bg-white/10 border border-white/20 text-white rounded-tl-none'
                    }`}
                  >
                    {msg.text}
                  </div>
                  <span className="text-[9px] text-text-muted mt-0.5 px-1">
                    {msg.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              ))}

              {isAiGenerating && (
                <div className="flex items-center gap-2 p-2.5 bg-[#1e2029] border border-white/10 rounded-xl text-[11px] text-slate-300 w-fit">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                  Updating email composer...
                </div>
              )}
              <div ref={chatBottomRef} />
            </div>

            {/* Copilot Actions (from the agent branch: draft / summary / action items via /api/conversations/copilot) */}
            <div className="px-3 py-2 flex flex-wrap gap-1.5 border-t border-border/40 bg-surface/40 shrink-0">
              <button
                type="button"
                disabled={isCopilotLoading}
                onClick={() => handleCopilotAction('reply')}
                className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-primary/20 hover:bg-primary/30 text-white border border-primary/40 transition-colors disabled:opacity-50 flex items-center gap-1 shadow-xs cursor-pointer"
              >
                <Sparkles className="w-3 h-3 text-white" /> Generate Suggested Reply
              </button>
              <button
                type="button"
                disabled={isCopilotLoading}
                onClick={() => handleCopilotAction('summary')}
                className="px-2.5 py-1 text-[11px] font-medium rounded-md bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border border-white/10 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <FileText className="w-3 h-3" /> Summarize Conversation
              </button>
              <button
                type="button"
                disabled={isCopilotLoading}
                onClick={() => handleCopilotAction('action_items')}
                className="px-2.5 py-1 text-[11px] font-medium rounded-md bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border border-white/10 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <CheckSquare className="w-3 h-3" /> Extract Action Items
              </button>
            </div>
            {isCopilotLoading && (
              <div className="px-3 py-2 text-[11px] text-slate-300 flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" /> Thinking &amp; generating...
              </div>
            )}
            {copilotOutput && !isCopilotLoading && (
              <div className="mx-3 my-2 p-3 bg-surface border border-primary/30 rounded-xl space-y-2 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-primary flex items-center gap-1.5">
                    <Sparkles className="w-3 h-3" /> {copilotOutput.type}
                  </span>
                  <button
                    onClick={() => copyToClipboard(copilotOutput.content, 'Copilot suggestion')}
                    className="p-1 text-text-muted hover:text-text-main rounded transition-colors"
                    title="Copy text"
                  >
                    Copy
                  </button>
                </div>
                <p className="text-[12px] text-text-main whitespace-pre-wrap leading-relaxed">{copilotOutput.content}</p>
              </div>
            )}

            {/* Quick Prompt Chips */}
            <div className="px-3 py-2 flex flex-wrap gap-1.5 border-t border-border/40 bg-surface/40 shrink-0">
              <button
                type="button"
                disabled={isAiGenerating}
                onClick={() => handleSendAiPrompt("Draft a reply addressing the customer's latest message")}
                className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-primary/20 hover:bg-primary/30 text-white border border-primary/40 transition-colors disabled:opacity-50 flex items-center gap-1 shadow-xs cursor-pointer"
              >
                <Bot className="w-3 h-3 text-white" /> Draft Reply
              </button>
              <button
                type="button"
                disabled={isAiGenerating}
                onClick={() => handleSendAiPrompt("Keep the email response short, concise, and direct")}
                className="px-2.5 py-1 text-[11px] font-medium rounded-md bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border border-white/10 transition-colors disabled:opacity-50 cursor-pointer"
              >
                Make Concise
              </button>
              <button
                type="button"
                disabled={isAiGenerating}
                onClick={() => handleSendAiPrompt("Draft an invitation for a quick 15-minute onboarding walkthrough")}
                className="px-2.5 py-1 text-[11px] font-medium rounded-md bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border border-white/10 transition-colors disabled:opacity-50 cursor-pointer"
              >
                Propose Call
              </button>
            </div>

            {/* Chat Input Bar */}
            <div className="p-3 border-t border-border/40 bg-surface/80 shrink-0">
              <form
                onSubmit={e => {
                  e.preventDefault();
                  handleSendAiPrompt(aiInput);
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={aiInput}
                  onChange={e => setAiInput(e.target.value)}
                  placeholder="Ask AI Assistant to adjust email…"
                  disabled={isAiGenerating}
                  className="flex-1 bg-white/10 border border-white/20 text-white placeholder:text-white/40 text-[12px] px-3.5 py-2 rounded-lg focus:outline-none focus:border-white focus:bg-white/15 transition-colors"
                />
                <button
                  type="submit"
                  disabled={!aiInput.trim() || isAiGenerating}
                  className="p-2 bg-primary hover:bg-primary-hover disabled:opacity-40 text-white rounded-lg transition-colors shadow-xs"
                  title="Send to AI Assistant"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
