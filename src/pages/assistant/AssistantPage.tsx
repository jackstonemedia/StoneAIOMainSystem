import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import {
  Menu,
  Clock, Share2, Upload, PanelRight, ChevronDown, Layers
} from 'lucide-react';
import { AssistantSidebar } from '../../components/assistant/AssistantSidebar';
import { AssistantThread } from '../../components/assistant/AssistantThread';
import {
  AssistantComposer,
  type AccessMode,
  type ComposerAttachment,
} from '../../components/assistant/AssistantComposer';
import { AssistantActivityModal } from '../../components/assistant/AssistantActivityModal';
import { ArtifactSidePanel } from '../../components/assistant/ArtifactSidePanel';
import type { ArtifactItem } from './AssistantArtifactsPage';
import type { ActionCardProps } from '../../components/assistant/ActionCards';
import {
  assistantApi,
  type AssistantConversation,
  type AssistantMessage,
  type AssistantSettings,
} from '../../lib/api/assistant';
import { FEATURES } from '../../config/features';

export default function AssistantPage() {
  const { conversationId } = useParams<{ conversationId?: string }>();
  const navigate = useNavigate();
  const location = useLocation();

  const [conversations, setConversations] = useState<AssistantConversation[]>([]);
  const [currentConversation, setCurrentConversation] = useState<AssistantConversation | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [settings, setSettings] = useState<AssistantSettings | null>(null);

  const [input, setInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [mode, setMode] = useState<AccessMode>('read_only');
  const [thinking, setThinking] = useState<'auto' | 'extended'>('auto');
  const [isTemporary, setIsTemporary] = useState(false);
  const [temporaryMessages, setTemporaryMessages] = useState<Array<{ role: 'user' | 'assistant'; parts: Array<{ type: string; text?: string }> }>>([]);

  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamingThought, setStreamingThought] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [streamingConvoId, setStreamingConvoId] = useState<string | undefined>();
  const [lastError, setLastError] = useState<{ code: string; message: string; retryable: boolean } | null>(null);

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [actionCards, setActionCards] = useState<ActionCardProps[]>([]);
  const [activityModalOpen, setActivityModalOpen] = useState(false);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);

  // Active Artifact side panel state
  const [activeArtifact, setActiveArtifact] = useState<ArtifactItem | null>(null);
  const [isArtifactPanelOpen, setIsArtifactPanelOpen] = useState(false);
  const [copyToast, setCopyToast] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const createdConvoIdRef = useRef<string | null>(null);

  // Redirect if assistant feature flag is off
  useEffect(() => {
    if (!FEATURES.assistant) {
      navigate('/dashboard', { replace: true });
    }
  }, [navigate]);

  // Load conversations list and settings
  const loadConversations = async (q?: string) => {
    try {
      const data = await assistantApi.listConversations({ q });
      setConversations(data.items);
    } catch (err) {
      console.error('[Assistant] Failed to load conversations:', err);
    }
  };

  useEffect(() => {
    loadConversations(searchQuery);
  }, [searchQuery]);

  useEffect(() => {
    assistantApi.getSettings().then((s) => {
      setSettings(s);
      if (s.defaultMode && s.defaultMode !== 'ask') {
        setMode(s.defaultMode as AccessMode);
      }
    }).catch(() => {
      // Ignore settings fetch failure
    });
  }, []);

  useEffect(() => {
    if (location.state && (location.state as any).initialPrompt) {
      setInput((location.state as any).initialPrompt);
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [location.state, navigate, location.pathname]);

  const loadPendingApprovals = async () => {
    try {
      const pending = await assistantApi.listToolCalls({ status: 'pending' });
      setPendingApprovalsCount(pending.length);
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    loadPendingApprovals();
  }, [conversationId]);

  // Load active conversation
  useEffect(() => {
    setActionCards([]);
    if (!conversationId) {
      setCurrentConversation(null);
      setMessages([]);
      setIsTemporary(false);
      return;
    }

    // If this conversation was just created during handleSend, keep existing messages
    if (createdConvoIdRef.current === conversationId) {
      createdConvoIdRef.current = null;
      return;
    }

    assistantApi.getConversation(conversationId).then((convo) => {
      setCurrentConversation(convo);
      setMessages(convo.messages || []);
      if (convo.mode && convo.mode !== 'unset') {
        setMode(convo.mode as AccessMode);
      }
      if (convo.thinking) {
        setThinking(convo.thinking as 'auto' | 'extended');
      }
      setLastError(null);
    }).catch(() => {
      // Conversation not found or cross-tenant forbidden -> go to /assistant
      navigate('/assistant', { replace: true });
    });
  }, [conversationId, navigate]);

  // Handle New Chat button
  const handleNewChat = () => {
    navigate('/assistant');
    setCurrentConversation(null);
    setMessages([]);
    setTemporaryMessages([]);
    setIsTemporary(false);
    setLastError(null);
    setMobileSidebarOpen(false);
  };

  // Handle Message Sending
  const handleSend = async (content: string, attachments?: ComposerAttachment[]) => {
    if ((!content.trim() && (!attachments || attachments.length === 0)) || isStreaming) return;

    setInput('');
    setLastError(null);
    setIsStreaming(true);
    setIsThinking(true);
    setStreamingText('');
    setStreamingThought('');

    abortControllerRef.current = new AbortController();

    // 1. Temporary Chat Flow
    if (isTemporary || !conversationId) {
      if (isTemporary) {
        const nextTempMessages = [
          ...temporaryMessages,
          { role: 'user' as const, parts: [{ type: 'text', text: content }] },
        ];
        setTemporaryMessages(nextTempMessages);

        let tempAccumulatedText = '';
        try {
          await assistantApi.sendTemporaryMessageStream(
            nextTempMessages,
            settings?.thinking || 'auto',
            abortControllerRef.current.signal,
            (evt) => {
              if (evt.type === 'thought_summary') {
                setStreamingThought(evt.data.text || '');
              } else if (evt.type === 'delta') {
                setIsThinking(false);
                tempAccumulatedText += (evt.data.text || '');
                setStreamingText(tempAccumulatedText);
              } else if (evt.type === 'done') {
                setTemporaryMessages((prev) => [
                  ...prev,
                  { role: 'assistant' as const, parts: [{ type: 'text', text: evt.data.fullText || tempAccumulatedText }] },
                ]);
              } else if (evt.type === 'error') {
                setLastError({
                  code: evt.data.code,
                  message: evt.data.message,
                  retryable: evt.data.retryable,
                });
              }
            }
          );
        } catch {
          setLastError({
            code: 'provider_error',
            message: 'Connection failed. Please try again.',
            retryable: true,
          });
        } finally {
          setIsStreaming(false);
          setIsThinking(false);
          setStreamingText('');
        }
        return;
      }

      // 2. First Message in New Saved Chat: Create conversation on server first
      try {
        const newConvo = await assistantApi.createConversation({
          title: 'New Conversation',
          mode,
          thinking,
        });
        createdConvoIdRef.current = newConvo.id;
        setCurrentConversation(newConvo);
        setConversations((prev) => [newConvo, ...prev]);
        navigate(`/assistant/c/${newConvo.id}`, { replace: true });

        setStreamingConvoId(newConvo.id);
        await streamTurn(newConvo.id, content, attachments);
      } catch (err: any) {
        setLastError({
          code: 'provider_error',
          message: err.message || 'Failed to start conversation',
          retryable: true,
        });
        setIsStreaming(false);
        setIsThinking(false);
      }
      return;
    }

    // 3. Existing Conversation
    setStreamingConvoId(conversationId);
    await streamTurn(conversationId, content, attachments);
  };

  const streamTurn = async (targetConvoId: string, content: string, attachments?: ComposerAttachment[]) => {
    // Optimistic user message in UI
    const userParts: any[] = [{ type: 'text', text: content }];
    if (attachments && attachments.length > 0) {
      for (const att of attachments) {
        userParts.push({
          type: 'image',
          mimeType: att.mimeType,
          data: att.data,
          name: att.name,
        });
      }
    }

    const tempUserMsg: AssistantMessage = {
      id: `temp-${Date.now()}`,
      conversationId: targetConvoId,
      userId: 'current',
      role: 'user',
      parts: userParts,
      searchableText: content,
      status: 'complete',
      inputTokens: 0,
      outputTokens: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempUserMsg]);

    try {
      let accumulatedText = '';
      await assistantApi.sendMessageStream(
        targetConvoId,
        content,
        {
          mode,
          thinking,
          attachments,
          signal: abortControllerRef.current?.signal,
        },
        (evt) => {
          if (evt.type === 'thought_summary') {
            setStreamingThought(evt.data.text || '');
          } else if (evt.type === 'delta') {
            setIsThinking(false);
            accumulatedText += evt.data.text || '';
            setStreamingText(accumulatedText);
          } else if (evt.type === 'title') {
            // Update title inline
            setCurrentConversation((prev) => prev ? { ...prev, title: evt.data.title } : null);
            setConversations((prev) =>
              prev.map((c) => (c.id === targetConvoId ? { ...c, title: evt.data.title } : c))
            );
          } else if (evt.type === 'done') {
            const assistantMsg: AssistantMessage = {
              id: evt.data.assistantMessageId,
              conversationId: targetConvoId,
              userId: 'assistant',
              role: 'assistant',
              parts: [{ type: 'text', text: accumulatedText }],
              searchableText: accumulatedText,
              status: 'complete',
              inputTokens: evt.data.inputTokens || 0,
              outputTokens: evt.data.outputTokens || 0,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            setMessages((prev) => {
              const hasUser = prev.some((m) => m.id === tempUserMsg.id || (m.role === 'user' && m.searchableText === content));
              const base = hasUser ? prev : [...prev, tempUserMsg];
              return [...base, assistantMsg];
            });
            loadConversations();
          } else if (evt.type === 'proposal') {
            setIsThinking(false);
            setActionCards((prev) => [
              ...prev,
              {
                cardType: 'proposal',
                toolCallId: evt.data.toolCallId,
                toolName: evt.data.toolName,
                args: evt.data.args,
                reason: evt.data.reason,
              },
            ]);
            loadPendingApprovals();
          } else if (evt.type === 'needs_approval') {
            setIsThinking(false);
            setActionCards((prev) => [
              ...prev,
              {
                cardType: 'needs_approval',
                toolCallId: evt.data.toolCallId,
                toolName: evt.data.toolName,
                args: evt.data.args,
                reason: evt.data.reason,
              },
            ]);
            loadPendingApprovals();
          } else if (evt.type === 'mode_prompt') {
            setIsThinking(false);
            setActionCards((prev) => [
              ...prev,
              {
                cardType: 'mode_prompt',
                toolName: evt.data.toolName,
              },
            ]);
          } else if (evt.type === 'blocked') {
            setIsThinking(false);
            setActionCards((prev) => [
              ...prev,
              {
                cardType: 'blocked',
                toolName: evt.data.toolName,
                reason: evt.data.reason,
              },
            ]);
          } else if (evt.type === 'no_permission') {
            setIsThinking(false);
            setActionCards((prev) => [
              ...prev,
              {
                cardType: 'no_permission',
                toolName: evt.data.toolName,
                requiredRole: evt.data.requiredRole,
                currentRole: evt.data.currentRole,
              },
            ]);
          } else if (evt.type === 'tool_result') {
            if (evt.data.result) {
              setActionCards((prev) => [
                ...prev,
                {
                  cardType: 'lookup',
                  toolCallId: evt.data.toolCallId,
                  toolName: evt.data.toolName,
                  result: evt.data.result,
                },
              ]);
            }
          } else if (evt.type === 'error') {
            setLastError({
              code: evt.data.code,
              message: evt.data.message,
              retryable: evt.data.retryable,
            });
          }
        }
      );
    } catch (err: any) {
      setLastError({
        code: 'provider_error',
        message: err.message || 'Stream interrupted',
        retryable: true,
      });
    } finally {
      setIsStreaming(false);
      setIsThinking(false);
      setStreamingText('');
      setStreamingConvoId(undefined);
    }
  };

  const handleStop = () => {
    abortControllerRef.current?.abort();
  };

  const handleRegenerate = async () => {
    if (!conversationId || isStreaming) return;
    setIsStreaming(true);
    setIsThinking(true);
    setStreamingText('');
    setLastError(null);

    abortControllerRef.current = new AbortController();

    // Drop last assistant message from UI
    setMessages((prev) => {
      const lastIndex = prev.map((m) => m.role).lastIndexOf('assistant');
      if (lastIndex >= 0) {
        return prev.filter((_, idx) => idx !== lastIndex);
      }
      return prev;
    });

    try {
      let accumulatedText = '';
      await assistantApi.regenerateStream(
        conversationId,
        abortControllerRef.current.signal,
        (evt) => {
          if (evt.type === 'thought_summary') {
            setStreamingThought(evt.data.text || '');
          } else if (evt.type === 'delta') {
            setIsThinking(false);
            accumulatedText += evt.data.text || '';
            setStreamingText(accumulatedText);
          } else if (evt.type === 'done') {
            const assistantMsg: AssistantMessage = {
              id: evt.data.assistantMessageId,
              conversationId,
              userId: 'assistant',
              role: 'assistant',
              parts: [{ type: 'text', text: accumulatedText }],
              searchableText: accumulatedText,
              status: 'complete',
              inputTokens: evt.data.inputTokens || 0,
              outputTokens: evt.data.outputTokens || 0,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            setMessages((prev) => [...prev, assistantMsg]);
          } else if (evt.type === 'error') {
            setLastError({
              code: evt.data.code,
              message: evt.data.message,
              retryable: evt.data.retryable,
            });
          }
        }
      );
    } catch {
      setLastError({
        code: 'provider_error',
        message: 'Regeneration failed',
        retryable: true,
      });
    } finally {
      setIsStreaming(false);
      setIsThinking(false);
      setStreamingText('');
    }
  };

  const handleEditMessage = async (messageId: string, newContent: string) => {
    if (!conversationId || isStreaming) return;
    setIsStreaming(true);
    setIsThinking(true);
    setStreamingText('');
    setLastError(null);

    abortControllerRef.current = new AbortController();

    try {
      let accumulatedText = '';
      await assistantApi.editMessageStream(
        conversationId,
        messageId,
        newContent,
        abortControllerRef.current.signal,
        (evt) => {
          if (evt.type === 'thought_summary') {
            setStreamingThought(evt.data.text || '');
          } else if (evt.type === 'delta') {
            setIsThinking(false);
            accumulatedText += evt.data.text || '';
            setStreamingText(accumulatedText);
          } else if (evt.type === 'done') {
            // Reload full conversation messages
            assistantApi.getConversation(conversationId).then((c) => setMessages(c.messages || []));
          } else if (evt.type === 'error') {
            setLastError({
              code: evt.data.code,
              message: evt.data.message,
              retryable: evt.data.retryable,
            });
          }
        }
      );
    } catch {
      setLastError({
        code: 'provider_error',
        message: 'Failed to edit message',
        retryable: true,
      });
    } finally {
      setIsStreaming(false);
      setIsThinking(false);
      setStreamingText('');
    }
  };

  const handleRenameChat = async (id: string, newTitle: string) => {
    try {
      await assistantApi.updateConversation(id, { title: newTitle });
      setConversations((prev) =>
        prev.map((c) => (c.id === id ? { ...c, title: newTitle } : c))
      );
      if (currentConversation?.id === id) {
        setCurrentConversation((prev) => prev ? { ...prev, title: newTitle } : null);
      }
    } catch (err) {
      console.error('Rename failed:', err);
    }
  };

  const handleTogglePin = async (id: string, isPinned: boolean) => {
    try {
      await assistantApi.updateConversation(id, { pinnedAt: isPinned ? null : new Date().toISOString() });
      loadConversations();
    } catch (err) {
      console.error('Pin toggle failed:', err);
    }
  };

  const handleDeleteChat = async (id: string) => {
    try {
      await assistantApi.deleteConversation(id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (currentConversation?.id === id) {
        handleNewChat();
      }
    } catch (err) {
      console.error('Delete failed:', err);
    }
  };

  const handleOpenArtifact = (art: { title: string; content: string; type: 'table' | 'proposal' | 'email' | 'document' }) => {
    const item: ArtifactItem = {
      id: `art-${Date.now()}`,
      title: art.title,
      type: art.type,
      content: art.content,
      version: 1,
      versions: [{ version: 1, content: art.content, createdAt: new Date().toISOString() }],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      conversationId,
    };
    setActiveArtifact(item);
    setIsArtifactPanelOpen(true);
    try {
      const existing = JSON.parse(localStorage.getItem('stone_aio_artifacts') || '[]');
      localStorage.setItem('stone_aio_artifacts', JSON.stringify([item, ...existing]));
    } catch {
      // Ignore storage errors
    }
  };

  const handleUpdateArtifact = (updated: ArtifactItem) => {
    setActiveArtifact(updated);
    try {
      const existing = JSON.parse(localStorage.getItem('stone_aio_artifacts') || '[]');
      const idx = existing.findIndex((a: any) => a.id === updated.id);
      let next;
      if (idx >= 0) {
        next = [...existing];
        next[idx] = updated;
      } else {
        next = [updated, ...existing];
      }
      localStorage.setItem('stone_aio_artifacts', JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  };

  const handleAskArtifactChanges = (promptText: string) => {
    handleSend(promptText);
  };

  const displayMessages = isTemporary
    ? temporaryMessages.map((m, idx) => ({
        id: `temp-${idx}`,
        conversationId: 'temp',
        userId: m.role === 'user' ? 'user' : 'assistant',
        role: m.role,
        parts: m.parts,
        searchableText: m.parts?.[0]?.text || '',
        status: 'complete',
        inputTokens: 0,
        outputTokens: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }))
    : messages;

  const isThreadEmpty = displayMessages.length === 0 && !isStreaming;

  if (!FEATURES.assistant) {
    return null;
  }

  return (
    <div className="flex h-full w-full text-sm font-sans relative z-0 bg-surface text-text-main overflow-hidden">
      {/* Toast */}
      {copyToast && (
        <div className="fixed top-4 right-4 z-50 px-3.5 py-2 rounded-xl bg-surface border border-border text-xs font-semibold text-text-main shadow-luxury animate-in fade-in slide-in-from-top-2 flex items-center gap-2">
          <span>Chat link copied to clipboard</span>
        </div>
      )}

      {/* Mobile Slide-over Drawer (< 1024px) */}
      {mobileSidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm animate-in fade-in"
            onClick={() => setMobileSidebarOpen(false)}
          />
          <div className="relative w-[240px] h-full bg-surface border-r border-border z-10 animate-in slide-in-from-left">
            <AssistantSidebar
              conversations={conversations}
              activeConversationId={conversationId}
              streamingConversationId={streamingConvoId}
              onNewChat={handleNewChat}
              onRenameChat={handleRenameChat}
              onTogglePin={handleTogglePin}
              onDeleteChat={handleDeleteChat}
              searchQuery={searchQuery}
              setSearchQuery={setSearchQuery}
              mode={mode}
              onModeChange={setMode}
            />
          </div>
        </div>
      )}

      {/* ── Main Full-Bleed Split View: Sidebar on Left, Chat Canvas on Right ── */}
      <div className="flex-1 flex overflow-hidden w-full relative z-10">
        {/* Left Desktop Sidebar */}
        <div className="hidden lg:flex h-full shrink-0">
          <AssistantSidebar
            conversations={conversations}
            activeConversationId={conversationId}
            streamingConversationId={streamingConvoId}
            onNewChat={handleNewChat}
            onRenameChat={handleRenameChat}
            onTogglePin={handleTogglePin}
            onDeleteChat={handleDeleteChat}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            mode={mode}
            onModeChange={setMode}
          />
        </div>

        {/* Right Detail Chat Thread & Composer Canvas */}
        <div className="flex-1 flex flex-col h-full min-w-0 bg-surface overflow-hidden relative">
          {/* Top Bar matching Claude */}
          <div className="h-12 px-5 flex items-center justify-between shrink-0 z-20 select-none border-b border-transparent">
            {/* Left: Mobile trigger & Conversation Title Dropdown */}
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(true)}
                aria-label="Open conversation menu"
                className="lg:hidden p-1.5 rounded-lg text-text-main hover:text-text-main hover:bg-surface-hover transition-colors"
              >
                <Menu className="w-4 h-4" />
              </button>

              {currentConversation && (
                <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg hover:bg-surface-hover text-[13.5px] font-medium text-text-main transition-colors max-w-[280px] md:max-w-[460px] truncate cursor-pointer">
                  <span className="truncate">{currentConversation.title || 'Greeting'}</span>
                  <ChevronDown className="w-3.5 h-3.5 text-text-main shrink-0" />
                </div>
              )}
            </div>

            {/* Right: Artifacts toggle, Activity & Approvals, Share */}
            <div className="flex items-center gap-2 shrink-0">
              {activeArtifact && (
                <button
                  type="button"
                  onClick={() => setIsArtifactPanelOpen(!isArtifactPanelOpen)}
                  aria-label="Toggle Artifact panel"
                  title="Toggle Artifact panel"
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors shadow-xs cursor-pointer ${
                    isArtifactPanelOpen
                      ? 'border-primary/50 bg-primary/10 text-primary'
                      : 'border-border bg-surface hover:bg-surface-hover text-text-main'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Artifact (v{activeArtifact.version || 1})</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setActivityModalOpen(true)}
                aria-label="Activity & Artifacts"
                title="Activity & Approvals"
                className="p-1.5 rounded-lg text-text-main hover:text-text-main hover:bg-surface-hover transition-colors cursor-pointer"
              >
                <PanelRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(window.location.href);
                  setCopyToast(true);
                  setTimeout(() => setCopyToast(false), 2000);
                }}
                aria-label="Share chat link"
                title="Share chat"
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border bg-surface hover:bg-surface-hover text-xs font-medium text-text-main transition-colors shadow-xs cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Share</span>
              </button>
            </div>
          </div>

          {/* Thread messages or Centered Empty State */}
          {isThreadEmpty ? (
            <div className="flex-1 overflow-y-auto px-4 py-12 flex flex-col items-center justify-center select-none animate-in fade-in custom-scrollbar">
              <div className="max-w-2xl md:max-w-3xl w-full flex flex-col items-center">
                {/* Clean Claude serif heading */}
                <h1 className="font-serif text-3xl md:text-4xl text-text-main font-normal tracking-tight mb-7 text-center select-none">
                  What are we working on?
                </h1>

                {/* Centered Composer */}
                <div className="w-full text-left">
                  <AssistantComposer
                    input={input}
                    setInput={setInput}
                    onSend={handleSend}
                    onStop={handleStop}
                    isStreaming={isStreaming}
                    mode={mode}
                    onModeChange={setMode}
                    thinking={thinking}
                    onThinkingChange={(newThinking) => {
                      setThinking(newThinking);
                      if (conversationId) {
                        assistantApi.updateConversation(conversationId, { thinking: newThinking });
                      }
                    }}
                    isCenteredEmptyState={true}
                  />
                </div>
              </div>
            </div>
          ) : (
            <>
              <AssistantThread
                messages={displayMessages}
                isStreaming={isStreaming}
                streamingText={streamingText}
                isThinking={isThinking}
                streamingThought={streamingThought}
                actionCards={actionCards}
                onSelectMode={async (newMode) => {
                  setMode(newMode as AccessMode);
                  if (conversationId) {
                    await assistantApi.updateConversation(conversationId, { mode: newMode });
                  }
                  setActionCards((prev) => prev.filter((c) => c.cardType !== 'mode_prompt'));
                }}
                onActionComplete={() => {
                  loadPendingApprovals();
                  if (conversationId) {
                    assistantApi.getConversation(conversationId).then((c) => setMessages(c.messages || []));
                  }
                }}
                onRegenerate={handleRegenerate}
                onEditMessage={handleEditMessage}
                onFeedback={(id, rating, comment) => assistantApi.sendFeedback(id, rating, comment)}
                onRetryError={handleRegenerate}
                onOpenArtifact={handleOpenArtifact}
                lastError={lastError}
                isTemporary={isTemporary}
              />

              {/* Bottom Pinned Composer */}
              <AssistantComposer
                input={input}
                setInput={setInput}
                onSend={handleSend}
                onStop={handleStop}
                isStreaming={isStreaming}
                mode={mode}
                onModeChange={setMode}
                thinking={thinking}
                onThinkingChange={(newThinking) => {
                  setThinking(newThinking);
                  if (conversationId) {
                    assistantApi.updateConversation(conversationId, { thinking: newThinking });
                  }
                }}
              />
            </>
          )}
        </div>

        {/* Interactive Artifact Side Panel */}
        <ArtifactSidePanel
          artifact={activeArtifact}
          isOpen={isArtifactPanelOpen}
          onClose={() => setIsArtifactPanelOpen(false)}
          onUpdateArtifact={handleUpdateArtifact}
          onAskChanges={handleAskArtifactChanges}
        />
      </div>

      {/* Activity & Approvals Modal */}
      <AssistantActivityModal
        isOpen={activityModalOpen}
        onClose={() => {
          setActivityModalOpen(false);
          loadPendingApprovals();
        }}
      />
    </div>
  );
}
