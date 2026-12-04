/**
 * One page with everything connected to it: its element tree, its styles (wherever they are written) and its
 * scripts. The questions the inspectors ask — what styles this element, what uses this class, what happens when
 * this button is clicked — are answered here, each answer marked `confirmed` (read directly from the code) or
 * `inferred` (it depends on what happens while the page runs, or on code built at run time).
 */
import { parseHtml, type Dom, type El } from './dom';
import { styleModel, resolvePath, cascade, type StyleModel, type Rule, type ProjFile, type Cascade } from './css';
import { jsModel, type JsModel, type Lookup, type Listener, type ClassChange, type Fn, type InlineHandler, type StyleChange } from './js';
import { bestMatch, matchList, mentions, parseSelectorList, select, type Match } from './selector';

export type Certainty = 'confirmed' | 'inferred';
export interface WebModel { page: ProjFile; dom: Dom; css: StyleModel; js: JsModel; files: ProjFile[] }

const cache = new WeakMap<object, Map<string, WebModel>>();
/** The model of a page (cached for the same list of files). */
export function webModel(files: ProjFile[], pagePath: string): WebModel | null {
  let byPage = cache.get(files);
  const hit = byPage?.get(pagePath);
  if (hit) return hit;
  const page = files.find((f) => f.path === pagePath);
  if (!page) return null;
  const dom = parseHtml(page.content);
  const m: WebModel = { page, dom, css: styleModel(dom, page.path, files), js: jsModel(dom, page.path, files, resolvePath), files };
  if (!byPage) { byPage = new Map(); cache.set(files, byPage); }
  byPage.set(pagePath, m);
  return m;
}

/** How a lookup relates to an element. */
export function lookupMatch(lk: Lookup, el: El, m: WebModel): { match: Match; certainty: Certainty } | null {
  if (!lk.selector) return null;
  const r = matchList(parseSelectorList(lk.selector), el, m.dom);
  if (r === 'no') return null;
  return { match: r, certainty: lk.global && r === 'yes' ? 'confirmed' : 'inferred' };
}

/** Classes JavaScript may add to elements (so rules for them apply only after it runs). */
export function dynamicClasses(m: WebModel, el: El): { cls: string; change: ClassChange; certainty: Certainty }[] {
  const out: { cls: string; change: ClassChange; certainty: Certainty }[] = [];
  for (const c of m.js.classChanges) {
    if (!['add', 'toggle', 'set'].includes(c.op)) continue;
    const t = targetOf(c.target, el, m);
    if (!t) continue;
    for (const cls of c.classes) if (!el.classes.includes(cls)) out.push({ cls, change: c, certainty: t });
  }
  return out;
}

/** Does a class change / style change / listener target this element? */
function targetOf(t: { lookup?: Lookup; name: string; self?: Listener[]; global?: string }, el: El, m: WebModel): Certainty | null {
  if (t.lookup) { const r = lookupMatch(t.lookup, el, m); return r ? r.certainty : null; }
  // made to the element an event happened on: known only when that event happens
  if (t.self?.some((l) => listenerTargets(l, el, m))) return 'inferred';
  return null;
}
function listenerTargets(l: Listener, el: El, m: WebModel): Certainty | null {
  if (l.target.lookup) { const r = lookupMatch(l.target.lookup, el, m); if (r) return r.certainty; }
  if (l.delegate?.some((s) => select(m.dom, s).some((x) => x.el === el))) return 'inferred';
  return null;
}

export interface ElementJs {
  lookups: { lk: Lookup; certainty: Certainty }[];
  listeners: { l: Listener; certainty: Certainty; delegated: boolean; fns: Fn[] }[];
  inline: (InlineHandler & { fns: Fn[] })[];
  classChanges: { c: ClassChange; certainty: Certainty }[];
  styleChanges: { c: StyleChange; certainty: Certainty }[];
  /** functions involved: handlers and what they call */
  functions: Fn[];
}

/** Functions a handler / function uses, following calls (to a few levels). */
export function functionsUsed(m: WebModel, start: { names?: string[]; listener?: Listener }, depth = 4): Fn[] {
  const byName = new Map(m.js.functions.map((f) => [f.name, f] as const));
  const out: Fn[] = [];
  const seen = new Set<string>();
  const visit = (name: string, d: number) => {
    if (seen.has(name) || d < 0) return;
    const f = byName.get(name); if (!f) return;
    seen.add(name); out.push(f);
    for (const c of m.js.calls) if (c.inFn === name) visit(c.name, d - 1);
  };
  for (const n of start.names || []) visit(n, depth);
  if (start.listener) {
    if (start.listener.handler?.kind === 'name' && start.listener.handler.name) visit(start.listener.handler.name, depth);
    for (const c of m.js.calls) if (c.inListener === start.listener) visit(c.name, depth - 1);
  }
  return out;
}

/** Everything the page's JavaScript does with one element. */
export function elementJs(m: WebModel, el: El): ElementJs {
  const lookups = m.js.lookups.map((lk) => ({ lk, r: lookupMatch(lk, el, m) })).filter((x) => x.r).map((x) => ({ lk: x.lk, certainty: x.r!.certainty }));
  const listeners = m.js.listeners.map((l) => ({ l, c: listenerTargets(l, el, m) })).filter((x) => x.c)
    .map((x) => ({ l: x.l, certainty: x.c!, delegated: !x.l.target.lookup || !lookupMatch(x.l.target.lookup, el, m), fns: functionsUsed(m, { listener: x.l }) }));
  const inline = m.js.inline.filter((h) => h.el === el).map((h) => ({ ...h, fns: functionsUsed(m, { names: h.calls }) }));
  const classChanges = m.js.classChanges.filter((c) => c.op !== 'contains').map((c) => ({ c, t: targetOf(c.target, el, m) })).filter((x) => x.t).map((x) => ({ c: x.c, certainty: x.t! }));
  const styleChanges = m.js.styleChanges.map((c) => ({ c, t: targetOf(c.target, el, m) })).filter((x) => x.t).map((x) => ({ c: x.c, certainty: x.t! }));
  const fns = new Map<string, Fn>();
  for (const x of listeners) for (const f of x.fns) fns.set(f.name, f);
  for (const x of inline) for (const f of x.fns) fns.set(f.name, f);
  return { lookups, listeners, inline, classChanges, styleChanges, functions: [...fns.values()] };
}

// ---------------------------------------------------------------- class and id inspectors

export interface RuleUse { rule: Rule; role: 'subject' | 'context'; elements: El[] }
export interface Inspection {
  kind: 'class' | 'id';
  name: string;
  /** elements that have it in the HTML */
  elements: El[];
  /** elements JavaScript gives it while the page runs */
  dynamic: { el: El; change: ClassChange }[];
  rules: RuleUse[];
  lookups: { lk: Lookup; certainty: Certainty; elements: El[] }[];
  listeners: { l: Listener; certainty: Certainty; fns: Fn[] }[];
  classChanges: ClassChange[];
  inline: (InlineHandler & { fns: Fn[] })[];
  functions: Fn[];
  events: string[];
  /** other HTML that points at an id: <label for>, href="#id", aria-*, form= */
  htmlRefs: { el: El; attr: string }[];
  /** problems: an id used twice, a class with no element, a rule with no element */
  warnings: string[];
}

const lookupMentions = (lk: Lookup, kind: 'class' | 'id', name: string): boolean =>
  !!lk.selector && !!mentions(lk.selector, kind, name) || (!lk.selector && new RegExp(`(^|[^\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\w-]|$)`).test(lk.raw));

/** Everything connected to one class or id of the page. */
export function inspect(m: WebModel, kind: 'class' | 'id', name: string): Inspection {
  const elements = m.dom.all.filter((e) => (kind === 'class' ? e.classes.includes(name) : e.id === name));
  const dynamic: Inspection['dynamic'] = [];
  if (kind === 'class') for (const el of m.dom.all) for (const d of dynamicClasses(m, el)) if (d.cls === name && !el.classes.includes(name)) dynamic.push({ el, change: d.change });
  const rules: RuleUse[] = [];
  for (const r of m.css.rules) {
    const role = mentions(r.selector, kind, name);
    if (role) rules.push({ rule: r, role, elements: m.dom.all.filter((e) => !!bestMatch(r.selector, e, m.dom)) });
  }
  const lookups = m.js.lookups.filter((lk) => lookupMentions(lk, kind, name) || (kind === 'class' && lk.method === 'getElementsByClassName' && lk.selector?.includes('.' + name)))
    .map((lk) => { const els = lk.selector ? select(m.dom, lk.selector).map((x) => x.el) : []; return { lk, certainty: (lk.selector && lk.global ? 'confirmed' : 'inferred') as Certainty, elements: els }; });
  const listeners = m.js.listeners.filter((l) => (l.target.lookup && lookups.some((x) => x.lk === l.target.lookup)) || l.delegate?.some((s) => !!mentions(s, kind, name)))
    .map((l) => ({ l, certainty: (l.target.lookup && lookups.find((x) => x.lk === l.target.lookup)?.certainty === 'confirmed' && !l.delegate ? 'confirmed' : 'inferred') as Certainty, fns: functionsUsed(m, { listener: l }) }));
  const classChanges = kind === 'class' ? m.js.classChanges.filter((c) => c.classes.includes(name)) : m.js.classChanges.filter((c) => c.target.lookup && lookups.some((x) => x.lk === c.target.lookup));
  const inline = m.js.inline.filter((h) => elements.includes(h.el)).map((h) => ({ ...h, fns: functionsUsed(m, { names: h.calls }) }));
  const fns = new Map<string, Fn>();
  for (const x of listeners) for (const f of x.fns) fns.set(f.name, f);
  for (const x of inline) for (const f of x.fns) fns.set(f.name, f);
  const events = [...new Set([...listeners.map((x) => x.l.event), ...inline.map((x) => x.event)])];
  const htmlRefs: Inspection['htmlRefs'] = [];
  if (kind === 'id') for (const el of m.dom.all) for (const a of el.attrs) {
    const n = a.name.toLowerCase(), v = a.value || '';
    if ((n === 'for' || n === 'form' || n === 'list') && v === name) htmlRefs.push({ el, attr: `${n}="${v}"` });
    else if ((n === 'href' || n === 'action') && v === '#' + name) htmlRefs.push({ el, attr: `${n}="${v}"` });
    else if (/^aria-(labelledby|describedby|controls|owns|activedescendant)$/.test(n) && v.split(/\s+/).includes(name)) htmlRefs.push({ el, attr: `${n}="${v}"` });
  }
  const warnings: string[] = [];
  if (kind === 'id' && elements.length > 1) warnings.push(`The id "${name}" is used by ${elements.length} elements: an id must be unique, so scripts find only the first one.`);
  if (!elements.length && !dynamic.length) warnings.push(kind === 'class' ? `No element has the class "${name}".` : `No element has the id "${name}".`);
  for (const r of rules) if (r.role === 'subject' && !r.elements.length && elements.length) warnings.push(`"${r.rule.selector}" (${r.rule.source.path}) applies to no element right now.`);
  return { kind, name, elements, dynamic, rules, lookups, listeners, classChanges, inline, functions: [...fns.values()], events, htmlRefs, warnings };
}

/** The styles of an element, with the rules JavaScript may make apply (after adding a class). */
export function elementStyle(m: WebModel, el: El): Cascade & { dynamic: { rule: Rule; cls: string; change: ClassChange }[] } {
  const c = cascade(el, m.dom, m.css);
  const dyn = dynamicClasses(m, el);
  const dynamic: { rule: Rule; cls: string; change: ClassChange }[] = [];
  if (dyn.length) {
    // the element as it is after the class is added: rules that match only then
    for (const d of dyn) {
      const ghost: El = { ...el, classes: [...el.classes, d.cls] };
      for (const r of m.css.rules) {
        if (!mentions(r.selector, 'class', d.cls)) continue;
        if (bestMatch(r.selector, el, m.dom)) continue;
        const swap = (e: El) => (e === el ? ghost : e);
        const fake: Dom = { ...m.dom, all: m.dom.all.map(swap) };
        // the ghost keeps the element's place: parent and siblings point at the real element
        if (ghost.parent) ghost.parent = { ...ghost.parent, children: ghost.parent.children.map(swap) };
        if (bestMatch(r.selector, ghost, fake) && !dynamic.some((x) => x.rule === r)) dynamic.push({ rule: r, cls: d.cls, change: d.change });
      }
    }
  }
  return { ...c, dynamic };
}

/** Counts for the map's relationship layer: rules and scripts connected to each element (by its start offset). */
export function linkCounts(m: WebModel): Map<number, { css: number; js: number }> {
  const out = new Map<number, { css: number; js: number }>();
  for (const el of m.dom.all) {
    if (['html', 'head', 'meta', 'link', 'script', 'style', 'title', 'base'].includes(el.tag)) continue;
    const css = m.css.rules.filter((r) => { const b = bestMatch(r.selector, el, m.dom); return !!b && !b.pseudoEl && !/^(html|body|\*|:root)$/i.test(r.selector.trim()); }).length + (m.css.inline.has(el) ? 1 : 0);
    const j = elementJs(m, el);
    const js = j.listeners.length + j.inline.length + j.classChanges.length + j.styleChanges.length;
    if (css || js) out.set(el.start, { css, js });
  }
  return out;
}
