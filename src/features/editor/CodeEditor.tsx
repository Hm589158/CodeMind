import { useEffect, useRef } from 'react';
import { EditorState, StateEffect, StateField, RangeSetBuilder, Compartment, Prec, type Extension } from '@codemirror/state';
import { EditorView, Decoration, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, type DecorationSet } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { autocompletion, completionKeymap, closeBrackets, closeBracketsKeymap, completeAnyWord } from '@codemirror/autocomplete';
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, syntaxHighlighting, defaultHighlightStyle, StreamLanguage, indentUnit } from '@codemirror/language';
import { lintGutter, setDiagnostics, type Diagnostic as CMDiag } from '@codemirror/lint';
import { oneDark } from '@codemirror/theme-one-dark';
import { HighlightStyle } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import type { Diagnostic } from '../../core/types';
import { LANG_BY_ID } from '../../core/languages';

/** Syntax highlighting for the 8 supported languages, each downloaded only when a file of that language is shown. */
/** One Dark with colours brightened just enough for readable contrast (WCAG AA) on its background. */
const darkTheme: Extension = [
  oneDark,
  Prec.highest(EditorView.theme({ '.cm-gutters, .cm-gutterElement': { color: '#A2AABA' }, '.cm-activeLineGutter': { color: '#D7DCE6' } }, { dark: true })),
  Prec.high(syntaxHighlighting(HighlightStyle.define([
    { tag: [tags.name, tags.deleted, tags.character, tags.propertyName, tags.macroName], color: '#F0919A' },
    { tag: [tags.comment, tags.lineComment, tags.blockComment], color: '#B0B7C6', fontStyle: 'italic' },
    { tag: [tags.meta, tags.processingInstruction], color: '#A2AABA' },
    { tag: [tags.keyword, tags.controlKeyword, tags.definitionKeyword, tags.moduleKeyword, tags.operatorKeyword], color: '#D49BEA' },
  ]))),
];
/** Light highlighting with darker comments and strings than the default, for contrast. */
const lightTheme: Extension = Prec.high(syntaxHighlighting(HighlightStyle.define([
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: '#4A5063', fontStyle: 'italic' },
  { tag: tags.string, color: '#A11D2B' },
  { tag: [tags.meta, tags.processingInstruction], color: '#5E6579' },
])));

const LANG_CACHE = new Map<string, Promise<Extension>>();
function loadLang(id: string): Promise<Extension> {
  if (!LANG_CACHE.has(id)) {
    const p: Promise<Extension> = (() => {
      switch (id) {
        case 'python': return import('@codemirror/lang-python').then((m) => m.python());
        case 'javascript': return import('@codemirror/lang-javascript').then((m) => m.javascript({ jsx: true }));
        case 'java': return import('@codemirror/lang-java').then((m) => m.java());
        case 'kotlin': return import('@codemirror/legacy-modes/mode/clike').then((m) => StreamLanguage.define(m.kotlin));
        case 'csharp': return import('@codemirror/legacy-modes/mode/clike').then((m) => StreamLanguage.define(m.csharp));
        case 'cpp': return import('@codemirror/lang-cpp').then((m) => m.cpp());
        case 'html': return import('@codemirror/lang-html').then((m) => m.html());
        case 'css': return import('@codemirror/lang-css').then((m) => m.css());
        default: return Promise.resolve([] as Extension);
      }
    })().catch(() => [] as Extension);
    LANG_CACHE.set(id, p);
  }
  return LANG_CACHE.get(id)!;
}

const setHl = StateEffect.define<{ from: number; to: number; trace?: number } | null>();
const hlField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) if (e.is(setHl)) {
      if (!e.value) return Decoration.none;
      const b = new RangeSetBuilder<Decoration>();
      const { from, to, trace } = e.value;
      const doc = tr.state.doc;
      if (trace !== undefined && trace >= 1 && trace <= doc.lines) {
        const l = doc.line(trace);
        b.add(l.from, l.from, Decoration.line({ class: 'cm-trace-line' }));
        return b.finish();
      }
      const f = Math.max(0, Math.min(from, doc.length)), t = Math.max(f, Math.min(to, doc.length));
      const l1 = doc.lineAt(f).number, l2 = doc.lineAt(t).number;
      const ranges: [number, number, Decoration][] = [];
      for (let i = l1; i <= l2 && i - l1 < 400; i++) { const l = doc.line(i); ranges.push([l.from, l.from, Decoration.line({ class: 'cm-node-hl-line' })]); }
      if (t > f) ranges.push([f, t, Decoration.mark({ class: 'cm-node-hl' })]);
      ranges.sort((a, c) => a[0] - c[0] || (a[1] === a[0] ? -1 : 1));
      for (const [a, c, d] of ranges) b.add(a, c, d);
      return b.finish();
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export interface CodeEditorProps {
  value: string;
  lang: string;
  dark: boolean;
  onChange?: (v: string) => void;
  onCursor?: (offset: number) => void;
  /** where the caret is after the user typed (the map follows it once the code is analysed again) */
  onType?: (offset: number) => void;
  highlight?: { from: number; to: number } | null;
  traceLine?: number | null;
  diagnostics?: Diagnostic[];
  readOnly?: boolean;
  rtlUI?: boolean;
}

export function CodeEditor({ value, lang, dark, onChange, onCursor, onType, highlight, traceLine, diagnostics, readOnly }: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const langC = useRef(new Compartment());
  const themeC = useRef(new Compartment());
  const roC = useRef(new Compartment());
  const cbs = useRef({ onChange, onCursor, onType });
  cbs.current = { onChange, onCursor, onType };
  const external = useRef(false);

  useEffect(() => {
    const spec = LANG_BY_ID[lang];
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(), foldGutter(), lintGutter(), highlightActiveLineGutter(), history(), drawSelection(), indentOnInput(), bracketMatching(), closeBrackets(),
          autocompletion({ override: undefined }), EditorState.languageData.of(() => [{ autocomplete: completeAnyWord }]),
          highlightActiveLine(), highlightSelectionMatches(), syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          indentUnit.of(spec?.indent || '    '),
          keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, ...foldKeymap, ...completionKeymap, indentWithTab]),
          langC.current.of([]), themeC.current.of(dark ? darkTheme : lightTheme), roC.current.of(EditorState.readOnly.of(!!readOnly)),
          hlField,
          EditorView.contentAttributes.of({ dir: 'ltr', 'aria-label': 'code editor', tabindex: '0' }),
          EditorView.theme({ '&': { direction: 'ltr', textAlign: 'left', background: 'var(--panel)' }, '.cm-gutters': { background: 'var(--panel)', borderColor: 'var(--line)' } }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !external.current) { cbs.current.onChange?.(u.state.doc.toString()); cbs.current.onType?.(u.state.selection.main.head); }
            if (u.selectionSet && u.transactions.some((t) => t.isUserEvent('select') || t.isUserEvent('select.pointer'))) cbs.current.onCursor?.(u.state.selection.main.head);
          }),
        ],
      }),
    });
    view.current = v;
    return () => v.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let live = true;
    loadLang(lang).then((ext) => { if (live) view.current?.dispatch({ effects: langC.current.reconfigure(ext) }); });
    return () => { live = false; };
  }, [lang]);
  useEffect(() => { view.current?.dispatch({ effects: themeC.current.reconfigure(dark ? darkTheme : lightTheme) }); }, [dark]);
  useEffect(() => { view.current?.dispatch({ effects: roC.current.reconfigure(EditorState.readOnly.of(!!readOnly)) }); }, [readOnly]);
  useEffect(() => {
    const v = view.current; if (!v) return;
    const cur = v.state.doc.toString();
    if (cur !== value) {
      external.current = true;
      // minimal replacement keeps cursor/scroll stable when the map patches the code
      let s = 0; while (s < cur.length && s < value.length && cur[s] === value[s]) s++;
      let e1 = cur.length, e2 = value.length;
      while (e1 > s && e2 > s && cur[e1 - 1] === value[e2 - 1]) { e1--; e2--; }
      v.dispatch({ changes: { from: s, to: e1, insert: value.slice(s, e2) } });
      external.current = false;
    }
  }, [value]);
  useEffect(() => {
    const v = view.current; if (!v) return;
    if (traceLine) { v.dispatch({ effects: [setHl.of({ from: 0, to: 0, trace: traceLine })] }); const l = v.state.doc.line(Math.min(traceLine, v.state.doc.lines)); v.dispatch({ effects: EditorView.scrollIntoView(l.from, { y: 'center' }) }); return; }
    v.dispatch({ effects: setHl.of(highlight || null) });
    if (highlight) v.dispatch({ effects: EditorView.scrollIntoView(Math.min(highlight.from, v.state.doc.length), { y: 'nearest', yMargin: 60 }) });
  }, [highlight?.from, highlight?.to, traceLine]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const v = view.current; if (!v) return;
    const doc = v.state.doc;
    const ds: CMDiag[] = (diagnostics || []).filter((d) => d.severity !== 'info').map((d) => {
      const l1 = doc.line(Math.min(d.line + 1, doc.lines));
      const from = Math.min(l1.from + d.col, l1.to);
      const l2 = doc.line(Math.min((d.endLine ?? d.line) + 1, doc.lines));
      const to = Math.max(from, Math.min(l2.from + (d.endCol ?? d.col + 1), l2.to));
      return { from, to: to === from ? Math.min(from + 1, doc.length) : to, severity: d.severity === 'error' ? 'error' : 'warning', message: d.message + (d.hint ? ` — ${d.hint}` : '') };
    });
    v.dispatch(setDiagnostics(v.state, ds));
  }, [diagnostics]);

  return <div ref={host} className="h-full min-h-0 overflow-hidden" />;
}
