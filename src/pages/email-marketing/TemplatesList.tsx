/**
 * Email Templates Suite — Email Marketing Module
 *
 * Full layout and design matching the Campaigns section 1-to-1:
 * HeaderPortal integration, frosted glass backdrop, permanent bordered table headers,
 * theme filter pills, and modern modal composer.
 */

import { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient, extractApiError } from '../../lib/apiClient';
import { useToast } from '../../components/ui/Toast';
import { PageFrame } from '../../components/shared/PageFrame';
import { Button } from '../../components/shared/Button';
import { DataTable } from '../../components/shared/DataTable';
import { SearchInput, TextField, TextAreaField } from '../../components/shared/fields';
import { EmptyState, Tag } from '../../components/shared/panels';
import { Plus, Trash2, Loader2, X, Edit3, Send, AlertCircle } from 'lucide-react';

const STARTER_TEMPLATES = [
  // Service-business starters (Phase 6): plain, text-first, honest
  // placeholders. "Use" installs an editable workspace copy — nothing
  // sends until you review it and send a campaign yourself.
  {
    id: 'starter-service-new-lead',
    name: 'New Lead Reply',
    subject: 'Thanks for reaching out, {{contact.first_name | fallback:"there"}} — here is what happens next',
    category: 'Service business',
    description: 'First reply to a new inquiry: confirm, set expectations, offer a booking link.',
    html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #1f2937;">
  <p>Hi {{contact.first_name | fallback:"there"}},</p>
  <p>Thanks for contacting [Your business name]. We got your message and will get back to you within [one business day].</p>
  <p>If it is easier, you can book a time that suits you here: [paste your Stone AIO booking link]</p>
  <p>Anything urgent? Just reply to this email.</p>
  <p>— [Your name], [Your business name]</p>
</div>`,
  },
  {
    id: 'starter-service-quote-follow-up',
    name: 'Quote Follow-Up',
    subject: 'Your quote from [Your business name] — any questions?',
    category: 'Service business',
    description: 'Polite nudge after a quote goes quiet, with a clear next step.',
    html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #1f2937;">
  <p>Hi {{contact.first_name | fallback:"there"}},</p>
  <p>Just checking in on the quote we sent for [the job]. Happy to walk through it, adjust the scope, or split it into phases if that helps.</p>
  <p>Want us to hold a slot? Reply here or book a quick call: [paste your Stone AIO booking link]</p>
  <p>— [Your name], [Your business name]</p>
</div>`,
  },
  {
    id: 'starter-service-appointment-reminder',
    name: 'Appointment Reminder',
    subject: 'Reminder: your appointment with [Your business name]',
    category: 'Service business',
    description: 'Day-before reminder that cuts no-shows; edit the details before sending.',
    html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #1f2937;">
  <p>Hi {{contact.first_name | fallback:"there"}},</p>
  <p>A quick reminder about your appointment with [Your business name] on [date] at [time].</p>
  <p>Need to move it? Reply to this email and we will find another time — no problem at all.</p>
  <p>See you then,<br/>— [Your name], [Your business name]</p>
</div>`,
  },
  {
    id: 'starter-service-review-request',
    name: 'Review Request',
    subject: 'How did we do, {{contact.first_name | fallback:"there"}}?',
    category: 'Service business',
    description: 'Ask a happy customer for a review right after the job, with your real review link.',
    html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #1f2937;">
  <p>Hi {{contact.first_name | fallback:"there"}},</p>
  <p>Thanks for choosing [Your business name] for [the job]. If we did a good job, a short review helps other local customers find us:</p>
  <p><a href="[paste your Google review link]">Leave a review</a></p>
  <p>And if anything was not right, reply here first — we will make it right.</p>
  <p>— [Your name], [Your business name]</p>
</div>`,
  },
  {
    id: 'starter-service-win-back',
    name: 'Win Back Old Customers',
    subject: 'It has been a while, {{contact.first_name | fallback:"there"}}',
    category: 'Service business',
    description: 'Reactivation note for past customers, with an honest offer placeholder.',
    html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #1f2937;">
  <p>Hi {{contact.first_name | fallback:"there"}},</p>
  <p>It has been a while since we last helped you at [Your business name]. If [the service] is due again, we would love to take care of it.</p>
  <p>[Optional: your returning-customer offer, e.g. 10% off your next visit through the end of the month.]</p>
  <p>Book here: [paste your Stone AIO booking link] — or just reply.</p>
  <p>— [Your name], [Your business name]</p>
</div>`,
  },
  {
    id: 'starter-welcome',
    name: 'Welcome New Customer',
    subject: 'Welcome to [Your business name], {{contact.first_name | fallback:"there"}}',
    category: 'Onboarding',
    description: 'Warm greeting for a new customer, with your real next steps and links.',
    html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #1f2937;">
  <p>Hi {{contact.first_name | fallback:"there"}},</p>
  <p>Welcome to [Your business name] — thanks for choosing us for [the service].</p>
  <p>Here is what happens next:</p>
  <ol>
    <li>[Step one, e.g. We will confirm your appointment by text or email.]</li>
    <li>[Step two, e.g. We will let you know when we are on the way.]</li>
    <li>[Step three, e.g. After the job, we will check in to make sure everything is right.]</li>
  </ol>
  <p>Need to book or reschedule? [paste your Stone AIO booking link]</p>
  <p>Questions? Just reply to this email.</p>
  <p>— [Your name], [Your business name]</p>
</div>`,
  },
  {
    id: 'starter-offer',
    name: 'Special Offer (Your Real Offer)',
    subject: 'A little something from [Your business name], {{contact.first_name | fallback:"there"}}',
    category: 'Promotional',
    description: 'Announce an offer you are actually running — fill in the real terms before sending.',
    html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #1f2937;">
  <p>Hi {{contact.first_name | fallback:"there"}},</p>
  <p>[Your offer, in your own words — e.g. 10% off your next visit through the end of the month. Only send this if the offer is real.]</p>
  <p>[How to claim it — e.g. Mention this email when you book, or use code [YOUR CODE] if you have one.]</p>
  <p>Book here: [paste your Stone AIO booking link] — or just reply.</p>
  <p>[Offer terms and end date, if any.]</p>
  <p>— [Your name], [Your business name]</p>
</div>`,
  },
  {
    id: 'starter-announcement',
    name: 'Announcement / What Is New',
    subject: 'News from [Your business name]',
    category: 'Announcement',
    description: 'Tell customers about a real change: new service, new hours, new location.',
    html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #1f2937;">
  <p>Hi {{contact.first_name | fallback:"there"}},</p>
  <p>[Your news — e.g. We are now offering [new service], or our hours are changing to [new hours] starting [date].]</p>
  <p>[What it means for customers, in one or two plain sentences.]</p>
  <p>Questions, or want to book? Reply here or use our booking link: [paste your Stone AIO booking link]</p>
  <p>Thanks for being a customer.</p>
  <p>— [Your name], [Your business name]</p>
</div>`,
  },
  ...[
    ['starter-restaurant-menu','New Menu / Seasonal Special','Restaurant & café','What is new at [Your business name]','Tell regulars about a real menu change or seasonal special.','[Your news — e.g. Our spring menu starts Friday, with [dish] back for the season.]'],
    ['starter-retail-new-arrivals','New Arrivals','Retail & shop','New in at [Your business name]','Announce new stock without inventing a sale.','[What arrived — e.g. New [product range] just landed, in store and online.]'],
    ['starter-salon-rebook','Time to Rebook','Salon, spa & fitness','Ready for your next visit, {{contact.first_name | fallback:"there"}}?','Gentle rebooking nudge for salons, spas, and studios.','[It has been a while since your last [service] — want us to hold a spot this week?]'],
    ['starter-realestate-listing','New Listing / Open House','Real estate','Just listed: [address or area]','Share a real listing or open house with your list.','[The listing — e.g. 3-bed in [area], open house [day] [time]. Reply for details.]'],
    ['starter-professional-update','Client Update','Professional services','An update from [Your business name]','Plain, professional update for law, accounting, and consulting clients.','[Your update — e.g. What the [change] means for you, in plain words.]'],
    ['starter-nonprofit-appeal','Supporter Update & Appeal','Nonprofit','Thank you — and what your support did','Report real impact first, then ask. No invented numbers.','[What supporters made possible — use your real numbers, or describe it without numbers.]'],
    ['starter-newsletter','Monthly Newsletter','Newsletter','[Month] at [Your business name]','Simple monthly update: news, one useful tip, one next step.','[Your main news this month, in two or three short paragraphs.]'],
    ['starter-event-invite','Event Invite','Events & venue','You are invited: [event name]','Invite customers to a real event with date, place, and RSVP.','[The event — what, when, where, and how to RSVP.]'],
  ].map(([id,name,category,subject,description,line]) => ({
    id, name, category, subject, description,
    html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #1f2937;">\n  <p>Hi {{contact.first_name | fallback:"there"}},</p>\n  <p>${line}</p>\n  <p>Questions? Just reply to this email.</p>\n  <p>— [Your name], [Your business name]</p>\n</div>`,
  })),
];

export default function TemplatesList() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<'ALL' | 'CUSTOM' | 'STARTERS'>('ALL');
  const [editingTemplate, setEditingTemplate] = useState<any | null>(null);
  const [editorTab, setEditorTab] = useState<'edit' | 'preview'>('edit');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const extractApiError = (err: any) => err?.response?.data?.error || err?.message || 'An error occurred';

  // Fetch custom templates from database
  const { data: dbTemplates = [], isLoading, error } = useQuery({
    queryKey: ['email-marketing', 'templates'],
    queryFn: () => apiClient.get('/email-marketing/templates').then(r => r.data),
    staleTime: 10_000,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiClient.delete(`/email-marketing/templates/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['email-marketing', 'templates'] });
      toast('success', 'Template Deleted', 'The template has been removed.');
    },
  });

  const saveTemplateMutation = useMutation({
    mutationFn: async (templateData: any) => {
      const payload = {
        name: templateData.name || 'Untitled Template',
        blockJson: {
          ...(templateData.blockJson || {}),
          subject: templateData.subject || '',
          html: templateData.html || '',
        },
      };

      if (templateData.id && !templateData.id.startsWith('starter-')) {
        return apiClient.patch(`/email-marketing/templates/${templateData.id}`, payload).then(r => r.data);
      }
      return apiClient.post('/email-marketing/templates', payload).then(r => r.data);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['email-marketing', 'templates'] });
      toast('success', 'Template Saved', 'Template saved successfully.');
      setEditingTemplate(null);
    },
    onError: (err: any) => {
      setErrorMsg(extractApiError(err));
    },
  });

  const handleUseTemplate = async (template: any) => {
    try {
      let templateId = template.id;
      if (template.id.startsWith('starter-')) {
        const saved = await saveTemplateMutation.mutateAsync({
          name: template.name.replace(/^[^\w]+/, '').trim(),
          subject: template.subject,
          html: template.html,
        });
        templateId = saved.id || saved.templateId;
      }
      navigate(`/email-marketing/campaigns/new?templateId=${templateId}`);
    } catch (err: any) {
      toast('error', 'Failed to use template', extractApiError(err));
    }
  };

  const openNewTemplateModal = () => {
    setEditingTemplate({
      id: '',
      name: 'New Custom Template',
      subject: 'Special Message for {{contact.first_name | fallback:"there"}}',
      html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px;">\n  <h2>Hello {{contact.first_name | fallback:"there"}},</h2>\n  <p>Write your email content here…</p>\n</div>`,
    });
    setEditorTab('edit');
    setErrorMsg('');
  };

  const openEditModal = (t: any) => {
    const bj = t.blockJson as any;
    let htmlContent = '';
    let subjectLine = '';

    if (typeof bj === 'string') {
      htmlContent = bj;
    } else if (bj?.html) {
      htmlContent = bj.html;
      subjectLine = bj.subject || '';
    } else if (bj?.body) {
      htmlContent = bj.body;
    }

    setEditingTemplate({
      id: t.id,
      name: t.name,
      subject: subjectLine || t.subject || '',
      html: htmlContent || t.html || '',
    });
    setEditorTab('edit');
    setErrorMsg('');
  };

  // Unified template rows
  const allTemplates = useMemo(() => {
    const customRows = dbTemplates.map((t: any) => ({
      id: t.id,
      name: t.name,
      subject: (t.blockJson as any)?.subject || '',
      category: 'Workspace',
      description: '',
      html: (t.blockJson as any)?.html || (t.blockJson as any)?.body || '',
      isStarter: false,
      updatedAt: t.updatedAt,
      raw: t,
    }));

    const starterRows = STARTER_TEMPLATES.map((st: any) => ({
      id: st.id,
      name: st.name,
      subject: st.subject,
      category: st.category || 'Gallery',
      description: st.description || '',
      html: st.html || '',
      isStarter: true,
      updatedAt: null,
      raw: st,
    }));

    return [...customRows, ...starterRows];
  }, [dbTemplates]);

  // Filtered rows by search & tab pill
  const processedTemplates = useMemo(() => {
    return allTemplates.filter(item => {
      if (activeFilter === 'CUSTOM' && item.isStarter) return false;
      if (activeFilter === 'STARTERS' && !item.isStarter) return false;
      if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          item.name.toLowerCase().includes(q) ||
          item.subject.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [allTemplates, activeFilter, categoryFilter, searchQuery]);

  return (
    <PageFrame
      tabs={[
        { id: 'ALL', label: `All (${allTemplates.length})` },
        { id: 'STARTERS', label: `Starters (${STARTER_TEMPLATES.length})` },
        { id: 'CUSTOM', label: `Yours (${dbTemplates.length})` },
      ]}
      activeTab={activeFilter}
      onTabChange={(id) => setActiveFilter(id as typeof activeFilter)}
      count={`${processedTemplates.length} templates`}
      search={<SearchInput value={searchQuery} onChange={setSearchQuery} placeholder="Search templates" className="w-36 sm:w-52" />}
      mainAction={<Button variant="primary" icon={<Plus className="w-4 h-4" aria-hidden />} onClick={openNewTemplateModal}>Create template</Button>}
      menuGroups={[
        { label: 'View', items: [
          { id: 'grid', label: 'Gallery', checked: viewMode === 'grid', onSelect: () => setViewMode('grid') },
          { id: 'table', label: 'List', checked: viewMode === 'table', onSelect: () => setViewMode('table') },
        ]},
        { label: 'Filter and sort', items: [
          { id: 'cat-all', label: 'All categories', checked: categoryFilter === 'ALL', onSelect: () => setCategoryFilter('ALL') },
          ...[...new Set(allTemplates.map((t) => t.category))].map((c) => ({ id: `cat-${c}`, label: c, checked: categoryFilter === c, onSelect: () => setCategoryFilter(c) })),
        ]},
      ]}
    >
      {/* Error state */}
      {error && (
        <div className="mx-6 mt-6 p-4 rounded-xl bg-[var(--ds-danger-bg)] border border-transparent text-[var(--ds-danger)] flex items-center gap-3 text-body">
          <AlertCircle className="w-5 h-5 shrink-0" />
          Failed to load templates. Please refresh or try again.
        </div>
      )}

      {/* Content */}
      {!isLoading && !error && (
        <div className="flex-1 overflow-auto w-full min-h-0">
          {processedTemplates.length === 0 ? (
            <EmptyState title="No templates match" description="Try a different search or category." />
          ) : viewMode === 'grid' ? (
            /* ── GRID CARD GALLERY ── */
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 p-4">
              {processedTemplates.map(tpl => (
                <div
                  key={tpl.id}
                  className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] p-5 hover:border-[var(--text-muted)] transition-all group flex flex-col justify-between"
                >
                  <div>
                    {/* Header */}
                    <div className="flex items-start justify-between gap-3 mb-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="min-w-0">
                          <h4
                            className="text-sm font-semibold text-text-main truncate  transition-colors"
                            title={tpl.name}
                          >
                            {tpl.name}
                          </h4>
                          <span className="text-caption text-text-muted font-medium block">
                            {tpl.category}
                          </span>
                        </div>
                      </div>

                      <Tag>{tpl.isStarter ? 'Starter' : 'Yours'}</Tag>
                    </div>

                    {/* Picture preview: the actual email, scaled down */}
                    <div className="mb-4 h-40 overflow-hidden rounded-[var(--radius-panel)] border border-[var(--border)] bg-white" aria-hidden>
                      <iframe title="" sandbox="" srcDoc={tpl.html || '<p style="font-family:Arial;padding:16px;color:#555">No content yet</p>'}
                        className="w-[200%] h-[200%] origin-top-left scale-50 border-0 pointer-events-none" />
                    </div>
                    <div className="mb-3 flex items-center gap-2 flex-wrap"><Tag>{tpl.category}</Tag></div>
                    {/* Subject */}
                    <div className="bg-bg/60 border border-[var(--border)] rounded-xl p-3 mb-4 text-xs">
                      <span className="text-caption font-semibold text-text-muted uppercase tracking-wider block mb-1">
                        Default Subject
                      </span>
                      <p className="text-text-main font-medium truncate" title={tpl.subject || '(No default subject)'}>
                        {tpl.subject || '(No default subject)'}
                      </p>
                    </div>

                    {/* Miniature Body Snapshot */}
                    {tpl.description && (
                      <p className="text-xs text-text-muted leading-relaxed line-clamp-2 mb-4">
                        {tpl.description}
                      </p>
                    )}
                  </div>

                  {/* Action Buttons */}
                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--border)]">
                    <Button
                      onClick={() => openEditModal(tpl.raw)}
                      className="flex-1 py-1.5 px-3 rounded-lg border border-[var(--border)] bg-surface-hover hover:bg-surface text-text-main text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
                    >
                      <Edit3 className="w-3 h-3" /> Customize
                    </Button>

                    <Button
                      onClick={() => handleUseTemplate(tpl.raw)}
                      className="flex-1 py-1.5 px-3 rounded-lg bg-[var(--ds-button-bg)] hover:bg-[var(--ds-button-hover)] text-[var(--ds-button-text)] text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
                    >
                      <Send className="w-3 h-3" /> Use in Campaign
                    </Button>

                    {!tpl.isStarter && (
                      <Button
                        onClick={() => deleteMutation.mutate(tpl.id)}
                        className="p-1.5 text-text-muted hover:text-[var(--ds-danger)] hover:bg-[var(--ds-danger-bg)] rounded-lg transition-colors"
                        title="Delete Template"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            /* ── TABLE VIEW ── */
            <div className="bg-transparent border-t border-[var(--border)] flex flex-col">
              <table className="w-full text-left">
                <thead className="sticky top-0 z-10 bg-[var(--sidebar-bg)] text-[var(--sidebar-text-muted)]">
                  <tr>
                    <th className="w-12 p-3 text-center">
                      <span className="w-4 h-4 border border-border bg-bg rounded flex items-center justify-center text-text-muted text-caption font-semibold">
                        #
                      </span>
                    </th>
                    <th className="p-3 text-body font-semibold whitespace-nowrap text-text-muted">
                      Template name
                    </th>
                    <th className="p-3 text-body font-semibold whitespace-nowrap text-text-muted">
                      Default subject line
                    </th>
                    <th className="p-3 text-body font-semibold whitespace-nowrap text-text-muted">
                      Category / Source
                    </th>
                    <th className="p-3 text-body font-semibold whitespace-nowrap text-text-muted">
                      Last updated
                    </th>
                    <th className="p-3 text-body font-semibold whitespace-nowrap text-text-muted text-right">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {processedTemplates.map((tpl, idx) => (
                    <tr 
                      key={tpl.id}
                      className="border-b border-[var(--border)] transition-colors cursor-pointer hover:bg-[var(--surface-hover)]"
                      onClick={() => openEditModal(tpl.raw)}
                    >
                      <td className="p-3 text-center text-caption font-medium text-text-muted opacity-60">
                        {idx + 1}
                      </td>

                      {/* Template Name */}
                      <td className="p-3">
                        <div className="flex items-center gap-3">
                          <span className="text-body font-medium transition-colors text-text-main truncate hover:underline">
                            {tpl.name}
                          </span>
                        </div>
                      </td>

                      {/* Default Subject Line */}
                      <td className="p-3">
                        <span className="text-body font-medium text-text-muted truncate max-w-[280px] block">
                          {tpl.subject || '(No default subject)'}
                        </span>
                      </td>

                      {/* Category / Source Badge */}
                      <td className="p-3">
                        <Tag>{tpl.category}</Tag>
                      </td>

                      {/* Last Updated */}
                      <td className="p-3 text-caption font-medium whitespace-nowrap text-text-muted opacity-60">
                        {tpl.updatedAt ? new Date(tpl.updatedAt).toLocaleDateString() : 'Starter Kit'}
                      </td>

                      {/* Actions */}
                      <td className="p-3 text-right">
                        <div className="flex items-center justify-end gap-2" onClick={e => e.stopPropagation()}>
                          <Button
                            onClick={() => openEditModal(tpl.raw)}
                            className="flex items-center gap-1 px-2.5 py-1 border border-border bg-surface-hover hover:bg-surface text-text-main rounded-[6px] text-caption font-semibold transition-all"
                          >
                            <Edit3 className="w-3 h-3" /> Customize
                          </Button>

                          <Button
                            onClick={() => handleUseTemplate(tpl.raw)}
                            className="flex items-center gap-1 px-3 py-1 bg-[var(--ds-button-bg)] hover:bg-[var(--ds-button-hover)] text-[var(--ds-button-text)] rounded-[6px] text-caption font-semibold transition-all"
                          >
                            <Send className="w-3 h-3" /> Use Template
                          </Button>

                          {!tpl.isStarter && (
                            <Button
                              onClick={() => deleteMutation.mutate(tpl.id)}
                              className="p-1 text-text-muted hover:text-[var(--ds-danger)] hover:bg-[var(--ds-danger-bg)] rounded-[6px] transition-colors"
                              title="Delete Template"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Template editor */}
      {editingTemplate && (
        <div className="fixed inset-0 bg-[var(--ds-overlay)] z-50 flex items-center justify-center p-4">
          <div className="bg-surface border border-[var(--border)] rounded-[var(--radius-panel)] w-full max-w-3xl h-[85vh] flex flex-col overflow-hidden relative">
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border)] bg-[var(--surface-hover)] shrink-0">
              <div className="flex items-center gap-3">
                
                <TextField
                  value={editingTemplate.name}
                  onChange={e => setEditingTemplate({ ...editingTemplate, name: e.target.value })}
                  placeholder="Template Name"
                  className="bg-transparent font-semibold text-text-main text-base border-b border-transparent hover:border-[var(--border)] focus:border-[var(--text-muted)] outline-none px-1 py-0.5"
                />
              </div>

              <div className="flex items-center gap-3">
                {/* Editor View Switcher */}
                <div className="flex items-center gap-1 bg-surface-hover p-1 rounded-xl border border-[var(--border)] text-xs shadow-inner">
                  <Button
                    onClick={() => setEditorTab('edit')}
                    className={`px-3 py-1 rounded-[6px] font-semibold text-caption transition-all ${
                      editorTab === 'edit' ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)]' : 'text-text-muted hover:text-text-main'
                    }`}
                  >
                    Edit HTML
                  </Button>
                  <Button
                    onClick={() => setEditorTab('preview')}
                    className={`px-3 py-1 rounded-[6px] font-semibold text-caption transition-all ${
                      editorTab === 'preview' ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)]' : 'text-text-muted hover:text-text-main'
                    }`}
                  >
                    Live Preview
                  </Button>
                </div>

                <Button
                  onClick={() => setEditingTemplate(null)}
                  className="text-text-muted hover:text-text-main p-1.5 rounded-lg hover:bg-surface-hover transition-colors"
                >
                  <X className="w-5 h-5" />
                </Button>
              </div>
            </div>

            {/* Error banner */}
            {errorMsg && (
              <div className="bg-[var(--ds-danger-bg)] border-b border-transparent px-6 py-2.5 text-xs font-medium text-[var(--ds-danger)] flex items-center gap-2 shrink-0">
                <AlertCircle className="w-4 h-4 text-[var(--ds-danger)]" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Modal Body */}
            <div className="flex-1 overflow-hidden p-6 flex flex-col space-y-4">
              {/* Subject Line */}
              <div>
                <label className="text-caption font-semibold text-text-muted uppercase tracking-wider block mb-1.5">
                  Default Email Subject Line
                </label>
                <TextField
                  value={editingTemplate.subject || ''}
                  onChange={e => setEditingTemplate({ ...editingTemplate, subject: e.target.value })}
                  placeholder={'e.g. Special offer for {{contact.first_name | fallback:"there"}}'}
                  className="w-full bg-surface border border-[var(--border)] rounded-xl px-4 py-2.5 text-body text-text-main font-medium focus:outline-none focus:border-[var(--text-muted)] transition-all hover:border-border"
                />
              </div>

              {editorTab === 'edit' && (
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-caption font-medium text-[var(--text-muted)]">Insert field:</span>
                  {[
                    ['First name', '{{contact.first_name | fallback:"there"}}'],
                    ['Last name', '{{contact.last_name}}'],
                    ['Email', '{{contact.email}}'],
                    ['Business name', '{{business.name}}'],
                  ].map(([label, tag]) => (
                    <Button key={tag} title={tag}
                      onClick={() => setEditingTemplate({ ...editingTemplate, html: (editingTemplate.html || '') + ' ' + tag })}>
                      {label}
                    </Button>
                  ))}
                </div>
              )}
              {/* Main Content Pane */}
              <div className="flex-1 bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden flex flex-col">
                {editorTab === 'edit' ? (
                  <TextAreaField
                    value={editingTemplate.html || ''}
                    onChange={e => setEditingTemplate({ ...editingTemplate, html: e.target.value })}
                    placeholder="Write HTML or plain text template body here…"
                    className="w-full flex-1 bg-surface text-text-main font-mono text-body p-4 focus:outline-none resize-none leading-relaxed shadow-inner"
                  />
                ) : (
                  <iframe
                    srcDoc={editingTemplate.html || '<p style="color:#6b7280;padding:20px;">No HTML content yet</p>'}
                    title="Template Live Preview"
                    className="w-full flex-1 bg-white border-0"
                  />
                )}
              </div>
            </div>

            {/* Modal Footer Actions */}
            <div className="flex items-center justify-between px-6 py-4 border-t border-[var(--border)] bg-[var(--surface-hover)] shrink-0">
              <Button
                onClick={() => setEditingTemplate(null)}
                className="btn-secondary"
              >
                Cancel
              </Button>

              <div className="flex items-center gap-3">
                <Button
                  onClick={() => saveTemplateMutation.mutate(editingTemplate)}
                  disabled={saveTemplateMutation.isPending}
                  className="btn-secondary flex items-center gap-2"
                >
                  {saveTemplateMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  Save Template
                </Button>

                <Button
                  onClick={() => handleUseTemplate(editingTemplate)}
                  className="px-5 py-2 bg-[var(--ds-button-bg)] hover:bg-[var(--ds-button-hover)] text-[var(--ds-button-text)] rounded-lg text-body font-semibold transition-all flex items-center gap-2"
                >
                  <Send className="w-3.5 h-3.5" /> Use in Campaign
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </PageFrame>
  );
}
