# Feature status (version 2)

✅ complete and tested · 🟡 works with limitations · ❌ not available

## Languages
| Language | Analysis (Tree-sitter) | Deterministic generation | Run in the browser |
|---|---|---|---|
| Python | ✅ full | ✅ (compiled and run in tests) | ✅ Pyodide (needs internet the first time) |
| JavaScript | ✅ full | ✅ (run in tests) | ✅ |
| Java | ✅ full | ✅ (compiled with javac and run) | ❌ |
| Kotlin | ✅ full (primary and secondary constructors, expression bodies, ranges, `when`) | ✅ new (🟡 syntax-checked; compiled when kotlinc is available) | ❌ |
| C# | ✅ full | ✅ (🟡 syntax-checked; compiled when dotnet is available) | ❌ |
| C++ | ✅ full | ✅ (compiled with g++ and run) | ❌ |
| HTML | ✅ element structure | — | — |
| CSS | ✅ rules and selectors | — | — |

Removed: TypeScript, C, Go, Rust, PHP, Ruby, Swift, Dart, Bash, R, MATLAB, SQL.

## Mind map
- ✅ New custom engine (HTML + SVG) instead of React Flow: central topic, coloured tapered branches, hierarchical sizes.
- ✅ Layouts: balanced, right, left, org chart — with no overlapping topics (tested).
- ✅ Keyboard: Tab, Enter, F2/type-to-edit, Space, Delete, arrows, Ctrl+C/V/D, Ctrl+F, Ctrl+0, Ctrl ±.
- ✅ Drag to reparent, relationship arrows, colours, shapes, icons, notes, folding with counters.
- ✅ Contextual toolbar, outline view, mini map, search, full-screen presentation.
- ✅ Wheel and touch zoom/pan (two-finger pinch), smooth animation on changes.
- ✅ Off-screen culling for large maps (300+ topics); 2,400 topics are laid out in milliseconds.
- 🟡 Undo groups "create a topic + name it" into one step in idea maps; in code maps every edit is its own step.

## Phones, tablets and touch
- ✅ Gestures: tap selects, double-tap edits, swipe pans, pinch zooms, long-press opens the actions menu, long-press + drag moves a topic, double-tap on the background zooms in.
- ✅ Right-click actions menu with a mouse; the same menu is a bottom sheet on phones.
- ✅ Phone layout: bottom navigation, panels and dialogs as bottom sheets, compact toolbars, collapsible page menu.
- ✅ 40px touch targets, enlarged fold buttons and split handles on touch screens, 16px fields (no iOS zoom on focus), safe-area insets, `dvh` sizing.
- ✅ PWA install with PNG icons (iOS home screen and Android maskable icon).

## Other views
- ✅ Flowchart, classes, calls, dependencies (React Flow + ELK), sequence (Mermaid), pseudocode.

## Workspace
- ✅ Slim top bar, Map/Split/Code switcher, side panels on demand, output console shown when running.
- ✅ English interface by default, optional Arabic (RTL); light and dark themes; responsive.

## Server and collaboration
- 🟡 Accounts, cloud projects, sharing and the AI assistant need the server (PostgreSQL) — unchanged in this version.
- ❌ Real-time collaboration is not implemented.
- ❌ Running Java, Kotlin, C# and C++ needs a server-side runner container.
