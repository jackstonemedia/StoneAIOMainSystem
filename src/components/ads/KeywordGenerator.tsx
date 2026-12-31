import { useState } from 'react';
import { Sparkles, Plus } from '../shared/icons';
import { useSuggestKeywords } from '../../hooks/useAdAI';
import type { KeywordSuggestion } from '../../hooks/useAdAI';

interface KeywordGeneratorProps {
  description: string;
  seedKeywords: string[];
  onAddKeywords: (keywords: string[]) => void;
}

export default function KeywordGenerator({ description, seedKeywords, onAddKeywords }: KeywordGeneratorProps) {
  const { mutate: suggest, isPending } = useSuggestKeywords();
  const [suggestions, setSuggestions] = useState<KeywordSuggestion[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const handleGenerate = () => {
    if (!description) return;
    suggest(
      { description, seed: seedKeywords, numKeywords: 10 },
      { onSuccess: (data) => {
          setSuggestions(data);
          setSelected(new Set()); // Reset selections
        } 
      }
    );
  };

  const toggleSelect = (idx: number) => {
    const next = new Set(selected);
    if (next.has(idx)) next.delete(idx);
    else next.add(idx);
    setSelected(next);
  };

  const handleAddSelected = () => {
    const toAdd = Array.from(selected).map(i => suggestions[i].text);
    onAddKeywords(toAdd);
    setSuggestions(suggestions.filter((_, i) => !selected.has(i)));
    setSelected(new Set());
  };

  return (
    <div className="space-y-4 border border-[var(--border)] rounded-[var(--radius-card)] px-4 py-3.5 bg-[var(--surface)]">
      <div className="flex items-center justify-between">
        <div>
          <h4 className="text-body-lg font-semibold text-text-main flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-text-main" /> Keyword suggestions
          </h4>
          <p className="text-body text-text-muted">Generate high-intent keywords based on your ad description.</p>
        </div>
        <button
          type="button"
          onClick={handleGenerate}
          disabled={isPending || !description}
          className="flex items-center gap-2 h-[var(--ds-control-h)] px-3 bg-[var(--ds-primary)] text-white rounded-[var(--radius-control)] text-body font-semibold hover:bg-[var(--ds-primary-hover)] transition-colors duration-100 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          {isPending ? 'Generating...' : 'Generate Ideas'}
        </button>
      </div>

      {suggestions.length > 0 && (
        <div className="mt-4">
          <div className="flex flex-wrap gap-2">
            {suggestions.map((s, idx) => (
              <div
                key={idx}
                onClick={() => toggleSelect(idx)}
                className={`flex items-center gap-2 h-6 px-2.5 rounded-full text-caption font-medium cursor-pointer transition-colors duration-100 ${
                  selected.has(idx) 
                    ? 'bg-[var(--surface-hover)] border-primary text-text-main' 
                    : 'bg-[var(--ds-panel)] border-[var(--border)] text-text-muted hover:border-text-muted'
                }`}
              >
                <span>{s.text}</span>
                <span className="text-caption text-text-muted tabular-nums">
                  {s.matchType}
                </span>
              </div>
            ))}
          </div>

          {selected.size > 0 && (
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={handleAddSelected}
                className="flex items-center gap-2 h-[var(--ds-control-h)] px-3 bg-[var(--ds-button-bg)] rounded-[var(--radius-control)] text-body font-medium text-text-main hover:bg-[var(--ds-button-bg-hover)] transition-colors duration-100 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Add {selected.size} keywords
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
