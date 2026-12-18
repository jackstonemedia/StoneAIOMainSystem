import { Router, Request, Response } from 'express';
import { generateAI, streamAI, isAIConfigured } from '../../packages/ai/generate.js';
import { WORKFLOW_SYSTEM_PROMPT } from '../../packages/ai/prompts/workflow-gen.v1.js';
import { trackLegacyAi } from '../services/legacy-ai-tracker.service.js';

const router = Router();
router.use(trackLegacyAi('workflow_ai'));

// ── POST /api/workflow-ai/chat — SSE streaming text ──
router.post('/chat', async (req: Request, res: Response) => {
  const { prompt, systemPrompt } = req.body as { prompt?: string; systemPrompt?: string };
  if (!prompt?.trim()) return res.status(400).json({ error: 'prompt is required' });
  if (!isAIConfigured()) return res.status(503).json({ error: 'AI is not configured on this server.' });
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  try {
    for await (const chunk of streamAI({ system: systemPrompt, prompt })) {
      if (chunk.text) res.write(`data: ${JSON.stringify({ text: chunk.text })}\n\n`);
    }
    res.write('data: [DONE]\n\n');
    res.end();
  } catch (err: any) {
    res.write(`data: ${JSON.stringify({ error: err.message || 'AI error' })}\n\n`);
    res.end();
  }
});

// ── POST /api/workflow-ai/generate-json — JSON generation ──
router.post('/generate-json', async (req: Request, res: Response) => {
  const { prompt, schema } = req.body as { prompt?: string; schema?: string };
  if (!prompt?.trim()) return res.status(400).json({ error: 'prompt is required' });
  try {
    const fullPrompt = schema
      ? `${prompt}\n\nRespond with ONLY a valid JSON object. No markdown fences, no explanation.\nExpected shape: ${schema}`
      : prompt;
    const response = await generateAI({ prompt: fullPrompt, json: true });
    const raw = (response.text ?? '').trim();
    if (!raw) return res.status(500).json({ error: 'AI returned an empty response' });
    try {
      return res.json(JSON.parse(raw));
    } catch {
      const stripped = raw.replace(/^```(?:json)?\n?/i, '').replace(/\n?```$/i, '').trim();
      return res.json(JSON.parse(stripped));
    }
  } catch (err: any) {
    console.error('[generate-json]', err);
    const status = err?.code === 'qwen_not_configured' ? 503 : 500;
    return res.status(status).json({ error: err.message || 'Generation failed' });
  }
});

router.post('/generate', async (req: Request, res: Response) => {
  try {
    const { prompt, existingWorkflow } = req.body;
    if (!prompt) return res.status(400).json({ error: 'Prompt is required' });
    if (!isAIConfigured()) {
      return res.status(503).json({ error: 'AI is not configured', message: 'AI is not configured on this server.' });
    }
    let userMessage = prompt;
    if (existingWorkflow) {
      userMessage += `\n\nCurrent workflow to modify:\n\`\`\`json\n${JSON.stringify(existingWorkflow, null, 2)}\n\`\`\``;
    }
    const response = await generateAI({
      system: WORKFLOW_SYSTEM_PROMPT,
      prompt: userMessage,
      temperature: 0.3,
      maxTokens: 4096,
    });
    const text = response.text || '';
    const jsonMatch = text.match(/```json\s*([\s\S]*?)```/);
    if (!jsonMatch) {
      try {
        return res.json(JSON.parse(text));
      } catch {
        return res.json({ explanation: text, nodes: [], edges: [] });
      }
    }
    return res.json(JSON.parse(jsonMatch[1]));
  } catch (error: any) {
    console.error('Workflow AI error:', error);
    return res.status(500).json({ error: 'Generation failed', message: error.message || 'Unknown error' });
  }
});

export default router;
