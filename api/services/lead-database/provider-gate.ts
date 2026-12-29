/**
 * Paid-provider gate for the Lead Database — BLOCKED BY DEFAULT.
 *
 * Hard rule (Jack, 2026-12-29): zero spending / accounts / keys / paid APIs
 * in the MVP. Paid enrichment providers are therefore:
 *   1. MOCKED — the only provider implementation in this codebase is
 *      MockLeadProvider ($0, deterministic, non-production only).
 *   2. BLOCKED BY DEFAULT — a paid call requires ALL of:
 *        LEAD_DATABASE_PAID_PROVIDERS_ENABLED=true   (explicit opt-in)
 *        LEAD_DATABASE_KILL_SWITCH unset / not "true"
 *        LEAD_DATABASE_GLOBAL_BUDGET_CAP_CENTS > 0   (global cap, required)
 *        month-to-date recorded spend + estimate <= cap
 *      Even then there is NO real paid provider wired up in the MVP, so the
 *      unlock path returns PROVIDER_UNAVAILABLE instead of calling anyone.
 *      Wiring a real provider is a separate, Jack-approved change that must
 *      keep this gate in front of it.
 *
 * Env is read per-call (not cached at import) so flipping the kill switch
 * takes effect without a redeploy of module state.
 */

export class LeadDatabaseError extends Error {
  statusCode: number;
  code: string;
  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'LeadDatabaseError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface ProviderGateConfig {
  paidEnabled: boolean;
  killSwitch: boolean;
  globalBudgetCapCents: number;
  mockEnabled: boolean;
}

export function providerGateConfig(
  env: NodeJS.ProcessEnv = process.env,
): ProviderGateConfig {
  const cap = Number.parseInt(env.LEAD_DATABASE_GLOBAL_BUDGET_CAP_CENTS ?? '', 10);
  return {
    paidEnabled: env.LEAD_DATABASE_PAID_PROVIDERS_ENABLED === 'true',
    killSwitch: env.LEAD_DATABASE_KILL_SWITCH === 'true',
    globalBudgetCapCents: Number.isFinite(cap) && cap > 0 ? cap : 0,
    // Mock is a dev/test double only — never in production, even if set.
    mockEnabled:
      env.LEAD_DATABASE_MOCK_PROVIDER === 'true' && env.NODE_ENV !== 'production',
  };
}

export type PaidBlockReason =
  | 'PAID_PROVIDERS_DISABLED'
  | 'KILL_SWITCH_ON'
  | 'NO_GLOBAL_BUDGET_CAP'
  | 'GLOBAL_CAP_REACHED';

/** Returns the block reason, or null when a paid call would be allowed. */
export function paidBlockReason(
  config: ProviderGateConfig,
  spentCentsThisMonth: number,
  estimatedCostCents: number,
): PaidBlockReason | null {
  if (config.killSwitch) return 'KILL_SWITCH_ON';
  if (!config.paidEnabled) return 'PAID_PROVIDERS_DISABLED';
  if (config.globalBudgetCapCents <= 0) return 'NO_GLOBAL_BUDGET_CAP';
  if (spentCentsThisMonth + Math.max(0, estimatedCostCents) > config.globalBudgetCapCents) {
    return 'GLOBAL_CAP_REACHED';
  }
  return null;
}

/**
 * Throws LeadDatabaseError(403, 'PROVIDER_BLOCKED') unless every gate
 * passes. Callers must invoke this BEFORE any paid provider call and
 * before charging credits for a paid lookup.
 */
export function assertPaidProviderAllowed(
  config: ProviderGateConfig,
  spentCentsThisMonth: number,
  estimatedCostCents: number,
): void {
  const reason = paidBlockReason(config, spentCentsThisMonth, estimatedCostCents);
  if (reason) {
    throw new LeadDatabaseError(
      403,
      'PROVIDER_BLOCKED',
      `Paid lead enrichment is blocked (${reason}). No charge was made.`,
    );
  }
}

export interface ProviderLookupResult {
  found: boolean;
  email?: string;
  phone?: string;
  fullName?: string;
  role?: string;
  method: string;
  verificationStatus: string;
  costCentsEst: number;
}

/**
 * Deterministic $0 test double. It never invents a plausible real contact:
 * it only "finds" an owner for businesses whose domain is explicitly a
 * mock domain (contains "mock-owner"), and labels the result method=mock.
 * Everything else is a miss, which exercises the refund-on-miss path.
 */
export class MockLeadProvider {
  readonly name = 'mock';
  readonly paid = false;

  async lookup(business: any, field: 'email' | 'mobile'): Promise<ProviderLookupResult> {
    const domain = String(business?.domainNormalized ?? '');
    if (domain.includes('mock-owner')) {
      return field === 'email'
        ? {
            found: true,
            email: `owner@${domain}`,
            fullName: 'Mock Owner',
            role: 'owner',
            method: 'mock',
            verificationStatus: 'unverified',
            costCentsEst: 0,
          }
        : {
            found: true,
            phone: '+15550100000',
            fullName: 'Mock Owner',
            role: 'owner',
            method: 'mock',
            verificationStatus: 'unverified',
            costCentsEst: 0,
          };
    }
    return { found: false, method: 'mock', verificationStatus: 'unverified', costCentsEst: 0 };
  }
}
