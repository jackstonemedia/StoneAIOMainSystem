import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, X } from 'lucide-react';
import { getSelectedWorkspaceId } from '../../lib/workspaceSelection';

/**
 * Contextual first-run guidance (Unified Phase 6).
 *
 * Rendered only inside a truly-empty state (never search/filter-empty):
 * the prerequisite chain for this surface, with deep links, in the order
 * a new service business should do them. Dismissal is per workspace and
 * per surface; the setup checklist on Today/Settings remains the
 * resumable record, so dismissing here hides nothing permanently.
 */

export interface GuideStep {
  label: string;
  detail: string;
  href?: string;
  actionLabel?: string;
}

export default function ContextualGuide({
  id,
  title,
  steps,
}: {
  id: string;
  title: string;
  steps: GuideStep[];
}) {
  const navigate = useNavigate();
  const storageKey = `contextual-guide-dismissed-${id}-${getSelectedWorkspaceId() ?? 'default'}`;
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(storageKey) === '1';
    } catch {
      return false;
    }
  });
  if (dismissed) return null;

  return (
    <div className="max-w-md mx-auto mt-5 text-left rounded-[10px] border border-border bg-surface/40 p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[12px] font-semibold text-text-main">{title}</p>
        <button
          type="button"
          aria-label="Dismiss guidance"
          onClick={() => {
            try {
              localStorage.setItem(storageKey, '1');
            } catch {
              /* dismissal is a nicety */
            }
            setDismissed(true);
          }}
          className="p-0.5 rounded text-text-muted hover:text-text-main shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <ol className="mt-2 space-y-2.5">
        {steps.map((step, i) => (
          <li key={step.label} className="flex gap-2.5">
            <span className="w-5 h-5 rounded-full bg-primary/15 text-primary text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
              {i + 1}
            </span>
            <div className="min-w-0">
              <span className="text-[12px] font-semibold text-text-main">{step.label}</span>
              <p className="text-[11px] text-text-muted leading-relaxed">{step.detail}</p>
              {step.href && (
                <button
                  type="button"
                  onClick={() => navigate(step.href!)}
                  className="text-[11px] font-semibold text-primary hover:underline inline-flex items-center gap-1 mt-0.5"
                >
                  {step.actionLabel ?? 'Open'} <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
