# Stone AIO — Enterprise Color Exploration (mockup only)

Date: 2026-12-30 · Base: `main` @ `f8d4efb` · Branch: `agent/enterprise-color-exploration`
Status: **MOCKUP ONLY — no merge, no deploy, no token changes in the app. Jack picks a direction before any rollout.**
Mockup source: `docs/color-exploration/mockup.html` on the branch (one file, `?p=<palette>`; identical Inbox + Contacts + Dashboard, identical data, only tokens change).
Screenshots: `screenshots-color/` (11 × 1600×1000 PNG: 3 current themes + 4 directions × light/dark).

---

## 1. Audit of current palettes (measured from `src/index.css` @ f8d4efb)

Only 3 themes exist (Jack, 2026-12-18): Graphite Silver Dark (`:root`/`.theme-graphite-dark`, lines 81–107), Inbox Dark (`.theme-inbox-dark`, 110–165), Graphite Silver Light (`.theme-graphite-light`, 169–195). Contrast = WCAG 2.x relative-luminance ratio, computed from the hex tokens.

### 1a. Current hex tokens

| Token | Graphite Dark | Inbox Dark | Graphite Light |
|---|---|---|---|
| --bg | #191B1F | #1B1D22 | #F1F2F4 |
| --surface | #22252A | #16191D | #FFFFFF |
| --surface-hover | #2C3037 | #2C3036 | #ECEEF1 |
| --sidebar-bg | #131518 | #16191D | #E4E7EB |
| --sidebar-active | #343943 | #28364D | #D5D9DF |
| --border | #383D45 | #2C3036 | #D8DCE1 |
| --text-main | #F4F5F7 | #FFFFFF | #22252A |
| --text-muted | #B4B9C2 | #CBD5E1 | #5A616C |
| --primary | #E8EAED (silver) | #28364D (navy panel) | #2B2F36 |
| --accent-blue | #7FA8C9 | #4F7FAA | #2F5E8C |
| --ds-button-bg | #2C3037 | #2C3036 | #D3D8DF |
| --ds-selected | silver 10% | blue 22% | graphite 8% |

Semantic accents are shared hues, light-mode deepened: green #22C55E/#15803D, amber #F59E0B/#B45309, red #EF4444/#DC2626, purple #8B5CF6/#7C3AED, teal #14B8A6/#0D9488, orange #F97316/#C2410C.

### 1b. Measured contrast / hierarchy

| Pair | Graphite Dark | Inbox Dark | Graphite Light | Reading |
|---|---|---|---|---|
| text / bg | 15.81 | 16.86 | 13.72 | Excellent (AAA) |
| text / surface | 14.09 | 17.63 | 15.37 | Excellent |
| muted / bg | 8.75 | 11.36 | 5.58 | Passes AA everywhere; Inbox muted is nearly primary-bright |
| muted / surface | 7.80 | 11.88 | 6.25 | Inbox: muted ≈ text → weak hierarchy |
| accent-blue / surface | 6.11 | **4.16** | 6.77 | Inbox accent fails AA for normal text (needs 4.5) |
| on-primary / primary | 14.31 | 12.17 | 13.44 | Button labels fine |
| **primary / bg** | 14.31 | **1.39** | 12.00 | Inbox primary is a panel color, not an action color — primary buttons barely separate from bg |
| sidebar text / sidebar | 15.74 | 17.63 | 10.83 | Fine |
| sidebar muted / sidebar | 7.02 | 11.88 | 5.37 | Inbox sidebar muted = full brightness |
| sidebar-active-text / active | ~11 (white) | **2.87** (#4F7FAA on #28364D) | ~11 | **Inbox active nav label fails AA** |
| surface / bg (separation) | 1.12 | **1.05, inverted** (surface #16191D darker than bg #1B1D22) | 1.12 | Cards read by border, not fill |
| sidebar / bg (separation) | 1.06 | 1.05 | 1.11 | Chrome barely separates from work area |
| border / bg | 1.58 | 1.27 | 1.23 | Borders carry all structure; light borders very faint |
| button-bg / bg | 1.30 | 1.27 | 1.15 (vs sidebar topbar) | Solid buttons are subtle by design (Jack 2026-12-23) |

### 1c. Findings (what actually feels non-enterprise)

1. **Text contrast is not the problem** — it is AAA-level in all three themes. The flat/"AI slop" feel comes from **surface separation of only 1.05–1.12:1**: bg, surface, sidebar, and buttons are near-identical fills, so hierarchy depends entirely on 1.23–1.58:1 borders.
2. **Inbox Dark is structurally inverted**: surface (#16191D) is *darker* than bg (#1B1D22), sidebar = surface exactly, primary (#28364D) separates from bg by only 1.39:1, its accent fails AA on surface (4.16), and its active-nav text fails badly (2.87). It is also the screenshot default, so it is the face of the product.
3. **Muted text in Inbox Dark (11.36–11.88:1) is almost as bright as main text** — timestamps, previews, and sidebar labels compete with names/headings. Graphite themes have a healthier muted step (5.4–8.8).
4. **No single accent discipline**: 7 accent hues are defined per theme; in `.tsx` only accent-blue (20 uses), accent-green (22), accent-red (1) appear via tokens, while **398 hardcoded hex values** live in components (top: #fc5f35 ×20, #1ebd66 ×20, #52677D ×19, #ffa211 ×15, brand blues) — much of the perceived color chaos bypasses tokens entirely. Any palette rollout must pair with a hardcoded-hex sweep or it will not read as one system.
5. Semantic accents on dark surface: green 6.75, amber 7.16, orange 5.48, teal 6.18 pass AA; **red 4.09 and purple 3.63 fail AA for text** (fine for fills/icons/large). Light semantics pass (green/amber 5.02, red 4.83 on white).
6. **Tags are healthy and stay untouched** (see §3).

Current-theme screenshots (same mockup, current tokens):
![Current Graphite Dark](screenshots-color/00-current-graphite-dark.png)
![Current Inbox Dark](screenshots-color/00-current-inbox-dark.png)
![Current Graphite Light](screenshots-color/00-current-graphite-light.png)

---

## 2. Four enterprise directions

Shared rules for all four (accent restraint):
- **One accent hue per direction**, used only for: active nav indicator, selected row edge, links, focus ring, unread dot, one highlighted chart bar. Never for headings, body text, card fills, or decoration.
- Primary button is the only saturated/bright fill; secondary buttons stay neutral solid (Jack's 2026-12-23 rule preserved).
- Semantic colors (success/warning/danger) unchanged from current tokens; they are status, not brand.
- Surface ladder widened slightly (bg → surface → hover) and sidebar given a clearer step from bg, so structure reads by fill first, border second.
- Muted text targeted at ~5.3–8.3:1 (clearly secondary, still AA+), fixing Inbox Dark's flat hierarchy.
- Tag palette, alpha, and deterministic hashing **byte-identical** to today (§3).

### A · Refined Graphite — evolution, lowest risk
Keeps Jack's silver/graphite identity; fixes Inbox Dark's inversion and muted hierarchy; accent becomes a consistent steel blue.
- Dark: bg #16181C · surface #1F2228 · sidebar #111317 · border #333943 · text #F2F4F7 · muted #A8B0BC · primary #E8EAED (on #16181C) · accent #8FB4D9 · selected accent 14%
- Light: bg #EEF0F3 · surface #FFFFFF · sidebar #E2E6EB · border #D3D9E0 · text #1D2127 · muted #596270 · primary #23272F (on white) · accent #2F5E8C · selected accent 10%
![A dark](screenshots-color/A-refined-graphite-dark.png)
![A light](screenshots-color/A-refined-graphite-light.png)

### B · Deep Navy Enterprise — HubSpot-bar structure
Navy chrome anchors the app; in light mode the sidebar/topbar stay dark navy (the classic enterprise SaaS look) over a white work area. Blue primary is a real action color in both modes.
- Dark: bg #0F1622 · surface #16202F · sidebar #0B111C · border #27364D · text #EDF2F8 · muted #9FB0C4 · primary #2F6DA3 (on white) · accent #7FB0DC · selected accent 16%
- Light: bg #EEF2F7 · surface #FFFFFF · sidebar #14243A · border #D2DCE8 · text #16233A · muted #52637A · primary #1F5C99 (on white) · accent #1F5C99 · selected accent 10%
![B dark](screenshots-color/B-deep-navy-dark.png)
![B light](screenshots-color/B-deep-navy-light.png)

### C · Warm Stone — brand-forward
Warm greige/paper neutrals with a bronze accent used sparingly; the only direction that feels like "Stone" rather than generic SaaS. Watch-out: bronze accent sits near warning amber — accent must never be used for status, and warning stays #F59E0B/#B45309.
- Dark: bg #191715 · surface #22201D · sidebar #131110 · border #3A362F · text #F5F1EA · muted #B3AA9C · primary #E9E2D6 (on #1C1915) · accent #D2A24C · selected accent 15%
- Light: bg #F3F0EA · surface #FFFEFA · sidebar #E8E1D4 · border #DCD3C2 · text #26221C · muted #655D4F · primary #33302A (on white) · accent #8A5A12 · selected accent 10%
![C dark](screenshots-color/C-warm-stone-dark.png)
![C light](screenshots-color/C-warm-stone-light.png)

### D · Nordic Slate-Teal — calm, differentiated
Blue-grey slate (harmonizes with the Nordic half of the tag palette) with a muted teal primary/accent. Watch-out: teal primary vs success green — primary is deeper (#1F6F66/#17635A) and success stays bright #22C55E/#15803D, but status pills must keep text labels, not color alone.
- Dark: bg #141A1D · surface #1C2428 · sidebar #101518 · border #303E45 · text #EEF4F4 · muted #A3B5B8 · primary #1F6F66 (on white) · accent #6FC2B4 · selected accent 15%
- Light: bg #EDF2F2 · surface #FFFFFF · sidebar #DCE7E7 · border #CBD9D9 · text #1B2A2C · muted #51676A · primary #17635A (on white) · accent #17635A · selected accent 10%
![D dark](screenshots-color/D-nordic-slate-teal-dark.png)
![D light](screenshots-color/D-nordic-slate-teal-light.png)

### 2b. Proposed contrast (all AA or better for text)

| Pair | A dark | A light | B dark | B light | C dark | C light | D dark | D light |
|---|---|---|---|---|---|---|---|---|
| text / bg | 16.13 | 14.16 | 16.11 | 13.99 | 15.88 | 13.90 | 15.80 | 13.14 |
| text / surface | 14.46 | 16.17 | 14.56 | 15.72 | 14.43 | 15.67 | 14.17 | 14.85 |
| muted / bg | 8.13 | 5.40 | 8.19 | 5.45 | 7.79 | 5.71 | 8.25 | 5.31 |
| muted / surface | 7.29 | 6.17 | 7.40 | 6.13 | 7.08 | 6.44 | 7.40 | 6.00 |
| accent / surface | 7.36 | 6.77 | 7.14 | 6.89 | 6.97 | 5.86 | 7.54 | 7.07 |
| on-primary / primary | 14.75 | 14.97 | 5.47 | 6.89 | 13.60 | 13.15 | 5.96 | 7.07 |
| sidebar text / sidebar | 16.00 | 11.94 | 16.47 | 13.63 | 15.74 | 10.11 | 15.72 | 10.49 |
| sidebar muted / sidebar | 7.14 | 4.92 | 8.53 | 8.05 | 7.04 | 5.00 | 7.51 | 4.75 |
| border / bg | 1.53 | 1.25 | 1.49 | 1.23 | 1.49 | 1.31 | 1.59 | 1.28 |
| surface / bg | 1.12 | 1.14 | 1.11 | 1.12 | 1.10 | 1.13 | 1.11 | 1.13 |

Every proposed text pair ≥ 4.75:1. The two current failures (Inbox accent 4.16, Inbox active-nav 2.87) are gone in all four directions; active nav uses sidebar-text on sidebar-active with an accent edge bar, never accent-colored text on a tinted fill.

---

## 3. Tags preserved exactly (deterministic, translucent)

Unchanged in every mockup and required unchanged in any rollout:
- Palette (Pastel Dream + Nordic, deepened): `#D95D43 #D94F7A #A8740E #2E9163 #4A7CC9 #8574BA #5B7A99 #64829E #587A9B #6E8199` (`TAG_PALETTE`, `src/components/shared/panels.tsx:173`, mirrored as `--ds-tag-*` in `index.css:62-68`).
- Assignment: djb2 hash of trimmed/lowercased tag name mod 10 (`tagColorFor`) — same tag, same color, every theme, every direction. The mockup reuses the identical hash, so "Estimate/Customer/Lead/Scheduled/VIP/Follow-up" keep their current colors in all 11 screenshots.
- Fill: hue at `--ds-tag-alpha` 34% dark / 30% light (selected 46%/42%); text: hue mixed 50% toward white (dark) / 58% toward black (light).
- Measured tag text-on-composited-fill: Graphite Dark surface 5.26–5.34:1, Inbox Dark surface 5.92–6.05:1, Light white 5.93–6.58:1 — all AA, no change needed. Because fills are translucent, tags automatically harmonize with whichever direction Jack picks.

---

## 4. Recommendation & decision needed

Ranked for Jack's pick (mockup only — nothing rolls out without his choice):
1. **B · Deep Navy** if the goal is instant enterprise credibility against HubSpot/GoHighLevel — strongest chrome/work-area hierarchy, especially light mode; biggest visual change from today.
2. **A · Refined Graphite** if Jack wants to keep the current identity — fixes every measured failure with the smallest change; safest rollout.
3. **C · Warm Stone** for brand distinctiveness — memorable, but bronze/amber adjacency needs discipline.
4. **D · Nordic Slate-Teal** — calm and tag-harmonious; teal/green status adjacency is its cost.

Open questions for Jack: (1) direction A/B/C/D; (2) does the chosen direction replace all 3 themes (dark+light pair, Inbox Dark retired or re-skinned as the dark variant)?; (3) B-light's dark sidebar in light mode — yes/no if B.

Rollout sketch once picked (separate task, not done here): swap token values in the three theme blocks in `src/index.css` only → sweep the 398 hardcoded hexes in components onto tokens → before/after screenshots of Contacts/Inbox/Dashboard → design-lint ratchet. No component structure changes required.

## 5. Verification
- Tokens read directly from `src/index.css` @ `f8d4efb` in worktree `~/workspace/StoneAIO-enterprise-color` (branch `agent/enterprise-color-exploration`); no app code modified.
- Contrast ratios computed programmatically (WCAG relative luminance) from the hex values above — script output reproduced in §1b/2b.
- 11 screenshots rendered from the single mockup file with Playwright/Chromium at 1600×1000; B-light, C-dark, and current-Inbox visually inspected; identical layout/data across all, only tokens differ.
- Not verified: real-app rendering of proposed palettes (mockup is a faithful token application, not the live app) — that proof belongs to the rollout task after Jack picks.
