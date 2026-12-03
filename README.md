# CodeMind — Mind maps for code

CodeMind turns source code into an interactive, **Mindomo-style mind map**, and lets you design programs as mind maps and generate the code from them. Parsing is real (Tree-sitter), conversion is deterministic (no AI required), and everything runs in the browser.

**Live site:** https://hm589158.github.io/CodeMind/

![Idea map](docs/screenshots/idea-map.png)

## What's new in version 2

| Before | After |
|---|---|
| 20 languages of uneven quality | **8 languages** with real support: HTML · CSS · JavaScript · Java · Kotlin · Python · C# · C++ |
| A "mind map" drawn as a flowchart with tiny nodes | **A new mind-map engine**: central topic, coloured tapered branches, hierarchical topic styles, smooth animation |
| 15 overlapping diagram types | 7 clear views: the mind map + flowchart, classes, calls, dependencies, sequence, pseudocode |
| 14 toolbar buttons and 13 always-open tabs | A slim top bar, a Map · Split · Code switcher, panels only when you need them |
| Node editing through a side form | **Keyboard first**: Tab for a branch, Enter for an idea, just type, drag to reorganise |
| A flat folder structure | Feature-based structure (`src/features`) on top of a framework-free engine (`src/core`) |
| No Kotlin generator | **New Kotlin code generator** and improved Kotlin analysis |

The full restructure plan is in [`docs/PLAN.md`](docs/PLAN.md).

## Features

**Mind map (Mindomo-style)**
- Four layouts: balanced (both sides), branches right, branches left, org chart.
- One colour per main branch, inherited by its sub-topics; organic tapered branches; filled main topics and underlined sub-topics.
- Double-click just below a topic for a subtopic, just beside it for a sibling (double-tap on phones).
- Shortcuts: `Tab` subtopic · `Enter` sibling · `F2` or just start typing to edit · `Space` fold · `Delete` remove · arrows to move around · `Ctrl+F` search · `Ctrl+0` fit.
- Drag a topic onto another to move it, relationship arrows, colours, shapes, icons and notes.
- Contextual toolbar for the selected topic, outline view, mini map, and a presentation mode that walks through the main branches.
- Type a topic as code — `if x > 3`, `for i from 1 to 10`, `def add(a, b)` — and it becomes a real code element.

**Phones, tablets and touch**
- Touch gestures: tap to select, double-tap to edit, swipe to pan, pinch to zoom, long-press for the actions menu, long-press and drag to move a topic, double-tap the background to zoom in.
- Phone layout: bottom navigation, panels and dialogs as bottom sheets, compact map toolbars, larger touch targets, safe-area support for notched screens, no zoom-on-focus on iOS.
- Installable as an app (PWA) with home-screen icons for iOS and Android; right-click menus with a mouse.

![CodeMind on a phone: map, actions sheet, outline sheet and page menu](docs/screenshots/phone.png)

**Code ⇄ map**
- Tree-sitter analysis of all 8 languages with five levels of detail; every topic is linked to its line of code.
- Two-way sync: editing the map becomes a precise text patch on the code, previewed as a diff.
- Deterministic generation in all eight languages: Python, JavaScript, Java, Kotlin, C# and C++ (with a test file), plus **HTML and CSS** — an idea map becomes a web page with its stylesheet, a program becomes a page that runs it, and element/rule maps become markup and styles. Translation between languages, including their idioms (string interpolation, list methods, lambdas, interfaces).
- One clear **language picker**: in the top bar (language of the open file, or the language to generate an idea map in), in the code header, in the generation dialog and when creating a code project.
- Live, sandboxed **preview** of HTML pages (with the project's CSS and JavaScript inlined).
- **Run** in the browser: Python and JavaScript directly, Java, Kotlin, C# and C++ translated to JavaScript; idea maps run the program they describe; step-by-step tracing; programs that read input ask for it.
- Add code anywhere on a code map: Tab, Enter or just type — the box shows what the text becomes.
- **Topic cards**: a function's card changes its name, parameters (and every call), types and return type in the original code; conditions, loops, values and statements have their own cards.
- **HTML + CSS + JavaScript together**: an element's card shows its attributes, the CSS rules that style it (editable, with a colour picker, new rules and classes) and the JavaScript that uses it (new event handlers from templates); stylesheets and scripts are created and linked automatically.

| | |
|---|---|
| ![Function card: parameters, return type and calls change in the code](docs/screenshots/function-card.png) | ![Element card in dark mode: the CSS rules that style a button](docs/screenshots/element-card-dark.png) |

**Projects and templates**
- Ready-made idea maps (brainstorm, project plan, study notes, SWOT, app architecture) and program maps that generate code.
- Import/export: XMind, FreeMind, OPML, Markdown, Mermaid, JSON, ZIP, GitHub, PNG/JPG/SVG/PDF.
- English interface by default (Arabic RTL available as an option), light and dark themes, responsive, works offline (PWA).
- Fast and accessible: 113 KB first download, first paint in 1.3 s on a slow phone, zero issues in an accessibility audit of every screen in both themes.

| | |
|---|---|
| ![Code and map side by side](docs/screenshots/code-map.png) | ![Org chart in dark mode](docs/screenshots/org-chart-dark.png) |
| ![Templates](docs/screenshots/templates.png) | ![Landing page](docs/screenshots/landing.png) |

## Getting started

Requirements: Node.js 20+ (and PostgreSQL 13+ only for the optional server).

```bash
npm install
npm run dev        # http://localhost:5173 — fully functional without a server
```

Optional server (accounts, cloud projects, sharing, AI assistant):

```bash
cd server && npm install
cp ../.env.example ../.env     # set JWT_SECRET and KEY_ENCRYPTION_KEY
export $(grep -v '^#' ../.env | xargs)
npm run migrate && npm start   # http://localhost:8787
```

Or with Docker: `docker compose up --build`, then open `http://localhost:8787`.

### Deployment

Every push to `main` builds the static site and publishes it to GitHub Pages (`.github/workflows/deploy-pages.yml`). The app uses hash routes and relative paths, so it works under the `/CodeMind/` sub-path; features that need the server (accounts, cloud, AI) show as unavailable there.

## Tests

```bash
npm test               # 153 tests: analysis of all 8 languages, generation with real compile/run, round trips, sync, map layout, formats, performance
npm run build && npm run preview &
npm run test:e2e       # browser: 39 desktop steps + 29 phone/touch steps + 29 smoothness checks on a slow phone + accessibility audit of 28 screens
npm run test:server    # server integration tests (requires TEST_DATABASE_URL)
```

Real compilers are used when available: `python3`, `node`, `javac`, `g++`, `kotlinc`, `dotnet`. When one is missing, the generated code is syntax-checked with Tree-sitter instead.

## Project structure

```
src/
  main.tsx
  app/App.tsx              routing
  core/                    conversion engine (plain TypeScript, runs in Node and in a Web Worker)
    languages/             one file per language (python, javascript, java, kotlin, csharp, cpp, html, css) + registry
    analyze.ts parser.ts   code → intermediate representation (IR) via Tree-sitter
    codegen.ts idioms.ts   IR → code in six languages, language idioms, completeness checks + tests
    sync.ts                map edits → precise text patches
    diagrams.ts            IR → mind map and the other diagrams
    formats.ts explain.ts lint.ts labels.ts types.ts
  engine/                  analysis Web Worker + RPC client
  runtime/                 sandboxed runner + tracing
  state/                   store (Zustand) · actions · storage (IndexedDB)
  features/
    mindmap/               ★ mind-map engine: layout · theme · MindMap · NodeToolbar · Outline · MapPreview
    diagrams/              other diagrams (React Flow + ELK + Mermaid)
    workspace/             workspace: top bar, panels, output console
    editor/                CodeMirror 6 editor
    io/                    import, export, code generation, diff preview
    projects/ pages/       projects, templates and pages
    landing/ learn/ assistant/ canvas/
  shared/                  i18n · api · kinds (topic icons and colours) · ui
server/                    Express + PostgreSQL
tests/ e2e/                Vitest + Playwright
docs/                      plan, status, user guide, test report, screenshots
```

## Documentation

- [Restructure plan](docs/PLAN.md)
- [Feature status](docs/STATUS.md)
- [User guide](docs/USER_GUIDE.md)
- [Test report](docs/TEST_REPORT.md)
- [Usability test report](docs/USABILITY_REPORT.md)
- [Polish plan](docs/POLISH_PLAN.md) and [polish report](docs/POLISH_REPORT.md)
- [Changelog](CHANGELOG.md)

## License

CodeMind is [source-available](LICENSE). You can use it, modify it, and share
copies for free with the license and copyright notice intact. Selling copies,
including CodeMind in a paid offering, or charging for hosted access requires
the copyright holder’s written permission. You can use CodeMind in your
business and sell your own work created with it, subject to the license terms.

Versions previously released under the MIT License remain available under
their original terms.
