import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import {
  Button,
  Checkbox,
  EmptyState,
  Field,
  PageFrame,
  SelectField,
  SkeletonRows,
  TextField,
} from '../../components/shared';
import { leadFinderApi, type LeadFinderClient } from './api';
import { createDemoLeadFinderClient } from './demoData';
import { LEAD_FINDER_DEMO_DATA } from './featureFlag';
import { formatDate } from './labels';
import { LeadCard } from './LeadCard';
import { LeadDetailPanel } from './LeadDetailPanel';
import {
  LeadFinderError,
  type LeadBusinessSummary,
  type LeadCredits,
  type LeadSearchParams,
} from './types';

// Exactly the trades the real index carries today — no trade is offered
// that would always come back empty.
const TRADES = [
  'Painting',
  'Plumbing',
  'HVAC',
  'Electrical',
  'Roofing',
  'Landscaping',
  'Cleaning',
  'Flooring',
  'Fence & deck',
  'Remodeling',
  'General contractor',
  'Handyman',
];

type SearchState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'results'; businesses: LeadBusinessSummary[]; total: number; nextCursor: string | null }
  | { kind: 'blocked'; message: string }
  | { kind: 'error'; message: string };

/**
 * Lead Finder (Lead Database MVP, Stream 3 UI).
 * Free search over Stone's own business index; unlocking an owner
 * contact route costs credits, quoted exactly before any charge, with
 * provenance shown per field. No counts are shown that the API did not
 * return; when the service is off the page says so plainly.
 */
export default function LeadFinder({ client: clientProp }: { client?: LeadFinderClient }) {
  const client = useMemo(
    () => clientProp ?? (LEAD_FINDER_DEMO_DATA ? createDemoLeadFinderClient() : leadFinderApi),
    [clientProp],
  );
  const isDemo = !clientProp && LEAD_FINDER_DEMO_DATA;
  const [searchParams] = useSearchParams();

  const [trade, setTrade] = useState(searchParams.get('trade') ?? '');
  const [city, setCity] = useState(searchParams.get('city') ?? '');
  const [state, setState] = useState(searchParams.get('state') ?? '');
  const [zip, setZip] = useState(searchParams.get('zip') ?? '');
  const [radiusMi, setRadiusMi] = useState(searchParams.get('radiusMi') ?? '25');
  const [hasWebsite, setHasWebsite] = useState(false);
  const [hasEmail, setHasEmail] = useState(false);
  const [ownerIdentified, setOwnerIdentified] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [searchState, setSearchState] = useState<SearchState>({ kind: 'idle' });
  const [loadingMore, setLoadingMore] = useState(false);
  const [credits, setCredits] = useState<LeadCredits | null>(null);
  const [creditsError, setCreditsError] = useState<string | null>(null);
  const [selected, setSelected] = useState<LeadBusinessSummary | null>(null);
  const lastParams = useRef<LeadSearchParams>({});

  const loadCredits = useCallback(() => {
    client
      .credits()
      .then((c) => {
        setCredits(c);
        setCreditsError(null);
      })
      .catch((err) => {
        setCredits(null);
        setCreditsError(err instanceof Error ? err.message : 'Credits unavailable.');
      });
  }, [client]);

  useEffect(loadCredits, [loadCredits]);

  const runSearch = useCallback(
    async (params: LeadSearchParams) => {
      lastParams.current = params;
      setSearchState({ kind: 'loading' });
      try {
        const result = await client.search(params);
        setSearchState({ kind: 'results', ...result });
      } catch (err) {
        if (err instanceof LeadFinderError && err.code === 'UNAVAILABLE') {
          setSearchState({ kind: 'blocked', message: err.message });
        } else {
          setSearchState({
            kind: 'error',
            message: err instanceof Error ? err.message : 'Search failed. Try again.',
          });
        }
      }
    },
    [client],
  );

  // Deep link (?trade=Painting&city=Newark) runs the search immediately.
  const didAutoSearch = useRef(false);
  useEffect(() => {
    if (didAutoSearch.current) return;
    if (searchParams.get('trade') || searchParams.get('city') || searchParams.get('zip')) {
      didAutoSearch.current = true;
      void runSearch({
        trade: searchParams.get('trade') ?? undefined,
        city: searchParams.get('city') ?? undefined,
        state: searchParams.get('state') ?? undefined,
        zip: searchParams.get('zip') ?? undefined,
        radiusMi: Number(searchParams.get('radiusMi') ?? '25') || undefined,
      });
    }
  }, [runSearch, searchParams]);

  const submit = (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!trade && !city.trim() && !zip.trim()) {
      setFormError('Pick a trade, or enter a city or ZIP, so we know where to look.');
      return;
    }
    if (zip.trim() && !/^\d{5}$/.test(zip.trim())) {
      setFormError('ZIP should be 5 digits.');
      return;
    }
    setFormError(null);
    void runSearch({
      trade: trade || undefined,
      city: city.trim() || undefined,
      state: state.trim().toUpperCase() || undefined,
      zip: zip.trim() || undefined,
      radiusMi: Number(radiusMi) || undefined,
      hasWebsite,
      hasEmail,
      ownerIdentified,
    });
  };

  const loadMore = async () => {
    if (searchState.kind !== 'results' || !searchState.nextCursor) return;
    setLoadingMore(true);
    try {
      const result = await client.search({ ...lastParams.current, cursor: searchState.nextCursor });
      setSearchState({
        kind: 'results',
        businesses: [...searchState.businesses, ...result.businesses],
        total: result.total,
        nextCursor: result.nextCursor,
      });
    } catch (err) {
      setSearchState({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Could not load more results.',
      });
    } finally {
      setLoadingMore(false);
    }
  };

  const handleBusinessChange = (updated: LeadBusinessSummary) => {
    setSelected(updated);
    setSearchState((prev) =>
      prev.kind === 'results'
        ? { ...prev, businesses: prev.businesses.map((b) => (b.id === updated.id ? updated : b)) }
        : prev,
    );
  };

  const creditsLabel = credits
    ? `${credits.balance.toLocaleString()} lead credit${credits.balance === 1 ? '' : 's'}`
    : creditsError
      ? 'Credits unavailable'
      : 'Loading credits…';

  return (
    <PageFrame
      title="Lead Finder"
      mainAction={
        <span
          title={creditsError ?? undefined}
          className="text-caption font-medium text-[var(--text-muted)] tabular-nums whitespace-nowrap"
        >
          {creditsLabel}
          {credits?.allowanceResetsAt && formatDate(credits.allowanceResetsAt) ? (
            <span className="hidden sm:inline"> · resets {formatDate(credits.allowanceResetsAt)}</span>
          ) : null}
          {credits?.mobileUnlocksRemaining != null ? (
            <span className="hidden sm:inline"> · {credits.mobileUnlocksRemaining} mobile unlocks left</span>
          ) : null}
        </span>
      }
    >
      <div className="flex-1 overflow-y-auto min-h-0">
        <div className="mx-auto w-full max-w-[1100px] px-4 py-4 flex flex-col gap-4">
          {isDemo && (
            <p
              role="status"
              className="bg-[var(--ds-warning-bg)] text-[var(--ds-warning)] rounded-[var(--radius-panel)] px-3 py-2 text-body font-medium"
            >
              Demo data — every business, person, and number on this page is fictional
              (VITE_LEAD_FINDER_DEMO_DATA). Nothing here is a real lead.
            </p>
          )}

          <form
            onSubmit={submit}
            className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] px-4 py-3.5"
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <Field label="Trade" className="col-span-2 sm:col-span-1 lg:col-span-2">
                <SelectField value={trade} onChange={(e) => setTrade(e.target.value)} aria-label="Trade">
                  <option value="">Any trade</option>
                  {TRADES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </SelectField>
              </Field>
              <Field label="City">
                <TextField value={city} onChange={(e) => setCity(e.target.value)} placeholder="City name" aria-label="City" />
              </Field>
              <Field label="State">
                <TextField
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  placeholder="ST"
                  maxLength={2}
                  aria-label="State"
                />
              </Field>
              <Field label="ZIP">
                <TextField
                  value={zip}
                  onChange={(e) => setZip(e.target.value)}
                  placeholder="5-digit ZIP"
                  inputMode="numeric"
                  maxLength={5}
                  aria-label="ZIP code"
                />
              </Field>
              <Field label="Radius">
                <SelectField value={radiusMi} onChange={(e) => setRadiusMi(e.target.value)} aria-label="Radius in miles">
                  <option value="5">5 mi</option>
                  <option value="10">10 mi</option>
                  <option value="25">25 mi</option>
                  <option value="50">50 mi</option>
                </SelectField>
              </Field>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
              <label className="flex items-center gap-2 text-body text-[var(--text-main)]">
                <Checkbox checked={hasWebsite} onChange={() => setHasWebsite((v) => !v)} ariaLabel="Has website" />
                Has website
              </label>
              <label className="flex items-center gap-2 text-body text-[var(--text-main)]">
                <Checkbox checked={hasEmail} onChange={() => setHasEmail((v) => !v)} ariaLabel="Has contact route" />
                Has contact route
              </label>
              <label className="flex items-center gap-2 text-body text-[var(--text-main)]">
                <Checkbox
                  checked={ownerIdentified}
                  onChange={() => setOwnerIdentified((v) => !v)}
                  ariaLabel="Owner identified"
                />
                Owner identified
              </label>
              <span className="flex-1" />
              <Button
                variant="primary"
                type="submit"
                loading={searchState.kind === 'loading'}
                icon={<Search className="w-4 h-4" aria-hidden />}
              >
                Search businesses
              </Button>
            </div>
            {formError && (
              <p className="mt-2 text-caption text-[var(--ds-danger)]" role="alert">
                {formError}
              </p>
            )}
            <p className="mt-2 text-caption text-[var(--text-muted)]">
              Searching is free. Unlocking an owner contact route costs lead credits — you see the exact
              cost and refund terms before anything is charged.
            </p>
          </form>

          {searchState.kind === 'idle' && (
            <EmptyState
              title="Find local businesses to work with"
              description="Search by trade and area. Results show the owner when identified, how each contact route was found, and its source — before you spend a credit."
            />
          )}

          {searchState.kind === 'loading' && <SkeletonRows rows={6} />}

          {searchState.kind === 'blocked' && (
            <EmptyState
              title="Lead Finder isn't available yet"
              description={searchState.message}
              action={
                <Button variant="secondary" onClick={() => submit()}>
                  Try again
                </Button>
              }
            />
          )}

          {searchState.kind === 'error' && (
            <EmptyState
              title="Search didn't go through"
              description={searchState.message}
              action={
                <Button variant="secondary" onClick={() => submit()}>
                  Try again
                </Button>
              }
            />
          )}

          {searchState.kind === 'results' && searchState.businesses.length === 0 && (
            <EmptyState
              title="No businesses found here yet"
              description="No showable businesses in the index match this search. Widen the radius or drop a filter — searching is free."
              action={
                <>
                  <Button
                    variant="primary"
                    onClick={() => {
                      setRadiusMi('50');
                      void runSearch({ ...lastParams.current, radiusMi: 50 });
                    }}
                  >
                    Search within 50 mi
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setHasWebsite(false);
                      setHasEmail(false);
                      setOwnerIdentified(false);
                      void runSearch({ ...lastParams.current, hasWebsite: false, hasEmail: false, ownerIdentified: false });
                    }}
                  >
                    Clear filters
                  </Button>
                </>
              }
            />
          )}

          {searchState.kind === 'results' && searchState.businesses.length > 0 && (
            <>
              <p className="text-caption text-[var(--text-muted)] tabular-nums">
                {searchState.total.toLocaleString()} business{searchState.total === 1 ? '' : 'es'} found
                {searchState.businesses.length < searchState.total
                  ? ` · showing ${searchState.businesses.length}`
                  : ''}
              </p>
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {searchState.businesses.map((business) => (
                  <LeadCard key={business.id} business={business} onView={setSelected} />
                ))}
              </div>
              {searchState.nextCursor && (
                <div className="flex justify-center">
                  <Button variant="secondary" loading={loadingMore} onClick={loadMore}>
                    Load more businesses
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <LeadDetailPanel
        client={client}
        business={selected}
        isDemo={isDemo}
        onClose={() => setSelected(null)}
        onCreditsChange={(balance) =>
          setCredits((prev) => (prev ? { ...prev, balance } : prev))
        }
        onBusinessChange={handleBusinessChange}
      />
    </PageFrame>
  );
}
