import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import {
  Menu,
  Upload, PanelRight, Layers, Sparkles, Link2, PanelLeftOpen, FolderPlus, Check
} from 'lucide-react';
import { PlayCircle } from '@phosphor-icons/react';
import { SUPPORT_URL } from '../../lib/community';
import { AssistantSidebar } from '../../components/assistant/AssistantSidebar';
import { AssistantThread } from '../../components/assistant/AssistantThread';
import {
  AssistantComposer,
  StoneMark,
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
import { AgentLibrary, type StoneAgentPreset } from '../../components/assistant/AgentLibrary';
import { ThreadMenu } from '../../components/assistant/ThreadMenu';
import type { WorkLogEntry } from '../../components/assistant/WorkLog';
import type { AssistantProject } from '../../lib/api/assistant';
import '../../components/assistant/macroAgent.css';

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
  // Jack (2026-12-31): Agents sidebar stays open on the AI home / new chat,
  // closes when entering a thread, and reopens back on the home. Manual
  // show/hide within a view is respected until the next thread/home change.
  const [panelHidden, setPanelHidden] = useState(() => !!conversationId);
  useEffect(() => {
    setPanelHidden(!!conversationId || isTemporary);
  }, [conversationId, isTemporary]);
  const [linkProjectOpen, setLinkProjectOpen] = useState(false);
  const [projects, setProjects] = useState<AssistantProject[]>([]);
  const [view, setView] = useState<'chat' | 'library'>('chat');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [actionCards, setActionCards] = useState<ActionCardProps[]>([]);
  const [workLog, setWorkLog] = useState<WorkLogEntry[]>([]);
  const [activityModalOpen, setActivityModalOpen] = useState(false);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);

  // Active Artifact side panel state
  const [activeArtifact, setActiveArtifact] = useState<ArtifactItem | null>(null);
  const [isArtifactPanelOpen, setIsArtifactPanelOpen] = useState(false);
  const [copyToast, setCopyToast] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const linkProjectRef = useRef<HTMLSpanElement>(null);
  const createdConvoIdRef = useRef<string | null>(null);

  // Link-project menu closes on outside click / Escape like every other menu.
  useEffect(() => {
    if (!linkProjectOpen) return;
    const onDown = (e: MouseEvent) => {
      if (linkProjectRef.current && !linkProjectRef.current.contains(e.target as Node)) setLinkProjectOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') setLinkProjectOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [linkProjectOpen]);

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

  useEffect(() => {
    assistantApi.listProjects().then(setProjects).catch(() => {});
  }, []);

  // Load active conversation
  useEffect(() => {
    setActionCards([]);
    setWorkLog([]);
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
    setView('chat');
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
          ...(selectedProjectId ? { projectId: selectedProjectId } : {}),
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
          } else if (evt.type === 'tool_start') {
            setWorkLog((prev) => [...prev, {
              id: evt.data.toolCallId || `tool-${Date.now()}`,
              toolName: evt.data.toolName,
              status: 'running',
              args: evt.data.args,
              startedAt: Date.now(),
            }]);
          } else if (evt.type === 'proposal') {
            setWorkLog((prev) => [...prev, {
              id: evt.data.toolCallId || `tool-${Date.now()}`,
              toolName: evt.data.toolName,
              status: 'proposed',
              args: evt.data.args,
            }]);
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
            setWorkLog((prev) => [...prev, {
              id: evt.data.toolCallId || `tool-${Date.now()}`,
              toolName: evt.data.toolName,
              status: 'waiting_approval',
              args: evt.data.args,
            }]);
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
            setWorkLog((prev) => {
              const idx = prev.findIndex((e) => e.id === evt.data.toolCallId);
              const done: WorkLogEntry = {
                id: evt.data.toolCallId || `tool-${Date.now()}`,
                toolName: evt.data.toolName,
                status: evt.data.error ? 'failed' : 'done',
                args: idx >= 0 ? prev[idx].args : undefined,
                result: evt.data.result,
                error: evt.data.error,
                durationMs: evt.data.durationMs
                  ?? (idx >= 0 && prev[idx].startedAt ? Date.now() - (prev[idx].startedAt as number) : undefined),
              };
              if (idx >= 0) {
                const next = [...prev];
                next[idx] = done;
                return next;
              }
              return [...prev, done];
            });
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

  const handleUsePreset = (preset: StoneAgentPreset) => {
    handleNewChat();
    setMode(preset.mode);
    setThinking(preset.thinking);
    setInput(preset.prompt);
  };

  const handleUseProject = (project: AssistantProject) => {
    handleNewChat();
    setSelectedProjectId(project.id);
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
  const contextTokens = displayMessages.reduce(
    (sum, m) => sum + ((m as AssistantMessage).inputTokens || 0) + ((m as AssistantMessage).outputTokens || 0), 0);
  const copyChatLink = () => {
    navigator.clipboard.writeText(window.location.href);
    setCopyToast(true);
    setTimeout(() => setCopyToast(false), 2000);
  };

  if (!FEATURES.assistant) {
    return null;
  }

  return (
    <div className="ma-root flex h-full w-full font-sans relative z-0 overflow-hidden">
      {/* Toast */}
      {copyToast && (
        <div className="ma-panel fixed top-4 right-4 z-50 px-3.5 py-2 text-[13px] ma-text flex items-center gap-2" style={{ borderRadius: 999 }}>
          <span>Chat link copied to clipboard</span>
        </div>
      )}

      {/* Mobile Slide-over Drawer (< 1024px) */}
      {mobileSidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0" style={{ background: "rgba(0,0,0,.6)" }}
            onClick={() => setMobileSidebarOpen(false)}
          />
          <div className="relative h-full z-10">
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
              libraryActive={view === 'library'}
              onOpenLibrary={() => { setView('library'); setMobileSidebarOpen(false); }}
              onHide={() => setMobileSidebarOpen(false)}
            />
          </div>
        </div>
      )}

      {/* ── Main Full-Bleed Split View: Sidebar on Left, Chat Canvas on Right ── */}
      <div className="flex-1 flex overflow-hidden w-full relative z-10">
        {/* Left Desktop Sidebar */}
        <div className={`hidden h-full shrink-0 ${panelHidden ? '' : 'lg:flex'}`}>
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
            libraryActive={view === 'library'}
            onOpenLibrary={() => setView('library')}
            onHide={() => setPanelHidden(true)}
          />
        </div>

        {/* Right Detail Chat Thread & Composer Canvas */}
        <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden relative" style={{ background: "var(--ma-bg)" }}>
          {/* Page header only (no Stone topbar): thread title + ... on the
              left, Link project / Share / link / panel on the right.
              Empty state has no header, per Jack's screenshots. */}
          {(view === 'library' || currentConversation || isTemporary) && (
            <div className="h-[40px] px-3 flex items-center justify-between shrink-0 z-20 select-none">
              <div className="flex items-center gap-1.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(true)}
                  aria-label="Open conversation menu"
                  className="ma-mobile-only ma-icon-btn"
                >
                  <Menu className="w-4 h-4" />
                </button>
                {panelHidden && (
                  <button
                    type="button"
                    onClick={() => setPanelHidden(false)}
                    aria-label="Show agents panel"
                    title="Show panel"
                    className="ma-desktop-only ma-icon-btn"
                  >
                    <PanelLeftOpen className="w-4 h-4" />
                  </button>
                )}
                {view === 'library' ? (
                  <span className="text-[14px] font-semibold ma-text">Agents</span>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: '#38bdf8' }} />
                    <span className="text-[14px] font-medium ma-text max-w-[240px] md:max-w-[460px] truncate">
                      {isTemporary ? 'Temporary chat' : (currentConversation?.title || 'AI Agent')}
                    </span>
                    {view === 'chat' && currentConversation && (
                      <ThreadMenu
                        hideRing
                        conversation={currentConversation}
                        messages={messages}
                        mode={mode}
                        thinking={thinking}
                        onRename={handleRenameChat}
                        onTogglePin={handleTogglePin}
                        onDelete={handleDeleteChat}
                        onShare={copyChatLink}
                      />
                    )}
                  </>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {activeArtifact && (
                  <button
                    type="button"
                    onClick={() => setIsArtifactPanelOpen(!isArtifactPanelOpen)}
                    aria-label="Toggle Artifact panel"
                    title="Toggle Artifact panel"
                    className="ma-pill"
                    style={isArtifactPanelOpen ? { background: 'var(--ma-selected)', color: 'var(--ma-text)' } : undefined}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Artifact (v{activeArtifact.version || 1})</span>
                  </button>
                )}
                {view === 'chat' && currentConversation && (
                  <>
                    <span ref={linkProjectRef} className="relative hidden sm:block">
                      <button
                        type="button" className="ma-pill" aria-haspopup="menu" aria-expanded={linkProjectOpen}
                        onClick={() => setLinkProjectOpen(!linkProjectOpen)}
                      >
                        <FolderPlus className="w-3.5 h-3.5" />
                        {selectedProjectId
                          ? (projects.find((p) => p.id === selectedProjectId)?.name || 'Linked project')
                          : 'Link project'}
                      </button>
                      {linkProjectOpen && (
                        <span className="ma-menu absolute right-0 top-full mt-1.5 w-[280px] block" role="menu" aria-label="Link project">
                          <button type="button" className="ma-menu-item"
                            onClick={() => { setSelectedProjectId(null); setLinkProjectOpen(false); }}>
                            <span className="flex-1">
                              <span className="ma-item-title block">No project</span>
                              <span className="ma-item-desc block">General chat, no saved instructions</span>
                            </span>
                            {!selectedProjectId && <Check className="w-4 h-4 mt-0.5" />}
                          </button>
                          {projects.filter((p) => !p.archivedAt).map((project) => (
                            <button key={project.id} type="button" className="ma-menu-item"
                              onClick={() => { setSelectedProjectId(project.id); setLinkProjectOpen(false); }}>
                              <span className="flex-1 min-w-0">
                                <span className="ma-item-title block truncate">{project.name}</span>
                                <span className="ma-item-desc block truncate">{project.description || 'Saved instructions and context'}</span>
                              </span>
                              {selectedProjectId === project.id && <Check className="w-4 h-4 mt-0.5 shrink-0" />}
                            </button>
                          ))}
                        </span>
                      )}
                    </span>
                    <button
                      type="button" onClick={copyChatLink}
                      aria-label="Share chat link" title="Share chat"
                      className="ma-pill"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Share</span>
                    </button>
                    <button
                      type="button" onClick={copyChatLink}
                      aria-label="Copy chat link" title="Copy link"
                      className="ma-icon-btn" style={{ width: 28, height: 28 }}
                    >
                      <Link2 className="w-4 h-4" />
                    </button>
                  </>
                )}
                {view === 'chat' && (
                <button
                  type="button"
                  onClick={() => setActivityModalOpen(true)}
                  aria-label="Activity & Artifacts"
                  title="Activity & Approvals"
                  className="ma-icon-btn" style={{ width: 28, height: 28 }}
                >
                  <PanelRight className="w-4 h-4" />
                </button>
                )}
              </div>
            </div>
          )}
          {/* Empty state: only mobile / hidden-panel reopen controls */}
          {view === 'chat' && !currentConversation && !isTemporary && (
            <div className="absolute top-2.5 left-3 z-20 flex items-center gap-1">
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(true)}
                aria-label="Open conversation menu"
                className="ma-mobile-only ma-icon-btn"
              >
                <Menu className="w-4 h-4" />
              </button>
              {panelHidden && (
                <button
                  type="button"
                  onClick={() => setPanelHidden(false)}
                  aria-label="Show agents panel"
                  title="Show panel"
                  className="ma-desktop-only ma-icon-btn"
                >
                  <PanelLeftOpen className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          {view === 'library' ? (
            <AgentLibrary onUsePreset={handleUsePreset} onUseProject={handleUseProject} />
          ) : isThreadEmpty ? (
            <div className="flex-1 overflow-y-auto ma-scroll px-4 grid grid-rows-[1fr_auto_1fr] justify-items-center" style={{ paddingBottom: '4.5vh' }}>
              <div aria-hidden />
              <div className="w-full flex flex-col items-center" style={{ maxWidth: 720 }}>
                <h1 className="ma-greeting ma-text mb-7 text-center select-none flex items-center gap-[6px]">
                  <StoneMark className="w-9 h-6 shrink-0" />
                  What should we work on?
                </h1>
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
                    selectedProjectId={selectedProjectId}
                    onSelectProject={setSelectedProjectId}
                    isTemporary={isTemporary}
                    onToggleTemporary={() => setIsTemporary(!isTemporary)}
                    contextTokens={contextTokens}
                  />
                </div>
              </div>
              {/* Help pill outside the centered block (bottom grid cell):
                  Stone has no tutorial video yet; the help equivalent is
                  the Discord community (same destination as Support). */}
              <a
                href={SUPPORT_URL}
                target="_blank"
                rel="noreferrer"
                className="mt-6 inline-flex h-8 items-center gap-2 self-start rounded-full px-3.5 text-[13.5px] font-medium ma-text"
                style={{ background: '#1b1b1b' }}
              >
                <PlayCircle size={16} aria-hidden /> Stone help &amp; tutorials
              </a>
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
                workLog={workLog}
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
                onStop={handleStop}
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
                selectedProjectId={selectedProjectId}
                onSelectProject={setSelectedProjectId}
                isTemporary={isTemporary}
                onToggleTemporary={() => setIsTemporary(!isTemporary)}
                contextTokens={contextTokens}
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
