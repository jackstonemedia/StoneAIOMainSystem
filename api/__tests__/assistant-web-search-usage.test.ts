/**
 * Web search honesty: the single launch model has no live web search
 * integration, so the tool returns an explicit unavailable result and
 * never presents model knowledge as live search results. No tokens
 * are recorded (no model call is made).
 */
import { describe, it, expect } from 'vitest';
import { webSearchTools } from '../services/assistant/tools/web-search.tools.js';

const ctx = {
  workspaceId: 'ws-search-1',
  userId: 'u-search-1',
  userRole: 'member',
  conversationId: 'c-search-1',
};

describe('web_search honest unavailable state', () => {
  const tool = webSearchTools[0];

  it('returns an explicit unavailable summary, not fabricated results', async () => {
    const result = await tool.execute({ query: 'Acme Corp recent news' }, ctx as any);
    expect(result.query).toBe('Acme Corp recent news');
    expect(result.unavailable).toBe(true);
    expect(result.summary).toMatch(/unavailable/i);
    expect(result.summary).not.toMatch(/raised a round|product launched/i);
  });

  it('does not crash when called without a context', async () => {
    const result = await (tool.execute as any)({ query: 'anything' });
    expect(result.unavailable).toBe(true);
  });
});
