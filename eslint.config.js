import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';
import { DS_ENFORCED_PAGES, DS_LEGACY_CLASSES, DS_SHARED_GLOB } from './scripts/design-enforced.mjs';

// ── Design-system lock-in (Outline Step 2.5) ─────────────────────────────────
// Pages drift because each one hand-builds buttons/inputs/tables/colors.
// These rules reject raw <button>/<input>/<select>/<textarea>/<table> tags
// and hard-coded colors outside src/components/shared. Enforcement is scoped
// to the shared folder + migrated pages (Contacts proof first) so existing
// pages don't break CI; scripts/design-lint-ratchet.mjs counts violations in
// the rest of src/ and the baseline may only go down as Step 3 migrates pages.
//
// Hard-coded color = hex/rgb()/hsl() inside a className/style attribute, or a
// Tailwind palette color class (bg-red-500, text-white, …). Plain JS data
// strings (e.g. a contact's stored color value) are content, not UI color,
// and are not flagged.
const RAW_ELEMENTS = new Set(['button', 'input', 'select', 'textarea', 'table']);
const PALETTE_CLASS =
  /(?:^|[\s"'`:])(?:bg|text|border|ring|fill|stroke|from|via|to|divide|outline|shadow|accent|caret|decoration)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b|(?:^|[\s"'`:])(?:bg|text|border|ring|fill|stroke)-(?:white|black)\b/;
const COLOR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\(/;

function stringValues(node, out = []) {
  if (!node) return out;
  if (node.type === 'Literal' && typeof node.value === 'string') out.push(node.value);
  else if (node.type === 'TemplateLiteral') {
    for (const quasi of node.quasis) out.push(quasi.value.cooked ?? '');
    for (const expr of node.expressions) stringValues(expr, out);
  } else if (node.type === 'JSXExpressionContainer') stringValues(node.expression, out);
  else if (node.type === 'ObjectExpression') {
    for (const prop of node.properties) if (prop.type === 'Property') stringValues(prop.value, out);
  } else if (node.type === 'ConditionalExpression') {
    stringValues(node.consequent, out);
    stringValues(node.alternate, out);
  } else if (node.type === 'LogicalExpression' || node.type === 'BinaryExpression') {
    stringValues(node.left, out);
    stringValues(node.right, out);
  } else if (node.type === 'CallExpression') {
    for (const arg of node.arguments) stringValues(arg, out);
  } else if (node.type === 'ArrayExpression') {
    for (const el of node.elements) stringValues(el, out);
  }
  return out;
}

const stoneDsPlugin = {
  rules: {
    'no-raw-elements': {
      meta: {
        type: 'problem',
        docs: { description: 'Use shared design-system components instead of raw HTML controls' },
        schema: [],
        messages: {
          raw: 'Raw <{{name}}> is not allowed outside src/components/shared. Use the shared component (Button, TextField, SelectField, DataTable, …).',
        },
      },
      create(context) {
        return {
          JSXOpeningElement(node) {
            if (node.name.type === 'JSXIdentifier' && RAW_ELEMENTS.has(node.name.name)) {
              context.report({ node, messageId: 'raw', data: { name: node.name.name } });
            }
          },
        };
      },
    },
    'no-hardcoded-colors': {
      meta: {
        type: 'problem',
        docs: { description: 'Colors come from theme variables only' },
        schema: [],
        messages: {
          color: 'Hard-coded color "{{value}}" — use a theme variable (var(--text-main), var(--surface), var(--ds-danger), …).',
        },
      },
      create(context) {
        return {
          JSXAttribute(node) {
            const attr = node.name?.name;
            if (attr !== 'className' && attr !== 'style') return;
            for (const value of stringValues(node.value)) {
              const palette = value.match(PALETTE_CLASS);
              const literal = value.match(COLOR_LITERAL);
              const hit = palette?.[0]?.trim() || literal?.[0];
              if (hit) context.report({ node, messageId: 'color', data: { value: hit } });
            }
          },
        };
      },
    },
    'no-legacy-classes': {
      meta: {
        type: 'problem',
        docs: { description: 'Glass/glow/float legacy classes are deleted; use flat token surfaces' },
        schema: [],
        messages: {
          legacy: 'Legacy class "{{value}}" was deleted from the design system. Use a flat token surface (var(--surface), var(--ds-elevation-*)) — see docs/design-system.md.',
        },
      },
      create(context) {
        const legacy = new RegExp(`\\b(?:${DS_LEGACY_CLASSES.join('|')})\\b|\\bbackdrop-blur(?:-\\w+|-\\[[^\\]]+\\])?`);
        return {
          JSXAttribute(node) {
            if (node.name?.name !== 'className') return;
            for (const value of stringValues(node.value)) {
              const hit = value.match(legacy);
              if (hit) context.report({ node, messageId: 'legacy', data: { value: hit[0] } });
            }
          },
        };
      },
    },
    'no-geometry-drift': {
      meta: {
        type: 'problem',
        docs: { description: 'Radius/type/motion come from design tokens only' },
        schema: [],
        messages: {
          geo: 'Geometry drift "{{value}}" — use tokens: rounded-[var(--radius-control|--radius-panel)], text-caption/body/body-lg/title/page, duration-100/150/200, transition-colors (never transition-all). See docs/design-system.md.',
        },
      },
      create(context) {
        const geo =
          /rounded-\[(?!var\()[\d.]+(?:px|rem)\]|text-\[\d+(?:\.\d+)?px\]|\bduration-(?:300|500|700|1000)\b|\btransition-all\b/;
        return {
          JSXAttribute(node) {
            if (node.name?.name !== 'className') return;
            for (const value of stringValues(node.value)) {
              const hit = value.match(geo);
              if (hit) context.report({ node, messageId: 'geo', data: { value: hit[0] } });
            }
          },
        };
      },
    },
    'icon-size': {
      meta: {
        type: 'problem',
        docs: { description: 'Lucide icons use the 14/16/20/24 size scale only' },
        schema: [],
        messages: {
          icon: 'Icon <{{name}}> size "{{value}}" is off-scale — 14px inline (w-3.5), 16px default (w-4), 20px emphasis (w-5), 24px empty-state only (w-6). See docs/design-system.md.',
        },
      },
      create(context) {
        const lucide = new Set();
        return {
          ImportDeclaration(node) {
            if (node.source.value !== 'lucide-react') return;
            for (const spec of node.specifiers) lucide.add(spec.local.name);
          },
          JSXOpeningElement(node) {
            if (node.name.type !== 'JSXIdentifier' || !lucide.has(node.name.name)) return;
            const cls = node.attributes.find(
              (a) => a.type === 'JSXAttribute' && a.name?.name === 'className',
            );
            if (!cls) return;
            for (const value of stringValues(cls.value)) {
              const hit = value.match(/\b[wh]-(?:7|8|9|10|11|12)\b|\b[wh]-\[\d+px\]/);
              if (hit) {
                context.report({ node, messageId: 'icon', data: { name: node.name.name, value: hit[0] } });
              }
            }
          },
        };
      },
    },
  },
};

// Enforced pages: single source in scripts/design-enforced.mjs (shared with the ratchet).

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'tmp', 'api/**/*.js'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: {
        ...globals.browser,
        ...globals.es2022,
      },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      // Allow `any` during migration — tighten over time
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    // Design system itself: raw elements live here, colors still theme-only.
    files: [DS_SHARED_GLOB],
    plugins: { 'stone-ds': stoneDsPlugin },
    rules: {
      'stone-ds/no-hardcoded-colors': 'error',
      'stone-ds/no-legacy-classes': 'error',
      'stone-ds/no-geometry-drift': 'error',
      'stone-ds/icon-size': 'error',
      // Barrel + component files export components alongside types/helpers.
      'react-refresh/only-export-components': 'off',
    },
  },
  {
    // Migrated pages: shared components only, theme colors only (Step 2.5).
    files: DS_ENFORCED_PAGES,
    plugins: { 'stone-ds': stoneDsPlugin },
    rules: {
      'stone-ds/no-raw-elements': 'error',
      'stone-ds/no-hardcoded-colors': 'error',
      'stone-ds/no-legacy-classes': 'error',
      'stone-ds/no-geometry-drift': 'error',
      'stone-ds/icon-size': 'error',
    },
  },
  {
    // Server scope (Unified Slice H): Node globals, no React rules.
    // Errors fail CI; warnings are ratcheted by --max-warnings ceilings
    // in the lint / lint:server scripts (measured baseline, only lowers).
    files: ['api/**/*.ts', 'server.ts', 'infrastructure/**/*.ts', 'packages/**/*.ts', 'types/**/*.ts'],
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.es2022,
      },
    },
    rules: {
      'react-hooks/rules-of-hooks': 'off',
      'react-hooks/exhaustive-deps': 'off',
      'react-refresh/only-export-components': 'off',
    },
  },
);
