import { useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Plus } from '../../components/shared/icons';
import { Button } from '../../components/shared/Button';

export type AdsPlatform = 'ALL' | 'GOOGLE' | 'FACEBOOK';
export type AdsPreset = 'TODAY' | 'LAST_7' | 'LAST_30' | 'THIS_MONTH' | 'LAST_MONTH';

export interface AdsOutletContext {
  platform: AdsPlatform;
  preset: AdsPreset;
  refetchRef: React.MutableRefObject<(() => void) | null>;
}

const DATE_RANGES: { label: string; value: AdsPreset }[] = [
  { label: 'Today', value: 'TODAY' },
  { label: 'Last 7 days', value: 'LAST_7' },
  { label: 'Last 30 days', value: 'LAST_30' },
  { label: 'This month', value: 'THIS_MONTH' },
  { label: 'Last month', value: 'LAST_MONTH' },
];

function Segmented<T extends string>({
  options, value, onChange, label,
}: {
  options: { label: string; value: T }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-0.5 bg-[var(--surface-hover)] rounded-[var(--radius-control)] p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`h-7 px-2.5 rounded-[6px] text-body font-medium whitespace-nowrap transition-colors duration-100 cursor-pointer ${
            value === o.value
              ? 'bg-[var(--ds-selected)] text-[var(--text-main)] font-semibold'
              : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Ads shell — old bar arrangement restored (platform tabs left, date
 * range + create right, taller bar, no page title) in new Macro
 * colors/buttons/type. The old duplicate AI/bell/Search cluster stays
 * removed: search and notifications live in the main sidebar.
 */
export default function AdsLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const [platform, setPlatform] = useState<AdsPlatform>('ALL');
  const [preset, setPreset] = useState<AdsPreset>('LAST_30');

  const isOverview = location.pathname === '/ads' || location.pathname === '/ads/overview' || location.pathname === '/ads/';

  return (
    <div className="flex flex-col h-full w-full relative z-0 bg-bg">
      <div className="shrink-0 flex items-center justify-between gap-4 pl-4 pr-4 py-3 bg-[var(--topbar-bg)] border-b border-[var(--border)] relative z-20">
        <div className="flex items-center gap-4 min-w-0">
          {isOverview && (
            <Segmented
              label="Platform"
              value={platform}
              onChange={setPlatform}
              options={[
                { label: 'All platforms', value: 'ALL' },
                { label: 'Google', value: 'GOOGLE' },
                { label: 'Meta', value: 'FACEBOOK' },
              ]}
            />
          )}
        </div>
        <div className="flex items-center gap-3 min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {isOverview && (
            <span className="hidden md:contents"><Segmented label="Date range" value={preset} onChange={setPreset} options={DATE_RANGES} /></span>
          )}
          <Button
            variant="primary"
            icon={<Plus className="w-4 h-4" aria-hidden />}
            onClick={() => navigate('/ads/campaigns/new')}
          >
            New campaign
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-auto flex flex-col relative w-full bg-bg min-h-0">
        <Outlet context={{ platform, preset } satisfies Omit<AdsOutletContext, 'refetchRef'>} />
      </div>
    </div>
  );
}
