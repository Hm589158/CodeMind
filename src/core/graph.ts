import type { CNode, Edge, Kind } from './types';
import { LEVEL_OF, walk, findNode } from './types';
import { labelOf, paramsText } from './labels';
import { pseudocode, type UILang } from './explain';
import { canonicalLabel } from './formats';

/** Diagram types offered by the workspace. */
export const DIAGRAMS = [
  { id: 'mindmap', ar: 'خريطة ذهنية', en: 'Mind Map', render: 'flow' },
  { id: 'flowchart', ar: 'مخطط انسيابي', en: 'Flowchart', render: 'flow' },
  { id: 'concept', ar: 'خريطة مفاهيمية', en: 'Concept Map', render: 'flow' },
  { id: 'class', ar: 'مخطط الأصناف UML', en: 'UML Class Diagram', render: 'flow' },
  { id: 'sequence', ar: 'مخطط تسلسلي UML', en: 'UML Sequence Diagram', render: 'mermaid' },
  { id: 'callgraph', ar: 'مخطط استدعاء الدوال', en: 'Call Graph', render: 'flow' },
  { id: 'cfg', ar: 'مخطط تدفق التحكم', en: 'Control Flow Graph', render: 'flow' },
  { id: 'dfd', ar: 'مخطط تدفق البيانات', en: 'Data Flow Diagram', render: 'flow' },
  { id: 'deps', ar: 'مخطط التبعيات', en: 'Dependency Graph', render: 'flow' },
  { id: 'ast', ar: 'شجرة البنية النحوية AST', en: 'AST Tree', render: 'flow' },
  { id: 'arch', ar: 'هندسة النظام', en: 'System Architecture', render: 'flow' },
  { id: 'er', ar: 'مخطط علاقات الكيانات ER', en: 'ER Diagram', render: 'mermaid' },
  { id: 'state', ar: 'مخطط الحالات', en: 'State Machine', render: 'mermaid' },
  { id: 'decision', ar: 'شجرة القرارات', en: 'Decision Tree', render: 'flow' },
  { id: 'pseudo', ar: 'خوارزمية شبه برمجية', en: 'Pseudocode', render: 'text' },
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
  if (n.props.inline) lv = Math.max(lv, 4);
  if (n.origin === 'map' || n.origin === 'ai' || n.origin === 'import') lv = Math.min(lv, 1); // user-made nodes are always visible
  return lv <= level;
}

/** Mind map tree, filtered by detail level 1–5 and collapsed state. */
export function mindmap(root: CNode, level: number, collapsed: Set<string>): Graph {
  const nodes: GNode[] = [];
  const edges: GEdge[] = [];
  const rec = (n: CNode, parentVisible: string | null, parent: CNode | null, depth: number) => {
    const show = !parent || visibleAt(n, level, parent);
    let myId = parentVisible;
    if (show) {
      const visibleKids = countVisible(n, level);
      nodes.push({ id: n.id, label: n.label || labelOf(n), kind: n.kind, ref: n.id, depth, parent: parentVisible || undefined, collapsed: collapsed.has(n.id), childCount: visibleKids, ui: n.ui });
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

/** Control-flow graph: statements merged into basic blocks. */
export function cfg(scope: CNode): Graph {
  const f = flowchart(scope);
  // merge chains of process nodes with single in/out into basic blocks
  const inDeg = new Map<string, number>(), outDeg = new Map<string, number>();
  for (const e of f.edges) { outDeg.set(e.source, (outDeg.get(e.source) || 0) + 1); inDeg.set(e.target, (inDeg.get(e.target) || 0) + 1); }
  const byId = new Map(f.nodes.map((n) => [n.id, n]));
  const merged = new Map<string, string>();
  for (const e of [...f.edges]) {
    const a = byId.get(merged.get(e.source) || e.source), b = byId.get(e.target);
    if (!a || !b || a.kind === 'decision' || b.kind === 'decision' || a.kind === 'start' || b.kind === 'end' || b.kind === 'start') continue;
    if ((outDeg.get(e.source) || 0) === 1 && (inDeg.get(e.target) || 0) === 1 && !e.label) {
      a.label += '\n' + b.label;
      merged.set(b.id, a.id);
      byId.delete(b.id);
    }
  }
  const resolve = (id: string) => { let c = id; while (merged.has(c)) c = merged.get(c)!; return c; };
  const edges = f.edges.map((e) => ({ ...e, source: resolve(e.source), target: resolve(e.target) })).filter((e) => e.source !== e.target || e.label);
  const seen = new Set<string>();
  let bi = 0;
  const nodes = [...byId.values()].map((n) => (n.kind === 'process' || n.kind === 'data' ? { ...n, kind: 'process' as const, label: `B${++bi}\n${n.label}` } : n));
  return { nodes, edges: edges.filter((e) => { const k = e.source + e.target + (e.label || ''); if (seen.has(k)) return false; seen.add(k); return true; }), layout: 'layered', direction: 'DOWN' };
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

export function conceptMap(roots: CNode[], edges: Edge[]): Graph {
  const nodes: GNode[] = [];
  const es: GEdge[] = [];
  const ids = new Set<string>();
  for (const r of roots) {
    nodes.push({ id: r.id, label: r.name || 'program', kind: r.kind, ref: r.id }); ids.add(r.id);
    walk(r, (n, p) => {
      if (n === r) return;
      if (CLS.includes(n.kind) || FN.includes(n.kind) || (n.kind === 'constant') || (n.kind === 'variable' && p && ['file', 'program', 'module'].includes(p.kind)) || n.kind === 'import') {
        nodes.push({ id: n.id, label: n.kind === 'import' ? `📦 ${n.props.module}` : n.name || n.kind, kind: n.kind, ref: n.id }); ids.add(n.id);
        let anc = p; while (anc && !ids.has(anc.id)) anc = null;
        if (p && ids.has(p.id)) es.push(E(p.id, n.id, CLS.includes(p.kind) ? 'has' : n.kind === 'import' ? 'uses' : 'defines'));
      }
    });
  }
  for (const e of edges) if (ids.has(e.from) && ids.has(e.to)) es.push(E(e.from, e.to, e.type === 'calls' ? 'calls' : e.type === 'inherits' ? 'is a' : e.type, e.type, e.type === 'calls'));
  // variables used by functions
  const varIds = new Map<string, string>();
  for (const n of nodes) if (n.kind === 'variable' || n.kind === 'constant') varIds.set(n.label, n.id);
  for (const r of roots) walk(r, (n) => {
    if (!FN.includes(n.kind)) return;
    const used = new Set<string>();
    walk(n, (x) => { for (const v of x.props.reads || []) if (varIds.has(v)) used.add(v); });
    used.forEach((v) => es.push(E(n.id, varIds.get(v)!, 'reads', 'uses', true)));
  });
  return { nodes, edges: es, layout: 'force' };
}

export function dataFlow(scope: CNode): Graph {
  const nodes: GNode[] = [];
  const es: GEdge[] = [];
  const vars = new Map<string, string>();
  const v = (name: string) => { if (!vars.has(name)) { const id = 'v_' + name; vars.set(name, id); nodes.push({ id, label: name, kind: 'var' }); } return vars.get(name)!; };
  walk(scope, (n) => {
    if (n.props.inline || n === scope) return;
    const r = (n.props.reads || []).filter((x) => /^[A-Za-z_]\w*$/.test(x) && !/^(True|False|None|true|false|null|self|this|print|len|range)$/.test(x));
    const w = n.props.writes || [];
    if (!r.length && !w.length && n.kind !== 'io' && n.kind !== 'return') return;
    nodes.push({ id: n.id, label: n.label || labelOf(n), kind: n.kind === 'io' ? 'data' : 'process', ref: n.id });
    for (const x of new Set(r)) es.push(E(v(x), n.id, 'read'));
    for (const x of new Set(w)) es.push(E(n.id, v(x), 'write', 'writes'));
  });
  return { nodes, edges: es, layout: 'layered', direction: 'RIGHT', empty: es.length ? undefined : 'no-dataflow' };
}

export function decisionTree(scope: CNode): Graph {
  const nodes: GNode[] = [];
  const es: GEdge[] = [];
  const rootId = 'dt_root';
  nodes.push({ id: rootId, label: scope.name || 'program', kind: 'start', ref: scope.id });
  const rec = (n: CNode, parent: string, edgeLabel?: string) => {
    if (n.kind === 'if' || n.kind === 'switch') {
      const id = n.id;
      nodes.push({ id, label: `${n.props.condition}?`, kind: 'decision', ref: n.id });
      es.push(E(parent, id, edgeLabel));
      const leaf = (kids: CNode[], from: string, lbl: string, refId: string) => {
        const inner = kids.filter((k) => !k.props.inline);
        const nested = inner.filter((k) => k.kind === 'if' || k.kind === 'switch');
        if (nested.length) nested.forEach((k) => rec(k, from, lbl));
        else { const lid = refId + '_leaf' + lbl; nodes.push({ id: lid, label: inner.map((k) => k.label).slice(0, 3).join('\n') || '—', kind: 'process', ref: refId }); es.push(E(from, lid, lbl)); }
      };
      if (n.kind === 'switch') { n.children.filter((c) => c.kind === 'case').forEach((c) => leaf(c.children, id, String(c.props.condition), c.id)); return; }
      leaf(stmts(n), id, 'yes', n.id);
      let prev = id;
      const branches = n.children.filter((c) => c.kind === 'elif' || c.kind === 'else');
      for (const b of branches) {
        if (b.kind === 'elif') { const bid = b.id; nodes.push({ id: bid, label: `${b.props.condition}?`, kind: 'decision', ref: b.id }); es.push(E(prev, bid, 'no')); leaf(b.children, bid, 'yes', b.id); prev = bid; }
        else leaf(b.children, prev, 'no', b.id);
      }
      if (!branches.some((b) => b.kind === 'else')) { const lid = prev + '_skip'; nodes.push({ id: lid, label: '(continue)', kind: 'process' }); es.push(E(prev, lid, 'no')); }
      return;
    }
    for (const c of n.children) if (!c.props.inline) rec(c, parent, edgeLabel);
  };
  for (const c of scope.children) rec(c, rootId);
  return { nodes, edges: es, layout: 'tree', direction: 'DOWN', empty: nodes.length > 1 ? undefined : 'no-decisions' };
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

export function architecture(files: { root: CNode; edges: Edge[] }[]): Graph {
  const nodes: GNode[] = [];
  const es: GEdge[] = [];
  const folders = new Map<string, string>();
  for (const f of files) {
    const path = f.root.name || 'main';
    const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '(root)';
    if (!folders.has(dir)) { const id = 'dir:' + dir; folders.set(dir, id); nodes.push({ id, label: `🗂 ${dir}`, kind: 'layer' }); }
    const fid = 'file:' + f.root.id;
    nodes.push({ id: fid, label: path.split('/').pop()!, kind: 'file', ref: f.root.id });
    es.push(E(folders.get(dir)!, fid, 'contains'));
    for (const c of f.root.children) if (CLS.includes(c.kind) || (FN.includes(c.kind) && c.name)) {
      nodes.push({ id: c.id, label: `${CLS.includes(c.kind) ? '◼' : 'ƒ'} ${c.name}`, kind: c.kind, ref: c.id });
      es.push(E(fid, c.id));
    }
  }
  const dep = dependencyGraph(files);
  for (const e of dep.edges) if (!e.target.startsWith('ext:')) es.push({ ...e, dashed: true });
  return { nodes, edges: es, layout: 'layered', direction: 'DOWN' };
}

// ------------------------------------------------------------- mermaid based

const mm = (s: string) => s.replace(/["`]/g, "'").replace(/[\n\r]+/g, ' ').slice(0, 60);
const mid = (s: string) => s.replace(/[^\w]/g, '_') || 'x';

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

export function erDiagram(roots: CNode[]): Graph {
  const lines = ['erDiagram'];
  let any = false;
  for (const r of roots) walk(r, (n) => {
    if (n.kind === 'table' || (CLS.includes(n.kind) && n.kind !== 'interface' && n.kind !== 'enum' && !n.name?.startsWith('impl '))) {
      const cols = n.props.columns || n.children.filter((c) => c.kind === 'field').map((f) => ({ name: f.name || 'f', type: f.props.dataType || 'any', pk: false, ref: undefined as string | undefined }));
      for (const nm of n.props.names || []) if (!cols.some((c) => c.name === nm)) cols.push({ name: nm, type: 'any', pk: false, ref: undefined });
      lines.push(`  ${mid(n.name || 't')} {`);
      for (const c of cols) lines.push(`    ${mid(String(c.type).replace(/\(.*\)/, '')) || 'any'} ${mid(c.name)}${c.pk ? ' PK' : ''}${c.ref ? ' FK' : ''}`);
      lines.push('  }');
      any = true;
      for (const c of cols) if (c.ref) lines.push(`  ${mid(c.ref)} ||--o{ ${mid(n.name || 't')} : "${mm(c.name)}"`);
      for (const b of n.props.bases || []) lines.push(`  ${mid(b)} ||--|| ${mid(n.name || 't')} : "extends"`);
    }
  });
  return { nodes: [], edges: [], layout: 'layered', mermaid: lines.join('\n'), empty: any ? undefined : 'no-entities' };
}

/** Heuristic state machine: assignments to a `state`/`status`/`mode` variable guarded by comparisons. */
export function stateMachine(roots: CNode[]): Graph {
  const trans = new Set<string>();
  const states = new Set<string>();
  const re = /\b(state|status|mode|phase|stage|current_state|currentState)\b/i;
  for (const r of roots) walk(r, (n) => {
    if ((n.kind === 'assign' || n.kind === 'variable') && re.test(n.name || '') && n.props.value) {
      const to = n.props.value.replace(/['"]/g, '').replace(/^\w+\./, '');
      states.add(to);
      // find nearest enclosing condition comparing the same variable
      let from = '[*]';
      for (const r2 of roots) walk(r2, (x) => {
        if ((x.kind === 'if' || x.kind === 'elif' || x.kind === 'case') && x.children.includes(n)) {
          const m = (x.props.condition || '').match(new RegExp(`${(n.name || '').replace(/[.$]/g, '\\$&')}\\s*===?\\s*['"]?([\\w.]+)['"]?`));
          if (m) from = m[1].replace(/^\w+\./, '');
          else if (x.kind === 'case') from = (x.props.condition || '').replace(/['"]/g, '').replace(/^\w+\./, '');
        }
      });
      if (from !== '[*]') states.add(from);
      trans.add(`  ${from === '[*]' ? '[*]' : mid(from)} --> ${mid(to)}`);
    }
  });
  const lines = ['stateDiagram-v2', ...trans];
  return { nodes: [], edges: [], layout: 'layered', mermaid: lines.join('\n'), empty: trans.size ? undefined : 'no-states' };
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
