/**
 * Overflow menu (round 2 follow-up, 2026-11-08) — the section's "tucked"
 * pattern for secondary actions: one small "⋯" trigger, the actions live
 * in the menu. Follows the CampaignsList Create-menu pattern (open state +
 * fixed overlay closer + absolute item list), styled in the AI assistant's
 * tokens. The "⋯" is a functional affordance, not a decorative icon.
 */

import React, { useState } from 'react';
import { Button } from '../shared/Button';
import { MoreHorizontal } from '../shared/icons';

export type OverflowMenuItem = {
  label: string;
  onClick: () => void;
  disabled?: boolean;
};

export default function OverflowMenu({
  items,
  ariaLabel,
  align = 'right',
}: {
  items: OverflowMenuItem[];
  ariaLabel: string;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative shrink-0" data-testid="overflow-menu">
      <Button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex items-center justify-center w-7 h-7 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--surface-hover)] transition-colors"
      >
        <MoreHorizontal className="w-4 h-4" />
      </Button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div
            role="menu"
            className={`absolute top-full mt-1 z-50 min-w-[180px] rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden py-1 ${
              align === 'right' ? 'right-0' : 'left-0'
            }`}
          >
            {items.map((item) => (
              <Button
                key={item.label}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false);
                  item.onClick();
                }}
                className="w-full px-3 py-2 text-left text-sm text-[var(--text-main)] hover:bg-[var(--surface-hover)] disabled:opacity-50 transition-colors"
              >
                {item.label}
              </Button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
