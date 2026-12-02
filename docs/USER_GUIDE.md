# CodeMind user guide

## 1. The idea in one minute
CodeMind turns code into a colourful mind map in which every topic is linked to its line of code. Edit the map and the code follows (with a diff preview), or start from an idea map and generate code in Python, JavaScript, Java, Kotlin, C# or C++.

Supported languages: **HTML · CSS · JavaScript · Java · Kotlin · Python · C# · C++**.

No account is needed: projects are saved automatically in your browser. The interface is in English by default; Arabic (right-to-left) is available from the **More** menu.

## 2. Getting started
From **My projects**:
- **New idea map** — a central idea you branch out freely (brainstorming, planning, note-taking).
- **Map from code** — choose the language (Python, JavaScript, Java, Kotlin, C#, C++, HTML or CSS), start empty or from an example, and the map appears as you type.
- **Import** — files, a folder, a ZIP, a public GitHub repository, or XMind / FreeMind / OPML / Markdown / Mermaid maps.
- Or start from a **template**: ready-made idea maps and program maps that generate code.

## 3. The workspace
- **Top bar:** project name and save status, file language, the **Map · Split · Code** switcher, undo and redo, **Run**, **Generate code / Translate**, **Share**, and the **More** menu (import, export, live sync, dark mode, language, shortcuts, settings).
- **Side rail (top):** Outline, Files, Versions.
- **Side rail (bottom):** Details, Explain, Assistant, Checks — each opens as a side panel on demand.
- **Top of the map:** the view picker (mind map, flowchart, classes, calls, dependencies, sequence, pseudocode) and the toolbar for the selected topic.
- **Bottom of the map:** layout, detail level (code maps), fold/unfold, zoom, fit, mini map, search, presentation.

## 4. Building a map
| Action | How |
|---|---|
| Add a subtopic | `Tab`, the + button, or **double-click just below** a topic |
| Add a sibling topic | `Enter`, or **double-click just beside** a topic (left or right) |
| Edit the text | Double-click, `F2`, or just start typing |
| Fold / unfold a branch | `Space` or the circle next to the topic |
| Delete | `Delete` |
| Move around | Arrow keys |
| Move a topic | Drag it onto its new parent |
| Connect two topics with an arrow | "Connect to another topic", then click the second topic |
| Colour, shape, icon, note | Buttons in the selected topic's toolbar |
| Copy / paste / duplicate | `Ctrl+C` / `Ctrl+V` / `Ctrl+D` |
| Search | `Ctrl+F` |
| Fit to screen / zoom | `Ctrl+0` / `Ctrl +` and `Ctrl −`, or the wheel with `Ctrl` |
| Pan the canvas | Drag the background or scroll with the wheel |

**On a phone or tablet:**
| Action | Gesture |
|---|---|
| Select a topic | Tap |
| Edit the text | Double-tap |
| More actions (add, colour, fold, connect, delete…) | Long-press, or ⋯ in the topic toolbar |
| Move a topic | Long-press, then drag onto the new parent |
| Pan / zoom | Swipe / pinch with two fingers |
| Add a subtopic / sibling | Double-tap just below / just beside a topic |
| Zoom in on a spot | Double-tap the empty background |

On phones the panels (outline, details, explain, assistant, checks) open from the bottom navigation as sheets; tap outside a sheet to close it. CodeMind can be installed on the home screen from the browser's share/install menu.

**Layouts:** balanced (branches around the centre), branches right, branches left, org chart.

**Presentation:** the presentation button goes full screen and steps through the central topic and then each main branch (arrow keys or space; `Esc` to exit).

## 5. Choosing the language
- **In a code project** the language button in the top bar (and in the code header) shows the language of the open file. Changing it re-analyses the file and renames its extension (`main.py` → `main.kt`).
- **In an idea map** the language button next to **Generate code** chooses the language the map is turned into.
- **HTML** turns an idea map into a web page (sections and lists) with its **CSS** stylesheet; a program map becomes a page that runs the program and shows its output. Topics can also be typed as web code: `<button class="buy">Buy</button>`, `.buy`, `color: white`.
- For an HTML file, **Preview** shows the page live (the project's CSS and JavaScript files are applied).

## 6. From the map to code
Write topics in a code-like form and they become real elements:
- `if x > 3` → condition · `else` → otherwise
- `for i from 1 to 10` → loop
- `while n > 0` → while loop
- `def add(a: int, b: int) -> int` → function
- `class Account` → class · `print "Hello"` → output · `return x` → return

While you type a topic, a small label under it says what it will become: **Idea (text)** or **Code: If**, **Code: Output**… Or use "Insert code element". Press **Run** to run the program the map describes, or **Generate code** (the language button beside it chooses the language): the code appears together with a list of missing information and assumptions, and you can try running it, download it as a ZIP or add it to the project.

## 7. From code to the map
- In **Split** view the code and the map update together. Click a line to highlight its topic, or a topic to highlight its line.
- Detail level: **1** classes and functions · **2** structure · **3** logic (conditions and loops) · **4** details · **5** every line.
- Editing a topic (name, condition, value…) becomes a precise change to the code, previewed as a diff before it is applied.
- **Adding code:** select a topic and press `Tab` (or +), `Enter`, or simply start typing — a box opens where you type the code (`print(total)`, `if x > 0`, `<p>Hello</p>`, `color: red`) and it shows what it will become. Code added under a topic that cannot contain code (an import, a print, a variable, a `<meta>`) goes right after it. Added code is applied at once; `Ctrl+Z` undoes it.
- **HTML attributes:** every attribute is shown on its topic (`<meta name="viewport" content="…">`). Selecting an element opens its card: change any value, remove an attribute, add new ones, or edit the element's text, then **Save** — the code is updated.
- If something cannot be done, a message appears at the bottom of the screen explaining why.
- "Copy as an editable idea map" turns a code map into a free map that can be generated in another language.

## 8. Running and tracing
**Run** (`Ctrl+Enter`) executes the program in an isolated sandbox in the browser: Python (downloaded the first time) and JavaScript directly; **Java, Kotlin, C# and C++ are translated to JavaScript and run** (a note says so — very advanced programs can behave differently from a real compiler). In idea maps, Run runs the program the map describes. If the program reads input (`input()`, `prompt()`), type the values in **Program input**, one per line. In "Execution trace" step through the program: the current topic lights up on the map and variable values are shown.

## 9. Saving, exporting and sharing
- Projects are saved automatically; `Ctrl+S` saves a named version you can restore from the **Versions** panel.
- Export: PNG, JPG, SVG, PDF, print, JSON, Mermaid, Markdown, interactive HTML, OPML, FreeMind, XMind, ZIP.
- Sharing, cloud storage and the AI assistant require the CodeMind server to be running.
