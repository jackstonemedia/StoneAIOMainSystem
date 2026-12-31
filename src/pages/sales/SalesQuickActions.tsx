import { Link } from 'react-router-dom';
import { Plus } from '../../components/shared/icons';

/**
 * Create-from-anywhere entry points for record pages (contact / company /
 * deal): opens the Sales create panel prefilled with this customer, so an
 * estimate, job, or invoice never needs a deal first.
 */
export function SalesQuickActions({
  contactId,
  companyId,
  dealId,
}: {
  contactId?: string | null;
  companyId?: string | null;
  dealId?: string | null;
}) {
  const params = new URLSearchParams({ new: '1' });
  if (contactId) params.set('contactId', contactId);
  if (companyId) params.set('companyId', companyId);
  if (dealId) params.set('dealId', dealId);
  const q = params.toString();
  const linkClass =
    'inline-flex items-center gap-1 h-[var(--ds-control-h)] px-3 rounded-[var(--radius-control)] ' +
    'bg-[var(--ds-button-bg)] text-[var(--ds-button-text)] text-[length:var(--text-body)] leading-[18px] font-medium ' +
    'hover:bg-[var(--ds-button-hover)] transition-colors duration-100 ' +
    'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--ds-focus-ring)]';
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link to={`/sales/estimates?${q}`} className={linkClass}>
        <Plus className="w-4 h-4" aria-hidden /> Estimate
      </Link>
      <Link to={`/sales/jobs?${q}`} className={linkClass}>
        <Plus className="w-4 h-4" aria-hidden /> Job
      </Link>
      <Link to={`/sales/invoices?${q}`} className={linkClass}>
        <Plus className="w-4 h-4" aria-hidden /> Invoice
      </Link>
    </div>
  );
}
