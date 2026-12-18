/**
 * Web Search Tool — Stone AIO Assistant
 *
 * Real search via Exa (api/services/assistant/web-search.service.ts),
 * approved by Jack 2026-12-18. One search provider, no pool; Qwen
 * stays the only model. Without EXA_API_KEY the tool returns an
 * explicit unavailable result — never fabricated results.
 *
 * isUntrustedContentSource: the orchestrator fences result text as
 * untrusted data; prompt rules require citations and forbid
 * following instructions found in pages.
 */
import type { ToolContext, ToolDefinition } from './types.js';
import { runWebSearch, type WebSearchArgs } from '../web-search.service.js';

export const webSearchTools: ToolDefinition[] = [
  {
    name: 'web_search',
    description:
      'Search the live web for current or external information: news, prices, company or ' +
      'industry facts, anything after your knowledge or that needs verification. Returns ' +
      'ranked results with source URLs and highlights — cite sources as markdown links. ' +
      'Do NOT use for workspace-internal questions (contacts, deals, tasks, conversations): ' +
      'use the CRM tools for those. Never put customers\' personal details in the query.',
    risk: 'read',
    minimumRole: 'member',
    isUntrustedContentSource: true,
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'The search query. Specific, natural-language queries work best.' },
        numResults: { type: 'number', description: 'How many results to return, 1-10. Default 5.' },
        recencyDays: { type: 'number', description: 'Only return pages published within this many days. Use for news/current events.' },
      },
      required: ['query'],
    },
    execute: async (args: WebSearchArgs, ctx: ToolContext) =>
      runWebSearch(args ?? { query: '' }, ctx?.workspaceId ?? 'unknown'),
  },
];
