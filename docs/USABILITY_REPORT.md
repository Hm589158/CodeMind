# Usability test report

Exploratory testing of the whole site in a real browser (Chromium via Playwright), on desktop (1440×900, 1024×700, 700×900), tablets (iPad Pro 11, portrait and landscape) and phones (iPhone SE, iPhone 13, Pixel 7), in English and Arabic, light and dark. Every page error and console error was recorded, together with behaviour checks for each user task.

## What was tested

| Area | Scenarios |
|---|---|
| Pages and routes | Home, projects, templates, learn, assistant, guide, help, settings, sign in/up, API keys, unknown routes, missing projects, broken share links |
| Code samples | All 8 language samples: map at detail levels 1–5, all 7 views, translation into all 6 target languages |
| Idea maps | Tab/Enter/typing, Esc, empty text, deleting the central topic, undo/redo, dropping a topic onto its own child, copy/paste/duplicate, colour/icon/note, relationships, search, folding, reload persistence, renaming the project, every export format, re-importing an export |
| Code maps | Editing a condition and renaming a function from the map (diff preview), deleting and adding elements, undo, syntax errors, running and tracing, copying as an idea map |
| Robustness | Very long topics, a 2,400-line file, Back/Forward, window resizing, keyboard-only use, accessible names of all controls |
| Phones | Touch gestures, bottom sheets, every page and dialog for content wider than the screen |

## Problems found and fixed

| # | Problem | Fix |
|---|---|---|
| 1 | Translating the **C# sample** produced invalid code in every language: auto-properties `{ get; set; }` were read as an initial value | C# accessor lists are no longer treated as values |
| 2 | C# **expression-bodied methods** (`int F() => x;`) produced a stray `=> x;` statement | Expression bodies (C#, Kotlin, JS arrow functions) become a `return` |
| 3 | JavaScript → Java / C# / C++ kept `===` | `===`/`!==` become `==`/`!=` outside JavaScript |
| 4 | Python → Java / C++: lists passed to constructors (`Student("Sara", [90, 95])`) stayed as Python lists | Nested list literals are converted for typed targets |
| 5 | Python `super().method()` was copied as-is into Java / C# / C++ / Kotlin | Becomes `super.method()`, `base.method()` or `Base::method()` |
| 6 | The **sequence diagram** failed ("Parse error") for classes named like Mermaid keywords (e.g. `Rect`) | Participant ids are prefixed so they never clash with keywords |
| 7 | **Esc** on a topic that was just created left an empty "Idea" topic behind | Esc cancels the creation |
| 8 | The export list showed a **"Code" item that did nothing** in idea maps | The item only appears when the project has a code file |
| 9 | On static hosting (GitHub Pages) **sign in / sign up** gave no hint that accounts need the server until the form was submitted | The page checks for the server first, explains it and disables the form |
| 10 | Long ideas were **cut after 240 characters** with "…" | Topics keep up to 1,200 characters (the box wraps) |
| 11 | Missing accessible names: the challenge reset button in Learn and the fields in Settings | Added names; settings rows label their fields (rows with buttons are left plain so clicking the text never triggers an action) |
| 12 | On the smallest phones (iPhone SE) the demo language tabs, the new-project tiles, the learn cards and the demo editor were wider than the screen | Scrollable tabs, shrinkable grid items |
| 13 | Generated code sometimes **started with an empty line** (e.g. programs with only top-level statements) | Leading blank lines are removed |

Checked and **not** a problem: mapping a 2,400-line pasted file takes about 0.5 s (paste 45 ms); typing and scrolling stay responsive on large maps; dropping a topic onto its own child is refused; Back/Forward, reload persistence, all exports and re-import work.

## Regression tests added

- `tests/roundtrip.test.ts`: every sample translates into every target language as valid code (36 combinations).
- `tests/codegen.test.ts`: generated files never start with a blank line.
- `e2e/acceptance.mjs`: Esc cancels a new topic; idea maps have no dead "Code" export; sign-up explains the missing server.
- `e2e/touch.mjs`: every main page fits an iPhone SE screen.

Results after the first round of fixes: 85 unit tests, 24 desktop browser steps and 23 phone/touch steps — all passing.

## Follow-up: choosing the language, HTML and CSS

| # | Problem | Fix |
|---|---|---|
| 14 | It was not clear **where to choose the language**: a bare dropdown in the top bar (hidden on phones), a dropdown inside the generation dialog, and new code projects silently started in Python | One **language picker** everywhere (top bar, code header, generation dialog) with programming and web groups; "Map from code" asks for the language first; idea maps show the target language next to **Generate code** |
| 15 | **No HTML or CSS** as targets; HTML/CSS maps could not be turned back into code | New HTML and CSS generators (markup, pages from idea maps and programs, stylesheets), typed web topics, HTML element and CSS rule in the insert list, live sandboxed preview |
| 16 | Changing a file's language kept the old extension (`main.py` holding Kotlin) | The extension follows the language |
| 17 | "Start from code" on the home page always created a **Python** file, whatever language the demo showed | Uses the language shown in the demo |
| 18 | Python built-ins (`sum`, `max`, `round(x, 1)`, `math.sqrt`) were copied as-is into other languages, so translated programs **crashed at run time** (the syntax check passed) | Translated for every target; covered by a test that runs the translated program |
| 19 | The analysis dropped HTML attributes, `<script>`/`<style>` content and the `@media` keyword | Kept, so HTML/CSS round-trip exactly |

Results: **93 unit tests, 27 desktop browser steps and 23 phone/touch steps — all passing.**
