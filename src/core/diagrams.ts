import type { CNode, Edge, Kind } from './types';
import { LEVEL_OF, walk, findNode } from './types';
import { labelOf, paramsText } from './labels';
import { pseudocode, type UILang } from './explain';
import { canonicalLabel } from './formats';

/** Diagram types offered by the workspace. */
export const DIAGRAMS = [
  { id: 'mindmap', ar: 'خريطة ذهنية', en: 'Mind map', render: 'mind' },
  { id: 'flowchart', ar: 'مخطط انسيابي', en: 'Flowchart', render: 'flow' },
  { id: 'class', ar: 'مخطط الأصناف', en: 'Class diagram', render: 'flow' },
  { id: 'callgraph', ar: 'استدعاءات الدوال', en: 'Call graph', render: 'flow' },
  { id: 'deps', ar: 'التبعيات بين الملفات', en: 'File dependencies', render: 'flow' },
  { id: 'sequence', ar: 'مخطط تسلسلي', en: 'Sequence diagram', render: 'mermaid' },
  { id: 'pseudo', ar: 'خوارزمية (شبه كود)', en: 'Pseudocode', render: 'text' },
] as const;
export type DiagramId = (typeof DIAGRAMS)[number]['id'];

export interface GNode {
  id: string;
  label: string;
  kind: Kind | 'start' | 'end' | 'decision' | 'process' | 'data' | 'file' | 'layer' | 'ast' | 'var';
  ref?: string;              // IR node id
  sub?: string[];            // record rows (class diagram)
  depth?: number;
  parent?: string;
  collapsed?: boolean;
  childCount?: number;
  ui?: CNode['ui'];
}
export interface GEdge { id: string; source: string; target: string; label?: string; type?: string; dashed?: boolean }
export interface Graph { nodes: GNode[]; edges: GEdge[]; layout: 'tree' | 'layered' | 'force'; direction?: 'RIGHT' | 'DOWN'; mermaid?: string; text?: string; empty?: string }

let eid = 0;
const E = (source: string, target: string, label?: string, type?: string, dashed?: boolean): GEdge => ({ id: `e${++eid}_${source}_${target}`.slice(0, 200), source, target, label, type, dashed });

function visibleAt(n: CNode, level: number, parent: CNode | null): boolean {
  if (n.kind === 'comment') return level >= 5;
  let lv = LEVEL_OF[n.kind] ?? 5;
  if (n.kind === 'function' && parent && !['file', 'program', 'module'].includes(parent.kind)) lv = 2;
  if ((n.kind === 'variable' || n.kind === 'constant') && parent && ['file', 'program', 'module'].includes(parent.kind)) lv = 2;
  // a CSS rule's declarations are what the rule is: shown with the logic level, not only at full detail
  if (n.kind === 'statement' && parent?.kind === 'rule') lv = 3;
  if (n.props.inline) lv = 5; // a call inside a statement repeats that statement's text: shown only at full detail
  if (n.origin === 'map' || n.origin === 'ai' || n.origin === 'import') lv = Math.min(lv, 1); // user-made nodes are always visible
  return lv <= level;
}

/** Mind map tree, filtered by detail level 1–5 and collapsed state. */
export function mindmap(root: CNode, level: number, collapsed: Set<string>, showHtmlAttributes = true): Graph {
  const nodes: GNode[] = [];
  const edges: GEdge[] = [];
  const rec = (n: CNode, parentVisible: string | null, parent: CNode | null, depth: number) => {
    const show = !parent || visibleAt(n, level, parent);
    let myId = parentVisible;
    if (show) {
      const visibleKids = countVisible(n, level);
      const label = !showHtmlAttributes && n.kind === 'element'
        ? `<${n.props.tag || n.name?.split(/[#.]/)[0] || 'element'}>`
        : n.label || labelOf(n);
      nodes.push({ id: n.id, label, kind: n.kind, ref: n.id, depth, parent: parentVisible || undefined, collapsed: collapsed.has(n.id), childCount: visibleKids, ui: n.ui });
      if (parentVisible) edges.push(E(parentVisible, n.id, undefined, 'tree'));
      myId = n.id;
      if (collapsed.has(n.id)) return;
    }
    for (const c of n.children) rec(c, myId, n, show ? depth + 1 : depth);
  };
  rec(root, null, null, 0);
  return { nodes, edges, layout: 'tree', direction: 'RIGHT' };
}

function countVisible(n: CNode, level: number): number {
  let c = 0;
  for (const k of n.children) { if (visibleAt(k, level, n)) c++; else c += countVisible(k, level); }
  return c;
}

const FN: Kind[] = ['function', 'method', 'constructor'];
const CLS: Kind[] = ['class', 'struct', 'interface', 'enum', 'table'];

function stmts(n: CNode) { return n.children.filter((c) => !c.props.inline && c.kind !== 'comment' && c.kind !== 'elif' && c.kind !== 'else' && c.kind !== 'catch' && c.kind !== 'finally'); }

/** Flowchart for a function (or the program's top-level statements). */
export function flowchart(scope: CNode): Graph {
  const nodes: GNode[] = [];
  const edges: GEdge[] = [];
  let k = 0;
  const add = (kind: GNode['kind'], label: string, ref?: string) => { const id = `f${k++}`; nodes.push({ id, label, kind, ref }); return id; };
  const start = add('start', FN.includes(scope.kind) ? `▶ ${scope.name || 'start'}(${paramsText(scope)})` : '▶ Start', scope.id);
  const end = add('end', '■ End');
  // returns a list of "open" exits (node id + optional edge label)
  type Exit = { id: string; label?: string };
  const seq = (list: CNode[], entry: Exit[], loopCtx?: { head: string; exits: Exit[] }): Exit[] => {
    let cur = entry;
    for (const s of list) {
      if (FN.includes(s.kind) || CLS.includes(s.kind) || s.kind === 'import') continue;
      cur = one(s, cur, loopCtx);
    }
    return cur;
  };
  const link = (from: Exit[], to: string) => from.forEach((f) => edges.push(E(f.id, to, f.label)));
  const one = (s: CNode, entry: Exit[], loopCtx?: { head: string; exits: Exit[] }): Exit[] => {
    switch (s.kind) {
      case 'if': {
        const d = add('decision', s.props.condition || '?', s.id);
        link(entry, d);
        const outs = seq(stmts(s), [{ id: d, label: 'yes' }], loopCtx);
        let pending: Exit = { id: d, label: 'no' };
        const exits = [...outs];
        let hasElse = false;
        for (const b of s.children.filter((c) => c.kind === 'elif' || c.kind === 'else')) {
          if (b.kind === 'elif') {
            const d2 = add('decision', b.props.condition || '?', b.id);
            link([pending], d2);
            exits.push(...seq(stmts(b), [{ id: d2, label: 'yes' }], loopCtx));
            pending = { id: d2, label: 'no' };
          } else { hasElse = true; exits.push(...seq(stmts(b), [pending], loopCtx)); }
        }
        if (!hasElse) exits.push(pending);
        return exits;
      }
      case 'for': case 'while': {
        const d = add('decision', s.kind === 'for' ? `for ${s.props.header || `${s.props.iterVar} in ${s.props.iterable}`}` : `while ${s.props.condition}`, s.id);
        link(entry, d);
        const ctx = { head: d, exits: [] as Exit[] };
        const body = seq(stmts(s), [{ id: d, label: s.kind === 'for' ? 'next' : 'yes' }], ctx);
        link(body, d);
        return [{ id: d, label: s.kind === 'for' ? 'done' : 'no' }, ...ctx.exits];
      }
      case 'return': case 'throw': {
        const p = add(s.kind === 'return' ? 'end' : 'process', s.label || s.kind, s.id);
        link(entry, p);
        edges.push(E(p, end, undefined, undefined, true));
        return [];
      }
      case 'break': { const p = add('process', 'break', s.id); link(entry, p); loopCtx?.exits.push({ id: p }); return []; }
      case 'continue': { const p = add('process', 'continue', s.id); link(entry, p); if (loopCtx) edges.push(E(p, loopCtx.head)); return []; }
      case 'try': {
        const p = add('process', 'try', s.id); link(entry, p);
        const out = seq(stmts(s), [{ id: p }], loopCtx);
        for (const h of s.children.filter((c) => c.kind === 'catch')) out.push(...seq(stmts(h), [{ id: p, label: `⚠ ${h.props.exception || 'error'}` }], loopCtx));
        const fin = s.children.find((c) => c.kind === 'finally');
        return fin ? seq(stmts(fin), out, loopCtx) : out;
      }
      case 'switch': {
        const d = add('decision', `switch ${s.props.condition}`, s.id); link(entry, d);
        const outs: Exit[] = [];
        for (const c of s.children.filter((x) => x.kind === 'case')) outs.push(...seq(stmts(c), [{ id: d, label: c.props.condition }], loopCtx));
        return outs.length ? outs : [{ id: d }];
      }
      default: {
        const p = add(s.kind === 'io' ? 'data' : 'process', s.label || labelOf(s), s.id);
        link(entry, p);
        return [{ id: p }];
      }
    }
  };
  const outs = seq(stmts(scope), [{ id: start }]);
  link(outs, end);
  return { nodes, edges, layout: 'layered', direction: 'DOWN' };
}

export function callGraph(roots: CNode[], edges: Edge[]): Graph {
  const nodes: GNode[] = [];
  const ids = new Set<string>();
  for (const r of roots) walk(r, (n) => { if (FN.includes(n.kind) || n.kind === 'file') { nodes.push({ id: n.id, label: n.kind === 'file' ? `📄 ${n.name}` : `${n.name}()`, kind: n.kind, ref: n.id }); ids.add(n.id); } });
  const es = edges.filter((e) => e.type === 'calls' && ids.has(e.from) && ids.has(e.to)).map((e) => E(e.from, e.to, 'calls'));
  const used = new Set(es.flatMap((e) => [e.source, e.target]));
  return { nodes: nodes.filter((n) => used.has(n.id) || n.kind !== 'file'), edges: es, layout: 'layered', direction: 'RIGHT', empty: es.length ? undefined : 'no-calls' };
}

export function classDiagram(roots: CNode[], edges: Edge[]): Graph {
  const nodes: GNode[] = [];
  const ids = new Set<string>();
  for (const r of roots) walk(r, (n) => {
    if (!CLS.includes(n.kind) || n.name?.startsWith('impl ')) return;
    const fields = n.children.filter((c) => c.kind === 'field' || c.kind === 'variable' || c.kind === 'constant').map((f) => `${f.props.isStatic ? '_' : ''}${f.name}${f.props.dataType ? ': ' + f.props.dataType : ''}`);
    for (const extra of n.props.names || []) if (!fields.some((f) => f.startsWith(extra))) fields.push(extra);
    for (const c of n.props.columns || []) if (!fields.some((f) => f.startsWith(c.name))) fields.push(`${c.pk ? '🔑 ' : ''}${c.name}: ${c.type}`);
    const methods = n.children.filter((c) => FN.includes(c.kind)).map((m) => `${m.kind === 'constructor' ? '«create» ' : ''}${m.name || 'init'}(${paramsText(m)})${m.props.returnType ? ': ' + m.props.returnType : ''}`);
    // methods defined in impl blocks / go receivers
    nodes.push({ id: n.id, label: `${n.kind === 'class' ? '' : `«${n.kind}» `}${n.name}`, kind: n.kind, ref: n.id, sub: [...fields, '—', ...methods] });
    ids.add(n.id);
  });
  for (const e of edges) if (e.type === 'memberOf' && ids.has(e.to)) {
    const host = nodes.find((x) => x.id === e.to)!;
    for (const r of roots) { const m = findNode(r, e.from); if (m) { if (m.kind === 'class') m.children.filter((c) => FN.includes(c.kind)).forEach((c) => host.sub!.push(`${c.name}(${paramsText(c)})`)); else host.sub!.push(`${m.name}(${paramsText(m)})`); } }
  }
  const es = edges.filter((e) => (e.type === 'inherits' || e.type === 'fk') && ids.has(e.from) && ids.has(e.to)).map((e) => E(e.from, e.to, e.type === 'fk' ? e.label : 'extends', e.type));
  return { nodes, edges: es, layout: 'layered', direction: 'DOWN', empty: nodes.length ? undefined : 'no-classes' };
}

export function dependencyGraph(files: { root: CNode; edges: Edge[] }[]): Graph {
  const nodes: GNode[] = [];
  const es: GEdge[] = [];
  const byModule = new Map<string, string>();
  for (const f of files) {
    nodes.push({ id: 'file:' + f.root.id, label: `📄 ${f.root.name}`, kind: 'file', ref: f.root.id });
    const base = (f.root.name || '').replace(/\.[^.]+$/, '').split('/').pop()!;
    byModule.set(base, 'file:' + f.root.id);
    byModule.set((f.root.name || '').replace(/\.[^.]+$/, '').replace(/\//g, '.'), 'file:' + f.root.id);
  }
  for (const f of files) {
    for (const imp of f.root.children.filter((c) => c.kind === 'import')) {
      const mod = (imp.props.module || '').replace(/^\.\/|^\.\.\//, '').replace(/\.(js|ts|py|h|hpp)$/, '');
      const local = byModule.get(mod) || byModule.get(mod.split(/[./]/).pop() || '');
      if (local) es.push(E('file:' + f.root.id, local, 'imports'));
      else {
        const ext = 'ext:' + mod;
        if (!nodes.some((n) => n.id === ext)) nodes.push({ id: ext, label: `📦 ${mod}`, kind: 'import' });
        es.push(E('file:' + f.root.id, ext, 'uses', undefined, true));
      }
    }
  }
  return { nodes, edges: es, layout: 'layered', direction: 'RIGHT' };
}

// ------------------------------------------------------------- mermaid based

const mm = (s: string) => s.replace(/["`]/g, "'").replace(/[\n\r]+/g, ' ').slice(0, 60);
// ids are prefixed so names such as Rect, End or Loop never collide with Mermaid keywords
const mid = (s: string) => 'n_' + (s.replace(/[^\w]/g, '_') || 'x');

export function sequenceDiagram(roots: CNode[], edges: Edge[]): Graph {
  const lines = ['sequenceDiagram', '  autonumber', '  actor User'];
  const fnOwner = new Map<string, string>();
  for (const r of roots) walk(r, (n, p) => { if (FN.includes(n.kind)) fnOwner.set(n.id, p && CLS.includes(p.kind) ? p.name || 'obj' : (r.name || 'main').replace(/\.\w+$/, '')); });
  const fnByName = new Map<string, CNode>();
  for (const r of roots) walk(r, (n) => { if (FN.includes(n.kind) && n.name) fnByName.set(n.name, n); });
  const entry = roots.flatMap((r) => r.children);
  const participants = new Set<string>();
  const body: string[] = [];
  let count = 0;
  const visit = (scope: CNode, caller: string, depth: number, stack: Set<string>) => {
    walk(scope, (n) => {
      if (count > 80) return false;
      if (n !== scope && (FN.includes(n.kind) || CLS.includes(n.kind))) return false;
      if (n.kind === 'io') { body.push(`  ${mid(caller)}->>User: ${mm(n.props.direction === 'in' ? 'input ' + (n.name || '') : 'print ' + (n.props.args || ''))}`); count++; return; }
      if (n.kind === 'call') {
        const short = (n.props.callee || '').replace(/^new\s+/, '').split(/\.|->|::/).pop() || '';
        const target = fnByName.get(short) || null;
        const cls = roots.map((r) => findNode(r, '')).length ? null : null; void cls;
        const isCtor = /^new\s|^[A-Z]/.test(n.props.callee || '') && !target;
        const callee = target ? fnOwner.get(target.id) || 'main' : isCtor ? short : null;
        if (!callee) return;
        participants.add(callee); participants.add(caller);
        body.push(`  ${mid(caller)}->>+${mid(callee)}: ${mm((isCtor ? 'new ' : '') + short + '(' + (n.props.args || '') + ')')}`);
        count++;
        if (target && depth < 4 && !stack.has(target.id)) { stack.add(target.id); visit(target, callee, depth + 1, stack); stack.delete(target.id); }
        body.push(`  ${mid(callee)}-->>-${mid(caller)}: return`);
      }
    });
  };
  const mainName = (roots[0]?.name || 'main').replace(/\.\w+$/, '');
  participants.add(mainName);
  const mainFn = fnByName.get('main') || fnByName.get('Main');
  for (const n of entry) if (!FN.includes(n.kind) && !CLS.includes(n.kind)) visit(n, mainName, 0, new Set());
  if (mainFn && body.length < 3) visit(mainFn, mainName, 0, new Set([mainFn.id]));
  void edges;
  for (const p of participants) lines.push(`  participant ${mid(p)} as ${mm(p)}`);
  lines.push(...body);
  return { nodes: [], edges: [], layout: 'layered', mermaid: lines.join('\n'), empty: body.length ? undefined : 'no-calls' };
}

export function pseudoGraph(root: CNode, lang: UILang): Graph {
  return { nodes: [], edges: [], layout: 'layered', text: pseudocode(root, lang) };
}

/** Mermaid export of a mind map (works with Mermaid "mindmap"). */
export function toMermaidMindmap(root: CNode): string {
  const out = ['mindmap', `  root((${mm(root.name || 'program')}))`];
  let k = 0;
  const rec = (n: CNode, d: number) => { for (const c of n.children) { if (c.props.inline || c.kind === 'comment') continue; out.push(`${'  '.repeat(d + 2)}n${++k}["${canonicalLabel(c).replace(/"/g, '#quot;').replace(/[\n\r]+/g, ' ')}"]`); rec(c, d + 1); } };
  rec(root, 0);
  return out.join('\n');
}

export function toMermaidFlow(g: Graph): string {
  const out = [`flowchart ${g.direction === 'RIGHT' ? 'LR' : 'TD'}`];
  for (const n of g.nodes) {
    const l = mm(n.label.replace(/\n/g, ' '));
    out.push(`  ${mid(n.id)}${n.kind === 'decision' ? `{"${l}"}` : n.kind === 'start' || n.kind === 'end' ? `(["${l}"])` : n.kind === 'data' ? `[/"${l}"/]` : `["${l}"]`}`);
  }
  for (const e of g.edges) out.push(`  ${mid(e.source)} ${e.dashed ? '-.->' : '-->'}${e.label ? `|${mm(e.label)}|` : ''} ${mid(e.target)}`);
  return out.join('\n');
}
