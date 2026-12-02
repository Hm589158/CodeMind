import { useEffect, useRef } from 'react';
import { EditorState, StateEffect, StateField, RangeSetBuilder, Compartment, type Extension } from '@codemirror/state';
import { EditorView, Decoration, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, type DecorationSet } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { autocompletion, completionKeymap, closeBrackets, closeBracketsKeymap, completeAnyWord } from '@codemirror/autocomplete';
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, syntaxHighlighting, defaultHighlightStyle, StreamLanguage, indentUnit } from '@codemirror/language';
import { lintGutter, setDiagnostics, type Diagnostic as CMDiag } from '@codemirror/lint';
import { oneDark } from '@codemirror/theme-one-dark';
import { python } from '@codemirror/lang-python';
import { javascript } from '@codemirror/lang-javascript';
import { java } from '@codemirror/lang-java';
import { cpp } from '@codemirror/lang-cpp';
import { rust } from '@codemirror/lang-rust';
import { php } from '@codemirror/lang-php';
import { sql } from '@codemirror/lang-sql';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { go } from '@codemirror/lang-go';
import { csharp, kotlin, dart } from '@codemirror/legacy-modes/mode/clike';
import { swift } from '@codemirror/legacy-modes/mode/swift';
import { ruby } from '@codemirror/legacy-modes/mode/ruby';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { r } from '@codemirror/legacy-modes/mode/r';
import { octave } from '@codemirror/legacy-modes/mode/octave';
import type { Diagnostic } from '../core/types';
import { LANG_BY_ID } from '../core/languages';

function langExt(id: string): Extension {
  switch (id) {
    case 'python': return python();
    case 'javascript': return javascript({ jsx: true });
    case 'typescript': return javascript({ typescript: true, jsx: true });
    case 'java': return java();
    case 'c': case 'cpp': return cpp();
    case 'rust': return rust();
    case 'php': return php();
    case 'sql': return sql();
    case 'html': return html();
    case 'css': return css();
    case 'go': return go();
    case 'csharp': return StreamLanguage.define(csharp);
    case 'kotlin': return StreamLanguage.define(kotlin);
    case 'dart': return StreamLanguage.define(dart);
    case 'swift': return StreamLanguage.define(swift);
    case 'ruby': return StreamLanguage.define(ruby);
    case 'bash': return StreamLanguage.define(shell);
    case 'r': return StreamLanguage.define(r);
    case 'matlab': return StreamLanguage.define(octave);
    default: return [];
  }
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
  highlight?: { from: number; to: number } | null;
  traceLine?: number | null;
  diagnostics?: Diagnostic[];
  readOnly?: boolean;
  rtlUI?: boolean;
}

export function CodeEditor({ value, lang, dark, onChange, onCursor, highlight, traceLine, diagnostics, readOnly }: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const langC = useRef(new Compartment());
  const themeC = useRef(new Compartment());
  const roC = useRef(new Compartment());
  const cbs = useRef({ onChange, onCursor });
  cbs.current = { onChange, onCursor };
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
          langC.current.of(langExt(lang)), themeC.current.of(dark ? oneDark : []), roC.current.of(EditorState.readOnly.of(!!readOnly)),
          hlField,
          EditorView.contentAttributes.of({ dir: 'ltr', 'aria-label': 'code editor' }),
          EditorView.theme({ '&': { direction: 'ltr', textAlign: 'left', background: 'var(--panel)' }, '.cm-gutters': { background: 'var(--panel)', borderColor: 'var(--line)' } }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !external.current) cbs.current.onChange?.(u.state.doc.toString());
            if (u.selectionSet && u.transactions.some((t) => t.isUserEvent('select') || t.isUserEvent('select.pointer'))) cbs.current.onCursor?.(u.state.selection.main.head);
          }),
        ],
      }),
    });
    view.current = v;
    return () => v.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { view.current?.dispatch({ effects: langC.current.reconfigure(langExt(lang)) }); }, [lang]);
  useEffect(() => { view.current?.dispatch({ effects: themeC.current.reconfigure(dark ? oneDark : []) }); }, [dark]);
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
