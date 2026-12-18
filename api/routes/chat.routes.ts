import { Router } from 'express';
import { db } from '../../infrastructure/database/client.js';
import { streamAI, isAIConfigured } from '../../packages/ai/generate.js';
import type { QwenMessage, QwenTool } from '../../packages/ai/qwen-client.js';
import { scopedFindOrThrow } from '../middleware/tenant-guard.js';
import { trackLegacyAi } from '../services/legacy-ai-tracker.service.js';

const router = Router();
router.use(trackLegacyAi('chat_routes'));

router.get('/', async (req, res, next) => {
  try {
    const agents = await db.agent.findMany({
      where: { workspaceId: req.workspaceId, type: 'assistant' },
    });
    res.json(agents.map((a) => ({ id: a.id, title: a.name, updatedAt: a.updatedAt })));
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    await scopedFindOrThrow(db.agent, req.params.id, req.workspaceId!, {
      errorMessage: 'Conversation not found',
    });
    const messages = await db.agentMessage.findMany({
      where: { agentId: req.params.id },
      orderBy: { createdAt: 'asc' },
    });
    res.json(messages);
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const agent = await db.agent.create({
      data: { workspaceId: req.workspaceId, name: 'New Conversation', type: 'assistant', config: '{}' },
    });
    res.json({ id: agent.id, title: agent.name });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/messages', async (req, res, next) => {
  const { message } = req.body;
  const conversationId = req.params.id;

  try {
    await scopedFindOrThrow(db.agent, conversationId, req.workspaceId!, {
      errorMessage: 'Conversation not found',
    });
  } catch (err) {
    return next(err);
  }

  if (!isAIConfigured()) {
    return res.status(503).json({ error: 'AI is not configured on this server.' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  try {
    await db.agentMessage.create({
      data: { agentId: conversationId, userId: req.userId || 'system', role: 'user', content: message },
    });

    const rawHistory = await db.agentMessage.findMany({
      where: { agentId: conversationId },
      orderBy: { createdAt: 'asc' },
    });

    const history: QwenMessage[] = rawHistory.map((msg) => ({
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: msg.content,
    }));

    const tools: QwenTool[] = [
      {
        type: 'function',
        function: {
          name: 'get_contacts',
          description: 'Search for CRM contacts by name or return all if no query is provided.',
          parameters: { type: 'object', properties: { query: { type: 'string', description: 'Name to search for' } } },
        },
      },
      {
        type: 'function',
        function: {
          name: 'create_deal',
          description: 'Create a new deal in the CRM pipeline.',
          parameters: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'Name of the deal' },
              amount: { type: 'number', description: 'Deal value' },
              companyName: { type: 'string', description: 'Company name' },
            },
            required: ['title', 'amount'],
          },
        },
      },
    ];

    const functionCalls: any[] = [];
    let fullResponseText = '';

    for await (const chunk of streamAI({
      system: 'You are the Stone AIO Assistant. You have tools available to manage the CRM. When asked to create a deal or search contacts, you MUST use the provided tools instead of making up a response. Do not hallucinate or simulate actions. ALWAYS Call the tool.',
      messages: history,
      tools,
    })) {
      if (chunk.text) {
        fullResponseText += chunk.text;
        res.write(`data: ${JSON.stringify({ text: chunk.text })}\n\n`);
      }
      if (chunk.toolCalls) functionCalls.push(...chunk.toolCalls);
    }

    if (functionCalls.length > 0) {
      for (const call of functionCalls) {
        try {
          if (call.name === 'get_contacts') {
            const query = call.args?.query as string;
            const contacts = await db.contact.findMany({
              where: query ? { workspaceId: req.workspaceId, firstName: { contains: query } } : { workspaceId: req.workspaceId },
              take: 5,
            });
            const resultText = `\n\n*Executed tool: ${call.name}* - Found ${contacts.length} contacts.`;
            fullResponseText += resultText;
            res.write(`data: ${JSON.stringify({ text: resultText })}\n\n`);
          } else if (call.name === 'create_deal') {
            const title = call.args?.title as string;
            const amount = Number(call.args?.amount) || 0;
            await db.deal.create({ data: { workspaceId: req.workspaceId, title, amount, description: 'Created by AI Assistant' } });
            const resultText = `\n\n*Executed tool: ${call.name} - Created deal: ${title} for $${amount}*`;
            fullResponseText += resultText;
            res.write(`data: ${JSON.stringify({ text: resultText })}\n\n`);
          }
        } catch (toolErr) {
          console.error('Tool execution failed:', toolErr);
          const errorText = `\n\n*Failed to execute tool ${call.name}*`;
          fullResponseText += errorText;
          res.write(`data: ${JSON.stringify({ text: errorText })}\n\n`);
        }
      }
    }

    if (fullResponseText.trim()) {
      await db.agentMessage.create({
        data: { agentId: conversationId, userId: req.userId || 'system', role: 'assistant', content: fullResponseText },
      });
    }

    res.write('data: [DONE]\n\n');
    res.end();
  } catch (error: any) {
    console.error('Chat AI stream error:', error);
    res.write(`data: ${JSON.stringify({ error: error.message || 'Stream failed' })}\n\n`);
    res.end();
  }
});

export default router;
