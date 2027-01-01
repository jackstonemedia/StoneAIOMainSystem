import React, { useState } from 'react';
import { SlideOverPanel } from '../../../components/ui/SlideOverPanel';
import { Trophy, XCircle, X, Check } from '../../../components/shared/icons';
import type { WonLostReason } from '../../../types/opportunities';

interface WonLostReasonModalProps {
  isOpen: boolean;
  type: 'won' | 'lost';
  reasons: WonLostReason[];
  opportunityTitle?: string;
  onClose: () => void;
  onConfirm: (data: { reason: string; notes?: string }) => void;
}

export function WonLostReasonModal({
  isOpen,
  type,
  reasons = [],
  opportunityTitle,
  onClose,
  onConfirm,
}: WonLostReasonModalProps) {
  const [selectedReason, setSelectedReason] = useState<string>('');
  const [notes, setNotes] = useState('');

  if (!isOpen) return null;

  const filteredReasons = reasons.filter(r => r.type === type || r.type === 'both');
  const isWon = type === 'won';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirm({ reason: selectedReason, notes: notes.trim() || undefined });
  };

  return (
    <SlideOverPanel isOpen={isOpen} onClose={onClose} title={isWon ? 'Mark as Won' : 'Mark as Lost'}>
        

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="space-y-1.5">
            <label className="text-[12px] font-semibold text-text-main">
              {isWon ? 'Why did we win this deal?' : 'Why was this deal lost?'}
            </label>
            {filteredReasons.length > 0 ? (
              <select
                value={selectedReason}
                onChange={e => setSelectedReason(e.target.value)}
                className="w-full h-[var(--ds-control-h)] px-3 bg-[var(--ds-panel)] border border-[var(--border)] rounded-[var(--radius-control)] text-[13px] text-text-main focus:outline-none focus:border-[var(--ds-accent)] cursor-pointer"
              >
                <option value="">Select a reason...</option>
                {filteredReasons.map(r => (
                  <option key={r.id} value={r.reason}>{r.reason}</option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                placeholder={isWon ? 'e.g. Great price, fast response' : 'e.g. Budget cut, competitor'}
                value={selectedReason}
                onChange={e => setSelectedReason(e.target.value)}
                className="w-full h-[var(--ds-control-h)] px-3 bg-[var(--ds-panel)] border border-[var(--border)] rounded-[var(--radius-control)] text-[13px] text-text-main focus:outline-none focus:border-[var(--ds-accent)]"
              />
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-[12px] font-semibold text-text-muted">Additional Context / Notes (Optional)</label>
            <textarea
              rows={3}
              placeholder="Any details or lessons learned..."
              value={notes}
              onChange={e => setNotes(e.target.value)}
              className="w-full h-[var(--ds-control-h)] px-3 bg-[var(--ds-panel)] border border-[var(--border)] rounded-[var(--radius-control)] text-[13px] text-text-main focus:outline-none focus:border-[var(--ds-accent)] resize-none"
            />
          </div>
        </form>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-border bg-surface-hover/30 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-[13px] font-semibold text-text-muted hover:text-text-main hover:bg-surface-hover transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            className={`px-5 py-2 rounded-xl text-[13px] font-semibold text-white flex items-center gap-2 shadow-sm transition-all ${
              isWon ? 'bg-[var(--ds-success)] hover:bg-[var(--ds-success)]' : 'bg-[var(--ds-danger)] hover:bg-[var(--ds-danger)]'
            }`}
          >
            <Check className="w-4 h-4" /> {isWon ? 'Confirm Won' : 'Confirm Lost'}
          </button>
        </div>
      </SlideOverPanel>
  );
}
