# Polish plan

The features are in place; this plan makes CodeMind feel finished: fast to open, usable by everyone, consistent in every theme and on every screen, and easy to maintain. Every phase has a measurable target and is checked by an automated test, so the result does not drift back.

## Baseline (measured before polishing)

| Area | Measurement | Tool |
|---|---|---|
| First load | 1.23 MB main script (424 KB gzipped), 472 KB of JavaScript transferred before the home page shows | `vite build`, source maps, Playwright |
| Phone start | First paint after **2.9 s** on a slow 4G phone (Pixel 7, 4× slower CPU) | Playwright + Chrome DevTools Protocol |
| What is in the first load | The code editor with every language pack (CodeMirror ≈ 1 MB of source), the ZIP library, the whole app | source-map breakdown |
| Accessibility | Serious issues on **23 of 28** screens (light + dark): colour contrast (up to 134 elements in a dark dialog), dialogs without a name, no `main` landmark, buttons whose visible text differs from their accessible name, a scrollable area keyboard users cannot reach, a prohibited ARIA attribute on the help page | axe-core in a real browser |
| Code health | 21 unused imports/variables; `noUnusedLocals` off; `MindMap.tsx` 854 lines | `tsc --noUnusedLocals` |
| Delivery | Pushes to `main` no longer start the Pages deployment by themselves; no automatic test run on GitHub | GitHub Actions |

## Phases and targets

### 1. Code health
- Remove dead code and turn on `noUnusedLocals` / `noUnusedParameters`, so it cannot come back.
- Move self-contained parts out of `MindMap.tsx` (topic editor, mini map) into their own files.
- **Target:** zero unused code reported by the compiler; `MindMap.tsx` under 750 lines.

### 2. Speed
- Load each code-editor language only when a file of that language is opened.
- Load the ZIP library only when exporting or importing a ZIP.
- Show the landing page before the demo editor is ready (the editor follows a moment later).
- **Target:** first-load JavaScript **≤ 250 KB gzipped**; first paint **≤ 1.8 s** on the slow-phone profile.

### 3. Accessibility
- Colour tokens that reach WCAG AA contrast (4.5:1 for text) in light and dark themes, including muted text, chips, tab labels and coloured badges.
- Names for every dialog, a `main` landmark and headings in order on every page, visible text that matches each button's accessible name, keyboard access to every scrollable area, valid ARIA everywhere.
- Respect "reduce motion" in the operating system.
- **Target:** **zero serious or critical axe issues on all 28 screens**, checked by `e2e/a11y.mjs`.

### 4. Look and feel
- Review every card, dialog and panel in dark mode and on the smallest phone; same spacing, radii, typography and button sizes everywhere.
- Clear loading, empty and error states (an error screen that offers to reload instead of a blank page).
- **Target:** the screenshots of every screen in both themes are consistent; no blank screen after an unexpected error.

### 5. Delivery
- A GitHub Actions workflow that runs the type check, the unit tests and the build on every push and pull request.
- The Pages deployment starts for every push to `main` (with the manual start kept as a fallback).
- **Target:** every push shows a green or red check on GitHub.

### 6. Documentation
- Fresh screenshots, including the topic cards and the HTML + CSS + JS card, on desktop and phone.
- A changelog of what changed in each round.

## How it is checked
`npm test` (unit), `npm run test:e2e` (desktop + phone browser steps), `node e2e/a11y.mjs` (accessibility, light and dark), the performance script and the build size — before and after, recorded in the [polish report](POLISH_REPORT.md).
