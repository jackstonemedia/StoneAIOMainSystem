/**
 * In-app beta countdown / reminder banner (Phase 3 Slice 3).
 *
 * Reads GET /api/access/status; renders only when the server reports a
 * day-21 / day-25 / day-30 reminder message. Dismissible per milestone
 * (localStorage), so dismissing the day-21 note does not hide the
 * day-25 or day-30 one. No message from the server = no banner — the
 * client never invents countdown copy of its own.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { X } from '../shared/icons';
import {
  accessFetch,
  bannerDismissalKey,
  shouldShowBetaBanner,
  type AccessStatus,
  type GrantReminder,
} from '../../lib/accessApi';

function readDismissed(): Set<string> {
  const keys = new Set<string>();
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('stone-aio-beta-banner-')) keys.add(k);
    }
  } catch { /* storage unavailable — banner just shows */ }
  return keys;
}

export default function BetaAccessBanner() {
  const [reminder, setReminder] = useState<GrantReminder | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(() => readDismissed());

  useEffect(() => {
    let cancelled = false;
    accessFetch<AccessStatus>('/api/access/status').then((r) => {
      if (!cancelled && r.ok && r.data) setReminder(r.data.reminder);
    });
    return () => { cancelled = true; };
  }, []);

  if (!shouldShowBetaBanner(reminder, dismissed) || !reminder) return null;

  const dismiss = () => {
    const key = bannerDismissalKey(reminder);
    if (key) {
      try { localStorage.setItem(key, '1'); } catch { /* ignore */ }
      setDismissed((prev) => new Set(prev).add(key));
    }
  };

  return (
    <div
      role="status"
      className="flex items-center gap-3 px-4 py-2.5 border-b border-border bg-primary/10 text-[13px] text-text-main"
    >
      <p className="flex-1">
        {reminder.message}{' '}
        <Link to="/settings?tab=billing" className="font-semibold text-primary hover:opacity-80">
          View plans
        </Link>
      </p>
      <button
        onClick={dismiss}
        aria-label="Dismiss beta access reminder"
        className="p-1 rounded-md text-text-muted hover:text-text-main hover:bg-surface-hover transition-colors shrink-0"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
