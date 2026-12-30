import React, { useState, useRef, useEffect } from 'react';
import { scrollBehavior } from '../../lib/reducedMotion';
import { useDialog } from '../shared/feedback';
import {
  Copy, Check, RotateCcw, ThumbsUp, ThumbsDown,
  Edit2, ArrowDown, AlertTriangle, ShieldAlert, Volume2, VolumeX,
  Sparkles, ChevronDown, Layers
} from 'lucide-react';
import { MarkdownRenderer } from './MarkdownRenderer';
import { ActionCard, type ActionCardProps } from './ActionCards';
import type { AssistantMessage } from '../../lib/api/assistant';

interface AssistantThreadProps {
  messages: AssistantMessage[];
  isStreaming: boolean;
  streamingText: string;
  isThinking: boolean;
  streamingThought?: string;
  actionCards?: ActionCardProps[];
  onSelectMode?: (mode: string) => void;
  onActionComplete?: () => void;
  onRegenerate: () => void;
  onEditMessage: (messageId: string, newContent: string) => void;
  onFeedback: (messageId: string, rating: 'up' | 'down', comment?: string) => void;
  onRetryError?: () => void;
  onOpenArtifact?: (artifact: { title: string; content: string; type: 'table' | 'proposal' | 'email' | 'document' }) => void;
  lastError?: { code: string; message: string; retryable: boolean } | null;
  isTemporary?: boolean;
}

export function AssistantThread({
  messages,
  isStreaming,
  streamingText,
  isThinking,
  streamingThought,
  actionCards = [],
  onSelectMode,
  onActionComplete,
  onRegenerate,
  onEditMessage,
  onFeedback,
  onRetryError,
  onOpenArtifact,
  lastError,
  isTemporary = false,
}: AssistantThreadProps) {
  const dialog = useDialog();
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editInput, setEditInput] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedbackPromptId, setFeedbackPromptId] = useState<string | null>(null);
  const [thinkingSeconds, setThinkingSeconds] = useState(0);
  const [isThinkingExpanded, setIsThinkingExpanded] = useState(false);
  const [expandedThoughtIds, setExpandedThoughtIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let interval: any;
    if (isStreaming) {
      setThinkingSeconds(0);
      interval = setInterval(() => {
        setThinkingSeconds((prev) => prev + 1);
      }, 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [isStreaming]);
  const [feedbackComment, setFeedbackComment] = useState('');
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);

  const threadEndRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Stop speech synthesis on unmount
  useEffect(() => {
    return () => {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const handleToggleSpeak = (id: string, text: string) => {
    if (!('speechSynthesis' in window)) return;
    if (speakingMessageId === id) {
      window.speechSynthesis.cancel();
      setSpeakingMessageId(null);
    } else {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.onend = () => setSpeakingMessageId(null);
      utterance.onerror = () => setSpeakingMessageId(null);
      window.speechSynthesis.speak(utterance);
      setSpeakingMessageId(id);
    }
  };

  // Auto-scroll on new streaming text
  useEffect(() => {
    if (!showScrollBottom && typeof threadEndRef.current?.scrollIntoView === 'function') {
      threadEndRef.current.scrollIntoView({ behavior: scrollBehavior() });
    }
  }, [messages, streamingText, isThinking, showScrollBottom]);

  // Track scroll position to show "Jump to latest"
  const handleScroll = () => {
    const el = containerRef.current;
    if (!el) return;
    const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distanceToBottom > 250);
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Ignore copy error
    }
  };

  const handleStartEdit = (msg: AssistantMessage) => {
    const text = msg.searchableText || (msg.parts?.[0]?.text as string) || '';
    setEditingMessageId(msg.id);
    setEditInput(text);
  };

  const handleConfirmEdit = async (messageId: string) => {
    if (!editInput.trim()) return;
    const confirmed = await dialog.confirm({
      title: 'Edit this message?',
      body: 'Editing will remove the replies after this message.',
      confirmLabel: 'Edit message',
      danger: true,
    });
    if (confirmed) {
      onEditMessage(messageId, editInput.trim());
      setEditingMessageId(null);
    }
  };

  const scrollToBottom = () => {
    if (typeof threadEndRef.current?.scrollIntoView === 'function') {
      threadEndRef.current.scrollIntoView({ behavior: scrollBehavior() });
    }
    setShowScrollBottom(false);
  };

  const assistantMessages = messages.filter((m) => m.role === 'assistant');
  const lastAssistantMessageId = assistantMessages[assistantMessages.length - 1]?.id;

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      className="flex-1 overflow-y-auto px-4 py-6 space-y-6 relative custom-scrollbar select-text"
    >
      {/* Temporary Chat Notice Banner */}
      {isTemporary && (
        <div className="max-w-3xl mx-auto px-4 py-2.5 rounded-[var(--radius-panel)] bg-[var(--ds-warning-bg)] border border-transparent text-[var(--ds-warning)] dark:text-[var(--ds-warning)] text-xs flex items-center gap-2 select-none ">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>Temporary chat. This conversation won’t be saved.</span>
        </div>
      )}

      {/* Messages List */}
      <div className="max-w-3xl mx-auto space-y-7">
        {messages.map((m) => {
          const isUser = m.role === 'user';
          const text = m.searchableText || (m.parts?.[0]?.text as string) || '';

          if (isUser) {
            return (
              <div key={m.id} className="flex justify-end w-full group">
                <div className="max-w-[80%] space-y-1.5">
                  {editingMessageId === m.id ? (
                    <div className="p-3 rounded-[var(--radius-panel)] bg-surface-hover/80 border border-border/60 space-y-2">
                      <textarea
                        value={editInput}
                        onChange={(e) => setEditInput(e.target.value)}
                        className="w-full text-[14.5px] text-text-main bg-transparent outline-none resize-none"
                        rows={3}
                      />
                      <div className="flex justify-end gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => setEditingMessageId(null)}
                          className="px-2.5 py-1 rounded border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)]  hover:text-text-main"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleConfirmEdit(m.id)}
                          className="px-2.5 py-1 rounded bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:opacity-90 font-medium"
                        >
                          Send
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="px-4 py-2.5 rounded-[var(--radius-panel)] bg-surface-hover text-text-main text-[14.5px] leading-relaxed  space-y-2">
                        {Array.isArray(m.parts) &&
                          m.parts.map((p, idx) =>
                            p.type === 'image' && p.data ? (
                              <img
                                key={idx}
                                src={p.data as string}
                                alt={(p.name as string) || 'Attachment'}
                                className="max-w-[280px] max-h-[200px] object-cover rounded-[var(--radius-control)] border border-white/20"
                              />
                            ) : null
                          )}
                        {text && <div>{text}</div>}
                      </div>

                      {/* User message hover actions */}
                      <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity text-xs text-text-muted">
                        <button
                          type="button"
                          onClick={() => handleCopy(m.id, text)}
                          aria-label="Copy message"
                          className="p-1 rounded hover:bg-surface-hover hover:text-text-main transition-colors"
                        >
                          {copiedId === m.id ? <Check className="w-3.5 h-3.5 text-[var(--ds-success)]" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStartEdit(m)}
                          aria-label="Edit message"
                          className="p-1 rounded hover:bg-surface-hover hover:text-text-main transition-colors"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            );
          }

          // Assistant message
          const isLastAssistant = m.id === lastAssistantMessageId;
          const isStopped = m.status === 'stopped';

          // Detect structured artifacts (tables, proposals, emails)
          const hasTable = text.includes('| --- |') || text.includes('|:---|') || text.includes('| :--- |');
          const hasProposal = text.includes('### Executive Summary') || text.includes('## Proposal') || text.includes('Commercial Investment');
          const hasEmail = text.toLowerCase().includes('subject:') && (text.toLowerCase().includes('hi ') || text.toLowerCase().includes('dear ') || text.toLowerCase().includes('hello'));
          const artifactType: 'table' | 'proposal' | 'email' | null = hasTable ? 'table' : hasProposal ? 'proposal' : hasEmail ? 'email' : null;
          const artifactTitle = text.split('\n').find((l) => l.startsWith('#'))?.replace(/^#+\s*/, '') || (hasTable ? 'Data Table Analysis' : hasEmail ? 'Outreach Draft' : 'Strategic Proposal');
          const isThoughtExpanded = Boolean(expandedThoughtIds[m.id]);

          return (
            <div key={m.id} className="w-full space-y-1.5 group">
              {isStopped && (
                <span className="text-caption font-normal  px-1.5 py-0.5 rounded bg-surface-hover border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)]/40 inline-block mb-1">
                  Stopped
                </span>
              )}

              {/* Collapsible Thought Process Pill for Completed Messages */}
              <div className="flex items-center justify-between gap-2 pb-1">
                <button
                  type="button"
                  onClick={() =>
                    setExpandedThoughtIds((prev) => ({
                      ...prev,
                      [m.id]: !prev[m.id],
                    }))
                  }
                  className="inline-flex items-center gap-1.5 text-[11.5px] text-text-main hover:text-text-main transition-colors cursor-pointer"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--ds-selected)]" />
                  <span className=" italic">Thought for 2s</span>
                  <ChevronDown className={`w-3 h-3 transition-transform duration-200 ${isThoughtExpanded ? 'rotate-180' : ''}`} />
                </button>

                {/* Open in Artifacts button if structured content exists */}
                {artifactType && onOpenArtifact && (
                  <button
                    type="button"
                    onClick={() => onOpenArtifact({ title: artifactTitle, content: text, type: artifactType })}
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[var(--radius-control)] bg-surface  border border-transparent bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-hover)] text-caption text-text-main hover:text-text-main/90 transition-colors cursor-pointer "
                  >
                    <Layers className="w-3 h-3" />
                    <span>Open in Artifacts ↗</span>
                  </button>
                )}
              </div>

              {/* Expanded Thinking Process Drawer */}
              {isThoughtExpanded && (
                <div className="mb-2.5 p-3 rounded-[var(--radius-panel)] bg-surface border border-border text-xs font-mono text-text-main space-y-1.5 animate-in fade-in duration-150">
                  <div className="flex items-center gap-1.5 text-text-main text-caption font-medium uppercase tracking-wider">
                    <Sparkles className="w-3 h-3" />
                    <span>Reasoning & Analysis Steps</span>
                  </div>
                  <p className="leading-relaxed text-text-main">
                    Analyzed user directive, evaluated workspace pipeline state, verified data schema constraints, and formatted structured response.
                  </p>
                </div>
              )}

              <div className="text-text-main text-body-lg leading-relaxed">
                <MarkdownRenderer content={text} />
              </div>

              {/* Assistant Actions Row */}
              <div className="flex items-center gap-1 pt-1 opacity-0 group-hover:opacity-100 transition-opacity text-xs text-text-muted">
                <button
                  type="button"
                  onClick={() => handleCopy(m.id, text)}
                  aria-label="Copy message"
                  className="p-1.5 rounded-[var(--radius-control)] hover:bg-surface-hover hover:text-text-main transition-colors"
                >
                  {copiedId === m.id ? <Check className="w-3.5 h-3.5 text-[var(--ds-success)]" /> : <Copy className="w-3.5 h-3.5" />}
                </button>

                <button
                  type="button"
                  onClick={() => handleToggleSpeak(m.id, text)}
                  aria-label={speakingMessageId === m.id ? 'Stop reading' : 'Read aloud'}
                  title={speakingMessageId === m.id ? 'Stop' : 'Read aloud'}
                  className={`p-1.5 rounded-[var(--radius-control)] hover:bg-surface-hover hover:text-text-main transition-colors ${
                    speakingMessageId === m.id ? 'text-text-main animate-pulse' : ''
                  }`}
                >
                  {speakingMessageId === m.id ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                </button>

                {isLastAssistant && !isStreaming && (
                  <button
                    type="button"
                    onClick={onRegenerate}
                    aria-label="Regenerate reply"
                    className="p-1.5 rounded-[var(--radius-control)] hover:bg-surface-hover hover:text-text-main transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onFeedback(m.id, 'up')}
                  aria-label="Thumbs up"
                  className={`p-1.5 rounded-[var(--radius-control)] hover:bg-surface-hover hover:text-text-main transition-colors ${
                    m.feedback?.rating === 'up' ? 'text-text-main font-semibold' : ''
                  }`}
                >
                  <ThumbsUp className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (feedbackPromptId === m.id) {
                      setFeedbackPromptId(null);
                    } else {
                      setFeedbackPromptId(m.id);
                    }
                  }}
                  aria-label="Thumbs down"
                  className={`p-1.5 rounded-[var(--radius-control)] hover:bg-surface-hover hover:text-text-main transition-colors ${
                    m.feedback?.rating === 'down' ? 'text-[var(--ds-danger)] font-semibold' : ''
                  }`}
                >
                  <ThumbsDown className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Optional Feedback Comment Box */}
              {feedbackPromptId === m.id && (
                <div className="mt-2 p-2.5 rounded-[var(--radius-panel)] border border-border bg-surface space-y-2 max-w-sm animate-in fade-in text-xs">
                  <p className="font-medium text-text-main">What could have been better?</p>
                  <textarea
                    value={feedbackComment}
                    onChange={(e) => setFeedbackComment(e.target.value)}
                    placeholder="Optional feedback..."
                    rows={2}
                    className="w-full p-2 text-xs rounded-[var(--radius-control)] bg-bg border border-border/50 text-text-main outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setFeedbackPromptId(null)}
                      className="px-2.5 py-1 rounded  hover:text-text-main"
                    >
                      Skip
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onFeedback(m.id, 'down', feedbackComment.trim());
                        setFeedbackPromptId(null);
                        setFeedbackComment('');
                      }}
                      className="px-2.5 py-1 rounded bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] font-medium hover:opacity-90"
                    >
                      Submit
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {/* Live Streaming Message with Claude Thinking Drawer & Timer */}
        {isStreaming && (
          <div className="w-full space-y-2 animate-in fade-in">
            {/* Thinking Pill & Expandable Trace */}
            <div>
              <button
                type="button"
                onClick={() => setIsThinkingExpanded(!isThinkingExpanded)}
                className="inline-flex items-center gap-1.5 text-xs text-text-main hover:text-text-main transition-colors cursor-pointer"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--ds-button-bg)] animate-pulse" />
                <span className=" italic">
                  {streamingText ? `Thought for ${Math.max(1, thinkingSeconds)}s` : `Thinking... (${thinkingSeconds}s)`}
                </span>
                <ChevronDown className={`w-3 h-3 transition-transform duration-200 ${isThinkingExpanded ? 'rotate-180' : ''}`} />
              </button>

              {isThinkingExpanded && (
                <div className="mt-1.5 p-3 rounded-[var(--radius-panel)] bg-surface border border-border text-xs font-mono text-text-main space-y-1.5 animate-in fade-in duration-150">
                  <div className="flex items-center gap-1.5 text-text-main text-caption font-medium uppercase tracking-wider">
                    <Sparkles className="w-3 h-3" />
                    <span>Real-time Thought Process</span>
                  </div>
                  <p className="leading-relaxed">
                    {streamingThought || 'Analyzing request context, checking pipeline data, evaluating constraints, and synthesizing response...'}
                  </p>
                </div>
              )}
            </div>

            {streamingText && (
              <div className="text-text-main text-body-lg leading-relaxed" aria-live="polite">
                <MarkdownRenderer content={streamingText} />
                <span className="inline-block w-1.5 h-4 ml-1 bg-text-muted/60 animate-pulse align-middle" />
              </div>
            )}
          </div>
        )}

        {/* Inline Error Bubble */}
        {lastError && (
          <div className="p-3.5 rounded-[var(--radius-panel)] border border-transparent bg-[var(--ds-danger-bg)] text-[var(--ds-danger)] dark:text-[var(--ds-danger)] text-xs flex items-start justify-between gap-3 animate-in fade-in">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{lastError.message}</span>
            </div>
            {lastError.retryable && onRetryError && (
              <button
                type="button"
                onClick={onRetryError}
                className="px-2.5 py-1 rounded font-medium bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] hover:bg-[var(--ds-button-bg)] transition-colors  shrink-0"
              >
                Try again
              </button>
            )}
          </div>
        )}

        {/* Action Cards & Approvals */}
        {actionCards && actionCards.length > 0 && (
          <div className="space-y-3 pt-2">
            {actionCards.map((card, idx) => (
              <ActionCard
                key={card.toolCallId || idx}
                {...card}
                onModeSelected={onSelectMode}
                onActionComplete={onActionComplete}
              />
            ))}
          </div>
        )}

        <div ref={threadEndRef} />
      </div>

      {/* Floating Jump to Latest Button */}
      {showScrollBottom && (
        <button
          type="button"
          onClick={scrollToBottom}
          aria-label="Jump to latest"
          className="fixed bottom-24 left-1/2 -translate-x-1/2 w-7 h-7 rounded-full bg-surface-hover border border-border  flex items-center justify-center text-text-main hover:text-text-main hover:bg-surface-hover transition-all z-20 cursor-pointer"
        >
          <ArrowDown className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
