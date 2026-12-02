import { useEffect, useState } from 'react';
import type { CNode } from '../core/types';
import { mindmap } from '../core/graph';
import { layoutGraph, type Pos } from './layout';
import { KIND_COLOR } from './kinds';

/** Lightweight static mind map (SVG) for previews: landing demo, lessons, templates. */
export function MiniMapSVG({ root, level = 3, rtl, height = 360, onPick }: { root: CNode | null; level?: number; rtl: boolean; height?: number; onPick?: (n: CNode) => void }) {
  const [pos, setPos] = useState<Map<string, Pos>>(new Map());
  const g = root ? mindmap(root, level, new Set()) : null;
  const key = g ? g.nodes.map((n) => n.id + n.label).join('|') : '';
  useEffect(() => { if (g) layoutGraph(g, 'horizontal', rtl).then(setPos); }, [key, rtl]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!g || !pos.size) return <div style={{ height }} />;
  const xs = [...pos.values()];
  const minX = Math.min(...xs.map((p) => p.x)) - 10, minY = Math.min(...xs.map((p) => p.y)) - 10;
  const maxX = Math.max(...xs.map((p) => p.x + p.w)) + 10, maxY = Math.max(...xs.map((p) => p.y + p.h)) + 10;
  const find = (id: string, r: CNode): CNode | null => (r.id === id ? r : r.children.reduce<CNode | null>((a, c) => a || find(id, c), null));
  return (
    <svg viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`} style={{ width: '100%', height }} role="img" aria-label="mind map preview">
      {g.edges.map((e) => {
        const a = pos.get(e.source), b = pos.get(e.target); if (!a || !b) return null;
        const ax = rtl ? a.x : a.x + a.w, ay = a.y + a.h / 2, bx = rtl ? b.x + b.w : b.x, by = b.y + b.h / 2, mx = (ax + bx) / 2;
        return <path key={e.id} d={`M${ax},${ay} C${mx},${ay} ${mx},${by} ${bx},${by}`} fill="none" stroke="var(--line)" strokeWidth={1.4} />;
      })}
      {g.nodes.map((n) => {
        const p = pos.get(n.id); if (!p) return null;
        const c = KIND_COLOR[n.kind] || '#94A0C2';
        const rootN = n.depth === 0;
        return (
          <g key={n.id} onClick={() => onPick && root && onPick(find(n.id, root)!)} style={{ cursor: onPick ? 'pointer' : undefined }}>
            <rect x={p.x} y={p.y} width={p.w} height={p.h} rx={9} fill={rootN ? c : `color-mix(in srgb, ${c} 14%, var(--panel))`} stroke={`color-mix(in srgb, ${c} 60%, transparent)`} />
            <text x={p.x + p.w / 2} y={p.y + p.h / 2 + 4} textAnchor="middle" direction="ltr" unicodeBidi="plaintext" fontSize={12} fontFamily="IBM Plex Mono, monospace" fill={rootN ? '#0d1424' : 'var(--text)'}>{n.label.length > 42 ? n.label.slice(0, 41) + '…' : n.label}</text>
          </g>
        );
      })}
    </svg>
  );
}
