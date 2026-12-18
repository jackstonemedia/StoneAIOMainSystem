import type { NodeImplementation, NodeExecuteResult } from '../node-runner.js';
import type { NodeConfigField, WorkflowItem, ExecutionContext } from '../../../../src/types/automation.js';
import { generateAI } from '../../../../packages/ai/generate.js';
import { QWEN_MODEL_ID } from '../../../../packages/ai/client.js';

/**
 * AI LLM node — fixed single launch model (Qwen/Qwen4-35B-A3B on DeepInfra).
 * There is deliberately no model select: launch runs one model only.
 * A legacy saved `model` config value is ignored, never honored.
 */
export const aiLlm: NodeImplementation = {
  type: 'ai.llm',
  category: 'ai',
  displayName: 'AI',
  description: 'Generate text using the Stone AIO AI model.',
  iconName: 'sparkles',
  color: '#8B5CF6',
  outputHandles: [
    { id: 'default', label: 'Success', color: '#8B5CF6' },
    { id: 'error', label: 'Error', color: '#EF4444' },
  ],
  configSchema: [
    {
      key: 'prompt',
      label: 'Prompt',
      type: 'textarea',
      required: true,
      placeholder: 'Enter your prompt here...',
    },
    {
      key: 'temperature',
      label: 'Temperature',
      type: 'number',
      defaultValue: 0.7,
      description: 'Controls randomness: 0 = deterministic, 1 = creative',
    },
    {
      key: 'maxTokens',
      label: 'Max Tokens',
      type: 'number',
      defaultValue: 2048,
      description: 'Maximum number of tokens to generate in the response',
    },
  ] as NodeConfigField[],

  async execute(config: Record<string, unknown>, _items: WorkflowItem[], _context: ExecutionContext): Promise<NodeExecuteResult> {
    if (!config.prompt) {
      throw new Error('Prompt is required to generate AI output.');
    }
    try {
      const response = await generateAI({
        prompt: config.prompt as string,
        temperature: (config.temperature as number) ?? 0.7,
        maxTokens: (config.maxTokens as number) ?? 2048,
      });
      return {
        output: [{ json: { response: response.text, model: QWEN_MODEL_ID, usage: response.usage, costUsd: response.costUsd } }],
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`AI generation failed: ${message}`);
    }
  },
};
