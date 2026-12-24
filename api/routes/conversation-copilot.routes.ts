import { Router } from 'express';
import { conversationCopilotService } from '../services/conversation-copilot.service.js';

const router = Router();

// Cross-workspace / missing conversation reads as 404 (no existence leak);
// AI-not-configured and budget failures surface their honest message.
function copilotError(res: any, err: any) {
  const msg = err?.message || 'Internal error';
  if (msg === 'Conversation not found' || msg === 'Unauthorized') {
    return res.status(404).json({ error: 'Conversation not found' });
  }
  return res.status(502).json({ error: msg });
}

router.post('/draft', async (req, res) => {
  try {
    const { conversationId, source } = req.body;
    const workspaceId = req.workspaceId;

    if (!conversationId) {
      return res.status(400).json({ error: 'conversationId is required' });
    }

    const draft = await conversationCopilotService.generateDraftReply(conversationId, workspaceId, source === 'live' ? 'live' : 'legacy');
    res.json({ draft });
  } catch (err: any) {
    console.error('[ConversationCopilot] draft error:', err);
    copilotError(res, err);
  }
});

router.post('/summarize', async (req, res) => {
  try {
    const { conversationId, source } = req.body;
    const workspaceId = req.workspaceId;

    if (!conversationId) {
      return res.status(400).json({ error: 'conversationId is required' });
    }

    const summary = await conversationCopilotService.summarizeConversation(conversationId, workspaceId, source === 'live' ? 'live' : 'legacy');
    res.json({ summary });
  } catch (err: any) {
    console.error('[ConversationCopilot] summarize error:', err);
    copilotError(res, err);
  }
});

router.post('/action-items', async (req, res) => {
  try {
    const { conversationId, source } = req.body;
    const workspaceId = req.workspaceId;

    if (!conversationId) {
      return res.status(400).json({ error: 'conversationId is required' });
    }

    const actionItems = await conversationCopilotService.extractActionItems(conversationId, workspaceId, source === 'live' ? 'live' : 'legacy');
    res.json({ actionItems });
  } catch (err: any) {
    console.error('[ConversationCopilot] action-items error:', err);
    copilotError(res, err);
  }
});

export default router;
