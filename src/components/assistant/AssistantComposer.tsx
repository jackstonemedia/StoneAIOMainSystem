import React, { useState, useRef, useEffect, KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Square, ChevronDown, Plus, Mic, X, FileText, Image as ImageIcon,
  Check, Folder, ArrowUp, Paperclip, Sparkles, AtSign, Ghost, Bot,
  Users, Briefcase, Building2, Inbox,
} from 'lucide-react';
import { assistantApi, type AssistantProject } from '../../lib/api/assistant';
import { STONE_AGENT_PRESETS } from './AgentLibrary';

export type AccessMode = 'read_only' | 'draft' | 'full';
export type ThinkingMode = 'auto' | 'deep' | 'standard';

const ROTATING_CAPABILITIES = [
  'Draft a summary of recent activity...',
  'Write a personalized follow-up email...',
  'Audit active pipeline deals and revenue...',
  'Find new leads needing outreach...',
  'Review pending task approvals and automations...',
];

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
  const [capabilityIndex, setCapabilityIndex] = useState(0);
  const [fadeState, setFadeState] = useState<'visible' | 'fading'>('visible');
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
    if (input.length > 0) return;
    const interval = setInterval(() => {
      setFadeState('fading');
      setTimeout(() => {
        setCapabilityIndex((prev) => (prev + 1) % ROTATING_CAPABILITIES.length);
        setFadeState('visible');
      }, 350);
    }, 3800);
    return () => clearInterval(interval);
  }, [input]);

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
    || (isCenteredEmptyState ? ROTATING_CAPABILITIES[capabilityIndex] : 'Reply');

  let mentionIndex = -1;

  return (
    <div
      ref={rootRef}
      className="w-full mx-auto px-4 pb-3 relative"
      style={{ maxWidth: isCenteredEmptyState ? 720 : 760 }}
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
        <div className="ma-menu absolute left-4 right-4 sm:right-auto sm:w-[420px] bottom-full mb-1" role="listbox" aria-label="Skills">
          <div className="ma-menu-label">Skills</div>
          {skillResults.map((skill, i) => (
            <button
              key={skill.id} type="button" role="option" aria-selected={i === highlight}
              data-active={i === highlight}
              className="ma-menu-item"
              onMouseEnter={() => setHighlight(i)}
              onClick={() => pickSkill(skill)}
            >
              <Sparkles className="w-4 h-4 mt-0.5 shrink-0" />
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
        <div className="ma-menu absolute left-4 right-4 sm:right-auto sm:w-[420px] bottom-full mb-1 max-h-[340px] overflow-y-auto ma-scroll" role="listbox" aria-label="Mention">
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
        className={`ma-composer relative flex flex-col px-4 pt-3.5 pb-2.5 ${isCenteredEmptyState ? '' : 'ma-composer-compact'}`}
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
          {!input && (
            <div
              aria-hidden="true"
              className="absolute top-0 left-0 pointer-events-none ma-muted text-[14px] leading-relaxed select-none transition-opacity duration-300"
              style={{ opacity: fadeState === 'fading' && isCenteredEmptyState ? 0 : 1 }}
            >
              {placeholderText}
            </div>
          )}
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            rows={isCenteredEmptyState ? 3 : 2}
            placeholder={placeholderText}
            aria-label={placeholderText}
            disabled={disabled}
            className="ma-textarea w-full bg-transparent resize-none outline-none p-0 border-0 focus:ring-0 overflow-y-auto"
            style={{ caretColor: '#fff' }}
          />
        </div>

        {/* Bottom row: +Add · mode | model pill · mic · send */}
        <div className="flex items-center gap-1.5 pt-1.5 select-none">
          <div className="relative">
            <button
              type="button"
              aria-label="Add"
              aria-haspopup="menu"
              aria-expanded={menu === 'add'}
              className="ma-pill"
              style={{ padding: '5px 12px 5px 8px' }}
              onClick={() => { setMenu(menu === 'add' ? null : 'add'); setAddView('root'); }}
            >
              <Plus className="w-4 h-4" /> Add
            </button>
            {menu === 'add' && (
              <div className="ma-menu absolute left-0 bottom-full mb-2 w-[320px] max-w-[calc(100vw-48px)]" role="menu" aria-label="Add">
                {addView === 'root' ? (
                  <>
                    <button type="button" className="ma-menu-item" onClick={() => { setMenu(null); fileInputRef.current?.click(); }}>
                      <Paperclip className="w-4 h-4 mt-0.5 shrink-0" />
                      <span>
                        <span className="ma-item-title block">Upload files</span>
                        <span className="ma-item-desc block">PDFs, CSVs, and documents up to 25 MB</span>
                      </span>
                    </button>
                    <button type="button" className="ma-menu-item" onClick={() => { setMenu(null); imageInputRef.current?.click(); }}>
                      <ImageIcon className="w-4 h-4 mt-0.5 shrink-0" />
                      <span>
                        <span className="ma-item-title block">Add images</span>
                        <span className="ma-item-desc block">Screenshots and photos for the agent to read</span>
                      </span>
                    </button>
                    <button type="button" className="ma-menu-item" onClick={() => setAddView('projects')}>
                      <Folder className="w-4 h-4 mt-0.5 shrink-0" />
                      <span>
                        <span className="ma-item-title block">Project context</span>
                        <span className="ma-item-desc block">{selectedProject ? `Using ${selectedProject.name}` : 'Attach a saved agent or project'}</span>
                      </span>
                    </button>
                    <button type="button" className="ma-menu-item" onClick={() => { setMenu(null); setInput(input ? `${input} /` : '/'); textareaRef.current?.focus(); }}>
                      <Sparkles className="w-4 h-4 mt-0.5 shrink-0" />
                      <span>
                        <span className="ma-item-title block">Use a skill</span>
                        <span className="ma-item-desc block">Type / for follow-ups, audits, lead finding…</span>
                      </span>
                    </button>
                    <button type="button" className="ma-menu-item" onClick={() => { setMenu(null); setInput(input ? `${input} @` : '@'); textareaRef.current?.focus(); }}>
                      <AtSign className="w-4 h-4 mt-0.5 shrink-0" />
                      <span>
                        <span className="ma-item-title block">Mention</span>
                        <span className="ma-item-desc block">Type @ for agents, projects, and records</span>
                      </span>
                    </button>
                    {onToggleTemporary && (
                      <button type="button" className="ma-menu-item" onClick={() => { setMenu(null); onToggleTemporary(); }}>
                        <Ghost className="w-4 h-4 mt-0.5 shrink-0" />
                        <span>
                          <span className="ma-item-title block">{isTemporary ? 'Temporary chat is on' : 'Temporary chat'}</span>
                          <span className="ma-item-desc block">This conversation won’t be saved to history</span>
                        </span>
                        {isTemporary && <Check className="w-4 h-4 ml-auto mt-0.5 shrink-0" />}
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

          {/* Access mode — approval posture stays visible before any send */}
          <div className="relative hidden sm:block">
            <button
              type="button" className="ma-pill" aria-haspopup="menu" aria-expanded={menu === 'mode'}
              onClick={() => setMenu(menu === 'mode' ? null : 'mode')}
            >
              {MODE_OPTIONS.find((m) => m.id === mode)?.label}
              <ChevronDown className="w-3.5 h-3.5 ma-muted" />
            </button>
            {menu === 'mode' && (
              <div className="ma-menu absolute left-0 bottom-full mb-2 w-[300px]" role="menu" aria-label="Access mode">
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
          </div>

          <div className="flex-1" />

          {isNearLimit && (
            <span className="text-[12px] ma-muted font-mono mr-1">
              {charCount.toLocaleString()} / {maxChars.toLocaleString()}
            </span>
          )}

          {/* Model picker pill — Stone tiers map to the real thinking setting */}
          <span className="text-[13px] ma-muted hidden md:inline">AI Agent</span>
          <div className="relative">
            <button
              type="button" className="ma-pill" aria-haspopup="menu" aria-expanded={menu === 'model'}
              aria-label="Model"
              onClick={() => setMenu(menu === 'model' ? null : 'model')}
            >
              {MODEL_TIERS.find((t) => t.id === thinkingMode)?.label}
              <ChevronDown className="w-3.5 h-3.5 ma-muted" />
            </button>
            {menu === 'model' && (
              <div className="ma-menu absolute right-0 bottom-full mb-2 w-[300px] max-w-[calc(100vw-48px)]" role="menu" aria-label="Model">
                <div className="ma-menu-label">Stone AI model</div>
                {MODEL_TIERS.map((tier) => (
                  <button key={tier.id} type="button" className="ma-menu-item"
                    onClick={() => {
                      setThinkingMode(tier.id);
                      onThinkingChange?.(tier.think);
                      setMenu(null);
                    }}>
                    <span className="flex-1">
                      <span className="ma-item-title block">{tier.label}</span>
                      <span className="ma-item-desc block">{tier.desc}</span>
                    </span>
                    {thinkingMode === tier.id && <Check className="w-4 h-4 mt-0.5" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={toggleRecording}
            aria-label={isRecording ? 'Stop voice recording' : 'Voice input'}
            title={isRecording ? 'Listening... click to stop' : 'Voice input'}
            className="ma-icon-btn"
            style={isRecording ? { color: '#f87171' } : undefined}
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

      {!isCenteredEmptyState && (
        <p className="text-center text-[12px] ma-muted pt-2 select-none">
          Stone AI can make mistakes. Check important info.
        </p>
      )}
      {isTemporary && (
        <p className="text-center text-[12px] ma-muted pt-1 select-none">
          Temporary chat — this conversation won’t be saved.
        </p>
      )}
    </div>
  );
}
