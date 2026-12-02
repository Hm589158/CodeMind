import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow, ReactFlowProvider, Background, Controls, MiniMap, Handle, Position, useReactFlow, MarkerType,
  type Node, type Edge as RFEdge, type NodeProps,
} from '@xyflow/react';
import { Loader2 } from 'lucide-react';
import { useApp, currentRoot } from '../../state/store';
import { useT } from '../../shared/i18n';
import { DIAGRAMS, flowchart, callGraph, classDiagram, sequenceDiagram, dependencyGraph, pseudoGraph, type Graph, type GNode } from '../../core/diagrams';
import { findNode, findParent, type CNode } from '../../core/types';
import { layoutGraph, type Pos } from './layout';
import { KIND_COLOR, KindIcon } from '../../shared/kinds';
import { MermaidView } from './MermaidView';
import { exportTarget, lastGraph } from '../canvas/registry';

type NData = { g: GNode; sel: boolean; vertical: boolean; rtl: boolean };

const DiagramNode = memo(function DiagramNode({ data }: NodeProps<Node<NData>>) {
  const { g, sel } = data;
  const color = KIND_COLOR[g.kind] || '#8A93AB';
  const decision = g.kind === 'decision';
  const terminal = g.kind === 'start' || g.kind === 'end';
  const src = data.vertical ? Position.Bottom : data.rtl ? Position.Left : Position.Right;
  const tgt = data.vertical ? Position.Top : data.rtl ? Position.Right : Position.Left;
  return (
    <div
      className="border text-[12.5px] leading-snug shadow-sm"
      style={{
        borderRadius: terminal ? 999 : decision ? 4 : 10, minWidth: 80, maxWidth: g.sub ? 360 : 340, padding: g.sub ? 0 : '7px 12px',
        clipPath: decision ? 'polygon(8% 0, 92% 0, 100% 50%, 92% 100%, 8% 100%, 0 50%)' : undefined, paddingInline: decision ? 24 : undefined,
        background: `color-mix(in srgb, ${color} ${sel ? 24 : 11}%, var(--surface))`,
        borderColor: sel ? 'var(--brand)' : `color-mix(in srgb, ${color} 50%, transparent)`, borderWidth: sel ? 2 : 1, color: 'var(--text)',
      }}
    >
      <Handle type="target" position={tgt} isConnectable={false} />
      {g.sub ? (
        <div className="min-w-[170px] text-start">
          <div className="flex items-center gap-1.5 rounded-t-[9px] px-3 py-1.5 font-semibold" style={{ background: `color-mix(in srgb, ${color} 26%, transparent)` }}><KindIcon kind={g.kind} />{g.label}</div>
          <div className="mono px-3 py-1.5 text-[11.5px] ltr" style={{ textAlign: 'left' }}>
            {g.sub.map((r, i) => (r === '—' ? <div key={i} className="my-1 border-t border-line" /> : <div key={i} className="truncate">{r}</div>))}
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-1.5">
          {!terminal && <span className="mt-[2px] shrink-0"><KindIcon kind={g.kind} /></span>}
          <span className="mono whitespace-pre-wrap break-words text-[12px] ltr">{g.label}</span>
        </div>
      )}
      <Handle type="source" position={src} isConnectable={false} />
    </div>
  );
});
const nodeTypes = { d: DiagramNode };

const EMPTY: Record<string, [string, string]> = {
  'no-calls': ['لا توجد استدعاءات بين الدوال في هذا الكود.', 'No calls between functions were found.'],
  'no-classes': ['لا توجد أصناف في هذا الكود.', 'No classes in this code.'],
};

function useDiagram(): Graph | null {
  const s = useApp();
  const root = currentRoot(s);
  const p = s.project;
  return useMemo(() => {
    if (!p || !root) return null;
    const analyses = Object.values(s.analyses);
    const roots = p.mode === 'design' ? [root] : analyses.map((a) => a.root);
    const edges = p.mode === 'design' ? [] : analyses.flatMap((a) => a.edges);
    const scopeNode = (() => {
      const id = s.scope || s.selected;
      let n: CNode | null = id ? findNode(root, id) : null;
      while (n && !['function', 'method', 'constructor'].includes(n.kind)) n = findParent(root, n.id);
      return n || root;
    })();
    const files = analyses.length ? analyses.map((a) => ({ root: a.root, edges: a.edges })) : [{ root, edges: [] }];
    switch (s.diagram) {
      case 'flowchart': return flowchart(scopeNode);
      case 'callgraph': return callGraph(roots, edges);
      case 'class': return classDiagram(roots, edges);
      case 'sequence': return sequenceDiagram(roots, edges);
      case 'deps': return dependencyGraph(files);
      case 'pseudo': return pseudoGraph(scopeNode, s.settings.lang);
      default: return null;
    }
  }, [p, root, s.analyses, s.diagram, s.scope, s.selected, s.settings.lang]); // eslint-disable-line react-hooks/exhaustive-deps
}

function Inner() {
  const t = useT();
  const s = useApp();
  const rf = useReactFlow();
  const graph = useDiagram();
  const [pos, setPos] = useState<Map<string, Pos>>(new Map());
  const [busy, setBusy] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const rtl = s.settings.lang === 'ar';
  const kind = DIAGRAMS.find((d) => d.id === s.diagram)?.render || 'flow';
  const vertical = graph?.direction === 'DOWN';
  lastGraph.current = graph;

  useEffect(() => {
    exportTarget.current = () => {
      const el = wrap.current; if (!el) return null;
      return { el: (el.querySelector('.mermaid-host svg') as HTMLElement | null) || el };
    };
    return () => { exportTarget.current = null; };
  }, []);

  const key = graph ? graph.nodes.map((n) => n.id + n.label.length).join('|') + graph.edges.length : '';
  useEffect(() => {
    if (!graph || kind !== 'flow') return;
    let alive = true;
    setBusy(true);
    layoutGraph(graph, rtl).then((m) => { if (alive) { setPos(m); setBusy(false); requestAnimationFrame(() => rf.fitView({ padding: 0.15, duration: 250, maxZoom: 1.1, minZoom: 0.2 })); } });
    return () => { alive = false; };
  }, [key, rtl, kind]); // eslint-disable-line react-hooks/exhaustive-deps

  const nodes: Node<NData>[] = useMemo(() => (graph?.nodes || []).map((g) => ({
    id: g.id, type: 'd', position: pos.get(g.id) || { x: 0, y: 0 }, draggable: true,
    data: { g, sel: !!g.ref && s.selected === g.ref, vertical, rtl },
  })), [graph, pos, s.selected, vertical, rtl]);
  const edges: RFEdge[] = useMemo(() => (graph?.edges || []).map((e) => ({
    id: e.id, source: e.source, target: e.target, label: e.label, type: graph?.layout === 'tree' ? 'default' : 'smoothstep',
    animated: e.type === 'calls', style: e.dashed ? { strokeDasharray: '5 4' } : undefined,
    markerEnd: graph?.layout === 'tree' ? undefined : { type: MarkerType.ArrowClosed, width: 14, height: 14 },
    className: s.selected && (e.source === s.selected || e.target === s.selected) ? 'hl' : undefined,
  })), [graph, s.selected]);

  const onNodeClick = useCallback((_: React.MouseEvent, n: Node<NData>) => { if (n.data.g.ref) useApp.getState().select(n.data.g.ref); }, []);

  if (!graph) return <div className="flex h-full items-center justify-center p-6 text-center text-muted">{t('لا يوجد كود لعرض هذا المخطط.', 'There is no code to draw this diagram from.')}</div>;
  return (
    <div ref={wrap} className="relative h-full w-full bg-canvas">
      {graph.empty && <div className="pill absolute start-3 top-14 z-10 px-3 py-1.5 text-[12.5px] text-muted">{t(...(EMPTY[graph.empty] || [graph.empty, graph.empty]))}</div>}
      {busy && <Loader2 size={18} className="absolute end-4 top-16 z-10 animate-spin text-brand" />}
      {kind === 'mermaid' && graph.mermaid && <div className="h-full pt-12"><MermaidView code={graph.mermaid} dark={s.settings.theme === 'dark'} /></div>}
      {kind === 'text' && <pre className="mono h-full overflow-auto p-6 pt-16 text-[13.5px] leading-7" dir={rtl ? 'rtl' : 'ltr'}>{graph.text}</pre>}
      {kind === 'flow' && (
        <ReactFlow
          nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodeClick={onNodeClick} onPaneClick={() => useApp.getState().select(null)}
          minZoom={0.05} maxZoom={2.5} onlyRenderVisibleElements={graph.nodes.length > 250} proOptions={{ hideAttribution: true }}
          nodesConnectable={false} zoomOnDoubleClick={false} deleteKeyCode={null}
        >
          <Background gap={22} size={1.1} color="var(--dot)" />
          <Controls showInteractive={false} position={rtl ? 'bottom-left' : 'bottom-right'} />
          <MiniMap style={{ width: 150, height: 100 }} pannable zoomable position={rtl ? 'bottom-right' : 'bottom-left'} nodeColor={(n) => KIND_COLOR[(n.data as NData).g.kind] || '#888'} maskColor="color-mix(in srgb, var(--canvas) 70%, transparent)" />
        </ReactFlow>
      )}
    </div>
  );
}

/** Flowchart, class diagram, call graph, dependencies, sequence and pseudocode views (read-only, linked to the code). */
export function DiagramCanvas() {
  return <ReactFlowProvider><Inner /></ReactFlowProvider>;
}
