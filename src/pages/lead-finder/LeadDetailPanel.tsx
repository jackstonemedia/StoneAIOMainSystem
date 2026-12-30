import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Lock, LockOpen } from 'lucide-react';
import {
  Button,
  Checkbox,
  ConfirmDialog,
  LoadingState,
  SidePanel,
  Tag,
} from '../../components/shared';
import type { LeadFinderClient } from './api';
import { formatDate, KIND_LABEL, METHOD_LABEL, ROLE_LABEL, tradeLabel, VERIFICATION_LABEL } from './labels';
import type {
  LeadBusinessPreview,
  LeadBusinessSummary,
  LeadSaveResult,
  LeadUnlockQuote,
  UnlockField,
} from './types';

/**
 * Lead detail drawer: provenance per field, exact-credit quote before
 * any charge, unlock, save-to-CRM, suppression/report. Mobile unlock
 * renders only when the API enables it (precision gate) — otherwise
 * the field is absent entirely, per blueprint.
 */
export function LeadDetailPanel({
  client,
  business,
  isDemo,
  onClose,
  onCreditsChange,
  onBusinessChange,
}: {
  client: LeadFinderClient;
  business: LeadBusinessSummary | null;
  isDemo: boolean;
  onClose: () => void;
  onCreditsChange: (balance: number) => void;
  onBusinessChange: (business: LeadBusinessSummary) => void;
}) {
  const [preview, setPreview] = useState<LeadBusinessPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<UnlockField[]>(['email']);
  const [quote, setQuote] = useState<LeadUnlockQuote | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [createDeal, setCreateDeal] = useState(false);
  const [saved, setSaved] = useState<LeadSaveResult | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const businessId = business?.id ?? null;
  const businessRef = useRef(business);
  businessRef.current = business;

  useEffect(() => {
    if (!businessId) return;
    let cancelled = false;
    setPreview(null);
    setQuote(null);
    setSaved(null);
    setNotice(null);
    setError(null);
    setFields(['email']);
    setCreateDeal(false);
    setLoading(true);
    client
      .preview(businessRef.current as LeadBusinessSummary)
      .then((p) => {
        if (!cancelled) setPreview(p);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load this lead.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [client, businessId]);

  if (!business) return null;
  const summary = preview?.business ?? business;
  const suppressed = summary.suppressed;
  const unlocked = Boolean(summary.unlockId || summary.unlockedEmail || summary.unlockedMobile);
  const canUnlock =
    !suppressed && !unlocked && (preview?.unlockableFields.length ?? 0) > 0 && fields.length > 0;

  const toggleField = (field: UnlockField) => {
    setQuote(null);
    setFields((prev) => (prev.includes(field) ? prev.filter((f) => f !== field) : [...prev, field]));
  };

  const runQuote = async () => {
    setBusy(true);
    setError(null);
    try {
      setQuote(await client.quote(summary.id, fields, summary.normalizedName));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not quote this unlock.');
    } finally {
      setBusy(false);
    }
  };

  const runUnlock = async () => {
    if (!quote) return;
    setBusy(true);
    setError(null);
    try {
      const result = await client.unlock(summary.id, fields, quote.quoteId, summary.normalizedName);
      onCreditsChange(result.balanceAfter);
      const next = { ...summary, unlockId: result.unlockId };
      onBusinessChange(next);
      setPreview((p) => (p ? { ...p, business: next, routes: result.routes, unlockableFields: [] } : p));
      setQuote(null);
      setNotice(
        result.alreadyUnlocked
          ? 'Already unlocked — you were not charged again.'
          : `Unlocked for ${result.creditsCharged} credit${result.creditsCharged === 1 ? '' : 's'}. Balance: ${result.balanceAfter}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unlock failed. Nothing was charged.');
    } finally {
      setBusy(false);
      setConfirmOpen(false);
    }
  };

  const runSave = async () => {
    setBusy(true);
    setError(null);
    try {
      // Search may only flag unlockedEmail without an unlock id; replaying
      // the unlock returns the existing row at zero charge.
      let unlockId = summary.unlockId;
      if (!unlockId) {
        const replay = await client.unlock(summary.id, ['email'], 'replay', summary.normalizedName);
        unlockId = replay.unlockId;
        onBusinessChange({ ...summary, unlockId });
        setPreview((p) => (p ? { ...p, routes: replay.routes } : p));
      }
      const result = await client.save(unlockId, createDeal);
      setSaved(result);
      onBusinessChange({ ...summary, savedToCrm: true, alreadyInCrm: true, crmContactId: result.contactId });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save to CRM.');
    } finally {
      setBusy(false);
    }
  };

  const runSuppress = async () => {
    setBusy(true);
    setError(null);
    try {
      await client.suppress(summary);
      onBusinessChange({ ...summary, suppressed: true });
      setPreview((p) => (p ? { ...p, business: { ...p.business, suppressed: true } } : p));
      setNotice('Suppressed for your workspace. This business will not be unlockable or saveable.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not suppress this business.');
    } finally {
      setBusy(false);
    }
  };

  const runReport = async (reason: 'wrong' | 'closed' | 'opt_out') => {
    setBusy(true);
    setError(null);
    try {
      await client.report(summary.id, reason);
      setNotice('Thanks — reported for review. If this business opted out, it will be suppressed globally.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send the report.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SidePanel open title={summary.name} onClose={onClose} width={440}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-1.5">
          {summary.trade && <Tag>{tradeLabel(summary.trade)}</Tag>}
          {summary.suppressed && <Tag tone="danger">Suppressed — opted out</Tag>}
          {summary.savedToCrm ? <Tag tone="success">Saved to CRM</Tag> : summary.alreadyInCrm ? <Tag>Already in CRM</Tag> : null}
          {unlocked && <Tag tone="success">Unlocked</Tag>}
        </div>

        {preview?.addressLine && <p className="text-body text-[var(--text-muted)]">{preview.addressLine}</p>}
        {summary.mainlinePhone && (
          <p className="text-body text-[var(--text-main)]">
            {summary.mainlinePhone} <span className="text-[var(--text-muted)]">(public mainline)</span>
          </p>
        )}

        {loading && <LoadingState label="Loading lead…" />}

        {preview && (
          <>
            <section aria-label="Owner">
              <h3 className="text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">Owner</h3>
              {preview.owner ? (
                <div className="mt-1.5 text-body text-[var(--text-main)]">
                  <p className="font-medium">
                    {preview.owner.name ?? 'Owner identified — name shown after unlock'}{' '}
                    <span className="text-[var(--text-muted)]">· {ROLE_LABEL[preview.owner.role]}</span>
                  </p>
                  <p className="mt-0.5 text-caption text-[var(--text-muted)]">
                    {preview.owner.method ?? 'Method not recorded'}
                    {preview.owner.confidence != null
                      ? ` · ${Math.round(preview.owner.confidence * 100)}% confidence`
                      : ''}
                    {formatDate(preview.owner.observedAt)
                      ? ` · Seen ${formatDate(preview.owner.observedAt)}`
                      : ''}
                  </p>
                  {preview.owner.evidenceUrl && (
                    <a
                      href={preview.owner.evidenceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-flex items-center gap-1 text-caption font-medium text-[var(--text-main)] underline-offset-4 hover:underline"
                    >
                      Evidence source <ExternalLink className="w-3.5 h-3.5" aria-hidden />
                    </a>
                  )}
                </div>
              ) : (
                <p className="mt-1.5 text-body text-[var(--text-muted)]">
                  Owner not identified yet. You can still unlock a published business contact route below.
                </p>
              )}
            </section>

            <section aria-label="Contact routes">
              <h3 className="text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                Contact routes
              </h3>
              {preview.routes.length === 0 ? (
                <p className="mt-1.5 text-body text-[var(--text-muted)]">
                  No contact route found yet for this business. Search is free — nothing to unlock here.
                </p>
              ) : (
                <ul className="mt-1.5 flex flex-col gap-2">
                  {preview.routes.map((r, i) => (
                    <li
                      key={`${r.kind}-${i}`}
                      className="bg-[var(--bg)] border border-[var(--border)] rounded-[var(--radius-panel)] px-3 py-2.5"
                    >
                      <p className="flex items-center gap-1.5 text-body font-medium text-[var(--text-main)]">
                        {r.unlocked ? (
                          <LockOpen className="w-3.5 h-3.5" aria-hidden />
                        ) : (
                          <Lock className="w-3.5 h-3.5" aria-hidden />
                        )}
                        {r.displayValue}
                      </p>
                      <p className="mt-0.5 text-caption text-[var(--text-muted)]">
                        {KIND_LABEL[r.kind]} · {r.method ? METHOD_LABEL[r.method] : 'Method shown after unlock'} ·{' '}
                        {r.verification ? VERIFICATION_LABEL[r.verification] : 'Verification shown after unlock'}
                        {r.sourceName ? ` · ${r.sourceName}` : ''}
                        {formatDate(r.observedAt) ? ` · Seen ${formatDate(r.observedAt)}` : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {suppressed && (
              <p className="text-body text-[var(--ds-danger)]" role="status">
                This business has opted out or is suppressed. Unlock and save are blocked.
              </p>
            )}

            {!suppressed && !unlocked && preview.unlockableFields.length > 0 && (
              <section aria-label="Unlock" className="flex flex-col gap-2.5">
                <h3 className="text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Unlock contact
                </h3>
                <div className="flex flex-col gap-1.5">
                  {preview.unlockableFields.includes('email') && (
                    <label className="flex items-center gap-2 text-body text-[var(--text-main)]">
                      <Checkbox
                        checked={fields.includes('email')}
                        onChange={() => toggleField('email')}
                        ariaLabel="Unlock email"
                      />
                      Email
                    </label>
                  )}
                  {preview.mobileUnlockEnabled && preview.unlockableFields.includes('mobile') && (
                    <label className="flex items-center gap-2 text-body text-[var(--text-main)]">
                      <Checkbox
                        checked={fields.includes('mobile')}
                        onChange={() => toggleField('mobile')}
                        ariaLabel="Unlock mobile"
                      />
                      Mobile (owner&apos;s direct number, when verified)
                    </label>
                  )}
                </div>
                {!quote ? (
                  <Button variant="primary" loading={busy} disabled={!canUnlock} onClick={runQuote}>
                    See unlock cost
                  </Button>
                ) : (
                  <div className="bg-[var(--bg)] border border-[var(--border)] rounded-[var(--radius-panel)] px-3 py-2.5 text-body text-[var(--text-main)]">
                    <p className="font-medium">
                      {quote.credits} credit{quote.credits === 1 ? '' : 's'} · balance after: {quote.balanceAfter}
                    </p>
                    {quote.routeKind && quote.routeKind !== 'owner' && (
                      <p className="mt-0.5 text-caption text-[var(--text-muted)]">
                        This unlocks the published business email — the owner has not been
                        identified for this record yet.
                      </p>
                    )}
                    <p className="mt-0.5 text-caption text-[var(--text-muted)]">{quote.refundTerms}</p>
                    <div className="mt-2.5 flex gap-2">
                      <Button variant="primary" disabled={busy} onClick={() => setConfirmOpen(true)}>
                        Unlock for {quote.credits} credit{quote.credits === 1 ? '' : 's'}
                      </Button>
                      <Button variant="quiet" disabled={busy} onClick={() => setQuote(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </section>
            )}

            {unlocked && !suppressed && (
              <section aria-label="Save to CRM" className="flex flex-col gap-2.5">
                <h3 className="text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  Save to CRM
                </h3>
                {saved || summary.savedToCrm ? (
                  <p className="text-body text-[var(--text-main)]" role="status">
                    {saved?.matchedExisting
                      ? 'Matched an existing CRM record — no duplicate created.'
                      : 'Saved as a contact and company in your CRM.'}
                    {saved?.dealId ? ' An opportunity was created too.' : ''}{' '}
                    {!isDemo && (saved?.contactId ?? summary.crmContactId) && (
                      <Link
                        to={`/crm/contacts/${saved?.contactId ?? summary.crmContactId}`}
                        className="font-medium underline-offset-4 hover:underline"
                      >
                        Open contact
                      </Link>
                    )}
                  </p>
                ) : (
                  <>
                    {isDemo && (
                      <label className="flex items-center gap-2 text-body text-[var(--text-main)]">
                        <Checkbox checked={createDeal} onChange={() => setCreateDeal((v) => !v)} ariaLabel="Also create an opportunity" />
                        Also create an opportunity
                      </label>
                    )}
                    <Button variant="primary" loading={busy} onClick={runSave}>
                      Save to CRM
                    </Button>
                  </>
                )}
              </section>
            )}

            <section aria-label="Provenance" className="border-t border-[var(--border)] pt-3">
              <h3 className="text-caption font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                Where this record came from
              </h3>
              {summary.provenance && summary.provenance.length > 0 ? (
                <ul className="mt-1.5 flex flex-col gap-1 text-caption text-[var(--text-muted)]">
                  {summary.provenance.map((src, i) => (
                    <li key={`${src.source}-${i}`}>
                      {src.source}
                      {src.licenseBasis ? ` · ${src.licenseBasis}` : ''}
                      {formatDate(src.retrievedAt) ? ` · ${formatDate(src.retrievedAt)}` : ''}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1.5 text-caption text-[var(--text-muted)]">Source not recorded.</p>
              )}
              <p className="mt-1 text-caption text-[var(--text-muted)]">
                {summary.release ? `Dataset release ${summary.release}. ` : ''}
                {summary.confidence != null
                  ? `Record confidence ${Math.round(summary.confidence * 100)}%. `
                  : ''}
                {summary.qualityTier ? `Quality tier ${summary.qualityTier}.` : ''}
              </p>
            </section>

            <section aria-label="Report or suppress" className="border-t border-[var(--border)] pt-3 flex flex-col gap-2">
              <div className="flex flex-wrap gap-2">
                {!suppressed && (
                  <Button variant="quiet" disabled={busy} onClick={runSuppress}>
                    Suppress for my workspace
                  </Button>
                )}
                <Button variant="quiet" disabled={busy} onClick={() => runReport('wrong')}>
                  Wrong info
                </Button>
                <Button variant="quiet" disabled={busy} onClick={() => runReport('closed')}>
                  Closed
                </Button>
                <Button variant="quiet" disabled={busy} onClick={() => runReport('opt_out')}>
                  Opted out
                </Button>
              </div>
            </section>
          </>
        )}

        {notice && (
          <p className="text-body text-[var(--text-main)]" role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className="text-body text-[var(--ds-danger)]" role="alert">
            {error}
          </p>
        )}
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title={`Unlock ${summary.name}?`}
        body={
          quote
            ? `This charges ${quote.credits} credit${quote.credits === 1 ? '' : 's'} (balance after: ${quote.balanceAfter}). ${quote.refundTerms}`
            : ''
        }
        confirmLabel={quote ? `Unlock for ${quote.credits} credit${quote.credits === 1 ? '' : 's'}` : 'Unlock'}
        loading={busy}
        onConfirm={runUnlock}
        onCancel={() => setConfirmOpen(false)}
      />
    </SidePanel>
  );
}
