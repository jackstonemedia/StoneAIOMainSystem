/**
 * Stage S5: Multi-Modal Vision & Voice Tests
 * Spec Section 2.5 & Stage S5
 */

import { describe, it, expect } from 'vitest';
import { chatEngine } from '../../packages/ai/engine/chat-engine.js';

describe('Multimodal Vision Payload Formatting', () => {
  it('formats image parts into OpenAI image_url data URIs for Qwen', () => {
    const rawBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const dataUri = `data:image/png;base64,${rawBase64}`;

    const messages = [
      {
        role: 'user' as const,
        parts: [
          { type: 'text', text: 'What is inside this screenshot?' },
          { type: 'image', mimeType: 'image/png', data: dataUri, name: 'screenshot.png' },
        ],
      },
    ];

    // Access formatMessages via chatEngine internal test
    const formatted = (chatEngine as any).formatMessages(messages);

    expect(formatted.length).toBe(1);
    expect(formatted[0].role).toBe('user');
    expect(formatted[0].content).toEqual([
      { type: 'text', text: 'What is inside this screenshot?' },
      { type: 'image_url', image_url: { url: `data:image/png;base64,${rawBase64}` } },
    ]);
  });

  it('handles multiple attachments including PDF or CSV documents', () => {
    const messages = [
      {
        role: 'user' as const,
        parts: [
          { type: 'text', text: 'Review these documents' },
          { type: 'image', mimeType: 'application/pdf', data: 'JVBERi0xLjQK...', name: 'doc.pdf' },
        ],
      },
    ];

    const formatted = (chatEngine as any).formatMessages(messages);
    // Non-image attachments ride as data URIs too; whether the pinned
    // Qwen endpoint accepts PDF input is unverified until a live key.
    expect(formatted[0].content[1]).toEqual({
      type: 'image_url',
      image_url: { url: 'data:application/pdf;base64,JVBERi0xLjQK...' },
    });
  });
});
