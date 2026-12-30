#!/usr/bin/env node
/**
 * Design-system migration ratchet.
 *
 * ESLint enforces the shared-component rules as errors on migrated pages
 * (DS_ENFORCED_PAGES, single-sourced in scripts/design-enforced.mjs and
 * imported by both eslint.config.js and this script). This script counts
 * the same violations in the not-yet-migrated rest of src/ so migration
 * progress is measured and can never silently regress.
 *
 * Four categories, each may only go DOWN independently (no trading raw
 * elements for hard-coded colors, or colors for geometry drift):
 *   rawElements     raw <button>/<input>/<select>/<textarea>/<table>
 *   hardcodedColors Tailwind palette classes + hex/rgb/hsl in class/style
 *   geometry        arbitrary radius/font-size, duration >=300ms,
 *                   transition-all (docs/design-system.md geometry rules)
 *   legacy          deleted glass/glow/float classes + backdrop-blur
 *
 * Usage:
 *   node scripts/design-lint-ratchet.mjs           # check against baseline
 *   node scripts/design-lint-ratchet.mjs --write   # lower the baseline
 *   node scripts/design-lint-ratchet.mjs --json    # machine-readable counts
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { DS_ENFORCED_PAGES, DS_LEGACY_CLASSES, DS_SHARED_PREFIX } from './design-enforced.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const BASELINE_PATH = join(ROOT, 'scripts/design-lint-baseline.json');
const ENFORCED = new Set(DS_ENFORCED_PAGES);
const CATEGORIES = ['rawElements', 'hardcodedColors', 'geometry', 'legacy'];

const RAW = /<(button|input|select|textarea|table)[\s>]/g;
const PALETTE =
  /\b(?:bg|text|border|ring|fill|stroke|from|via|to|divide|outline|shadow|accent|caret|decoration)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b|\b(?:bg|text|border|ring|fill|stroke)-(?:white|black)\b/g;
const HEX_IN_CLASS_OR_STYLE = /(?:className|style)\s*=\s*(?:\{[^}]*?)?["'`]([^"'`]*?(?:#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\()[^"'`]*?)["'`]/g;
const GEOMETRY =
  /rounded-\[(?!var\()[\d.]+(?:px|rem)\]|text-\[\d+(?:\.\d+)?px\]|\bduration-(?:300|500|700|1000)\b|\btransition-all\b/g;
const LEGACY = new RegExp(
  `\\b(?:${DS_LEGACY_CLASSES.join('|')})\\b|\\bbackdrop-blur(?:-\\w+|-\\[[^\\]]+\\])?`,
  'g',
);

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
    !rel.startsWith(DS_SHARED_PREFIX) &&
    !ENFORCED.has(rel) &&
    !rel.includes('__tests__') &&
    !/\.(test|spec)\./.test(rel)
  );
});

const counts = { rawElements: 0, hardcodedColors: 0, geometry: 0, legacy: 0 };
const perFile = {};
for (const file of files) {
  const src = readFileSync(file, 'utf8');
  const row = {
    rawElements: (src.match(RAW) || []).length,
    hardcodedColors:
      (src.match(PALETTE) || []).length + (src.match(HEX_IN_CLASS_OR_STYLE) || []).length,
    geometry: (src.match(GEOMETRY) || []).length,
    legacy: (src.match(LEGACY) || []).length,
  };
  for (const c of CATEGORIES) counts[c] += row[c];
  if (CATEGORIES.some((c) => row[c] > 0)) perFile[relative(ROOT, file)] = row;
}

const current = {
  ...counts,
  total: counts.rawElements + counts.hardcodedColors,
  grandTotal: CATEGORIES.reduce((sum, c) => sum + counts[c], 0),
  filesWithViolations: Object.keys(perFile).length,
  scannedFiles: files.length,
};

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ current, perFile }, null, 2));
  process.exit(0);
}

if (process.argv.includes('--write')) {
  const prev = existsSync(BASELINE_PATH) ? JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) : null;
  if (prev && !process.argv.includes('--force')) {
    const raised = CATEGORIES.filter((c) => prev[c] != null && current[c] > prev[c]);
    if (raised.length > 0) {
      console.error(
        `Refusing to raise baseline: ${raised
          .map((c) => `${c} ${current[c]} > ${prev[c]}`)
          .join(', ')}. Fix violations or pass --force with a documented reason.`,
      );
      process.exit(1);
    }
  }
  writeFileSync(
    BASELINE_PATH,
    JSON.stringify(
      { ...current, note: 'Each category may only go down. See scripts/design-lint-ratchet.mjs.' },
      null,
      2,
    ) + '\n',
  );
  console.log('Baseline written:', current);
  process.exit(0);
}

if (!existsSync(BASELINE_PATH)) {
  console.error('No baseline. Run: node scripts/design-lint-ratchet.mjs --write');
  process.exit(1);
}
const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));
console.log(
  `Design-lint ratchet: raw ${counts.rawElements}, colors ${counts.hardcodedColors}, ` +
    `geometry ${counts.geometry}, legacy ${counts.legacy} ` +
    `in ${current.filesWithViolations}/${current.scannedFiles} unmigrated files; ` +
    `baseline raw ${baseline.rawElements}, colors ${baseline.hardcodedColors}, ` +
    `geometry ${baseline.geometry ?? 'unmeasured'}, legacy ${baseline.legacy ?? 'unmeasured'}.`,
);
const raised = CATEGORIES.filter((c) => baseline[c] != null && current[c] > baseline[c]);
if (raised.length > 0) {
  console.error(
    `FAIL: ${raised.map((c) => `${c} rose ${baseline[c]} -> ${current[c]}`).join(', ')}. ` +
      'Use shared components / theme variables / token geometry, or migrate the page ' +
      'and add it to DS_ENFORCED_PAGES in scripts/design-enforced.mjs.',
  );
  process.exit(1);
}
if (CATEGORIES.some((c) => baseline[c] == null || current[c] < baseline[c])) {
  console.log('Improved or newly measured — update the baseline: node scripts/design-lint-ratchet.mjs --write');
}
console.log('OK');
