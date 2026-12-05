/**
 * One web page seen three ways, without copying or merging any code:
 * - source: the page as written, its <style>/<script> code under those elements, and the files it links;
 * - language: every piece of HTML, CSS and JavaScript grouped by language, wherever it is written;
 * - relations: the language view, plus the classes and ids of the page, with arrows between elements, classes,
 *   CSS rules, event handlers and functions.
 * The topics are the real ones of each file's analysis (same ids, same ranges), so selecting and editing them
 * works as everywhere else; topics made only by a view are marked `virtual` (with `target`, the real topic they stand for).
 */
import type { CNode, FileAnalysis } from './types';
import { walk } from './types';
import { parseAttrs } from './htmlAttrs';
import { resolvePath } from './web/css';
import { webModel, inspect, type WebModel } from './web/model';

export type WebView = 'source' | 'language' | 'relations';
export interface ViewRelation { id: string; from: string; to: string; label?: string }

const attrOf = (n: CNode, name: string) => parseAttrs(n.props.attrs).find((a) => a.name.toLowerCase() === name)?.value ?? undefined;

/** The project files a page loads, in the order it loads them: stylesheets (<link>) and scripts (<script src>). */
export function pageSources(page: FileAnalysis, exists: (path: string) => boolean): { kind: 'css' | 'js'; path?: string; host?: CNode; el: CNode }[] {
  const out: { kind: 'css' | 'js'; path?: string; host?: CNode; el: CNode }[] = [];
  walk(page.root, (n) => {
    if (n.kind !== 'element') return;
    const tag = (n.props.tag || '').toLowerCase();
    if (tag === 'link' && /(^|\s)stylesheet(\s|$)/i.test(attrOf(n, 'rel') || '')) {
      const href = attrOf(n, 'href'); const p = href && resolvePath(page.file, href);
      if (p && exists(p)) out.push({ kind: 'css', path: p, el: n });
    } else if (tag === 'script' && attrOf(n, 'src') !== undefined) {
      const p = resolvePath(page.file, attrOf(n, 'src') || '');
      if (p && exists(p)) out.push({ kind: 'js', path: p, el: n });
    } else if (n.props.embed) out.push({ kind: n.props.embed.lang === 'css' ? 'css' : 'js', host: n, el: n });
  });
  return out;
}

const virtual = (id: string, label: string, kind: CNode['kind'], children: CNode[], file: string, target?: string, extra: Partial<CNode['props']> = {}): CNode =>
  ({ id, kind, name: label, label, props: { virtual: true, ...(target ? { target } : {}), ...extra }, children, file, origin: 'map' });

/** A file's topic, shown inside the page's map (its code stays in its own file). */
const fileBranch = (a: FileAnalysis): CNode => ({ ...a.root, label: a.root.name, props: { ...a.root.props } });

/** The page's HTML without the code of its <style>/<script> (that code is shown with its language). */
function htmlOnly(n: CNode): CNode {
  if (n.props.embed) return { ...n, children: [] };
  let changed = false;
  const kids = n.children.map((c) => { const x = htmlOnly(c); if (x !== c) changed = true; return x; });
  return changed ? { ...n, children: kids } : n;
}

/** Build the root shown on the map for a page, in one of the three views. */
export function composeWebRoot(page: FileAnalysis, files: Map<string, FileAnalysis>, view: WebView): CNode {
  const root = page.root;
  const srcs = pageSources(page, (p) => files.has(p));
  const seen = new Set<string>();
  const external = srcs.filter((s) => s.path && !seen.has(s.path) && seen.add(s.path)).map((s) => files.get(s.path!)!);
  if (view === 'source') return { ...root, children: [...root.children, ...external.map(fileBranch)] };

  const P = page.file;
  const id = (k: string) => `${P}::view:${k}`;
  const lineOf = (n: CNode) => (n.ranges?.node ? n.ranges.node.start.row + 1 : 0);
  const groupFor = (kind: 'css' | 'js') => {
    const kids: CNode[] = [];
    const done = new Set<string>();
    for (const s of srcs.filter((x) => x.kind === kind)) {
      if (s.path) { if (!done.has(s.path)) { done.add(s.path); kids.push(fileBranch(files.get(s.path)!)); } continue; }
      const h = s.host!;
      kids.push(virtual(id('src:' + h.id), `<${h.props.tag}> · ${P}:${lineOf(h)}`, 'file', h.children, P, h.id));
    }
    // code written in attributes: style="" and on…="" (edited in the element's card)
    const inl: CNode[] = [];
    walk(root, (n) => {
      if (n.kind !== 'element') return;
      for (const a of parseAttrs(n.props.attrs)) {
        const name = a.name.toLowerCase();
        if (kind === 'css' ? name !== 'style' : !/^on[a-z]+$/.test(name)) continue;
        if (!a.value?.trim()) continue;
        const tag = (n.name || n.props.tag || 'element');
        inl.push(virtual(id(`inline:${name}:${n.id}`), `<${tag}> ${name}="${a.value.length > 48 ? a.value.slice(0, 47) + '…' : a.value}"`, kind === 'css' ? 'rule' : 'call', [], P, n.id));
      }
    });
    if (inl.length) kids.push(virtual(id(`inline:${kind}`), kind === 'css' ? 'style="" attributes' : 'on…="" attributes', 'module', inl, P));
    return kids;
  };
  const html = virtual(id('html'), 'HTML', 'module', root.children.map(htmlOnly), P);
  const css = groupFor('css'), js = groupFor('js');
  const groups = [html];
  if (css.length) groups.push(virtual(id('css'), 'CSS', 'module', css, P));
  if (js.length) groups.push(virtual(id('js'), 'JavaScript', 'module', js, P));
  if (view === 'relations') {
    const sels: CNode[] = [];
    const names = new Set<string>();
    walk(root, (n) => {
      if (n.kind !== 'element') return;
      const idv = attrOf(n, 'id')?.trim();
      if (idv) names.add('#' + idv);
      for (const c of (attrOf(n, 'class') || '').split(/\s+/).filter(Boolean)) names.add('.' + c);
    });
    for (const s of [...names].sort((a, b) => (a[0] === b[0] ? a.localeCompare(b) : a[0] === '#' ? -1 : 1))) sels.push(virtual(id('sel:' + s), s, 'module', [], P, undefined, { selector: s }));
    if (sels.length) groups.push(virtual(id('sels'), 'Classes and ids', 'module', sels, P));
  }
  return { ...root, children: groups };
}

// ---------------------------------------------------------------- relations

/** The deepest topic of a file whose code holds [start, end). */
function topicIndex(root: CNode) {
  const byFile = new Map<string, CNode[]>();
  walk(root, (n) => {
    if (n.props.virtual || !n.ranges?.node || !n.file || n.props.inline) return;
    const l = byFile.get(n.file) || []; l.push(n); byFile.set(n.file, l);
  });
  return (file: string, start: number, end = start): CNode | null => {
    let best: CNode | null = null;
    for (const n of byFile.get(file) || []) {
      const r = n.ranges!.node!;
      if (r.start.index <= start && end <= r.end.index && n.kind !== 'file' && (!best || r.end.index - r.start.index <= best.ranges!.node!.end.index - best.ranges!.node!.start.index)) best = n;
    }
    return best;
  };
}

/**
 * Arrows of the relations view: element → its classes and id; class/id → the CSS rules styling it and the
 * JavaScript using it (labelled with the event); element → the function its on…="" calls; function → the
 * functions it calls; a rule using var(--x) → the rule declaring it.
 */
export function webRelations(root: CNode, analyses: FileAnalysis[], m: WebModel | null, limit = 160): ViewRelation[] {
  if (!m) return [];
  const P = m.page.path;
  const at = topicIndex(root);
  const out: ViewRelation[] = [];
  const keys = new Set<string>();
  const add = (from: string | undefined, to: string | undefined, label: string) => {
    if (!from || !to || from === to || out.length >= limit) return;
    const k = from + '>' + to + ':' + label;
    if (keys.has(k)) return;
    keys.add(k);
    out.push({ id: 'wr:' + out.length, from, to, label });
  };
  const elId = new Map<number, string>();
  walk(root, (n) => { if (n.kind === 'element' && n.file === P && n.ranges?.node && !n.props.virtual) elId.set(n.ranges.node.start.index, n.id); });
  const selNode = (s: string) => `${P}::view:sel:${s}`;
  const names = new Set<string>();
  for (const el of m.dom.all) {
    const from = elId.get(el.start);
    if (el.id) { add(from, selNode('#' + el.id), 'id'); names.add('#' + el.id); }
    for (const c of el.classes) { add(from, selNode('.' + c), 'class'); names.add('.' + c); }
  }
  for (const s of names) {
    const r = inspect(m, s[0] === '#' ? 'id' : 'class', s.slice(1));
    for (const u of r.rules) if (u.role === 'subject' && u.rule.source.kind !== 'inline') add(selNode(s), at(u.rule.source.path, u.rule.start, u.rule.end)?.id, 'styles');
    for (const l of r.listeners) add(selNode(s), at(l.l.path, l.l.start, l.l.end)?.id, l.l.event);
    for (const x of r.lookups) add(selNode(s), at(x.lk.path, x.lk.start, x.lk.end)?.id, 'finds');
    for (const c of r.classChanges) add(at(c.path, c.start, c.end)?.id, selNode(s), c.op);
  }
  // on…="" → the functions it calls
  const fnTopic = new Map<string, string>();
  for (const f of m.js.functions) { const t = at(f.path, f.start, f.end); if (t && !fnTopic.has(f.name)) fnTopic.set(f.name, t.id); }
  for (const h of m.js.inline) for (const c of h.calls) add(elId.get(h.el.start), fnTopic.get(c), 'on' + h.event);
  // a listener → the function it runs by name
  for (const l of m.js.listeners) if (l.handler?.kind === 'name' && l.handler.name) add(at(l.path, l.start, l.end)?.id, fnTopic.get(l.handler.name), 'runs');
  // calls between functions (from each file's analysis)
  const ids = new Set<string>(); walk(root, (n) => { ids.add(n.id); });
  for (const a of analyses) for (const e of a.edges) if (e.type === 'calls' && ids.has(e.from) && ids.has(e.to)) add(e.from, e.to, 'calls');
  // theme variables: the rule using var(--x) → the rule declaring --x
  const decl = new Map<string, string>();
  for (const r of m.css.rules) for (const d of r.decls) if (d.prop.startsWith('--') && r.source.kind !== 'inline') { const t = at(r.source.path, r.start, r.end); if (t && !decl.has(d.prop)) decl.set(d.prop, t.id); }
  for (const r of m.css.rules) {
    if (r.source.kind === 'inline') continue;
    for (const d of r.decls) for (const v of d.value.matchAll(/var\(\s*(--[\w-]+)/g)) add(at(r.source.path, r.start, r.end)?.id, decl.get(v[1]), v[1]);
  }
  return out;
}

/** The page model for the relations view (the files as they are now). */
export function pageModel(files: { path: string; content: string; lang: string }[], page: string): WebModel | null {
  return webModel(files, page);
}
