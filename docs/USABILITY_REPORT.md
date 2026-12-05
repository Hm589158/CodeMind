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

## Round 3: testing like a person

The site was used the way real people would use it, one persona at a time, in a real browser (desktop and iPhone 13 emulation), and every problem found was fixed and covered by a test.

| Persona | What they did |
|---|---|
| First-time visitor | Landing page, live demo, switching demo languages, opening a template |
| Student | New idea map, typing topics with the keyboard, renaming the central topic, generating Python |
| JavaScript developer | Pasted modern JavaScript (classes, private fields, getters, template literals, arrow functions) and translated it |
| Java developer | Pasted Java with an interface, generic lists, `String.format`, `StringBuilder` and `++`, translated to every language |
| Web designer | HTML page from scratch, live preview, editing headings on the map, adding elements |
| Python learner | A program that uses `input()`, pressing Run |
| Phone user | New idea map, adding topics with +, generating code |

| # | Problem | Fix |
|---|---|---|
| 20 | On a **new idea map nothing was selected**: pressing Tab (as the tip says) moved focus to the logo and Enter then **left the map** | The central topic is selected and the map has the keyboard; the tip sits above the bottom bar and disappears once a topic is added |
| 21 | Renaming the central topic left the project called "Idea map" | The project name follows the central topic while it still has its default name |
| 22 | The landing demo map was too small to read | Fewer detail levels and a larger map area |
| 23 | **Modern JavaScript → Python** produced code that did not run: template literals, `this`, `#private` fields, `push`, `console.log`, `Math.*`, arrow functions, object literals, getters and `map` were copied as-is; an object created with `const` was moved above its class | All translated (f-strings, `self`, `_name`, `append`, `print`, `math`, `lambda`, `SimpleNamespace`, `@property`, `list(map(...))`); only literal constants are hoisted; mutable class defaults go into `__init__` |
| 24 | **Java → other languages**: `count++` was left as a TODO (and Python then failed with an empty `if`), `list.add/size/get`, `Math.PI`, `String.format`, `StringBuilder`, `"text" + number` were copied as-is, interfaces became classes with empty methods and lists lost their element type | All translated; Python blocks with only comments get `pass`; interfaces get abstract methods (Java `implements`, Kotlin/C# signatures, C++ pure virtual); `List<Shape>` stays `List<Shape>`; the program's own methods called `add`/`get` keep their names |
| 25 | The generation dialog said "None — the map is complete" even when lines still used the source language's syntax | Such lines are listed as warnings with their line number |
| 26 | Repeated translation duplicated comments; brace-less `if` bodies in JavaScript were dropped | Fixed |
| 27 | **Editing an HTML element on the map** replaced it with its label (`<h1> Sweet Home Bakery`, closing tag lost) | Element topics change their text or tag and keep their attributes; CSS rules change only their selector |
| 28 | In code maps Tab opened the side panel instead of adding something | Tab and + open a box to type the new element (`<p>Hi</p>`, `if x > 0`, `color: red`) |
| 29 | Pasting a whole page left most of the map **off-screen** | Maps that grow a lot at once are fitted again |
| 30 | The topic toolbar covered the "Mind map" view switcher when the map pane was narrow | It moves below the switcher in narrow panes |
| 31 | The top **Run** button ignored the "Program input" box, so `input()` read empty lines and `int(input())` crashed | The input is shared by every Run button; a program that reads input with none given asks for it and focuses the box |
| 32 | On phones, adding a topic re-centred the map on it and pushed the **central topic off-screen** | The view pans only as much as needed to show the new topic |

Regression tests added: `tests/idioms.test.ts` (modern JavaScript and typical Java translated and **run** with the same output in Python, JavaScript and Java; valid Kotlin and C# with real interfaces), HTML/CSS map edits in `tests/web.test.ts`, three new desktop browser steps and one new phone step.

Results: **106 unit tests, 30 desktop browser steps and 24 phone/touch steps — all passing.**

## Round 4: blockers reported by the user

| # | Problem | Fix |
|---|---|---|
| 33 | **Adding code from a code map did nothing**: under a topic that cannot contain code (an import, a print, a variable) the insert failed and the reason only went to a hidden log | The code goes right after that topic; `Enter` adds after the selected topic; valid additions are applied at once (undo with `Ctrl+Z`); every warning or error is shown as a message on screen |
| 34 | On phones the **+ options opened below the screen edge** | The add panel opens under the header, fully visible, with a scrollable list |
| 35 | No way to add topics like in Mindomo by double-clicking | Double-click/tap just below a topic adds a subtopic, just beside it a sibling |
| 36 | Typing on a selected code topic did nothing; it was not clear whether a typed topic would be code or text | Typing opens the add box with the text; the box and the topic editor show what the text becomes (Idea, or Code: If / Output / …) |
| 37 | **Run showed nothing** in idea maps (the output panel existed only in code maps) and for Java, Kotlin, C# and C++ (only a hidden log line) | Output panel in idea maps; Java, Kotlin, C# and C++ run in the browser by translation to JavaScript, with a note; "(the program finished without printing anything)" when there is no output |
| 38 | The C# and C++ examples printed wrong results when translated (NaN, missing method) | Numeric fields start at 0, C++ member initialiser lists and `Counter c(0)` are kept, `cout << "a " << x` does not add spaces, integer division and `super(...)` are translated — every example now prints what the real compiler prints |
| 39 | The Python runtime could fail to load on slow connections (the 60 s limit included the download) | The limit counts only the program; a second download mirror |
| 40 | **HTML attributes were hidden** on the map (`<meta>` showed nothing about the tag) | Topics show every attribute; selecting an element opens a card to change, remove and add attributes and edit its text, written back into the code |
| 41 | `<meta>`, `<link>` and other void elements included the following whitespace, so code added after them landed one element too late | Element ranges end at the element |

Results: **117 unit tests, 36 desktop browser steps and 26 phone/touch steps — all passing.**

## Round 5: editing from the topic, web pages, phones

New, at the user's request:
- **Topic cards** — a function's card edits its name, parameters (add, remove, reorder, types, defaults), return type and every call of it, in all six programming languages; conditions, loops, values, arguments and statements have cards too.
- **HTML + CSS + JavaScript** — the element card has Attributes, Style and Behaviour tabs; the files are created and linked to the page automatically; CSS rule cards list the elements they style.

Problems found and fixed while building and testing them (desktop and phone, including the 320 px iPhone SE):

| # | Problem | Fix |
|---|---|---|
| 42 | Editing parameters from the Details panel wrote Python syntax (`a: int`) into Java, C# and C++ | Parameters are written the language's way |
| 43 | Return types could not be changed from the map | Changed, added or removed in place (Python `->`, Kotlin `:`, typed languages) |
| 44 | After an edit that changes a topic's id (a rename, a new class) the selection was lost, or moved to the wrong topic when lines were added above | The selection follows the topic |
| 45 | Typing quickly on a selected code topic could lose letters | Keystrokes are kept until the add box has focus |
| 46 | iPhone SE: the topic toolbar ran past both screen edges | It fits (scrolls if needed; the icon button moves to the long-press menu) |
| 47 | iPhone SE: the "Generate code in" language menu was cut off on the left | Full-width menu on small screens |
| 48 | iPhone SE: the home page header icons overlapped the logo | Tighter header on very small screens |
| 49 | Phones: after Run, the output was squeezed to nothing by the Program input box | Output first with a minimum height; compact input row with its Run button |
| 50 | Phones: small text buttons and links (Add parameter, All templates, footer links, outline arrows) were hard to tap | Finger-sized targets on touch screens |

Results: **130 unit tests, 38 desktop browser steps and 29 phone/touch steps — all passing.** The phone exploratory pass (every page and workflow on a 320 px iPhone SE) reports nothing too wide, off screen or too small to tap.

## Round 6: an HTML developer builds a small site

Playing an HTML developer: writing a page by hand (meta tags, navigation, a form, a table, comments, entities, inline `<style>` and `<script>`, SVG), building one from the map, editing text and attributes, linking CSS and JavaScript, previewing, exporting, generating a page from an idea map, and doing the same on a phone.

| # | Problem | Fix |
|---|---|---|
| 51 | Entities disappeared from the map (`Bakery &amp; Café` showed as "Bakery Café", `&copy;` vanished) | Entities are decoded on topics (`Bakery & Café`, `© 2026`) and kept as written in the code |
| 52 | Text around inline tags was joined wrongly (`Fresh bread <em>every</em> morning` → "Fresh bread morning") | The element's text is read in order, inline elements included |
| 53 | HTML comments were not on the map; `<style>` and `<script>` gave no hint of their content | Comments are topics (`<!-- Site header -->`); style and script topics show their first line |
| 54 | A new "empty" HTML file was completely blank | It starts with the standard page skeleton (doctype, head with charset/viewport/title, body) |
| 55 | Adding a child to an empty element (`<li>` into `<ul></ul>`) did nothing, and adding at the top of a page put the code after `</html>` | Code goes between the element's tags; the top level of a page means inside `<body>` |
| 56 | Plain text typed as a new topic was dropped | It becomes a paragraph — or the item its container expects (`<li>` in a list, `<option>` in a select, `<td>` in a table row); the add box says which |
| 57 | `<` and `&` in typed text were written into the HTML unescaped | Escaped (`&lt;`, `&amp;`); tags and entities the author wrote stay as they are |
| 58 | The HTML example linked `style.css` and `app.js` that did not exist | The example is a small working site: page, stylesheet and script, all open as tabs |
| 59 | Adding behaviour created `script.js` and a second `<script>` tag although the page already linked `app.js` | The card uses the stylesheet / script the page links, creating it if it is missing |
| 60 | **Form `submit` handlers never ran in the preview** (the sandbox blocked forms, so the event was never fired) | The preview allows forms (still isolated from the app) |
| 61 | A script made only of top-level calls showed an empty map (just its file name) | The detail level rises automatically until something is shown |
| 62 | **Typing right after Tab lost the text** in idea maps (fast keyboard users: the old editor was gone, the new one not there yet) | Keys typed in that moment are kept and handed to the new topic's editor |
| 63 | In HTML and CSS files the add panel offered Function, Class, Variable… | It offers HTML elements (paragraph, heading, link, image, button, list, section, form, input…) or CSS rules and properties |
| 64 | On phones, "Fit to screen" shrank a whole page's map to 20%, too small to tap | Fitting stops at a size fingers can use, centred on the main topic |
| 65 | HTML comments added from the map were written without `-->` (CSS without `*/`) | Written as `<!-- … -->` and `/* … */` |

Regression tests: `tests/web.test.ts` (entities, inline text, comments, style/script hints, adding inside empty elements and `<body>`, escaping, the example site) and a desktop browser step replaying the developer's session (skeleton, elements and list items from the map, escaped text, a submit handler running in the preview); the HTML example's page + CSS + JS is checked in the preview.

## Round 7: adding things and touch control

The user asked for visible Mindomo-style adding (beside = sibling, below = subtopic), an add panel showing only what can be added to that topic in that language, a default pick so + does not open the list every time, and tests of how smooth the map is to control by touch. A new suite (`e2e/smooth.mjs`) measures it on an emulated iPhone 13 with real touch events and a CPU 4× slower than the test machine, on a 241-topic map.

| # | Problem | Fix |
|---|---|---|
| 66 | Adding a sibling or subtopic by touch was invisible: only a double-tap on the right empty spot did it | + handles beside and below the selected topic; they sit under the topics and skip spots another topic occupies |
| 67 | The add panel offered every kind of code everywhere (Function, Class, Method… in an HTML file; Switch in Python; statements at the top of a Java file) | Only what fits the language and the place is offered; each option is tested to give valid code |
| 68 | + opened the list every time | The last pick is the default for that language; the arrow next to + changes it |
| 69 | **Panning a big map ran at about 20 fps on a slow phone, pinching at 15**: every finger movement redrew all topics and links | While a finger moves, the map moves by its transform alone and redraws when the finger lifts: 60 fps and 30 fps |
| 70 | A pinch did nothing when a finger landed on a + or a fold button | Buttons drawn on the map let two-finger gestures and swipes through; their own tap still works |
| 71 | After a finger's release was lost, every later pinch was ignored | A new touch starts with a clean slate |
| 72 | Invisible fold buttons caught taps meant for the + handle next to them | Hidden fold buttons don't take taps |
| 73 | On phones the add list raised the on-screen keyboard over itself | The keyboard only opens when you tap the text box |
| 74 | **Typing fast on a code topic: an Enter typed before the box had focus opened a new empty box, a Backspace deleted the topic** | Both go to the box being opened |
| 75 | Python blocks (`for`, `if`, `def`) added right after a statement lost their inner indentation — Python's own parser rejects the result; the Tree-sitter check did not notice | Fixed, and the test now uses Python's own parser |
| 76 | A new variable named `x` broke JavaScript when the code already used `x` | New topics get a free name (`x2`) |
| 77 | Imports in Java, Kotlin, C# and C++, a `case` in a switch, a field in a JavaScript class, a C++ `catch` were not written or were invalid | Written correctly |

Regression tests: `tests/addOptions.test.ts` (every offered option in every place, six languages, plus HTML and CSS picks) and `e2e/smooth.mjs` (29 checks).

## Round 8: the + buttons were not there

The user tried 2.6 on their phone and found no + buttons around a selected topic, asked for buttons that show what they add, and asked for a tree layout.

| # | Problem | Fix |
|---|---|---|
| 78 | **A phone kept running an old version of the site:** the new version waited until every tab of the site was closed, which phones rarely do, so 2.6 (with the + buttons) never reached it | The new version takes over at once and the open tab offers to reload; the version is shown in the ⋯ menu and in Settings |
| 79 | A plain + did not say whether it adds a subtopic or a sibling | Each button shows a small picture of what it creates, with a + badge |
| 80 | No way to see the map as an indented outline | Tree layout, with + buttons and double-tap zones that follow it (right = subtopic, below = sibling) |

Regression tests: `tests/mindmap.test.ts` (no overlaps in the tree; every topic below its parent and indented) and three new checks in `e2e/touch.mjs`.

## Round 9: a tap added a subtopic

The user reported that tapping a topic sometimes added a subtopic straight away, and asked for a second tree drawn from the top (from a picture).

| # | Problem | Fix |
|---|---|---|
| 81 | **Tapping a topic added a subtopic.** Selecting a topic near the edge slides the map; a click that arrives late (some phones send it ~300 ms after the tap) hit the + button now under the finger. Reproduced in 2 of 15 taps near the edges | A + button acts only when the press started on it (or from the keyboard) |
| 82 | A tap that just missed a small topic counted as a tap on the empty canvas, so two such taps added a topic | Taps within 8 px of a topic are never taken as "add here" |
| 83 | In a dense map seen from far away on a phone, the + buttons had no room and were not shown, or sat on top of the neighbouring topics | The map zooms in on the tapped topic just enough for the buttons to fit; in top-down layouts the subtopic + sits beside the fold button |
| 84 | No compact top-down tree | Top-down tree layout |

Regression tests: `tests/mindmap.test.ts` (top-down tree: no overlaps, children below and centred) and two new checks in `e2e/touch.mjs`, including a late click after each tap.

## Round 10: the same topic added again

| # | Problem | Fix |
|---|---|---|
| 85 | **After adding with a + button next to a topic (with a default pick), selecting the parent again added the same topic again — every time.** The + buttons send an "add" request to the topic toolbar; the toolbar disappears when nothing is selected and, when it came back, it acted on the last request again. Reproduced 3 times out of 3 | Each request is acted on once |

Regression test: `e2e/touch.mjs` — add with the + button, then deselect and select the parent three times: no new topic.

## Round 11: a developer writes a program from the map, in every language

The user asked for a session in each language as a developer building a small project only through the map (add panel, + buttons, topic cards), then to fix what got in the way. Projects: a score average in Python, a cart total in JavaScript, a shop with input in Java, Kotlin, C# and C++, a landing page in HTML and its stylesheet in CSS. Each program was run with the Run button; the Python result was checked with Python itself and the Java result with `javac`.

| # | Problem | Fix |
|---|---|---|
| 86 | The topic card covered the selected topic | The map moves the topic out from under the toolbar and card, by the smallest step |
| 87 | A topic added from the add panel was not selected, so its card was not open | The new topic is selected and its card opens |
| 88 | The card's first field had to be clicked before typing | The first field (class name, variable name, selector…) has focus with its text selected (not on touch screens, where the keyboard would cover the map) |
| 89 | After Save the keyboard went nowhere: `Tab`/`Enter` no longer added topics | `Enter` saves and returns focus to the map; keys pressed with nothing focused go to the map |
| 90 | A new assignment was hidden by the detail level, so it seemed nothing was added | A selected topic hidden by the detail level raises the level |
| 91 | A call inside a statement showed twice: in the statement and as its own topic | Calls inside statements are shown only at detail level 5 |
| 92 | Types the analyser guessed were shown on the topic as if written (`total: int = 0` for `total = 0`) | Guessed types are not shown |
| 93 | On a phone the card did not open for a new topic | It opens, without raising the keyboard |
| 94 | Python: the `pass` of an empty block stayed after the first line was added | The first line added replaces it |
| 95 | Python: editing a `for` header dropped `range(...)`'s closing parenthesis | Only the `for (…)` form has its parenthesis removed |
| 96 | An assignment (`total += s`) could not be edited from its card | It is edited as its code |
| 97 | Changing what a print prints went through a "code will be rewritten" preview | The values inside the call are replaced in place (for C++ between `cout <<` and `<< endl`) |
| 98 | After a rename the selection could jump to another topic | The selection follows the topic (variables and assignments count as the same kind) |
| 99 | **Java, C#, C++, Kotlin: an assignment became a new declaration** (`int sum += p;`, which does not compile) | An assignment is `sum += p;` |
| 100 | Java: a class added at the top of a file was `static class` (does not compile) | A plain `class` |
| 101 | Java, C#, Kotlin, C++: no way to add `main`, so nothing could run | *Main entry point* in the add panel while the file has none |
| 102 | No way to make a method `static` (needed to call it from `main`) | A *static* checkbox in the method card |
| 103 | C#: a `for` header typed as `int p in xs` stayed `for (…)` | The keyword follows the header (`foreach` / `for`) |
| 104 | C#, C++, Java: added code used `Console`, `cout`, `Scanner`, `List`… without its `using`/`#include`/`import` | The line is added with the code |
| 105 | C++: `cout`/`string`/`vector` without `std::` in a file with no `using namespace std` | `std::` is added |
| 106 | C++: output topics read `cout` instead of what they print | `cout << "Total: " << t` |
| 107 | Run: nested array literals (`new int[] {…}`, `intArrayOf(…)`, `{1, 2}` arguments) failed | Translated to JavaScript arrays |
| 108 | **Run: reading input failed in Java, C#, Kotlin and C++** | `Scanner`, `Console.ReadLine`, `readLine`/`readln`, `cin >>` and `getline` ask for the input |
| 109 | Run showed "no automatic equivalent" notes for standard-library imports | No note for the standard library |
| 110 | There was "Output" but no way to read input | *Read input* next to *Print (output)*; Java gets one shared `Scanner` |
| 111 | CSS: a rule's selector could not be edited from its card | A Selector field |
| 112 | CSS: a declaration was edited as one line of text | Property and value fields, with a colour picker for colours |
| 113 | CSS: rules were added with no blank line between them | A blank line |
| 114 | HTML: the first *Heading* on a page was an `<h2>` | `<h1>` while the page has none |
| 115 | HTML: an element's text needed a click before typing, and `Enter` added a new line instead of saving | The text is ready to type; `Enter` saves (`Shift+Enter` for a new line) |

After the fixes the eight projects were built again from the map: every program gives the right code and the right output, including what the user types.

Regression tests: `tests/devsession.test.ts` (16 checks: every fix above that changes code, and the four programs with input run as JavaScript) and a new step in `e2e/acceptance.mjs` (a Java program built from the map: class, main, variable, if, print, read input, then Run with typed input).

## Round 12: Run stopped at the second question

The user ran a calculator in Python (a `while True` menu with `input()`); it worked in another online compiler but here stopped with `EOFError: EOF when reading a line`, and the traceback pointed at `<exec>`. They asked for the problems of Run to be solved at the root, in every language.

| # | Problem | Fix |
|---|---|---|
| 116 | **A program could not ask questions while it ran.** Every answer had to be typed in a box before Run; a program asking one more question than that got "end of input" (Python `EOFError`, empty text in the other languages). Menus and loops could not work | A terminal in the output: the question appears with a field after it, the answer continues the program (it runs again from the start with all the answers, the same random numbers), as many times as needed; Stop ends it |
| 117 | Python output was collected line by line: `input("prompt")` questions and `print(..., end="")` text were lost or broken into lines | Python's output is passed on exactly as written |
| 118 | Output appeared only when the program ended; a program in an endless loop showed nothing before the time limit | Output appears while the program runs |
| 119 | Python errors showed the runner's lines (`File "<exec>"`) and only the last three lines | The traceback shows the program's own lines, as Python does |
| 120 | Java `System.out.print`, C# `Console.Write`, Kotlin `print` and C++ `cout` without `endl` started a new line (so "Name: " and the answer were on different lines) | They continue the line |
| 121 | `printf` / `String.format` with `%d`, `%.2f`, `%n` printed the format text itself | Formats give the same text as in Java and C |
| 122 | C#: `Console.WriteLine("{0} is {1}", a, b)` and `$"{x:F2}"` | Composite and interpolated formats work |
| 123 | Kotlin: `"Hello, $name!"` printed `$name` | String templates work |
| 124 | C++: `cout << i << " "` lost its space (`123` instead of `1 2 3 `) | The space is kept |
| 125 | The answers box took a third of a phone screen | On phones the answers are typed in the output only |

Regression tests: `tests/run.test.ts` (15 checks; Python with real Python) and two steps in `e2e/acceptance.mjs` (a JavaScript loop and the Python menu, answered in the output).

## Round 13: an answer that could not be read, a constructor that crashed the page

The user sent two screenshots: their Java calculator in dark mode, where the number they typed in the output was barely visible, and the error page shown after tapping a Java constructor topic to edit it. They asked for both to be fixed, and the same kind of problem everywhere else.

| # | Problem | Fix |
|---|---|---|
| 126 | The answer typed in the output used the page background colour as its text colour: nearly invisible in dark mode, faint in light mode | Normal text colour, a coloured underline and caret |
| 127 | A focus box was drawn around the answer field and covered the question's line | The underline shows the focus; no box |
| 128 | **Tapping a constructor topic (Java, and any language with constructors) crashed the page**: the card looked up its fields with the topic's kind, and `constructor` found JavaScript's built-in `Object.constructor` | All lookup tables hold only their own keys |
| 129 | The same trap in the kind names, colours, icons, detail levels, language list and type maps: a class, variable or type named `constructor`, `toString`, `valueOf` or `__proto__` could show wrong labels or break translation | Fixed with the same tables; tested in all eight languages |
| 130 | HTML text with `&constructor;` was turned into a function's text | Unknown entities stay as written |
| 131 | The user's Java calculator: `input.close()` stopped the run with an error | Closing a `Scanner` is accepted |
| 132 | A Java/Kotlin `double` printed `20` instead of `20.0` | Doubles print as in Java |
| 133 | On a phone the panel's close button covered the "Activity log" tab | The tabs scroll clear of it |

Regression tests: `tests/names.test.ts` (risky names in all eight languages through analysis, map, labels, cards, translation and constructor edits), the user's calculator in `tests/run.test.ts`, and an acceptance step that opens a Java constructor's card.

## Round 14: a variable's type, and dragging on a phone

From two phone screenshots: a Java class with `name: int = "hi"`, and the actions sheet opened while a topic was being dragged.

| # | Problem | Fix |
|---|---|---|
| 134 | A variable added inside a Java class was called "Field", which the user did not recognise as a variable | Named **Variable (field)** |
| 135 | The type of a variable could not be set from its card | The card has a **Type** field (Java, C#, C++, Kotlin, Python); the type is written into the code, added, or removed where the language allows it |
| 136 | Changing a value kept the old type, giving invalid code (`int name = "hi"`) | The type follows the value until it is changed by hand |
| 137 | On Android, long-press then drag opened the actions sheet in the middle of the drag: the phone's own long-press menu was handled like a right-click | Touch context menus are ignored; our long-press opens the sheet only when the finger is lifted without moving |
| 138 | The output panel's close ✕ was hard to see | It is red |

Regression tests: `tests/vartype.test.ts` (type edits in five languages, the type a value needs), and the phone drag step in `e2e/touch.mjs` now fires Android's context menu mid-drag (it fails without the fix).

## Round 15: HTML, CSS and JavaScript as one connected page

The user asked for the element card to become a real tool for web pages: classes and ids that open what is connected to them, a choice of what new code applies to and where it is written, the cascade in the Style tab, components, and synchronization in both directions without losing anything. The new features were then used on a shop page (two cards with shared button styles, a `<style>` block, a script looping over `.btn`) on a computer and at phone width.

| # | Problem | Fix |
|---|---|---|
| 139 | Classes and ids in the card were plain text | They open an inspector with the elements, CSS rules, JavaScript, functions, events and HTML references |
| 140 | A rule shared by many elements could be changed by accident, or copied | The card says how many elements share it; **Save for all** edits it once where it is written, **This element only** writes an override |
| 141 | New CSS always went to `style.css`, even when the page kept its styles in a `<style>` block | New code goes where the page's code already is by default; the place can be chosen (file, block, inline) |
| 142 | New styles and handlers could only target the element's id or a class | Element, class, id, tag or any selector, with the elements it will affect listed |
| 143 | The Style tab did not say which declaration wins | Applied/overridden (with the winning rule), states and media, inherited values, `var()` values, JS-added classes |
| 144 | The rule matcher ignored hierarchy (`.card .btn` matched any `.btn`) | A selector engine with combinators, attributes and pseudo-classes |
| 145 | A copy of a part of the page meant copying HTML, CSS and JS by hand, with clashing ids and double event handlers | Components: extraction with dependencies, copies with renamed ids and code limited to each copy |
| 146 | A copy's code looked up an element outside the copy (`#total`) inside the copy, so it found nothing | Only lookups of the copy's own elements are limited to it |
| 147 | On a phone the new Component tab was off screen | The tab hints and icons are hidden on narrow screens so all four tabs fit |
| 148 | axe: a button inside the component's HTML/CSS/JS tab list | Moved out of the tab list |

Regression tests: `tests/webmodel.test.ts`, `tests/webedit.test.ts` (shared rules, scope, placement, theme, two-way synchronization, broken files) and `tests/component.test.ts`; three acceptance steps (class inspector on a shared rule, a component copy, Pick in the preview).

## Round 16: one page, three languages, wherever they are written

The user asked for HTML, CSS and JavaScript to be shown as one thing whatever file or block they are in: embedded code read with its own parser, three views, links from the cards to the map, and edits in both directions with the code kept where it is. The new features were used on a page with a linked stylesheet, a `<style>`, a `<script>`, a linked script, `style=""` and `onclick=""`, on a computer and at iPhone SE width.

| # | Problem | Fix |
|---|---|---|
| 149 | A `<style>`/`<script>` topic was one block of raw text | Parsed with the CSS / JavaScript parser: rules, declarations, functions and statements as topics, at their exact place in the page |
| 150 | Code added at the top of a `<style>` landed after the closing tag's indentation, pushing `</style>` to column 0 | It goes before the closing tag's line, indented like the code above it |
| 151 | A map edit used the page's analysis even for a topic of a linked file | Every edit goes to the file and analysis of its topic; a view's own topics stand for their real ones or explain why they cannot be edited |
| 152 | The add panel offered HTML elements inside a `<style>` | The panel, the cards and parameter formatting use the language at that place |
| 153 | Renaming a function in a `<script>` left `onclick="bump()"` calling the old name | Calls in `on…=""` and the page's other scripts follow the rename |
| 154 | The editor highlighted the page at the offsets of a linked file's topic | Only topics of the open file are highlighted or picked from the cursor |
| 155 | HTML generation would print a `<style>`'s rules as page elements | `<style>`/`<script>` children are not printed as HTML |

Regression tests: `tests/embed.test.ts` (parsing, source mapping, virtual-document edits, the rename across the page, refusals, the three views and their relations) and five acceptance steps (a `<style>` read as CSS, a rename following into `onclick`, the language view, the relations view, a rule opened on the map from the element card). The view menu was checked on an iPhone SE: the map bar and the menu stay on screen.

## Round 17: CSS written in several places

The user reported three problems:
- A property sometimes did not show in the card of the selector it belongs to.
- What was typed in the code sometimes did not appear on the map until it was selected in the code.
- CSS written inline, in `<style>` and in files could not be brought together, and it was unclear where CSS written on the map goes.

An exploratory script went through each feature on a page with two `<style>` blocks for one selector, a `style=""`, a linked stylesheet and an `@import`, on a computer and at iPhone SE width. Every finding was fixed and checked again.

| # | Problem | Fix |
|---|---|---|
| 156 | A rule topic's card did not list its properties, and said nothing about the same selector written elsewhere | The card lists the properties (editable where they are) and **Also written elsewhere**: every rule of the selector and the value each property ends up with |
| 157 | `<link href="style.css?v=2">` was not matched to `style.css`, so its rules were missing everywhere | `?…` and `#…` are ignored when a link is resolved, in the model and in the preview |
| 158 | Rules reached through `@import` were not read | Imports are followed (with media and loop protection), in cascade order, and inlined in the preview |
| 159 | In nested CSS, the inner rules' properties were counted as the parent's | Nested rules, `&` and `@media` inside a rule are read as their own rules with the resolved selector |
| 160 | `setAttribute('class', …)` was not seen as JavaScript giving a class | It is recorded like `className = …` |
| 161 | A rule's declarations only appeared on the map at full detail, so typed properties seemed missing | Declarations show from level 3 |
| 162 | Typing in the code did not move the map's selection | The topic at the cursor is selected after each analysis while the editor keeps the focus |
| 163 | Typing in a stylesheet and then in the page cancelled one file's analysis | Each file has its own analysis timer |
| 164 | CSS in `style=""`, `<style>` and files could not be brought together | **Gather CSS in one place**, checked against every element of every page that uses the files; what would change stays, with the reason |
| 165 | New CSS from the map and the cards had no fixed place | The gather target becomes the CSS home; the element card and the language view's CSS group write there |
| 166 | Adding under the language view's CSS group added nothing | The group holds code: the rule is written in the CSS home |
| 167 | A new style for `.btn` created a second `.btn` rule in the same file | It is added into the existing rule when that gives the same result |
| 168 | The gather dialog's checkboxes did not respond (the map captured the clicks) | The dialog is rendered outside the map |
| 169 | Preview: `defer` scripts ran before the page and `<link media>` was dropped | Their order and media are kept |

Regression tests:
- `tests/gather.test.ts`: the selector view, the blocks of a sheet, and gathering into a file, into a `<style>` and into one rule, with every case checked to look the same.
- `tests/linkage.test.ts`: `?v=`, `@import`, nesting, `setAttribute`, the preview, level-3 declarations, and the CSS group holding code.
- `tests/webedit.test.ts`: adding into an existing rule.
- Five acceptance steps.

The dialog and the rule card were checked on an iPhone SE: no sideways scrolling, and the dialog fits the screen.
