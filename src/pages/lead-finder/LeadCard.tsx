import { Building2, Globe, MapPin, Phone } from 'lucide-react';
import { Button, Tag } from '../../components/shared';
import { formatDate, METHOD_LABEL, prettify, tradeLabel, VERIFICATION_LABEL } from './labels';
import type { LeadBusinessSummary } from './types';

/**
 * One search result. Shows only free-preview data: business identity,
 * public mainline/website, owner-identified + route badges, CRM /
 * suppressed / unlocked state, and provenance (source + freshness).
 * Owner email/mobile never appear here pre-unlock.
 */
export function LeadCard({
  business,
  onView,
}: {
  business: LeadBusinessSummary;
  onView: (business: LeadBusinessSummary) => void;
}) {
  const place = [business.city, business.state].filter(Boolean).join(', ');
  const lastSeen = formatDate(business.lastSeenAt);

  return (
    <article className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-panel)] px-4 py-3.5 flex flex-col gap-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-body-lg font-semibold text-[var(--text-main)] truncate">{business.name}</h3>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-caption text-[var(--text-muted)]">
            {place && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5" aria-hidden />
                {place}
                {business.zip ? ` ${business.zip}` : ''}
                {business.distanceMi != null ? ` · ${business.distanceMi.toFixed(1)} mi` : ''}
              </span>
            )}
            {business.websiteDomain && (
              <span className="inline-flex items-center gap-1">
                <Globe className="w-3.5 h-3.5" aria-hidden />
                {business.websiteDomain}
              </span>
            )}
            {business.mainlinePhone && (
              <span className="inline-flex items-center gap-1">
                <Phone className="w-3.5 h-3.5" aria-hidden />
                {business.mainlinePhone}
                <span>(mainline)</span>
              </span>
            )}
          </p>
        </div>
        <Button variant="primary" onClick={() => onView(business)} aria-label={`View ${business.name}`}>
          {business.unlockId || business.unlockedEmail ? 'View lead' : 'View'}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {business.trade && <Tag>{tradeLabel(business.trade)}</Tag>}
        {business.signals
          .filter((signal) => signal.toLowerCase() !== String(business.trade ?? '').toLowerCase())
          .slice(0, 2)
          .map((signal) => (
            <Tag key={signal}>{prettify(signal)}</Tag>
          ))}
        {business.ownerIdentified ? (
          <Tag tone="success">Owner identified</Tag>
        ) : (
          <Tag tone="warning">Owner not identified</Tag>
        )}
        {business.routeMethod ? (
          <Tag tone={business.routeVerification === 'catch_all' || business.routeVerification === 'risky' ? 'warning' : 'neutral'}>
            {METHOD_LABEL[business.routeMethod]} contact route
            {business.routeVerification ? ` · ${VERIFICATION_LABEL[business.routeVerification]}` : ''}
          </Tag>
        ) : business.hasContactRoute ? (
          <Tag>
            {business.contactRouteKind === 'owner'
              ? 'Owner email on file'
              : 'Business email on file'}
          </Tag>
        ) : (
          <Tag tone="warning">No contact route found yet</Tag>
        )}
        {business.suppressed && <Tag tone="danger">Suppressed — opted out</Tag>}
        {business.savedToCrm ? (
          <Tag tone="success">Saved to CRM</Tag>
        ) : business.alreadyInCrm ? (
          <Tag>Already in CRM</Tag>
        ) : null}
        {(business.unlockId || business.unlockedEmail || business.unlockedMobile) && !business.savedToCrm && (
          <Tag tone="success">Unlocked</Tag>
        )}
      </div>

      {(business.sourceName || lastSeen) && (
        <p className="flex items-center gap-1 text-caption text-[var(--text-muted)]">
          <Building2 className="w-3.5 h-3.5" aria-hidden />
          {business.sourceName ? `Source: ${business.sourceName}` : 'Source not recorded'}
          {business.release ? ` · Overture ${business.release}` : ''}
          {lastSeen ? ` · Last seen ${lastSeen}` : ''}
          {business.confidence != null
            ? ` · ${Math.round(business.confidence * 100)}% confidence`
            : ''}
        </p>
      )}
    </article>
  );
}
