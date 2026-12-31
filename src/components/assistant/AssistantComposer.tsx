import React, { useState, useRef, useEffect, KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Square, Plus, Mic, X, FileText, Image as ImageIcon,
  Check, Folder, ArrowUp, Ghost, Bot,
  Users, Briefcase, Building2, Inbox, Plug, Library, Zap,
} from 'lucide-react';
import { Sparkle } from '@phosphor-icons/react';
import { assistantApi, type AssistantProject } from '../../lib/api/assistant';
import { STONE_AGENT_PRESETS } from './AgentLibrary';
import { ContextRing } from './ThreadMenu';

export type AccessMode = 'read_only' | 'draft' | 'full';
export type ThinkingMode = 'auto' | 'deep' | 'standard';

/** Stone skills — typing "/" opens these; picking one prefills the prompt. */
export const COMPOSER_SKILLS = [
  { id: 'follow-up', name: 'Draft follow-ups', desc: 'Personal drafts for quiet leads — you approve every send', prompt: 'Draft personalized follow-ups for my quietest open leads. Show me each draft before anything is sent.' },
  { id: 'pipeline', name: 'Audit pipeline', desc: 'Stale deals, revenue at risk, next three moves', prompt: 'Audit my active pipeline: stale deals, revenue at risk, and the three moves that matter most this week.' },
  { id: 'leads', name: 'Find leads', desc: 'New prospects that match your best customers', prompt: 'Find new leads that match my best current customers and summarize why each one fits.' },
  { id: 'brief', name: 'Daily brief', desc: 'New leads, replies waiting, tasks due, overdue', prompt: 'Give me today’s brief: new leads, replies waiting, tasks due, and anything overdue.' },
  { id: 'approvals', name: 'Review approvals', desc: 'Flag risky pending approvals before you decide', prompt: 'Review my pending approvals and flag anything I should look at closely before deciding.' },
  { id: 'summarize', name: 'Summarize activity', desc: 'What changed across the business recently', prompt: 'Summarize recent activity across contacts, deals, and inbox — what changed and what needs me?' },
];

const MODEL_TIERS: Array<{ id: ThinkingMode; label: string; desc: string; think: 'auto' | 'extended' }> = [
  { id: 'standard', label: 'Fast', desc: 'Quick, direct answers for everyday asks', think: 'auto' },
  { id: 'auto', label: 'Auto', desc: 'Balanced speed and depth, chosen per request', think: 'auto' },
  { id: 'deep', label: 'Deep', desc: 'Extended reasoning for audits and hard calls', think: 'extended' },
];

const MODE_OPTIONS: Array<{ id: AccessMode; label: string; desc: string }> = [
  { id: 'read_only', label: 'Read-only', desc: 'Looks things up, never changes records' },
  { id: 'draft', label: 'Draft', desc: 'Prepares work, asks before sending or changing' },
  { id: 'full', label: 'Full autonomy', desc: 'Acts directly — approval gates still apply' },
];

export interface ComposerAttachment {
  type: 'image' | 'file';
  name: string;
  mimeType: string;
  data: string;
  size: number;
}

interface AssistantComposerProps {
  input: string;
  setInput: (value: string) => void;
  onSend: (content: string, attachments?: ComposerAttachment[]) => void;
  onStop?: () => void;
  isStreaming: boolean;
  disabled?: boolean;
  mode: AccessMode;
  onModeChange: (mode: AccessMode) => void;
  thinking?: 'auto' | 'extended';
  onThinkingChange?: (thinking: 'auto' | 'extended') => void;
  maxChars?: number;
  isCenteredEmptyState?: boolean;
  selectedProjectId?: string | null;
  onSelectProject?: (projectId: string | null) => void;
  placeholder?: string;
  isTemporary?: boolean;
  onToggleTemporary?: () => void;
  /** Real token count for the context ring below the composer. */
  contextTokens?: number;
}

type MenuKind = 'add' | 'model' | 'mode' | null;

export function AssistantComposer({
  input,
  setInput,
  onSend,
  onStop,
  isStreaming,
  disabled = false,
  mode,
  onModeChange,
  thinking = 'auto',
  onThinkingChange,
  maxChars = 20000,
  isCenteredEmptyState = false,
  selectedProjectId = null,
  onSelectProject,
  placeholder,
  isTemporary = false,
  onToggleTemporary,
  contextTokens = 0,
}: AssistantComposerProps) {
  const navigate = useNavigate();
  const [attachments, setAttachments] = useState<ComposerAttachment[]>([]);
  const [isRecording, setIsRecording] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [thinkingMode, setThinkingMode] = useState<ThinkingMode>(() =>
    thinking === 'extended' ? 'deep' : 'auto'
  );
  const [menu, setMenu] = useState<MenuKind>(null);
  const [addView, setAddView] = useState<'root' | 'projects'>('root');
  const [projects, setProjects] = useState<AssistantProject[]>([]);
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(selectedProjectId);
  const [highlight, setHighlight] = useState(0);

  const rootRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);

  const charCount = input.length;
  const isNearLimit = charCount >= maxChars - 1000;
  const isOverLimit = charCount > maxChars;
  const hasSendContent = (input.trim().length > 0 || attachments.length > 0) && !isOverLimit && !disabled;
  const selectedProject = projects.find((p) => p.id === currentProjectId);

  // "/" skills and "@" mention triggers at the end of the input.
  const slashMatch = input.match(/(^|\s)\/([a-z-]*)$/i);
  const mentionMatch = input.match(/(^|\s)@([\w-]*)$/);
  const slashQuery = slashMatch ? slashMatch[2].toLowerCase() : null;
  const mentionQuery = mentionMatch ? mentionMatch[2].toLowerCase() : null;
  const skillResults = slashQuery !== null
    ? COMPOSER_SKILLS.filter((s) => s.name.toLowerCase().includes(slashQuery) || s.id.includes(slashQuery))
    : [];
  const mentionAgents = mentionQuery !== null
    ? STONE_AGENT_PRESETS.filter((a) => a.name.toLowerCase().includes(mentionQuery))
    : [];
  const mentionProjects = mentionQuery !== null
    ? projects.filter((p) => !p.archivedAt && p.name.toLowerCase().includes(mentionQuery))
    : [];
  const mentionRecords = mentionQuery !== null
    ? [
        { id: 'contacts', name: 'Contacts', icon: <Users className="w-4 h-4" /> },
        { id: 'deals', name: 'Deals', icon: <Briefcase className="w-4 h-4" /> },
        { id: 'companies', name: 'Companies', icon: <Building2 className="w-4 h-4" /> },
        { id: 'inbox', name: 'Inbox', icon: <Inbox className="w-4 h-4" /> },
      ].filter((r) => r.name.toLowerCase().includes(mentionQuery))
    : [];
  const inlineMenuOpen = (slashQuery !== null && skillResults.length > 0)
    || (mentionQuery !== null && (mentionAgents.length + mentionProjects.length + mentionRecords.length) > 0);
  const inlineCount = slashQuery !== null
    ? skillResults.length
    : mentionAgents.length + mentionProjects.length + mentionRecords.length;

  useEffect(() => { setHighlight(0); }, [slashQuery, mentionQuery]);

  useEffect(() => {
    assistantApi.listProjects().then(setProjects).catch(() => {});
  }, []);

  useEffect(() => {
    if (selectedProjectId !== undefined) setCurrentProjectId(selectedProjectId);
  }, [selectedProjectId]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setMenu(null);
    }
    function handleKeyDown(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') setMenu(null);
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  useEffect(() => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.onresult = (event: any) => {
        let transcript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          transcript += event.results[i][0].transcript;
        }
        setInput(input ? `${input} ${transcript}` : transcript);
      };
      recognition.onerror = () => setIsRecording(false);
      recognition.onend = () => setIsRecording(false);
      recognitionRef.current = recognition;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setInput]);

  const toggleRecording = () => {
    if (!recognitionRef.current) {
      alert('Speech recognition is not supported in this browser.');
      return;
    }
    if (isRecording) {
      recognitionRef.current.stop();
      setIsRecording(false);
    } else {
      try {
        recognitionRef.current.start();
        setIsRecording(true);
      } catch {
        setIsRecording(false);
      }
    }
  };

  const processFiles = (files: FileList) => {
    Array.from(files).filter((f) => f.size <= 25 * 1024 * 1024).forEach((file) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const data = e.target?.result as string;
        setAttachments((prev) => [...prev, {
          type: file.type.startsWith('image/') ? 'image' : 'file',
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          data,
          size: file.size,
        }]);
      };
      if (file.type.startsWith('image/')) reader.readAsDataURL(file);
      else reader.readAsText(file);
    });
  };

  const handleSendClick = () => {
    if (isStreaming) {
      onStop?.();
    } else if (hasSendContent) {
      onSend(input.trim(), attachments.length > 0 ? attachments : undefined);
      setAttachments([]);
    }
  };

  const pickSkill = (skill: (typeof COMPOSER_SKILLS)[number]) => {
    setInput(skill.prompt);
    textareaRef.current?.focus();
  };

  const pickMention = (label: string) => {
    setInput(input.replace(/@([\w-]*)$/, `@${label} `));
    textareaRef.current?.focus();
  };

  const pickInlineHighlighted = () => {
    if (slashQuery !== null) {
      const skill = skillResults[highlight];
      if (skill) pickSkill(skill);
      return;
    }
    const flat: string[] = [
      ...mentionAgents.map((a) => a.name),
      ...mentionProjects.map((p) => p.name),
      ...mentionRecords.map((r) => r.name),
    ];
    if (flat[highlight]) pickMention(flat[highlight]);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (inlineMenuOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      setHighlight((h) => (e.key === 'ArrowDown'
        ? Math.min(h + 1, inlineCount - 1)
        : Math.max(h - 1, 0)));
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (inlineMenuOpen) pickInlineHighlighted();
      else handleSendClick();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (imageFiles.length > 0) {
      const dt = new DataTransfer();
      imageFiles.forEach((f) => dt.items.add(f));
      processFiles(dt.files);
    }
  };

  const placeholderText = placeholder
    || 'Type @ to mention agents, projects, or records, / for skills';

  let mentionIndex = -1;

  return (
    <div
      ref={rootRef}
      className={`w-full mx-auto relative shrink-0 ${isCenteredEmptyState ? '' : 'px-4 pb-[22px]'}`}
      style={{ maxWidth: isCenteredEmptyState ? 720 : 930 }}
    >
      <input
        type="file" ref={fileInputRef} multiple
        accept="image/*,application/pdf,text/csv,text/plain"
        onChange={(e) => { if (e.target.files) processFiles(e.target.files); e.target.value = ''; }}
        className="hidden"
      />
      <input
        type="file" ref={imageInputRef} multiple accept="image/*"
        onChange={(e) => { if (e.target.files) processFiles(e.target.files); e.target.value = ''; }}
        className="hidden"
      />

      {/* "/" skills menu */}
      {slashQuery !== null && skillResults.length > 0 && (
        <div className={`ma-menu absolute right-4 sm:right-auto sm:w-[420px] bottom-full mb-2 ${isCenteredEmptyState ? 'left-0' : 'left-4'}`} role="listbox" aria-label="Skills">
          <div className="ma-menu-label">Skills</div>
          {skillResults.map((skill, i) => (
            <button
              key={skill.id} type="button" role="option" aria-selected={i === highlight}
              data-active={i === highlight}
              className="ma-menu-item"
              onMouseEnter={() => setHighlight(i)}
              onClick={() => pickSkill(skill)}
            >
              <Sparkle size={16} className="mt-0.5 shrink-0" aria-hidden />
              <span>
                <span className="ma-item-title block">{skill.name}</span>
                <span className="ma-item-desc block">{skill.desc}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      {/* "@" mention menu */}
      {mentionQuery !== null && inlineMenuOpen && slashQuery === null && (
        <div className={`ma-menu absolute right-4 sm:right-auto sm:w-[420px] bottom-full mb-2 max-h-[340px] overflow-y-auto ma-scroll ${isCenteredEmptyState ? 'left-0' : 'left-4'}`} role="listbox" aria-label="Mention">
          {mentionAgents.length > 0 && (
            <>
              <div className="ma-menu-label">Agents</div>
              {mentionAgents.map((agent) => {
                mentionIndex += 1;
                const i = mentionIndex;
                return (
                  <button key={agent.id} type="button" role="option" aria-selected={i === highlight}
                    data-active={i === highlight} className="ma-menu-item"
                    onMouseEnter={() => setHighlight(i)} onClick={() => pickMention(agent.name)}>
                    <Bot className="w-4 h-4 mt-0.5 shrink-0" />
                    <span>
                      <span className="ma-item-title block">{agent.name}</span>
                      <span className="ma-item-desc block">{agent.description}</span>
                    </span>
                  </button>
                );
              })}
            </>
          )}
          {mentionProjects.length > 0 && (
            <>
              <div className="ma-menu-label">Your agents &amp; projects</div>
              {mentionProjects.map((project) => {
                mentionIndex += 1;
                const i = mentionIndex;
                return (
                  <button key={project.id} type="button" role="option" aria-selected={i === highlight}
                    data-active={i === highlight} className="ma-menu-item"
                    onMouseEnter={() => setHighlight(i)} onClick={() => pickMention(project.name)}>
                    <Folder className="w-4 h-4 mt-0.5 shrink-0" />
                    <span>
                      <span className="ma-item-title block">{project.name}</span>
                      <span className="ma-item-desc block">{project.description || 'Saved instructions and context'}</span>
                    </span>
                  </button>
                );
              })}
            </>
          )}
          {mentionRecords.length > 0 && (
            <>
              <div className="ma-menu-label">Records</div>
              {mentionRecords.map((record) => {
                mentionIndex += 1;
                const i = mentionIndex;
                return (
                  <button key={record.id} type="button" role="option" aria-selected={i === highlight}
                    data-active={i === highlight} className="ma-menu-item"
                    onMouseEnter={() => setHighlight(i)} onClick={() => pickMention(record.name)}>
                    <span className="mt-0.5 shrink-0">{record.icon}</span>
                    <span>
                      <span className="ma-item-title block">{record.name}</span>
                      <span className="ma-item-desc block">Ask about your {record.name.toLowerCase()}</span>
                    </span>
                  </button>
                );
              })}
            </>
          )}
        </div>
      )}

      <div
        onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => { e.preventDefault(); setIsDragging(false); if (e.dataTransfer.files) processFiles(e.dataTransfer.files); }}
        className={`ma-composer relative flex flex-col px-4 pb-[3px] ${isCenteredEmptyState ? 'pt-[15px]' : 'ma-composer-compact pt-[18px]'}`}
        style={isDragging ? { borderColor: '#4a4a4a' } : undefined}
      >
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 pb-2.5">
            {attachments.map((att, idx) => (
              <span key={idx} className="ma-chip" style={{ padding: '4px 6px 4px 10px', color: 'var(--ma-secondary)' }}>
                {att.type === 'image' ? <ImageIcon className="w-3.5 h-3.5" /> : <FileText className="w-3.5 h-3.5" />}
                <span className="truncate max-w-[140px]">{att.name}</span>
                <span className="ma-muted">({Math.round(att.size / 1024)} KB)</span>
                <button type="button" aria-label="Remove attachment" className="ma-icon-btn" style={{ width: 18, height: 18 }}
                  onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}>
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="relative flex-1 w-full">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            rows={isCenteredEmptyState ? 3 : 1}
            placeholder={placeholderText}
            aria-label={placeholderText}
            disabled={disabled}
            className="ma-textarea w-full bg-transparent resize-none outline-none p-0 border-0 focus:ring-0 overflow-y-auto"
            style={{ caretColor: '#fff' }}
          />
        </div>

        {/* Bottom row inside composer: + only (left), mic + send (right).
            Access mode / model tier live below the box, per Jack's shots.
            -translate-y-[6px]: audit — +/mic/send sit 6px higher off
            the box floor without growing the composer. */}
        <div className="flex items-center gap-1.5 pt-1 -translate-y-[6px] select-none -mx-[5px]">
          <div className="relative">
            <button
              type="button"
              aria-label="Add"
              aria-haspopup="menu"
              aria-expanded={menu === 'add'}
              className="ma-icon-btn"
              style={menu === 'add' ? { background: 'var(--ma-selected)', color: 'var(--ma-text)' } : { color: 'var(--ma-text)' }}
              onClick={() => { setMenu(menu === 'add' ? null : 'add'); setAddView('root'); }}
            >
              <Plus className="w-[18px] h-[18px]" strokeWidth={1.75} />
            </button>
            {menu === 'add' && (
              <div className={`ma-menu ma-plus-menu absolute left-[-12px] w-[672px] max-w-[calc(100vw-48px)] ${isCenteredEmptyState ? 'bottom-[calc(100%+92px)]' : 'bottom-[calc(100%+68px)]'}`} role="menu" aria-label="Add">
                {addView === 'root' ? (
                  <>
                    <button type="button" className="ma-menu-item" onClick={() => { setMenu(null); imageInputRef.current?.click(); }}>
                      <ImageIcon className="w-4 h-4 mt-0.5 shrink-0" />
                      <span>
                        <span className="ma-item-title block">Add photos</span>
                        <span className="ma-item-desc block">Images from your device</span>
                      </span>
                    </button>
                    <button type="button" className="ma-menu-item" onClick={() => { setMenu(null); fileInputRef.current?.click(); }}>
                      <FileText className="w-4 h-4 mt-0.5 shrink-0" />
                      <span>
                        <span className="ma-item-title block">Add files</span>
                        <span className="ma-item-desc block">Documents and other files</span>
                      </span>
                    </button>
                    <button type="button" className="ma-menu-item" onClick={() => { setMenu(null); setInput(input ? `${input} @` : '@'); textareaRef.current?.focus(); }}>
                      <Library className="w-4 h-4 mt-0.5 shrink-0" />
                      <span className="flex-1">
                        <span className="ma-item-title block">Add from library</span>
                        <span className="ma-item-desc block">Reference agents, projects, or records</span>
                      </span>
                      <span className="ma-muted text-[12px] mt-0.5">@</span>
                    </button>
                    <button type="button" className="ma-menu-item" onClick={() => { setMenu(null); setInput(input ? `${input} /` : '/'); textareaRef.current?.focus(); }}>
                      <Zap className="w-4 h-4 mt-0.5 shrink-0" />
                      <span className="flex-1">
                        <span className="ma-item-title block">Skills &amp; commands</span>
                        <span className="ma-item-desc block">Browse available skills</span>
                      </span>
                      <span className="ma-muted text-[12px] mt-0.5">/</span>
                    </button>
                    <div className="ma-menu-label" style={{ borderTop: '1px solid var(--ma-border)', marginTop: 4, paddingTop: 10 }}>Connections</div>
                    <button type="button" className="ma-menu-item" onClick={() => { setMenu(null); navigate('/settings?tab=integrations'); }}>
                      <Plus className="w-4 h-4 mt-0.5 shrink-0" />
                      <span>
                        <span className="ma-item-title block">Add connections</span>
                        <span className="ma-item-desc block">Connect more apps to Stone</span>
                      </span>
                    </button>
                    <button type="button" className="ma-menu-item" onClick={() => { setMenu(null); navigate('/settings?tab=integrations'); }}>
                      <Plug className="w-4 h-4 mt-0.5 shrink-0" />
                      <span>
                        <span className="ma-item-title block">Manage connections</span>
                        <span className="ma-item-desc block">Accounts, permissions, and settings</span>
                      </span>
                    </button>
                    <div className="ma-menu-label" style={{ borderTop: '1px solid var(--ma-border)', marginTop: 4, paddingTop: 10 }}>Stone</div>
                    <button type="button" className="ma-menu-item" onClick={() => setAddView('projects')}>
                      <Folder className="w-4 h-4 mt-0.5 shrink-0" />
                      <span>
                        <span className="ma-item-title block">Project context</span>
                        <span className="ma-item-desc block">{selectedProject ? `Using ${selectedProject.name}` : 'Attach a saved agent or project'}</span>
                      </span>
                    </button>
                    {onToggleTemporary && (
                      <button type="button" className="ma-menu-item" onClick={() => { setMenu(null); onToggleTemporary(); }}>
                        <Ghost className="w-4 h-4 mt-0.5 shrink-0" />
                        <span className="flex-1">
                          <span className="ma-item-title block">{isTemporary ? 'Temporary chat is on' : 'Temporary chat'}</span>
                          <span className="ma-item-desc block">This conversation won’t be saved to history</span>
                        </span>
                        {isTemporary && <Check className="w-4 h-4 mt-0.5 shrink-0" />}
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <div className="ma-menu-label">Project context</div>
                    <button type="button" className="ma-menu-item" onClick={() => { setCurrentProjectId(null); onSelectProject?.(null); setMenu(null); }}>
                      <span className="flex-1">
                        <span className="ma-item-title block">No project</span>
                        <span className="ma-item-desc block">General chat, no saved instructions</span>
                      </span>
                      {!currentProjectId && <Check className="w-4 h-4 mt-0.5" />}
                    </button>
                    {projects.filter((p) => !p.archivedAt).map((project) => (
                      <button key={project.id} type="button" className="ma-menu-item"
                        onClick={() => { setCurrentProjectId(project.id); onSelectProject?.(project.id); setMenu(null); }}>
                        <span className="flex-1 min-w-0">
                          <span className="ma-item-title block truncate">{project.name}</span>
                          <span className="ma-item-desc block truncate">{project.description || 'Saved instructions and context'}</span>
                        </span>
                        {currentProjectId === project.id && <Check className="w-4 h-4 mt-0.5 shrink-0" />}
                      </button>
                    ))}
                    <button type="button" className="ma-menu-item" onClick={() => { setMenu(null); navigate('/assistant/projects'); }}>
                      <Folder className="w-4 h-4 mt-0.5 shrink-0" />
                      <span>
                        <span className="ma-item-title block">Manage projects</span>
                        <span className="ma-item-desc block">Files, instructions, and visibility</span>
                      </span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="flex-1" />

          {isNearLimit && (
            <span className="text-[12px] ma-muted font-mono mr-1">
              {charCount.toLocaleString()} / {maxChars.toLocaleString()}
            </span>
          )}

          <button
            type="button"
            onClick={toggleRecording}
            aria-label={isRecording ? 'Stop voice recording' : 'Voice input'}
            title={isRecording ? 'Listening... click to stop' : 'Voice input'}
            className="ma-icon-btn"
            style={{ color: isRecording ? '#f87171' : 'var(--ma-text)' }}
          >
            <Mic className="w-[18px] h-[18px]" />
          </button>

          {isStreaming ? (
            <button type="button" onClick={onStop} aria-label="Stop generating" className="ma-send">
              <Square className="w-3 h-3 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSendClick}
              disabled={!hasSendContent}
              aria-label="Send message"
              className="ma-send"
            >
              <ArrowUp className="w-[18px] h-[18px]" strokeWidth={2.5} />
            </button>
          )}
        </div>
      </div>

      {/* Below the box: Stone Cloud left, Auto + context ring right.
          Auto = real thinking tier; ring = real tokens, click for access mode. */}
      <div className="flex items-center justify-between px-4 pt-2.5 select-none">
        <span className="flex items-center gap-1.5 text-[14px] ma-secondary">
          <StoneMark className="w-4 h-4 ma-text" />
          Stone Cloud{isTemporary ? <span className="ma-muted">· Temporary chat</span> : null}
          {selectedProject ? <span className="ma-muted truncate max-w-[180px]">· {selectedProject.name}</span> : null}
        </span>
        <span className="flex items-center gap-2.5">
          <span className="relative">
            <button
              type="button" aria-haspopup="menu" aria-expanded={menu === 'model'} aria-label="Model"
              className="flex items-center gap-1.5 text-[14px] font-medium ma-text cursor-pointer"
              onClick={() => setMenu(menu === 'model' ? null : 'model')}
            >
              <Sparkle size={14} aria-hidden />
              {MODEL_TIERS.find((t) => t.id === thinkingMode)?.label}
            </button>
            {menu === 'model' && (
              <div className="ma-menu absolute right-0 bottom-full mb-2 w-[300px] max-w-[calc(100vw-48px)]" role="menu" aria-label="Model">
                <div className="ma-menu-label">Stone AI model</div>
                {MODEL_TIERS.map((tier) => (
                  <button key={tier.id} type="button" className="ma-menu-item"
                    onClick={() => { setThinkingMode(tier.id); onThinkingChange?.(tier.think); setMenu(null); }}>
                    <span className="flex-1">
                      <span className="ma-item-title block">{tier.label}</span>
                      <span className="ma-item-desc block">{tier.desc}</span>
                    </span>
                    {thinkingMode === tier.id && <Check className="w-4 h-4 mt-0.5" />}
                  </button>
                ))}
              </div>
            )}
          </span>
          <span className="relative">
            <button
              type="button" aria-haspopup="menu" aria-expanded={menu === 'mode'}
              aria-label={`Access mode: ${MODE_OPTIONS.find((m) => m.id === mode)?.label}. Context: ${contextTokens.toLocaleString()} tokens used in this chat`}
              title={`${MODE_OPTIONS.find((m) => m.id === mode)?.label} · ${contextTokens.toLocaleString()} tokens used in this chat`}
              className="flex items-center cursor-pointer"
              onClick={() => setMenu(menu === 'mode' ? null : 'mode')}
            >
              <ContextRing usedTokens={contextTokens} />
            </button>
            {menu === 'mode' && (
              <div className="ma-menu absolute right-0 bottom-full mb-2 w-[300px] max-w-[calc(100vw-48px)]" role="menu" aria-label="Access mode">
                <div className="ma-menu-label">Access mode · {contextTokens.toLocaleString()} tokens used</div>
                {MODE_OPTIONS.map((option) => (
                  <button key={option.id} type="button" className="ma-menu-item"
                    onClick={() => { onModeChange(option.id); setMenu(null); }}>
                    <span className="flex-1">
                      <span className="ma-item-title block">{option.label}</span>
                      <span className="ma-item-desc block">{option.desc}</span>
                    </span>
                    {mode === option.id && <Check className="w-4 h-4 mt-0.5" />}
                  </button>
                ))}
              </div>
            )}
          </span>
        </span>
      </div>
    </div>
  );
}

/** Stone mark: twin peaks, original geometry (not the Macro logo). */
export function StoneMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 16" className={className} aria-hidden="true" fill="currentColor">
      <path d="M1 15 L8 3 L12 10 L14.5 5.5 L19 13 L21 9.5 L23 15 Z" />
    </svg>
  );
}
