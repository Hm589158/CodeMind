# Test report (version 2)

Environment: Linux, Node 22, Python 3, javac, g++, .NET 8 SDK, Chromium (Playwright). `kotlinc` is not available, so generated Kotlin is syntax-checked with the Tree-sitter grammar instead of being compiled. The same tests run on GitHub (Checks workflow) on every push.

## Unit and integration tests — `npm test`
**155 / 155 passing** across 12 files:

| File | What it covers |
|---|---|
| `analyze.test.ts` | Samples in all 8 languages parse without errors; semantics (parameters, types, relations); error reporting; incremental parsing; language detection |
| `codegen.test.ts` | A complete program generated in six languages, compiled/run and checked against expected output and generated tests (Python, JS, Java, C++); completeness checks |
| `roundtrip.test.ts` | Code → map → code in the same language; translation between languages that is run (Python→JS/Java, JS→C++, Java→Python, C++→JS, Kotlin→Python); every sample translated into every target language as valid code (36 combinations) |
| `sync.test.ts` | Map edits become syntactically valid code patches in Python, JS, Java, C++, C#, Kotlin; code added after a statement (Python, JavaScript, HTML) runs; a function's parameters, return type and name changed in all six languages; every call updated when a parameter is added or removed |
| `mindmap.test.ts` | No overlapping topics in all four layouts, branches on both sides, colour inheritance, valid branch paths, performance with 2,461 topics |
| `formats.test.ts` | OPML, FreeMind, Markdown, XMind and Mermaid round trips; the map stays convertible to code |
| `web.test.ts` | HTML and CSS: round trips of the samples, idea map → page + stylesheet, program → page whose script prints the same output, typed web topics (and prose never mistaken for CSS), live-sync snippets, editing elements, attributes and CSS rules from the map, labels showing every attribute, the sandboxed preview builder |
| `idioms.test.ts` | Language idioms in translation: modern JavaScript (template literals, private fields, getters, arrow functions) and typical Java (interfaces, generic lists, `String.format`, `StringBuilder`) translated and run with the same output; untranslated lines reported; the bundled Java, Kotlin, C# and C++ examples run as JavaScript with the same output as the real compilers; integer division; every bundled example translated into C#, Java and C++ is compiled and run with the real compilers and compared with the original program's output (11 language pairs) |
| `weblinks.test.ts` | HTML ⇄ CSS ⇄ JavaScript: rules that apply to an element (classes, ids, tags, `@media`), editing/adding rules, JavaScript that uses an element, event handlers, ids, classes, `<link>`/`<script>` added to the page |
| `addOptions.test.ts` | The add panel: in every place of a sample in each of the six programming languages (file, class, function, loop, if, try, switch), every option it offers is added — inside the block and right after a statement — and must give valid code (Python's own parser and Node for Python and JavaScript); every HTML and CSS pick in `<head>`, `<body>`, lists, forms, tables, paragraphs and rules |
| `templates.test.ts` | Program templates generate working code |
| `perf.test.ts` | A ~12,000-line file, incremental re-analysis, editing and regenerating 1,000 functions |

## Browser acceptance tests — `npm run test:e2e`
**Desktop: 39 / 39 passing** (`e2e/acceptance.mjs`):
landing page with a live map · demo translated to Kotlin · code → map · topic ↔ line linking · live sync · running JavaScript · flowchart view · opening an idea template · Tab/Enter/typing · text becoming a code element · undo · drag and drop · org-chart layout · outline view · presentation mode · Kotlin generation · map → HTML page + CSS with live preview · "Map from code" asks for the language (HTML project with preview) · language picker renames main.py → main.js · PNG export (valid PNG file) · Esc cancels a new topic · no dead "Code" export in idea maps · English as the default language · dark mode and optional Arabic RTL · sign-up explains that accounts need the server · dashboard · Tab works at once on a new idea map · editing an HTML element topic keeps its markup · a program reading input asks for it · double-click below/beside a topic adds a subtopic/sibling · Run on an idea map · code added after a statement with Tab and by just typing · Java runs in the browser · HTML attributes card · the function card (parameters, calls, name) · the element card linking HTML, CSS and JavaScript (checked in the live preview) · an HTML developer's session (page skeleton, elements and list items from the map, escaped text, a form submit handler in the preview) · no page errors.

**Phone and touch: 32 / 32 passing** (`e2e/touch.mjs`, iPhone 13 emulation with real touch events):
tip for touch users · bottom navigation · tap selects · compact toolbar · double-tap edits · 16px editor (no iOS zoom) · swipe on a topic pans · long-press opens the actions sheet · adding a subtopic from the sheet · typing a topic · a new topic is shown without pushing its parent off screen · long-press + drag moves a topic · pinch zoom · double-tap zoom · outline as a bottom sheet · backdrop closes it · map bar fits the screen · the code-map add panel is fully on screen · adding code under a statement on a phone · the tree layout (topics indented below the root, + right adds a subtopic, + below a sibling) · page header fits the screen · every main page fits an iPhone SE screen · on an iPhone SE the topic toolbar, the language menu and every tab of the element card stay on screen · no page errors.

**Smooth control on a phone: 29 / 29 passing at 2.6; 27–28 / 29 at 2.7** — the frame-time checks (95% of frames within 50 ms) measure p95 67 ms on the test machine now, and the same result for the 2.6 build on the same machine, so the machine is slower, not the map (`e2e/smooth.mjs`, iPhone 13 emulation, real touch events, CPU 4× slower, a 241-topic map):
pan follows the finger to ±3 px, also when the swipe starts on a topic's text, with 95% of frames within 50 ms (17–50 ms measured, depending on the machine) and no task blocking 200 ms · the page itself never scrolls or zooms · a shaky tap still selects and does not move the map, in about 60 ms · pinch zooms by exactly the finger spread and keeps the spot between the fingers under them (0 px off) at 30 fps, and back out · long-press lifts a topic, the dragged topic follows the finger (3 px), the map stays still, no text gets selected · + handles below and beside a topic and double-tap beside it add subtopics and siblings · the code-map add list offers only what fits (Python), opens without the keyboard, the picked kind becomes what + adds, the arrow opens the list again · no page errors.

See also the [usability test report](USABILITY_REPORT.md) for the exploratory testing and the problems it found.

## Not run here
- `npm run test:server` and `e2e/fullstack.py` need PostgreSQL and Playwright for Python, which are not available in this environment. The selectors in `fullstack.py` were updated for the new English interface.
