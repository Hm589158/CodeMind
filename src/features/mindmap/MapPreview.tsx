import { useEffect, useMemo, useRef, useState } from 'react';
import type { CNode } from '../../core/types';
import { findNode } from '../../core/types';
import { mindmap } from '../../core/diagrams';
import { KIND_ICON } from '../../shared/kinds';
import { buildTree, layoutTree, branchPath, type MapLayout } from './layout';
import { nodeStyle, fontSize, MONO_FONT, SANS_FONT, loadMapFonts, isMono, textOn } from './theme';

/**
 * Read-only, auto-fitted mind map using the same layout and visual language as the editor.
 * Used by the landing page, the template gallery and lessons.
 */
export function MapPreview({ root, level = 3, height = 360, layout = 'balanced', onPick, maxScale = 1 }: { root: CNode | null; level?: number; rtl?: boolean; height?: number; layout?: MapLayout; onPick?: (n: CNode) => void; maxScale?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [fonts, setFonts] = useState(0);
  useEffect(() => { loadMapFonts().then(() => setFonts((x) => x + 1)); }, []);
  useEffect(() => {
    const el = box.current; if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const laid = useMemo(() => {
    if (!root) return null;
    const t = buildTree(mindmap(root, level, new Set()));
    return t ? layoutTree(t, layout) : null;
  }, [root, level, layout, fonts]); // eslint-disable-line react-hooks/exhaustive-deps
  const pad = 20;
  const b = laid?.bounds;
  const k = laid && width && b ? Math.min(maxScale, (width - pad * 2) / b.w, (height - pad * 2) / b.h) : 0;
  const ox = b ? width / 2 - (b.x + b.w / 2) * k : 0, oy = b ? height / 2 - (b.y + b.h / 2) * k : 0;
  return (
    <div ref={box} className="relative w-full overflow-hidden" style={{ height }} role="img" aria-label="mind map preview">
      {laid && k > 0 && (
        <div className="absolute left-0 top-0" style={{ transform: `translate(${ox}px, ${oy}px) scale(${k})`, transformOrigin: '0 0' }}>
          <svg className="absolute left-0 top-0 overflow-visible" width="1" height="1" aria-hidden>
            {laid.list.map((n) => n.parent && <path key={n.id} d={branchPath(n.parent, n.parent.depth, n, n.depth, n.side, layout, n.boxed, n.parent.boxed)} fill={n.color} opacity={0.92} />)}
          </svg>
          {laid.list.map((n) => {
            const st = nodeStyle(n.depth, n.boxed);
            const rootN = n.depth === 0, main = n.depth === 1;
            const Icon = KIND_ICON[n.kind];
            return (
              <div key={n.id} className={`absolute box-border ${onPick ? 'cursor-pointer' : ''}`}
                onClick={() => { if (onPick && root) { const x = findNode(root, n.ref); if (x) onPick(x); } }}
                style={{
                  left: n.x - n.w / 2, top: n.y - n.h / 2, width: n.w, height: n.h, padding: `${st.padY}px ${st.padX}px`,
                  borderRadius: rootN ? 18 : main ? 12 : 9, background: rootN ? 'var(--root-bg)' : main ? n.color : 'transparent',
                  color: rootN ? '#fff' : main ? textOn(n.color) : 'var(--text)', borderBottom: n.boxed ? undefined : `${n.depth === 2 ? 2.6 : 2}px solid ${n.color}`,
                  fontSize: fontSize(st, n.mono, n.depth), fontWeight: st.weight, lineHeight: `${st.lineHeight}px`, fontFamily: isMono(n.mono, n.depth) ? MONO_FONT : SANS_FONT,
                  boxShadow: rootN ? '0 10px 30px -10px color-mix(in srgb, var(--brand) 70%, transparent)' : undefined,
                }}>
                <div className="flex items-start gap-1.5">
                  {n.icon && Icon && <Icon size={16} className="mt-[2px] shrink-0" style={{ color: rootN ? '#fff' : main ? textOn(n.color) : n.color, opacity: rootN || main ? 0.9 : 1 }} />}
                  <span className="min-w-0 flex-1 whitespace-pre-wrap" dir="auto" style={{ overflowWrap: 'anywhere' }}>{n.label}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
