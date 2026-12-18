/**
 * Web Search Tool — Stone AIO Assistant
 *
 * Honest unavailable state: the single launch model has no live web
 * search / grounding integration, so this tool must never present
 * model knowledge as live search results. It returns an explicit
 * unavailable summary until a real search provider is wired.
 */
import type { ToolContext, ToolDefinition } from './types.js';

export const webSearchTools: ToolDefinition[] = [
  {
    name: 'web_search',
    description: 'Search the live web for recent external company, industry, or public information. Currently unavailable — returns an honest unavailable result.',
    risk: 'read',
    minimumRole: 'member',
    isUntrustedContentSource: true,
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'The search query to research.' },
      },
      required: ['query'],
    },
    execute: async (args: { query: string }, _ctx: ToolContext) => ({
      query: args.query,
      summary:
        'Web search is unavailable: Stone AIO does not currently have a live web search integration, ' +
        'so no live results can be provided for this query. Do not present model knowledge as search results.',
      unavailable: true,
    }),
  },
];
