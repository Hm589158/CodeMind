# Changelog

## 2.13 — CSS written in several places, read and kept in one
- **A rule's card shows the whole selector.**
  - A CSS rule topic, from a `.css` file or a `<style>`, now lists its properties in its card. You edit them there, and the change is made where they are written.
  - If the same selector is also written somewhere else (another `<style>`, a linked file, an `@media` block or a nested rule), the card has an **Also written elsewhere** section. It shows each of those rules and the **result**: the value each property ends up with, which place it comes from, and which values are overridden. Values that apply only under a condition (`@media`, `:hover`) are listed separately.
- **Gather a selector into one rule.** **Gather them into this rule** merges that selector's rules from the other places into the chosen rule. The change is checked first: a rule that cannot be moved without changing the page stays where it is, and the reason is given. A `<style>` left empty is removed.
- **Gather a page's CSS in one place** (map ⋯ → *Gather CSS in one place*).
  - What is gathered: the page's `<style>` blocks, and optionally its `style=""` attributes (each becomes an `#id` rule, and the element gets an id) and its other linked stylesheets.
  - Where it goes: one stylesheet (an existing one, or a new one that is created and linked) or the page's `<style>`.
  - How: rules with the same selector are merged, and comments travel with their rule.
  - Before anything is changed, every element of every page using those files is compared before and after, including states, `@media`, `::before`/`::after`, and classes JavaScript adds. Anything that would look different stays where it is, with the reason. **Check** shows the plan; **Apply** makes it, and `Ctrl+Z` undoes it.
- **One home for new CSS.** The place you gather into becomes the project's CSS home. New styles go there from:
  - the element card (when no other place is picked),
  - the `+` of the language view's CSS group,
  - typing a rule under that group.
- **No second copy of a selector.** A new style for a selector that is already written at the chosen place is added into that rule: a property it already has is changed, a new one is added. A new rule is written only when a later rule in that place sets the same property and would otherwise win.
- **The map follows the code.**
  - A rule's declarations are shown from detail level 3, not only at full detail.
  - While you type in the code, the topic you are typing in is selected on the map at once, and the editor keeps the focus.
  - Each file is analysed on its own timer, so typing in a stylesheet no longer delays the page.
- **CSS is found however it is loaded.**
  - A `<link href="style.css?v=3">` (or with `#…`) is the project file.
  - `@import` is followed (with `url()`, quotes and media; import loops are ignored), and the imported rules come before the sheet's own.
  - Nested CSS is read: `&.big`, `.card .title`, and `@media` inside a rule. The parent rule keeps only its own properties, and nested rules show on the map.
  - `el.setAttribute('class', …)` counts as a class the element can get.
- **Preview.**
  - `@import` is inlined (inside `@media` when it has one).
  - `<link media>` is kept.
  - `defer`, `async` and `type="module"` scripts keep their order and behaviour.

## 2.12 — One page, three languages, wherever they are written
- **`<style>` and `<script>` are real code on the map.** Their contents are read with the CSS and JavaScript parsers, so a `<style>` topic opens into its rules and declarations and a `<script>` topic into its functions, variables, conditions and loops — the same topics a `.css` or `.js` file gets, instead of raw text in the element card. The topic says what it holds ("CSS · 3 rules", "JavaScript · 2 functions"), and its card lists them: a tap opens the topic on the map and its line in the code.
- **Exact places, one source.** Every embedded topic points at its own characters in the page, so selecting it highlights the right lines and clicking in the code selects the right topic. Errors in embedded code are reported at their line in the page. Nothing is copied or merged: the page is still the only place this code lives.
- **Editing embedded code from the map.** Adding, renaming, changing and deleting a rule, a declaration, a function or a statement works inside `<style>`/`<script>` as in a file. The edit is made on a virtual document of the block, mapped back into the page, indented like its neighbours and kept above the closing tag; everything else in the page stays byte for byte as it was. Code that would close the block early (`</script>`) is refused, and so is moving code between the page and a block.
- **Renaming a function follows it across the page.** Renaming a function of a `<script>` also renames its calls in `on…=""` attributes and in the page's other scripts (not `other.bump()` or `bumpy()`).
- **Three views of a page** (map bar → the new view button):
  - **Source view:** the page as written, with its `<style>`/`<script>` code under those elements, followed by the stylesheets and scripts it links.
  - **Language view:** HTML, CSS and JavaScript groups. CSS holds the linked files, each `<style>` (with its line) and the `style=""` attributes; JavaScript holds each `<script>`, the linked scripts and the `on…=""` attributes. The topics are the real ones, so they are edited the same way.
  - **Relations view:** the language view plus the page's classes and ids, with arrows read from the code: element → class/id, class/id → the rules styling it, the code finding it and its listeners (labelled with the event), `onclick` → the function, listener → function, function → the functions it calls, `var(--x)` → the rule declaring it. A tap on an arrow's label goes to its end; these arrows cannot be deleted, your own ones still can.
- **Linked files on the page's map.** Topics of a linked stylesheet or script are edited in that file from the page's map; the add panel, the cards and parameter edits use the language of the code at that place (CSS inside `<style>`, JavaScript inside `<script>`).
- **From the cards to the map.** Every `file:line` link in the element card, the Style and Behaviour tabs, the class/id inspector and components has a pin that selects the rule or function on the map.

## 2.11 — HTML, CSS and JavaScript connected in both directions
- **Classes and ids open an inspector.** In an HTML element's card, every class and id is a button. It shows everything connected to it: the elements that have it (also those JavaScript gives it), the CSS rules that use it, the JavaScript that finds it, its event listeners and handlers, the functions they call, the events, and other HTML that points at it (`for`, `href="#…"`, `aria-*`). Each item links to its line in the code, to its topic on the map, or to the element in the live preview.
- **Shared rules are edited where they are written.** A rule used by several elements says so ("Shared by 3 elements"). **Save for all** changes it once, in its file, `<style>` block or `style=""`. **This element only** writes an override for the one element instead. Comments, formatting and the other rules are kept as they were, and `Ctrl+Z` undoes the change.
- **Style tab with the whole cascade.**
  - The rules that apply, strongest first, with their specificity.
  - Each declaration is shown as applied or overridden, and by which rule.
  - Rules that apply only in a state (`:hover`) or on some screens (`@media`).
  - What the element inherits and from which ancestor.
  - Its `::before`/`::after` parts, and the rules it gets when JavaScript adds a class.
  - The values of the `var(--…)` it uses.
- **Theme variables.** The `:root` variables are listed and edited where they are declared. One can be changed for this element only, leaving the global value as it is, and new variables can be added.
- **Scope and place for new code.**
  - **Scope:** a new style or event handler can apply to this element only, a class, an id, every element of a tag, or any selector. The elements it will affect are listed and can be shown in the preview.
  - **Place:** you choose where it is written: a stylesheet or script file (created and linked when needed), a `<style>`/`<script>` block of the page, or inline (`style=""`, `on…=""`). Existing code is edited where it is and is never moved, merged or copied.
  - A script that would run before the element exists is pointed out.
- **Behaviour tab.**
  - The listeners that reach the element: directly, through a class or tag, or by delegation (`event.target.closest(…)`).
  - Its `on…=""` attributes.
  - The code that finds it or changes its classes and style.
  - The functions involved.
  - Each one is editable in place.
  - Every link is marked **confirmed** or **inferred** (for example, a class that is only added while the page runs).
- **Components.** The new Component tab turns an element and everything inside it into a component.
  - **What it collects:** the CSS that styles it (shared rules flagged), the JavaScript that reaches it, the functions and top-level variables that code needs, and the theme variables it uses.
  - **Warnings:** anything still outside it — an element the code uses elsewhere, a missing function or variable, an image or file, jQuery.
  - **Working with it:** edit its HTML, CSS and JS; preview it on its own (sandboxed); save it to a library in the browser; export it as JSON or a standalone HTML page; import it again.
  - **Inserting copies:** ids that would repeat are renamed, CSS already in the project is not written again, and code the page already runs for every copy is not repeated. Code that needs its own copy is limited to that copy, so several copies work independently.
  - **Suggestions:** parts worth making components, such as repeated structures and elements sharing a handler.
- **Map ↔ code ↔ preview.**
  - **Pick** in the preview (or Alt+click) selects the element's topic on the map.
  - The inspectors outline elements in the preview and open lines in the code editor.
  - An optional layer (map bar ⋯ → **Show CSS and JS links**) puts small CSS/JS counts on element topics; a tap opens the matching tab.
- **A real page model under all of this.** A tolerant HTML parser keeps every element's exact position. A CSS selector engine handles compound selectors, combinators, attributes, `:is/:where/:not/:has`, `nth-*` and specificity. The cascade understands `!important`, shorthands, inheritance, custom properties and `@media`. A JavaScript scanner handles strings, templates and regular expressions. Edits are minimal splices that refuse to break a file and still work on a file that already has mistakes in it. "Which elements match" in a CSS rule's card now understands hierarchy too.

## 2.10.2 — A variable's type, dragging on phones
- **Variables have a Type field.** The card of a variable, constant or class variable now edits its type as well as its name and value, in Java, C#, C++, Kotlin and Python (an optional annotation there). The type follows a new value until you change it yourself: `int value = 0` given `"hi"` becomes `String value = "hi"`, never `int value = "hi"`. Clearing it gives `var`/`auto` for a local variable, or removes the annotation in Python and Kotlin.
- A variable declared directly in a class is called **Variable (field)**, not just "Field".
- **Dragging a topic on a phone** after a long-press no longer opens the actions menu halfway: Android's own long-press menu is ignored, and the topic's menu opens only when you lift your finger without moving it.
- The output panel's close button is red, so it is easy to see.

## 2.10.1 — Readable answers, constructors open their card
- **The answer typed in the output was hard to read:** it used the page's background colour (dark on dark in dark mode) and had a box drawn around it. It now uses the normal text colour with a coloured underline.
- **Tapping a Java constructor topic crashed the page.** Internal lookup tables are plain JavaScript objects, so a topic of kind `constructor` found the built-in `Object` constructor instead of a card. Every such table (cards, kinds, colours, icons, names, levels, languages, types, HTML entities) now holds only its own entries, so names like `constructor`, `toString` or `__proto__` work as any other name — in all eight languages, in the map, the cards, translation and Run.
- **Java programs that run:** `input.close()` on a `Scanner` no longer stops the run; a `double` prints as Java prints it (`20.0`, not `20`).
- **Panel tabs on phones:** the last tab ("Activity log") no longer slides under the panel's close button.

## 2.10 — Run works like a terminal
The user's calculator (a `while True` menu with `input()`) stopped with `EOFError` after the first answer. The causes went deeper than that one error, in every language:
- **Questions wait for their answers.** Before, every answer had to be typed in a box before Run, and a program that asked more questions than that got "end of input". Now the question appears in the output with a field after it; type the answer and press Enter, and the program goes on — as many times as it asks (menus, loops, games). Stop ends it. Answers can still be typed in advance on a computer.
- **Output exactly as printed, while the program runs:** Python's `input("prompt")`, `print(..., end="")`, `sys.stdout.write`; and in Java, C#, Kotlin and C++, `System.out.print`, `Console.Write`, `print` and `cout` without `endl` no longer start a new line.
- **Formats:** `printf` / `String.format` (`%d`, `%.2f`, `%-10s`, `%05d`, `%n`), Kotlin `"…".format()` and `"$name"` / `"${expr}"` templates, C# `"{0} {1:F2}"` and `$"{x:F2}"` print what the real languages print.
- **Python errors read as in Python:** the traceback shows the program's own lines (`File "main.py", line 5`), not the runner's; `sys.exit("message")` shows the message.
- C++ `cout << i << " "` keeps its space; random numbers stay the same while a program goes on after an answer.

## 2.9.1 — Reordering topics, duplicating, shorter HTML topics (contributed)
- **Drag to reorder:** dragging a topic next to another one places it before or after it (a line shows where); dropping onto the middle of a topic that can hold it makes it a subtopic. Works in idea maps and in code maps, including HTML elements on one line; a topic is never dropped into its own branch.
- **Duplicate** puts the copy right after the original (in code: the same lines, right below).
- **Show HTML attributes on the map** (map bar ⋯ menu, in maps with HTML elements): turn it off to show only `<p>`, `<div>`…; the attributes stay in the element's card. Long attribute values grow into a box while you edit them.
- A long-press on a phone selects the topic when the finger is lifted, so the toolbar no longer appears under the finger mid-drag. A move or duplicate made while the code was still being re-read is refused with a message instead of editing the wrong lines.
- **License:** CodeMind is now source-available: free to use, change and share; selling it, or offering it in a paid product or hosted service, needs the copyright holder's written permission. Versions released before stay under MIT.

## 2.9 — Writing a program from the map
A developer's session in every language (a small project built only from the map: Python, JavaScript, Java, Kotlin, C#, C++, HTML, CSS) turned up 30 problems; all are fixed.
- **Type straight away:** a topic added from the add panel is selected and its card opens with the first field ready to type in (on a phone the card opens without raising the keyboard). `Enter` saves and returns to the map, so `Tab`/`Enter` keep adding; `Esc` cancels. The card no longer covers the selected topic.
- **New in the add panel:** *Main entry point* (Java, C#, Kotlin, C++, offered while the file has none), *Read input* next to *Print (output)*, and a *static* checkbox in the method card (Java, C#, C++, JavaScript).
- **Correct code in typed languages:** an assignment changes the variable (`sum += p;`), never declares a new one; a Java class at the top of a file is a plain `class`; C# `for`/`foreach` follows the loop header; what new code uses comes with its `using`/`#include`/`import` line; C++ adds `std::` when the file has no `using namespace std`; Java input uses one `Scanner`.
- **Python:** the first line added to a block replaces its `pass`; editing a `for` header keeps `range(...)`'s parenthesis.
- **Run** reads what you type in Java, C#, Kotlin and C++ programs (Scanner, `Console.ReadLine`, `readLine`, `cin`/`getline`), and handles nested array literals; standard-library imports no longer show translation notes.
- **CSS and HTML:** a rule's card edits its selector; a declaration is edited as property + value, with a colour picker for colours; rules are separated by a blank line. The first *Heading* on a page is an `<h1>`; an element's text is ready to type and `Enter` saves it.
- **The map shows what the code says:** a type the analyser guessed is no longer shown as if written; a call inside a statement is not repeated as its own topic (detail level 5 shows it); a new topic hidden by the detail level raises the level so it can be seen; assignments are edited as their code.

## 2.8.1 — The same topic was added again
- After adding with a + button next to a topic, selecting its parent again added the same topic again, every time. The add request stayed stored and was replayed whenever the topic toolbar reappeared; it is now acted on once.

## 2.8 — Top-down tree, no accidental subtopics
- **Top-down tree:** a compact tree drawn from the top, with oval topics and straight lines, every parent centred above its children. In the view menu (next to Mind map and Tree) and in the layout menu of the map bar.
- **Tapping a topic no longer adds a subtopic.** Selecting a topic near the edge slides the map to show it; some phones send the tap's click a moment later, and it landed on the + button that had just appeared under the finger. A + button now acts only when the press started on it.
- A tap that just misses a topic is no longer taken as a double-tap on the empty space next to it (which adds a topic).
- **+ buttons in dense maps:** on a touch screen, a topic too small for its + buttons is zoomed in on just enough for them to fit, instead of the buttons going missing. In the top-down layouts the subtopic + sits beside the fold button, not under it.

## 2.7 — Tree layout, clearer + buttons, updates that arrive
- **Tree layout:** the map drawn as an indented outline, like a file tree — every topic below its parent, joined by elbow lines. Pick it in the view menu (next to Mind map) or in the layout menu of the map bar. In the tree, the + on the right adds a subtopic and the + below a sibling; double-tap to the right of a topic or just below it does the same.
- **+ buttons that say what they add:** the buttons around the selected topic (and Subtopic / Sibling in the topic toolbar) show a small picture of what they create — a box indented under the topic for a subtopic, a box next to it on the same branch for a sibling — with a + badge.
- **Updates arrive on their own:** a phone that kept an old version of the site (the old version waited until every tab was closed, which phones rarely do) now switches to the new one; the open tab offers to reload. The version is shown in the ⋯ menu and in Settings (number · commit · date) so you can check which one you have.

## 2.6 — Adding and touch control
- **+ handles** around the selected topic: + below adds a subtopic, + beside it a sibling (as in Mindomo); they never cover another topic.
- **The add panel offers only what fits** the language and the place: class members inside a class, `else`/`catch`/`case` only where they belong, no Switch or constants in Python, no statements at the top of Java/C# files, head elements inside `<head>`, list items inside lists, CSS properties only inside a rule. Every option is tested to give valid code in all six languages (checked with Python's own parser and Node for JavaScript).
- **A default pick:** what you choose in the panel becomes what + (and the + handles) adds straight away; the arrow next to + opens the list to change it, "Always ask" turns it off.
- **Smoother on phones:** panning a 240-topic map on a 4× slower phone went from about 20 to 60 fps on the test machine, pinching from 15 to 30; a pinch or a swipe that starts on a + or fold button works; a finger lost by the browser no longer blocks the next pinch; invisible fold buttons no longer catch taps; the add list opens without raising the on-screen keyboard.
- Fast typing on a code topic: Enter and Backspace typed before the add box has focus go to the box (Backspace used to delete the topic).
- Fixes: Python blocks added after a statement lost their indentation; new variables no longer clash with names in the code; imports in Java, Kotlin, C# and C++; a `case` added to a switch; class fields in JavaScript; C++ catch clauses.
- An open tab offers a new version of the site when one is published.

## 2.5 — HTML developer pass
- Nothing lost on the map: entities, text around inline tags, comments, style and script content.
- New HTML files start with the page skeleton; the HTML example is a working site (page, stylesheet, script).
- Building from the map: inside empty elements and `<body>`, plain text becomes `<p>`/`<li>`/`<option>`…, text is escaped, the add panel offers HTML elements and CSS properties.
- Form `submit` handlers run in the preview; the element card uses the stylesheet/script the page links.
- Typing right after Tab no longer loses text; on phones, fitting the map keeps it large enough to tap.

## 2.4 — Polish
- **Faster start:** the first download is 113 KB (gzipped) instead of 424 KB; on a slow phone the first paint comes after 1.3 s instead of 2.9 s. The code editor, its languages and the ZIP library load only when needed.
- **Accessible:** zero issues in an automated accessibility audit (axe-core) of all 28 screens in light and dark themes — readable contrast everywhere (status colours, muted text, map topics, the code editor), named dialogs, page landmarks and headings, keyboard access to code views. Map topics choose black or white text for the best contrast on their colour.
- **Robust:** an error screen with Reload / My projects instead of a blank page; an open tab reloads itself once if a new version of the site was published meanwhile.
- **Maintainable:** no unused code (the compiler now rejects it), the topic editor and mini map in their own files, an accessibility test (`npm run test:a11y`), and a GitHub workflow running the type check, the tests and the build on every push.
- **Correct translations:** generated C# is now compiled and run in the tests; bugs found that way fixed in C#, Java and C++ output (constructors and parent classes, `virtual`/`override`, typed lists, decimal counters, C++ output and exceptions).
- See [docs/POLISH_PLAN.md](docs/POLISH_PLAN.md) and [docs/POLISH_REPORT.md](docs/POLISH_REPORT.md).

## 2.3 — Editing from the topic
- **Topic cards:** a function's card changes its name, parameters (add, remove, reorder, types, defaults), return type and every call of it, in all six programming languages; conditions, loops, values, arguments and statements have cards too.
- **HTML + CSS + JavaScript together:** the element card has Attributes, Style and Behaviour tabs — CSS rules that apply to the element (editable, colour picker, new rules and classes), the JavaScript that uses it and new event handlers; stylesheets and scripts are created and linked automatically.
- Phone pass on a 320 px iPhone SE: toolbars, menus and cards fit; finger-sized targets.

## 2.2 — Practical editing and running
- Adding code anywhere: under a topic that cannot hold code, the code goes right after it; Tab, Enter or just typing; a hint shows what the text becomes.
- Mindomo-style double-click below a topic (subtopic) or beside it (sibling).
- Run everywhere: idea maps, and Java, Kotlin, C# and C++ translated to JavaScript; programs that read input ask for it.
- HTML attributes shown on topics and edited in a card; warnings and errors shown as messages on screen.

## 2.1 — Translation and testing rounds
- Language idioms translated between languages (string interpolation, list methods, lambdas, getters, interfaces, integer division…); lines that still need review are listed.
- Exploratory testing as different kinds of users, with each problem fixed and covered by a test.

## 2.0 — Restructure and redesign
- Eight languages with real support (HTML, CSS, JavaScript, Java, Kotlin, Python, C#, C++), a Mindomo-style mind-map engine, a slim workspace, phone and touch support, HTML/CSS generation and live preview, English interface, GitHub Pages deployment.
