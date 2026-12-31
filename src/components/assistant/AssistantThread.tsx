import React, { useState, useRef, useEffect } from 'react';
import {
  Copy, Check, RotateCcw, ThumbsUp, ThumbsDown,
  Edit2, ArrowDown, AlertTriangle, Volume2, VolumeX,
  ChevronDown, Layers, Square,
} from 'lucide-react';
import { MarkdownRenderer } from './MarkdownRenderer';
import { ActionCard, type ActionCardProps } from './ActionCards';
import type { AssistantMessage } from '../../lib/api/assistant';
import { WorkLog, type WorkLogEntry } from './WorkLog';

interface AssistantThreadProps {
  messages: AssistantMessage[];
  isStreaming: boolean;
  streamingText: string;
  isThinking?: boolean;
  isThinking: boolean;
  streamingThought?: string;
  actionCards?: ActionCardProps[];
  workLog?: WorkLogEntry[];
  onSelectMode?: (mode: string) => void;
  onActionComplete?: () => void;
  onRegenerate: () => void;
  onEditMessage: (messageId: string, newContent: string) => void;
  onFeedback: (messageId: string, rating: 'up' | 'down', comment?: string) => void;
  onRetryError?: () => void;
  onOpenArtifact?: (artifact: { title: string; content: string; type: 'table' | 'proposal' | 'email' | 'document' }) => void;
  onStop?: () => void;
  lastError?: { code: string; message: string; retryable: boolean } | null;
  isTemporary?: boolean;
}

/**
 * Thread (Macro-standard): user messages in a #1F1F1F radius-20 bubble,
 * assistant replies as plain markdown with no bubble, "Working" dots while
 * streaming, square Stop button. No fabricated thought traces — the thought
 * expander only appears when the stream actually sends a thought summary.
 */
export function AssistantThread({
  messages,
  isStreaming,
  streamingText,
  streamingThought,
  actionCards = [],
  workLog = [],
  onSelectMode,
  onActionComplete,
  onRegenerate,
  onEditMessage,
  onFeedback,
  onRetryError,
  onOpenArtifact,
  onStop,
  lastError,
  isTemporary = false,
}: AssistantThreadProps) {
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editInput, setEditInput] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedbackPromptId, setFeedbackPromptId] = useState<string | null>(null);
  const [feedbackComment, setFeedbackComment] = useState('');
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [thoughtOpen, setThoughtOpen] = useState(false);

  const threadEndRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => {
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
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

  useEffect(() => {
    if (!showScrollBottom && typeof threadEndRef.current?.scrollIntoView === 'function') {
      threadEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, streamingText, isStreaming, showScrollBottom]);

  const handleScroll = () => {
    const el = containerRef.current;
    if (!el) return;
    setShowScrollBottom(el.scrollHeight - el.scrollTop - el.clientHeight > 250);
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch { /* ignore */ }
  };

  const handleConfirmEdit = (messageId: string) => {
    if (!editInput.trim()) return;
    if (window.confirm('Editing will remove the replies after this message.')) {
      onEditMessage(messageId, editInput.trim());
      setEditingMessageId(null);
    }
  };

  const scrollToBottom = () => {
    if (typeof threadEndRef.current?.scrollIntoView === 'function') {
      threadEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
    setShowScrollBottom(false);
  };

  const fmtTime = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  };
  const assistantMessages = messages.filter((m) => m.role === 'assistant');
  const lastAssistantMessageId = assistantMessages[assistantMessages.length - 1]?.id;

  const actionBtn = 'ma-icon-btn';
  const actionBtnStyle = { width: 28, height: 28 } as const;

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      className="flex-1 overflow-y-auto ma-scroll px-4 pt-[10px] pb-6 relative select-text"
    >
      {isTemporary && (
        <div className="max-w-[896px] mx-auto mb-6 px-4 py-2.5 ma-panel text-[13px] ma-secondary text-center" style={{ borderRadius: 12 }}>
          Temporary chat. This conversation won’t be saved.
        </div>
      )}

      <div className="max-w-[896px] mx-auto space-y-4">
        {messages.map((m) => {
          const isUser = m.role === 'user';
          const text = m.searchableText || (m.parts?.[0]?.text as string) || '';

          if (isUser) {
            return (
              <div key={m.id} className="flex justify-end w-full group">
                <div className="max-w-[80%]">
                  {editingMessageId === m.id ? (
                    <div className="ma-panel p-3" style={{ borderRadius: 20 }}>
                      <textarea
                        value={editInput}
                        onChange={(e) => setEditInput(e.target.value)}
                        className="ma-textarea w-full bg-transparent outline-none resize-none"
                        rows={3}
                        aria-label="Edit message"
                      />
                      <div className="flex justify-end gap-2 mt-2">
                        <button type="button" className="ma-btn-ghost" onClick={() => setEditingMessageId(null)}>Cancel</button>
                        <button type="button" className="ma-btn-primary" onClick={() => handleConfirmEdit(m.id)}>Send</button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="ma-user-bubble">
                        {Array.isArray(m.parts) && m.parts.map((p, idx) =>
                          p.type === 'image' && p.data ? (
                            <img
                              key={idx}
                              src={p.data as string}
                              alt={(p.name as string) || 'Attachment'}
                              className="max-w-[280px] max-h-[200px] object-cover mb-2"
                              style={{ borderRadius: 12 }}
                            />
                          ) : null
                        )}
                        {text && <div className="whitespace-pre-wrap">{text}</div>}
                      </div>
                      <div className="text-right text-[11px] ma-muted mt-1">{fmtTime(m.createdAt)}</div>
                      <div className="flex items-center justify-end gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100" style={{ transition: 'opacity 100ms ease-out', height: 0, overflow: 'visible' }}>
                        <button type="button" aria-label="Copy message" className={actionBtn} style={actionBtnStyle}
                          onClick={() => handleCopy(m.id, text)}>
                          {copiedId === m.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                        <button type="button" aria-label="Edit message" className={actionBtn} style={actionBtnStyle}
                          onClick={() => { setEditingMessageId(m.id); setEditInput(text); }}>
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            );
          }

          const isLastAssistant = m.id === lastAssistantMessageId;
          const hasTable = text.includes('| --- |') || text.includes('|:---|') || text.includes('| :--- |');
          const hasProposal = text.includes('### Executive Summary') || text.includes('## Proposal') || text.includes('Commercial Investment');
          const hasEmail = text.toLowerCase().includes('subject:') && (text.toLowerCase().includes('hi ') || text.toLowerCase().includes('dear ') || text.toLowerCase().includes('hello'));
          const artifactType: 'table' | 'proposal' | 'email' | null = hasTable ? 'table' : hasProposal ? 'proposal' : hasEmail ? 'email' : null;
          const artifactTitle = text.split('\n').find((l) => l.startsWith('#'))?.replace(/^#+\s*/, '') || (hasTable ? 'Data Table Analysis' : hasEmail ? 'Outreach Draft' : 'Strategic Proposal');

          return (
            <div key={m.id} className="w-full group">
              {m.status === 'stopped' && (
                <span className="ma-chip mb-2">Stopped</span>
              )}
              {/* Assistant: no bubble, plain markdown */}
              <div className="ma-text text-[15px] leading-[1.7]">
                <MarkdownRenderer content={text} />
              </div>
              <div className="text-[11px] ma-muted mt-1">{fmtTime(m.createdAt)}</div>

              <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100" style={{ transition: 'opacity 100ms ease-out', height: 0, overflow: 'visible' }}>
                <button type="button" aria-label="Copy message" className={actionBtn} style={actionBtnStyle}
                  onClick={() => handleCopy(m.id, text)}>
                  {copiedId === m.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
                <button type="button" className={actionBtn} style={actionBtnStyle}
                  aria-label={speakingMessageId === m.id ? 'Stop reading' : 'Read aloud'}
                  onClick={() => handleToggleSpeak(m.id, text)}>
                  {speakingMessageId === m.id ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                </button>
                {isLastAssistant && !isStreaming && (
                  <button type="button" aria-label="Regenerate reply" className={actionBtn} style={actionBtnStyle} onClick={onRegenerate}>
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
                <button type="button" aria-label="Thumbs up" className={actionBtn} style={actionBtnStyle}
                  onClick={() => onFeedback(m.id, 'up')}>
                  <ThumbsUp className="w-3.5 h-3.5" />
                </button>
                <button type="button" aria-label="Thumbs down" className={actionBtn} style={actionBtnStyle}
                  onClick={() => setFeedbackPromptId(feedbackPromptId === m.id ? null : m.id)}>
                  <ThumbsDown className="w-3.5 h-3.5" />
                </button>
                {artifactType && onOpenArtifact && (
                  <button type="button" className="ma-pill ml-1" style={{ padding: '3px 10px', fontSize: 12 }}
                    onClick={() => onOpenArtifact({ title: artifactTitle, content: text, type: artifactType })}>
                    <Layers className="w-3 h-3" /> Open in Artifacts
                  </button>
                )}
              </div>

              {feedbackPromptId === m.id && (
                <div className="ma-panel mt-2 p-3 max-w-sm" style={{ borderRadius: 12 }}>
                  <p className="text-[13px] font-medium ma-text mb-2">What could have been better?</p>
                  <textarea
                    value={feedbackComment}
                    onChange={(e) => setFeedbackComment(e.target.value)}
                    placeholder="Optional feedback..."
                    rows={2}
                    className="ma-input w-full px-3 py-2 resize-none"
                    style={{ borderRadius: 10 }}
                  />
                  <div className="flex justify-end gap-2 mt-2">
                    <button type="button" className="ma-btn-ghost" onClick={() => setFeedbackPromptId(null)}>Skip</button>
                    <button type="button" className="ma-btn-primary"
                      onClick={() => { onFeedback(m.id, 'down', feedbackComment.trim()); setFeedbackPromptId(null); setFeedbackComment(''); }}>
                      Submit
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {/* Streaming: Working dots + square Stop, then plain markdown */}
        {isStreaming && (
          <div className="w-full">
            <div className="flex items-center gap-2.5">
              <span className="text-[13px] ma-muted">Working</span>
              <span className="flex items-center gap-1" aria-hidden="true">
                <span className="ma-working-dot" />
                <span className="ma-working-dot" />
                <span className="ma-working-dot" />
              </span>
              {streamingThought && (
                <button type="button" className="ma-icon-btn" style={{ width: 24, height: 24 }}
                  aria-label="Show thought summary" aria-expanded={thoughtOpen}
                  onClick={() => setThoughtOpen(!thoughtOpen)}>
                  <ChevronDown className="w-3.5 h-3.5" style={{ transform: thoughtOpen ? 'rotate(180deg)' : undefined, transition: 'transform 100ms ease-out' }} />
                </button>
              )}
              {onStop && (
                <button type="button" className="ma-pill" style={{ padding: '3px 10px', fontSize: 12 }}
                  aria-label="Stop generating" onClick={onStop}>
                  <Square className="w-2.5 h-2.5 fill-current" /> Stop
                </button>
              )}
            </div>
            {thoughtOpen && streamingThought && (
              <p className="mt-2 text-[13px] ma-muted leading-relaxed">{streamingThought}</p>
            )}
            {streamingText && (
              <div className="mt-3 ma-text text-[15px] leading-[1.7]" aria-live="polite">
                <MarkdownRenderer content={streamingText} />
              </div>
            )}
          </div>
        )}

        {lastError && (
          <div className="ma-panel p-3.5 flex items-start justify-between gap-3" style={{ borderRadius: 12 }}>
            <div className="flex items-center gap-2 text-[13px] ma-secondary">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{lastError.message}</span>
            </div>
            {lastError.retryable && onRetryError && (
              <button type="button" className="ma-btn-primary shrink-0" onClick={onRetryError}>Try again</button>
            )}
          </div>
        )}

        {workLog.length > 0 && <WorkLog entries={workLog} />}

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

      {showScrollBottom && (
        <button
          type="button"
          onClick={scrollToBottom}
          aria-label="Jump to latest"
          className="ma-icon-btn fixed bottom-28 left-1/2 -translate-x-1/2 z-20"
          style={{ background: 'var(--ma-raised)', border: '1px solid var(--ma-border)' }}
        >
          <ArrowDown className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
