import type { layoutTree } from './layout';

type View = { x: number; y: number; k: number };

/** Overview of the whole map with the visible area; click to jump there. */
export function MiniMap({ laid, view, wrap, onJump }: { laid: NonNullable<ReturnType<typeof layoutTree>>; view: View; wrap: HTMLDivElement | null; onJump: (x: number, y: number) => void }) {
  const W = 180, H = 120, pad = 8;
  const b = laid.bounds;
  const sc = Math.min((W - pad * 2) / Math.max(1, b.w), (H - pad * 2) / Math.max(1, b.h));
  const ox = pad + (W - pad * 2 - b.w * sc) / 2 - b.x * sc, oy = pad + (H - pad * 2 - b.h * sc) / 2 - b.y * sc;
  const vw = wrap ? wrap.clientWidth / view.k : 0, vh = wrap ? wrap.clientHeight / view.k : 0;
  const vx = -view.x / view.k, vy = -view.y / view.k;
  const jump = (e: React.PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); onJump((e.clientX - r.left - ox) / sc, (e.clientY - r.top - oy) / sc); };
  return (
    <svg className="mm-ui pill absolute bottom-16 end-3 cursor-pointer" width={W} height={H} onPointerDown={(e) => { e.stopPropagation(); jump(e); }} aria-label="mini map">
      {laid.list.length < 4000 && laid.list.map((n) => <rect key={n.id} x={ox + (n.x - n.w / 2) * sc} y={oy + (n.y - n.h / 2) * sc} width={Math.max(1.5, n.w * sc)} height={Math.max(1.5, n.h * sc)} rx={1} fill={n.depth === 0 ? 'var(--brand)' : n.color} opacity={n.depth <= 1 ? 0.9 : 0.55} />)}
      <rect x={ox + vx * sc} y={oy + vy * sc} width={vw * sc} height={vh * sc} fill="var(--brand)" fillOpacity={0.08} stroke="var(--brand)" strokeWidth={1.2} rx={3} />
    </svg>
  );
}
