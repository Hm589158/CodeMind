import { create } from 'zustand';
import type { CNode, FileAnalysis, UIProps } from '../core/types';
import { newId, findNode, walk } from '../core/types';
import type { PatchResult, EditOp } from '../core/sync';
import type { DiagramId } from '../core/diagrams';
import { storage } from './storage';
import { engine } from '../engine/client';
import { langFromFilename, LANG_BY_ID } from '../core/languages';
import type { MapLayout } from '../features/mindmap/layout';
import { composeWebRoot, pageSources, type WebView } from '../core/webViews';

export interface ProjectFile { path: string; content: string; lang: string }
export interface Relation { id: string; from: string; to: string; label?: string }
export interface Project {
  id: string; name: string; folder?: string; createdAt: number; updatedAt: number;
  mode: 'code' | 'design';
  files: ProjectFile[]; activeFile: string; openFiles: string[];
  map: CNode | null;
  styles: Record<string, UIProps>;
  collapsed: string[];
  positions: Record<string, { x: number; y: number }>;
  mapLayout?: MapLayout;
  relations: Relation[];
  targetLang: string;
  cloudId?: string;
  cloudVersion?: number;
  /** web projects: where new CSS goes (a stylesheet path, or "<style>" for the page's own) — set by "Gather CSS" */
  cssHome?: string;
}
export interface Version { id: string; projectId: string; ts: number; label: string; auto?: boolean; files: ProjectFile[]; map: CNode | null }
export interface Settings {
  lang: 'ar' | 'en'; theme: 'dark' | 'light'; editorTheme: 'auto' | 'one-dark' | 'light'; fontSize: number;
  autoApply: boolean; explainDepth: 0 | 1 | 2 | 3 | 4; apiBase: string; aiConsent: boolean; aiProvider: string; aiModel: string;
  ollamaUrl: string; defaultTarget: string; autosave: boolean;
  showHtmlAttributes: boolean;
  /** CSS / JS badges on the HTML element topics of the map */
  showWebLinks: boolean;
  /** how a web page's map is organised: by source (files and places), by language, or with its relations */
  webView: WebView;
}
export interface LogEntry { ts: number; level: 'info' | 'warn' | 'error'; msg: string }
export interface RunState { running: boolean; stdout: string; error?: string; ms?: number; steps: [number, string, Record<string, string>][]; status?: string; note?: string; /** the program is waiting for the user to type a line */ waiting?: boolean }
export type Layout = 'horizontal' | 'vertical' | 'tree' | 'radial' | 'network' | 'grid';

const DEFAULT_SETTINGS: Settings = {
  lang: 'en', theme: 'light', editorTheme: 'auto', fontSize: 13.5, autoApply: false, explainDepth: 2,
  apiBase: '', aiConsent: false, aiProvider: 'anthropic', aiModel: '', ollamaUrl: 'http://localhost:11434', defaultTarget: 'python', autosave: true,
  showHtmlAttributes: true,
  showWebLinks: false,
  webView: 'source',
};

interface Snap { files: ProjectFile[]; map: CNode | null }

interface AppState {
  settings: Settings;
  project: Project | null;
  analyses: Record<string, FileAnalysis>;
  analyzing: boolean;
  selected: string | null;
  multi: string[];
  level: number;
  diagram: DiagramId;
  layout: Layout;
  scope: string | null;          // node id used by flowchart/cfg/dfd (function scope)
  past: Snap[]; future: Snap[];
  pendingPatch: { result: PatchResult; op: EditOp; path: string } | null;
  log: LogEntry[];
  run: RunState;
  /** text typed in "Program input", one line per read (shared by every Run button) */
  stdinText: string;
  trace: { step: number; active: boolean };
  fresh: Set<string>;
  user: { email: string; token: string } | null;
  dirty: boolean;
  view: { split: number; bottom: number; showCode: boolean; showMap: boolean; maximized: 'code' | 'map' | null; right: boolean; left: boolean; bottomOpen: boolean; liveSync: boolean };

  setSettings(p: Partial<Settings>): void;
  log_(level: LogEntry['level'], msg: string): void;
  /** set when a new version of the site is ready: calling it switches to it (the page reloads) */
  updateReady: (() => void) | null;
  /** the last warning or error, shown as a toast so problems are never silent */
  toast: { level: LogEntry['level']; msg: string; ts: number } | null;
  openProject(p: Project): Promise<void>;
  closeProject(): void;
  patchProject(p: Partial<Project>, history?: boolean): void;
  setCode(path: string, content: string, opts?: { history?: boolean }): void;
  analyzeNow(path?: string): Promise<void>;
  addFile(f: ProjectFile, opts?: { activate?: boolean }): void;
  removeFile(path: string): void;
  setActiveFile(path: string): void;
  setMap(root: CNode, history?: boolean): void;
  select(id: string | null, multi?: boolean): void;
  pushHistory(): void;
  undo(): void; redo(): void;
  save(label?: string, auto?: boolean): Promise<void>;
  setPending(p: AppState['pendingPatch']): void;
  setView(p: Partial<AppState['view']>): void;
  setStyle(id: string, ui: UIProps): void;
}

const analyzedCode = new WeakMap<FileAnalysis, string>(); // the text each analysis was made from
export function hasCurrentAnalysis(analysis: FileAnalysis, file: ProjectFile) {
  return analyzedCode.get(analysis) === file.content;
}
// one timer per file: code of two files changed together (a style and its <link>) is analysed again for both
const analyzeTimers = new Map<string, ReturnType<typeof setTimeout>>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;

export function blankProject(name: string, mode: 'code' | 'design', lang = 'python', content = ''): Project {
  const ext = LANG_BY_ID[lang]?.exts[0] || 'txt';
  const path = `main.${ext}`;
  return {
    id: newId('p'), name, createdAt: Date.now(), updatedAt: Date.now(), mode,
    files: mode === 'code' ? [{ path, content, lang }] : [], activeFile: mode === 'code' ? path : '', openFiles: mode === 'code' ? [path] : [],
    map: mode === 'design' ? { id: newId(), kind: 'program', name, props: { description: '' }, children: [], origin: 'map' } : null,
    styles: {}, collapsed: [], positions: {}, relations: [], targetLang: lang,
  };
}

export const useApp = create<AppState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  project: null, analyses: {}, analyzing: false, selected: null, multi: [], level: 3, diagram: 'mindmap', layout: 'horizontal', scope: null,
  past: [], future: [], pendingPatch: null, log: [], run: { running: false, stdout: '', steps: [] }, stdinText: '', trace: { step: 0, active: false }, fresh: new Set(),
  user: null, dirty: false,
  view: { split: 0.46, bottom: 190, showCode: true, showMap: true, maximized: null, right: false, left: false, bottomOpen: false, liveSync: true },

  setSettings(p) {
    const s = { ...get().settings, ...p };
    set({ settings: s });
    storage.set('settings', s);
    applyChrome(s);
  },
  log_(level, msg) {
    const ts = Date.now();
    set({ log: [...get().log.slice(-300), { ts, level, msg }], ...(level === 'warn' || level === 'error' ? { toast: { level, msg, ts } } : {}) });
  },
  toast: null,
  updateReady: null,

  async openProject(p) {
    set({ project: p, analyses: {}, selected: null, multi: [], past: [], future: [], pendingPatch: null, run: { running: false, stdout: '', steps: [] }, stdinText: '', trace: { step: 0, active: false }, dirty: false, scope: null, view: { ...get().view, bottomOpen: false } });
    await storage.set('lastProject', p.id);
    if (p.files.length) {
      const files = p.files.filter((f) => LANG_BY_ID[f.lang]);
      set({ analyzing: true });
      try {
        const res = await engine.analyzeProject(files.map((f) => ({ path: f.path, content: f.content, lang: f.lang })));
        const map: Record<string, FileAnalysis> = {};
        for (const r of res) map[r.file] = r;
        for (const f of files) if (map[f.path]) analyzedCode.set(map[f.path], f.content);
        set({ analyses: map });
        get().log_('info', `Analyzed ${res.length} file(s) in ${res.reduce((a, r) => a + r.stats.ms, 0).toFixed(0)} ms`);
      } catch (e) { get().log_('error', String(e)); }
      set({ analyzing: false });
    }
  },
  closeProject() { set({ project: null, analyses: {}, selected: null }); },

  patchProject(p, history = false) {
    const cur = get().project; if (!cur) return;
    if (history) get().pushHistory();
    set({ project: { ...cur, ...p, updatedAt: Date.now() }, dirty: true });
    scheduleSave();
  },

  setCode(path, content, opts = {}) {
    const cur = get().project; if (!cur) return;
    if (opts.history) get().pushHistory();
    const files = cur.files.map((f) => (f.path === path ? { ...f, content } : f));
    set({ project: { ...cur, files, updatedAt: Date.now() }, dirty: true });
    const prevTimer = analyzeTimers.get(path);
    if (prevTimer) clearTimeout(prevTimer);
    if (get().view.liveSync || opts.history) analyzeTimers.set(path, setTimeout(() => { analyzeTimers.delete(path); get().analyzeNow(path); }, 300));
    scheduleSave();
  },

  async analyzeNow(path) {
    const cur = get().project; if (!cur) return;
    const f = cur.files.find((x) => x.path === (path || cur.activeFile));
    if (!f || !LANG_BY_ID[f.lang]) return;
    set({ analyzing: true });
    try {
      const prev = get().analyses[f.path];
      const r = await engine.analyze(f.content, f.lang, f.path);
      const fresh = new Set<string>();
      if (prev) { const old = new Set<string>(); collectIds(prev.root, old); collectFresh(r.root, old, fresh); }
      // keep the selection on the same topic when its id changed (renamed, new class…): same kind on the same line
      let selected = get().selected;
      const before = prev && analyzedCode.get(prev);
      analyzedCode.set(r, f.content);
      if (prev && selected && f.path === cur.activeFile && !findNode(r.root, selected)) {
        const old = findNode(prev.root, selected);
        const row = old?.ranges?.node?.start.row;
        let match: string | null = null;
        if (old && row !== undefined) {
          // where that line is now: lines added or removed above it move it
          const a = (before ?? '').split('\n'), b = f.content.split('\n');
          let first = 0; while (first < a.length && first < b.length && a[first] === b[first]) first++;
          const target = before !== undefined && row >= first ? row + (b.length - a.length) : row;
          let best = Infinity;
          walk(r.root, (x) => {
            const xr = x.ranges?.node?.start.row;
            // a Python `x = 1` renamed to a name used before becomes an assignment: still the same topic
            const VA = ['variable', 'assign'];
            if ((x.kind !== old.kind && !(VA.includes(x.kind) && VA.includes(old.kind))) || xr === undefined) return;
            const d = Math.abs(xr - target) * 2 + (x.kind !== old.kind ? 1 : 0) + (x.props.tag !== old.props.tag ? 5 : 0) + ((x.props.text || '') !== (old.props.text || '') ? 1 : 0);
            if (d < best && Math.abs(xr - target) <= 3) { best = d; match = x.id; }
          });
        }
        selected = match;
      }
      set({ analyses: { ...get().analyses, [f.path]: r }, fresh, ...(selected !== get().selected ? { selected } : {}) });
    } catch (e) { get().log_('error', String(e)); }
    set({ analyzing: false });
  },

  addFile(f, opts = {}) {
    const cur = get().project; if (!cur) return;
    if (cur.files.some((x) => x.path === f.path)) { get().setCode(f.path, f.content); return; }
    const activate = opts.activate !== false;
    set({ project: { ...cur, files: [...cur.files, f], activeFile: activate ? f.path : cur.activeFile, openFiles: [...new Set([...cur.openFiles, f.path])], mode: 'code' } });
    setTimeout(() => get().analyzeNow(f.path), 0);
    scheduleSave();
  },
  removeFile(path) {
    const cur = get().project; if (!cur) return;
    const files = cur.files.filter((f) => f.path !== path);
    const an = { ...get().analyses }; delete an[path];
    set({ analyses: an, project: { ...cur, files, openFiles: cur.openFiles.filter((p) => p !== path), activeFile: cur.activeFile === path ? files[0]?.path || '' : cur.activeFile } });
    scheduleSave();
  },
  setActiveFile(path) {
    const cur = get().project; if (!cur) return;
    set({ project: { ...cur, activeFile: path, openFiles: [...new Set([...cur.openFiles, path])] }, selected: null });
    if (!get().analyses[path]) get().analyzeNow(path);
  },
  setMap(root, history = true) {
    if (history) get().pushHistory();
    const cur = get().project; if (!cur) return;
    set({ project: { ...cur, map: root, updatedAt: Date.now() }, dirty: true });
    scheduleSave();
  },
  select(id, multi = false) {
    if (multi && id) { const m = new Set(get().multi); m.has(id) ? m.delete(id) : m.add(id); set({ multi: [...m], selected: id }); }
    else set({ selected: id, multi: id ? [id] : [] });
  },
  pushHistory() {
    const cur = get().project; if (!cur) return;
    set({ past: [...get().past.slice(-99), { files: cur.files, map: cur.map }], future: [] });
  },
  undo() {
    const { past, project } = get(); if (!past.length || !project) return;
    const prev = past[past.length - 1];
    set({ past: past.slice(0, -1), future: [{ files: project.files, map: project.map }, ...get().future], project: { ...project, files: prev.files, map: prev.map } });
    for (const f of prev.files) get().analyzeNow(f.path);
    scheduleSave();
  },
  redo() {
    const { future, project } = get(); if (!future.length || !project) return;
    const nxt = future[0];
    set({ future: future.slice(1), past: [...get().past, { files: project.files, map: project.map }], project: { ...project, files: nxt.files, map: nxt.map } });
    for (const f of nxt.files) get().analyzeNow(f.path);
    scheduleSave();
  },
  async save(label, auto = false) {
    const p = get().project; if (!p) return;
    await storage.saveProject(p);
    if (label !== undefined || auto) await storage.saveVersion({ id: newId('v'), projectId: p.id, ts: Date.now(), label: label || 'auto', auto, files: p.files, map: p.map });
    set({ dirty: false });
  },
  setPending(p) { set({ pendingPatch: p }); },
  setView(p) { set({ view: { ...get().view, ...p } }); },
  setStyle(id, ui) {
    const p = get().project; if (!p) return;
    if (p.mode === 'design' && p.map) {
      const root = structuredClone(p.map);
      const n = findIn(root, id);
      if (n) { n.ui = { ...(n.ui || {}), ...ui }; get().setMap(root); }
      return;
    }
    get().patchProject({ styles: { ...p.styles, [id]: { ...(p.styles[id] || {}), ...ui } } });
  },
}));

function findIn(r: CNode, id: string): CNode | null { if (r.id === id) return r; for (const c of r.children) { const x = findIn(c, id); if (x) return x; } return null; }
function collectIds(n: CNode, s: Set<string>) { s.add(n.id); n.children.forEach((c) => collectIds(c, s)); }
function collectFresh(n: CNode, old: Set<string>, out: Set<string>) { if (!old.has(n.id)) out.add(n.id); n.children.forEach((c) => collectFresh(c, old, out)); }

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { if (useApp.getState().settings.autosave) useApp.getState().save(); }, 900);
}

export function applyChrome(s: Settings) {
  document.documentElement.classList.toggle('dark', s.theme === 'dark');
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => { m.setAttribute('content', s.theme === 'dark' ? '#0F121B' : '#F5F6FA'); m.removeAttribute('media'); });
  document.documentElement.lang = s.lang;
  document.documentElement.dir = s.lang === 'ar' ? 'rtl' : 'ltr';
  document.documentElement.style.setProperty('--editor-font', s.fontSize + 'px');
}

export async function loadSettings() {
  const s = await storage.get<Settings>('settings');
  const merged = { ...DEFAULT_SETTINGS, ...(s || {}) };
  if (!s && typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches) merged.theme = 'dark';
  useApp.setState({ settings: merged });
  applyChrome(merged);
  const u = await storage.get<{ email: string; token: string }>('user');
  if (u) useApp.setState({ user: u });
}

/** Root shown on the canvas: active file IR (code mode) or the designed map. */
export function currentRoot(s: AppState): CNode | null {
  const p = s.project; if (!p) return null;
  if (p.mode === 'design') return p.map;
  const a = s.analyses[p.activeFile];
  if (!a) return null;
  if (a.language !== 'html') return a.root;
  return webRoot(a, s.analyses, s.settings.webView || 'source');
}

// a web page's map joins the analyses of the page and of the files it loads: built again only when one of them changes
const sourcePaths = new WeakMap<FileAnalysis, string[]>();
let webCache: { key: unknown[]; root: CNode } | null = null;
function webRoot(page: FileAnalysis, analyses: Record<string, FileAnalysis>, view: WebView): CNode {
  let paths = sourcePaths.get(page);
  if (!paths) { paths = pageSources(page, () => true).filter((x) => x.path).map((x) => x.path!); sourcePaths.set(page, paths); }
  const key: unknown[] = [page, view, ...paths.map((x) => analyses[x])];
  if (webCache && webCache.key.length === key.length && webCache.key.every((k, i) => k === key[i])) return webCache.root;
  const files = new Map<string, FileAnalysis>();
  for (const x of paths) if (analyses[x]) files.set(x, analyses[x]);
  const root = composeWebRoot(page, files, view);
  webCache = { key, root };
  return root;
}

/** The analysis holding a topic of the map: the active file's, or the file a web page loads that the topic comes from. */
export function analysisOf(s: AppState, node: CNode | null): FileAnalysis | null {
  const p = s.project; if (!p) return null;
  const own = s.analyses[p.activeFile];
  if (!node?.file || node.file === p.activeFile || !s.analyses[node.file]) return own || null;
  return s.analyses[node.file];
}

/**
 * The language of a topic's code on a web page's map: CSS or JavaScript for the code of a <style> / <script>
 * (and, with `inside`, for what is added inside them), the language of a linked file for its topics, the page's otherwise.
 * A view's topic stands for its target.
 */
export function topicLang(s: AppState, id: string, inside = false): string | undefined {
  const p = s.project; if (!p) return undefined;
  if (p.mode === 'design') return p.targetLang;
  const own = s.analyses[p.activeFile];
  if (!own || own.language !== 'html') return own?.language || langFromFilename(p.activeFile)?.id;
  const root = currentRoot(s);
  if (/::view:css$/.test(id)) return 'css';
  if (/::view:js$/.test(id)) return 'javascript';
  let n = root ? findNode(root, id) : null;
  if (n?.props.virtual && n.props.target && root) n = findNode(root, n.props.target);
  if (!n) return own.language;
  if (n.file && n.file !== p.activeFile && s.analyses[n.file]) return s.analyses[n.file].language;
  if (n.props.embed) return inside ? n.props.embed.lang : 'html';
  let lang: string | undefined;
  walk(own.root, (h) => { if (lang) return false; if (h.props.embed && n!.id.startsWith(h.id + '/')) lang = h.props.embed.lang; });
  return lang || 'html';
}

export function langOfPath(path: string) { return langFromFilename(path)?.id || 'text'; }
