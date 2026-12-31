/**
 * Email Campaign Composer — Email Marketing Module
 *
 * Full-featured campaign builder supporting:
 * 1. Single Broadcasts & Multi-Step Drip Sequences
 * 2. Complete A/B Split Testing (Subject, Body, Sender, Split Ratio, Auto-Rollout)
 * 3. Side-by-Side & Mobile/Desktop Previews
 * 4. Delivery Throttling / Drip Feeding
 * 5. Dynamic Merge Tag Variables & AI Drafting Assistant
 */

import React, { useState, useEffect, useRef } from 'react';
import { Button } from '../../components/shared/Button';
import { Tag } from '../../components/shared/panels';
import { SelectField, TextField, TextAreaField } from '../../components/shared/fields';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient, extractApiError } from '../../lib/apiClient';
import { deriveAudienceCount } from '../../lib/campaignAudience';
import { useToast } from '../../components/ui/Toast';
import {
  Send, Save, Eye, ChevronLeft, ChevronDown, Loader2,
  CheckCircle2, Users, AlertCircle, X, Calendar, RefreshCw,
  Clock, Plus, Trash2, Sliders, Smartphone, Monitor, Mail, Layers,
  Flame, Rocket, Check, ArrowRight, ShieldCheck, HelpCircle, MousePointer,
  Split, GitCompare, Crown, Zap, BarChart2, MoreHorizontal
} from '../../components/shared/icons';
import { ABTestConfig } from '../../types/emailCampaign';
import {
  analyzeEmailDeliverability,
  type SpamCheckResult,
  type DeliveryThrottleSettings,
  DEFAULT_DELIVERY_SETTINGS,
} from '../../lib/emailDeliverabilityUtils';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface DripStep {
  id: string;
  stepNumber: number;
  subject: string;
  delayDays: number;
  delayHours: number;
  body: string;
  threadWithPrevious: boolean;
  stopOnReply?: boolean;
}

export interface ThrottleConfig {
  enabled: boolean;
  rateLimit: number;
  unit: 'hour' | 'day';
  daysOfWeek: number[];
  startHour: string;
  endHour: string;
}

export interface SenderConfig {
  fromName: string;
  fromEmail?: string;
  replyTo: string;
  sendingDomainId?: string;
}

// ── Pre-built Sequence Templates ──────────────────────────────────────────────

const SEQUENCE_TEMPLATES: {
  id: string;
  title: string;
  description: string;
  tag: string;
  steps: Array<{
    subject: string;
    delayDays: number;
    delayHours: number;
    body: string;
    threadWithPrevious: boolean;
  }>;
}[] = [
  // Honest starters (item 1.9): no invented stats, discounts, deadlines, or
  // example links. Bracketed bits are for the sender to fill in, and the
  // sign-off is [Your name] — {{name}} is the recipient's name.
  {
    id: 'new-lead-follow-up-3',
    title: 'New Lead Follow-Up (3 Steps)',
    description: 'Reply to a new inquiry, follow up once, then close the loop politely.',
    tag: 'New Leads',
    steps: [
      {
        subject: 'Thanks for reaching out — here is what happens next',
        delayDays: 0,
        delayHours: 0,
        body: `Hi {{contact.first_name | fallback:"there"}},\n\nThanks for contacting [Your business name]. We got your message about [what they asked about] and will get back to you within [one business day].\n\nIf it is easier, you can book a time that suits you here: [paste your Stone AIO booking link]\n\nAnything urgent? Just reply to this email.\n\nBest,\n[Your name], [Your business name]`,
        threadWithPrevious: false,
      },
      {
        subject: 'Re: Thanks for reaching out — here is what happens next',
        delayDays: 2,
        delayHours: 0,
        body: `Hi {{contact.first_name | fallback:"there"}},\n\nJust following up on your message. Happy to answer questions, talk through options, or book a time that works for you: [paste your Stone AIO booking link]\n\nNo pressure either way — a quick reply here works too.\n\nBest,\n[Your name], [Your business name]`,
        threadWithPrevious: true,
      },
      {
        subject: 'Should I close the loop?',
        delayDays: 4,
        delayHours: 0,
        body: `Hi {{contact.first_name | fallback:"there"}},\n\nI have not heard back, so I will assume the timing is not right. Should I close the loop for now, or would you like me to check in again later?\n\nEither way, thanks for considering [Your business name].\n\nBest,\n[Your name], [Your business name]`,
        threadWithPrevious: true,
      },
    ],
  },
  {
    id: 'quote-follow-up-3',
    title: 'Quote Follow-Up (3 Steps)',
    description: 'Polite nudges after a quote goes quiet, with a clear next step each time.',
    tag: 'Quotes',
    steps: [
      {
        subject: 'Your quote from [Your business name] — any questions?',
        delayDays: 0,
        delayHours: 0,
        body: `Hi {{contact.first_name | fallback:"there"}},\n\nJust checking in on the quote we sent for [the job]. Happy to walk through it, adjust the scope, or split it into phases if that helps.\n\nWant us to hold a slot? Reply here or book a quick call: [paste your Stone AIO booking link]\n\nBest,\n[Your name], [Your business name]`,
        threadWithPrevious: false,
      },
      {
        subject: 'Re: Your quote from [Your business name] — any questions?',
        delayDays: 3,
        delayHours: 0,
        body: `Hi {{contact.first_name | fallback:"there"}},\n\nFollowing up once more on your quote for [the job]. If the price, timing, or scope needs adjusting, tell me what would work and I will see what we can do.\n\nBest,\n[Your name], [Your business name]`,
        threadWithPrevious: true,
      },
      {
        subject: 'Still want us to hold your slot?',
        delayDays: 5,
        delayHours: 0,
        body: `Hi {{contact.first_name | fallback:"there"}},\n\nWe are scheduling [the next few weeks] now. If you would like us to hold a slot for [the job], reply here and we will lock in a date. If you have gone another direction, no hard feelings — just let me know.\n\nBest,\n[Your name], [Your business name]`,
        threadWithPrevious: true,
      },
    ],
  },
  {
    id: 'appointment-reminder-2',
    title: 'Appointment Reminder (2 Steps)',
    description: 'Confirmation plus a day-before reminder that cuts no-shows.',
    tag: 'Appointments',
    steps: [
      {
        subject: 'You are booked with [Your business name]',
        delayDays: 0,
        delayHours: 0,
        body: `Hi {{contact.first_name | fallback:"there"}},\n\nYou are booked with [Your business name] on [date] at [time] for [the service].\n\nNeed to change anything? Reply to this email and we will sort it out.\n\nSee you then,\n[Your name], [Your business name]`,
        threadWithPrevious: false,
      },
      {
        subject: 'Reminder: your appointment tomorrow',
        delayDays: 1,
        delayHours: 0,
        body: `Hi {{contact.first_name | fallback:"there"}},\n\nA quick reminder about your appointment with [Your business name] on [date] at [time].\n\nNeed to move it? Reply here and we will find another time — no problem at all.\n\nSee you then,\n[Your name], [Your business name]`,
        threadWithPrevious: true,
      },
    ],
  },
  {
    id: 'winback-2',
    title: 'Win-Back / Re-Engagement (2 Steps)',
    description: 'Re-ignite past customers with an honest check-in and your real offer, if you have one.',
    tag: 'Re-engagement',
    steps: [
      {
        subject: 'It has been a while, {{contact.first_name | fallback:"there"}}',
        delayDays: 0,
        delayHours: 0,
        body: `Hi {{contact.first_name | fallback:"there"}},\n\nIt has been a while since we last helped you at [Your business name]. If [the service] is due again, we would love to take care of it.\n\nBook here: [paste your Stone AIO booking link] — or just reply.\n\nBest,\n[Your name], [Your business name]`,
        threadWithPrevious: false,
      },
      {
        subject: 'A little something to welcome you back',
        delayDays: 3,
        delayHours: 0,
        body: `Hi {{contact.first_name | fallback:"there"}},\n\n[Optional: your returning-customer offer, e.g. 10% off your next visit through the end of the month. Delete this line if you are not running an offer.]\n\nBook here: [paste your Stone AIO booking link] — or just reply and we will get you sorted.\n\nBest,\n[Your name], [Your business name]`,
        threadWithPrevious: true,
      },
    ],
  },
];

// ── Merge Tags ────────────────────────────────────────────────────────────────

import { INSERT_FIELDS as MERGE_TAGS, unknownFields } from '../../lib/emailPlaceholders';

// ── API Fetchers ──────────────────────────────────────────────────────────────

async function fetchCampaign(id: string) {
  const { data } = await apiClient.get(`/email-marketing/campaigns/${id}`);
  return data;
}

async function fetchLists() {
  const { data } = await apiClient.get('/email-marketing/lists');
  return data;
}

async function fetchSegments() {
  const { data } = await apiClient.get('/email-marketing/segments');
  return data;
}

async function fetchSmartLists() {
  const { data } = await apiClient.get('/crm/smart-lists');
  return data;
}

async function saveCampaign(id: string, payload: Record<string, any>) {
  await apiClient.patch(`/email-marketing/campaigns/${id}`, payload);
}

async function createCampaign(payload: Record<string, any>) {
  const { data } = await apiClient.post('/email-marketing/campaigns', payload);
  return data;
}

function formatPlainContentToHtml(text: string): string {
  if (!text.trim()) return '';
  if (/<[a-z][\s\S]*>/i.test(text)) return text;
  return text
    .split(/\n\n+/)
    .map(para => `<p style="margin: 0 0 16px 0; line-height: 1.6;">${para.trim().replace(/\n/g, '<br/>')}</p>`)
    .join('');
}

/**
 * Preview placeholder replacement (item 1.8) — mirrors the sender, incl.
 * {{contact.first_name | fallback:"there"}} (sample contact = John Doe, so
 * the sample name wins over the fallback). Unknown tags stay as-is.
 */
function replacePreviewPlaceholders(text: string): string {
  const values: Record<string, string> = {
    first_name: 'John', firstName: 'John',
    last_name: 'Doe', lastName: 'Doe',
    name: 'John Doe', full_name: 'John Doe', fullName: 'John Doe',
    email: 'john.doe@example.com',
    business_name: 'Your Business', businessName: 'Your Business', company: 'Your Business',
    'business.name': 'Your Business', 'sender.name': 'Your Name', 'business.booking_link': 'your booking link',
    phone: '+1 (555) 234-5678',
  };
  return (text || '').replace(/\{\{([^}]+)\}\}/g, (match, raw: string) => {
    const [tagPart, fallbackPart] = raw.split('|').map((x) => x.trim());
    const key = tagPart in values ? tagPart : tagPart.replace(/^contact\./, '');
    if (!(key in values)) return match;
    if (values[key]) return values[key];
    const fb = fallbackPart?.match(/^fallback:\s*"([^"]*)"/) || fallbackPart?.match(/^fallback:\s*'([^']*)'/);
    return fb ? fb[1] : '';
  });
}

export default function CampaignBuilder() {
  const { campaignId } = useParams<{ campaignId?: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [searchParams] = useSearchParams();
  const isNew = !campaignId || campaignId === 'new';

  // ── Mode & Settings State ───────────────────────────────────────────────────
  const [campaignType, setCampaignType] = useState<'broadcast' | 'drip'>('broadcast');
  const [name, setName] = useState('New Campaign');
  const [activeStepIndex, setActiveStepIndex] = useState(0);

  // Single Broadcast State (Variant A)
  const [subject, setSubject] = useState('');
  const [bodyHtml, setBodyHtml] = useState('');
  const [previewTextA, setPreviewTextA] = useState('');

  // A/B Split Testing State
  const [abTestEnabled, setAbTestEnabled] = useState(false);
  const [activeVariant, setActiveVariant] = useState<'A' | 'B'>('A');
  const [previewVariant, setPreviewVariant] = useState<'A' | 'B' | 'side-by-side'>('A');
  const [testEmailVariant, setTestEmailVariant] = useState<'A' | 'B' | 'both'>('A');
  const [showABSettingsModal, setShowABSettingsModal] = useState(false);

  // Variant B Specific State
  const [subjectB, setSubjectB] = useState('');
  const [bodyHtmlB, setBodyHtmlB] = useState('');
  const [fromNameB, setFromNameB] = useState('');
  const [previewTextB, setPreviewTextB] = useState('');

  // A/B Configuration Parameters
  const [abSplitPct, setAbSplitPct] = useState<number>(50);
  const [abWinnerMetric, setAbWinnerMetric] = useState<'open_rate' | 'click_rate'>('open_rate');
  const [abEvalHours, setAbEvalHours] = useState<number>(24);
  const [abAutoRollout, setAbAutoRollout] = useState<boolean>(true);

  // Multi-Step Drip Sequence State
  const [dripSteps, setDripSteps] = useState<DripStep[]>([
    {
      id: 'step-1',
      stepNumber: 1,
      subject: '',
      delayDays: 0,
      delayHours: 0,
      body: '',
      threadWithPrevious: false,
      stopOnReply: true,
    },
    {
      id: 'step-2',
      stepNumber: 2,
      subject: 'Re: {{subject}}',
      delayDays: 2,
      delayHours: 0,
      body: '',
      threadWithPrevious: true,
      stopOnReply: true,
    },
  ]);

  // Delivery Throttling (Drip Rate Limiting)
  const [throttle, setThrottle] = useState<ThrottleConfig>({
    enabled: false,
    rateLimit: 25,
    unit: 'hour',
    daysOfWeek: [1, 2, 3, 4, 5],
    startHour: '09:00',
    endHour: '17:00',
  });

  // Sender Settings
  const [sender, setSender] = useState<SenderConfig>({
    fromName: '',
    replyTo: '',
  });

  // Tracking Settings (Open & Click Tracking)
  const [tracking, setTracking] = useState<{ clicks: boolean; opens: boolean }>({
    clicks: true,
    opens: true,
  });

  // Audience Target State
  const [audienceType, setAudienceType] = useState<'list' | 'smartList' | 'segment'>('smartList');
  const [listId, setListId] = useState<string>('');
  const [segmentId, setSegmentId] = useState<string>('');
  const [smartListId, setSmartListId] = useState<string>('');

  // UI View Modes & Modals
  const [viewMode, setViewMode] = useState<'edit' | 'split' | 'preview'>('split');
  // Audience → Design → Review and send (blueprint 5B.1). Steps are
  // freely revisitable; nothing is lost moving back.
  const [flowStep, setFlowStep] = useState<1 | 2 | 3>(1);
  const [insertFieldOpen, setInsertFieldOpen] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [previewHtmlA, setPreviewHtmlA] = useState<string>('');
  const [previewHtmlB, setPreviewHtmlB] = useState<string>('');
  const [sendSuccess, setSendSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [showSettingsDrawer, setShowSettingsDrawer] = useState(false);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [showTestEmailModal, setShowTestEmailModal] = useState(false);
  const [testEmailAddress, setTestEmailAddress] = useState('');
  const [isSendingTest, setIsSendingTest] = useState(false);

  // Send & Schedule Modal
  const [showSendModal, setShowSendModal] = useState(false);
  const [sendTiming, setSendTiming] = useState<'now' | 'schedule'>('now');
  const [scheduledDateTime, setScheduledDateTime] = useState('');
  const [isSendingOrScheduling, setIsSendingOrScheduling] = useState(false);

  const activeTextareaRef = useRef<HTMLTextAreaElement>(null);

  // ── Queries ─────────────────────────────────────────────────────────────────
  const { data: campaign, isLoading: campaignLoading } = useQuery({
    queryKey: ['email-marketing', 'campaigns', campaignId],
    queryFn: () => fetchCampaign(campaignId!),
    enabled: !isNew,
  });

  const { data: lists = [] } = useQuery({ queryKey: ['email-marketing', 'lists'], queryFn: fetchLists });
  const { data: segments = [] } = useQuery({ queryKey: ['email-marketing', 'segments'], queryFn: fetchSegments });
  const { data: smartLists = [] } = useQuery({ queryKey: ['crm', 'smart-lists'], queryFn: fetchSmartLists });
  const { data: outreachCapacity } = useQuery({
    queryKey: ['email-marketing', 'outreach-capacity'],
    queryFn: () => apiClient.get('/email-marketing/outreach/capacity').then(r => r.data),
  });
  // Item 1.7: real business postal address for the preview footer — or an
  // honest warning. Never a fake preview address.
  const { data: businessProfileData } = useQuery({
    queryKey: ['email-marketing', 'business-profile'],
    queryFn: () => apiClient.get('/email-marketing/create-with-ai/profile').then(r => r.data).catch(() => null),
  });
  const postalAddress: string = (businessProfileData?.profile?.physicalAddress || '').trim();
  const profileBusinessName: string = (businessProfileData?.profile?.businessName || '').trim();

  // Pre-fill smartListId + campaign type from query params
  // (?type=drip is used by the Campaigns "Create → Drip sequence" menu.)
  useEffect(() => {
    const qSmartList = searchParams.get('smartListId');
    if (qSmartList) { setSmartListId(qSmartList); setAudienceType('smartList'); }
    const qList = searchParams.get('listId');
    if (qList) { setListId(qList); setAudienceType('list'); }
    const qSegment = searchParams.get('segmentId');
    if (qSegment) { setSegmentId(qSegment); setAudienceType('segment'); }
    if (searchParams.get('type') === 'drip') {
      setCampaignType('drip');
    }
  }, [searchParams]);

  // Item 1.8: "Use in Campaign" arrives as ?templateId=… — load that
  // template into the composer instead of opening blank.
  const templateIdParam = searchParams.get('templateId');
  const { data: sourceTemplate, isError: sourceTemplateError } = useQuery({
    queryKey: ['email-marketing', 'templates', templateIdParam],
    queryFn: () => apiClient.get(`/email-marketing/templates/${templateIdParam}`).then(r => r.data),
    enabled: isNew && !!templateIdParam,
  });
  const appliedTemplateRef = useRef<string | null>(null);
  useEffect(() => {
    if (!sourceTemplate || !templateIdParam) return;
    if (appliedTemplateRef.current === templateIdParam) return;
    appliedTemplateRef.current = templateIdParam;
    const bj = sourceTemplate.blockJson as
      | { subject?: string; html?: string; body?: string }
      | string
      | null
      | undefined;
    const tplSubject = (typeof bj === 'object' ? bj?.subject : '') || sourceTemplate.subject || '';
    const tplHtml = typeof bj === 'string' ? bj : (bj?.html || bj?.body || sourceTemplate.html || '');
    setCampaignType('broadcast');
    setName(sourceTemplate.name || 'New Campaign');
    setSubject(tplSubject);
    setBodyHtml(tplHtml);
    toast('success', 'Template Loaded', `Loaded "${sourceTemplate.name || 'template'}" — review it before sending.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceTemplate, templateIdParam]);
  useEffect(() => {
    if (sourceTemplateError && templateIdParam) {
      toast('error', 'Template Not Found', 'That template could not be loaded, so the composer opened blank.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceTemplateError, templateIdParam]);

  // Load existing campaign data
  useEffect(() => {
    if (campaign) {
      setName(campaign.name || 'Untitled Campaign');
      setSubject(campaign.subject || '');

      const bj = campaign.blockJson as any;
      if (bj) {
        if ((bj.campaignType === 'drip' || bj.type === 'drip' || (Array.isArray(bj.dripSteps) && bj.dripSteps.length > 0))) {
          setCampaignType('drip');
          const loadedSteps = (bj.dripSteps || []).map((st: any, idx: number) => ({
            id: st.id || `step-${idx + 1}-${Date.now()}`,
            stepNumber: st.stepNumber || idx + 1,
            subject: st.subject || st.title || (idx === 0 ? campaign.subject : `Follow-up #${idx}`),
            delayDays: typeof st.delayDays === 'number' ? st.delayDays : (idx === 0 ? 0 : 2),
            delayHours: typeof st.delayHours === 'number' ? st.delayHours : 0,
            body: st.body || st.bodyHtml || st.html || st.content || st.text || (idx === 0 ? (bj.html || bj.bodyHtml || '') : ''),
            threadWithPrevious: st.threadWithPrevious ?? (idx > 0),
            stopOnReply: st.stopOnReply ?? true,
          }));
          const finalSteps = loadedSteps.length > 0 ? loadedSteps : [{
            id: 'step-1',
            stepNumber: 1,
            subject: campaign.subject || '',
            delayDays: 0,
            delayHours: 0,
            body: bj.html || bj.bodyHtml || '',
            threadWithPrevious: false,
            stopOnReply: true,
          }];
          setDripSteps(finalSteps);
          setActiveStepIndex(0);
          if (finalSteps[0]?.body) {
            setBodyHtml(finalSteps[0].body);
          }
        } else if (bj.html || bj.bodyHtml) {
          setCampaignType('broadcast');
          setBodyHtml(bj.html || bj.bodyHtml);
        } else if (typeof bj === 'string') {
          setCampaignType('broadcast');
          setBodyHtml(bj);
        }

        if (bj.deliverySettings) {
          setDeliverySettings(prev => ({ ...prev, ...bj.deliverySettings }));
        }

        if (bj.throttle) {
          setThrottle({ ...throttle, ...bj.throttle });
        }
        if (bj.sender) {
          setSender({ ...sender, ...bj.sender });
        }
        if (bj.tracking) {
          setTracking({
            clicks: bj.tracking.clicks !== false,
            opens: bj.tracking.opens !== false,
          });
        }
      }

      if (campaign.abTestConfig && (campaign.abTestConfig as any).enabled) {
        const ab = campaign.abTestConfig as any;
        setAbTestEnabled(true);
        setSubjectB(ab.subjectB || '');
        setBodyHtmlB(ab.bodyHtmlB || '');
        setFromNameB(ab.fromNameB || '');
        setPreviewTextA(ab.previewTextA || '');
        setPreviewTextB(ab.previewTextB || '');
        setAbSplitPct(ab.splitPercentage ?? ab.testPercentage ?? 50);
        setAbWinnerMetric(ab.winnerMetric || 'open_rate');
        setAbEvalHours(ab.autoSelectAfterHours || ab.evaluationHours || 24);
        setAbAutoRollout(ab.autoRollout !== false);
      }

      if (campaign.smartListId) {
        setAudienceType('smartList');
        setSmartListId(campaign.smartListId);
      } else if (campaign.segmentId) {
        setAudienceType('segment');
        setSegmentId(campaign.segmentId);
      } else if (campaign.listId) {
        setAudienceType('list');
        setListId(campaign.listId);
      } else if (Array.isArray((campaign as any).recipients) && (campaign as any).recipients.length > 0) {
        // Direct-recipient draft (e.g. CRM bulk email): no list audience.
        // Clear any id the auto-select may have set before the campaign
        // loaded, so saving the draft cannot silently change its audience.
        setSmartListId('');
        setSegmentId('');
        setListId('');
      }
    }
  }, [campaign]);

  // Phase 0: NO auto-selected audience. A new campaign starts with nobody
  // chosen; sending/scheduling blocks with a plain reason until the user
  // picks an audience. (This used to silently select the first smart list.)

  // ── Drip Sequence Step Handlers ─────────────────────────────────────────────

  const handleAddDripStep = () => {
    const nextNum = dripSteps.length + 1;
    const newStep: DripStep = {
      id: `step-${Date.now()}`,
      stepNumber: nextNum,
      subject: `Re: ${subject || 'Quick follow-up'}`,
      delayDays: 3,
      delayHours: 0,
      body: `Hi {{contact.first_name | fallback:"there"}},\n\nWanted to quickly follow up on my previous note. Do you have a few minutes this week to connect?\n\nBest,\n[Your name]`,
      threadWithPrevious: true,
      stopOnReply: true,
    };
    setDripSteps([...dripSteps, newStep]);
    setActiveStepIndex(dripSteps.length);
  };

  const handleRemoveDripStep = (indexToRemove: number) => {
    if (dripSteps.length <= 1) {
      toast('warning', 'Minimum Step Required', 'A drip sequence must have at least 1 step.');
      return;
    }
    const updated = dripSteps
      .filter((_, idx) => idx !== indexToRemove)
      .map((step, idx) => ({ ...step, stepNumber: idx + 1 }));
    setDripSteps(updated);
    if (activeStepIndex >= updated.length) {
      setActiveStepIndex(updated.length - 1);
    }
  };

  const handleMoveStep = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= dripSteps.length) return;
    const next = [...dripSteps];
    const [removed] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, removed);
    const reindexed = next.map((step, idx) => ({ ...step, stepNumber: idx + 1 }));
    setDripSteps(reindexed);
    setActiveStepIndex(toIndex);
  };

  const cumulativeDays = React.useMemo(() => {
    let total = 0;
    return dripSteps.map((step, idx) => {
      if (idx === 0) return 0;
      total += (step.delayDays || 0);
      return total;
    });
  }, [dripSteps]);

  const totalSequenceDays = cumulativeDays[cumulativeDays.length - 1] || 0;

  const updateActiveStep = (fields: Partial<DripStep>) => {
    setDripSteps(prev =>
      prev.map((step, idx) => (idx === activeStepIndex ? { ...step, ...fields } : step))
    );
  };

  const applyTemplate = (tpl: typeof SEQUENCE_TEMPLATES[0]) => {
    setCampaignType('drip');
    setName(tpl.title);
    setSubject(tpl.steps[0].subject);
    const newSteps: DripStep[] = tpl.steps.map((st, idx) => ({
      id: `step-${idx + 1}-${Date.now()}`,
      stepNumber: idx + 1,
      subject: st.subject,
      delayDays: st.delayDays,
      delayHours: st.delayHours,
      body: st.body,
      threadWithPrevious: st.threadWithPrevious,
      stopOnReply: true,
    }));
    setDripSteps(newSteps);
    setActiveStepIndex(0);
    setShowTemplateModal(false);
    toast('success', 'Template Applied', `Loaded "${tpl.title}" with ${newSteps.length} automated steps.`);
  };

  // ── Variable Inserter ───────────────────────────────────────────────────────

  const insertVariable = (varTag: string) => {
    const textarea = activeTextareaRef.current;
    if (!textarea) {
      if (abTestEnabled && activeVariant === 'B') {
        setBodyHtmlB(prev => prev + ' ' + varTag);
      } else if (campaignType === 'drip') {
        const currentBody = dripSteps[activeStepIndex]?.body || '';
        updateActiveStep({ body: currentBody + ' ' + varTag });
      } else {
        setBodyHtml(prev => prev + ' ' + varTag);
      }
      return;
    }
    const start = textarea.selectionStart ?? textarea.value.length;
    const end = textarea.selectionEnd ?? textarea.value.length;
    const currentVal = textarea.value;
    const nextVal = currentVal.substring(0, start) + varTag + currentVal.substring(end);

    if (abTestEnabled && activeVariant === 'B') {
      setBodyHtmlB(nextVal);
    } else if (campaignType === 'drip') {
      updateActiveStep({ body: nextVal });
    } else {
      setBodyHtml(nextVal);
    }

    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + varTag.length, start + varTag.length);
    }, 0);
  };

  // Variant B starts as a copy of A for manual editing (no AI button).
  const handleDuplicateVariantB = () => {
    setSubjectB(subject ? `Alternative: ${subject}` : '');
    setBodyHtmlB(bodyHtml);
    setActiveVariant('B');
    setPreviewVariant('B');
  };

  // ── Live Preview Generator ──────────────────────────────────────────────────

  const activeSubjectA = campaignType === 'drip' ? (dripSteps[activeStepIndex]?.subject || subject) : subject;
  const activeBodyA = campaignType === 'drip' ? (dripSteps[activeStepIndex]?.body || '') : bodyHtml;

  const activeSubjectB = subjectB || `Alternative: ${activeSubjectA}`;
  const activeBodyB = bodyHtmlB || activeBodyA;

  // ── Deliverability & AI Copilot State ───────────────────────────────────────
  const [showDeliverabilityModal, setShowDeliverabilityModal] = useState(false);
  const [advancedMenuOpen, setAdvancedMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [deliverySettings, setDeliverySettings] = useState<DeliveryThrottleSettings>(DEFAULT_DELIVERY_SETTINGS);

  const spamReport: SpamCheckResult = React.useMemo(() => {
    return analyzeEmailDeliverability(activeSubjectA, activeBodyA);
  }, [activeSubjectA, activeBodyA]);

  useEffect(() => {
    const unsubUrl = '#';

    const compileHtml = (bodyText: string, fromAuthor: string) => {
      const htmlToRender = formatPlainContentToHtml(bodyText);
      const interpolated = replacePreviewPlaceholders(htmlToRender);
      // Item 1.7: real postal address, or honest warning — no fake address.
      const addressLine = postalAddress
        ? `<p>${profileBusinessName ? `${profileBusinessName} · ` : ''}${postalAddress}</p>`
        : `<p style="color: #b45309;">No business postal address on file. Add it in Email Marketing → Profile (/email-marketing/profile) — campaigns and test emails cannot send without it.</p>`;

      return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; color: #111827; margin: 0; padding: 24px; background-color: #ffffff; }
    a { color: #52677d; text-decoration: underline; }
    .footer { margin-top: 40px; padding-top: 20px; border-top: 1px solid #e5e7eb; font-size: 12px; color: #6b7280; text-align: center; }
  </style>
</head>
<body>
  ${interpolated || '<p style="color: #9ca3af; font-style: italic;">Start typing your email message on the left to see the live preview...</p>'}
  <div class="footer">
    <p>Sent via ${fromAuthor || 'Stone AIO'}</p>
    ${addressLine}
    <p><a href="${unsubUrl}">Unsubscribe from future emails</a></p>
  </div>
</body>
</html>`;
    };

    setPreviewHtmlA(compileHtml(activeBodyA, sender.fromName));
    setPreviewHtmlB(compileHtml(activeBodyB, fromNameB || sender.fromName));
  }, [activeBodyA, activeBodyB, sender.fromName, fromNameB, postalAddress, profileBusinessName]);

  // ── Save / Update Mutation ──────────────────────────────────────────────────

  const saveMutation = useMutation({
    mutationFn: async () => {
      const primarySubject = campaignType === 'drip' ? (dripSteps[0]?.subject || subject || name) : subject;
      const formattedHtmlA = campaignType === 'drip' ? formatPlainContentToHtml(dripSteps[0]?.body || '') : formatPlainContentToHtml(bodyHtml);
      const formattedHtmlB = formatPlainContentToHtml(bodyHtmlB);

      const blockPayload: Record<string, any> = {
        campaignType,
        html: formattedHtmlA,
        dripSteps: campaignType === 'drip' ? dripSteps : [],
        throttle,
        deliverySettings,
        sender,
        tracking,
      };

      const abTestPayload: ABTestConfig = abTestEnabled
        ? {
            enabled: true,
            testType: 'full',
            subjectA: primarySubject,
            subjectB: subjectB || primarySubject,
            bodyHtmlA: formattedHtmlA,
            bodyHtmlB: formattedHtmlB || formattedHtmlA,
            previewTextA,
            previewTextB,
            fromNameA: sender.fromName,
            fromNameB: fromNameB || sender.fromName,
            testPercentage: abSplitPct,
            splitPercentage: abSplitPct,
            winnerMetric: abWinnerMetric,
            autoSelectAfterHours: abEvalHours,
            autoRollout: abAutoRollout,
            status: 'draft',
          }
        : {
            enabled: false,
            subjectA: '',
            subjectB: '',
            testPercentage: 50,
            winnerMetric: 'open_rate',
            autoSelectAfterHours: 24,
          };

      const payload: Record<string, any> = {
        name,
        subject: primarySubject || name,
        blockJson: blockPayload,
        abTestConfig: abTestPayload,
        listId: audienceType === 'list' ? (listId || null) : null,
        segmentId: audienceType === 'segment' ? (segmentId || null) : null,
        smartListId: audienceType === 'smartList' ? (smartListId || null) : null,
      };

      if (isNew) {
        const created = await createCampaign(payload);
        return created.id;
      } else {
        await saveCampaign(campaignId!, payload);
        return campaignId!;
      }
    },
    onSuccess: (id) => {
      qc.invalidateQueries({ queryKey: ['email-marketing', 'campaigns'] });
      toast('success', 'Draft Saved', 'Campaign and split settings saved successfully.');
      if (isNew && id) {
        navigate(`/email-marketing/campaigns/${id}`, { replace: true });
      }
    },
    onError: (err: any) => {
      setErrorMsg(extractApiError(err));
      toast('error', 'Save Error', extractApiError(err));
    },
  });

  // ── Send Test Email ─────────────────────────────────────────────────────────

  const handleSendTestEmail = async () => {
    if (!testEmailAddress || !testEmailAddress.includes('@')) {
      toast('error', 'Invalid Email', 'Please enter a valid email address.');
      return;
    }
    try {
      setIsSendingTest(true);
      const currentId = await saveMutation.mutateAsync();

      if (abTestEnabled && testEmailVariant === 'both') {
        // Send Variant A
        await apiClient.post(`/email-marketing/campaigns/${currentId}/send-test`, {
          email: testEmailAddress,
          subject: activeSubjectA || 'Campaign Preview',
          html: previewHtmlA,
          fromName: sender.fromName || undefined,
        });
        // Send Variant B
        await apiClient.post(`/email-marketing/campaigns/${currentId}/send-test`, {
          email: testEmailAddress,
          subject: activeSubjectB || 'Campaign Preview',
          html: previewHtmlB,
          fromName: fromNameB || sender.fromName || undefined,
        });
        toast('success', 'Both Variants Sent', `Sent Variant A and Variant B test emails to ${testEmailAddress} with their real subjects.`);
      } else if (abTestEnabled && testEmailVariant === 'B') {
        await apiClient.post(`/email-marketing/campaigns/${currentId}/send-test`, {
          email: testEmailAddress,
          subject: activeSubjectB || 'Campaign Preview',
          html: previewHtmlB,
          fromName: fromNameB || sender.fromName || undefined,
        });
        toast('success', 'Variant B Test Sent', `Sent the Variant B test email to ${testEmailAddress} with its real subject.`);
      } else {
        await apiClient.post(`/email-marketing/campaigns/${currentId}/send-test`, {
          email: testEmailAddress,
          subject: activeSubjectA,
          html: previewHtmlA,
          fromName: sender.fromName || undefined,
        });
        toast('success', 'Test Email Sent', `Sent to ${testEmailAddress} with the real subject. It counts toward today's daily cap.`);
      }

      setShowTestEmailModal(false);
    } catch (err: any) {
      toast('error', 'Test Send Error', extractApiError(err) || 'Failed to dispatch test email.');
    } finally {
      setIsSendingTest(false);
    }
  };

  // ── Send or Schedule Campaign ───────────────────────────────────────────────

  const handleConfirmSendOrSchedule = async () => {
    try {
      setErrorMsg('');

      // Verify active outreach mailboxes are available
      if (!outreachCapacity || outreachCapacity.activeMailboxes === 0) {
        toast('error', 'No Active Mailbox Connected', 'Please connect a Google Workspace (Gmail) inbox in Settings → Email Outreach before launching campaigns.');
        return;
      }

      setIsSendingOrScheduling(true);

      const currentId = await saveMutation.mutateAsync();

      if (sendTiming === 'now') {
        const { data: sendResult } = await apiClient.post(`/email-marketing/campaigns/${currentId}/send`);
        setSendSuccess(true);
        const sent = sendResult?.queued ?? 0;
        const failed = sendResult?.failed ?? 0;
        if (failed > 0 && sent === 0) {
          toast('error', 'Send Failed', `0 emails sent. Please connect or reconnect your Gmail account in Settings → Channels.`);
        } else if (failed > 0) {
          toast('warning', 'Partial Send', `${sent} email${sent !== 1 ? 's' : ''} sent, ${failed} failed.`);
        } else {
          toast('success', 'Campaign Launched', `${abTestEnabled ? 'A/B split test launched' : (campaignType === 'drip' ? 'Drip sequence activated' : 'Campaign sent')} for ${sent} contact${sent !== 1 ? 's' : ''}.`);
        }
        setTimeout(() => navigate('/email-marketing/campaigns'), 1800);
      } else {
        if (!scheduledDateTime) {
          throw new Error('Please select a date and time to schedule the campaign.');
        }
        await apiClient.post(`/email-marketing/campaigns/${currentId}/schedule`, {
          scheduledAtUtc: new Date(scheduledDateTime).toISOString(),
        });
        setShowSendModal(false);
        qc.invalidateQueries({ queryKey: ['email-marketing', 'campaigns'] });
        toast('success', 'Campaign Scheduled', `Delivery scheduled for ${new Date(scheduledDateTime).toLocaleString()}`);
        navigate('/email-marketing/campaigns');
      }
    } catch (err: any) {
      setErrorMsg(extractApiError(err));
    } finally {
      setIsSendingOrScheduling(false);
    }
  };

  if (campaignLoading) {
    return (
      <div className="flex items-center justify-center h-full py-24 text-text-muted">
        <Loader2 className="w-6 h-6 animate-spin mr-3 text-[var(--text-main)]" /> Loading campaign composer…
      </div>
    );
  }

  const selectedSmartList = smartLists.find((s: any) => s.id === smartListId);
  // Direct-recipient drafts show their real recipient count; anything else
  // keeps the smart-list count. The rule matches the send-side resolution,
  // so the editor, the modal, and the launch all agree on the audience.
  const { count: targetRecipientCount, isDirect: hasDirectAudience } = deriveAudienceCount(
    campaign,
    selectedSmartList,
    { smartListId, segmentId, listId }
  );

  const audienceChosen = hasDirectAudience || (audienceType === 'list' ? !!listId : audienceType === 'segment' ? !!segmentId : !!smartListId);
  const audienceName = hasDirectAudience ? 'Direct recipients'
    : audienceType === 'list' ? (lists.find((l: any) => l.id === listId)?.name || 'List')
    : audienceType === 'segment' ? (segments.find((x: any) => x.id === segmentId)?.name || 'Segment')
    : (selectedSmartList?.name || 'Saved audience');
  const badFields = [...unknownFields(activeSubjectA), ...unknownFields(activeBodyA)];
  const reviewBlockers: string[] = [
    ...(!audienceChosen ? ['Choose an audience (step 1)'] : []),
    ...(targetRecipientCount === 0 ? ['This audience is empty — nobody would receive it'] : []),
    ...(!activeSubjectA.trim() ? ['Add a subject line (step 2)'] : []),
    ...(badFields.length ? [`Unknown insert field: ${badFields.join(', ')}`] : []),
    ...(businessProfileData && !postalAddress ? ['Add your business postal address in Profile'] : []),
    ...(!outreachCapacity || outreachCapacity.activeMailboxes === 0 ? ['Connect a Gmail inbox to send'] : []),
  ];
  const senderMailbox = outreachCapacity?.mailboxes?.find((m: any) => m.email)?.email;

  return (
    <>
      <div className="flex flex-col h-full w-full relative z-0 bg-[var(--bg)] text-[var(--text-main)] min-h-0 overflow-hidden">
        {/* Full-tab frosted glass background */}

        {/* ── Top Header Bar ─────────────────────────────────────────────── */}
        <div
          className="flex flex-wrap items-center justify-between px-3 sm:px-4 min-h-[var(--ds-topbar-h)] py-1.5 border-b border-[var(--border)] shrink-0 gap-x-3 gap-y-2 sticky top-0 z-20"
          style={{
            background: 'var(--topbar-bg)',
          } as React.CSSProperties}
        >
          {/* Left: Back Arrow + Editable Title + Mode Segmented Control */}
          <div className="flex items-center gap-3 min-w-0 shrink-0">
            <Button onClick={() => navigate('/email-marketing/campaigns')} iconOnly aria-label="Back to campaigns" title="Back to campaigns" icon={<ChevronLeft className="w-4 h-4" aria-hidden />} />

            <div className="flex items-center gap-2 min-w-0 max-w-[180px] sm:max-w-[240px]">
              <input
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="Campaign Name"
                aria-label="Campaign name (internal only)"
                title="Internal name — recipients never see this"
                className="bg-transparent text-text-main font-semibold text-body-lg leading-5 h-[var(--ds-control-h)] border-b border-transparent hover:border-[var(--border)] focus:border-[var(--text-muted)] outline-none px-1.5 transition-colors duration-100 truncate w-full"
              />
              <span className="hidden sm:inline-flex items-center h-6 px-2.5 rounded-[var(--radius-pill)] text-caption font-medium bg-[var(--ds-raised)] text-[var(--ds-text-secondary)] shrink-0">
                {isNew ? 'New Draft' : 'Draft'}
              </span>
            </div>

            {/* Flow steps: Audience → Design → Review and send */}
            <nav aria-label="Campaign steps" className="flex items-center gap-1 shrink-0 order-3 sm:order-none w-full sm:w-auto">
              {([1, 2, 3] as const).map((step) => (
                <Button key={step} aria-current={flowStep === step ? 'step' : undefined}
                  onClick={() => setFlowStep(step)}
                  className={flowStep === step ? 'font-semibold bg-[var(--ds-selected)]' : 'bg-transparent text-[var(--text-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--text-main)]'}>
                  {step}. {step === 1 ? 'Audience' : step === 2 ? 'Design' : 'Review and send'}
                </Button>
              ))}
            </nav>

            {/* Advanced menu — drip + A/B live here, not in the header.
                Default is a plain broadcast email; opting in turns the
                timeline / variant bar on. (Simplified 2026-11-08: the old
                Broadcast / Drip / A-B Split capsule made the advanced
                options look like the default path.) */}
            <div className="relative shrink-0">
              <Button
                onClick={() => setAdvancedMenuOpen(!advancedMenuOpen)}
                className={campaignType === 'drip' || abTestEnabled ? 'bg-[var(--ds-selected)]' : ''}
                title="Advanced options: drip sequence, A/B test"
              >
                <Sliders className="w-3.5 h-3.5 shrink-0" />
                <span>Advanced</span>
                {(campaignType === 'drip' || abTestEnabled) && (
                  <span className="text-caption px-1.5 py-0.2 rounded-full bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] font-semibold">
                    {campaignType === 'drip' && abTestEnabled ? 'Drip + A/B' : campaignType === 'drip' ? 'Drip' : 'A/B'}
                  </span>
                )}
                <ChevronDown className="w-3 h-3 shrink-0" />
              </Button>
              {advancedMenuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setAdvancedMenuOpen(false)} />
                  <div className="absolute left-0 top-full mt-1.5 w-[280px] bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-menu)] shadow-[var(--shadow-luxury)] animate-menu-in p-1.5 z-50">
                    <Button
                      onClick={() => { setCampaignType(campaignType === 'drip' ? 'broadcast' : 'drip'); setAdvancedMenuOpen(false); }}
                      className="w-full flex items-center gap-3 px-2.5 py-2 h-auto min-h-[var(--ds-row-h-lg)] justify-start whitespace-normal bg-transparent hover:bg-[var(--ds-hover)] rounded-[var(--radius-row)] text-left"
                    >
                      <Flame className="w-4 h-4 text-[var(--ds-warning)] shrink-0" />
                      <span className="flex-1 min-w-0">
                        <span className="block text-body font-semibold text-text-main">Drip sequence</span>
                        <span className="block text-caption text-text-muted">Multi-step automated sequence</span>
                      </span>
                      {campaignType === 'drip' && <Check className="w-4 h-4 text-[var(--text-main)] shrink-0" />}
                    </Button>
                    <Button
                      onClick={() => {
                        const nextState = !abTestEnabled;
                        setAbTestEnabled(nextState);
                        if (nextState && !subjectB) {
                          setSubjectB(subject ? `Alternative: ${subject}` : '');
                          setBodyHtmlB(bodyHtml);
                        }
                        toast(
                          nextState ? 'success' : 'info',
                          nextState ? 'A/B Split Testing Enabled' : 'A/B Split Testing Disabled',
                          nextState ? 'Configure Variant A and Variant B in the split bar below.' : 'Switched back to standard broadcast.'
                        );
                        setAdvancedMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-3 px-2.5 py-2 h-auto min-h-[var(--ds-row-h-lg)] justify-start whitespace-normal bg-transparent hover:bg-[var(--ds-hover)] rounded-[var(--radius-row)] text-left"
                    >
                      <Split className="w-4 h-4 text-text-main shrink-0" />
                      <span className="flex-1 min-w-0">
                        <span className="block text-body font-semibold text-text-main">A/B test</span>
                        <span className="block text-caption text-text-muted">Test two subjects against each other</span>
                      </span>
                      {abTestEnabled && <Check className="w-4 h-4 text-[var(--text-main)] shrink-0" />}
                    </Button>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Right: Save + Send + More menu. (Simplified 2026-11-08: the old
              header had 7 buttons — Ask AI, deliverability badge, Templates,
              Sender, Test Send, Save, Send. Everything but Save/Send now
              lives in the More menu; nothing was removed.) */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="relative shrink-0">
              <Button
                onClick={() => setMoreMenuOpen(!moreMenuOpen)}
                
                title="More actions"
              >
                <MoreHorizontal className="w-4 h-4 shrink-0" />
                <span>More</span>
                <ChevronDown className="w-3 h-3 shrink-0" />
              </Button>
              {moreMenuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMoreMenuOpen(false)} />
                  <div className="absolute right-0 top-full mt-1.5 w-[280px] bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-menu)] shadow-[var(--shadow-luxury)] animate-menu-in p-1.5 z-50">
                    <Button
                      onClick={() => { setShowDeliverabilityModal(true); setMoreMenuOpen(false); }}
                      className="w-full flex items-center gap-3 px-2.5 py-2 h-auto min-h-[var(--ds-row-h-lg)] justify-start whitespace-normal bg-transparent hover:bg-[var(--ds-hover)] rounded-[var(--radius-row)] text-left"
                    >
                      <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: spamReport.badgeColor }} />
                      <span className="flex-1 min-w-0">
                        <span className="block text-body font-semibold text-text-main">
                          {activeSubjectA.trim() || activeBodyA.trim()
                            ? `Deliverability: ${spamReport.score}%`
                            : `Draft score: ${spamReport.score}%`}
                        </span>
                        <span className="block text-caption text-text-muted">Spam pre-flight check</span>
                      </span>
                    </Button>
                    <Button
                      onClick={() => { setShowTemplateModal(true); setMoreMenuOpen(false); }}
                      className="w-full flex items-center gap-3 px-2.5 py-2 h-auto min-h-[var(--ds-row-h-lg)] justify-start whitespace-normal bg-transparent hover:bg-[var(--ds-hover)] rounded-[var(--radius-row)] text-left"
                    >
                      <Layers className="w-4 h-4 text-[var(--text-main)] shrink-0" />
                      <span className="flex-1 min-w-0">
                        <span className="block text-body font-semibold text-text-main">Templates</span>
                        <span className="block text-caption text-text-muted">Start from a saved template</span>
                      </span>
                    </Button>
                    <Button
                      onClick={() => { setShowSettingsDrawer(!showSettingsDrawer); setMoreMenuOpen(false); }}
                      className="w-full flex items-center gap-3 px-2.5 py-2 h-auto min-h-[var(--ds-row-h-lg)] justify-start whitespace-normal bg-transparent hover:bg-[var(--ds-hover)] rounded-[var(--radius-row)] text-left"
                    >
                      <Sliders className="w-4 h-4 shrink-0" />
                      <span className="flex-1 min-w-0">
                        <span className="block text-body font-semibold text-text-main">Sender</span>
                        <span className="block text-caption text-text-muted">Sender profile and delivery limits</span>
                      </span>
                    </Button>
                    <Button
                      onClick={() => { setShowTestEmailModal(true); setMoreMenuOpen(false); }}
                      className="w-full flex items-center gap-3 px-2.5 py-2 h-auto min-h-[var(--ds-row-h-lg)] justify-start whitespace-normal bg-transparent hover:bg-[var(--ds-hover)] rounded-[var(--radius-row)] text-left"
                    >
                      <Send className="w-4 h-4 text-[var(--ds-success)] shrink-0" />
                      <span className="flex-1 min-w-0">
                        <span className="block text-body font-semibold text-text-main">Test send</span>
                        <span className="block text-caption text-text-muted">Send a test email to yourself</span>
                      </span>
                    </Button>
                  </div>
                </>
              )}
            </div>

            {/* Save Draft */}
            <Button
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending}
              
              title="Save Campaign Draft"
            >
              {saveMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : <Save className="w-3.5 h-3.5 text-text-muted shrink-0" />}
              <span>Save</span>
            </Button>

            {flowStep < 3 ? (
              <Button variant="primary" onClick={() => setFlowStep((flowStep + 1) as 2 | 3)}>
                Continue to {flowStep === 1 ? 'Design' : 'Review'}
              </Button>
            ) : (
              <Button variant="primary" icon={<Rocket className="w-4 h-4" aria-hidden />}
                onClick={() => setShowSendModal(true)}
                disabled={saveMutation.isPending || reviewBlockers.length > 0}
                title={reviewBlockers[0]}>
                {abTestEnabled ? 'Launch A/B test' : campaignType === 'drip' ? 'Launch sequence' : 'Send campaign'}
              </Button>
            )}
          </div>
        </div>
        {flowStep === 3 && reviewBlockers.length > 0 && (
          <div className="px-4 py-2 text-caption text-[var(--text-main)] bg-[var(--surface)] border-b border-[var(--border)] shrink-0">
            Before sending: {reviewBlockers.join(' · ')}
          </div>
        )}

        {/* Error banner */}
        {businessProfileData && !postalAddress && (
          <div className="bg-[var(--ds-warning-bg)] border-b border-transparent px-4 py-2.5 text-body font-medium text-[var(--ds-warning)] flex items-center gap-2 shrink-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>
              No business postal address on file — campaigns and test emails cannot send without it.{' '}
              <Button variant="link" onClick={() => navigate('/email-marketing/profile')} className="h-auto px-0 underline">
                Add it in Email Marketing → Profile
              </Button>
            </span>
          </div>
        )}
        {errorMsg && (
          <div className="bg-[var(--ds-danger-bg)] border-b border-transparent px-4 py-2.5 text-body font-medium text-[var(--ds-danger)] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-[var(--ds-danger)]" />
              <span>{errorMsg}</span>
            </div>
            <Button variant="link" onClick={() => setErrorMsg('')} aria-label="Dismiss" className="h-auto px-1">✕</Button>
          </div>
        )}

        {/* Send Success banner */}
        {sendSuccess && (
          <div className="bg-[var(--ds-success-bg)] border-b border-transparent px-4 py-2.5 text-body font-medium text-[var(--ds-success)] flex items-center gap-2 shrink-0">
            <CheckCircle2 className="w-5 h-5 text-[var(--ds-success)]" />
            <span>Campaign launched successfully! Redirecting to campaigns dashboard…</span>
          </div>
        )}

        {/* ── A/B Split Testing Variant Switcher Bar ──────────────────────── */}
        {abTestEnabled && (
          <div className="bg-[var(--surface-hover)] border-b border-transparent px-4 py-2 flex items-center justify-between shrink-0 flex-wrap gap-3">
            <div className="flex items-center gap-3">
              <span className="text-caption font-semibold text-text-main flex items-center gap-1.5">
                <Split className="w-4 h-4 text-text-main" /> A/B Split Variants:
              </span>

              {/* Variant A tab */}
              <Button
                onClick={() => {
                  setActiveVariant('A');
                  setPreviewVariant('A');
                }}
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-[var(--radius-card)] text-caption font-semibold transition-colors duration-100 border ${
                  activeVariant === 'A'
                    ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent '
                    : 'bg-[var(--surface)] border-[var(--border)] text-text-muted hover:text-text-main hover:border-border'
                }`}
              >
                <span className="w-4 h-4 rounded-full bg-white/20 flex items-center justify-center text-caption">A</span>
                <span>Variant A (Control)</span>
              </Button>

              {/* Variant B tab */}
              <Button
                onClick={() => {
                  setActiveVariant('B');
                  setPreviewVariant('B');
                }}
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-[var(--radius-card)] text-caption font-semibold transition-colors duration-100 border ${
                  activeVariant === 'B'
                    ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent '
                    : 'bg-[var(--surface)] border-[var(--border)] text-text-muted hover:text-text-main hover:border-border'
                }`}
              >
                <span className="w-4 h-4 rounded-full bg-white/20 flex items-center justify-center text-caption">B</span>
                <span>Variant B (Variation)</span>
              </Button>
            </div>

            {/* AI Generator & Config Details & Split Settings */}
            <div className="flex items-center gap-2">
              <Button
                onClick={handleDuplicateVariantB}
                disabled={isGeneratingAIVariant}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-card)] bg-[var(--surface-hover)] hover:bg-[var(--surface-hover)] border border-transparent text-text-main text-caption font-semibold transition-colors duration-100"
              >
                {isGeneratingAIVariant ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-text-main" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-text-main" />
                )}
                <span>Copy A into Variant B</span>
              </Button>

              <Button
                onClick={() => setShowABSettingsModal(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-card)] border border-transparent bg-[var(--surface-hover)] hover:bg-[var(--surface-hover)] text-text-main text-caption font-semibold transition-colors duration-100"
                title="Configure A/B Split Ratio, Winner Metric, and Rollout Timers"
              >
                <Sliders className="w-3.5 h-3.5 text-text-main" />
                <span>Split Settings</span>
              </Button>

              <div className="hidden lg:flex items-center gap-2 text-caption text-text-muted bg-[var(--surface)] border border-[var(--border)] px-3 py-1.5 rounded-[var(--radius-card)] font-medium">
                <span>Split: <strong className="text-text-main">{abSplitPct}% ({Math.round(abSplitPct/2)}% A / {Math.round(abSplitPct/2)}% B)</strong></span>
                <span>·</span>
                <span>Goal: <strong className="text-text-main font-semibold">{abWinnerMetric === 'open_rate' ? 'Open Rate' : 'Click Rate'}</strong></span>
                <span>·</span>
                <span>Window: <strong className="text-text-main">{abEvalHours}h</strong></span>
              </div>
            </div>
          </div>
        )}

        {/* ── Main Composer Workspace ────────────────────────────────────── */}
        <div className="flex-1 flex overflow-hidden">
          {/* Left Column: Sequence / Content Composer */}
          {(viewMode === 'edit' || viewMode === 'split') && (
            <div className={`${flowStep !== 1 && viewMode === 'split' ? 'w-1/2 border-r border-[var(--border)]' : 'w-full'} flex flex-col p-4 overflow-y-auto space-y-4 min-w-0`}>
              
              {/* Step 1 — Audience. No auto-selected audience; an empty
                  audience blocks sending, it never becomes everyone. */}
              {flowStep === 1 && (
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] p-4 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h2 className="text-body-lg font-semibold flex items-center gap-2">
                    <Users className="w-4 h-4" aria-hidden /> Who is this email for?
                  </h2>
                  <Tag>{hasDirectAudience ? 'Direct recipients' : audienceName}</Tag>
                </div>
                {hasDirectAudience ? (
                  <p className="text-body text-[var(--text-muted)]">
                    This draft already has {targetRecipientCount ?? 'its'} direct recipient{targetRecipientCount === 1 ? '' : 's'}.
                    Suppressed and unsubscribed addresses are removed at send time.
                  </p>
                ) : (
                  <>
                    <div className="flex items-center gap-2 flex-wrap" role="group" aria-label="Audience type">
                      {([['smartList', 'Saved audience'], ['list', 'List'], ['segment', 'Segment']] as const).map(([type, label]) => (
                        <Button key={type} aria-pressed={audienceType === type}
                          className={audienceType === type ? 'font-semibold underline underline-offset-4' : 'opacity-70'}
                          onClick={() => setAudienceType(type)}>{label}</Button>
                      ))}
                    </div>
                    {audienceType === 'smartList' && (
                      <SelectField aria-label="Saved audience" value={smartListId} onChange={(e) => setSmartListId(e.target.value)}>
                        <option value="">Choose a saved audience…</option>
                        {smartLists.map((sl: any) => (
                          <option key={sl.id} value={sl.id}>{sl.name} ({sl.contactCount ?? sl._count?.contacts ?? sl._count?.items ?? '—'} contacts)</option>
                        ))}
                      </SelectField>
                    )}
                    {audienceType === 'list' && (
                      <SelectField aria-label="List" value={listId} onChange={(e) => setListId(e.target.value)}>
                        <option value="">Choose a list…</option>
                        {lists.map((l: any) => (
                          <option key={l.id} value={l.id}>{l.name} ({l._count?.subscribers ?? l._count?.members ?? '—'} members)</option>
                        ))}
                      </SelectField>
                    )}
                    {audienceType === 'segment' && (
                      <SelectField aria-label="Segment" value={segmentId} onChange={(e) => setSegmentId(e.target.value)}>
                        <option value="">Choose a segment…</option>
                        {segments.map((seg: any) => (
                          <option key={seg.id} value={seg.id}>{seg.name}</option>
                        ))}
                      </SelectField>
                    )}
                    <p className="text-body text-[var(--text-muted)]">
                      {!audienceChosen
                        ? 'No audience chosen yet — nothing will send until you pick one.'
                        : targetRecipientCount === null
                          ? 'Recipients are counted exactly at send. Suppressed and unsubscribed addresses are removed then; if nobody is left, the send is blocked.'
                          : targetRecipientCount === 0
                            ? 'This audience is empty — nobody would receive this email. Pick a different audience.'
                            : `Sending to ${targetRecipientCount.toLocaleString()} people. Suppressed and unsubscribed addresses are removed at send time.`}
                    </p>
                  </>
                )}
                <Button variant="primary" onClick={() => setFlowStep(2)}>Continue to Design</Button>
              </div>
              )}

              {/* Step 3 — Review and send */}
              {flowStep === 3 && (
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] p-4 space-y-4">
                <h2 className="text-body-lg font-semibold">Review and send</h2>
                <dl className="space-y-3 text-body">
                  <div><dt className="text-caption font-medium text-[var(--text-muted)]">From</dt>
                    <dd>{sender.fromName || profileBusinessName || 'Your business'}{senderMailbox ? ` <${senderMailbox}>` : ' — no Gmail inbox connected'}</dd></div>
                  <div><dt className="text-caption font-medium text-[var(--text-muted)]">To</dt>
                    <dd>{audienceChosen
                      ? `${audienceName}${targetRecipientCount != null ? ` · ${targetRecipientCount.toLocaleString()} people` : ' · counted exactly at send'}`
                      : 'No audience chosen'}</dd></div>
                  <div><dt className="text-caption font-medium text-[var(--text-muted)]">Subject</dt>
                    <dd>{activeSubjectA || '(no subject)'}</dd></div>
                  <div><dt className="text-caption font-medium text-[var(--text-muted)]">Gmail allowance</dt>
                    <dd>{outreachCapacity
                      ? `${outreachCapacity.activeMailboxes} active inbox${outreachCapacity.activeMailboxes === 1 ? '' : 'es'} · Stone cap ${outreachCapacity.defaultDailySendLimit ?? 40}/day per inbox (${outreachCapacity.totalDailyLimit ?? 40}/day total). Larger audiences spread over business days. Google allows up to 2,000/day on paid Workspace, 500 on trial/personal.`
                      : 'Checking your mailbox…'}</dd></div>
                  <div><dt className="text-caption font-medium text-[var(--text-muted)]">Footer</dt>
                    <dd>{postalAddress ? `${profileBusinessName ? `${profileBusinessName} · ` : ''}${postalAddress} · Unsubscribe link` : 'Postal address missing — add it in Profile before sending.'}</dd></div>
                </dl>
                {reviewBlockers.length > 0 ? (
                  <div className="space-y-1">
                    {reviewBlockers.map((b) => <p key={b} className="text-body font-medium">{b}</p>)}
                  </div>
                ) : (
                  <p className="text-body text-[var(--text-muted)]">Everything checks out. Send a test first, or send now / schedule.</p>
                )}
                <div className="flex items-center gap-2 flex-wrap">
                  <Button onClick={() => setShowTestEmailModal(true)}>Send test</Button>
                  <Button variant="primary" disabled={reviewBlockers.length > 0} title={reviewBlockers[0]}
                    onClick={() => setShowSendModal(true)}>Send or schedule</Button>
                  <Button onClick={() => setFlowStep(1)}>Back to Audience</Button>
                </div>
              </div>
              )}

              {flowStep === 2 && (<>
              {/* ── DRIP SEQUENCE STEP TABS & VISUAL TIMELINE ROADMAP ──────── */}
              {campaignType === 'drip' && (
                <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] p-5 space-y-4">
                  {/* Sequence Header Bar */}
                  <div className="flex items-center justify-between flex-wrap gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-[var(--radius-card)] bg-[var(--ds-warning-bg)] border border-transparent flex items-center justify-center text-[var(--ds-warning)]">
                        <Flame className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-body-lg font-semibold text-text-main">
                            Sequence Timeline & Roadmap
                          </span>
                          <span className="px-2 py-0.5 rounded-full text-caption font-semibold bg-[var(--surface-hover)] text-[var(--text-main)] border border-transparent">
                            {dripSteps.length} Touchpoint{dripSteps.length !== 1 ? 's' : ''}
                          </span>
                        </div>
                        <p className="text-caption text-text-muted mt-0.5">
                          {totalSequenceDays === 0
                            ? 'All emails send immediately on campaign trigger'
                            : `Full automated outreach spans ~${totalSequenceDays} days · Stops automatically when contact replies`}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">

                      <Button
                        onClick={handleAddDripStep}
                        className="flex items-center gap-1.5 text-caption font-semibold text-[var(--text-main)] hover:text-white bg-[var(--surface-hover)] hover:bg-[var(--ds-button-bg)] border border-transparent px-3 py-1.5 rounded-lg transition-colors duration-100 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Email Step</span>
                      </Button>
                    </div>
                  </div>

                  {/* Visual Roadmap Flow */}
                  <div className="flex items-stretch gap-2 overflow-x-auto pb-2 pt-1 styled-scrollbar">
                    {dripSteps.map((step, idx) => {
                      const isActive = activeStepIndex === idx;
                      const cumDay = cumulativeDays[idx] || 0;
                      return (
                        <React.Fragment key={step.id}>
                          {/* Delay connector badge between steps */}
                          {idx > 0 && (
                            <div className="flex flex-col items-center justify-center px-1 text-center shrink-0">
                              <span className="text-caption font-semibold text-[var(--text-main)]/80 bg-[var(--surface-hover)] border border-transparent px-2 py-0.5 rounded-md shadow-xs">
                                +{step.delayDays || 0}d
                              </span>
                              <div className="w-8 h-px bg-border/60 my-1" />
                            </div>
                          )}

                          {/* Step card */}
                          <div
                            onClick={() => setActiveStepIndex(idx)}
                            className={`flex flex-col justify-between p-3 rounded-[var(--radius-card)] cursor-pointer border transition-colors duration-100 shrink-0 w-48 min-w-[190px] group ${
                              isActive
                                ? 'bg-[var(--surface-hover)] border-transparent  ring-2 ring-transparent'
                                : 'bg-[var(--surface)] border-[var(--border)] hover:bg-surface-hover hover:border-border text-text-muted hover:text-text-main'
                            }`}
                          >
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1.5">
                                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-caption font-semibold ${
                                    isActive ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)]' : 'bg-surface-hover border border-border text-text-main'
                                  }`}>
                                    {step.stepNumber || idx + 1}
                                  </span>
                                  <span className={`text-caption font-semibold truncate ${isActive ? 'text-[var(--text-main)]' : 'text-text-main'}`}>
                                    {idx === 0 ? 'Email 1 (Initial)' : `Email ${idx + 1} (Follow-up)`}
                                  </span>
                                </div>

                                <div className="flex items-center gap-0.5 opacity-80 group-hover:opacity-100">
                                  {idx > 0 && (
                                    <Button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleMoveStep(idx, idx - 1);
                                      }}
                                      className="p-0.5 hover:text-[var(--text-main)] rounded text-caption"
                                      title="Move earlier"
                                    >
                                      ←
                                    </Button>
                                  )}
                                  {idx < dripSteps.length - 1 && (
                                    <Button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleMoveStep(idx, idx + 1);
                                      }}
                                      className="p-0.5 hover:text-[var(--text-main)] rounded text-caption"
                                      title="Move later"
                                    >
                                      →
                                    </Button>
                                  )}
                                  {dripSteps.length > 1 && (
                                    <Button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleRemoveDripStep(idx);
                                      }}
                                      className="p-0.5 hover:text-[var(--ds-danger)] rounded text-text-muted"
                                      title="Delete step"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </Button>
                                  )}
                                </div>
                              </div>

                              <p className="text-caption font-medium text-text-main truncate leading-snug">
                                {step.subject || '(Untitled Email Subject)'}
                              </p>
                            </div>

                            <div className="mt-2 pt-2 border-t border-[var(--border)] flex items-center justify-between text-caption text-text-muted">
                              <span>
                                {idx === 0 ? 'Day 0 (Launch)' : `Day ~${cumDay} (+${step.delayDays}d)`}
                              </span>
                              {step.stopOnReply !== false && (
                                <span className="text-[var(--ds-success)] font-medium">✓ Stop on reply</span>
                              )}
                            </div>
                          </div>
                        </React.Fragment>
                      );
                    })}
                  </div>

                  {/* Active Step Timing & Reply Rules Configuration */}
                  {activeStepIndex > 0 && (
                    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] p-3.5 flex items-center justify-between flex-wrap gap-3">
                      <div className="flex items-center gap-2.5 text-caption text-text-muted font-medium flex-wrap">
                        <div className="flex items-center gap-1.5 text-[var(--text-main)] font-semibold">
                          <Clock className="w-3.5 h-3.5" />
                          <span>Timing for Email #{activeStepIndex + 1}:</span>
                        </div>
                        <span>Send follow-up</span>
                        <input
                          type="number"
                          min="0"
                          max="90"
                          value={dripSteps[activeStepIndex]?.delayDays ?? 2}
                          onChange={e => updateActiveStep({ delayDays: parseInt(e.target.value) || 0 })}
                          className="w-14 bg-surface border border-[var(--border)] rounded-lg px-2 py-1 text-center text-text-main font-semibold text-caption focus:border-[var(--text-muted)]"
                        />
                        <span>day(s) &</span>
                        <input
                          type="number"
                          min="0"
                          max="23"
                          value={dripSteps[activeStepIndex]?.delayHours ?? 0}
                          onChange={e => updateActiveStep({ delayHours: parseInt(e.target.value) || 0 })}
                          className="w-14 bg-surface border border-[var(--border)] rounded-lg px-2 py-1 text-center text-text-main font-semibold text-caption focus:border-[var(--text-muted)]"
                        />
                        <span>hour(s) after previous email</span>
                      </div>

                      <div className="flex items-center gap-4 text-caption font-medium">
                        <label className="flex items-center gap-1.5 text-text-muted hover:text-text-main cursor-pointer">
                          <input
                            type="checkbox"
                            checked={dripSteps[activeStepIndex]?.threadWithPrevious ?? true}
                            onChange={e => updateActiveStep({ threadWithPrevious: e.target.checked })}
                            className="accent-primary rounded"
                          />
                          <span>Thread as reply (Re:...)</span>
                        </label>

                        <label className="flex items-center gap-1.5 text-text-muted hover:text-text-main cursor-pointer">
                          <input
                            type="checkbox"
                            checked={dripSteps[activeStepIndex]?.stopOnReply ?? true}
                            onChange={e => updateActiveStep({ stopOnReply: e.target.checked })}
                            className="accent-primary rounded"
                          />
                          <span>Stop if contact replies</span>
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ── SUBJECT LINE & MERGE TAG CHIPS ───────────────────────── */}
              <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] p-4 space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-caption font-medium text-text-muted flex items-center gap-1.5">
                      {abTestEnabled ? (
                        <>
                          <span className={`px-1.5 py-0.2 rounded text-caption font-semibold ${activeVariant === 'A' ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)]' : 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)]'}`}>
                            Variant {activeVariant}
                          </span>
                          <span>Subject Line</span>
                        </>
                      ) : (
                        campaignType === 'drip' ? `Step ${activeStepIndex + 1} Subject Line` : 'Subject Line'
                      )}
                    </label>
                    <span className="text-caption text-text-muted">Use merge tags for personalization</span>
                  </div>
                  <TextField
                    value={
                      abTestEnabled
                        ? (activeVariant === 'A' ? (campaignType === 'drip' ? (dripSteps[activeStepIndex]?.subject || '') : subject) : subjectB)
                        : (campaignType === 'drip' ? (dripSteps[activeStepIndex]?.subject || '') : subject)
                    }
                    onChange={e => {
                      if (abTestEnabled && activeVariant === 'B') {
                        setSubjectB(e.target.value);
                      } else if (campaignType === 'drip') {
                        updateActiveStep({ subject: e.target.value });
                      } else {
                        setSubject(e.target.value);
                      }
                    }}
                    placeholder="e.g. Quick question about your quote"
                    className="w-full bg-surface border border-[var(--border)] rounded-[var(--radius-card)] px-3.5 py-2 text-body text-text-main placeholder:text-text-muted/40 focus:outline-none focus:border-[var(--text-muted)] transition-colors duration-100 hover:border-border font-medium"
                  />
                </div>

                {/* Optional Preview Preheader Text */}
                {(
                  <div>
                    <label className="block text-caption font-medium text-text-muted mb-1">
                      Preview text (optional)
                    </label>
                    <input
                      value={activeVariant === 'A' ? previewTextA : previewTextB}
                      onChange={e => {
                        if (activeVariant === 'A') setPreviewTextA(e.target.value);
                        else setPreviewTextB(e.target.value);
                      }}
                      placeholder="Brief teaser text shown in inbox inbox list..."
                      className="w-full bg-surface border border-[var(--border)] rounded-[var(--radius-card)] px-3 py-1.5 text-caption text-text-main placeholder:text-text-muted/40 focus:outline-none focus:border-[var(--text-muted)]"
                    />
                  </div>
                )}

              </div>

              {/* ── EMAIL BODY EDITOR ────────────────────────────────────── */}
              <div className="flex-1 flex flex-col bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-card)] p-4 min-h-[360px]">
                <div className="flex items-center justify-between mb-3">
                  <label className="text-caption font-medium text-text-muted flex items-center gap-1.5">
                    {abTestEnabled ? (
                      <>
                        <span className={`px-1.5 py-0.2 rounded text-caption font-semibold ${activeVariant === 'A' ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)]' : 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)]'}`}>
                          Variant {activeVariant}
                        </span>
                        <span>Email Message Body</span>
                      </>
                    ) : (
                      campaignType === 'drip' ? `Step ${activeStepIndex + 1} Email Message` : 'Email Message'
                    )}
                  </label>
                </div>

                <div className="relative mb-2">
                  <Button aria-haspopup="menu" aria-expanded={insertFieldOpen}
                    onClick={() => setInsertFieldOpen(!insertFieldOpen)}>Insert field</Button>
                  {insertFieldOpen && (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setInsertFieldOpen(false)} />
                      <div role="menu" aria-label="Insert field" className="absolute left-0 top-full mt-1.5 z-50 min-w-[240px] py-1.5 bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] shadow-[var(--shadow-luxury)]">
                        {MERGE_TAGS.map((m) => (
                          <Button key={m.tag} role="menuitem" title={m.tag}
                            className="w-full justify-start whitespace-normal h-auto min-h-[var(--ds-control-h)] px-3"
                            onClick={() => { insertVariable(m.tag); setInsertFieldOpen(false); }}>
                            {m.label}
                          </Button>
                        ))}
                      </div>
                    </>
                  )}
                  {badFields.length > 0 && (
                    <span className="ml-2 text-caption font-medium">Unknown field: {badFields.join(', ')} — fix it before sending.</span>
                  )}
                </div>

                <TextAreaField
                  ref={activeTextareaRef}
                  value={
                    abTestEnabled
                      ? (activeVariant === 'A' ? (campaignType === 'drip' ? (dripSteps[activeStepIndex]?.body || '') : bodyHtml) : bodyHtmlB)
                      : (campaignType === 'drip' ? (dripSteps[activeStepIndex]?.body || '') : bodyHtml)
                  }
                  onChange={e => {
                    if (abTestEnabled && activeVariant === 'B') {
                      setBodyHtmlB(e.target.value);
                    } else if (campaignType === 'drip') {
                      updateActiveStep({ body: e.target.value });
                    } else {
                      setBodyHtml(e.target.value);
                    }
                  }}
                  rows={16}
                  placeholder={`Hi {{contact.first_name | fallback:"there"}},\n\nWrite your email message naturally here. Paragraphs and line breaks will format cleanly for your recipients.\n\nBest,\n[Your name]`}
                  className="w-full flex-1 bg-surface border border-[var(--border)] rounded-[var(--radius-card)] p-4 text-body-lg text-text-main focus:outline-none focus:border-[var(--text-muted)] font-sans leading-relaxed resize-none "
                />
              </div>
              </>)}
            </div>
          )}

          {/* Right Column: Preview */}
          {flowStep !== 1 && (viewMode === 'preview' || viewMode === 'split') && (
            <div className={`${viewMode === 'split' ? 'w-1/2 hidden md:flex' : 'w-full flex'} bg-[var(--bg)] flex-col p-4 min-w-0`}>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2 text-body text-text-main font-semibold">
                  <Eye className="w-4 h-4 text-[var(--text-main)]" /> Preview
                  {campaignType === 'drip' && (
                    <span className="text-caption font-semibold px-2 py-0.5 rounded-full bg-[var(--surface-hover)] text-[var(--text-main)] border border-transparent ml-1">
                      Step {activeStepIndex + 1} of {dripSteps.length}
                    </span>
                  )}
                  {abTestEnabled && (
                    <div className="flex items-center bg-[var(--surface-hover)] border border-transparent rounded-lg p-0.5 ml-2">
                      <Button
                        onClick={() => setPreviewVariant('A')}
                        className={`px-2 py-0.5 rounded text-caption font-semibold transition-colors duration-100 ${
                          previewVariant === 'A' ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)]' : 'text-text-main hover:text-white'
                        }`}
                      >
                        Variant A
                      </Button>
                      <Button
                        onClick={() => setPreviewVariant('B')}
                        className={`px-2 py-0.5 rounded text-caption font-semibold transition-colors duration-100 ${
                          previewVariant === 'B' ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)]' : 'text-text-main hover:text-white'
                        }`}
                      >
                        Variant B
                      </Button>
                    </div>
                  )}
                </div>

                {/* Device Switcher */}
                <div className="flex items-center bg-surface border border-[var(--border)] rounded-lg p-0.5">
                  <Button
                    onClick={() => setPreviewDevice('desktop')}
                    className={`p-1.5 rounded text-caption transition-colors duration-100 ${
                      previewDevice === 'desktop' ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)]' : 'text-text-muted hover:text-text-main'
                    }`}
                    title="Desktop Preview"
                  >
                    <Monitor className="w-3.5 h-3.5" />
                  </Button>
                  <Button
                    onClick={() => setPreviewDevice('mobile')}
                    className={`p-1.5 rounded text-caption transition-colors duration-100 ${
                      previewDevice === 'mobile' ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)]' : 'text-text-muted hover:text-text-main'
                    }`}
                    title="Mobile Preview"
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>

              {/* Email Frame Container */}
              <div className="flex-1 flex justify-center items-stretch overflow-hidden">
                <div
                  className={`bg-surface rounded-[var(--radius-panel)] border border-[var(--border)] overflow-hidden flex flex-col transition-colors duration-100 duration-300 ${
                    previewDevice === 'mobile' ? 'w-[375px] max-h-[640px]' : 'w-full'
                  }`}
                >
                  {/* Header preview bar */}
                  <div className="bg-[var(--surface-hover)] px-4 py-3 border-b border-[var(--border)] text-caption space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-text-muted w-14 font-medium">From:</span>
                      <span className="text-text-main font-semibold truncate">
                        {(previewVariant === 'B' && fromNameB) ? fromNameB : (sender.fromName || profileBusinessName || 'Your business')}{senderMailbox ? ` <${senderMailbox}>` : ' (connect Gmail to send)'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-text-muted w-14 font-medium">Subject:</span>
                      <span className="text-text-main font-semibold truncate">
                        {replacePreviewPlaceholders(previewVariant === 'B' ? activeSubjectB : (activeSubjectA || '(No subject line)'))}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-text-muted w-14 font-medium">To:</span>
                      <span className="text-text-muted">Sample recipient (personalization shown with sample values)</span>
                    </div>
                  </div>

                  {/* Rendered HTML inside iframe */}
                  <iframe
                    srcDoc={previewVariant === 'B' ? previewHtmlB : previewHtmlA}
                    title="Live Email Preview"
                    className="w-full flex-1 bg-white border-0"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ── A/B SPLIT SETTINGS MODAL ─────────────────────────────────────── */}
        {showABSettingsModal && (
          <div className="fixed inset-0 bg-[var(--ds-overlay)] z-50 flex items-center justify-center p-4">
            <div className="bg-surface border border-[var(--border)] rounded-[var(--radius-modal)] w-full max-w-lg p-4 space-y-4">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[var(--surface-hover)] border border-transparent flex items-center justify-center text-text-main">
                    <Split className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-text-main text-base">A/B Split Test Configuration</h3>
                    <p className="text-caption text-text-muted">Configure split distribution, winning metrics, and evaluation timeline.</p>
                  </div>
                </div>
                <Button onClick={() => setShowABSettingsModal(false)} className="p-1 rounded-lg text-text-muted hover:text-text-main">
                  <X className="w-5 h-5" />
                </Button>
              </div>

              {/* Audience Distribution Slider */}
              <div className="space-y-3 bg-surface-hover/40 border border-[var(--border)] rounded-[var(--radius-card)] p-4">
                <div className="flex items-center justify-between">
                  <label className="text-caption font-semibold text-text-main">Audience Split Distribution</label>
                  <span className="text-caption font-semibold text-text-main bg-[var(--surface-hover)] border border-transparent px-2 py-0.5 rounded-full">
                    {abSplitPct >= 100 ? '50% / 50% (Full Audience)' : `${abSplitPct}% Test Sample (${Math.round(abSplitPct/2)}% A / ${Math.round(abSplitPct/2)}% B)`}
                  </span>
                </div>

                <input
                  type="range"
                  min="10"
                  max="100"
                  step="10"
                  value={abSplitPct}
                  onChange={e => setAbSplitPct(parseInt(e.target.value) || 50)}
                  className="w-full accent-primary cursor-pointer"
                />

                <div className="flex justify-between text-caption text-text-muted font-semibold">
                  <span>10% Sample</span>
                  <span>50% Split</span>
                  <span>100% Full (50/50)</span>
                </div>

                {abSplitPct < 100 && (
                  <p className="text-caption text-text-muted bg-[var(--surface-hover)] p-2.5 rounded-lg border border-transparent">
                    💡 <strong>{100 - abSplitPct}% of audience</strong> will be held in reserve. Once a winning variant is determined, it will automatically roll out to the remaining contacts.
                  </p>
                )}
              </div>

              {/* Winning Metric Selection */}
              <div className="space-y-2">
                <label className="block text-caption font-semibold text-text-main">Winning Criteria Metric</label>
                <div className="grid grid-cols-2 gap-3">
                  <div
                    onClick={() => setAbWinnerMetric('open_rate')}
                    className={`p-3 rounded-[var(--radius-card)] border cursor-pointer transition-colors duration-100 ${
                      abWinnerMetric === 'open_rate'
                        ? 'border-transparent bg-[var(--surface-hover)]'
                        : 'border-[var(--border)] bg-surface hover:border-border'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold text-caption text-text-main mb-1">
                      <Eye className="w-4 h-4 text-text-main" />
                      <span>Highest Open Rate</span>
                    </div>
                    <p className="text-caption text-text-muted">Best for testing subject lines & preview texts.</p>
                  </div>

                  <div
                    onClick={() => setAbWinnerMetric('click_rate')}
                    className={`p-3 rounded-[var(--radius-card)] border cursor-pointer transition-colors duration-100 ${
                      abWinnerMetric === 'click_rate'
                        ? 'border-transparent bg-[var(--surface-hover)]'
                        : 'border-[var(--border)] bg-surface hover:border-border'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold text-caption text-text-main mb-1">
                      <MousePointer className="w-4 h-4 text-text-main" />
                      <span>Highest Click Rate</span>
                    </div>
                    <p className="text-caption text-text-muted">Best for testing email copy, CTAs & links.</p>
                  </div>
                </div>
              </div>

              {/* Evaluation Window & Auto-Rollout */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-caption font-medium text-text-muted mb-1">Evaluation Window</label>
                  <select
                    value={abEvalHours}
                    onChange={e => setAbEvalHours(parseInt(e.target.value) || 24)}
                    className="w-full bg-surface border border-[var(--border)] rounded-[var(--radius-card)] px-3 py-2 text-caption font-semibold text-text-main"
                  >
                    <option value={1}>1 Hour</option>
                    <option value={4}>4 Hours</option>
                    <option value={24}>24 Hours (Recommended)</option>
                    <option value={48}>48 Hours</option>
                    <option value={72}>72 Hours</option>
                  </select>
                </div>

                <div>
                  <label className="block text-caption font-medium text-text-muted mb-1">Winner Auto-Rollout</label>
                  <label className="flex items-center gap-2 mt-2 cursor-pointer text-caption font-medium text-text-main">
                    <input
                      type="checkbox"
                      checked={abAutoRollout}
                      onChange={e => setAbAutoRollout(e.target.checked)}
                      className="accent-primary w-4 h-4"
                    />
                    <span>Auto-send winner to rest</span>
                  </label>
                </div>
              </div>

              <div className="pt-2 border-t border-[var(--border)] flex justify-end">
                <Button
                  onClick={() => {
                    setShowABSettingsModal(false);
                    toast('success', 'A/B Config Saved', 'A/B Split Testing settings updated.');
                  }}
                  className="px-5 py-2 bg-[var(--ds-button-bg)] hover:bg-[var(--ds-button-hover)] text-[var(--ds-button-text)] rounded-lg text-caption font-semibold transition-colors duration-100"
                >
                  Apply Settings
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* ── SENDER & DRIP FEED SETTINGS DRAWER ───────────────────────────── */}
        {showSettingsDrawer && (
          <div className="fixed inset-0 bg-[var(--ds-overlay)] z-50 flex items-center justify-end">
            <div className="w-full max-w-md h-full bg-surface border-l border-[var(--border)] shadow-2xl flex flex-col p-4 space-y-4 overflow-y-auto">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-4">
                <div className="flex items-center gap-2">
                  <Sliders className="w-5 h-5 text-[var(--text-main)]" />
                  <h3 className="font-semibold text-text-main text-base">Sender & Drip Settings</h3>
                </div>
                <Button
                  onClick={() => setShowSettingsDrawer(false)}
                  className="p-1.5 rounded-lg text-text-muted hover:text-text-main hover:bg-surface-hover"
                >
                  <X className="w-5 h-5" />
                </Button>
              </div>

              {/* Sender Identity */}
              <div className="space-y-4">
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[var(--text-main)]" />
                  <span className="text-body-lg font-semibold text-text-main">Sender Profile</span>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-caption font-medium text-text-muted mb-1">From Name (Variant A)</label>
                    <input
                      value={sender.fromName}
                      onChange={e => setSender({ ...sender, fromName: e.target.value })}
                      placeholder="e.g. Jack from Stone AIO"
                      className="w-full bg-surface-hover border border-[var(--border)] rounded-[var(--radius-card)] px-3.5 py-2 text-caption text-text-main focus:outline-none focus:border-[var(--text-muted)]"
                    />
                  </div>
                  {abTestEnabled && (
                    <div>
                      <label className="block text-caption font-medium text-text-muted mb-1">From Name (Variant B)</label>
                      <input
                        value={fromNameB}
                        onChange={e => setFromNameB(e.target.value)}
                        placeholder="e.g. Jack Stone | Growth Partner"
                        className="w-full bg-surface-hover border border-transparent rounded-[var(--radius-card)] px-3.5 py-2 text-caption text-text-main focus:outline-none focus:border-[var(--text-muted)]"
                      />
                    </div>
                  )}
                  {/* Native Outreach Mailbox Pool Status */}
                  <div className="p-3.5 rounded-[var(--radius-card)] border border-border/70 bg-[var(--surface-hover)] space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <Mail className="w-4 h-4 text-[var(--text-main)]" />
                        <span className="text-body-lg font-semibold text-text-main">Outreach Mailbox Pool</span>
                      </div>
                      <Button
                        type="button"
                        onClick={() => navigate('/settings?tab=outreach')}
                        className="text-caption text-[var(--text-main)] hover:underline font-semibold"
                      >
                        Manage Inboxes &rarr;
                      </Button>
                    </div>

                    {outreachCapacity && outreachCapacity.activeMailboxes > 0 ? (
                      <div className="space-y-2">
                        <div className="p-2.5 rounded-lg bg-surface border border-[var(--border)] space-y-1">
                          <div className="flex items-center justify-between text-caption">
                            <span className="font-semibold text-text-main flex items-center gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5 text-[var(--ds-success)]" />
                              {outreachCapacity.activeMailboxes} Connected {outreachCapacity.activeMailboxes === 1 ? 'Inbox' : 'Inboxes'}
                            </span>
                            <span className="font-semibold text-[var(--ds-success)] text-caption">
                              {outreachCapacity.totalDailyLimit} sends/day
                            </span>
                          </div>
                          <div className="text-caption text-text-muted">
                            Sends rotate across these inboxes, least-used first — the From address can be any of them:{' '}
                            {outreachCapacity.mailboxes?.filter((m: any) => m.email).map((m: any) => `${m.email} (${m.sentTodayCount}/${m.dailySendLimit} today)`).join(', ')}
                          </div>
                        </div>
                        <div className="text-caption text-text-muted flex items-center gap-1.5 flex-wrap">
                          <span>Stone cap: {outreachCapacity.defaultDailySendLimit ?? 40}/day per inbox</span>
                          <span>•</span>
                          <span>90–180s human pacing</span>
                          <span>•</span>
                          <span>Stop-on-reply</span>
                        </div>
                      </div>
                    ) : (
                      <div className="p-3 rounded-lg bg-[var(--ds-warning-bg)] border border-transparent space-y-2">
                        <div className="flex items-center gap-1.5 text-caption font-semibold text-[var(--ds-warning)]">
                          <AlertCircle className="w-3.5 h-3.5" /> No Connected Mailboxes
                        </div>
                        <p className="text-caption text-text-muted leading-relaxed">
                          Connect your Google Workspace (Gmail) inbox in Settings to send authentic campaigns from your domain.
                        </p>
                        <Button
                          type="button"
                          onClick={() => navigate('/settings?tab=outreach')}
                          className="w-full px-3 py-1.5 bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] text-caption font-semibold rounded-lg hover:opacity-90 transition-opacity"
                        >
                          Connect Mailbox in Settings
                        </Button>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-caption font-medium text-text-muted mb-1">Reply-To Address (Optional)</label>
                    <input
                      value={sender.replyTo}
                      onChange={e => setSender({ ...sender, replyTo: e.target.value })}
                      placeholder="e.g. replies@yourcompany.com"
                      className="w-full bg-surface-hover border border-[var(--border)] rounded-[var(--radius-card)] px-3.5 py-2 text-caption text-text-main focus:outline-none focus:border-[var(--text-muted)]"
                    />
                  </div>
                </div>
              </div>

              {/* Drip Feeding & Throttling */}
              <div className="space-y-4 pt-4 border-t border-[var(--border)]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Flame className="w-4 h-4 text-[var(--ds-warning)]" />
                    <span className="text-body-lg font-semibold text-text-main">
                      Drip Feed / Rate Limit
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={throttle.enabled}
                    onChange={e => setThrottle({ ...throttle, enabled: e.target.checked })}
                    className="accent-primary w-4 h-4 cursor-pointer"
                  />
                </div>
                <p className="text-caption text-text-muted leading-relaxed">
                  Evenly distribute outgoing emails over time to preserve sender domain reputation and prevent spam folder flags.
                </p>

                {throttle.enabled && (
                  <div className="bg-[var(--surface-hover)] border border-[var(--border)] rounded-[var(--radius-card)] p-4 space-y-4">
                    <div className="flex items-center gap-2 text-caption text-text-main">
                      <span>Send max</span>
                      <input
                        type="number"
                        min="1"
                        max="500"
                        value={throttle.rateLimit}
                        onChange={e => setThrottle({ ...throttle, rateLimit: parseInt(e.target.value) || 20 })}
                        className="w-16 bg-surface border border-[var(--border)] rounded-lg px-2 py-1 text-center font-semibold"
                      />
                      <span>emails per</span>
                      <select
                        value={throttle.unit}
                        onChange={e => setThrottle({ ...throttle, unit: e.target.value as any })}
                        className="bg-surface border border-[var(--border)] rounded-lg px-2 py-1 font-semibold"
                      >
                        <option value="hour">Hour</option>
                        <option value="day">Day</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-caption font-medium text-text-muted mb-1.5">Sending Window</label>
                      <div className="flex items-center gap-2 text-caption">
                        <input
                          type="time"
                          value={throttle.startHour}
                          onChange={e => setThrottle({ ...throttle, startHour: e.target.value })}
                          className="bg-surface border border-[var(--border)] rounded-lg px-2 py-1"
                        />
                        <span className="text-text-muted">to</span>
                        <input
                          type="time"
                          value={throttle.endHour}
                          onChange={e => setThrottle({ ...throttle, endHour: e.target.value })}
                          className="bg-surface border border-[var(--border)] rounded-lg px-2 py-1"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Engagement & Click Tracking */}
              <div className="space-y-4 pt-4 border-t border-[var(--border)]">
                <div className="flex items-center gap-2">
                  <MousePointer className="w-4 h-4 text-[var(--text-main)]" />
                  <span className="text-body-lg font-semibold text-text-main">
                    Engagement & Tracking
                  </span>
                </div>
                <p className="text-caption text-text-muted leading-relaxed">
                  Track opens and link clicks to view conversion metrics in Campaign Analytics and trigger automated CRM workflows.
                </p>

                <div className="bg-[var(--surface-hover)] border border-[var(--border)] rounded-[var(--radius-card)] p-4 space-y-3">
                  <label className="flex items-center justify-between cursor-pointer">
                    <div>
                      <div className="text-caption font-semibold text-text-main">Track Link Clicks</div>
                      <div className="text-caption text-text-muted">Record every URL click and update contact engagement score</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={tracking.clicks}
                      onChange={e => setTracking({ ...tracking, clicks: e.target.checked })}
                      className="accent-primary w-4 h-4 cursor-pointer ml-3 shrink-0"
                    />
                  </label>

                  <div className="border-t border-[var(--border)]" />

                  <label className="flex items-center justify-between cursor-pointer">
                    <div>
                      <div className="text-caption font-semibold text-text-main">Track Email Opens</div>
                      <div className="text-caption text-text-muted">Embed invisible 1x1 pixel to measure open rates</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={tracking.opens}
                      onChange={e => setTracking({ ...tracking, opens: e.target.checked })}
                      className="accent-primary w-4 h-4 cursor-pointer ml-3 shrink-0"
                    />
                  </label>
                </div>
              </div>

              <div className="pt-4 border-t border-[var(--border)]">
                <Button
                  onClick={() => {
                    setShowSettingsDrawer(false);
                    toast('success', 'Settings Applied', 'Sender, drip feeding, and tracking preferences configured.');
                  }}
                  className="w-full py-2.5 bg-[var(--ds-button-bg)] hover:bg-[var(--ds-button-hover)] text-[var(--ds-button-text)] rounded-lg text-body font-semibold transition-colors duration-100"
                >
                  Save Settings
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* ── SEQUENCE TEMPLATES MODAL ────────────────────────────────────── */}
        {showTemplateModal && (
          <div className="fixed inset-0 bg-[var(--ds-overlay)] z-50 flex items-center justify-center p-4">
            <div className="bg-surface border border-[var(--border)] rounded-[var(--radius-modal)] w-full max-w-2xl overflow-hidden flex flex-col max-h-[85vh]">
              <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)]">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[var(--surface-hover)] flex items-center justify-center text-[var(--text-main)] border border-transparent">
                    <Layers className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-semibold text-text-main text-base">Outreach & Drip Sequence Starters</h3>
                    <p className="text-caption text-text-muted">Select a proven pre-built sequence to populate all steps instantly.</p>
                  </div>
                </div>
                <Button onClick={() => setShowTemplateModal(false)} className="p-1 rounded-lg text-text-muted hover:text-text-main">
                  <X className="w-5 h-5" />
                </Button>
              </div>

              <div className="p-4 overflow-y-auto space-y-3">
                {SEQUENCE_TEMPLATES.map(tpl => (
                  <div
                    key={tpl.id}
                    onClick={() => applyTemplate(tpl)}
                    className="p-4 rounded-[var(--radius-card)] border border-[var(--border)] hover:border-[var(--text-muted)] bg-[var(--surface-hover)] hover:bg-[var(--surface-hover)] cursor-pointer transition-colors duration-100 space-y-2 group"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-text-main text-body-lg  transition-colors">
                          {tpl.title}
                        </span>
                        <span className="text-caption font-semibold px-2 py-0.5 rounded-full bg-[var(--surface-hover)] text-[var(--text-main)] border border-transparent">
                          {tpl.steps.length} Steps
                        </span>
                      </div>
                      <span className="text-caption font-semibold text-text-muted bg-surface border border-border px-2 py-0.5 rounded-md">
                        {tpl.tag}
                      </span>
                    </div>
                    <p className="text-caption text-text-muted">{tpl.description}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ── TEST EMAIL MODAL ────────────────────────────────────────────── */}
        {showTestEmailModal && (
          <div className="fixed inset-0 bg-[var(--ds-overlay)] z-50 flex items-center justify-center p-4">
            <div className="bg-surface border border-[var(--border)] rounded-[var(--radius-modal)] w-full max-w-md p-4 space-y-4">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
                <div className="flex items-center gap-2">
                  <Send className="w-4 h-4 text-[var(--ds-success)]" />
                  <h3 className="font-semibold text-text-main text-base">Send Test Preview</h3>
                </div>
                <Button onClick={() => setShowTestEmailModal(false)} className="text-text-muted hover:text-text-main">
                  <X className="w-5 h-5" />
                </Button>
              </div>

              <p className="text-caption text-text-muted">
                Send a live sample copy of this email to your inbox with sample merge values populated.
              </p>

              {abTestEnabled && (
                <div className="space-y-2 bg-[var(--surface-hover)] p-3 rounded-[var(--radius-card)] border border-[var(--border)]">
                  <label className="block text-caption font-medium text-text-muted">Which variant to test?</label>
                  <div className="grid grid-cols-3 gap-2">
                    <Button
                      onClick={() => setTestEmailVariant('A')}
                      className={`py-1.5 px-2 rounded-lg text-caption font-semibold border transition-colors duration-100 ${
                        testEmailVariant === 'A' ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent' : 'bg-surface border-border text-text-muted'
                      }`}
                    >
                      Variant A
                    </Button>
                    <Button
                      onClick={() => setTestEmailVariant('B')}
                      className={`py-1.5 px-2 rounded-lg text-caption font-semibold border transition-colors duration-100 ${
                        testEmailVariant === 'B' ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent' : 'bg-surface border-border text-text-muted'
                      }`}
                    >
                      Variant B
                    </Button>
                    <Button
                      onClick={() => setTestEmailVariant('both')}
                      className={`py-1.5 px-2 rounded-lg text-caption font-semibold border transition-colors duration-100 ${
                        testEmailVariant === 'both' ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] border-transparent' : 'bg-surface border-border text-text-muted'
                      }`}
                    >
                      Both (A & B)
                    </Button>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-caption font-medium text-text-muted mb-1">Recipient Email</label>
                <input
                  type="email"
                  value={testEmailAddress}
                  onChange={e => setTestEmailAddress(e.target.value)}
                  placeholder="your.email@example.com"
                  className="w-full bg-surface border border-[var(--border)] rounded-[var(--radius-card)] px-3.5 py-2 text-caption text-text-main focus:outline-none focus:border-[var(--text-muted)]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <Button onClick={() => setShowTestEmailModal(false)} >
                  Cancel
                </Button>
                <Button
                  onClick={handleSendTestEmail}
                  disabled={isSendingTest || !testEmailAddress}
                  className="px-4 py-2 bg-[var(--ds-button-bg)] hover:bg-[var(--ds-button-hover)] disabled:opacity-40 text-white rounded-lg text-caption font-semibold flex items-center gap-2 transition-colors duration-100"
                >
                  {isSendingTest ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  Send Test
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* ── SEND & SCHEDULE MODAL ───────────────────────────────────────── */}
        {showSendModal && (
          <div className="fixed inset-0 bg-[var(--ds-overlay)] z-50 flex items-center justify-center p-4">
            <div className="bg-surface border border-[var(--border)] rounded-[var(--radius-modal)] w-full max-w-md p-4 space-y-4 relative">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
                <h3 className="font-semibold text-text-main text-base flex items-center gap-2">
                  <Rocket className="w-4 h-4 text-[var(--text-main)]" /> {abTestEnabled ? 'Launch A/B Split Test' : (campaignType === 'drip' ? 'Launch Drip Sequence' : 'Launch Campaign')}
                </h3>
                <Button onClick={() => setShowSendModal(false)} className="text-text-muted hover:text-text-main p-1.5 rounded-lg hover:bg-surface-hover transition-colors">
                  <X className="w-5 h-5" />
                </Button>
              </div>

              <div className="space-y-3">
                <div className="bg-[var(--surface-hover)] border border-[var(--border)] rounded-[var(--radius-card)] p-3 text-caption space-y-1">
                  <div className="flex justify-between text-text-muted">
                    <span>Target Audience:</span>
                    <strong className="text-text-main">{hasDirectAudience ? 'Direct recipients' : (selectedSmartList?.name || 'CRM Smart List')}</strong>
                  </div>
                  <div className="flex justify-between text-text-muted">
                    <span>Total Audience:</span>
                    <strong className="text-text-main">{targetRecipientCount === null ? 'Counted exactly at send — an empty audience blocks, it never becomes everyone' : `${targetRecipientCount} contacts`}</strong>
                  </div>
                  {abTestEnabled && (
                    <div className="flex justify-between text-text-main pt-1 border-t border-[var(--border)] font-semibold">
                      <span>A/B Strategy:</span>
                      <span>{abSplitPct >= 100 ? '50/50 Split' : `${abSplitPct}% Sample Test + Holdout`}</span>
                    </div>
                  )}
                </div>

                {/* Multi-Day Delivery Schedule Projection */}
                {(() => {
                  const audienceCount = typeof targetRecipientCount === 'number'
                    ? targetRecipientCount
                    : null;
                  const capacityNum = outreachCapacity?.totalDailyLimit || 40;
                  const estimatedDays = audienceCount ? Math.max(1, Math.ceil(audienceCount / capacityNum)) : 1;
                  const activeMailboxes = outreachCapacity?.activeMailboxes || 0;

                  return (
                    <div className="space-y-2">
                      {activeMailboxes === 0 ? (
                        <div className="p-3 rounded-[var(--radius-card)] bg-[var(--ds-warning-bg)] border border-transparent text-caption space-y-2">
                          <div className="flex items-center gap-1.5 font-semibold text-[var(--ds-warning)]">
                            <AlertCircle className="w-3.5 h-3.5" /> No Active Outreach Mailbox
                          </div>
                          <p className="text-caption text-text-muted leading-relaxed">
                            You must connect at least one Google Workspace (Gmail) inbox in Settings → Email Outreach before launching.
                          </p>
                          <Button
                            type="button"
                            onClick={() => {
                              setShowSendModal(false);
                              navigate('/settings?tab=outreach');
                            }}
                            className="w-full px-3 py-1.5 bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] text-caption font-semibold rounded-lg hover:opacity-90 transition-opacity"
                          >
                            Connect Outreach Mailbox in Settings
                          </Button>
                        </div>
                      ) : (
                        <div className="p-3.5 rounded-[var(--radius-card)] bg-[var(--surface-hover)] border border-transparent space-y-2">
                          <div className="flex items-center justify-between text-caption font-semibold text-text-main">
                            <span className="flex items-center gap-1.5">
                              <Clock className="w-3.5 h-3.5 text-[var(--text-main)]" /> Multi-Day Schedule Projection
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-[var(--surface-hover)] text-[var(--text-main)] text-caption font-semibold border border-transparent">
                              {estimatedDays} {estimatedDays === 1 ? 'Business Day' : 'Business Days'}
                            </span>
                          </div>
                          <p className="text-caption text-text-muted leading-relaxed">
                            {audienceCount === null
                              ? `Your exact recipient count is resolved at send. Stone caps each inbox at ${outreachCapacity?.defaultDailySendLimit ?? 40}/day (${capacityNum}/day across your ${activeMailboxes} active inbox${activeMailboxes === 1 ? '' : 'es'}); larger audiences spread over business days.`
                              : audienceCount === 0
                                ? 'This audience is empty — sending is blocked and nobody will be emailed. Choose an audience with contacts first.'
                                : audienceCount > capacityNum
                                  ? `${audienceCount} contacts will send over ${estimatedDays} business days (${capacityNum}/day limit across your ${activeMailboxes} active inbox${activeMailboxes === 1 ? '' : 'es'}).`
                                  : `${audienceCount} contacts will send within today's remaining capacity across your ${activeMailboxes} active inbox${activeMailboxes === 1 ? '' : 'es'}.`}
                          </p>
                          <div className="text-caption text-text-muted flex items-center gap-2 pt-1.5 border-t border-[var(--border)] flex-wrap">
                            <span>90–180s human pacing</span>
                            <span>•</span>
                            <span>Mon–Fri 9am–5pm</span>
                            <span>•</span>
                            <span className="text-[var(--ds-success)] font-medium">Stops automatically on reply</span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div className="space-y-2">
                  <label className="block text-caption font-medium text-text-muted">Sending Schedule</label>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      onClick={() => setSendTiming('now')}
                      className={`p-3 rounded-[var(--radius-card)] border text-left transition-colors duration-100 ${
                        sendTiming === 'now' ? 'border-transparent bg-[var(--surface-hover)]' : 'border-[var(--border)] bg-surface'
                      }`}
                    >
                      <div className="font-semibold text-caption text-text-main flex items-center gap-1.5">
                        <Rocket className="w-3.5 h-3.5 text-[var(--text-main)]" /> Send Immediately
                      </div>
                      <p className="text-caption text-text-muted mt-1">Start dispatching right now</p>
                    </Button>

                    <Button
                      onClick={() => setSendTiming('schedule')}
                      className={`p-3 rounded-[var(--radius-card)] border text-left transition-colors duration-100 ${
                        sendTiming === 'schedule' ? 'border-transparent bg-[var(--surface-hover)]' : 'border-[var(--border)] bg-surface'
                      }`}
                    >
                      <div className="font-semibold text-caption text-text-main flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-[var(--ds-warning)]" /> Schedule for Later
                      </div>
                      <p className="text-caption text-text-muted mt-1">Pick future date and time</p>
                    </Button>
                  </div>
                </div>

                {sendTiming === 'schedule' && (
                  <div>
                    <label className="block text-caption font-medium text-text-muted mb-1">Target Date & Time (UTC)</label>
                    <input
                      type="datetime-local"
                      value={scheduledDateTime}
                      onChange={e => setScheduledDateTime(e.target.value)}
                      className="w-full bg-surface border border-[var(--border)] rounded-[var(--radius-card)] px-3.5 py-2 text-caption text-text-main focus:outline-none focus:border-[var(--text-muted)]"
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--border)]">
                <Button onClick={() => setShowSendModal(false)} >
                  Cancel
                </Button>
                <Button
                  onClick={handleConfirmSendOrSchedule}
                  disabled={isSendingOrScheduling || (!outreachCapacity || outreachCapacity.activeMailboxes === 0) || targetRecipientCount === 0}
                  title={targetRecipientCount === 0 ? 'This audience is empty — nobody would receive it. Choose an audience with contacts.' : (!outreachCapacity || outreachCapacity.activeMailboxes === 0) ? 'Connect a Gmail inbox first.' : undefined}
                  className="px-5 py-2 bg-[var(--ds-button-bg)] hover:bg-[var(--ds-button-hover)] disabled:opacity-40 text-white rounded-lg text-caption font-semibold flex items-center gap-2 transition-colors duration-100"
                >
                  {isSendingOrScheduling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Rocket className="w-3.5 h-3.5" />}
                  {sendTiming === 'now' ? 'Confirm & Send Now' : 'Confirm Schedule'}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* ── DELIVERABILITY & ANTI-SPAM PRE-FLIGHT AUDIT MODAL ──────────── */}
        {showDeliverabilityModal && (
          <div className="fixed inset-0 bg-[var(--ds-overlay)] z-50 flex items-center justify-center p-4">
            <div className="bg-surface border border-border/70 rounded-[var(--radius-modal)] w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden animate-scale-in">
              {/* Header */}
              <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)]">
                <div className="flex items-center gap-3">
                  <div
                    className="w-10 h-10 rounded-[var(--radius-card)] flex items-center justify-center font-semibold text-base"
                    style={{
                      backgroundColor: `${spamReport.badgeColor}20`,
                      color: spamReport.badgeColor,
                      border: `1px solid ${spamReport.badgeColor}40`,
                    }}
                  >
                    {spamReport.score}
                  </div>
                  <div>
                    <h3 className="font-semibold text-text-main text-base flex items-center gap-2">
                      Deliverability & Anti-Spam Pre-Flight Audit
                    </h3>
                    <p className="text-caption text-text-muted">
                      Real-time inbox placement scorecard & spam filter diagnostic
                    </p>
                  </div>
                </div>
                <Button onClick={() => setShowDeliverabilityModal(false)} className="text-text-muted hover:text-text-main">
                  <X className="w-5 h-5" />
                </Button>
              </div>

              {/* Body */}
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {/* Score Status Banner */}
                <div
                  className="p-4 rounded-[var(--radius-card)] border flex items-center justify-between"
                  style={{
                    backgroundColor: `${spamReport.badgeColor}10`,
                    borderColor: `${spamReport.badgeColor}30`,
                  }}
                >
                  <div className="flex items-center gap-3">
                    <ShieldCheck className="w-6 h-6" style={{ color: spamReport.badgeColor }} />
                    <div>
                      <div className="text-body-lg font-semibold text-text-main">
                        Inbox Placement: <span style={{ color: spamReport.badgeColor }}>{spamReport.grade}</span>
                      </div>
                      <p className="text-caption text-text-muted">
                        {spamReport.score >= 85
                          ? 'This email complies with 2024+ Gmail, Yahoo & Outlook delivery standards.'
                          : 'Fix the items below to avoid spam filters and improve inbox landing rates.'}
                      </p>
                    </div>
                  </div>
                  <span
                    className="px-3 py-1 rounded-full text-caption font-semibold"
                    style={{
                      backgroundColor: `${spamReport.badgeColor}25`,
                      color: spamReport.badgeColor,
                    }}
                  >
                    {spamReport.score}/100
                  </span>
                </div>

                {/* Metrics Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-[var(--radius-card)] bg-[var(--surface-hover)] border border-[var(--border)] space-y-1">
                    <span className="text-caption font-medium text-text-muted">Spam Words</span>
                    <div className="text-lg font-semibold text-text-main">{spamReport.metrics.spamKeywordCount}</div>
                    <div className="text-caption text-text-muted">
                      {spamReport.metrics.spamKeywordCount === 0 ? '✓ None found' : '⚠️ Flagged phrases'}
                    </div>
                  </div>

                  <div className="p-3 rounded-[var(--radius-card)] bg-[var(--surface-hover)] border border-[var(--border)] space-y-1">
                    <span className="text-caption font-medium text-text-muted">Caps Ratio</span>
                    <div className="text-lg font-semibold text-text-main">{Math.round(spamReport.metrics.capsRatio * 100)}%</div>
                    <div className="text-caption text-text-muted">
                      {spamReport.metrics.capsRatio < 0.2 ? '✓ Clean case' : '⚠️ Heavy caps'}
                    </div>
                  </div>

                  <div className="p-3 rounded-[var(--radius-card)] bg-[var(--surface-hover)] border border-[var(--border)] space-y-1">
                    <span className="text-caption font-medium text-text-muted">Exclamations</span>
                    <div className="text-lg font-semibold text-text-main">{spamReport.metrics.exclamationCount}</div>
                    <div className="text-caption text-text-muted">
                      {spamReport.metrics.exclamationCount <= 2 ? '✓ Normal density' : '⚠️ High density'}
                    </div>
                  </div>

                  <div className="p-3 rounded-[var(--radius-card)] bg-[var(--surface-hover)] border border-[var(--border)] space-y-1">
                    <span className="text-caption font-medium text-text-muted">Unsubscribe</span>
                    <div className="text-lg font-semibold text-text-main">
                      {spamReport.metrics.hasUnsubscribe ? 'Included' : 'Missing'}
                    </div>
                    <div className="text-caption text-text-muted">
                      {spamReport.metrics.hasUnsubscribe ? '✓ RFC 8058 ready' : '❌ Required by RFC'}
                    </div>
                  </div>
                </div>

                {/* Issues List */}
                <div className="space-y-3">
                  <h4 className="text-body-lg font-semibold text-text-main">
                    Diagnostic Items ({spamReport.issues.length})
                  </h4>

                  {spamReport.issues.length === 0 ? (
                    <div className="p-4 rounded-[var(--radius-card)] bg-[var(--ds-success-bg)] border border-transparent text-[var(--ds-success)] text-caption font-semibold flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4" /> No deliverability warnings found! Your email is clean.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {spamReport.issues.map((issue) => (
                        <div
                          key={issue.id}
                          className="p-3 rounded-[var(--radius-card)] bg-surface-hover/40 border border-[var(--border)] flex items-start gap-3 text-caption"
                        >
                          <span
                            className={`px-2 py-0.5 rounded text-caption font-medium shrink-0 mt-0.5 ${
                              issue.type === 'critical'
                                ? 'bg-[var(--ds-danger-bg)] text-[var(--ds-danger)] border border-transparent'
                                : issue.type === 'warning'
                                ? 'bg-[var(--ds-warning-bg)] text-[var(--ds-warning)] border border-transparent'
                                : 'bg-[var(--surface-hover)] text-[var(--text-main)] border border-transparent'
                            }`}
                          >
                            {issue.type} (-{issue.penalty} pts)
                          </span>
                          <div>
                            <div className="font-semibold text-text-main">{issue.title}</div>
                            <div className="text-text-muted mt-0.5">{issue.description}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Delivery Settings Tab */}
                <div className="space-y-4 pt-4 border-t border-[var(--border)]">
                  <h4 className="text-body-lg font-semibold text-text-main flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-[var(--text-main)]" /> Anti-Spam Drip & Pacing Protections
                  </h4>

                  <div className="space-y-3">
                    {/* Human Jitter Toggle */}
                    <div className="flex items-center justify-between p-3 rounded-[var(--radius-card)] bg-[var(--surface-hover)] border border-[var(--border)]">
                      <div>
                        <div className="text-caption font-semibold text-text-main flex items-center gap-1.5">
                          <Zap className="w-3.5 h-3.5 text-[var(--ds-warning)]" /> Randomized Human Jitter
                        </div>
                        <p className="text-caption text-text-muted">
                          Applies variable 30s–90s delays between sends to emulate natural human sending cadence.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={deliverySettings.humanJitterEnabled}
                        onChange={(e) =>
                          setDeliverySettings((prev) => ({ ...prev, humanJitterEnabled: e.target.checked }))
                        }
                        className="w-4 h-4 accent-primary rounded cursor-pointer"
                      />
                    </div>

                    {/* Sending Window Toggle */}
                    <div className="flex items-center justify-between p-3 rounded-[var(--radius-card)] bg-[var(--surface-hover)] border border-[var(--border)]">
                      <div>
                        <div className="text-caption font-semibold text-text-main flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-[var(--text-main)]" /> Business Hours Sending Window
                        </div>
                        <p className="text-caption text-text-muted">
                          Only dispatch emails Monday through Friday between 8:00 AM and 6:00 PM.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={deliverySettings.sendingWindowEnabled}
                        onChange={(e) =>
                          setDeliverySettings((prev) => ({ ...prev, sendingWindowEnabled: e.target.checked }))
                        }
                        className="w-4 h-4 accent-primary rounded cursor-pointer"
                      />
                    </div>

                    {/* Domain Throttling */}
                    <div className="flex items-center justify-between p-3 rounded-[var(--radius-card)] bg-[var(--surface-hover)] border border-[var(--border)]">
                      <div>
                        <div className="text-caption font-semibold text-text-main flex items-center gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5 text-[var(--ds-success)]" /> Domain Throttling
                        </div>
                        <p className="text-caption text-text-muted">
                          Limits maximum sends per mailbox provider (e.g. max 40 per hour to @gmail.com).
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={deliverySettings.domainThrottleEnabled}
                        onChange={(e) =>
                          setDeliverySettings((prev) => ({ ...prev, domainThrottleEnabled: e.target.checked }))
                        }
                        className="w-4 h-4 accent-primary rounded cursor-pointer"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="p-4 border-t border-[var(--border)] bg-[var(--surface)] flex justify-end">
                <Button
                  onClick={() => setShowDeliverabilityModal(false)}
                  className="px-5 py-2 bg-[var(--ds-button-bg)] hover:bg-[var(--ds-button-hover)] text-[var(--ds-button-text)] rounded-lg text-caption font-semibold  transition-colors duration-100"
                >
                  Done
                </Button>
              </div>
            </div>
          </div>
        )}

      </div>
    </>
  );
}
