import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Minus, Plus, Maximize, Map as MapIcon, Presentation, ChevronLeft, ChevronRight, X, Search, FoldVertical, UnfoldVertical,
  GitFork, ArrowRightFromLine, ArrowLeftFromLine, Network,
} from 'lucide-react';
import { useApp, currentRoot } from '../../state/store';
import { useT } from '../../shared/i18n';
import { mindmap } from '../../core/diagrams';
import { walk, findNode, type CNode } from '../../core/types';
import { KIND_ICON, ioIcon } from '../../shared/kinds';
import { addChild, addSibling, deleteNodes, moveNode, copyNodes, pasteNodes, duplicateNode, toggleCollapse, collapseAll, commitLabel, addRelation, removeRelation } from '../../state/actions';
import { askText, askConfirm } from '../../shared/ui/dialogs';
import { exportTarget } from '../canvas/registry';
import { buildTree, layoutTree, branchPath, relationPath, subtreeBounds, type MapLayout, type MapNode, type Pt } from './layout';
import { nodeStyle, fontSize, MONO_FONT, SANS_FONT, loadMapFonts, isMono } from './theme';
import { NodeToolbar } from './NodeToolbar';

type View = { x: number; y: number; k: number };
const MIN_K = 0.08, MAX_K = 2.5;
const reduceMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface MindMapProps { onInspect?: (tab?: 'format' | 'details' | 'explain' | 'ai') => void }

/** Mindomo-style mind map: central topic, coloured organic branches, keyboard-first editing. */
export function MindMap({ onInspect }: MindMapProps) {
  const t = useT();
  const s = useApp();
  const p = s.project!;
  const root = currentRoot(s);
  const rtl = s.settings.lang === 'ar';
  const layout: MapLayout = p.mapLayout || 'balanced';
  const design = p.mode === 'design';

  // ---------------------------------------------------------------- tree + layout
  const [fontsReady, setFontsReady] = useState(0);
  useEffect(() => { loadMapFonts().then(() => setFontsReady((x) => x + 1)); }, []);

  const graph = useMemo(() => {
    if (!root) return null;
    const collapsed = new Set(p.collapsed);
    if (design) walk(root, (n) => { if (n.ui?.collapsed) collapsed.add(n.id); });
    const g = mindmap(root, design ? 5 : s.level, collapsed);
    if (!design) for (const n of g.nodes) n.ui = { ...(n.ui || {}), ...(p.styles[n.id] || {}) };
    return g;
  }, [root, p.collapsed, p.styles, s.level, design]);

  const laid = useMemo(() => {
    if (!graph) return null;
    const tree = buildTree(graph, { boxedAll: layout === 'down' });
    return tree ? layoutTree(tree, layout) : null;
  }, [graph, layout, fontsReady]); // eslint-disable-line react-hooks/exhaustive-deps

  const byId = useMemo(() => new Map((laid?.list || []).map((n) => [n.id, n])), [laid]);

  // ---------------------------------------------------------------- animated positions
  const [frame, setFrame] = useState<Map<string, Pt>>(new Map());
  const prevFrame = useRef<Map<string, Pt>>(new Map());
  const appeared = useRef<Set<string>>(new Set());
  useLayoutEffect(() => {
    if (!laid) { setFrame(new Map()); return; }
    const target = new Map<string, Pt>(laid.list.map((n) => [n.id, { x: n.x, y: n.y, w: n.w, h: n.h }]));
    const from = prevFrame.current;
    appeared.current = new Set(laid.list.filter((n) => from.size && !from.has(n.id)).map((n) => n.id));
    if (!from.size || laid.list.length > 700 || reduceMotion()) { prevFrame.current = target; setFrame(target); return; }
    const start = new Map<string, Pt>();
    for (const n of laid.list) {
      let src = from.get(n.id);
      for (let a = n.parent; !src && a; a = a.parent) src = from.get(a.id);
      start.set(n.id, src ? { ...src, w: n.w, h: n.h } : target.get(n.id)!);
    }
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / 300);
      const e = 1 - Math.pow(1 - k, 3);
      const m = new Map<string, Pt>();
      for (const [id, to] of target) { const f = start.get(id)!; m.set(id, { x: f.x + (to.x - f.x) * e, y: f.y + (to.y - f.y) * e, w: to.w, h: to.h }); }
      prevFrame.current = m;
      setFrame(m);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [laid]);

  // ---------------------------------------------------------------- viewport (pan / zoom)
  const wrap = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const view = useRef<View>({ x: 0, y: 0, k: 1 });
  const [zoom, setZoom] = useState(1);
  const [, setTick] = useState(0);
  const tickRaf = useRef(0);
  const bump = useCallback(() => {
    if (tickRaf.current) return;
    tickRaf.current = requestAnimationFrame(() => { tickRaf.current = 0; setZoom(view.current.k); setTick((x) => x + 1); });
  }, []);
  const apply = useCallback((animate = false) => {
    const el = world.current; if (!el) return;
    const v = view.current;
    el.style.transition = animate && !reduceMotion() ? 'transform 420ms cubic-bezier(.2,.8,.2,1)' : 'none';
    el.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.k})`;
    bump();
  }, [bump]);

  const fitBox = useCallback((b: { x: number; y: number; w: number; h: number }, animate = true, maxK = 1.1, pad = 60) => {
    const el = wrap.current; if (!el) return;
    const W = el.clientWidth, H = el.clientHeight;
    const k = Math.max(MIN_K, Math.min(maxK, (W - pad * 2) / Math.max(1, b.w), (H - pad * 2) / Math.max(1, b.h)));
    view.current = { k, x: W / 2 - (b.x + b.w / 2) * k, y: H / 2 - (b.y + b.h / 2) * k };
    apply(animate);
  }, [apply]);
  const fit = useCallback((animate = true) => { if (laid) fitBox(laid.bounds, animate); }, [laid, fitBox]);
  /** First view of a map: fit it, but never below a readable zoom — then keep the central topic in view. */
  const initialView = useCallback(() => {
    const el = wrap.current; if (!el || !laid) return;
    fitBox(laid.bounds, false);
    if (view.current.k < 0.72) {
      const k = 0.72, r = laid.root;
      const W = el.clientWidth, H = el.clientHeight, b = laid.bounds;
      // centre on the root, shifted so that as much of the map as possible is visible
      const cx = Math.min(Math.max(r.x, b.x + W / 2 / k - 40), b.x + b.w - W / 2 / k + 40);
      view.current = { k, x: W / 2 - (b.w * k < W ? b.x + b.w / 2 : cx) * k, y: H / 2 - (b.h * k < H ? b.y + b.h / 2 : r.y) * k };
      apply(false);
    }
  }, [laid, fitBox, apply]);

  const zoomAt = useCallback((factor: number, cx?: number, cy?: number) => {
    const el = wrap.current; if (!el) return;
    const v = view.current;
    const px = cx ?? el.clientWidth / 2, py = cy ?? el.clientHeight / 2;
    const k = Math.max(MIN_K, Math.min(MAX_K, v.k * factor));
    view.current = { k, x: px - ((px - v.x) / v.k) * k, y: py - ((py - v.y) / v.k) * k };
    apply(false);
  }, [apply]);

  const centerOn = useCallback((id: string, animate = true) => {
    const el = wrap.current; const n = byId.get(id); if (!el || !n) return;
    const v = view.current;
    const sx = n.x * v.k + v.x, sy = n.y * v.k + v.y;
    const m = 80;
    if (sx > m && sx < el.clientWidth - m && sy > m && sy < el.clientHeight - m) return; // already visible
    view.current = { ...v, x: el.clientWidth / 2 - n.x * v.k, y: el.clientHeight / 2 - n.y * v.k };
    apply(animate);
  }, [byId, apply]);

  // fit when a different map is shown (project / file / layout)
  const fitKey = `${p.id}|${p.activeFile}|${p.mode}|${layout}`;
  const fitted = useRef('');
  useEffect(() => {
    if (!laid || fitted.current === fitKey) return;
    fitted.current = fitKey;
    requestAnimationFrame(() => initialView());
  }, [laid, fitKey, initialView]);

  // wheel: pan, ctrl/⌘ + wheel (and trackpad pinch): zoom
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest('.mm-scroll')) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.0022), e.clientX - r.left, e.clientY - r.top);
      else { view.current = { ...view.current, x: view.current.x - e.deltaX, y: view.current.y - e.deltaY }; apply(false); }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt, apply]);

  // keep the map in place when the pane is resized
  useEffect(() => {
    const el = wrap.current; if (!el || typeof ResizeObserver === 'undefined') return;
    let last = { w: el.clientWidth, h: el.clientHeight };
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth, h = el.clientHeight;
      view.current = { ...view.current, x: view.current.x + (w - last.w) / 2, y: view.current.y + (h - last.h) / 2 };
      last = { w, h }; apply(false);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [apply]);

  // export: the world element rendered at 1:1 around the map bounds
  useEffect(() => {
    exportTarget.current = () => {
      const el = world.current; if (!el || !laid) return null;
      const pad = 40, b = laid.bounds;
      return { el, width: Math.ceil(b.w + pad * 2), height: Math.ceil(b.h + pad * 2), style: { transform: `translate(${pad - b.x}px, ${pad - b.y}px)`, transition: 'none' } };
    };
    return () => { exportTarget.current = null; };
  }, [laid]);

  // ---------------------------------------------------------------- interaction state
  const [editing, setEditing] = useState<{ id: string; text: string; fresh?: boolean } | null>(null);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number; over: string | null } | null>(null);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [search, setSearch] = useState<string | null>(null);
  const [matchIdx, setMatchIdx] = useState(0);
  const [mini, setMini] = useState(false);
  const [present, setPresent] = useState<number | null>(null);
  const pendingEdit = useRef<string | null>(null);

  const selected = s.selected;
  const selNode = selected ? laid?.list.find((n) => n.ref === selected) || null : null;
  useEffect(() => { if (selNode) centerOn(selNode.id); }, [selNode?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // start editing nodes created by Tab / Enter once they appear in the layout
  useEffect(() => {
    const id = pendingEdit.current;
    if (!id || !laid) return;
    const n = laid.list.find((x) => x.ref === id);
    if (n) { pendingEdit.current = null; setEditing({ id: n.ref, text: '', fresh: true }); centerOn(n.id); }
  }, [laid, centerOn]);

  const traceRef = useMemo(() => {
    if (!s.trace.active || !root) return null;
    const step = s.run.steps[s.trace.step]; if (!step) return null;
    const line = step[0] - 1;
    let best: CNode | null = null;
    walk(root, (n) => { const r = n.ranges?.node; if (r && !n.props.inline && n.kind !== 'comment' && r.start.row <= line && r.end.row >= line) { if (!best || (r.end.index - r.start.index) < (best.ranges!.node!.end.index - best.ranges!.node!.start.index)) best = n; } });
    return (best as CNode | null)?.id || null;
  }, [s.trace, s.run.steps, root]);
  useEffect(() => { if (traceRef) centerOn(traceRef); }, [traceRef, centerOn]);

  const matches = useMemo(() => {
    if (!search?.trim() || !laid) return [] as MapNode[];
    const q = search.trim().toLowerCase();
    return laid.list.filter((n) => n.label.toLowerCase().includes(q));
  }, [search, laid]);
  const matchSet = useMemo(() => new Set(matches.map((m) => m.id)), [matches]);
  useEffect(() => { const m = matches[matchIdx % Math.max(1, matches.length)]; if (m) { centerOn(m.id); } }, [matches, matchIdx, centerOn]);

  // presentation: root, then each main branch
  const steps = laid ? [laid.root, ...laid.root.children] : [];
  const presentNode = present !== null ? steps[present] : null;
  const inPresent = useMemo(() => {
    if (!presentNode || present === 0) return null;
    const ids = new Set<string>([laid!.root.id]);
    const rec = (n: MapNode) => { ids.add(n.id); n.children.forEach(rec); };
    rec(presentNode);
    return ids;
  }, [presentNode, present, laid]);
  useEffect(() => {
    if (present === null || !presentNode || !laid) return;
    const b = present === 0 ? laid.bounds : subtreeBounds(presentNode, (id) => byId.get(id));
    fitBox(b, true, 1.6, 90);
  }, [present]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------------------------------------------------------- actions
  const startEdit = (id: string, text?: string) => { const n = laid?.list.find((x) => x.ref === id); if (n) setEditing({ id, text: text ?? n.label }); };
  const addChildTopic = useCallback((parentRef: string) => {
    if (design) { const n = addChild(parentRef, 'note'); if (n) pendingEdit.current = n.id; }
    else onInspect?.('details');
  }, [design, onInspect]);
  const addSiblingTopic = useCallback((ref: string) => {
    if (!root || ref === root.id) return addChildTopic(ref);
    if (design) {
      const before = new Set<string>(); walk(root, (n) => { before.add(n.id); });
      addSibling(ref, 'note');
      const after = currentRoot(useApp.getState());
      if (after) walk(after, (n) => { if (!before.has(n.id)) pendingEdit.current = n.id; });
    } else onInspect?.('details');
  }, [design, root, addChildTopic, onInspect]);

  const onNodeDown = (e: React.PointerEvent, n: MapNode) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    wrap.current?.focus({ preventScroll: true });
    if (connectFrom) {
      if (connectFrom !== n.ref) askText(t('اسم العلاقة (اختياري)', 'Relationship label (optional)')).then((label) => { if (label !== null) addRelation(connectFrom, n.ref, label); });
      setConnectFrom(null);
      return;
    }
    const sx = e.clientX, sy = e.clientY;
    let dragging = false;
    const rect = wrap.current!.getBoundingClientRect();
    const toWorld = (cx: number, cy: number) => ({ x: (cx - rect.left - view.current.x) / view.current.k, y: (cy - rect.top - view.current.y) / view.current.k });
    const banned = new Set<string>(); const rec = (x: MapNode) => { banned.add(x.id); x.children.forEach(rec); }; rec(n);
    const move = (ev: PointerEvent) => {
      if (!dragging && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
      if (n.depth === 0) return;
      dragging = true;
      const w = toWorld(ev.clientX, ev.clientY);
      const over = laid!.list.find((m) => !banned.has(m.id) && Math.abs(w.x - m.x) <= m.w / 2 + 6 && Math.abs(w.y - m.y) <= m.h / 2 + 6);
      setDrag({ id: n.id, x: w.x, y: w.y, over: over?.id || null });
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      setDrag((d) => {
        if (d?.over) { const target = byId.get(d.over); if (target && target.ref !== n.parent?.ref) moveNode(n.ref, target.ref); }
        return null;
      });
      if (!dragging) useApp.getState().select(n.ref, e.shiftKey || e.metaKey || e.ctrlKey);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  // background: pan with the pointer (and pinch with two fingers)
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const onBgDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('.mm-ui')) return;
    wrap.current?.focus({ preventScroll: true });
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const start = { x: e.clientX, y: e.clientY, vx: view.current.x, vy: view.current.y };
    let moved = false;
    let pinch: { d: number; k: number } | null = null;
    const el = e.currentTarget as HTMLElement;
    const move = (ev: PointerEvent) => {
      if (!pointers.current.has(ev.pointerId)) return;
      pointers.current.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      const pts = [...pointers.current.values()];
      if (pts.length === 2) {
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (!pinch) pinch = { d, k: view.current.k };
        const r = wrap.current!.getBoundingClientRect();
        zoomAt((pinch.k * d) / pinch.d / view.current.k, (pts[0].x + pts[1].x) / 2 - r.left, (pts[0].y + pts[1].y) / 2 - r.top);
        moved = true;
        return;
      }
      if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 3) moved = true;
      view.current = { ...view.current, x: start.vx + ev.clientX - start.x, y: start.vy + ev.clientY - start.y };
      apply(false);
    };
    const up = (ev: PointerEvent) => {
      pointers.current.delete(ev.pointerId);
      if (pointers.current.size) return;
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      el.style.cursor = '';
      if (!moved) { useApp.getState().select(null); setConnectFrom(null); }
    };
    el.style.cursor = 'grabbing';
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  };

  const navigate = (key: string) => {
    if (!selNode || !laid) { if (laid) useApp.getState().select(laid.root.ref); return; }
    const d = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[key]!;
    let best: MapNode | null = null, bestScore = Infinity;
    for (const m of laid.list) {
      if (m === selNode) continue;
      const dx = m.x - selNode.x, dy = m.y - selNode.y;
      const along = dx * d[0] + dy * d[1];
      if (along <= 4) continue;
      const perp = Math.abs(dx * d[1] - dy * d[0]);
      const sc = along + perp * 2.2 + (m.parent === selNode || selNode.parent === m ? -40 : 0);
      if (sc < bestScore) { bestScore = sc; best = m; }
    }
    if (best) { useApp.getState().select(best.ref); centerOn(best.id); }
  };

  const onKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return;
    const mod = e.ctrlKey || e.metaKey;
    const st = useApp.getState();
    const sel = st.selected;
    if (present !== null) {
      if (['ArrowRight', 'ArrowDown', ' ', 'PageDown'].includes(e.key)) { e.preventDefault(); setPresent(Math.min(steps.length - 1, present + 1)); }
      else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) { e.preventDefault(); setPresent(Math.max(0, present - 1)); }
      else if (e.key === 'Escape') stopPresent();
      return;
    }
    if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); setSearch(''); return; }
    if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); zoomAt(1.2); return; }
    if (mod && e.key === '-') { e.preventDefault(); zoomAt(1 / 1.2); return; }
    if (mod && e.key === '0') { e.preventDefault(); fit(); return; }
    if (e.key === 'Escape') { st.select(null); setConnectFrom(null); setSearch(null); return; }
    if (e.key.startsWith('Arrow')) { e.preventDefault(); navigate(e.key); return; }
    if (!root) return;
    const target = sel || root.id;
    if (e.key === 'Tab') { e.preventDefault(); addChildTopic(target); return; }
    if (!sel) { if (e.key === 'Enter') { e.preventDefault(); st.select(root.id); } return; }
    if (e.key === 'Enter') { e.preventDefault(); addSiblingTopic(sel); }
    else if (e.key === 'F2') { e.preventDefault(); startEdit(sel); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteNodes(st.multi.length > 1 ? st.multi : [sel]); }
    else if (e.key === ' ') { e.preventDefault(); toggleCollapse(sel); }
    else if (mod && e.key.toLowerCase() === 'c') copyNodes(st.multi.length ? st.multi : [sel]);
    else if (mod && e.key.toLowerCase() === 'v') pasteNodes(sel);
    else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateNode(sel); }
    else if (!mod && !e.altKey && e.key.length === 1 && design) { e.preventDefault(); startEdit(sel, e.key); }
  };

  const startPresent = () => {
    if (!laid) return;
    setPresent(0);
    wrap.current?.closest<HTMLElement>('[data-pane="map"]')?.requestFullscreen?.().catch(() => undefined);
    wrap.current?.focus();
  };
  const stopPresent = () => { setPresent(null); if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined); setTimeout(() => fit(), 50); };
  useEffect(() => { const f = () => { if (!document.fullscreenElement && present !== null) setPresent(null); }; document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, [present]);

  // ---------------------------------------------------------------- culling for very large maps
  const visible = (() => {
    if (!laid || laid.list.length < 300 || !wrap.current) return null;
    const v = view.current, el = wrap.current, m = 300;
    const x0 = (-v.x - m) / v.k, y0 = (-v.y - m) / v.k, x1 = (el.clientWidth - v.x + m) / v.k, y1 = (el.clientHeight - v.y + m) / v.k;
    const set = new Set<string>();
    for (const n of laid.list) { const ps = frame.get(n.id) || n; if (ps.x + n.w / 2 >= x0 && ps.x - n.w / 2 <= x1 && ps.y + n.h / 2 >= y0 && ps.y - n.h / 2 <= y1) set.add(n.id); }
    return set;
  })(); // recomputed on every render (pan ticks re-render)

  if (!root || !laid) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-muted">
        {p.mode === 'code' ? t('اكتب أو الصق كودًا في المحرر لتظهر خريطته هنا.', 'Write or paste code in the editor to see its map here.') : t('ابدأ بإضافة فكرة.', 'Start by adding an idea.')}
      </div>
    );
  }

  const pos = (id: string) => frame.get(id) || byId.get(id)!;
  const multi = new Set(s.multi);
  const relations = p.relations.filter((r) => byId.has(r.from) && byId.has(r.to));
  const editNode = editing ? laid.list.find((n) => n.ref === editing.id) : null;
  const dragNode = drag ? byId.get(drag.id) : null;

  return (
    <div
      ref={wrap} tabIndex={0} onKeyDown={onKey} onPointerDown={onBgDown}
      className={`mm-canvas relative h-full w-full overflow-hidden outline-none ${connectFrom ? 'cursor-crosshair' : 'cursor-grab'}`}
      aria-label={t('الخريطة الذهنية', 'Mind map')} role="application"
    >
      <div ref={world} className="mm-world absolute left-0 top-0" style={{ transformOrigin: '0 0' }}>
        <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width="1" height="1" aria-hidden>
          <defs>
            <marker id="mm-arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="var(--muted)" /></marker>
          </defs>
          {laid.list.map((n) => {
            if (!n.parent) return null;
            if (visible && !visible.has(n.id) && !visible.has(n.parent.id)) return null;
            const dim = inPresent && !inPresent.has(n.id);
            return <path key={n.id} d={branchPath(pos(n.parent.id), n.parent.depth, pos(n.id), n.depth, n.side, layout, n.boxed, n.parent.boxed)} fill={n.color} opacity={dim ? 0.12 : 0.92} />;
          })}
          {relations.map((r) => {
            const a = pos(r.from), b = pos(r.to);
            const { d } = relationPath(a, b);
            return <path key={r.id} d={d} fill="none" stroke="var(--muted)" strokeWidth={1.6} strokeDasharray="6 5" markerEnd="url(#mm-arrow)" />;
          })}
        </svg>
        {relations.map((r) => {
          const { mx, my } = relationPath(pos(r.from), pos(r.to));
          return (
            <button key={r.id} className="mm-ui mm-rel absolute -translate-x-1/2 -translate-y-1/2" style={{ left: mx, top: my }}
              title={t('حذف العلاقة', 'Remove relationship')} onClick={async () => { if (await askConfirm(t('حذف هذه العلاقة؟', 'Remove this relationship?'))) removeRelation(r.id); }}>
              {r.label || '↔'}
            </button>
          );
        })}
        {laid.list.map((n) => (visible && !visible.has(n.id) ? null : (
          <Topic
            key={n.id} n={n} p={pos(n.id)} layout={layout} rtl={rtl}
            selected={selected === n.ref} multi={multi.size > 1 && multi.has(n.ref)} match={matchSet.has(n.id)}
            fresh={s.fresh.has(n.ref)} trace={traceRef === n.ref} appear={appeared.current.has(n.id)}
            dim={!!inPresent && !inPresent.has(n.id)} drop={drag?.over === n.id} ghost={drag?.id === n.id}
            editing={editing?.id === n.ref}
            onDown={onNodeDown} onEdit={() => startEdit(n.ref)} onFold={() => toggleCollapse(n.ref)}
          />
        )))}
        {dragNode && drag && (
          <div className="mm-drag pointer-events-none absolute rounded-lg px-3 py-1.5 text-[13px] font-medium text-white shadow-xl" style={{ left: drag.x + 8, top: drag.y + 8, background: dragNode.color }}>{dragNode.label}</div>
        )}
        {editNode && editing && <EditBox n={editNode} p={pos(editNode.id)} text={editing.text} onDone={(txt) => { setEditing(null); if (txt !== null) commitLabel(editNode.ref, txt, { fresh: editing.fresh }); wrap.current?.focus({ preventScroll: true }); }} onTab={(txt) => { setEditing(null); commitLabel(editNode.ref, txt, { fresh: editing.fresh }); setTimeout(() => addChildTopic(editNode.ref), 0); }} />}
      </div>

      {/* ------------------------------------------------ floating chrome */}
      {selNode && !editing && !drag && present === null && (
          <NodeToolbar
            n={selNode} design={design} isRoot={selNode.depth === 0}
            onAddChild={() => addChildTopic(selNode.ref)} onAddSibling={() => addSiblingTopic(selNode.ref)} onEdit={() => startEdit(selNode.ref)}
            onConnect={() => setConnectFrom(selNode.ref)} onInspect={onInspect}
          />
        )}
      {connectFrom && <div className="mm-ui pill absolute left-1/2 top-3 -translate-x-1/2 px-3 py-1.5 text-[12.5px]">{t('اختر الفكرة التي تريد ربطها…', 'Pick the topic to connect to…')} <button className="ms-2 text-muted" onClick={() => setConnectFrom(null)}><X size={13} className="inline" /></button></div>}
      {search !== null && (
        <div className="mm-ui pill absolute end-3 top-3 z-30 flex items-center gap-1.5 px-2 py-1">
          <Search size={14} className="text-muted" />
          <input autoFocus className="h-7 w-52 bg-transparent text-[13px] outline-none" placeholder={t('ابحث في الخريطة…', 'Search the map…')} value={search}
            onChange={(e) => { setSearch(e.target.value); setMatchIdx(0); }}
            onKeyDown={(e) => { if (e.key === 'Enter') setMatchIdx((i) => i + 1); if (e.key === 'Escape') { setSearch(null); wrap.current?.focus(); } }} />
          <span className="min-w-10 text-center text-[11.5px] text-muted">{matches.length ? `${(matchIdx % matches.length) + 1}/${matches.length}` : '0'}</span>
          <button className="icon-btn" onClick={() => { setSearch(null); wrap.current?.focus(); }} aria-label={t('إغلاق', 'Close')}><X size={14} /></button>
        </div>
      )}

      {present === null ? (
        <div className="mm-ui pill no-print mm-scroll absolute bottom-3 left-1/2 flex max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-0.5 overflow-x-auto p-1">
          <LayoutPicker value={layout} onChange={(v) => useApp.getState().patchProject({ mapLayout: v })} />
          <Sep />
          {!design && (
            <>
              <div className="flex items-center" role="radiogroup" aria-label={t('مستوى التفصيل', 'Detail level')}>
                {[1, 2, 3, 4, 5].map((l) => (
                  <button key={l} role="radio" aria-checked={s.level === l} onClick={() => useApp.setState({ level: l })}
                    title={[t('نظرة عامة', 'Overview'), t('الهيكل', 'Structure'), t('المنطق', 'Logic'), t('تفصيلي', 'Detailed'), t('شامل', 'Everything')][l - 1]}
                    className={`h-7 w-7 rounded-full text-[12px] font-medium ${s.level === l ? 'bg-brand-fill text-white' : 'text-muted hover:bg-hover'}`}>{l}</button>
                ))}
              </div>
              <Sep />
            </>
          )}
          <button className="icon-btn" onClick={() => collapseAll(true)} title={t('طي الفروع', 'Fold branches')}><FoldVertical size={16} /></button>
          <button className="icon-btn" onClick={() => collapseAll(false)} title={t('فتح الفروع', 'Unfold branches')}><UnfoldVertical size={16} /></button>
          <Sep />
          <button className="icon-btn" onClick={() => zoomAt(1 / 1.2)} aria-label={t('تصغير', 'Zoom out')}><Minus size={16} /></button>
          <button className="h-7 min-w-12 rounded-full px-1.5 text-[12px] tabular-nums text-muted hover:bg-hover" onClick={() => fit()} title={t('ملاءمة الشاشة', 'Fit to screen')}>{Math.round(zoom * 100)}%</button>
          <button className="icon-btn" onClick={() => zoomAt(1.2)} aria-label={t('تكبير', 'Zoom in')}><Plus size={16} /></button>
          <button className="icon-btn" onClick={() => fit()} title={t('ملاءمة الشاشة', 'Fit to screen')}><Maximize size={15} /></button>
          <Sep />
          <button className={`icon-btn ${mini ? 'text-brand' : ''}`} onClick={() => setMini(!mini)} title={t('الخريطة المصغرة', 'Mini map')}><MapIcon size={16} /></button>
          <button className="icon-btn" onClick={() => setSearch('')} title={`${t('بحث', 'Search')} (Ctrl+F)`}><Search size={16} /></button>
          <button className="icon-btn" onClick={startPresent} title={t('عرض تقديمي', 'Present')}><Presentation size={16} /></button>
        </div>
      ) : (
        <div className="mm-ui pill absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 p-1">
          <button className="icon-btn" onClick={() => setPresent(Math.max(0, present - 1))} disabled={present === 0} aria-label={t('السابق', 'Previous')}>{rtl ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}</button>
          <span className="max-w-[40vw] truncate px-2 text-[13px] font-medium">{presentNode?.label}</span>
          <span className="text-[12px] tabular-nums text-muted">{present + 1}/{steps.length}</span>
          <button className="icon-btn" onClick={() => setPresent(Math.min(steps.length - 1, present + 1))} disabled={present >= steps.length - 1} aria-label={t('التالي', 'Next')}>{rtl ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}</button>
          <Sep />
          <button className="icon-btn" onClick={stopPresent} aria-label={t('إنهاء العرض', 'Exit')}><X size={16} /></button>
        </div>
      )}

      {mini && present === null && <MiniMap laid={laid} view={view.current} wrap={wrap.current} onJump={(x, y) => { const el = wrap.current!; view.current = { ...view.current, x: el.clientWidth / 2 - x * view.current.k, y: el.clientHeight / 2 - y * view.current.k }; apply(true); }} />}
    </div>
  );
}

const Sep = () => <span className="mx-0.5 h-5 w-px bg-line" />;

function LayoutPicker({ value, onChange }: { value: MapLayout; onChange: (v: MapLayout) => void }) {
  const t = useT();
  const opts: [MapLayout, typeof GitFork, string][] = [
    ['balanced', GitFork, t('خريطة متوازنة', 'Balanced map')],
    ['right', ArrowRightFromLine, t('فروع لليمين', 'Branches right')],
    ['left', ArrowLeftFromLine, t('فروع لليسار', 'Branches left')],
    ['down', Network, t('هيكل تنظيمي', 'Org chart')],
  ];
  return (
    <div className="flex items-center" role="radiogroup" aria-label={t('شكل الخريطة', 'Map layout')}>
      {opts.map(([v, I, label]) => (
        <button key={v} role="radio" aria-checked={value === v} title={label} onClick={() => onChange(v)} className={`icon-btn ${value === v ? 'bg-brand-soft text-brand' : ''}`}>
          <I size={16} className={v === 'balanced' ? 'rotate-90' : ''} />
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ topic

interface TopicProps {
  n: MapNode; p: Pt; layout: MapLayout; rtl: boolean;
  selected: boolean; multi: boolean; match: boolean; fresh: boolean; trace: boolean; appear: boolean; dim: boolean; drop: boolean; ghost: boolean; editing: boolean;
  onDown: (e: React.PointerEvent, n: MapNode) => void; onEdit: () => void; onFold: () => void;
}

const Topic = memo(function Topic({ n, p, layout, selected, multi, match, fresh, trace, appear, dim, drop, ghost, editing, onDown, onEdit, onFold }: TopicProps) {
  const st = nodeStyle(n.depth, n.boxed);
  const root = n.depth === 0;
  const main = n.depth === 1;
  const fs = fontSize(st, n.mono, n.depth);
  const Icon = n.kind === 'io' ? ioIcon(undefined) : KIND_ICON[n.kind];
  const line = n.depth === 2 ? 2.6 : 2;
  const shape = n.ui?.shape;
  const radius = shape === 'rect' ? 4 : shape === 'pill' || shape === 'circle' ? 999 : root ? 18 : main ? 12 : 9;
  const bg = root ? 'var(--root-bg)' : main ? n.color : n.boxed ? `color-mix(in srgb, ${n.color} 13%, var(--surface))` : 'transparent';
  const fg = root || main ? '#fff' : 'var(--text)';
  const hasKids = n.children.length > 0 || n.hidden > 0;
  const outer = layout === 'down' ? 'bottom' : n.side === 1 ? 'right' : 'left';
  const cls = ['mm-topic', root ? 'mm-root' : '', selected ? 'is-sel' : '', multi ? 'is-multi' : '', match ? 'is-match' : '', fresh ? 'node-fresh' : '', trace ? 'node-trace' : '', appear ? 'mm-appear' : '', drop ? 'is-drop' : ''].join(' ');
  return (
    <div
      className={cls} data-id={n.ref}
      style={{
        left: p.x - p.w / 2, top: p.y - p.h / 2, width: p.w, height: p.h,
        padding: `${st.padY}px ${st.padX}px`, borderRadius: radius, background: bg, color: fg,
        border: n.boxed && !root && !main ? `1.5px solid color-mix(in srgb, ${n.color} 55%, transparent)` : undefined,
        borderBottom: !n.boxed ? `${line}px solid ${n.color}` : undefined,
        fontSize: fs, fontWeight: st.weight, lineHeight: `${st.lineHeight}px`, fontFamily: isMono(n.mono, n.depth) ? MONO_FONT : SANS_FONT,
        opacity: ghost ? 0.35 : dim ? 0.18 : 1, '--branch': n.color,
      } as React.CSSProperties}
      onPointerDown={(e) => onDown(e, n)} onDoubleClick={(e) => { e.stopPropagation(); onEdit(); }}
      title={n.ui?.note || undefined}
    >
      <div className="flex h-full items-start gap-1.5" style={{ visibility: editing ? 'hidden' : undefined }}>
        {n.icon && Icon && <Icon size={16} className="mt-[2px] shrink-0" style={{ color: root || main ? 'rgba(255,255,255,.9)' : n.color }} aria-hidden />}
        <span className="min-w-0 flex-1 whitespace-pre-wrap" dir="auto" style={{ overflowWrap: 'anywhere' }}>{n.label}</span>
        {n.ui?.icon && <span className="shrink-0 text-[15px] leading-5">{n.ui.icon}</span>}
        {n.ui?.note && <span className="mt-[7px] h-[6px] w-[6px] shrink-0 rounded-full" style={{ background: root || main ? '#fff' : n.color }} aria-label="note" />}
      </div>
      {hasKids && !root && (
        <button
          className={`mm-fold mm-ui ${n.collapsed ? 'is-folded' : ''}`} data-side={outer}
          style={{ background: n.collapsed ? n.color : 'var(--surface)', borderColor: n.color, color: n.collapsed ? '#fff' : n.color }}
          onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onFold(); }}
          aria-label={n.collapsed ? 'expand' : 'collapse'}
        >{n.collapsed ? (n.hidden > 99 ? '99+' : n.hidden || '+') : '−'}</button>
      )}
    </div>
  );
});

function EditBox({ n, p, text, onDone, onTab }: { n: MapNode; p: Pt; text: string; onDone: (t: string | null) => void; onTab: (t: string) => void }) {
  const st = nodeStyle(n.depth, n.boxed);
  const [v, setV] = useState(text);
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  useEffect(() => { const el = ref.current; if (el) { el.focus(); if (text.length > 1) el.select(); else el.setSelectionRange(el.value.length, el.value.length); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const finish = (val: string | null) => { if (done.current) return; done.current = true; onDone(val); };
  const lines = Math.max(1, v.split('\n').length);
  const w = Math.max(p.w, Math.min(420, v.length * (st.font * 0.62) + st.padX * 2 + 24));
  return (
    <textarea
      ref={ref} value={v} dir="auto" spellCheck={false}
      className="mm-edit mm-ui absolute z-20 resize-none rounded-lg border-2 border-brand bg-surface shadow-lg outline-none"
      style={{ left: p.x - w / 2, top: p.y - p.h / 2 - 2, width: w, height: Math.max(p.h + 4, lines * st.lineHeight + st.padY * 2 + 6), padding: `${st.padY}px ${st.padX}px`, fontSize: fontSize(st, n.mono, n.depth), lineHeight: `${st.lineHeight}px`, fontWeight: st.weight, fontFamily: isMono(n.mono, n.depth) ? MONO_FONT : SANS_FONT, color: 'var(--text)' }}
      onChange={(e) => setV(e.target.value)}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(v); }
        else if (e.key === 'Escape') { e.preventDefault(); finish(null); }
        else if (e.key === 'Tab') { e.preventDefault(); if (!done.current) { done.current = true; onTab(v); } }
      }}
      onBlur={() => finish(v)}
    />
  );
}

function MiniMap({ laid, view, wrap, onJump }: { laid: NonNullable<ReturnType<typeof layoutTree>>; view: View; wrap: HTMLDivElement | null; onJump: (x: number, y: number) => void }) {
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

export function findMapNode(root: CNode | null, id: string | null) { return root && id ? findNode(root, id) : null; }
