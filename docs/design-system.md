# Stone AIO Design System

One platform, one geometry. Every page plugs content into `PageFrame` and
builds UI only from `src/components/shared`. This doc is the rulebook;
lint enforces it (see Enforcement). Tokens live in `src/index.css`.

## Components

| Need | Use | Never |
|---|---|---|
| Action | `Button` (`md` page, `sm` dense toolbars/rows, `xs` inline row actions) | raw `<button>`, `.btn-*` classes on new pages |
| Page menu | `Menu` (View / Filter and sort / Data / Setup groups) | hand-rolled dropdown |
| Value/action dropdown | `Dropdown` | `<select>` styled as a menu |
| Form select | `SelectField` | raw `<select>` |
| Text/search/checkbox/radio | `TextField`, `SearchInput`, `Checkbox`, `Radio`, `Switch` | raw `<input>` |
| View switch | `Tabs` (frame) or `SegmentedControl` (in-page) | button rows with ad-hoc active states |
| Count/state pill | `Badge` (tones), `Status` (dot + label) | `.badge-*` classes, colored spans |
| User tag | `Tag` (deterministic palette, same tag = same color) | `Badge` with a picked color |
| Person/company | `Avatar` (image → initials fallback) | initial-letter divs |
| Metric | `StatCard` (label/value/change/hint) | MetricCard (deleted) |
| List | `DataTable` + `Pagination` | raw `<table>`, hand-rolled pager |
| Overlay | `SidePanel` (default), `Modal`, `ConfirmDialog` | fixed divs with own z-index |
| Hint text | `Tooltip` (supplementary only, never a control's only label) | `title=` on icon buttons as the label |
| Empty/loading | `EmptyState`, `LoadingState`, `SkeletonRows`, `Spinner` | empty-state cards with onboarding copy |

Buttons: one neutral solid fill, no border, every variant, every theme
(Jack 2026-12-23). Hierarchy = placement, label, font weight. No
one-button-different-color, including danger.

## Tokens

- **Type**: caption 12 / body 13 / body-lg 14 / title 18 / page 22.
  `text-display` 28 is customer-public/landing headlines only.
- **Radius**: `--radius-control` 8, `--radius-panel` 12,
  `--radius-checkbox` 4, full for pills/avatars. No arbitrary
  `rounded-[Npx]`.
- **Control height**: `--ds-control-h` 32 / `-sm` 28 / `-xs` 24 desktop;
  40 / 36 / 32 on phones (≤767px). Top bar 52 / 56.
- **Border**: `--ds-border-width` 1px; `--ds-border` (default),
  `--ds-border-strong` (cards that must read on the backdrop). Buttons
  are borderless by rule.
- **Elevation**: `--ds-elevation-0` flat (default for cards),
  `-1` card, `-2` interactive/hover + tooltip, `-3` overlay
  (menu/modal/panel/toast). Nothing else casts a shadow.
- **Color**: theme variables only (`--bg`, `--surface`, `--text-main`,
  `--ds-success/warning/danger/info`, …). No palette classes
  (`bg-red-500`, `text-white`), no hex/rgb in class or style.
- **Themes**: Graphite Silver dark/light + Inbox Dark. Only these three.

## Icon rules

Lucide only. Sizes: 14px inline (`w-3.5`), 16px default (`w-4`), 20px
emphasis/nav (`w-5`), 24px empty-state only (`w-6`). Nothing larger, no
arbitrary px. Stroke width default (2); `aria-hidden` when a text label
sits beside it, `aria-label` on the control when it stands alone. No
emoji or glyph characters (▲, ★) as icons.

## Motion rules

- Durations: `--ds-motion-fast` 100ms (hover/color), `-base` 150ms
  (fade/scale in), `-slow` 200ms (drawer/toast/page fade). Nothing
  slower in app chrome; loading shimmer/pulse are the only loops.
- Transition named properties (`transition-colors`,
  `transition-[width]`), never `transition-all`.
- No float, ambient, breathing, glow, glass, dot-grid, hover-lift, or
  staggered-children decoration. Those classes are deleted; naming one
  is a lint error.
- `prefers-reduced-motion` is honored globally in `index.css`; do not
  add per-component overrides.

## Enforcement

- `scripts/design-enforced.mjs` is the **single source** for the
  enforced-page list and legacy class list, imported by both
  `eslint.config.js` and `scripts/design-lint-ratchet.mjs`. (At
  `f8d4efb` the two lists had drifted: 38 vs 33 pages.)
- ESLint errors on enforced pages + `src/components/shared`:
  `stone-ds/no-raw-elements`, `no-hardcoded-colors`,
  `no-legacy-classes` (glass/glow/float + `backdrop-blur`),
  `no-geometry-drift` (arbitrary radius/font-size, `duration-300+`,
  `transition-all`), `icon-size`.
- `npm run lint:design` (CI) ratchets the unmigrated rest of `src/` in
  four categories — raw elements, hard-coded colors, geometry, legacy —
  each may only go down. `--write` lowers the baseline and refuses to
  raise any category; `--json` prints per-file counts for migration
  planning.
- Migrating a page: rebuild it on shared primitives, confirm
  `npx eslint <page>` is clean, add it to `DS_ENFORCED_PAGES`, run
  `npm run lint:design -- --write`.
