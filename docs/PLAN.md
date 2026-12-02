# CodeMind restructure and redesign plan

## 1. Diagnosis: why the project felt "bad and impractical"

After studying, running and testing the code (81 passing tests), the conclusion was that **the engine was good; the problems were the product, the interface and the sprawl**:

| Problem | Effect |
|---|---|
| **20 languages** (R, MATLAB and SQL via pattern heuristics; Go, Rust, PHP, Ruby, Swift, Dart, Bash, C, TypeScript) | Complex code, `if (lang === …)` branches everywhere, uneven quality, larger bundle |
| **15 diagram types**, most of them overlapping (CFG ≈ flowchart, DFD, AST, ER, state, decision, architecture…) | A confusing menu; users didn't know what to pick |
| **The mind map was not a mind map**: tiny 12px nodes drawn as a flowchart (React Flow) | Looked nothing like a mind-mapping tool; hard to read and edit |
| A crowded workspace: 14 top-bar buttons, 6 right-hand tabs (cut off), 7 bottom tabs, two toolbars above the map | Visual noise; the map got less than a third of the screen |
| A large, empty bottom panel always open | Wasted space |
| Node editing through a side form instead of in place | Slow, interrupts the flow |
| A flat folder structure (`ui/` with 15 mixed files, `pages/Pages.tsx` holding 6 pages) | Hard to maintain and extend |

## 2. Reference: the Mindomo experience

What we take from Mindomo (without copying its identity):

- A **central topic** in the middle, with **coloured** main branches — one colour per branch — drawn as **organic curves** that taper from the centre outwards.
- **Several layouts**: balanced map (left and right), right only, left only, org chart (downwards).
- **Keyboard first**: `Tab` child, `Enter` sibling, `F2` or just typing to edit, `Space` fold/unfold, `Delete` remove, arrows to navigate.
- A **contextual toolbar** for the selected topic (add child/sibling, colour, icon, note, fold, delete).
- An **outline view**: an editable tree list next to the map.
- **Presentation mode**: step through the branches one by one.
- A **calm interface**: slim top bar, side panels only on demand, floating zoom controls.
- **Smooth motion**: animated transitions when adding, folding or rearranging.

## 3. Decisions

### Languages (8 only)
`HTML · CSS · JavaScript · Java · Kotlin · Python · C# · C++`

| Language | Analysis (Tree-sitter) | Generation from the map | Run in the browser |
|---|---|---|---|
| Python | Full | ✅ | ✅ (Pyodide) |
| JavaScript | Full | ✅ | ✅ |
| Java | Full | ✅ | — |
| Kotlin | Full | ✅ **(new)** | — |
| C# | Full | ✅ | — |
| C++ | Full | ✅ | — |
| HTML | Element structure | — | — |
| CSS | Rules and selectors | — | — |

Removed: TypeScript, C, Go, Rust, PHP, Ruby, Swift, Dart, Bash, R, MATLAB, SQL — with their grammars, samples and generator branches (the heuristic analyzer `heuristic.ts` was deleted entirely).

### Views (7 instead of 15)
1. **Mind map** (the new engine, the core of the product)
2. **Flowchart** of a function
3. **Class diagram**
4. **Call graph**
5. **File dependencies**
6. **Sequence diagram**
7. **Pseudocode** (readable algorithm)

### New folder structure

```
src/
  main.tsx
  app/                 shell and routing
  core/                conversion engine (plain TypeScript, no React)
    languages/         one file per language + index.ts (registry)
    types.ts labels.ts parser.ts analyze.ts detect.ts
    codegen.ts sync.ts diagrams.ts formats.ts explain.ts lint.ts
  engine/              analysis Web Worker + RPC client
  runtime/             sandboxed code runner
  state/               store.ts (Zustand) · actions.ts · storage.ts
  features/
    mindmap/           ★ the new mind-map engine: layout, branches, topics, toolbar, outline, presentation
    diagrams/          the other diagrams (React Flow + ELK)
    editor/            CodeMirror code editor
    workspace/         workspace: top bar, inspector, console
    assistant/         AI assistant
    io/                import, export, generation, diff preview
    projects/          dashboard and templates
    learn/             learning mode
    pages/             settings, account, guide, help
    landing/           home page
  shared/              shared UI components, i18n, api, colours and icons
server/                server (unchanged apart from clean-ups)
```

## 4. Execution phases

1. **Upload the original project** to GitHub as-is (a baseline to compare against). ✅
2. **Cut the engine down to 8 languages**: split language registry, remove dead paths from analysis, generation and sync, add a Kotlin generator, update grammars, samples and tests. ✅
3. **Restructure** into the folders above and update every import. ✅
4. **New mind-map engine** (custom SVG + HTML instead of React Flow for the map): ✅
   - O(n) tree layout: balanced / right / left / down
   - Tapered curved branches, one colour per main branch
   - Hierarchical topic sizes (central, main, sub-topic) with element-type icons
   - Smooth zoom/pan with wheel and touch, automatic fit
   - In-place editing, Mindomo shortcuts, drag to reparent, contextual toolbar, folding with counters
   - Outline view and presentation mode
5. **Redesign the workspace and pages**: slim top bar, Map | Split | Code switcher, inspector on demand, console that slides in when running, new home page, dashboard and templates. ✅
6. **Verify**: Vitest unit tests, type checking, build, Playwright screenshots and acceptance test, documentation, push. ✅
7. **English by default**: English interface, English README and documentation; Arabic kept as an optional UI language. ✅
