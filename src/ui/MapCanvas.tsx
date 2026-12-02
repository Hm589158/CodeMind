import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { askText, askConfirm, tell } from './dialogs';
import {
  ReactFlow, ReactFlowProvider, Background, Controls, MiniMap, Handle, Position, useReactFlow, MarkerType,
  type Node, type Edge as RFEdge, type NodeProps, type Connection,
} from '@xyflow/react';
import { ChevronDown, ChevronLeft, ChevronRight, Search, Maximize2, Minimize2, Map as MapIcon, Plus, FoldVertical, UnfoldVertical, Crosshair, Loader2 } from 'lucide-react';
import { useApp, currentRoot, type Layout } from '../store';
import { useT } from '../i18n';
import {
  DIAGRAMS, mindmap, flowchart, cfg, dataFlow, decisionTree, callGraph, classDiagram, conceptMap, sequenceDiagram, erDiagram, stateMachine,
  dependencyGraph, architecture, pseudoGraph, type Graph, type GNode, type DiagramId,
} from '../core/graph';
import { findNode, findParent, walk, type CNode } from '../core/types';
import { engine } from '../engine/client';
import { layoutGraph, type Pos } from './layout';
import { KIND_COLOR, KindIcon, PALETTE, KIND_NAME } from './kinds';
import { addChild, addSibling, deleteNodes, updateNode, moveNode, copyNodes, pasteNodes, duplicateNode, toggleCollapse, groupNodes } from '../actions';
import { nodeFromLabel } from '../core/formats';
import { MermaidView } from './MermaidView';

export const canvasEl: { current: HTMLDivElement | null } = { current: null };
export const lastGraph: { current: Graph | null } = { current: null };

type NData = { g: GNode; sel: boolean; multi: boolean; trace: boolean; fresh: boolean; match: boolean; editing: boolean; style?: CNode['ui']; dir?: string; onCommit: (t: string) => void; onCancel: () => void; onToggle: () => void; vertical: boolean; rtl: boolean };

const shapeStyle = (shape?: string): React.CSSProperties => {
  switch (shape) {
    case 'pill': case 'circle': return { borderRadius: 999 };
    case 'rect': return { borderRadius: 2 };
    case 'diamond': return { clipPath: 'polygon(8% 0, 92% 0, 100% 50%, 92% 100%, 8% 100%, 0 50%)', borderRadius: 0, paddingInline: 22 };
    case 'hexagon': return { clipPath: 'polygon(10% 0, 90% 0, 100% 50%, 90% 100%, 10% 100%, 0 50%)', borderRadius: 0, paddingInline: 20 };
    default: return { borderRadius: 9 };
  }
};

const CMNode = memo(function CMNode({ data }: NodeProps<Node<NData>>) {
  const { g, sel, multi, trace, fresh, match, editing, style } = data;
  const color = style?.color || KIND_COLOR[g.kind] || '#94A0C2';
  const [text, setText] = useState(g.label);
  const opened = useRef(0);
  useEffect(() => { setText(g.label); if (editing) opened.current = Date.now(); }, [g.label, editing]);
  const decision = g.kind === 'decision';
  const shape = style?.shape || (decision ? 'diamond' : g.kind === 'start' || g.kind === 'end' ? 'pill' : g.kind === 'program' || g.kind === 'file' ? 'rounded' : undefined);
  const root = g.depth === 0 && (g.kind === 'program' || g.kind === 'file');
  const src = data.vertical ? Position.Bottom : data.rtl ? Position.Left : Position.Right;
  const tgt = data.vertical ? Position.Top : data.rtl ? Position.Right : Position.Left;
  return (
    <div
      className={`group relative border text-[12.5px] leading-snug ${fresh ? 'node-fresh' : ''} ${trace ? 'node-trace' : ''}`}
      style={{
        ...shapeStyle(shape), minWidth: 80, maxWidth: g.sub ? 360 : 340, padding: g.sub ? 0 : '6px 10px',
        background: root ? color : `color-mix(in srgb, ${color} ${sel ? 26 : 13}%, var(--panel))`,
        borderColor: sel || multi ? 'var(--saffron)' : match ? 'var(--synapse)' : `color-mix(in srgb, ${color} 55%, transparent)`,
        borderWidth: sel ? 2 : 1, color: root ? '#0d1424' : 'var(--text)', fontWeight: root ? 600 : 400,
        boxShadow: match ? '0 0 0 3px color-mix(in srgb, var(--synapse) 45%, transparent)' : undefined,
      }}
      title={style?.note || undefined}
    >
      <Handle type="target" position={tgt} />
      {g.sub ? (
        <div className="min-w-[160px] text-start">
          <div className="flex items-center gap-1.5 rounded-t-[8px] px-2.5 py-1.5 font-semibold" style={{ background: `color-mix(in srgb, ${color} 30%, transparent)` }}><KindIcon kind={g.kind} />{g.label}</div>
          <div className="mono px-2.5 py-1 text-[11.5px] ltr" style={{ textAlign: 'left' }}>
            {g.sub.map((r, i) => (r === '—' ? <div key={i} className="my-1 border-t border-line" /> : <div key={i} className="truncate">{r}</div>))}
          </div>
        </div>
      ) : editing ? (
        <input
          autoFocus className="field h-7 min-w-[180px] ltr" value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') data.onCommit(text); if (e.key === 'Escape') data.onCancel(); }}
          onBlur={(e) => { if (Date.now() - opened.current < 400) { const el = e.currentTarget; setTimeout(() => el.focus(), 0); return; } data.onCommit(text); }} onMouseDown={(e) => e.stopPropagation()}
        />
      ) : (
        <div className="flex items-start gap-1.5">
          {!root && <span className="mt-[2px] shrink-0"><KindIcon kind={g.kind} dir={data.dir} /></span>}
          <span className={`whitespace-pre-wrap break-words ${['program', 'file', 'statement', 'note'].includes(g.kind) ? '' : 'mono text-[12px] ltr'}`}>{g.label}</span>
          {style?.icon && <span className="shrink-0">{style.icon}</span>}
          {style?.note && <span className="mt-[3px] h-1.5 w-1.5 shrink-0 rounded-full bg-saffron" aria-label="note" />}
        </div>
      )}
      {!!g.childCount && g.childCount > 0 && g.kind !== 'start' && (
        <button
          onClick={(e) => { e.stopPropagation(); data.onToggle(); }}
          className="absolute -bottom-2 rounded-full border border-line bg-panel px-1.5 text-[10px] leading-4 text-muted opacity-0 group-hover:opacity-100"
          style={{ insetInlineEnd: -8, opacity: g.collapsed ? 1 : undefined }}
          aria-label={g.collapsed ? 'expand' : 'collapse'}
        >{g.collapsed ? `+${g.childCount}` : '−'}</button>
      )}
      <Handle type="source" position={src} />
    </div>
  );
});
const nodeTypes = { cm: CMNode };

function useGraph(): { graph: Graph | null; loading: boolean } {
  const s = useApp();
  const t = useT();
  const root = currentRoot(s);
  const p = s.project;
  const [ast, setAst] = useState<Graph | null>(null);
  const [loading, setLoading] = useState(false);
  const file = p?.files.find((f) => f.path === p.activeFile);
  useEffect(() => {
    if (s.diagram !== 'ast' || !file) return;
    setLoading(true);
    engine.ast(file.content, file.lang, 700).then(setAst).catch(() => setAst(null)).finally(() => setLoading(false));
  }, [s.diagram, file?.content, file?.lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const graph = useMemo(() => {
    if (!p) return null;
    if (s.diagram === 'ast') return ast;
    if (!root) return null;
    const analyses = Object.values(s.analyses);
    const roots = p.mode === 'design' ? [root] : analyses.map((a) => a.root);
    const edges = p.mode === 'design' ? [] : analyses.flatMap((a) => a.edges);
    const scopeNode = (() => {
      const id = s.scope || s.selected;
      let n = id ? findNode(root, id) : null;
      while (n && !['function', 'method', 'constructor'].includes(n.kind)) n = findParent(root, n.id);
      return n || root;
    })();
    const collapsed = new Set(p.collapsed);
    if (p.mode === 'design') walk(root, (n) => { if (n.ui?.collapsed) collapsed.add(n.id); });
    switch (s.diagram) {
      case 'mindmap': {
        const g = mindmap(root, s.level, collapsed);
        for (const r of p.relations) if (g.nodes.some((n) => n.id === r.from) && g.nodes.some((n) => n.id === r.to)) g.edges.push({ id: r.id, source: r.from, target: r.to, label: r.label || t('علاقة', 'relation'), type: 'relation', dashed: true });
        if (p.mode === 'code' && s.level >= 2) for (const e of edges) if (e.type === 'inherits' && g.nodes.some((n) => n.id === e.from) && g.nodes.some((n) => n.id === e.to)) g.edges.push({ id: 'inh' + e.from + e.to, source: e.from, target: e.to, label: 'extends', type: 'inherits', dashed: true });
        return g;
      }
      case 'flowchart': return flowchart(scopeNode);
      case 'cfg': return cfg(scopeNode);
      case 'dfd': return dataFlow(scopeNode);
      case 'decision': return decisionTree(scopeNode);
      case 'callgraph': return callGraph(roots, edges);
      case 'class': return classDiagram(roots, edges);
      case 'concept': return conceptMap(roots, edges);
      case 'sequence': return sequenceDiagram(roots, edges);
      case 'er': return erDiagram(roots);
      case 'state': return stateMachine(roots);
      case 'deps': return dependencyGraph(analyses.length ? analyses.map((a) => ({ root: a.root, edges: a.edges })) : [{ root, edges: [] }]);
      case 'arch': return architecture(analyses.length ? analyses.map((a) => ({ root: a.root, edges: a.edges })) : [{ root, edges: [] }]);
      case 'pseudo': return pseudoGraph(scopeNode === root ? root : scopeNode, s.settings.lang);
    }
    return null;
  }, [p, root, s.analyses, s.diagram, s.level, s.scope, s.selected, ast, s.settings.lang]); // eslint-disable-line react-hooks/exhaustive-deps
  lastGraph.current = graph;
  return { graph, loading: loading || s.analyzing };
}

const EMPTY: Record<string, [string, string]> = {
  'no-calls': ['لا توجد استدعاءات بين الدوال في هذا الكود.', 'No calls between functions were found.'],
  'no-classes': ['لا توجد أصناف أو بنى في هذا الكود.', 'No classes or structs in this code.'],
  'no-dataflow': ['لا يوجد تدفق بيانات لعرضه في هذا النطاق.', 'No data flow in this scope.'],
  'no-decisions': ['لا توجد شروط في هذا النطاق.', 'No conditions in this scope.'],
  'no-entities': ['لا توجد جداول أو كيانات. أضف ملف SQL أو أصنافًا بخصائص.', 'No tables or entities. Add SQL or classes with fields.'],
  'no-states': ['لم يتم اكتشاف آلة حالات. يبحث المحلل عن متغير باسم state/status/mode تتغير قيمته داخل شروط.', 'No state machine detected (looks for state/status/mode variables assigned inside conditions).'],
  truncated: ['تم اقتطاع الشجرة لأول 700 عقدة.', 'Tree truncated to the first 700 nodes.'],
};

function Inner() {
  const t = useT();
  const s = useApp();
  const p = s.project!;
  const rf = useReactFlow();
  const { graph, loading } = useGraph();
  const [pos, setPos] = useState<Map<string, Pos>>(new Map());
  const [editing, setEditing] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [mini, setMini] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const rtl = s.settings.lang === 'ar';
  const root = currentRoot(s);
  const vertical = s.layout === 'vertical' || graph?.direction === 'DOWN';
  const flowKind = DIAGRAMS.find((d) => d.id === s.diagram)?.render || 'flow';

  useEffect(() => { canvasEl.current = wrap.current; }, []);

  const graphKey = graph ? graph.nodes.map((n) => n.id + n.label.length + (n.sub?.length || 0)).join('|') + graph.edges.length : '';
  useEffect(() => {
    if (!graph || flowKind !== 'flow') return;
    let alive = true;
    layoutGraph(graph, s.layout, rtl).then((m) => { if (alive) setPos(m); });
    return () => { alive = false; };
  }, [graphKey, s.layout, rtl, flowKind]); // eslint-disable-line react-hooks/exhaustive-deps

  const fitted = useRef('');
  useEffect(() => {
    const k = s.diagram + s.layout + p.activeFile + p.mode;
    if (pos.size && fitted.current !== k) { fitted.current = k; requestAnimationFrame(() => rf.fitView({ padding: 0.12, duration: 250, maxZoom: 1.1, minZoom: 0.5 })); }
  }, [pos, s.diagram, s.layout, p.activeFile, p.mode, rf]);

  // trace highlight: smallest IR node containing the current trace line
  const traceRef = useMemo(() => {
    if (!s.trace.active || !root) return null;
    const step = s.run.steps[s.trace.step];
    if (!step) return null;
    const line = step[0] - 1;
    let best: CNode | null = null;
    walk(root, (n) => { const r = n.ranges?.node; if (r && !n.props.inline && n.kind !== 'comment' && r.start.row <= line && r.end.row >= line) { if (!best || (r.end.index - r.start.index) < (best.ranges!.node!.end.index - best.ranges!.node!.start.index)) best = n; } });
    return (best as CNode | null)?.id || null;
  }, [s.trace, s.run.steps, root]);

  const matches = useMemo(() => {
    if (!query.trim() || !graph) return new Set<string>();
    const q = query.toLowerCase();
    return new Set(graph.nodes.filter((n) => n.label.toLowerCase().includes(q) || n.sub?.some((r) => r.toLowerCase().includes(q))).map((n) => n.id));
  }, [query, graph]);
  useEffect(() => {
    const first = [...matches][0]; const ps = first && pos.get(first);
    if (ps) rf.setCenter(ps.x + ps.w / 2, ps.y + ps.h / 2, { zoom: 1.1, duration: 300 });
  }, [matches]); // eslint-disable-line react-hooks/exhaustive-deps

  const commitEdit = useCallback((id: string, text: string) => {
    setEditing(null);
    if (!root) return;
    const n = findNode(root, id);
    if (!n || text.trim() === (n.label || '').trim()) return;
    const v = text.trim();
    if (p.mode === 'design') {
      const parsed = nodeFromLabel(v);
      if (parsed.kind !== 'note' && n.kind !== 'program') updateNode(id, { kind: parsed.kind, name: parsed.name, props: { ...parsed.props } });
      else updateNode(id, { name: v, props: n.kind === 'note' ? { description: v } : {} });
      return;
    }
    if (['if', 'elif', 'while', 'switch', 'case'].includes(n.kind)) updateNode(id, { props: { condition: v.replace(/^(else if|elif|if|while|switch|case)\s+/i, '') } });
    else if (n.kind === 'for') updateNode(id, { props: { header: v.replace(/^for\s+/, '') } });
    else if (['variable', 'constant', 'assign', 'field'].includes(n.kind) && /=/.test(v)) updateNode(id, { props: { value: v.split(/[+\-*/]?=/).slice(1).join('=').trim() } });
    else if (n.kind === 'return') updateNode(id, { props: { value: v.replace(/^return\s*/, '') } });
    else if (['function', 'method', 'class', 'struct', 'interface', 'variable', 'constant', 'field'].includes(n.kind)) updateNode(id, { name: v.replace(/\(.*$/, '').replace(/^(class|struct|interface)\s+/, '').trim() });
    else updateNode(id, { props: { text: v } });
  }, [root, p.mode]);

  const nodes: Node<NData>[] = useMemo(() => {
    if (!graph) return [];
    const multi = new Set(s.multi);
    return graph.nodes.map((g) => {
      const ps = pos.get(g.id) || { x: 0, y: 0 };
      const ov = s.diagram === 'mindmap' ? p.positions[g.id] : undefined;
      const style = p.mode === 'code' ? p.styles[g.ref || g.id] : g.ui;
      const irNode = g.ref && root ? null : null; void irNode;
      return {
        id: g.id, type: 'cm', position: ov || { x: ps.x, y: ps.y },
        data: {
          g, sel: !!g.ref && s.selected === g.ref, multi: !!g.ref && multi.has(g.ref) && multi.size > 1, trace: !!g.ref && g.ref === traceRef, fresh: !!g.ref && s.fresh.has(g.ref),
          match: matches.has(g.id), editing: editing === g.id, style, vertical, rtl, dir: undefined,
          onCommit: (txt: string) => commitEdit(g.ref || g.id, txt), onCancel: () => setEditing(null), onToggle: () => (p.mode === 'design' ? updateCollapsedDesign(g.id) : toggleCollapse(g.id)),
        },
        draggable: true,
        selectable: true,
      };
    });
  }, [graph, pos, s.selected, s.multi, traceRef, s.fresh, matches, editing, p.styles, p.positions, p.mode, vertical, rtl, commitEdit, s.diagram, root]);

  const edges: RFEdge[] = useMemo(() => (graph?.edges || []).map((e) => ({
    id: e.id, source: e.source, target: e.target, label: e.label, type: graph?.layout === 'tree' && !e.dashed ? 'default' : 'smoothstep',
    animated: e.type === 'calls' && s.diagram === 'callgraph',
    style: e.dashed ? { strokeDasharray: '5 4' } : undefined,
    markerEnd: graph?.layout === 'tree' && e.type === 'tree' ? undefined : { type: MarkerType.ArrowClosed, width: 14, height: 14 },
    className: s.selected && (e.source === s.selected || e.target === s.selected) ? 'hl' : undefined,
  })), [graph, s.selected, s.diagram]);

  const lastClick = useRef({ id: '', t: 0 });
  const onNodeClick = useCallback((ev: React.MouseEvent, n: Node<NData>) => {
    const ref = n.data.g.ref;
    if (!ref) return;
    // own double-click detection: robust even when the first click re-renders the node
    const now = Date.now();
    if (lastClick.current.id === n.id && now - lastClick.current.t < 450 && s.diagram === 'mindmap') { lastClick.current = { id: '', t: 0 }; setEditing(n.id); return; }
    lastClick.current = { id: n.id, t: now };
    if (s.diagram === 'ast') { const [a, b] = ref.split(':').map(Number); useApp.setState({ selected: null }); window.dispatchEvent(new CustomEvent('cm-highlight', { detail: { from: a, to: b } })); return; }
    s.select(ref, ev.shiftKey || ev.metaKey || ev.ctrlKey);
  }, [s]);

  const onDragStop = useCallback((_: unknown, n: Node<NData>) => {
    if (s.diagram !== 'mindmap') return;
    // dropped onto another node → re-parent; otherwise remember the free position
    const target = rf.getIntersectingNodes(n).find((x) => x.id !== n.id);
    if (target && n.data.g.ref && (target.data as NData).g.ref) { moveNode(n.data.g.ref, (target.data as NData).g.ref!); return; }
    useApp.getState().patchProject({ positions: { ...p.positions, [n.id]: n.position } });
  }, [rf, s.diagram, p.positions]);

  const onConnect = useCallback(async (c: Connection) => {
    if (!c.source || !c.target) return;
    const label = await askText(t('اسم العلاقة (اختياري)', 'Relation label (optional)'));
    if (label === null) return;
    useApp.getState().patchProject({ relations: [...p.relations, { id: 'r' + Date.now(), from: c.source, to: c.target, label }] }, true);
  }, [p.relations, t]);

  const sel = s.selected;
  const onKey = useCallback((e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    const mod = e.ctrlKey || e.metaKey;
    const target = sel || root?.id;
    if (!target || !root) return;
    if (e.key === 'Tab') { e.preventDefault(); addChild(target, p.mode === 'design' ? 'note' : 'comment'); }
    else if (e.key === 'Enter' && sel) { e.preventDefault(); addSibling(sel); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); deleteNodes(s.multi.length > 1 ? s.multi : [sel]); }
    else if (e.key === 'F2' && sel) { e.preventDefault(); setEditing(graph?.nodes.find((n) => n.ref === sel)?.id || null); }
    else if (mod && e.key.toLowerCase() === 'c' && sel) { copyNodes(s.multi.length ? s.multi : [sel]); }
    else if (mod && e.key.toLowerCase() === 'v') { pasteNodes(target); }
    else if (mod && e.key.toLowerCase() === 'd' && sel) { e.preventDefault(); duplicateNode(sel); }
    else if (mod && e.key.toLowerCase() === 'g') { e.preventDefault(); groupNodes(s.multi); }
    else if (e.key === ' ' && sel) { e.preventDefault(); p.mode === 'design' ? updateCollapsedDesign(sel) : toggleCollapse(sel); }
    else if (e.key.startsWith('Arrow') && sel) {
      e.preventDefault();
      const par = findParent(root, sel); const me = findNode(root, sel)!;
      const sib = par ? par.children.filter((c) => graph?.nodes.some((g) => g.ref === c.id)) : [];
      const i = sib.findIndex((c) => c.id === sel);
      const fwd = rtl ? 'ArrowLeft' : 'ArrowRight', back = rtl ? 'ArrowRight' : 'ArrowLeft';
      if (e.key === back && par) s.select(par.id);
      if (e.key === fwd) { const c = me.children.find((x) => graph?.nodes.some((g) => g.ref === x.id)); if (c) s.select(c.id); }
      if (e.key === 'ArrowDown' && sib[i + 1]) s.select(sib[i + 1].id);
      if (e.key === 'ArrowUp' && i > 0) s.select(sib[i - 1].id);
    }
  }, [sel, root, s, graph, p.mode, rtl]);

  const collapseAll = (collapse: boolean) => {
    if (!root) return;
    const ids: string[] = [];
    walk(root, (n, par) => { if (par && n.children.length && ['class', 'function', 'method', 'constructor', 'if', 'for', 'while', 'try', 'struct', 'module'].includes(n.kind)) ids.push(n.id); });
    if (p.mode === 'design') {
      const r = structuredClone(root); walk(r, (n) => { if (ids.includes(n.id)) n.ui = { ...(n.ui || {}), collapsed: collapse }; });
      useApp.getState().setMap(r, false);
    } else useApp.getState().patchProject({ collapsed: collapse ? ids : [] });
  };

  const fullscreen = () => { const el = wrap.current?.closest('[data-pane="map"]') as HTMLElement | null; if (!document.fullscreenElement) el?.requestFullscreen?.(); else document.exitFullscreen(); };
  const D = DIAGRAMS.find((d) => d.id === s.diagram)!;
  const needsScope = ['flowchart', 'cfg', 'dfd', 'decision', 'pseudo'].includes(s.diagram);
  const scopeName = (() => { const id = s.scope || s.selected; let n = id && root ? findNode(root, id) : null; while (n && root && !['function', 'method', 'constructor'].includes(n.kind)) n = findParent(root, n.id); return n?.name; })();

  return (
    <div className="relative flex h-full min-h-0 flex-col" onKeyDown={onKey} tabIndex={0} aria-label={t('مساحة الخريطة', 'Map canvas')}>
      <div className="no-print flex flex-wrap items-center gap-1.5 border-b border-line bg-panel px-2 py-1.5">
        <select className="field h-[30px] w-auto max-w-[150px]" value={s.diagram} onChange={(e) => useApp.setState({ diagram: e.target.value as DiagramId })} aria-label={t('نوع المخطط', 'Diagram type')}>
          {DIAGRAMS.map((d) => <option key={d.id} value={d.id}>{t(d.ar, d.en)}</option>)}
        </select>
        {s.diagram === 'mindmap' && (
          <div className="flex items-center overflow-hidden rounded-[7px] border border-line" role="radiogroup" aria-label={t('مستوى التفصيل', 'Detail level')}>
            {[1, 2, 3, 4, 5].map((l) => (
              <button key={l} role="radio" aria-checked={s.level === l} title={[t('النظرة العامة', 'Overview'), t('الهيكل البرمجي', 'Structure'), t('المنطق البرمجي', 'Logic'), t('التحليل التفصيلي', 'Detailed'), t('التحليل الشامل', 'Comprehensive')][l - 1]}
                className={`h-[28px] w-7 text-[12px] ${s.level === l ? 'bg-synapse font-semibold text-[#0b1a1d]' : 'text-muted hover:bg-panel2'}`} onClick={() => useApp.setState({ level: l })}>{l}</button>
            ))}
          </div>
        )}
        {flowKind === 'flow' && (
          <select className="field h-[30px] w-auto" value={s.layout} onChange={(e) => useApp.setState({ layout: e.target.value as Layout })} aria-label={t('الترتيب', 'Layout')}>
            <option value="horizontal">{t('أفقي', 'Horizontal')}</option>
            <option value="vertical">{t('عمودي', 'Vertical')}</option>
            <option value="tree">{t('شجري ثنائي الجانب', 'Two-sided tree')}</option>
            <option value="radial">{t('دائري', 'Radial')}</option>
            <option value="network">{t('شبكي', 'Network')}</option>
            <option value="grid">{t('شبكة منتظمة', 'Grid')}</option>
          </select>
        )}
        {needsScope && <span className="chip" title={t('اختر دالة في الخريطة أو الكود لتغيير النطاق', 'Select a function to change scope')}>{t('النطاق', 'Scope')}: {scopeName || t('البرنامج', 'program')}</span>}
        <div className="relative">
          <button className="btn" onClick={() => setAddOpen(!addOpen)} disabled={s.diagram !== 'mindmap'} aria-expanded={addOpen}><Plus size={14} />{t('عقدة', 'Node')}</button>
          {addOpen && (
            <div className="absolute z-30 mt-1 grid max-h-[60vh] w-[300px] grid-cols-2 gap-0.5 overflow-auto rounded-lg border border-line bg-panel p-1.5 shadow-xl" onMouseLeave={() => setAddOpen(false)}>
              {PALETTE.map((k) => (
                <button key={k} className="btn btn-ghost justify-start" onClick={() => { addChild(sel || root!.id, k); setAddOpen(false); }}>
                  <KindIcon kind={k} />{t(...(KIND_NAME[k] || [k, k]))}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1 rounded-[7px] border border-line bg-ink px-2">
          <Search size={13} className="text-muted" />
          <input className="h-[28px] w-20 bg-transparent text-[12.5px] outline-none" placeholder={t('بحث في الخريطة', 'Search map')} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t('بحث', 'Search')} />
          {query && <span className="text-[11px] text-muted">{matches.size}</span>}
        </div>
        <div className="ms-auto flex items-center gap-0.5">
          {loading && <Loader2 size={14} className="animate-spin text-synapse" aria-label="loading" />}
          <button className="btn btn-ghost btn-icon" title={t('طي الكل', 'Collapse all')} onClick={() => collapseAll(true)}><FoldVertical size={15} /></button>
          <button className="btn btn-ghost btn-icon" title={t('توسيع الكل', 'Expand all')} onClick={() => collapseAll(false)}><UnfoldVertical size={15} /></button>
          <button className="btn btn-ghost btn-icon" title={t('توسيط', 'Fit view')} onClick={() => rf.fitView({ padding: 0.15, duration: 250 })}><Crosshair size={15} /></button>
          <button className={`btn btn-ghost btn-icon ${mini ? 'text-synapse' : ''}`} title={t('الخريطة المصغرة', 'Mini map')} onClick={() => setMini(!mini)}><MapIcon size={15} /></button>
          <button className="btn btn-ghost btn-icon" title={t('ملء الشاشة', 'Full screen')} onClick={fullscreen}>{document.fullscreenElement ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
        </div>
      </div>
      <div ref={wrap} className="relative min-h-0 flex-1" style={{ background: 'var(--ink)' }}>
        {!graph && !loading && <Empty text={p.mode === 'code' ? t('اكتب أو الصق كودًا في المحرر لتظهر خريطته هنا.', 'Write or paste code in the editor to see its map here.') : t('ابدأ بإضافة عقدة.', 'Start by adding a node.')} />}
        {graph?.empty && (flowKind !== 'flow' || !graph.nodes.length || graph.empty === 'truncated') && <div className="absolute start-3 top-3 z-10 rounded-md border border-line bg-panel px-2.5 py-1 text-[12px] text-muted">{t(...(EMPTY[graph.empty] || [graph.empty, graph.empty]))}</div>}
        {graph && flowKind === 'mermaid' && graph.mermaid && <MermaidView code={graph.mermaid} dark={s.settings.theme === 'dark'} />}
        {graph && flowKind === 'text' && (
          <pre className="mono h-full overflow-auto p-4 text-[13px] leading-6" dir={s.settings.lang === 'ar' ? 'rtl' : 'ltr'}>{graph.text}</pre>
        )}
        {graph && flowKind === 'flow' && (
          <ReactFlow
            nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodeClick={onNodeClick} onNodeDoubleClick={(_, n) => n.data.g.ref && s.diagram === 'mindmap' && setEditing(n.id)} 
            onNodeDragStop={onDragStop} onConnect={onConnect} onPaneClick={() => { s.select(null); setEditing(null); }}
            minZoom={0.05} maxZoom={2.5} onlyRenderVisibleElements={graph.nodes.length > 250} proOptions={{ hideAttribution: true }}
            nodesConnectable={s.diagram === 'mindmap'} selectionOnDrag={false} panOnScroll={false} zoomOnDoubleClick={false} deleteKeyCode={null}
          >
            <Background gap={22} size={1} color="var(--line)" />
            <Controls showInteractive={false} position={rtl ? 'bottom-right' : 'bottom-left'} />
            {mini && <MiniMap style={{ width: 150, height: 100 }} pannable zoomable position={rtl ? 'bottom-left' : 'bottom-right'} nodeColor={(n) => KIND_COLOR[(n.data as NData).g.kind] || '#888'} maskColor="color-mix(in srgb, var(--ink) 70%, transparent)" />}
          </ReactFlow>
        )}
      </div>
      <div className="no-print flex items-center gap-3 border-t border-line bg-panel px-2.5 py-1 text-[11.5px] text-muted">
        <span>{t(D.ar, D.en)}</span>
        {graph && <span>{graph.nodes.length} {t('عقدة', 'nodes')} · {graph.edges.length} {t('رابط', 'links')}</span>}
        <span className="ms-auto hidden gap-2 2xl:flex"><span className="kbd">Tab</span>{t('ابن', 'child')} <span className="kbd">Enter</span>{t('شقيق', 'sibling')} <span className="kbd">F2</span>{t('تحرير', 'edit')} <span className="kbd">Del</span>{t('حذف', 'delete')} <span className="kbd">Space</span>{t('طي', 'fold')}</span>
      </div>
    </div>
  );
}

function updateCollapsedDesign(id: string) {
  const p = useApp.getState().project; if (!p?.map) return;
  const r = structuredClone(p.map); const n = findNode(r, id); if (!n) return;
  n.ui = { ...(n.ui || {}), collapsed: !n.ui?.collapsed };
  useApp.getState().setMap(r, false);
}

function Empty({ text }: { text: string }) {
  return <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-muted">{text}</div>;
}

export function MapCanvas() {
  return <ReactFlowProvider><Inner /></ReactFlowProvider>;
}

export { ChevronDown, ChevronLeft, ChevronRight };
