import { useState, useRef } from 'react';
import { X, Upload, Search, Image as ImageIcon, CheckCircle2, Sparkles, Plus, Link as LinkIcon } from '../shared/icons';
import { useGenerateAdImage } from '../../hooks/useAdAI';

const INITIAL_MEDIA = [
  { id: '1', url: 'https://images.unsplash.com/photo-1560518883-ce09059eeffa?auto=format&fit=crop&w=500&q=80', name: 'Real Estate Home 1' },
  { id: '2', url: 'https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=500&q=80', name: 'Modern House' },
  { id: '3', url: 'https://images.unsplash.com/photo-1583608205776-bfd35f0d9f83?auto=format&fit=crop&w=500&q=80', name: 'Living Room' },
  { id: '4', url: 'https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=500&q=80', name: 'Luxury Kitchen' },
  { id: '5', url: 'https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=500&q=80', name: 'Office Space' },
  { id: '6', url: 'https://images.unsplash.com/photo-1518780664697-55e3ad937233?auto=format&fit=crop&w=500&q=80', name: 'Roofing Services' },
];

interface MediaLibraryModalProps {
  onClose: () => void;
  onSelect: (url: string) => void;
  initialPrompt?: string;
}

export default function MediaLibraryModal({ onClose, onSelect, initialPrompt = '' }: MediaLibraryModalProps) {
  const [activeTab, setActiveTab] = useState<'library' | 'ai'>('library');
  const [media, setMedia] = useState(INITIAL_MEDIA);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [showUrlForm, setShowUrlForm] = useState(false);

  // AI Generator state
  const [aiPrompt, setAiPrompt] = useState(initialPrompt);
  const { mutate: generateImage, isPending: isGenerating, error: aiError } = useGenerateAdImage();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filtered = media.filter(m => m.name.toLowerCase().includes(search.toLowerCase()));

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const resultUrl = reader.result as string;
      const newImg = {
        id: `upload_${Date.now()}`,
        url: resultUrl,
        name: file.name.replace(/\.[^/.]+$/, ''),
      };
      setMedia(prev => [newImg, ...prev]);
      setSelectedId(newImg.id);
    };
    reader.readAsDataURL(file);
  };

  const handleAddByUrl = () => {
    if (!urlInput.trim()) return;
    const newImg = {
      id: `url_${Date.now()}`,
      url: urlInput.trim(),
      name: 'Web Image',
    };
    setMedia(prev => [newImg, ...prev]);
    setSelectedId(newImg.id);
    setUrlInput('');
    setShowUrlForm(false);
  };

  const handleGenerateAI = () => {
    if (!aiPrompt.trim()) return;
    generateImage(
      { description: aiPrompt.trim() },
      {
        onSuccess: (data) => {
          if (data.url) {
            const newImg = {
              id: `ai_${Date.now()}`,
              url: data.url,
              name: `AI: ${aiPrompt.slice(0, 24)}...`,
            };
            setMedia(prev => [newImg, ...prev]);
            setSelectedId(newImg.id);
            setActiveTab('library');
          }
        },
      }
    );
  };

  const handleConfirm = () => {
    const selected = media.find(m => m.id === selectedId);
    if (selected) {
      onSelect(selected.url);
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-[var(--ds-overlay)] flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-modal)] shadow-[var(--shadow-luxury)] animate-modal-in w-full max-w-4xl max-h-[85vh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-4 py-3 border-b border-[var(--border)]">
          <div className="flex items-center gap-3 min-w-0">
            <h2 className="text-body-lg font-semibold text-text-main">Media library</h2>
            <div className="flex items-center gap-0.5 bg-[var(--surface-hover)] rounded-[var(--radius-control)] p-0.5">
              <button
                type="button"
                onClick={() => setActiveTab('library')}
                className={`h-7 px-2.5 text-body font-medium rounded-[6px] transition-colors duration-100 cursor-pointer ${
                  activeTab === 'library' ? 'bg-surface text-text-main' : 'text-text-muted hover:text-text-main'
                }`}
              >
                Media Assets
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('ai')}
                className={`h-7 px-2.5 text-body font-medium rounded-[6px] transition-colors duration-100 cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'ai' ? 'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)]' : 'text-text-muted hover:text-text-main'
                }`}
              >
                <Sparkles className="w-4 h-4" aria-hidden /> AI generator
              </button>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" className="w-8 h-8 inline-flex items-center justify-center text-text-muted hover:text-text-main bg-[var(--ds-button-bg)] hover:bg-[var(--ds-button-bg-hover)] rounded-[var(--radius-control)] transition-colors duration-100 cursor-pointer">
            <X className="w-4 h-4" aria-hidden />
          </button>
        </div>

        {activeTab === 'library' ? (
          <>
            {/* Toolbar */}
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--border)] flex-wrap gap-2">
              <div className="relative w-64">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
                <input
                  type="text"
                  placeholder="Search media..."
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  className="w-full h-[var(--ds-control-h)] pl-9 pr-3 bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-input)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] transition-colors duration-100"
                />
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                  accept="image/*"
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-2 h-[var(--ds-control-h)] px-3 bg-[var(--ds-button-bg)] rounded-[var(--radius-control)] text-body font-medium text-text-main hover:bg-[var(--ds-button-bg-hover)] transition-colors duration-100 cursor-pointer"
                >
                  <Upload className="w-4 h-4" aria-hidden /> Upload file
                </button>
                <button
                  type="button"
                  onClick={() => setShowUrlForm(!showUrlForm)}
                  className="flex items-center gap-2 h-[var(--ds-control-h)] px-3 bg-[var(--ds-button-bg)] rounded-[var(--radius-control)] text-body font-medium text-text-main hover:bg-[var(--ds-button-bg-hover)] transition-colors duration-100 cursor-pointer"
                >
                  <LinkIcon className="w-4 h-4" aria-hidden /> Image URL
                </button>
              </div>
            </div>

            {/* URL Input sub-bar */}
            {showUrlForm && (
              <div className="px-4 py-2.5 border-b border-[var(--border)] flex items-center gap-2">
                <input
                  type="url"
                  placeholder="Paste image URL (e.g. https://images.unsplash.com/...)"
                  value={urlInput}
                  onChange={e => setUrlInput(e.target.value)}
                  className="flex-1 h-[var(--ds-control-h)] px-3 bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-input)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] transition-colors duration-100"
                  onKeyDown={e => e.key === 'Enter' && handleAddByUrl()}
                />
                <button
                  type="button"
                  onClick={handleAddByUrl}
                  disabled={!urlInput.trim()}
                  className="h-[var(--ds-control-h)] px-3 bg-[var(--ds-primary)] text-white rounded-[var(--radius-control)] text-body font-semibold hover:bg-[var(--ds-primary-hover)] disabled:opacity-45 transition-colors duration-100 cursor-pointer"
                >
                  Add Image
                </button>
              </div>
            )}

            {/* Grid */}
            <div className="flex-1 overflow-y-auto px-4 py-4">
              {filtered.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-text-muted py-10">
                  <ImageIcon className="w-8 h-8 mb-2 text-text-muted" aria-hidden />
                  <p className="text-body font-medium text-text-main">No media found</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                  {filtered.map(m => {
                    const isSelected = selectedId === m.id;
                    return (
                      <div
                        key={m.id}
                        onClick={() => setSelectedId(m.id)}
                        className={`relative aspect-square rounded-[var(--radius-card)] overflow-hidden cursor-pointer group border transition-colors duration-100 ${isSelected ? 'border-[var(--text-main)] shadow-[inset_0_0_0_1px_var(--text-main)]' : 'border-[var(--border)] hover:border-[var(--text-muted)]'}`}
                      >
                        <img src={m.url} alt={m.name} className="w-full h-full object-cover" />
                        <div className="absolute inset-x-0 bottom-0 px-2.5 py-2 bg-[var(--ds-overlay)]">
                          <p className="text-white text-caption font-medium truncate">{m.name}</p>
                        </div>
                        {isSelected && (
                          <div className="absolute top-2 right-2 bg-[var(--ds-selected)] rounded-full p-0.5 text-text-main">
                            <CheckCircle2 className="w-4 h-4" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        ) : (
          /* AI Generator Tab */
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
            <div className="max-w-xl mx-auto space-y-4">
              <div className="text-center space-y-1">
                <div className="w-10 h-10 rounded-[var(--radius-control)] bg-[var(--surface-hover)] text-text-muted flex items-center justify-center mx-auto">
                  <Sparkles className="w-5 h-5" aria-hidden />
                </div>
                <h3 className="text-body-lg font-semibold text-text-main">Generate ad visuals with AI</h3>
                <p className="text-body text-text-muted">Describe the scene or product aesthetic and AI will create high-converting ad photography.</p>
              </div>

              <div className="space-y-3">
                <textarea
                  rows={4}
                  value={aiPrompt}
                  onChange={e => setAiPrompt(e.target.value)}
                  placeholder="e.g. Modern kitchen remodel with white marble countertops, warm natural sunlight, high-end residential interior photography, 8k resolution..."
                  className="w-full px-3 py-[5px] bg-[var(--ds-panel)] border border-[var(--ds-border)] rounded-[var(--radius-input)] text-body-lg text-[var(--ds-text)] placeholder:text-[var(--ds-text-muted)] outline-none focus:border-[var(--ds-accent)] focus:shadow-[0_0_0_2px_var(--ds-accent-soft)] transition-colors duration-100 resize-none"
                />

                {aiError && (
                  <p className="text-caption text-[var(--ds-danger)] font-medium">
                    {(aiError as any)?.message || 'Failed to generate image. Please try another prompt.'}
                  </p>
                )}

                <button
                  type="button"
                  onClick={handleGenerateAI}
                  disabled={isGenerating || !aiPrompt.trim()}
                  className="w-full h-[var(--ds-control-h)] bg-[var(--ds-primary)] text-white rounded-[var(--radius-control)] text-body font-semibold hover:bg-[var(--ds-primary-hover)] disabled:opacity-45 transition-colors duration-100 cursor-pointer flex items-center justify-center gap-2"
                >
                  <Sparkles className={`w-4 h-4 ${isGenerating ? 'animate-spin' : ''}`} />
                  <span>{isGenerating ? 'Generating…' : 'Generate image'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="px-4 py-3 border-t border-[var(--border)] flex items-center justify-between gap-4">
          <p className="text-body text-text-muted">
            {selectedId ? '1 image selected' : 'No image selected'}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-[var(--ds-control-h)] px-3 bg-[var(--ds-button-bg)] text-text-main rounded-[var(--radius-control)] text-body font-medium hover:bg-[var(--ds-button-bg-hover)] transition-colors duration-100 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={!selectedId}
              className="h-[var(--ds-control-h)] px-3 bg-[var(--ds-primary)] text-white rounded-[var(--radius-control)] text-body font-semibold hover:bg-[var(--ds-primary-hover)] disabled:opacity-45 disabled:cursor-not-allowed transition-colors duration-100 cursor-pointer"
            >
              Select image
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
