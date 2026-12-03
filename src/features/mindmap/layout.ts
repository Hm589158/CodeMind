import type { Graph } from '../../core/diagrams';
import type { UIProps } from '../../core/types';
import { BRANCH_COLORS, measureLabel, nodeStyle } from './theme';

export type MapLayout = 'balanced' | 'right' | 'left' | 'down' | 'tree' | 'tree-down';

/** Layouts that draw every topic as a box (no underlined topics). */
export const boxedLayout = (m: MapLayout) => m === 'down' || m === 'tree-down';

export interface MapNode {
  id: string;
  ref: string;
  label: string;
  kind: string;
  depth: number;
  parent: MapNode | null;
  children: MapNode[];
  collapsed: boolean;
  hidden: number;           // number of direct children hidden by folding
  ui?: UIProps;
  color: string;            // branch colour
  mono: boolean;
  icon: boolean;
  boxed: boolean;
  w: number; h: number;
  x: number; y: number;     // centre
  side: 1 | -1;             // horizontal direction from the root
  sub: number;              // extent of the subtree along the stacking axis
}

const SANS_KINDS = new Set(['program', 'file', 'note', 'module']);

/** Turns the visible mind-map graph (core/diagrams.mindmap) into a measured tree. */
export function buildTree(g: Graph, opts: { boxedAll?: boolean } = {}): MapNode | null {
  if (!g.nodes.length) return null;
  const byId = new Map<string, MapNode>();
  let root: MapNode | null = null;
  for (const n of g.nodes) {
    const mn: MapNode = {
      id: n.id, ref: n.ref || n.id, label: n.label, kind: n.kind, depth: n.depth || 0, parent: null, children: [],
      collapsed: !!n.collapsed, hidden: n.collapsed ? n.childCount || 0 : 0, ui: n.ui, color: '', mono: !SANS_KINDS.has(n.kind) && !n.ui?.shape,
      icon: false, boxed: false, w: 0, h: 0, x: 0, y: 0, side: 1, sub: 0,
    };
    byId.set(n.id, mn);
  }
  for (const n of g.nodes) {
    const mn = byId.get(n.id)!;
    const par = n.parent ? byId.get(n.parent) : null;
    if (par) { mn.parent = par; par.children.push(mn); } else if (!root) root = mn;
  }
  if (!root) return null;
  const visit = (n: MapNode, depth: number, color: string) => {
    n.depth = depth;
    n.color = n.ui?.color || color;
    if (n.kind === 'note' || n.kind === 'comment') n.mono = false;
    n.icon = depth >= 1 && !SANS_KINDS.has(n.kind) && n.kind !== 'comment';
    n.boxed = depth <= 1 || !!opts.boxedAll || !!n.ui?.shape;
    const extra = (n.icon ? 22 : 0) + (n.ui?.icon ? 22 : 0) + (n.ui?.note ? 12 : 0);
    const m = measureLabel(n.label, depth, nodeStyle(depth, n.boxed), n.mono, extra);
    n.w = m.w; n.h = m.h;
    n.children.forEach((c, i) => visit(c, depth + 1, depth === 0 ? BRANCH_COLORS[i % BRANCH_COLORS.length] : n.color));
  };
  visit(root, 0, '#5B5BD6');
  return root;
}

const H_GAP = (d: number) => (d === 0 ? 64 : d === 1 ? 40 : 30);
const V_GAP = (d: number) => (d === 0 ? 22 : d === 1 ? 12 : 6);
const DOWN_V = 56, DOWN_H = 18;
/** gaps of the top-down tree: tighter than the org chart */
const TD_V = 34, TD_H = 12;

function measureH(n: MapNode): number {
  if (!n.children.length) { n.sub = n.h; return n.sub; }
  const sum = n.children.reduce((a, c) => a + measureH(c), 0) + V_GAP(n.depth) * (n.children.length - 1);
  n.sub = Math.max(n.h, sum);
  return n.sub;
}

function placeH(n: MapNode, kids: MapNode[], side: 1 | -1) {
  const gap = V_GAP(n.depth);
  const total = kids.reduce((a, c) => a + c.sub, 0) + gap * Math.max(0, kids.length - 1);
  let y = n.y - total / 2; // children are centred on their parent, inside the slot measured for it
  for (const c of kids) {
    c.side = side;
    c.x = n.x + side * (n.w / 2 + H_GAP(n.depth) + c.w / 2);
    const slot = y + c.sub / 2;
    c.y = slot;
    placeH(c, c.children, side);
    y += c.sub + gap;
  }
}

function measureW(n: MapNode, gh = DOWN_H): number {
  if (!n.children.length) { n.sub = n.w; return n.sub; }
  const sum = n.children.reduce((a, c) => a + measureW(c, gh), 0) + gh * (n.children.length - 1);
  n.sub = Math.max(n.w, sum);
  return n.sub;
}

function placeDown(n: MapNode, gv = DOWN_V, gh = DOWN_H) {
  const total = n.children.reduce((a, c) => a + c.sub, 0) + gh * Math.max(0, n.children.length - 1);
  let x = n.x - total / 2;
  for (const c of n.children) {
    c.side = 1;
    c.x = x + c.sub / 2;
    c.y = n.y + n.h / 2 + gv + c.h / 2;
    placeDown(c, gv, gh);
    x += c.sub + gh;
  }
}

/** Tree (outline) layout: every topic sits below its parent, indented to the right, like a file tree. */
const TREE_INDENT = 30;
function placeTree(n: MapNode, cursor: number): number {
  const left = n.x - n.w / 2;
  let y = cursor;
  for (const c of n.children) {
    c.side = 1;
    c.x = left + TREE_INDENT + c.w / 2;
    c.y = y + c.h / 2;
    y = placeTree(c, y + c.h + (n.depth === 0 ? 10 : 6));
    y += n.depth === 0 ? 8 : 0;
  }
  return y;
}

export interface Laid { root: MapNode; list: MapNode[]; bounds: { x: number; y: number; w: number; h: number } }

export function layoutTree(root: MapNode, mode: MapLayout): Laid {
  root.x = 0; root.y = 0; root.side = 1;
  if (mode === 'tree') {
    placeTree(root, root.h / 2 + 18);
  } else if (mode === 'down') {
    measureW(root);
    placeDown(root);
  } else if (mode === 'tree-down') {
    measureW(root, TD_H);
    placeDown(root, TD_V, TD_H);
  } else {
    root.children.forEach(measureH);
    if (mode === 'balanced' && root.children.length > 1) {
      const total = root.children.reduce((a, c) => a + c.sub, 0);
      const right: MapNode[] = [], left: MapNode[] = [];
      let acc = 0;
      for (const c of root.children) {
        if (!right.length || acc + c.sub / 2 <= total / 2) { right.push(c); acc += c.sub; } else left.push(c);
      }
      placeH(root, right, 1);
      placeH(root, left.reverse(), -1); // clockwise reading order
    } else placeH(root, root.children, mode === 'left' ? -1 : 1);
  }
  const list: MapNode[] = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const rec = (n: MapNode) => {
    list.push(n);
    minX = Math.min(minX, n.x - n.w / 2); maxX = Math.max(maxX, n.x + n.w / 2);
    minY = Math.min(minY, n.y - n.h / 2); maxY = Math.max(maxY, n.y + n.h / 2);
    n.children.forEach(rec);
  };
  rec(root);
  return { root, list, bounds: { x: minX, y: minY, w: maxX - minX, h: maxY - minY } };
}

export interface Pt { x: number; y: number; w: number; h: number }

/** Tapered, organic connector between a parent and a child (filled SVG path). */
export function branchPath(p: Pt, pd: number, c: Pt, cd: number, side: 1 | -1, mode: MapLayout, childBoxed: boolean, parentBoxed: boolean): string {
  const w0 = pd === 0 ? 9 : pd === 1 ? 3.2 : 2.2;
  const w1 = cd === 1 ? 3.4 : cd === 2 ? 2.6 : 2;
  if (mode === 'tree') {
    // elbow: down from under the parent's left side, then right into the child
    const t = pd === 0 ? 2.6 : 1.8;
    const x0 = p.x - p.w / 2 + Math.min(14, p.w / 2), y1 = p.y + p.h / 2;
    const x2 = c.x - c.w / 2 + (childBoxed ? 1 : 0), y2 = childBoxed ? c.y : c.y + c.h / 2 - 1;
    return `M${x0 - t / 2},${y1} L${x0 + t / 2},${y1} L${x0 + t / 2},${y2 - t / 2} L${x2},${y2 - t / 2} L${x2},${y2 + t / 2} L${x0 - t / 2},${y2 + t / 2} Z`;
  }
  if (mode === 'tree-down') {
    // straight line from the bottom of the parent to the top of the child
    const t = pd === 0 ? 2.2 : 1.6;
    const x1 = p.x, y1 = p.y + p.h / 2 - 2, x2 = c.x, y2 = c.y - c.h / 2 + 2;
    const len = Math.hypot(x2 - x1, y2 - y1) || 1, nx = (-(y2 - y1) / len) * t / 2, ny = ((x2 - x1) / len) * t / 2;
    return `M${x1 + nx},${y1 + ny} L${x2 + nx},${y2 + ny} L${x2 - nx},${y2 - ny} L${x1 - nx},${y1 - ny} Z`;
  }
  if (mode === 'down') {
    const x1 = p.x, y1 = p.y + (pd === 0 ? 0 : p.h / 2);
    const x2 = c.x, y2 = c.y - c.h / 2;
    const my = (y1 + y2) / 2;
    return `M${x1 - w0 / 2},${y1} C${x1 - w0 / 2},${my} ${x2 - w1 / 2},${my} ${x2 - w1 / 2},${y2} L${x2 + w1 / 2},${y2} C${x2 + w1 / 2},${my} ${x1 + w0 / 2},${my} ${x1 + w0 / 2},${y1} Z`;
  }
  const s = side;
  const x1 = pd === 0 ? p.x : p.x + s * (p.w / 2 - (parentBoxed ? 2 : 0));
  const y1 = pd === 0 || parentBoxed ? p.y : p.y + p.h / 2 - 1;
  const x2 = c.x - s * (c.w / 2 - (childBoxed ? 2 : 0));
  const y2 = childBoxed ? c.y : c.y + c.h / 2 - 1;
  const dx = Math.abs(x2 - x1);
  const c1 = x1 + s * dx * 0.55, c2 = x2 - s * dx * 0.45;
  return `M${x1},${y1 - w0 / 2} C${c1},${y1 - w0 / 2} ${c2},${y2 - w1 / 2} ${x2},${y2 - w1 / 2} L${x2},${y2 + w1 / 2} C${c2},${y2 + w1 / 2} ${c1},${y1 + w0 / 2} ${x1},${y1 + w0 / 2} Z`;
}

/** Curved dashed arrow for user-defined relationships. */
export function relationPath(a: Pt, b: Pt): { d: string; mx: number; my: number } {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const bend = Math.min(120, len * 0.3);
  const cx = (a.x + b.x) / 2 + nx * bend, cy = (a.y + b.y) / 2 + ny * bend;
  const sx = a.x + (dx / len) * (a.w / 2), sy = a.y + (dy / len) * (a.h / 2);
  const ex = b.x - (dx / len) * (b.w / 2 + 6), ey = b.y - (dy / len) * (b.h / 2 + 6);
  return { d: `M${sx},${sy} Q${cx},${cy} ${ex},${ey}`, mx: (sx + 2 * cx + ex) / 4, my: (sy + 2 * cy + ey) / 4 };
}

export function subtreeBounds(n: MapNode, pos: (id: string) => Pt | undefined) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const rec = (x: MapNode) => {
    const p = pos(x.id); if (!p) return;
    minX = Math.min(minX, p.x - p.w / 2); maxX = Math.max(maxX, p.x + p.w / 2);
    minY = Math.min(minY, p.y - p.h / 2); maxY = Math.max(maxY, p.y + p.h / 2);
    x.children.forEach(rec);
  };
  rec(n);
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

