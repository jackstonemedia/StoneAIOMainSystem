import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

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
  },
};

// Pages migrated onto the design system. Add each Step 3 area here as it lands.
const DS_ENFORCED_PAGES = [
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
  'src/pages/conversations/ConversationsLayout.tsx',
  'src/pages/conversations/components/UnifiedInbox.tsx',
  'src/pages/conversations/components/InboxContextPanel.tsx',
  'src/pages/conversations/components/NewEmailConversationModal.tsx',
  'src/pages/conversations/components/inboxShared.tsx',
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
  // OpportunitiesPage not enforced yet: grouped drag-and-drop list table
  // is a raw <table> by necessity; stage colors are user data.
];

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
    // Enterprise global signals: native browser dialogs are banned in the
    // product. Use useDialog() (confirm/prompt/alert) or useToast() from
    // src/components/shared/feedback. Tests may stub/inspect globals.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/**/*.test.{ts,tsx}', 'src/test/**'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'alert', message: 'Use useToast() or useDialog().alert() from src/components/shared/feedback instead of native alert().' },
        { name: 'confirm', message: 'Use useDialog().confirm() from src/components/shared/feedback instead of native confirm().' },
        { name: 'prompt', message: 'Use useDialog().prompt() from src/components/shared/feedback instead of native prompt().' },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'window', property: 'alert', message: 'Use useToast() or useDialog().alert() from src/components/shared/feedback instead of window.alert().' },
        { object: 'window', property: 'confirm', message: 'Use useDialog().confirm() from src/components/shared/feedback instead of window.confirm().' },
        { object: 'window', property: 'prompt', message: 'Use useDialog().prompt() from src/components/shared/feedback instead of window.prompt().' },
      ],
    },
  },
  {
    // Design system itself: raw elements live here, colors still theme-only.
    files: ['src/components/shared/**/*.{ts,tsx}'],
    plugins: { 'stone-ds': stoneDsPlugin },
    rules: {
      'stone-ds/no-hardcoded-colors': 'error',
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
