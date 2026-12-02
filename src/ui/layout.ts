import type { Graph, GNode } from '../core/graph';
import type { Layout } from '../store';

export interface Pos { x: number; y: number; w: number; h: number }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let elkP: Promise<any> | null = null;
const getElk = () => (elkP ||= import('elkjs/lib/elk.bundled.js').then((m) => new m.default()));

export function nodeSize(n: GNode): { w: number; h: number } {
  const lines = n.label.split('\n');
  const longest = Math.max(...lines.map((l) => l.length), 4);
  if (n.sub) {
    const rows = n.sub.length;
    const wide = Math.max(longest, ...n.sub.map((r) => r.length));
    return { w: Math.min(360, Math.max(170, wide * 7.2 + 40)), h: 40 + rows * 19 };
  }
  const w = Math.min(n.kind === 'decision' ? 300 : 340, Math.max(n.kind === 'decision' ? 150 : 96, longest * 7.3 + 54));
  const h = (n.kind === 'decision' ? 56 : 34) + (lines.length - 1) * 17;
  return { w, h };
}

/** O(n) tidy tree layout (horizontal / vertical / two-sided) — keeps thousands of nodes interactive. */
function tidy(g: Graph, dir: 'h' | 'v', rtl: boolean, twoSided: boolean): Map<string, Pos> {
  const pos = new Map<string, Pos>();
  const kids = new Map<string, string[]>();
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const hasParent = new Set<string>();
  for (const e of g.edges) { if (!kids.has(e.source)) kids.set(e.source, []); kids.get(e.source)!.push(e.target); hasParent.add(e.target); }
  const roots = g.nodes.filter((n) => !hasParent.has(n.id));
  const size = new Map(g.nodes.map((n) => [n.id, nodeSize(n)]));
  const GAP_X = dir === 'h' ? 56 : 22, GAP_Y = dir === 'h' ? 12 : 64;
  const ext = new Map<string, number>(); // extent along the "spread" axis
  const spreadOf = (id: string) => (dir === 'h' ? size.get(id)!.h : size.get(id)!.w);
  const depthOf = (id: string) => (dir === 'h' ? size.get(id)!.w : size.get(id)!.h);
  const measure = (id: string): number => {
    const ch = kids.get(id) || [];
    const own = spreadOf(id);
    if (!ch.length) { ext.set(id, own); return own; }
    const sum = ch.reduce((a, c) => a + measure(c), 0) + (ch.length - 1) * GAP_Y;
    const v = Math.max(own, sum); ext.set(id, v); return v;
  };
  // level offsets along depth axis: max node depth-size per level
  const levelSize: number[] = [];
  const lvl = (id: string, d: number) => { levelSize[d] = Math.max(levelSize[d] || 0, depthOf(id)); for (const c of kids.get(id) || []) lvl(c, d + 1); };
  const place = (id: string, d: number, start: number, sign: number, offs: number[]) => {
    const e = ext.get(id)!;
    const s = size.get(id)!;
    const center = start + e / 2;
    const depthPos = offs[d] * sign - (sign < 0 ? depthOf(id) : 0);
    if (dir === 'h') pos.set(id, { x: depthPos, y: center - s.h / 2, ...s });
    else pos.set(id, { x: center - s.w / 2, y: depthPos, ...s });
    const ch = kids.get(id) || [];
    const sum = ch.reduce((a, c) => a + ext.get(c)!, 0) + (ch.length - 1) * GAP_Y;
    let cur = center - sum / 2;
    for (const c of ch) { place(c, d + 1, cur, sign, offs); cur += ext.get(c)! + GAP_Y; }
  };
  let cursor = 0;
  for (const r of roots) {
    measure(r.id);
    levelSize.length = 0; lvl(r.id, 0);
    const offs: number[] = [0];
    for (let i = 1; i < levelSize.length + 1; i++) offs[i] = offs[i - 1] + (levelSize[i - 1] || 0) + GAP_X;
    if (twoSided && dir === 'h') {
      const ch = kids.get(r.id) || [];
      const s = size.get(r.id)!;
      pos.set(r.id, { x: -s.w / 2, y: cursor - s.h / 2, ...s });
      const half = Math.ceil(ch.length / 2);
      const sides = [ch.slice(0, half), ch.slice(half)];
      sides.forEach((list, si) => {
        const sign = si === 0 ? 1 : -1;
        const total = list.reduce((a, c) => a + ext.get(c)!, 0) + Math.max(0, list.length - 1) * GAP_Y;
        let cur = cursor - total / 2;
        const o2 = offs.map((v) => v + s.w / 2 - offs[1] + GAP_X);
        for (const c of list) { place(c, 1, cur, rtl ? -sign : sign, o2); cur += ext.get(c)! + GAP_Y; }
      });
      cursor += ext.get(r.id)! + 80;
      continue;
    }
    place(r.id, 0, cursor, dir === 'h' && rtl ? -1 : 1, offs);
    cursor += ext.get(r.id)! + 80;
  }
  void byId;
  return pos;
}

function radial(g: Graph): Map<string, Pos> {
  const pos = new Map<string, Pos>();
  const kids = new Map<string, string[]>();
  const hasParent = new Set<string>();
  for (const e of g.edges) { (kids.get(e.source) || kids.set(e.source, []).get(e.source)!).push(e.target); hasParent.add(e.target); }
  const size = new Map(g.nodes.map((n) => [n.id, nodeSize(n)]));
  const leaves = new Map<string, number>();
  const count = (id: string): number => { const ch = kids.get(id) || []; const v = ch.length ? ch.reduce((a, c) => a + count(c), 0) : 1; leaves.set(id, v); return v; };
  const R = 230;
  const place = (id: string, d: number, a0: number, a1: number) => {
    const s = size.get(id)!;
    const a = (a0 + a1) / 2;
    const r = d * R;
    pos.set(id, { x: Math.cos(a) * r - s.w / 2, y: Math.sin(a) * r - s.h / 2, ...s });
    let cur = a0;
    const total = leaves.get(id)!;
    for (const c of kids.get(id) || []) { const span = ((a1 - a0) * leaves.get(c)!) / total; place(c, d + 1, cur, cur + span); cur += span; }
  };
  const roots = g.nodes.filter((n) => !hasParent.has(n.id));
  let ox = 0;
  for (const r of roots) { count(r.id); place(r.id, 0, 0, Math.PI * 2); ox += 1; }
  return pos;
}

function grid(g: Graph): Map<string, Pos> {
  const pos = new Map<string, Pos>();
  const cols = Math.max(1, Math.ceil(Math.sqrt(g.nodes.length)));
  g.nodes.forEach((n, i) => { const s = nodeSize(n); pos.set(n.id, { x: (i % cols) * 260, y: Math.floor(i / cols) * 110, ...s }); });
  return pos;
}

async function elkLayout(g: Graph, algorithm: string, direction: string): Promise<Map<string, Pos>> {
  const elk = await getElk();
  const res = await elk.layout({
    id: 'root',
    layoutOptions: {
      'elk.algorithm': algorithm, 'elk.direction': direction,
      'elk.spacing.nodeNode': '34', 'elk.layered.spacing.nodeNodeBetweenLayers': '56', 'elk.edgeRouting': 'POLYLINE',
      'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF', 'elk.stress.desiredEdgeLength': '170', 'elk.force.iterations': '300',
    },
    children: g.nodes.map((n) => { const s = nodeSize(n); return { id: n.id, width: s.w, height: s.h }; }),
    edges: g.edges.filter((e) => e.source !== e.target).map((e) => ({ id: e.id, sources: [e.source], targets: [e.target] })),
  });
  const pos = new Map<string, Pos>();
  for (const c of res.children || []) pos.set(c.id, { x: c.x || 0, y: c.y || 0, w: c.width || 100, h: c.height || 36 });
  return pos;
}

export async function layoutGraph(g: Graph, layout: Layout, rtl: boolean): Promise<Map<string, Pos>> {
  if (!g.nodes.length) return new Map();
  if (g.layout === 'tree') {
    if (g.direction === 'DOWN' || layout === 'vertical') return tidy(g, 'v', rtl, false);
    if (layout === 'radial') return radial(g);
    if (layout === 'grid') return grid(g);
    if (layout === 'network') return elkLayout(g, 'stress', 'RIGHT');
    if (layout === 'tree') return tidy(g, 'h', rtl, true);
    return tidy(g, 'h', rtl, false);
  }
  if (g.layout === 'force' || layout === 'network') return elkLayout(g, 'stress', 'RIGHT');
  if (layout === 'grid') return grid(g);
  const dir = g.direction === 'RIGHT' ? (rtl ? 'LEFT' : 'RIGHT') : 'DOWN';
  return elkLayout(g, 'layered', layout === 'vertical' ? 'DOWN' : layout === 'horizontal' && g.direction !== 'DOWN' ? dir : dir);
}
