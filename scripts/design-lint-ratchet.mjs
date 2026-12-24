#!/usr/bin/env node
/**
 * Design-system migration ratchet (Outline Step 2.5).
 *
 * ESLint enforces the shared-component rules as errors on migrated pages
 * (see DS_ENFORCED_PAGES in eslint.config.js). This script counts the same
 * violations in the not-yet-migrated rest of src/ so Step 3 progress is
 * measured and can never silently regress: the count may only go down.
 *
 * Usage:
 *   node scripts/design-lint-ratchet.mjs           # check against baseline
 *   node scripts/design-lint-ratchet.mjs --write   # lower the baseline
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const BASELINE_PATH = join(ROOT, 'scripts/design-lint-baseline.json');

// Keep in sync with eslint.config.js DS_ENFORCED_PAGES + shared folder.
const ENFORCED = new Set([
  'src/pages/crm/Contacts.tsx',
  'src/pages/crm/components/NewContactSlideOver.tsx',
  'src/pages/crm/components/ImportContactsModal.tsx',
  'src/pages/crm/Companies.tsx',
  'src/pages/crm/CrmTasks.tsx',
  'src/pages/crm/Documents.tsx',
  'src/pages/crm/SmartLists.tsx',
  'src/pages/Dashboard.tsx',
  'src/pages/sales/SalesListPage.tsx',
  'src/pages/sales/SalesCreatePanel.tsx',
  'src/pages/sales/salesShared.ts',
  'src/pages/sales/SalesQuickActions.tsx',
  'src/pages/business/calendar/CalendarSchedulePage.tsx',
  'src/pages/Workflows.tsx',
  'src/pages/automations/AutomationsTables.tsx',
  'src/pages/automations/AutomationsTableDetail.tsx',
  'src/pages/automations/AutomationsReleases.tsx',
  'src/pages/automations/WorkflowBuilder.tsx',
  // Auth / onboarding / customer-public (Builder 7, 2026-12-23)
  'src/pages/Login.tsx',
  'src/pages/Signup.tsx',
  'src/pages/SSOCallback.tsx',
  'src/pages/Onboarding.tsx',
  'src/pages/Access.tsx',
  'src/pages/InviteAccept.tsx',
  'src/components/layout/EnterpriseAuthLayout.tsx',
  'src/pages/public/PublicBookingPage.tsx',
  'src/pages/public/CustomerWorkflowPage.tsx',
  'src/pages/public/PublicLandingPage.tsx',
  'src/pages/public/PublicFunnelStep.tsx',
  'src/pages/public/publicUi.tsx',
  'src/pages/legal/TermsOfService.tsx',
  'src/pages/legal/PrivacyPolicy.tsx',
  'src/components/landing-pages/SectionRenderer.tsx',
]);

const RAW = /<(button|input|select|textarea|table)[\s>]/g;
const PALETTE =
  /\b(?:bg|text|border|ring|fill|stroke|from|via|to|divide|outline|shadow|accent|caret|decoration)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b|\b(?:bg|text|border|ring|fill|stroke)-(?:white|black)\b/g;
const HEX_IN_CLASS_OR_STYLE = /(?:className|style)\s*=\s*(?:\{[^}]*?)?["'`]([^"'`]*?(?:#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\()[^"'`]*?)["'`]/g;

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(path);
  }
  return out;
}

const files = walk(join(ROOT, 'src')).filter((f) => {
  const rel = relative(ROOT, f);
  return (
    !rel.startsWith('src/components/shared/') &&
    !ENFORCED.has(rel) &&
    !rel.includes('__tests__') &&
    !/\.(test|spec)\./.test(rel)
  );
});

let rawElements = 0;
let hardcodedColors = 0;
const perFile = {};
for (const file of files) {
  const src = readFileSync(file, 'utf8');
  const raw = (src.match(RAW) || []).length;
  const colors = (src.match(PALETTE) || []).length + (src.match(HEX_IN_CLASS_OR_STYLE) || []).length;
  rawElements += raw;
  hardcodedColors += colors;
  if (raw + colors > 0) perFile[relative(ROOT, file)] = { raw, colors };
}

const current = {
  rawElements,
  hardcodedColors,
  total: rawElements + hardcodedColors,
  filesWithViolations: Object.keys(perFile).length,
  scannedFiles: files.length,
};

if (process.argv.includes('--write')) {
  const prev = existsSync(BASELINE_PATH) ? JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) : null;
  if (prev && current.total > prev.total && !process.argv.includes('--force')) {
    console.error(
      `Refusing to raise baseline: current ${current.total} > baseline ${prev.total}. ` +
        'Fix violations or pass --force with a documented reason.',
    );
    process.exit(1);
  }
  writeFileSync(BASELINE_PATH, JSON.stringify({ ...current, note: 'May only go down. See scripts/design-lint-ratchet.mjs.' }, null, 2) + '\n');
  console.log('Baseline written:', current);
  process.exit(0);
}

if (!existsSync(BASELINE_PATH)) {
  console.error('No baseline. Run: node scripts/design-lint-ratchet.mjs --write');
  process.exit(1);
}
const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));
console.log(`Design-lint ratchet: ${current.total} violations (raw ${rawElements}, colors ${hardcodedColors}) ` +
  `in ${current.filesWithViolations}/${current.scannedFiles} unmigrated files; baseline ${baseline.total}.`);
if (current.total > baseline.total) {
  console.error('FAIL: violations increased. Use shared components / theme variables, or migrate the page and add it to DS_ENFORCED_PAGES.');
  process.exit(1);
}
if (current.total < baseline.total) {
  console.log('Improved — lower the baseline: node scripts/design-lint-ratchet.mjs --write');
}
console.log('OK');
