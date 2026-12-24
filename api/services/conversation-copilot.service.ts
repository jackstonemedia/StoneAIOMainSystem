import { db } from '../../infrastructure/database/client.js';
import { DEFAULT_MODEL, SUMMARY_MODEL } from '../../packages/ai/client.js';
import { generateAI } from '../../packages/ai/generate.js';
import {
  checkBudget,
  recordUsage,
  extractUsage,
  budgetExhaustedMessage,
} from './agent/metering.js';

// Conversations-module copilot (Phase 0). Reads legacy
// Conversation/ConversationMessage rows by default; with
// source='live' (Inbox rebuild) it reads InboxConversation/InboxMessage
// through the same metered path, so live-chat threads get the same
// draft/summarize/action-items. Real Qwen calls only — generateAI()
// throws when Qwen is unconfigured, and that honest failure is
// surfaced, never replaced with canned text. Drafts only: nothing
// here sends.

function historyText(messages: { sender: string; direction: string; body: string }[]): string {
  return messages.map((m) => `${m.direction} (${m.sender}): ${m.body}`).join('\n');
}

async function generate(prompt: string, systemInstruction: string, _model: string): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
  const res = await generateAI({ system: systemInstruction, prompt, temperature: 0.7 });
  const usage = extractUsage(res, prompt, res.text ?? '');
  return { text: res.text ?? '', inputTokens: usage.input, outputTokens: usage.output };
}

// Phase 5: every copilot call checks the workspace budget first and
// records its usage after. Public method signatures stay strings.
async function meteredGenerate(workspaceId: string, prompt: string, systemInstruction: string, model: string): Promise<string> {
  const budget = await checkBudget(db, workspaceId);
  if (!budget.allowed) throw new Error(budgetExhaustedMessage(budget));
  const out = await generate(prompt, systemInstruction, model);
  await recordUsage(db, workspaceId, { input: out.inputTokens, output: out.outputTokens });
  return out.text;
}

export type CopilotSource = 'legacy' | 'live';

async function loadConversation(
  conversationId: string,
  workspaceId: string,
  source: CopilotSource = 'legacy',
): Promise<{ messages: { sender: string; direction: string; body: string }[]; contactName: string }> {
  if (source === 'live') {
    const conversation = await db.inboxConversation.findUnique({
      where: { id: conversationId },
      include: { inboxContact: true },
    });
    if (!conversation) throw new Error('Conversation not found');
    if (conversation.workspaceId !== workspaceId) throw new Error('Unauthorized');
    const rows = await db.inboxMessage.findMany({
      where: { conversationId, private: false },
      orderBy: { createdAt: 'asc' },
      take: 20,
    });
    return {
      messages: rows.map((m: any) => ({
        sender: m.senderType === 'contact' ? conversation.inboxContact?.name ?? 'Customer' : 'agent',
        direction: m.senderType === 'contact' ? 'inbound' : 'outbound',
        body: m.content,
      })),
      contactName: conversation.inboxContact?.name?.trim() || 'there',
    };
  }
  const conversation = await db.conversation.findUnique({
    where: { id: conversationId },
    include: {
      messages: {
        orderBy: { createdAt: 'asc' },
        take: 20,
      },
      contact: true,
    },
  });

  if (!conversation) throw new Error('Conversation not found');
  if (conversation.workspaceId !== workspaceId) throw new Error('Unauthorized');
  return {
    messages: conversation.messages,
    contactName: conversation.contact
      ? `${conversation.contact.firstName ?? ''} ${conversation.contact.lastName ?? ''}`.trim() || 'there'
      : 'there',
  };
}

export class ConversationCopilotService {
  async generateDraftReply(conversationId: string, workspaceId: string, source: CopilotSource = 'legacy'): Promise<string> {
    const conversation = await loadConversation(conversationId, workspaceId, source);
    const history = historyText(conversation.messages);
    const name = conversation.contactName;
    return meteredGenerate(workspaceId, 
      `Draft a reply to ${name}'s last message based on this conversation history. Do not include placeholders like [Your Name]. Just the raw message.\n\n${history}`,
      'You are a helpful, professional customer support agent.',
      DEFAULT_MODEL,
    );
  }

  async summarizeConversation(conversationId: string, workspaceId: string, source: CopilotSource = 'legacy'): Promise<string> {
    const conversation = await loadConversation(conversationId, workspaceId, source);
    const history = historyText(conversation.messages);
    return meteredGenerate(workspaceId, 
      `Summarize this conversation thread into 2-3 sentences, covering only what actually happened in it.\n\n${history}`,
      'You are a helpful, professional customer support agent.',
      SUMMARY_MODEL,
    );
  }

  async extractActionItems(conversationId: string, workspaceId: string, source: CopilotSource = 'legacy'): Promise<string> {
    const conversation = await loadConversation(conversationId, workspaceId, source);
    const history = historyText(conversation.messages);
    return meteredGenerate(workspaceId, 
      `Extract the concrete action items from this conversation thread as a short numbered list. Only list actions actually implied by the thread; if there are none, say so.\n\n${history}`,
      'You are a helpful, professional customer support agent.',
      DEFAULT_MODEL,
    );
  }
}

export const conversationCopilotService = new ConversationCopilotService();
