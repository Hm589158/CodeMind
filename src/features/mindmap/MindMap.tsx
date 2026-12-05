import { createPortal } from 'react-dom';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Minus, Plus, Maximize, Map as MapIcon, Presentation, ChevronLeft, ChevronRight, X, Search, FoldVertical, UnfoldVertical,
  GitFork, ArrowRightFromLine, ArrowLeftFromLine, Network, ListTree, Workflow, MoreHorizontal, Layers, Check, Tag, Link2,
  FileCode2, Languages, Waypoints, Merge,
} from 'lucide-react';
import { useApp, currentRoot } from '../../state/store';
import { useT } from '../../shared/i18n';
import { mindmap } from '../../core/diagrams';
import { walk, findNode, canHoldCode, canRearrangeCode, type CNode, type TopicPlacement } from '../../core/types';
import { labelOf } from '../../core/labels';
import { KIND_ICON, ioIcon } from '../../shared/kinds';
import { addChild, addSibling, deleteNodes, moveNode, copyNodes, pasteNodes, duplicateNode, toggleCollapse, collapseAll, commitLabel, addRelation, removeRelation } from '../../state/actions';
import { askText, askConfirm } from '../../shared/ui/dialogs';
import { exportTarget } from '../canvas/registry';
import { boxedLayout, buildTree, layoutTree, branchPath, relationPath, subtreeBounds, type MapLayout, type MapNode, type Pt } from './layout';
import { nodeStyle, fontSize, MONO_FONT, SANS_FONT, loadMapFonts, isMono, textOn } from './theme';
import { NodeToolbar } from './NodeToolbar';
import { EditBox } from './EditBox';
import { ChildIcon, SiblingIcon } from './AddIcons';
import { MiniMap } from './MiniMap';
import { webModel, linkCounts } from '../../core/web/model';
import { webRelations, type WebView } from '../../core/webViews';
import { GatherCssDialog } from '../web/GatherCss';
import { openCardTab } from '../web/nav';
import { TopicMenu } from './TopicMenu';
import { usePhone, useCoarse, isCoarse, haptic } from '../../shared/useDevice';

type View = { x: number; y: number; k: number };
const VIEW_ICON = { source: FileCode2, language: Languages, relations: Waypoints } as const;
const VIEW_NAMES: Record<WebView, [string, string]> = { source: ['حسب المصدر', 'Source view'], language: ['حسب اللغة', 'Language view'], relations: ['العلاقات', 'Relations view'] };
const VIEW_HINTS: Record<WebView, [string, string]> = {
  source: ['الكود في ملفاته وأماكنه الأصلية', 'Code in its own files and places'],
  language: ['HTML و CSS و JavaScript أينما كُتبت', 'HTML, CSS and JavaScript wherever written'],
  relations: ['العناصر والأصناف والقواعد والدوال والأحداث', 'Elements, classes, rules, functions, events'],
};
type DropTarget = { id: string; placement: TopicPlacement; edge: -1 | 1 };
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
    const g = mindmap(root, design ? 5 : s.level, collapsed, s.settings.showHtmlAttributes);
    if (!design) for (const n of g.nodes) n.ui = { ...(n.ui || {}), ...(p.styles[n.id] || {}) };
    return g;
  }, [root, p.collapsed, p.styles, s.level, design, s.settings.showHtmlAttributes]);

  const hasHtmlTopics = useMemo(() => {
    let found = false;
    if (root) walk(root, (n) => {
      if (n.kind === 'element') found = true;
      if (found) return false;
    });
    return found;
  }, [root]);

  // optional layer: how many CSS rules and pieces of JavaScript reach each element topic
  const showLinks = s.settings.showWebLinks && !design && hasHtmlTopics;
  const pageFile = p.files.find((f) => f.path === p.activeFile && f.lang === 'html');
  const webView: WebView = s.settings.webView || 'source';
  const relView = !design && !!pageFile && webView === 'relations';
  // one model of the page (its HTML, CSS and JavaScript wherever they are written) for the links layer and the relations view
  const pageWeb = useMemo(() => ((showLinks || relView) && pageFile ? webModel(p.files, pageFile.path) : null), [showLinks, relView, p.files, pageFile]);
  const viewRelations = useMemo(() => (relView && root && pageWeb ? webRelations(root, Object.values(s.analyses), pageWeb) : []), [relView, root, pageWeb, s.analyses]);
  const webLinks = useMemo(() => {
    if (!showLinks || !root || !pageFile) return null;
    const m = pageWeb;
    if (!m) return null;
    const counts = linkCounts(m);
    const out = new Map<string, { css: number; js: number }>();
    walk(root, (n) => { if (n.kind !== 'element') return; const at = n.ranges?.node?.start.index; const c = at !== undefined ? counts.get(at) : undefined; if (c) out.set(n.id, c); });
    return out;
  }, [showLinks, root, pageWeb, pageFile]);

  const laid = useMemo(() => {
    if (!graph) return null;
    const tree = buildTree(graph, { boxedAll: boxedLayout(layout) });
    return tree ? layoutTree(tree, layout) : null;
  }, [graph, layout, fontsReady]); // eslint-disable-line react-hooks/exhaustive-deps

  const byId = useMemo(() => new Map((laid?.list || []).map((n) => [n.id, n])), [laid]);

  // a code map that would show only the file's name (e.g. a script made of top-level calls) shows more detail
  useEffect(() => {
    if (design || !root || !laid || laid.list.length > 1 || !root.children.length || s.level >= 5) return;
    useApp.setState({ level: s.level + 1 });
  }, [laid, design, root, s.level]);

  // the selected topic is always shown: code added from the map (an assignment, a call…) that the detail level
  // would hide makes the map show one more level of detail, instead of vanishing
  useEffect(() => {
    const sel = s.selected;
    if (design || !root || !laid || !sel || s.level >= 5 || laid.list.some((n) => n.ref === sel)) return;
    const n = findNode(root, sel); if (!n) return;
    let hidden = false; walk(root, (x) => { if (x.id === sel) return false; if (p.collapsed?.includes(x.id) && findNode(x, sel)) { hidden = true; return false; } });
    if (!hidden) useApp.setState({ level: s.level + 1 });
  }, [s.selected, laid]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const lastBump = useRef(0);
  const pendingBump = useRef(false);
  /** very large maps only draw what is near the screen, so they need to re-render while panning */
  const culling = useRef(false);
  const bump = useCallback((force = false) => {
    if (tickRaf.current) return;
    const run = () => { tickRaf.current = 0; lastBump.current = performance.now(); setZoom(view.current.k); setTick((x) => x + 1); };
    // while a finger pans or pinches, the map moves by its CSS transform alone; the rest (zoom label, handles,
    // mini map) catches up a few times a second, so big maps stay smooth on slow phones
    const G = g.current;
    const busy = !force && (G.mode === 'pinch' || (G.mode === 'pan' && G.moved));
    if (busy && !culling.current) { pendingBump.current = true; return; } // caught up when the finger lifts
    const wait = busy ? 150 - (performance.now() - lastBump.current) : 0;
    tickRaf.current = wait > 0 ? window.setTimeout(() => requestAnimationFrame(run), wait) : requestAnimationFrame(run);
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
    // on touch screens a big map is not shrunk below a size fingers can still use: it is shown from its centre topic
    const minTouch = 0.42;
    if (isCoarse() && k < minTouch) {
      // centre on the map as far as possible while keeping the centre topic (at 0,0) on screen
      const x = W / 2 - (b.x + b.w / 2) * minTouch, y = H / 2 - (b.y + b.h / 2) * minTouch;
      view.current = { k: minTouch, x: Math.min(Math.max(x, 60), W - 60), y: Math.min(Math.max(y, 80), H - 80) };
      apply(animate); return;
    }
    view.current = { k, x: W / 2 - (b.x + b.w / 2) * k, y: H / 2 - (b.y + b.h / 2) * k };
    apply(animate);
  }, [apply]);
  const fit = useCallback((animate = true) => { if (laid) fitBox(laid.bounds, animate); }, [laid, fitBox]);
  /** First view of a map: fit it, but never below a readable zoom — then keep the central topic in view. */
  const initialView = useCallback(() => {
    const el = wrap.current; if (!el || !laid) return;
    fitBox(laid.bounds, false);
    const minK = el.clientWidth < 640 ? 0.55 : 0.72;
    if (view.current.k < minK && layout === 'tree') {
      // a tall tree is read from the top: start at its root, top-left
      const b = laid.bounds;
      view.current = { k: minK, x: Math.max(16, (el.clientWidth - b.w * minK) / 2) - b.x * minK, y: 72 - b.y * minK };
      apply(false);
    } else if (view.current.k < minK) {
      const k = minK, r = laid.root;
      const W = el.clientWidth, H = el.clientHeight, b = laid.bounds;
      // centre on the root, shifted so that as much of the map as possible is visible
      const cx = Math.min(Math.max(r.x, b.x + W / 2 / k - 40), b.x + b.w - W / 2 / k + 40);
      view.current = { k, x: W / 2 - (b.w * k < W ? b.x + b.w / 2 : cx) * k, y: H / 2 - (b.h * k < H ? b.y + b.h / 2 : r.y) * k };
      apply(false);
    }
  }, [laid, fitBox, apply, layout]);

  const zoomAt = useCallback((factor: number, cx?: number, cy?: number) => {
    const el = wrap.current; if (!el) return;
    const v = view.current;
    const px = cx ?? el.clientWidth / 2, py = cy ?? el.clientHeight / 2;
    const k = Math.max(MIN_K, Math.min(MAX_K, v.k * factor));
    view.current = { k, x: px - ((px - v.x) / v.k) * k, y: py - ((py - v.y) / v.k) * k };
    apply(false);
  }, [apply]);

  const centerOn = useCallback((id: string, animate = true, maxYFrac = 1) => {
    const el = wrap.current; const n = byId.get(id); if (!el || !n) return;
    const v = view.current;
    const sx = n.x * v.k + v.x, sy = n.y * v.k + v.y;
    const m = 80, H = el.clientHeight;
    const bw = (n.w * v.k) / 2, bh = (n.h * v.k) / 2;
    // already visible: the whole topic (not only its middle) is on screen
    if (sx - bw > 8 && sx + bw < el.clientWidth - 8 && sy - bh > 8 && sy + bh < Math.min(H - 8, H * maxYFrac) && sx > m && sx < el.clientWidth - m && sy > m && sy < Math.min(H - m, H * maxYFrac)) { if (unhide(n)) apply(animate); return; }
    // the smallest pan that brings the topic (whole box) into view keeps its neighbours on screen;
    // a topic far away is centred instead
    const W = el.clientWidth, hw = (n.w * v.k) / 2 + 44, hh = (n.h * v.k) / 2 + 40; // room for the + handles
    const bottom = Math.min(H - m, H * maxYFrac);
    const dx = sx - hw < 16 ? 16 - (sx - hw) : sx + hw > W - 16 ? W - 16 - (sx + hw) : 0;
    const dy = sy - hh < m ? m - (sy - hh) : sy + hh > bottom ? bottom - (sy + hh) : 0;
    if (Math.abs(dx) < W * 0.6 && Math.abs(dy) < H * 0.6) view.current = { ...v, x: v.x + dx, y: v.y + dy };
    else view.current = { ...v, x: W / 2 - n.x * v.k, y: (maxYFrac < 1 ? H * maxYFrac * 0.6 : H / 2) - n.y * v.k };
    unhide(n);
    apply(animate);
  }, [byId, apply]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * The selected topic's toolbar and card must never hide the topic itself (or its + handles):
   * the map slides the smallest distance that puts the topic beside the card — below, above, left or right of it.
   */
  const unhide = (n: MapNode) => {
    const el = wrap.current; const tb = el?.querySelector('.mm-toolbar'); if (!el || !tb) return false;
    const a = el.getBoundingClientRect(), c = tb.getBoundingClientRect();
    if (!c.width) return false;
    const box = { l: c.left - a.left - 8, t: c.top - a.top - 8, r: c.right - a.left + 8, b: c.bottom - a.top + 8 };
    const v = view.current, W = el.clientWidth, H = el.clientHeight;
    const sx = n.x * v.k + v.x, sy = n.y * v.k + v.y, hw = (n.w * v.k) / 2 + 30, hh = (n.h * v.k) / 2 + 26;
    if (sx + hw <= box.l || sx - hw >= box.r || sy + hh <= box.t || sy - hh >= box.b) return false; // not covered
    const moves: [number, number][] = [];
    if (box.b + 2 * hh <= H - 8) moves.push([0, box.b + hh - sy]);
    if (box.t - 2 * hh >= 8) moves.push([0, box.t - hh - sy]);
    if (box.l - 2 * hw >= 8) moves.push([box.l - hw - sx, 0]);
    if (box.r + 2 * hw <= W - 8) moves.push([box.r + hw - sx, 0]);
    if (!moves.length) return false; // the card fills the map: nothing better to do
    const [dx, dy] = moves.sort((p, q) => Math.hypot(...p) - Math.hypot(...q))[0];
    view.current = { ...v, x: v.x + dx, y: v.y + dy };
    return true;
  };

  // fit when a different map is shown (project / file / layout)
  const fitKey = `${p.id}|${p.activeFile}|${p.mode}|${layout}`;
  const fitted = useRef('');
  useEffect(() => {
    if (!laid || fitted.current === fitKey) return;
    fitted.current = fitKey;
    requestAnimationFrame(() => initialView());
  }, [laid, fitKey, initialView]);

  // a map that grows by many topics at once (code pasted, a file imported) is fitted again so nothing ends up off-screen
  const lastCount = useRef(0);
  useEffect(() => {
    if (!laid) return;
    const n = laid.list.length, before = lastCount.current;
    lastCount.current = n;
    if (before && n - before >= 6 && n > before * 1.5) requestAnimationFrame(() => fit());
  }, [laid, fit]);

  // cards and panels inside the map size themselves to it (--mm-h)
  useEffect(() => {
    const el = wrap.current; if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => el.style.setProperty('--mm-h', `${el.clientHeight}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // the map is moved with transforms only: if focusing a field ever scrolls its box, undo it
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const f = () => { if (el.scrollTop || el.scrollLeft) { el.scrollTop = 0; el.scrollLeft = 0; } };
    el.addEventListener('scroll', f);
    return () => el.removeEventListener('scroll', f);
  }, []);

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
  const [editing, setEditing] = useState<{ id: string; text: string; fresh?: boolean; caretEnd?: boolean } | null>(null);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number; target: DropTarget | null } | null>(null);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [search, setSearch] = useState<string | null>(null);
  const [matchIdx, setMatchIdx] = useState(0);
  const [mini, setMini] = useState(false);
  const [present, setPresent] = useState<number | null>(null);
  const pendingEdit = useRef<string | null>(null);
  const pendingAt = useRef(0);
  const typedAhead = useRef('');
  const [menu, setMenu] = useState<{ ref: string; x: number; y: number } | null>(null);
  const [lifted, setLifted] = useState<string | null>(null);
  const lastSeed = useRef(0);
  const handleDown = useRef<{ key: string; t: number } | null>(null);
  const signalDone = useRef(0);
  const [insertSignal, setInsertSignal] = useState<{ n: number; mode: 'child' | 'sibling'; seed?: string; useDefault?: boolean; submit?: boolean }>({ n: 0, mode: 'child' });
  const [barPop, setBarPop] = useState<'layout' | 'level' | 'view' | 'more' | null>(null);
  const [gather, setGather] = useState(false);
  const phone = usePhone();
  const coarse = useCoarse();
  const [tip, setTip] = useState(() => { try { return design && localStorage.getItem('cm-tip') !== '1'; } catch { return design; } });
  const dismissTip = () => { setTip(false); try { localStorage.setItem('cm-tip', '1'); } catch { /* storage unavailable */ } };
  // a new idea map starts with its central topic selected and the keyboard on the map, so Tab/Enter/typing work at once
  const autoSel = useRef(false);
  useEffect(() => {
    if (autoSel.current || !design || !laid || coarse) return;
    autoSel.current = true;
    if (laid.list.length === 1 && !useApp.getState().selected) {
      useApp.getState().select(laid.root.ref);
      if (!document.activeElement || document.activeElement === document.body) wrap.current?.focus({ preventScroll: true });
    }
  }, [laid, design, coarse]);
  // the tip has done its job once the user adds a topic
  const firstCount = useRef<number | null>(null);
  const topicCount = laid?.list.length ?? 0;
  useEffect(() => {
    if (!tip || !topicCount) return;
    if (firstCount.current === null) firstCount.current = topicCount;
    else if (topicCount > firstCount.current) dismissTip();
  }, [topicCount, tip]); // eslint-disable-line react-hooks/exhaustive-deps

  const selected = s.selected;
  const selNode = selected ? laid?.list.find((n) => n.ref === selected) || null : null;
  useEffect(() => {
    if (!selNode) return;
    // on a touch screen, a topic too small for its + handles is zoomed in on, just enough for them to fit
    const v = view.current, at = (id: string) => byId.get(id)!;
    if (isCoarse() && laid && handleSpots(selNode, laid.list, at, layout, v.k).missing) {
      for (let k = v.k * 1.15; k <= 1.3; k *= 1.15) {
        if (handleSpots(selNode, laid.list, at, layout, k).missing) continue;
        const sx = selNode.x * v.k + v.x, sy = selNode.y * v.k + v.y;
        view.current = { k, x: sx - selNode.x * k, y: sy - selNode.y * k };
        apply(true);
        break;
      }
    }
    centerOn(selNode.id);
  }, [selNode?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // the card of the selected topic opens, closes and grows: keep the topic out from under it
  const centerRef = useRef(centerOn); centerRef.current = centerOn;
  useEffect(() => {
    const el = wrap.current; if (!selNode || editing || !el || typeof ResizeObserver === 'undefined') return;
    let ro: ResizeObserver | null = null;
    const id = requestAnimationFrame(() => {
      const tb = el.querySelector('.mm-toolbar'); if (!tb) return;
      ro = new ResizeObserver(() => centerRef.current(selNode.id));
      ro.observe(tb);
    });
    return () => { cancelAnimationFrame(id); ro?.disconnect(); };
  }, [selNode?.id, !!editing]); // eslint-disable-line react-hooks/exhaustive-deps

  // start editing nodes created by Tab / Enter once they appear in the layout
  useEffect(() => {
    const id = pendingEdit.current;
    if (!id || !laid) return;
    const n = laid.list.find((x) => x.ref === id);
    // what was typed while the new topic was being created is not lost
    if (n) { pendingEdit.current = null; setEditing({ id: n.ref, text: typedAhead.current, fresh: true, caretEnd: true }); typedAhead.current = ''; centerOn(n.id); }
  }, [laid, centerOn]);

  useEffect(() => { if (editing && isCoarse()) { const n = laid?.list.find((x) => x.ref === editing.id); if (n) centerOn(n.id, true, 0.42); } }, [editing?.id]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const startEdit = (id: string, text?: string) => {
    const n = root && findNode(root, id);
    if (n && byId.has(id)) setEditing({ id, text: text ?? (n.label || labelOf(n)) });
  };
  // code maps: the + handles and double-clicks add the default pick (if one is chosen), the keyboard opens a box to type in
  const addChildTopic = useCallback((parentRef: string, useDefault = false) => {
    if (design) { const n = addChild(parentRef, 'note'); if (n) { pendingEdit.current = n.id; pendingAt.current = Date.now(); } }
    else setInsertSignal((x) => ({ n: x.n + 1, mode: 'child', useDefault }));
  }, [design]);
  const addSiblingTopic = useCallback((ref: string, useDefault = false) => {
    if (!root || ref === root.id) return addChildTopic(ref, useDefault);
    if (design) {
      const before = new Set<string>(); walk(root, (n) => { before.add(n.id); });
      addSibling(ref, 'note');
      const after = currentRoot(useApp.getState());
      if (after) walk(after, (n) => { if (!before.has(n.id)) { pendingEdit.current = n.id; pendingAt.current = Date.now(); } });
    } else setInsertSignal((x) => ({ n: x.n + 1, mode: 'sibling', useDefault }));
  }, [design, root, addChildTopic]);

  // ---------------------------------------------------------------- unified gestures (mouse, pen, touch)
  // one pointer on the background pans · tap deselects · double-tap zooms (touch)
  // one pointer on a topic: tap selects · double-tap edits · mouse drag moves it · touch swipe pans,
  //   touch long-press lifts it (then drag to move, or release for the actions menu)
  // two pointers anywhere: pinch-zoom + pan
  type G = {
    mode: 'none' | 'pan' | 'pinch' | 'node' | 'drag';
    pts: Map<number, { x: number; y: number }>;
    start: { x: number; y: number; vx: number; vy: number };
    node: MapNode | null; touch: boolean; moved: boolean; armed: boolean; additive: boolean;
    pinch?: { d: number; k: number; wx: number; wy: number };
    timer?: ReturnType<typeof setTimeout>;
    /** the gesture started on a + handle, a fold button or a relationship label (their own tap still clicks) */
    onUi?: boolean;
    /** when the last pan or pinch ended: a button released right after it is not clicked */
    gestureEnd?: number;
  };
  const g = useRef<G>({ mode: 'none', pts: new Map(), start: { x: 0, y: 0, vx: 0, vy: 0 }, node: null, touch: false, moved: false, armed: false, additive: false });
  const lastTap = useRef<{ key: string | null; t: number; x: number; y: number }>({ key: null, t: 0, x: 0, y: 0 });
  /** The topic just below (→ child) or just beside (→ sibling) a point on the empty canvas, in screen pixels. */
  const spotAt = (cx: number, cy: number): { node: MapNode; mode: 'child' | 'sibling' } | null => {
    if (!laid) return null;
    const w = toWorld(cx, cy), k = view.current.k;
    let best: { node: MapNode; mode: 'child' | 'sibling'; d: number } | null = null;
    // a tap that only just misses a topic was meant for that topic, not for adding
    if (laid.list.some((m) => Math.abs(w.x - m.x) * k < (m.w * k) / 2 + 8 && Math.abs(w.y - m.y) * k < (m.h * k) / 2 + 8)) return null;
    for (const m of laid.list) {
      const dx = (w.x - m.x) * k, dy = (w.y - m.y) * k, hw = (m.w * k) / 2, hh = (m.h * k) / 2;
      // in the tree a subtopic grows to the right (indented) and a sibling goes below
      const tree = layout === 'tree';
      if (Math.abs(dx) <= hw + 10 && dy > hh && dy < hh + 48) { const d = dy - hh; if (!best || d < best.d) best = { node: m, mode: tree ? 'sibling' : 'child', d }; }
      else if (Math.abs(dy) <= hh + 8 && Math.abs(dx) > hw && Math.abs(dx) < hw + 64 && (!tree || dx > 0)) { const d = Math.abs(dx) - hw; if (!best || d < best.d) best = { node: m, mode: tree ? 'child' : 'sibling', d }; }
    }
    return best && { node: best.node, mode: best.mode };
  };
  const local = (cx: number, cy: number) => { const r = wrap.current!.getBoundingClientRect(); return { x: cx - r.left, y: cy - r.top }; };
  const toWorld = (cx: number, cy: number) => { const l = local(cx, cy); return { x: (l.x - view.current.x) / view.current.k, y: (l.y - view.current.y) / view.current.k }; };
  const horizontalOrder = layout === 'down' || layout === 'tree-down';
  const dragPoint = (cx: number, cy: number) => {
    const el = world.current!;
    const rect = el.getBoundingClientRect();
    // The viewport may still be animating or the topics may be between two layouts.
    const k = new DOMMatrixReadOnly(getComputedStyle(el).transform).a;
    return { x: (cx - rect.left) / k, y: (cy - rect.top) / k, k };
  };
  const dropAt = (source: MapNode, point: ReturnType<typeof dragPoint>): DropTarget | null => {
    let nearest: MapNode | null = null;
    let distance = 12 / point.k;
    for (const node of laid?.list || []) {
      const box = frame.get(node.id) || node;
      const dx = Math.max(0, Math.abs(point.x - box.x) - box.w / 2);
      const dy = Math.max(0, Math.abs(point.y - box.y) - box.h / 2);
      const gap = Math.hypot(dx, dy);
      if (gap < distance) { nearest = node; distance = gap; }
    }
    if (!nearest || !root) return null;
    for (let node: MapNode | null = nearest; node; node = node.parent) {
      if (node.id === source.id) return null;
    }
    const node = findNode(root, nearest.ref);
    if (!node) return null;
    const box = frame.get(nearest.id) || nearest;
    const offset = horizontalOrder ? point.x - box.x : point.y - box.y;
    const size = horizontalOrder ? box.w : box.h;
    if ((design || canHoldCode(node)) && (nearest.depth === 0 || Math.abs(offset) < size / 4)) {
      return { id: nearest.id, placement: 'child', edge: 1 };
    }
    if (!nearest.parent || (!design && !canRearrangeCode(node))) return null;
    const edge = offset < 0 ? -1 : 1;
    const reversed = layout === 'balanced' && nearest.depth === 1 && nearest.side === -1;
    return { id: nearest.id, placement: (reversed ? -edge : edge) < 0 ? 'before' : 'after', edge };
  };
  const targetAt = (source: MapNode, cx: number, cy: number, point: ReturnType<typeof dragPoint>) => {
    const el = document.elementFromPoint(cx, cy);
    return el && wrap.current?.contains(el) && !el.closest('.mm-ui') ? dropAt(source, point) : null;
  };
  const topicAt = (target: EventTarget | null) => { const el = (target as HTMLElement | null)?.closest?.('.mm-topic') as HTMLElement | null; return el ? byId.get(el.dataset.key || '') || null : null; };
  const capture = (id: number) => { try { wrap.current?.setPointerCapture(id); } catch { /* synthetic events */ } };
  const startPinch = () => {
    const [a, b] = [...g.current.pts.values()];
    const m = local((a.x + b.x) / 2, (a.y + b.y) / 2);
    g.current.pinch = { d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), k: view.current.k, wx: (m.x - view.current.x) / view.current.k, wy: (m.y - view.current.y) / view.current.k };
  };
  const clearTimer = () => { if (g.current.timer) { clearTimeout(g.current.timer); g.current.timer = undefined; } };

  const onPointerDown = (e: React.PointerEvent) => {
    // buttons drawn on the map itself don't stop a pinch or a pan that starts on them
    const onUi = !!(e.target as HTMLElement).closest('.mm-handle, .mm-fold, .mm-rel');
    if (!onUi && (e.target as HTMLElement).closest('.mm-ui')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    wrap.current?.focus({ preventScroll: true });
    setBarPop(null);
    const G = g.current;
    // a new touch sequence: forget fingers whose release never arrived
    if (e.isPrimary) G.pts.clear();
    if (!onUi) capture(e.pointerId);
    G.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (G.pts.size === 2) {
      clearTimer(); setLifted(null); setDrag(null);
      for (const id of G.pts.keys()) capture(id); // keeps both fingers even if a button under one moves away
      G.mode = 'pinch'; G.moved = true; startPinch();
      return;
    }
    if (G.pts.size > 2) return;
    if (onUi) {
      Object.assign(G, { mode: 'pan', node: null, onUi: true, touch: e.pointerType !== 'mouse', moved: false, armed: false, additive: false, start: { x: e.clientX, y: e.clientY, vx: view.current.x, vy: view.current.y } });
      return;
    }
    G.onUi = false;
    const node = topicAt(e.target);
    if (node && connectFrom) {
      if (connectFrom !== node.ref) askText(t('اسم العلاقة (اختياري)', 'Relationship label (optional)')).then((label) => { if (label !== null) addRelation(connectFrom, node.ref, label); });
      setConnectFrom(null); G.pts.delete(e.pointerId);
      return;
    }
    Object.assign(G, { mode: node ? 'node' : 'pan', node, touch: e.pointerType !== 'mouse', moved: false, armed: false, additive: e.shiftKey || e.metaKey || e.ctrlKey, start: { x: e.clientX, y: e.clientY, vx: view.current.x, vy: view.current.y } });
    setMenu(null);
    if (node && G.touch) {
      G.timer = setTimeout(() => {
        if (G.mode !== 'node' || G.moved) return;
        G.armed = true; haptic(); setLifted(node.id);
      }, 430);
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const G = g.current;
    if (!G.pts.has(e.pointerId)) return;
    G.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (G.mode === 'pinch' && G.pts.size >= 2 && G.pinch) {
      const [a, b] = [...G.pts.values()];
      const d = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const m = local((a.x + b.x) / 2, (a.y + b.y) / 2);
      const k = Math.max(MIN_K, Math.min(MAX_K, (G.pinch.k * d) / G.pinch.d));
      view.current = { k, x: m.x - G.pinch.wx * k, y: m.y - G.pinch.wy * k };
      apply(false);
      return;
    }
    const dist = Math.hypot(e.clientX - G.start.x, e.clientY - G.start.y);
    if (!G.moved && dist > (G.touch ? 9 : 4)) { G.moved = true; if (!G.armed) clearTimer(); if (G.onUi) capture(e.pointerId); }
    if (!G.moved) return;
    if (G.mode === 'node') {
      if ((G.touch && !G.armed) || G.node?.depth === 0) G.mode = 'pan';
      else {
        const source = root && G.node && findNode(root, G.node.ref);
        G.mode = present === null && source && (design || canRearrangeCode(source)) ? 'drag' : 'pan';
        lastTap.current = { key: null, t: 0, x: 0, y: 0 };
      }
    }
    if (G.mode === 'pan') {
      view.current = { ...view.current, x: G.start.vx + e.clientX - G.start.x, y: G.start.vy + e.clientY - G.start.y };
      apply(false);
      if (wrap.current) wrap.current.style.cursor = 'grabbing';
    } else if (G.mode === 'drag' && G.node) {
      const point = dragPoint(e.clientX, e.clientY);
      setDrag({ id: G.node.id, ...point, target: targetAt(G.node, e.clientX, e.clientY, point) });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const G = g.current;
    if (!G.pts.has(e.pointerId) || (e.type === 'lostpointercapture' && e.target !== e.currentTarget)) return;
    G.pts.delete(e.pointerId);
    clearTimer();
    if (pendingBump.current && !G.pts.size) { pendingBump.current = false; bump(true); }
    if (G.mode === 'pinch') {
      G.gestureEnd = Date.now();
      if (G.pts.size === 1) { const [p0] = [...G.pts.values()]; Object.assign(G, { mode: 'pan', start: { x: p0.x, y: p0.y, vx: view.current.x, vy: view.current.y } }); }
      else if (!G.pts.size) G.mode = 'none';
      return;
    }
    if (G.pts.size) return;
    if (wrap.current) wrap.current.style.cursor = '';
    if (G.moved) G.gestureEnd = Date.now();
    if (G.onUi) { G.onUi = false; G.mode = 'none'; return; } // a tap on the button clicks it
    const mode = G.mode; const n = G.node; G.mode = 'none';
    setLifted(null);
    if (e.type === 'pointercancel' || e.type === 'lostpointercapture') { setDrag(null); return; }
    if (mode === 'drag' && n) {
      const drop = targetAt(n, e.clientX, e.clientY, dragPoint(e.clientX, e.clientY));
      const target = drop && byId.get(drop.id);
      setDrag(null);
      if (target) moveNode(n.ref, target.ref, drop.placement);
      return;
    }
    const now = Date.now();
    const lt = lastTap.current;
    const near = Math.hypot(e.clientX - lt.x, e.clientY - lt.y) < 30;
    if (mode === 'node' && n) {
      if (G.armed) { const l = local(e.clientX, e.clientY); useApp.getState().select(n.ref); setMenu({ ref: n.ref, x: l.x, y: l.y }); return; }
      if (lt.key === n.id && now - lt.t < 380 && near) { lastTap.current = { key: null, t: 0, x: 0, y: 0 }; startEdit(n.ref); return; }
      lastTap.current = { key: n.id, t: now, x: e.clientX, y: e.clientY };
      useApp.getState().select(n.ref, G.additive);
      return;
    }
    if (mode === 'pan' && !G.moved) {
      if (lt.key === '' && now - lt.t < (G.touch ? 320 : 400) && near) {
        lastTap.current = { key: null, t: 0, x: 0, y: 0 };
        // Mindomo-style: double-click/tap just below a topic adds a subtopic, beside it a sibling
        const sp = spotAt(e.clientX, e.clientY);
        if (sp) {
          useApp.getState().select(sp.node.ref);
          if (sp.mode === 'child' || sp.node.depth === 0) addChildTopic(sp.node.ref, true); else addSiblingTopic(sp.node.ref, true);
          return;
        }
        if (G.touch) { const l = local(e.clientX, e.clientY); zoomAt(1.6, l.x, l.y); }
        return;
      }
      lastTap.current = { key: '', t: now, x: e.clientX, y: e.clientY };
      useApp.getState().select(null); setConnectFrom(null); setMenu(null);
    }
  };

  const onContextMenu = (e: React.MouseEvent) => {
    const n = topicAt(e.target);
    if (!n) return;
    e.preventDefault();
    // Android fires its own context menu about half a second into a long-press, while the finger may already be
    // dragging the topic: on touch our own long-press decides (release in place → actions, move → drag)
    const G = g.current;
    const type = (e.nativeEvent as PointerEvent).pointerType;
    if (type === 'touch' || type === 'pen' || (G.touch && (G.pts.size > 0 || G.mode !== 'none'))) return;
    useApp.getState().select(n.ref);
    const l = local(e.clientX, e.clientY);
    setMenu({ ref: n.ref, x: l.x, y: l.y });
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

  // keys pressed when nothing has focus (a card's Save button or a menu item that went away) still reach the map,
  // so Tab / Enter / typing go on adding code after a card is saved
  const onKeyRef = useRef<(e: React.KeyboardEvent) => void>(() => {});
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = wrap.current;
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !el || !el.offsetParent) return;
      if (document.activeElement && document.activeElement !== document.body) return;
      if (!useApp.getState().selected || document.querySelector('[role=dialog]')) return;
      el.focus({ preventScroll: true });
      onKeyRef.current(e as unknown as React.KeyboardEvent);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  const onKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return;
    const mod = e.ctrlKey || e.metaKey;
    // a topic that never appeared (or one from another map) must not keep swallowing keys
    if (pendingEdit.current && (!design || Date.now() - pendingAt.current > 2500)) { pendingEdit.current = null; typedAhead.current = ''; }
    if (pendingEdit.current && !mod && !e.altKey && (e.key.length === 1 || e.key === 'Backspace')) {
      // a topic is being created (Tab / Enter): keep the keys for its editor
      e.preventDefault();
      typedAhead.current = e.key === 'Backspace' ? typedAhead.current.slice(0, -1) : typedAhead.current + e.key;
      return;
    }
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
    if (!design && (e.key === 'Enter' || e.key === 'Backspace') && Date.now() - lastSeed.current < 1500) {
      // the add box is opening with what was just typed: Enter adds it, Backspace corrects it (never deletes the topic)
      e.preventDefault();
      lastSeed.current = e.key === 'Backspace' ? Date.now() : 0; // after Enter, the next keys start a new entry
      setInsertSignal((x) => (e.key === 'Enter' ? { ...x, n: x.n + 1, submit: true } : { ...x, n: x.n + 1, seed: (x.seed || '').slice(0, -1) }));
      return;
    }
    if (e.key === 'Enter') { e.preventDefault(); addSiblingTopic(sel); }
    else if (e.key === 'F2') { e.preventDefault(); startEdit(sel); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteNodes(st.multi.length > 1 ? st.multi : [sel]); }
    else if (e.key === ' ' && (design || Date.now() - lastSeed.current >= 1500)) { e.preventDefault(); toggleCollapse(sel); }
    else if (mod && e.key.toLowerCase() === 'c') copyNodes(st.multi.length ? st.multi : [sel]);
    else if (mod && e.key.toLowerCase() === 'v') pasteNodes(sel);
    else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateNode(sel); }
    else if (!mod && !e.altKey && e.key.length === 1 && design) { e.preventDefault(); startEdit(sel, e.key); }
    else if (!mod && !e.altKey && e.key.length === 1 && (e.key !== ' ' || Date.now() - lastSeed.current < 1500)) {
      // code maps: typing adds code (keys typed before the box has focus are passed on to it)
      e.preventDefault();
      const recent = Date.now() - lastSeed.current < 1500;
      lastSeed.current = Date.now();
      // the text typed so far is kept here, so quick keystrokes are never lost or reordered
      setInsertSignal((x) => ({ n: x.n + 1, mode: sel === root.id ? 'child' : 'sibling', seed: (recent ? x.seed || '' : '') + e.key }));
    }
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
    culling.current = !!laid && laid.list.length >= 300;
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
  // the relationships drawn by the user, then (relations view) the ones read from the code: those cannot be removed
  const relations: { id: string; from: string; to: string; label?: string; computed?: boolean }[] = [
    ...p.relations, ...viewRelations.map((r) => ({ ...r, computed: true })),
  ].filter((r) => byId.has(r.from) && byId.has(r.to));
  const editNode = editing ? laid.list.find((n) => n.ref === editing.id) : null;
  const dragNode = drag ? byId.get(drag.id) : null;
  const drop = drag?.target;
  const insertion = drop && drop.placement !== 'child' && byId.has(drop.id) ? pos(drop.id) : null;

  onKeyRef.current = onKey;
  return (
    <div
      ref={wrap} tabIndex={0} onKeyDown={onKey} onPointerDown={onPointerDown}
      onClickCapture={(e) => { if ((e.target as HTMLElement).closest('.mm-handle, .mm-fold, .mm-rel') && Date.now() - (g.current.gestureEnd || 0) < 350) { e.stopPropagation(); e.preventDefault(); } }} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onLostPointerCapture={onPointerUp} onContextMenu={onContextMenu}
      className={`mm-canvas @container relative h-full w-full overflow-hidden outline-none ${connectFrom ? 'cursor-crosshair' : 'cursor-grab'}`}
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
            return <path key={r.id} d={d} fill="none" stroke={r.computed ? 'var(--brand)' : 'var(--muted)'} strokeWidth={r.computed ? 1.3 : 1.6} strokeDasharray={r.computed ? '3 4' : '6 5'} opacity={r.computed ? 0.75 : 1} markerEnd="url(#mm-arrow)" />;
          })}
        </svg>
        {relations.map((r) => {
          const { mx, my } = relationPath(pos(r.from), pos(r.to));
          if (r.computed) return (
            <button key={r.id} className="mm-ui mm-rel mm-rel-code absolute z-[3] -translate-x-1/2 -translate-y-1/2" style={{ left: mx, top: my }}
              title={t('علاقة من الكود: انقر للانتقال إلى طرفها', 'Relationship read from the code: click to go to its end')} onClick={() => useApp.getState().select(r.to)}>
              {r.label || '→'}
            </button>
          );
          return (
            <button key={r.id} className="mm-ui mm-rel absolute z-[3] -translate-x-1/2 -translate-y-1/2" style={{ left: mx, top: my }}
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
            dim={!!inPresent && !inPresent.has(n.id)} drop={drop?.id === n.id && drop.placement === 'child'} ghost={drag?.id === n.id} lifted={lifted === n.id}
            editing={editing?.id === n.ref} onFold={toggleCollapse} links={webLinks?.get(n.ref)}
          />
        )))}
        {selNode && !editing && !drag && !lifted && present === null && multi.size <= 1 && (() => {
          // Mindomo-style handles: + below the selected topic adds a subtopic, + beside it a sibling (a subtopic for the centre topic)
          const inv = 1 / zoom;
          const childLabel = t('إضافة فكرة فرعية', 'Add a subtopic'), sibLabel = t('إضافة فكرة شقيقة', 'Add a sibling topic');
          const addKid = () => addChildTopic(selNode.ref, true), addSib = () => addSiblingTopic(selNode.ref, true);
          return handleSpots(selNode, laid?.list || [], pos, layout, zoom).spots.map(({ key, x, y, kind }) => (
            <button key={key} className={`mm-ui mm-handle absolute mm-handle-${kind} mm-handle-at-${key}`} style={{ left: x, top: y, transform: `translate(-50%, -50%) scale(${inv})` }}
              onPointerDown={() => { handleDown.current = { key, t: Date.now() }; }}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                // only a press that started on this button adds (or the keyboard: detail 0); the late click some phones send
                // after the tap that selected the topic would otherwise land here once the map has slid to show the topic
                const d = handleDown.current; handleDown.current = null;
                if (e.detail !== 0 && (!d || d.key !== key || Date.now() - d.t > 1500)) return;
                if (kind === 'child') addKid(); else addSib();
              }}
              aria-label={kind === 'child' ? childLabel : sibLabel} title={kind === 'child' ? childLabel : sibLabel}>
              {kind === 'child' ? <ChildIcon /> : <SiblingIcon />}<span className="mm-handle-plus" aria-hidden>+</span>
            </button>
          ));
        })()}
        {insertion && drop && (
          <div className="mm-drop-line pointer-events-none absolute z-20 rounded-full bg-brand-fill" aria-hidden style={horizontalOrder
            ? { left: insertion.x + drop.edge * (insertion.w / 2 + 4), top: insertion.y - insertion.h / 2, width: 3 / zoom, height: insertion.h }
            : { left: insertion.x - insertion.w / 2, top: insertion.y + drop.edge * (insertion.h / 2 + 3), width: insertion.w, height: 3 / zoom }} />
        )}
        {dragNode && drag && (
          <div className="mm-drag pointer-events-none absolute z-30 rounded-lg px-3 py-1.5 text-[13px] font-medium text-white shadow-xl" style={{ left: drag.x + 8, top: drag.y + 8, background: dragNode.color }}>{dragNode.label}</div>
        )}
        {editNode && editing && <EditBox hint={design} n={editNode} p={pos(editNode.id)} text={editing.text} onDone={(txt) => {
          setEditing(null);
          if (txt !== null) commitLabel(editNode.ref, txt, { fresh: editing.fresh });
          else if (editing.fresh) useApp.getState().undo(); // Esc on a topic that was just created cancels its creation
          wrap.current?.focus({ preventScroll: true });
        }} onTab={(txt) => { setEditing(null); commitLabel(editNode.ref, txt, { fresh: editing.fresh }); wrap.current?.focus({ preventScroll: true }); typedAhead.current = ''; pendingEdit.current = pendingEdit.current || '…'; pendingAt.current = Date.now(); setTimeout(() => { if (pendingEdit.current === '…') pendingEdit.current = null; addChildTopic(editNode.ref); }, 0); }} caretEnd={editing.caretEnd} />}
      </div>

      {/* ------------------------------------------------ floating chrome */}
      {menu && present === null && (() => {
        const mn = laid.list.find((x) => x.ref === menu.ref);
        return mn ? (
          <TopicMenu
            n={mn} x={menu.x} y={menu.y} sheet={phone} design={design} isRoot={mn.depth === 0} onClose={() => setMenu(null)}
            onAddChild={() => addChildTopic(mn.ref)} onAddSibling={() => addSiblingTopic(mn.ref)} onEdit={() => startEdit(mn.ref)}
            onConnect={() => setConnectFrom(mn.ref)} onInspect={onInspect}
          />
        ) : null;
      })()}
      {selNode && !editing && !drag && !lifted && !menu && present === null && (
          <NodeToolbar
            n={selNode} design={design} isRoot={selNode.depth === 0}
            onAddChild={() => addChildTopic(selNode.ref)} onAddSibling={() => addSiblingTopic(selNode.ref)} onEdit={() => startEdit(selNode.ref)}
            onConnect={() => setConnectFrom(selNode.ref)} onInspect={onInspect} insertSignal={insertSignal} signalDone={signalDone}
            compact={phone} onMore={() => setMenu({ ref: selNode.ref, x: 0, y: 0 })}
          />
        )}
      {tip && (!selNode || selNode.depth === 0) && !editing && present === null && (
        <div className="mm-ui pill slide-in absolute inset-x-3 top-[60px] z-10 flex items-start gap-2 px-3 py-2 text-[12.5px] leading-5 sm:inset-x-auto sm:bottom-[76px] sm:left-1/2 sm:top-auto sm:w-max sm:max-w-[560px] sm:-translate-x-1/2" role="note">
          <span className="text-brand">💡</span>
          <span className="min-w-0 flex-1 text-muted">{coarse
            ? t('انقر مرتين أسفل الفكرة لإضافة فكرة فرعية، وبجانبها لإضافة شقيقة. انقر مرتين على الفكرة للتحرير، واضغط مطولًا للمزيد.', 'Double-tap just below a topic for a subtopic, beside it for a sibling. Double-tap a topic to edit, long-press for more.')
            : t('Tab يضيف فكرة فرعية و Enter فكرة شقيقة، أو انقر مرتين أسفل الفكرة (فرعية) أو بجانبها (شقيقة). اكتب لإعادة التسمية.', 'Tab adds a subtopic, Enter a sibling — or double-click just below a topic (subtopic) or beside it (sibling). Type to rename.')}</span>
          <button className="icon-btn -my-1 h-7 w-7" onClick={dismissTip} aria-label={t('إخفاء', 'Dismiss')}><X size={14} /></button>
        </div>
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
        <div className="mm-ui pill no-print mm-bar absolute bottom-3 left-1/2 flex max-w-[calc(100%-16px)] -translate-x-1/2 items-center gap-0.5 p-1">
          <BarPop open={barPop === 'layout'} onToggle={() => setBarPop(barPop === 'layout' ? null : 'layout')} label={t('شكل الخريطة', 'Map layout')}
            icon={(() => { const I = LAYOUTS.find((x) => x[0] === layout)![1]; return <I size={17} className={layout === 'balanced' ? 'rotate-90' : ''} />; })()}>
            <div role="radiogroup" aria-label={t('شكل الخريطة', 'Map layout')}>
              {LAYOUTS.map(([v, I, ar, en]) => (
                <button key={v} role="radio" aria-checked={layout === v} title={t(ar, en)} className="menu-item" onClick={() => { useApp.getState().patchProject({ mapLayout: v }); setBarPop(null); }}>
                  <I size={17} className={v === 'balanced' ? 'rotate-90' : ''} /><span className="flex-1">{t(ar, en)}</span>{layout === v && <Check size={15} className="text-brand" />}
                </button>
              ))}
            </div>
          </BarPop>
          {!design && (
            <BarPop open={barPop === 'level'} onToggle={() => setBarPop(barPop === 'level' ? null : 'level')} label={`${t('مستوى التفصيل', 'Detail level')} ${s.level}`} icon={<span className="flex items-center gap-1 text-[12.5px] font-semibold"><Layers size={15} />{s.level}</span>}>
              <div role="radiogroup" aria-label={t('مستوى التفصيل', 'Detail level')}>
                {LEVELS.map(([ar, en], i) => (
                  <button key={i} role="radio" aria-checked={s.level === i + 1} className="menu-item" onClick={() => { useApp.setState({ level: i + 1 }); setBarPop(null); }}>
                    <span className={`flex h-6 w-6 items-center justify-center rounded-full text-[12px] font-semibold ${s.level === i + 1 ? 'bg-brand-fill text-white' : 'bg-surface2'}`}>{i + 1}</span><span className="flex-1">{t(ar, en)}</span>
                  </button>
                ))}
              </div>
            </BarPop>
          )}
          {!design && pageFile && (
            <BarPop open={barPop === 'view'} onToggle={() => setBarPop(barPop === 'view' ? null : 'view')} label={`${t('عرض الصفحة', 'Page view')}: ${t(...VIEW_NAMES[webView])}`}
              icon={(() => { const I = VIEW_ICON[webView]; return <I size={17} />; })()}>
              <div role="radiogroup" aria-label={t('عرض الصفحة', 'Page view')}>
                {(['source', 'language', 'relations'] as WebView[]).map((v) => { const I = VIEW_ICON[v]; return (
                  <button key={v} role="radio" aria-checked={webView === v} className="menu-item" data-view={v} onClick={() => { useApp.getState().setSettings({ webView: v }); setBarPop(null); }}>
                    <I size={17} /><span className="flex-1"><span className="block">{t(...VIEW_NAMES[v])}</span><span className="block text-[11.5px] text-muted">{t(...VIEW_HINTS[v])}</span></span>{webView === v && <Check size={15} className="text-brand" />}
                  </button>
                ); })}
              </div>
            </BarPop>
          )}
          <Sep />
          <button className="icon-btn" onClick={() => zoomAt(1 / 1.25)} aria-label={t('تصغير', 'Zoom out')}><Minus size={17} /></button>
          <button className="h-8 min-w-12 rounded-full px-1.5 text-[12.5px] tabular-nums text-muted hover:bg-hover" onClick={() => fit()} title={t('ملاءمة الشاشة', 'Fit to screen')}>{Math.round(zoom * 100)}%</button>
          <button className="icon-btn" onClick={() => zoomAt(1.25)} aria-label={t('تكبير', 'Zoom in')}><Plus size={17} /></button>
          <button className="icon-btn" onClick={() => fit()} title={t('ملاءمة الشاشة', 'Fit to screen')} aria-label={t('ملاءمة الشاشة', 'Fit to screen')}><Maximize size={16} /></button>
          <Sep />
          {!phone && <>
            <button className="icon-btn" onClick={() => setSearch('')} title={`${t('بحث', 'Search')} (Ctrl+F)`} aria-label={t('بحث', 'Search')}><Search size={17} /></button>
            <button className="icon-btn" onClick={startPresent} title={t('عرض تقديمي', 'Present')} aria-label={t('عرض تقديمي', 'Present')}><Presentation size={17} /></button>
          </>}
          <BarPop open={barPop === 'more'} onToggle={() => setBarPop(barPop === 'more' ? null : 'more')} label={t('المزيد', 'More')} icon={<MoreHorizontal size={17} />} end>
            {phone && <>
              <button className="menu-item" onClick={() => { setSearch(''); setBarPop(null); }}><Search size={17} />{t('بحث في الخريطة', 'Search the map')}</button>
              <button className="menu-item" onClick={() => { startPresent(); setBarPop(null); }}><Presentation size={17} />{t('عرض تقديمي', 'Present')}</button>
            </>}
            <button className="menu-item" onClick={() => { collapseAll(true); setBarPop(null); }}><FoldVertical size={17} />{t('طي الفروع', 'Fold branches')}</button>
            <button className="menu-item" onClick={() => { collapseAll(false); setBarPop(null); }}><UnfoldVertical size={17} />{t('فتح الفروع', 'Unfold branches')}</button>
            {hasHtmlTopics && (
              <button className="menu-item" aria-pressed={s.settings.showHtmlAttributes} onClick={() => {
                useApp.getState().setSettings({ showHtmlAttributes: !s.settings.showHtmlAttributes }); setBarPop(null);
              }}>
                <Tag size={17} />{t('عرض سمات HTML على الخريطة', 'Show HTML attributes on the map')}{s.settings.showHtmlAttributes && <Check size={15} className="ms-auto text-brand" />}
              </button>
            )}
            {hasHtmlTopics && !design && (
              <button className="menu-item" aria-pressed={s.settings.showWebLinks} onClick={() => {
                useApp.getState().setSettings({ showWebLinks: !s.settings.showWebLinks }); setBarPop(null);
              }}>
                <Link2 size={17} />{t('عرض روابط CSS و JS', 'Show CSS and JS links')}{s.settings.showWebLinks && <Check size={15} className="ms-auto text-brand" />}
              </button>
            )}
            {!design && pageFile && (
              <button className="menu-item" onClick={() => { setGather(true); setBarPop(null); }} data-gather-open>
                <Merge size={17} />{t('جمع CSS في مكان واحد…', 'Gather CSS in one place…')}
              </button>
            )}
            <button className="menu-item" onClick={() => { setMini(!mini); setBarPop(null); }}><MapIcon size={17} />{t('الخريطة المصغرة', 'Mini map')}{mini && <Check size={15} className="ms-auto text-brand" />}</button>
          </BarPop>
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

      {gather && pageFile && createPortal(
        // outside the canvas: the map's pointer and key handlers must not reach the dialog
        <div onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
          <GatherCssDialog page={pageFile.path} onClose={() => setGather(false)} />
        </div>, document.body)}
      {mini && present === null && <MiniMap laid={laid} view={view.current} wrap={wrap.current} onJump={(x, y) => { const el = wrap.current!; view.current = { ...view.current, x: el.clientWidth / 2 - x * view.current.k, y: el.clientHeight / 2 - y * view.current.k }; apply(true); }} />}
    </div>
  );
}

const Sep = () => <span className="mx-0.5 h-5 w-px bg-line" />;

const LAYOUTS: [MapLayout, typeof GitFork, string, string][] = [
  ['balanced', GitFork, 'خريطة متوازنة', 'Balanced map'],
  ['right', ArrowRightFromLine, 'فروع لليمين', 'Branches right'],
  ['left', ArrowLeftFromLine, 'فروع لليسار', 'Branches left'],
  ['down', Network, 'هيكل تنظيمي', 'Org chart'],
  ['tree', ListTree, 'شجرة', 'Tree'],
  ['tree-down', Workflow, 'شجرة عرضية', 'Top-down tree'],
];
const LEVELS: [string, string][] = [['نظرة عامة', 'Overview'], ['الهيكل', 'Structure'], ['المنطق', 'Logic'], ['تفصيلي', 'Detailed'], ['شامل', 'Everything']];

/** A bar button that opens a small menu above the bottom bar. */
function BarPop({ open, onToggle, label, icon, children, end }: { open: boolean; onToggle: () => void; label: string; icon: React.ReactNode; children: React.ReactNode; end?: boolean }) {
  return (
    <div className="relative">
      <button className={`icon-btn w-auto min-w-[34px] px-2 ${open ? 'bg-brand-soft text-brand' : ''}`} onClick={onToggle} aria-expanded={open} aria-haspopup="menu" title={label} aria-label={label}>{icon}</button>
      {open && <div className={`menu bottom-full mb-2 slide-in ${end ? 'end-0' : 'start-0'}`} role="menu">{children}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ topic

interface HandleSpot { key: string; kind: 'child' | 'sibling'; x: number; y: number }

/**
 * Where the + handles of the selected topic go at zoom k (map coordinates). Each handle takes the first of its spots
 * that is clear of other topics and of the handles already placed. `missing` is true when the subtopic handle, or
 * every sibling handle, found no room (a dense map seen from far away).
 */
function handleSpots(sel: MapNode, list: MapNode[], pos: (id: string) => Pt, layout: MapLayout, k: number): { spots: HandleSpot[]; missing: boolean } {
  const p = pos(sel.id), inv = 1 / k;
  const hasKids = sel.children.length > 0 || sel.hidden > 0;
  const gapOuter = (hasKids ? 40 : 23) * inv, gapInner = 23 * inv;
  const outerRight = sel.side !== -1;
  const r = 12 * inv; // a handle (36 px) may tuck at most 6 px under another topic
  const free = (x: number, y: number) => !list.some((o) => { if (o.id === sel.id) return false; const q = pos(o.id); return Math.abs(q.x - x) < q.w / 2 + r && Math.abs(q.y - y) < q.h / 2 + r; });
  const spots: HandleSpot[] = [];
  const put = (key: string, kind: HandleSpot['kind'], cands: [number, number][]) => {
    const c = cands.find(([x, y]) => free(x, y) && spots.every((h) => Math.hypot(h.x - x, h.y - y) > 34 * inv));
    if (c) spots.push({ key, kind, x: c[0], y: c[1] });
  };
  const bottom = p.y + p.h / 2, l = p.x - p.w / 2, rgt = p.x + p.w / 2;
  if (layout === 'tree') {
    // tree: a subtopic is indented to the right, a sibling goes on the next row
    put('right', 'child', [[rgt + gapOuter, p.y]]);
    if (sel.depth > 0) { put('below', 'sibling', [[l + 16 * inv, bottom + 22 * inv]]); if (!spots.some((h) => h.kind === 'sibling')) put('left', 'sibling', [[l - 22 * inv, bottom]]); }
  } else {
    const o = outerRight ? 1 : -1;
    // top-down layouts draw the fold button under the middle of a topic with subtopics: the handle goes beside it
    const foldBelow = (layout === 'down' || layout === 'tree-down') && hasKids && sel.depth > 0;
    const cx = Math.max(p.w / 2 - 16 * inv, (foldBelow ? 30 : 0) * inv);
    const corners: [number, number][] = [[p.x + o * cx, bottom + 22 * inv], [p.x - o * cx, bottom + 22 * inv]];
    const middle: [number, number] = [p.x, bottom + (sel.depth === 0 ? 26 : 22) * inv];
    put('below', 'child', foldBelow ? corners : [middle, ...corners]);
    if (sel.depth > 0) {
      put('left', 'sibling', [[l - (outerRight ? gapInner : gapOuter), p.y]]);
      put('right', 'sibling', [[rgt + (outerRight ? gapOuter : gapInner), p.y]]);
    }
  }
  const missing = !spots.some((h) => h.kind === 'child') || (sel.depth > 0 && !spots.some((h) => h.kind === 'sibling'));
  return { spots, missing };
}

interface TopicProps {
  n: MapNode; p: Pt; layout: MapLayout; rtl: boolean;
  selected: boolean; multi: boolean; match: boolean; fresh: boolean; trace: boolean; appear: boolean; dim: boolean; drop: boolean; ghost: boolean; lifted: boolean; editing: boolean;
  onFold: (ref: string) => void;
  /** CSS rules / pieces of JavaScript reaching this element (relationship layer) */
  links?: { css: number; js: number };
}

const Topic = memo(function Topic({ n, p, layout, selected, multi, match, fresh, trace, appear, dim, drop, ghost, lifted, editing, onFold, links }: TopicProps) {
  const st = nodeStyle(n.depth, n.boxed);
  const root = n.depth === 0;
  const main = n.depth === 1;
  const fs = fontSize(st, n.mono, n.depth);
  const Icon = n.kind === 'io' ? ioIcon(undefined) : KIND_ICON[n.kind];
  const line = n.depth === 2 ? 2.6 : 2;
  const shape = n.ui?.shape;
  const radius = shape === 'rect' ? 4 : shape === 'pill' || shape === 'circle' || (!shape && layout === 'tree-down') ? 999 : root ? 18 : main ? 12 : 9;
  const bg = root ? 'var(--root-bg)' : main ? n.color : n.boxed ? `color-mix(in srgb, ${n.color} 13%, var(--surface))` : 'transparent';
  const fg = root ? '#fff' : main ? textOn(n.color) : 'var(--text)';
  const hasKids = n.children.length > 0 || n.hidden > 0;
  const outer = layout === 'down' || layout === 'tree-down' ? 'bottom' : layout === 'tree' ? 'right' : n.side === 1 ? 'right' : 'left';
  const cls = ['mm-topic', root ? 'mm-root' : '', selected ? 'is-sel' : '', multi ? 'is-multi' : '', match ? 'is-match' : '', fresh ? 'node-fresh' : '', trace ? 'node-trace' : '', appear ? 'mm-appear' : '', drop ? 'is-drop' : '', lifted ? 'is-lifted' : ''].join(' ');
  return (
    <div
      className={cls} data-id={n.ref} data-key={n.id}
      style={{
        left: p.x - p.w / 2, top: p.y - p.h / 2, width: p.w, height: p.h,
        padding: `${st.padY}px ${st.padX}px`, borderRadius: radius, background: bg, color: fg,
        border: n.boxed && !root && !main ? `1.5px solid color-mix(in srgb, ${n.color} 55%, transparent)` : undefined,
        borderBottom: !n.boxed ? `${line}px solid ${n.color}` : undefined,
        fontSize: fs, fontWeight: st.weight, lineHeight: `${st.lineHeight}px`, fontFamily: isMono(n.mono, n.depth) ? MONO_FONT : SANS_FONT,
        opacity: ghost ? 0.35 : dim ? 0.18 : 1, '--branch': n.color,
      } as React.CSSProperties}
      title={n.ui?.note || undefined}
    >
      <div className="flex h-full items-start gap-1.5" style={{ visibility: editing ? 'hidden' : undefined }}>
        {n.icon && Icon && <Icon size={16} className="mt-[2px] shrink-0" style={{ color: root || main ? fg : n.color, opacity: root || main ? 0.9 : 1 }} aria-hidden />}
        <span className="min-w-0 flex-1 whitespace-pre-wrap" dir="auto" style={{ overflowWrap: 'anywhere', textAlign: layout === 'tree-down' ? 'center' : undefined }}>{n.label}</span>
        {n.ui?.icon && <span className="shrink-0 text-[15px] leading-5">{n.ui.icon}</span>}
        {n.ui?.note && <span className="mt-[7px] h-[6px] w-[6px] shrink-0 rounded-full" style={{ background: root || main ? fg : n.color }} role="img" aria-label="note" />}
      </div>
      {links && (
        <span className="mm-links mm-ui" aria-label="links">
          {links.css > 0 && <button className="mm-link mm-link-css" onClick={(e) => { e.stopPropagation(); openCardTab(n.ref, 'style'); }} title={`${links.css} CSS`} aria-label={`${links.css} CSS rules`}>CSS {links.css}</button>}
          {links.js > 0 && <button className="mm-link mm-link-js" onClick={(e) => { e.stopPropagation(); openCardTab(n.ref, 'js'); }} title={`${links.js} JavaScript`} aria-label={`${links.js} JavaScript links`}>JS {links.js}</button>}
        </span>
      )}
      {hasKids && !root && (
        <button
          className={`mm-fold mm-ui ${n.collapsed ? 'is-folded' : ''}`} data-side={outer}
          style={{ background: n.collapsed ? n.color : 'var(--surface)', borderColor: n.color, color: n.collapsed ? textOn(n.color) : n.color }}
          onClick={(e) => { e.stopPropagation(); onFold(n.ref); }}
          aria-label={n.collapsed ? 'expand' : 'collapse'}
        >{n.collapsed ? (n.hidden > 99 ? '99+' : n.hidden || '+') : '−'}</button>
      )}
    </div>
  );
});

export function findMapNode(root: CNode | null, id: string | null) { return root && id ? findNode(root, id) : null; }
