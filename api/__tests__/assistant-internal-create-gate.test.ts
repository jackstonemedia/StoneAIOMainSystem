import { describe, it, expect } from 'vitest';
import { evaluateModeGate } from '../services/assistant/modes.js';
import { toolRegistry } from '../services/assistant/tools/registry.js';

const base = { userRole: 'member', minimumRole: 'member' } as const;

describe('internal create vs approval gate (Macro gap spec)', () => {
  it('internal creates execute without approval in draft and full', () => {
    for (const chatMode of ['draft', 'full'] as const) {
      expect(evaluateModeGate({
        ...base, chatMode, toolRisk: 'write', isInternalCreate: true,
      }).action).toBe('execute');
    }
  });

  it('internal creates still blocked in read-only and paused', () => {
    expect(evaluateModeGate({
      ...base, chatMode: 'read_only', toolRisk: 'write', isInternalCreate: true,
    }).action).toBe('blocked');
    expect(evaluateModeGate({
      ...base, chatMode: 'draft', toolRisk: 'write', isInternalCreate: true, isPaused: true,
    }).action).toBe('blocked');
  });

  it('untrusted content still forces approval even for internal creates', () => {
    expect(evaluateModeGate({
      ...base, chatMode: 'draft', toolRisk: 'write', isInternalCreate: true, hasUntrustedContent: true,
    }).action).toBe('needs_approval');
  });

  it('sends always need approval, draft and full (admin)', () => {
    for (const chatMode of ['draft', 'full'] as const) {
      expect(evaluateModeGate({
        ...base, userRole: 'admin', chatMode, toolRisk: 'send',
      }).action).toBe('needs_approval');
    }
  });

  it('deletes/destructive always need approval, draft and full (admin)', () => {
    for (const chatMode of ['draft', 'full'] as const) {
      expect(evaluateModeGate({
        ...base, userRole: 'admin', chatMode, toolRisk: 'destructive',
      }).action).toBe('needs_approval');
    }
  });

  it('money/external explicit-approval tools need approval even if internal-create flagged', () => {
    expect(evaluateModeGate({
      ...base, userRole: 'admin', chatMode: 'full', toolRisk: 'write',
      isInternalCreate: true, requiresExplicitApproval: true,
    }).action).toBe('needs_approval');
  });

  it('bulk internal creates still need approval', () => {
    expect(evaluateModeGate({
      ...base, chatMode: 'draft', toolRisk: 'write', isInternalCreate: true,
      affectedRecordsCount: 50, bulkThreshold: 25,
    }).action).toBe('needs_approval');
  });

  it('registry flags only internal creates; sends/money/deletes unflagged', () => {
    for (const name of ['create_contact', 'create_deal', 'create_task', 'create_company', 'add_contact_note', 'draft_email', 'create_campaign']) {
      expect(toolRegistry.getTool(name)?.isInternalCreate, name).toBe(true);
    }
    for (const name of ['send_email', 'send_campaign', 'reply_to_conversation', 'delete_contact', 'create_estimate_draft', 'create_invoice_draft', 'create_job', 'trigger_workflow', 'book_appointment']) {
      expect(toolRegistry.getTool(name)?.isInternalCreate, name).toBeFalsy();
    }
  });
});
