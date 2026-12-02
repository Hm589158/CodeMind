# Test report (version 2)

Environment: Linux, Node 22, Python 3, javac, g++, Chromium (Playwright). `kotlinc` and `dotnet` are not available, so generated Kotlin and C# code is syntax-checked with the Tree-sitter grammars instead of being compiled.

## Unit and integration tests — `npm test`
**93 / 93 passing** across 9 files:

| File | What it covers |
|---|---|
| `analyze.test.ts` | Samples in all 8 languages parse without errors; semantics (parameters, types, relations); error reporting; incremental parsing; language detection |
| `codegen.test.ts` | A complete program generated in six languages, compiled/run and checked against expected output and generated tests (Python, JS, Java, C++); completeness checks |
| `roundtrip.test.ts` | Code → map → code in the same language; translation between languages that is run (Python→JS/Java, JS→C++, Java→Python, C++→JS, Kotlin→Python); every sample translated into every target language as valid code (36 combinations) |
| `sync.test.ts` | Map edits become syntactically valid code patches in Python, JS, Java, C++, C#, Kotlin |
| `mindmap.test.ts` | No overlapping topics in all four layouts, branches on both sides, colour inheritance, valid branch paths, performance with 2,461 topics |
| `formats.test.ts` | OPML, FreeMind, Markdown, XMind and Mermaid round trips; the map stays convertible to code |
| `web.test.ts` | HTML and CSS: round trips of the samples, idea map → page + stylesheet, program → page whose script prints the same output, typed web topics (and prose never mistaken for CSS), live-sync snippets, the sandboxed preview builder |
| `templates.test.ts` | Program templates generate working code |
| `perf.test.ts` | A ~12,000-line file, incremental re-analysis, editing and regenerating 1,000 functions |

## Browser acceptance tests — `npm run test:e2e`
**Desktop: 27 / 27 passing** (`e2e/acceptance.mjs`):
landing page with a live map · demo translated to Kotlin · code → map · topic ↔ line linking · live sync · running JavaScript · flowchart view · opening an idea template · Tab/Enter/typing · text becoming a code element · undo · drag and drop · org-chart layout · outline view · presentation mode · Kotlin generation · map → HTML page + CSS with live preview · "Map from code" asks for the language (HTML project with preview) · language picker renames main.py → main.js · PNG export (valid PNG file) · Esc cancels a new topic · no dead "Code" export in idea maps · English as the default language · dark mode and optional Arabic RTL · sign-up explains that accounts need the server · dashboard · no page errors.

**Phone and touch: 23 / 23 passing** (`e2e/touch.mjs`, iPhone 13 emulation with real touch events):
tip for touch users · bottom navigation · tap selects · compact toolbar · double-tap edits · 16px editor (no iOS zoom) · swipe on a topic pans · long-press opens the actions sheet · adding a subtopic from the sheet · typing a topic · long-press + drag moves a topic · pinch zoom · double-tap zoom · outline as a bottom sheet · backdrop closes it · map bar fits the screen · page header fits the screen · every main page fits an iPhone SE screen · no page errors.

See also the [usability test report](USABILITY_REPORT.md) for the exploratory testing and the problems it found.

## Not run here
- `npm run test:server` and `e2e/fullstack.py` need PostgreSQL and Playwright for Python, which are not available in this environment. The selectors in `fullstack.py` were updated for the new English interface.
