import React, { useState } from 'react';
import { SlideOverPanel } from '../../../components/ui/SlideOverPanel';
import { LayoutGrid, X, Check, Eye } from '../../../components/shared/icons';
import type { CardConfig, CustomField } from '../../../types/opportunities';

interface CustomizeCardModalProps {
  isOpen: boolean;
  config: CardConfig;
  customFields: CustomField[];
  onClose: () => void;
  onSave: (newConfig: CardConfig) => void;
}

export function CustomizeCardModal({
  isOpen,
  config,
  customFields,
  onClose,
  onSave,
}: CustomizeCardModalProps) {
  const [localConfig, setLocalConfig] = useState<CardConfig>({ ...config });

  if (!isOpen) return null;

  const handleToggleCustomField = (fieldId: string) => {
    const list = localConfig.visibleCustomFieldIds || [];
    if (list.includes(fieldId)) {
      setLocalConfig(prev => ({
        ...prev,
        visibleCustomFieldIds: list.filter(id => id !== fieldId),
      }));
    } else {
      setLocalConfig(prev => ({
        ...prev,
        visibleCustomFieldIds: [...list, fieldId],
      }));
    }
  };

  const handleSave = () => {
    onSave(localConfig);
    onClose();
  };

  return (
    <SlideOverPanel isOpen={isOpen} onClose={onClose} title={'Customize Kanban Cards'}>
        

        {/* Content */}
        <div className="p-6 space-y-5 max-h-[60vh] overflow-y-auto">
          <div className="space-y-3">
            <h3 className="text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">Core Card Elements</h3>
            
            <label className="flex items-center justify-between p-3 bg-surface-hover/40 border border-border rounded-xl cursor-pointer hover:border-[var(--text-muted)]">
              <span className="text-[13px] font-medium text-text-main">Opportunity Value ($)</span>
              <input
                type="checkbox"
                checked={localConfig.showValue}
                onChange={e => setLocalConfig(prev => ({ ...prev, showValue: e.target.checked }))}
                className="w-4 h-4 rounded text-primary focus:ring-primary"
              />
            </label>

            <label className="flex items-center justify-between p-3 bg-surface-hover/40 border border-border rounded-xl cursor-pointer hover:border-[var(--text-muted)]">
              <span className="text-[13px] font-medium text-text-main">Linked Contact & Initials</span>
              <input
                type="checkbox"
                checked={localConfig.showContact}
                onChange={e => setLocalConfig(prev => ({ ...prev, showContact: e.target.checked }))}
                className="w-4 h-4 rounded text-primary focus:ring-primary"
              />
            </label>

            <label className="flex items-center justify-between p-3 bg-surface-hover/40 border border-border rounded-xl cursor-pointer hover:border-[var(--text-muted)]">
              <span className="text-[13px] font-medium text-text-main">Tag Pills</span>
              <input
                type="checkbox"
                checked={localConfig.showTags}
                onChange={e => setLocalConfig(prev => ({ ...prev, showTags: e.target.checked }))}
                className="w-4 h-4 rounded text-primary focus:ring-primary"
              />
            </label>

            <label className="flex items-center justify-between p-3 bg-surface-hover/40 border border-border rounded-xl cursor-pointer hover:border-[var(--text-muted)]">
              <span className="text-[13px] font-medium text-text-main">"Days in Stage" Age Badge</span>
              <input
                type="checkbox"
                checked={localConfig.showDaysInStage}
                onChange={e => setLocalConfig(prev => ({ ...prev, showDaysInStage: e.target.checked }))}
                className="w-4 h-4 rounded text-primary focus:ring-primary"
              />
            </label>
          </div>

          {/* Custom Fields */}
          {customFields.length > 0 && (
            <div className="space-y-3 pt-3 border-t border-border">
              <div className="flex items-center justify-between">
                <h3 className="text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">Custom Field Chips</h3>
                <label className="flex items-center gap-2 cursor-pointer text-xs text-primary font-medium">
                  <input
                    type="checkbox"
                    checked={localConfig.showCustomFields}
                    onChange={e => setLocalConfig(prev => ({ ...prev, showCustomFields: e.target.checked }))}
                    className="w-3.5 h-3.5 rounded text-primary"
                  />
                  Enable Custom Chips
                </label>
              </div>

              {localConfig.showCustomFields && (
                <div className="space-y-2">
                  {customFields.map(cf => {
                    const isChecked = (localConfig.visibleCustomFieldIds || []).includes(cf.id);
                    return (
                      <label
                        key={cf.id}
                        className="flex items-center justify-between px-3 py-2 bg-surface-hover/30 border border-border rounded-lg cursor-pointer hover:border-primary/30"
                      >
                        <span className="text-[12px] text-text-main">{cf.label} <span className="text-text-muted text-[10px]">({cf.type})</span></span>
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleCustomField(cf.id)}
                          className="w-3.5 h-3.5 rounded text-primary"
                        />
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-border bg-surface-hover/30 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-[13px] font-semibold text-text-muted hover:text-text-main hover:bg-surface-hover transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-5 py-2 rounded-xl text-[13px] font-semibold bg-[var(--ds-button-bg)] hover:bg-[var(--ds-button-hover)] text-[var(--ds-button-text)] flex items-center gap-2 shadow-sm transition-all"
          >
            <Check className="w-4 h-4" /> Save Configuration
          </button>
        </div>
      </SlideOverPanel>
  );
}
