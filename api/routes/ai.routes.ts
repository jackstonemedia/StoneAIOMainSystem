/**
 * AI Routes — Stone AIO
 *
 * Unified Qwen-powered AI endpoints (single launch model) for the whole platform.
 * All calls proxy securely through the backend — API key never leaves the server.
 *
 * Routes:
 *   POST /api/ai/chat              — General copilot chat with full CRM tool execution
 *   POST /api/ai/email/generate    — Write a full campaign email from a prompt
 *   POST /api/ai/email/improve     — Improve subject line or body copy
 *   POST /api/ai/email/subject     — Generate subject line ideas
 *   POST /api/ai/contact/insights  — Summarise a contact & suggest next actions
 */

import { Router, Request, Response } from 'express';
import { generateAI } from '../../packages/ai/generate.js';
import type { QwenMessage } from '../../packages/ai/qwen-client.js';
import { db } from '../../infrastructure/database/client.js';
import { executeTool, APPROVAL_REQUIRED_TOOLS, getActionLabel } from './ai-executor.js';
import {
  checkBudget,
  getUsage,
  recordUsage,
  extractUsage,
  crossedWarningThreshold,
  budgetExhaustedMessage,
  budgetWarningMessage,
} from '../services/agent/metering.js';

const router = Router();

// ── CRM tool declarations (JSON Schema) ──────────────────────────────────────

export const CRM_TOOLS = [
  {
    name: 'get_crm_dashboard',
    description: 'Get CRM dashboard metrics including total contacts, revenue, deals count, and pipeline status.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'search_contacts',
    description: 'Search contacts in the CRM by name, email, phone, tag, or status.',
    parameters: {
      type: 'object',
      properties: {
        search: { type: 'string', description: 'Search term for contact name, email, phone, or tag' },
        status: { type: 'string', description: 'Filter by contact status (e.g. Lead, Customer, Prospect)' },
      },
    },
  },
  {
    name: 'get_contact_details',
    description: 'Get detailed information for a specific contact including notes and recent events.',
    parameters: {
      type: 'object',
      properties: {
        contactId: { type: 'string', description: 'The contact ID' },
      },
      required: ['contactId'],
    },
  },
  {
    name: 'create_contact',
    description: 'Create a new contact in the CRM.',
    parameters: {
      type: 'object',
      properties: {
        firstName: { type: 'string', description: 'First name of the contact' },
        lastName: { type: 'string', description: 'Last name of the contact' },
        email: { type: 'string', description: 'Email address' },
        phone: { type: 'string', description: 'Phone number' },
        status: { type: 'string', description: 'Status (e.g. Lead, Customer, Prospect)' },
        about: { type: 'string', description: 'Notes or bio about the contact' },
      },
      required: ['firstName'],
    },
  },
  {
    name: 'update_contact',
    description: 'Update an existing contact in the CRM.',
    parameters: {
      type: 'object',
      properties: {
        contactId: { type: 'string', description: 'The ID of the contact to update' },
        firstName: { type: 'string', description: 'First name' },
        lastName: { type: 'string', description: 'Last name' },
        email: { type: 'string', description: 'Email address' },
        phone: { type: 'string', description: 'Phone number' },
        status: { type: 'string', description: 'Status' },
        about: { type: 'string', description: 'About/Notes' },
      },
      required: ['contactId'],
    },
  },
  {
    name: 'add_contact_note',
    description: 'Add an internal note to a contact.',
    parameters: {
      type: 'object',
      properties: {
        contactId: { type: 'string', description: 'The contact ID' },
        note: { type: 'string', description: 'The note text to add' },
      },
      required: ['contactId', 'note'],
    },
  },
  {
    name: 'list_deals',
    description: 'List deals / opportunities in the CRM pipeline.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'create_deal',
    description: 'Create a new deal / opportunity in the pipeline.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Deal title' },
        amount: { type: 'number', description: 'Deal value/amount in dollars' },
        contactId: { type: 'string', description: 'Associated contact ID' },
        priority: { type: 'string', description: 'Priority: low, medium, high' },
      },
      required: ['title'],
    },
  },
  {
    name: 'list_tasks',
    description: 'List tasks in the CRM.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'create_task',
    description: 'Create a new task in the CRM.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Task description / title' },
        contactId: { type: 'string', description: 'Associated contact ID' },
        priority: { type: 'string', description: 'Priority: low, medium, high' },
        dueDate: { type: 'string', description: 'Due date ISO string' },
      },
      required: ['title'],
    },
  },
  {
    name: 'send_email',
    description: 'Send an email message to a CRM contact.',
    parameters: {
      type: 'object',
      properties: {
        contactId: { type: 'string', description: 'The contact ID' },
        subject: { type: 'string', description: 'Email subject line' },
        body: { type: 'string', description: 'Email body text' },
      },
      required: ['contactId', 'subject', 'body'],
    },
  },
  {
    name: 'send_sms',
    description: 'Send an SMS text message to a CRM contact.',
    parameters: {
      type: 'object',
      properties: {
        contactId: { type: 'string', description: 'The contact ID' },
        message: { type: 'string', description: 'SMS message text' },
      },
      required: ['contactId', 'message'],
    },
  },
  {
    name: 'list_campaigns',
    description: 'List email marketing campaigns.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'create_campaign',
    description: 'Create a new email marketing campaign.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Campaign name' },
        subject: { type: 'string', description: 'Email subject line' },
        bodyHtml: { type: 'string', description: 'Email HTML content' },
      },
      required: ['name', 'subject'],
    },
  },
  // ── Phase 4 tools ──────────────────────────────────────────────────
  {
    name: 'list_inbox_conversations',
    description: 'List inbox conversations with the latest message preview.',
    parameters: {
      type: 'object',
      properties: {
        status: { type: 'string', description: 'Filter by status (e.g. open, resolved)' },
      },
    },
  },
  {
    name: 'get_inbox_messages',
    description: 'Get the messages of one inbox conversation.',
    parameters: {
      type: 'object',
      properties: {
        conversationId: { type: 'string', description: 'The inbox conversation ID' },
      },
      required: ['conversationId'],
    },
  },
  {
    name: 'list_conversations',
    description: 'List Conversations-domain threads (separate from Inbox).',
    parameters: {
      type: 'object',
      properties: {
        channel: { type: 'string', description: 'Filter by channel (e.g. sms, email)' },
        status: { type: 'string', description: 'Filter by status (e.g. open, closed)' },
      },
    },
  },
  {
    name: 'get_conversation_messages',
    description: 'Get the messages of one Conversations-domain thread.',
    parameters: {
      type: 'object',
      properties: {
        conversationId: { type: 'string', description: 'The conversation ID' },
      },
      required: ['conversationId'],
    },
  },
  {
    name: 'draft_inbox_reply',
    description: 'Draft reply text for an inbox conversation. Returns text only — it never sends anything.',
    parameters: {
      type: 'object',
      properties: {
        conversationId: { type: 'string', description: 'The inbox conversation ID' },
      },
      required: ['conversationId'],
    },
  },
  {
    name: 'get_campaign_details',
    description: 'Get one campaign with recipient counts by status. Does not send anything.',
    parameters: {
      type: 'object',
      properties: {
        campaignId: { type: 'string', description: 'The campaign ID' },
      },
      required: ['campaignId'],
    },
  },
  {
    name: 'send_campaign',
    description: 'Send an email campaign to its recipients. This is a real bulk send and always needs the user\'s exact approval first. An already-SENT campaign re-sends fresh (old recipient records are cleared).',
    parameters: {
      type: 'object',
      properties: {
        campaignId: { type: 'string', description: 'The campaign ID to send' },
      },
      required: ['campaignId'],
    },
  },
  {
    name: 'list_appointments',
    description: 'List appointments, optionally filtered by contact or date range.',
    parameters: {
      type: 'object',
      properties: {
        contactId: { type: 'string', description: 'Filter by contact ID' },
        startDate: { type: 'string', description: 'Earliest start time (ISO date)' },
        endDate: { type: 'string', description: 'Latest start time (ISO date)' },
        search: { type: 'string', description: 'Search in appointment titles' },
      },
    },
  },
  {
    name: 'create_appointment',
    description: 'Create an appointment. startTime and endTime must be valid dates.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Appointment title' },
        contactId: { type: 'string', description: 'Contact ID for the appointment' },
        startTime: { type: 'string', description: 'Start time (ISO date-time)' },
        endTime: { type: 'string', description: 'End time (ISO date-time)' },
        description: { type: 'string', description: 'Notes' },
        type: { type: 'string', description: 'Appointment type (e.g. meeting)' },
        location: { type: 'string', description: 'Location' },
      },
      required: ['startTime', 'endTime'],
    },
  },
  {
    name: 'update_deal',
    description: 'Update a deal. Only title, amount, status, pipelineStageId, contactId, priority, closeDate, and probability may change.',
    parameters: {
      type: 'object',
      properties: {
        dealId: { type: 'string', description: 'The deal ID' },
        title: { type: 'string', description: 'Deal title' },
        amount: { type: 'number', description: 'Deal value' },
        status: { type: 'string', description: 'Deal status (e.g. open, won, lost)' },
        pipelineStageId: { type: 'string', description: 'Pipeline stage ID to move the deal to' },
        contactId: { type: 'string', description: 'Contact ID' },
        priority: { type: 'string', description: 'Priority (e.g. low, medium, high)' },
        closeDate: { type: 'string', description: 'Close date (ISO date)' },
        probability: { type: 'number', description: 'Win probability 0-100' },
      },
      required: ['dealId'],
    },
  },
  {
    name: 'list_pipelines',
    description: 'List pipelines with their stages. Never creates anything.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'get_workspace_info',
    description: 'Get the workspace name, plan, agent name and mode, and displayed credit counts. Credits are displayed only and are not enforced.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'get_pipeline_summary',
    description: 'Summarize deals grouped by pipeline stage, with counts and total values.',
    parameters: { type: 'object', properties: {} },
  },
];


// ── Helpers ──────────────────────────────────────────────────────────────────

export function buildCleanMessages(history: { role: string; content: string }[], currentMessage: string): QwenMessage[] {
  const messages: QwenMessage[] = [];
  for (const h of history || []) {
    if (!h.content?.trim()) continue;
    if (h.content.startsWith('Error:') || h.content.includes('404') || h.content.startsWith('*Executing CRM Action')) continue;
    const role = h.role === 'assistant' || h.role === 'model' ? 'assistant' : 'user';
    const lastRole = messages.length > 0 ? messages[messages.length - 1].role : null;
    if (role !== lastRole) messages.push({ role, content: h.content });
  }
  if (messages.length > 0 && messages[messages.length - 1].role === 'user') messages.pop();
  messages.push({ role: 'user', content: currentMessage });
  return messages;
}

async function generateText(prompt: string, systemInstruction?: string): Promise<string> {
  const res = await generateAI({ system: systemInstruction, prompt, temperature: 0.7 });
  return res.text ?? '';
}

// ── POST /api/ai/email/generate — Write a full email from a prompt ────────────
router.post('/email/generate', async (req: Request, res: Response) => {
  const { prompt, campaignName, audienceDescription } = req.body as {
    prompt?: string;
    campaignName?: string;
    audienceDescription?: string;
  };

  if (!prompt?.trim()) return res.status(400).json({ error: 'prompt is required' });

  try {
    const fullPrompt = [
      campaignName && `Campaign name: ${campaignName}`,
      audienceDescription && `Target audience: ${audienceDescription}`,
      `Task: ${prompt}`,
    ]
      .filter(Boolean)
      .join('\n');

    const text = await generateText(
      fullPrompt,
      'You are an expert email copywriter specializing in high-converting marketing emails. ' +
        'Write professional, engaging email body content in clean HTML format. ' +
        'Use personalization tokens like {{first_name}} where appropriate. ' +
        'Include a clear CTA. Return only the HTML body content — no subject line, no explanations.',
    );

    return res.json({ html: text });
  } catch (err: any) {
    console.error('[AI] email/generate error:', err);
    return res.status(500).json({ error: err.message || 'Generation failed' });
  }
});

// ── POST /api/ai/email/improve — Improve existing email copy ─────────────────
router.post('/email/improve', async (req: Request, res: Response) => {
  const { html, instruction } = req.body as { html?: string; instruction?: string };

  if (!html?.trim()) return res.status(400).json({ error: 'html is required' });

  try {
    const prompt = instruction
      ? `Instruction: ${instruction}\n\nOriginal email HTML:\n${html}`
      : `Improve this email to be more engaging, clear, and conversion-focused:\n${html}`;

    const text = await generateText(
      prompt,
      'You are an expert email copywriter. Improve the given email HTML. ' +
        'Return only the improved HTML body content — no explanations, no markdown fences.',
    );

    return res.json({ html: text });
  } catch (err: any) {
    console.error('[AI] email/improve error:', err);
    return res.status(500).json({ error: err.message || 'Improve failed' });
  }
});

// ── POST /api/ai/email/subject — Generate subject line ideas ─────────────────
router.post('/email/subject', async (req: Request, res: Response) => {
  const { html, campaignContext } = req.body as { html?: string; campaignContext?: string };

  try {
    const prompt = [
      campaignContext && `Campaign context: ${campaignContext}`,
      html && `Email body preview:\n${html.replace(/<[^>]+>/g, ' ').trim().slice(0, 500)}`,
      'Generate 5 compelling, high-open-rate email subject line options. ' +
        'Vary the style: curiosity, urgency, personalization, benefit-driven, question. ' +
        'Return a JSON object: {"subjects": ["...", ...]} with 5 strings only.',
    ]
      .filter(Boolean)
      .join('\n\n');

    const response = await generateAI({ prompt, json: true, temperature: 0.9 });

    const raw = (response.text ?? '').trim();
    try {
      const subjects = JSON.parse(raw);
      return res.json({ subjects: Array.isArray(subjects) ? subjects : subjects.subjects ?? [] });
    } catch {
      const lines = raw
        .replace(/```json|```/gi, '')
        .trim()
        .split('\n')
        .map((l: string) => l.replace(/^[-*"\d.]+\s*/, '').replace(/[",]$/, '').trim())
        .filter(Boolean);
      return res.json({ subjects: lines.slice(0, 5) });
    }
  } catch (err: any) {
    console.error('[AI] email/subject error:', err);
    return res.status(500).json({ error: err.message || 'Subject generation failed' });
  }
});

// ── POST /api/ai/contact/insights — Summarise contact & suggest actions ───────
router.post('/contact/insights', async (req: Request, res: Response) => {
  const { contact, activities } = req.body as { contact?: any; activities?: any[] };

  if (!contact) return res.status(400).json({ error: 'contact is required' });

  try {
    const context = [
      `Contact: ${contact.firstName || ''} ${contact.lastName || ''} (${contact.email || 'no email'})`,
      contact.phone && `Phone: ${contact.phone}`,
      contact.tags?.length && `Tags: ${contact.tags.join(', ')}`,
      contact.customFields && `Custom fields: ${JSON.stringify(contact.customFields)}`,
      contact.notes && `Notes: ${contact.notes}`,
      activities?.length &&
        `Recent activity:\n${activities
          .slice(0, 10)
          .map((a: any) => `- ${a.type}: ${a.description || ''} (${new Date(a.createdAt).toLocaleDateString()})`)
          .join('\n')}`,
    ]
      .filter(Boolean)
      .join('\n');

    const text = await generateText(
      context,
      'You are a CRM assistant. Analyse the contact data and provide:\n' +
        '1. A brief 2-sentence summary of who this contact is and their engagement level\n' +
        '2. 3 specific next action recommendations (be concrete and actionable)\n' +
        '3. A one-line engagement score description (cold / warm / hot)\n\n' +
        'Format your response as JSON: { "summary": "...", "nextActions": ["...", "...", "..."], "engagementScore": "..." }',
    );

    try {
      const clean = text.replace(/```json|```/gi, '').trim();
      return res.json(JSON.parse(clean));
    } catch {
      return res.json({ summary: text, nextActions: [], engagementScore: 'Unknown' });
    }
  } catch (err: any) {
    console.error('[AI] contact/insights error:', err);
    return res.status(500).json({ error: err.message || 'Insights failed' });
  }
});

export default router;
