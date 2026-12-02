# Polish report

What the [polish plan](POLISH_PLAN.md) set out to do, and what was measured before and after. All measurements were taken in a real browser (Chromium via Playwright) against the production build.

## Results

| Target | Before | After | |
|---|---|---|---|
| First-load JavaScript (main script, gzipped) | 424 KB (1,233 KB raw) | **113 KB** (334 KB raw) | ✅ ≤ 250 KB |
| First paint, slow phone (Pixel 7, slow 4G, 4× slower CPU) | 2.9 s | **1.3 s** | ✅ ≤ 1.8 s |
| First paint, desktop | 0.19 s | **0.14 s** | |
| Screens with serious accessibility issues (axe-core, 28 screens, light + dark) | 23 | **0** — and no issues of any severity | ✅ 0 |
| Unused imports and variables | 21 | **0**, and the compiler now rejects new ones | ✅ |
| `MindMap.tsx` | 854 lines | **801** (topic editor and mini map in their own files) | |
| Blank page after an unexpected error | yes | **error screen** with Reload / My projects | ✅ |
| Automatic checks on GitHub | deployment only | **Checks workflow**: type check, tests and build on every push | ✅ |

## What changed

**Speed** — the code editor is downloaded after the home page appears (its code is shown as text meanwhile); each editor language is loaded only when a file of that language is opened; the ZIP library only when a ZIP is read or written.

**Accessibility**
- Colour: the muted, success, warning and danger colours reach WCAG AA contrast in both themes; mind-map topics choose black or white text for their colour, and the blue, red, purple and pink branches are a little deeper so white text reads well; the code editor's colours (line numbers, comments, keywords, strings) and the highlight of the selected topic's line are adjusted in both themes.
- Structure: every dialog is named by its title; pages have a `main` landmark and headings in order; the workspace has a heading with the project name.
- Names: buttons whose name hid their visible text (the detail level, the topic and element cards) include it; status dots have a role.
- Keyboard: read-only code views (the generation dialog) can be reached and scrolled with the keyboard.
- Motion: animations and transitions stop when the system asks to reduce motion (already supported, verified).

**Reliability** — an error screen instead of a blank page; after a new version is published, an open tab whose screen files changed reloads itself once. Text being typed in the add box is no longer lost when the code is re-analysed at the same moment (found while running the browser suites).

**Maintainability** — no dead code, stricter compiler settings, smaller components, an accessibility test in the browser suite (`npm run test:a11y`, part of `npm run test:e2e`), a Checks workflow on GitHub, a [changelog](../CHANGELOG.md).

**Documentation** — new screenshots of the topic card, the element card (dark mode) and the phone card in the README.

## How to check it again
```bash
npm test                      # unit tests
npm run build && npm run preview &
npm run test:e2e              # desktop + phone browser steps + accessibility audit (light and dark)
```
