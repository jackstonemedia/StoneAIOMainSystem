/**
 * Library document editor (2027-01-01): clean page, big title, autosave,
 * slash commands. Tiptap (already installed) + a small custom image node
 * for Media Storage inserts — no new dependency. Inserted images store
 * data-file-id (never a raw storage URL); previews hydrate through
 * authenticated blob fetches, and the public share view resolves the same
 * id through the share token.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useEditor, EditorContent, type Editor } from '@tiptap/react';
import { Node, mergeAttributes } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { fetchFileObjectUrl, MediaPicker, type LibraryFile } from '../../components/library/MediaPicker';
import {
  CheckSquare, Heading1, Heading2, Heading3, Image as ImageIcon, ListBullets,
  ListOrdered, Minus, Quote,
} from '../../components/shared/icons';

const LibraryImage = Node.create({
  name: 'libraryImage',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      fileId: { default: null, parseHTML: (el) => el.getAttribute('data-file-id') },
      alt: { default: '', parseHTML: (el) => el.getAttribute('alt') || '' },
    };
  },
  parseHTML() {
    return [{ tag: 'img[data-file-id]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['img', mergeAttributes(HTMLAttributes, {
      'data-file-id': HTMLAttributes.fileId,
      alt: HTMLAttributes.alt || '',
      class: 'library-doc-image',
    })];
  },
});

interface SlashItem {
  id: string;
  label: string;
  hint: string;
  icon: React.ReactNode;
  keywords: string;
  run: (editor: Editor) => void;
}

export function LibraryEditor({
  content,
  onChange,
  readOnly = false,
}: {
  content: string;
  onChange: (html: string) => void;
  readOnly?: boolean;
}) {
  const [slash, setSlash] = useState<{ query: string; from: number; top: number; left: number } | null>(null);
  const [highlight, setHighlight] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const slashRef = useRef(slash);
  slashRef.current = slash;
  const highlightRef = useRef(highlight);
  highlightRef.current = highlight;

  const items: SlashItem[] = [
    { id: 'h1', label: 'Heading 1', hint: 'Big section heading', icon: <Heading1 size={18} aria-hidden />, keywords: 'heading title h1', run: (e) => e.chain().focus().toggleHeading({ level: 1 }).run() },
    { id: 'h2', label: 'Heading 2', hint: 'Medium section heading', icon: <Heading2 size={18} aria-hidden />, keywords: 'heading h2', run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run() },
    { id: 'h3', label: 'Heading 3', hint: 'Small section heading', icon: <Heading3 size={18} aria-hidden />, keywords: 'heading h3', run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run() },
    { id: 'bullets', label: 'Bulleted list', hint: 'Simple bullet points', icon: <ListBullets size={18} aria-hidden />, keywords: 'list bullet ul', run: (e) => e.chain().focus().toggleBulletList().run() },
    { id: 'numbers', label: 'Numbered list', hint: 'Ordered steps', icon: <ListOrdered size={18} aria-hidden />, keywords: 'list numbered ordered ol', run: (e) => e.chain().focus().toggleOrderedList().run() },
    { id: 'checklist', label: 'Checklist', hint: 'Track to-dos with checkboxes', icon: <CheckSquare size={18} aria-hidden />, keywords: 'checklist todo task checkbox', run: (e) => e.chain().focus().toggleTaskList().run() },
    { id: 'quote', label: 'Quote', hint: 'Highlight a quote', icon: <Quote size={18} aria-hidden />, keywords: 'quote blockquote', run: (e) => e.chain().focus().toggleBlockquote().run() },
    { id: 'divider', label: 'Divider', hint: 'Horizontal line', icon: <Minus size={18} aria-hidden />, keywords: 'divider line hr separator', run: (e) => e.chain().focus().setHorizontalRule().run() },
    { id: 'image', label: 'Image from Media Storage', hint: 'Insert a photo you uploaded', icon: <ImageIcon size={18} aria-hidden />, keywords: 'image photo media picture insert', run: () => setPickerOpen(true) },
  ];
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const filtered = slash
    ? items.filter((i) => (i.label + ' ' + i.keywords).toLowerCase().includes(slash.query.toLowerCase()))
    : [];

  const applySlash = useCallback((editor: Editor, item: SlashItem) => {
    const s = slashRef.current;
    if (s) {
      editor.chain().focus().deleteRange({ from: s.from, to: s.from + 1 + s.query.length }).run();
    }
    setSlash(null);
    item.run(editor);
  }, []);

  const editor = useEditor({
    editable: !readOnly,
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
      Placeholder.configure({ placeholder: "Type '/' for commands…" }),
      TaskList,
      TaskItem.configure({ nested: true }),
      LibraryImage,
    ],
    content,
    editorProps: {
      attributes: { class: 'library-editor focus:outline-none' },
      handleKeyDown: (_view, event) => {
        const s = slashRef.current;
        if (!s) return false;
        const list = itemsRef.current.filter((i) =>
          (i.label + ' ' + i.keywords).toLowerCase().includes(s.query.toLowerCase()));
        if (event.key === 'ArrowDown') { setHighlight((h) => Math.min(h + 1, list.length - 1)); return true; }
        if (event.key === 'ArrowUp') { setHighlight((h) => Math.max(h - 1, 0)); return true; }
        if (event.key === 'Escape') { setSlash(null); return true; }
        if ((event.key === 'Enter' || event.key === 'Tab') && list[highlightRef.current]) {
          // editor is set by the time keys arrive
          if (editorRef.current) applySlash(editorRef.current, list[highlightRef.current]);
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: e }) => {
      onChange(e.getHTML());
      detectSlash(e);
    },
    onSelectionUpdate: ({ editor: e }) => detectSlash(e),
  });
  const editorRef = useRef<Editor | null>(null);
  editorRef.current = editor;

  function detectSlash(e: Editor) {
    if (readOnly) return;
    const { from, empty } = e.state.selection;
    if (!empty) { setSlash(null); return; }
    const textBefore = e.state.doc.textBetween(Math.max(0, from - 40), from, '\n');
    const match = textBefore.match(/(^|\s)\/(\w*)$/);
    if (!match) { setSlash(null); return; }
    const query = match[2];
    const slashFrom = from - query.length - 1;
    const coords = e.view.coordsAtPos(from);
    const wrap = wrapRef.current?.getBoundingClientRect();
    setHighlight(0);
    setSlash({
      query,
      from: slashFrom,
      top: wrap ? coords.bottom - wrap.top + 6 : 0,
      left: wrap ? Math.max(0, coords.left - wrap.left) : 0,
    });
  }

  // External content (doc switch) — only when not focused, like NotionEditor.
  useEffect(() => {
    if (editor && content !== editor.getHTML() && !editor.isFocused) {
      editor.commands.setContent(content);
    }
  }, [content, editor]);

  // Hydrate inserted media images through authenticated blob fetches.
  useEffect(() => {
    const root = wrapRef.current;
    if (!root) return;
    const hydrate = () => {
      root.querySelectorAll<HTMLImageElement>('img[data-file-id]').forEach((img) => {
        const id = img.getAttribute('data-file-id');
        if (!id || img.dataset.hydrated === id) return;
        img.dataset.hydrated = id;
        fetchFileObjectUrl(id).then((url) => { img.src = url; }).catch(() => { /* leave placeholder */ });
      });
    };
    hydrate();
    const observer = new MutationObserver(hydrate);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [editor, content]);

  const insertImage = (file: LibraryFile) => {
    editor?.chain().focus().insertContent({
      type: 'libraryImage',
      attrs: { fileId: file.id, alt: file.fileName },
    }).run();
  };

  return (
    <div ref={wrapRef} className="relative w-full">
      <EditorContent editor={editor} />
      {slash && filtered.length > 0 && (
        <div
          role="listbox"
          aria-label="Insert block"
          className="absolute z-30 w-[300px] rounded-[12px] border border-[var(--ds-border)] bg-[var(--ds-panel)] p-1.5 shadow-xl"
          style={{ top: slash.top, left: slash.left }}
        >
          <p className="px-2 pt-1 pb-1.5 text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">Insert</p>
          {filtered.map((item, i) => (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={i === highlight}
              onMouseEnter={() => setHighlight(i)}
              onMouseDown={(ev) => { ev.preventDefault(); if (editor) applySlash(editor, item); }}
              className={`flex w-full items-center gap-3 rounded-[8px] px-2 py-2 text-left ${i === highlight ? 'bg-[var(--surface-hover)]' : ''}`}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border border-[var(--ds-page-sidebar-border)] text-[var(--text-main)]">
                {item.icon}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-medium text-[var(--text-main)]">{item.label}</span>
                <span className="block truncate text-[12px] text-[var(--text-muted)]">{item.hint}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      <MediaPicker open={pickerOpen} onClose={() => setPickerOpen(false)} onPick={insertImage} imagesOnly />
      <style>{`
        .library-editor { color: var(--text-main); font-size: 15px; line-height: 1.65; min-height: 320px; }
        .library-editor p { margin: 0.35em 0; }
        .library-editor h1 { font-size: 30px; font-weight: 650; line-height: 1.2; margin: 0.9em 0 0.35em; }
        .library-editor h2 { font-size: 23px; font-weight: 650; line-height: 1.25; margin: 0.9em 0 0.3em; }
        .library-editor h3 { font-size: 18px; font-weight: 600; margin: 0.8em 0 0.25em; }
        .library-editor ul { list-style: disc; padding-left: 1.4em; margin: 0.35em 0; }
        .library-editor ol { list-style: decimal; padding-left: 1.4em; margin: 0.35em 0; }
        .library-editor ul[data-type="taskList"] { list-style: none; padding-left: 0.2em; }
        .library-editor ul[data-type="taskList"] li { display: flex; gap: 0.5em; align-items: flex-start; }
        .library-editor ul[data-type="taskList"] input[type="checkbox"] { margin-top: 0.35em; accent-color: var(--text-main); }
        .library-editor blockquote { border-left: 3px solid var(--ds-border); padding-left: 1em; color: var(--text-muted); margin: 0.6em 0; }
        .library-editor hr { border: none; border-top: 1px solid var(--ds-page-sidebar-border); margin: 1.4em 0; }
        .library-editor code { background: var(--ds-panel); border-radius: 4px; padding: 0.1em 0.35em; font-size: 0.9em; }
        .library-editor pre { background: var(--ds-panel); border-radius: 8px; padding: 1em; overflow-x: auto; }
        .library-editor .library-doc-image { max-width: 100%; border-radius: 10px; margin: 0.8em 0; display: block; }
        .library-editor p.is-editor-empty:first-child::before {
          content: attr(data-placeholder); color: var(--text-muted); opacity: 0.6;
          float: left; height: 0; pointer-events: none;
        }
      `}</style>
    </div>
  );
}
