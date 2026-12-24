import React, { useState } from 'react';
import { Bot } from 'lucide-react';
import { AssistantPanel, type AssistantEntityContext } from './AssistantPanel';
import type { AccessMode } from './AssistantComposer';
import { Button } from '../shared/Button';

export interface AssistantLauncherProps {
  surface: 'dashboard' | 'crm' | 'conversations' | 'email_marketing' | 'business' | 'calendar' | 'automations' | 'ads';
  entity?: AssistantEntityContext;
  label?: string;
  variant?: 'button' | 'icon' | 'outline' | 'subtle' | 'frame';
  initialPrompt?: string;
  initialMode?: AccessMode;
  onApplyDraft?: (draftContent: string) => void;
  className?: string;
}

export function AssistantLauncher({
  surface,
  entity,
  label = 'Ask Stone AI',
  variant = 'button',
  initialPrompt,
  initialMode,
  onApplyDraft,
  className = '',
}: AssistantLauncherProps) {
  const [isOpen, setIsOpen] = useState(false);

  const getButtonStyles = () => {
    switch (variant) {
      case 'icon':
        return 'p-2 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 transition-all';
      case 'outline':
        return 'flex items-center gap-2 px-3 py-1.5 rounded-xl border border-border/70 hover:bg-bg-secondary text-text-main text-xs font-medium transition-all';
      case 'subtle':
        return 'flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-bg-secondary/60 hover:bg-bg-secondary text-text-muted hover:text-text-main text-xs transition-all';
      case 'button':
      default:
        return 'flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 text-xs font-medium shadow-xs transition-all';
    }
  };

  // PageFrame standard (Jack 2026-12-23): the portable AI button sits in
  // the frame's left slot on every migrated page (small robot Bot icon,
  // Jack 2026-12-23 — never sparkles), same neutral Button
  // color/type as Add/Menu — no accent fill. Label shortens on phones.
  if (variant === 'frame') {
    return (
      <>
        <Button
          variant="secondary"
          onClick={() => setIsOpen(true)}
          icon={<Bot className="w-4 h-4 shrink-0" strokeWidth={1.75} aria-hidden />}
          title={label}
          aria-label={label}
          className={className}
        >
          <span className="hidden sm:inline">{label}</span>
          <span className="sm:hidden">AI</span>
        </Button>
        <AssistantPanel
          isOpen={isOpen}
          onClose={() => setIsOpen(false)}
          surface={surface}
          entity={entity}
          initialAction={initialPrompt ? { prompt: initialPrompt, mode: initialMode } : undefined}
          onApplyDraft={onApplyDraft}
        />
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className={`${getButtonStyles()} ${className}`}
        title={label}
      >
        <Bot className="w-3.5 h-3.5 text-primary shrink-0" strokeWidth={1.75} aria-hidden />
        {variant !== 'icon' && <span>{label}</span>}
      </button>

      <AssistantPanel
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        surface={surface}
        entity={entity}
        initialAction={initialPrompt ? { prompt: initialPrompt, mode: initialMode } : undefined}
        onApplyDraft={onApplyDraft}
      />
    </>
  );
}
