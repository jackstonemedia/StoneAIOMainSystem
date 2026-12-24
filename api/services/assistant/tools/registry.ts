/**
 * Tool Registry — Stone AIO Assistant
 * Spec Section 2.8 & 2.10
 */

import { crmTools } from './crm.tools.js';
import { communicationTools } from './communication.tools.js';
import { calendarTools } from './calendar.tools.js';
import { workflowTools } from './workflow.tools.js';
import { campaignTools } from './campaign.tools.js';
import { webSearchTools } from './web-search.tools.js';
import { findersTools } from './finders.tools.js';
import { platformTools } from './platform.tools.js';
import { memoryTools } from './memory.tools.js';
import { insightsTools } from './insights.tools.js';
import { moneyTools } from './money.tools.js';
import { sanitizeSecrets } from './sanitizer.js';
import type { ToolContext, ToolDefinition, ToolExecutionResult } from './types.js';

export class ToolRegistry {
  private tools = new Map<string, ToolDefinition>();

  constructor() {
    this.registerAll(crmTools);
    this.registerAll(communicationTools);
    this.registerAll(calendarTools);
    this.registerAll(workflowTools);
    this.registerAll(campaignTools);
    this.registerAll(webSearchTools);
    this.registerAll(findersTools);
    this.registerAll(platformTools);
    this.registerAll(memoryTools);
    this.registerAll(insightsTools);
    this.registerAll(moneyTools);
    // Unified Slice H: SMS is gated off at launch (ENABLE_SMS). Do not
    // offer send_sms to the model while gated — it could only pick it
    // and fail. The tool definition stays in communication.tools.ts so
    // enabling SMS re-offers it with no code change; direct execute()
    // of an unregistered name returns the honest not-registered error.
    if (process.env.ENABLE_SMS !== 'true') {
      this.tools.delete('send_sms');
    }
  }

  register(tool: ToolDefinition): void {
    this.tools.set(tool.name, tool);
  }

  registerAll(tools: ToolDefinition[]): void {
    for (const tool of tools) {
      this.register(tool);
    }
  }

  getTool(name: string): ToolDefinition | undefined {
    return this.tools.get(name);
  }

  getAllTools(): ToolDefinition[] {
    return Array.from(this.tools.values());
  }

  /**
   * Transforms tools into OpenAI-style function declarations for Qwen.
   * Tool parameters are already JSON Schema in the tool definitions, so
   * they pass through directly (types normalized to lowercase) — no
   * Gemini uppercase-type conversion.
   */
  getOpenAIToolDeclarations(): Array<{
    type: 'function';
    function: {
      name: string;
      description: string;
      parameters: Record<string, unknown>;
    };
  }> {
    return this.getAllTools().map((t) => ({
      type: 'function' as const,
      function: {
        name: t.name,
        description: t.description,
        parameters: this.normalizeSchema(t.parameters) as Record<string, unknown>,
      },
    }));
  }

  private normalizeSchema(schema: unknown): unknown {
    if (Array.isArray(schema)) return schema.map((v) => this.normalizeSchema(v));
    if (!schema || typeof schema !== 'object') return schema;
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(schema as Record<string, unknown>)) {
      out[key] =
        key === 'type' && typeof val === 'string' ? val.toLowerCase() : this.normalizeSchema(val);
    }
    if (!out.type) out.type = 'object';
    if (out.type === 'object' && !out.properties) out.properties = {};
    return out;
  }

  /**
   * Executes a tool with context, applying secret stripping on input and output.
   */
  async execute(name: string, rawArgs: Record<string, unknown>, ctx: ToolContext): Promise<ToolExecutionResult> {
    const tool = this.tools.get(name);
    if (!tool) {
      return {
        toolName: name,
        args: rawArgs,
        error: `Tool "${name}" is not registered.`,
      };
    }

    // 1. Sanitize incoming arguments
    const sanitizedArgs = sanitizeSecrets(rawArgs);

    try {
      // 2. Execute handler
      const rawResult = await tool.execute(sanitizedArgs, ctx);

      // 3. Sanitize output data
      const sanitizedResult = sanitizeSecrets(rawResult);

      return {
        toolName: name,
        args: sanitizedArgs,
        result: sanitizedResult,
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        toolName: name,
        args: sanitizedArgs,
        error: message,
      };
    }
  }
}

export const toolRegistry = new ToolRegistry();
