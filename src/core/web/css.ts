/**
 * The styles of a page wherever they are written — linked stylesheets, `<style>` blocks and `style=""`
 * attributes — with exact offsets, so every edit is made where the code already is, changing only what changes.
 * Also the cascade for one element: the declarations that apply, the ones overridden (and by what), the ones
 * inherited from ancestors, and the CSS variables they use.
 */
import { attr, type Dom, type El } from './dom';
import { bestMatch, cmpSpec, statesOf, type Match, type Spec } from './selector';

export type Where = 'external' | 'internal' | 'inline';
export interface StyleSource {
  kind: Where;
  /** the file the CSS text is in (the page itself for <style> and style="") */
  path: string;
  /** where the CSS text is in that file */
  start: number; end: number;
  /** the element a style="" belongs to, or the <style>/<link> element */
  el?: El;
  /** media query of the <link> or <style> element */
  media?: string;
  /** position among the page's style sources (later wins) */
  order: number;
}
export interface DeclSpan { prop: string; value: string; important: boolean; start: number; end: number; valueStart: number; valueEnd: number }
export interface Rule {
  selector: string;
  /** absolute offsets in the source file */
  start: number; end: number; bodyStart: number; bodyEnd: number;
  decls: DeclSpan[];
  media?: string;
  source: StyleSource;
  /** position in the cascade (source order) */
  order: number;
  /** written inside another rule (CSS nesting): `selector` is the full selector it stands for */
  nested?: boolean;
}

// ---------------------------------------------------------------- reading CSS text

function skipComment(css: string, i: number): number { const e = css.indexOf('*/', i + 2); return e < 0 ? css.length : e + 2; }

/** Declarations of a rule body with their offsets (`;` inside strings, url() and comments do not split). */
export function declSpans(text: string, from: number, to: number): DeclSpan[] {
  const out: DeclSpan[] = [];
  let i = from, st = from, depth = 0, q = '';
  const flush = (e: number) => {
    const raw = text.slice(st, e);
    const lead = raw.length - raw.replace(/^(\s|\/\*[\s\S]*?\*\/)+/, '').length;
    const s0 = st + lead;
    const body = text.slice(s0, e);
    const colon = body.indexOf(':');
    if (colon > 0 && body.trim()) {
      const prop = body.slice(0, colon).trim();
      let vs = s0 + colon + 1;
      while (vs < e && /\s/.test(text[vs])) vs++;
      let ve = e;
      while (ve > vs && /\s/.test(text[ve - 1])) ve--;
      // a comment at the end of a value is not part of it
      let value = text.slice(vs, ve);
      const cm = /\s*\/\*[\s\S]*?\*\/\s*$/.exec(value); if (cm) { value = value.slice(0, cm.index); ve = vs + value.length; }
      const imp = /\s*!\s*important\s*$/i.exec(value);
      if (/^[-\w]+$/.test(prop)) out.push({ prop, value: imp ? value.slice(0, imp.index) : value, important: !!imp, start: s0, end: e < to && text[e] === ';' ? e + 1 : e, valueStart: vs, valueEnd: imp ? vs + imp.index : ve });
    }
  };
  for (; i < to; i++) {
    const c = text[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = ''; continue; }
    if (text.startsWith('/*', i)) { i = skipComment(text, i) - 1; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (c === ';' && depth === 0) { flush(i); st = i + 1; }
    else if (c === '{') {
      // a nested rule (`.child { … }`, `&:hover { … }`, `@media … { … }`): its declarations are not this rule's
      let d = 1, j = i + 1, qq = '';
      while (j < to && d) {
        const x = text[j];
        if (qq) { if (x === '\\') j++; else if (x === qq) qq = ''; j++; continue; }
        if (text.startsWith('/*', j)) { j = skipComment(text, j); continue; }
        if (x === '"' || x === "'") qq = x; else if (x === '{') d++; else if (x === '}') d--;
        j++;
      }
      i = j - 1; st = j;
    } else if (c === '}') st = i + 1;
  }
  flush(to);
  return out;
}

/** Rules of a piece of CSS inside `text` (from..to), including those inside @media / @supports / @layer. */
/** The selector of a nested rule: `&` stands for the parent, otherwise it is a descendant of it. */
export function nestSelector(parent: string, inner: string): string {
  const p = parent.includes(',') ? `:is(${parent})` : parent;
  return inner.split(',').map((x) => x.trim()).filter(Boolean).map((x) => (x.includes('&') ? x.replace(/&/g, p) : `${p} ${x}`)).join(', ');
}

export function readRules(text: string, from: number, to: number, source: StyleSource, media?: string, out: Rule[] = [], parent?: string): Rule[] {
  let i = from, preStart = from;
  while (i < to) {
    if (text.startsWith('/*', i)) { i = skipComment(text, i); if (!text.slice(preStart, i).replace(/\/\*[\s\S]*?\*\//g, '').trim()) preStart = i; continue; }
    const ch = text[i];
    if (ch === '"' || ch === "'") { const e = text.indexOf(ch, i + 1); i = e < 0 || e > to ? to : e + 1; continue; }
    if (ch === ';' || ch === '}') { preStart = i + 1; i++; continue; }
    if (ch === '{') {
      let depth = 1, j = i + 1, q = '';
      while (j < to && depth) {
        const c = text[j];
        if (q) { if (c === '\\') j++; else if (c === q) q = ''; j++; continue; }
        if (text.startsWith('/*', j)) { j = skipComment(text, j); continue; }
        if (c === '"' || c === "'") q = c; else if (c === '{') depth++; else if (c === '}') depth--;
        j++;
      }
      const rawPre = text.slice(preStart, i);
      const prelude = rawPre.replace(/\/\*[\s\S]*?\*\//g, '').trim();
      const lead = preStart + (rawPre.length - rawPre.replace(/^(\s|\/\*[\s\S]*?\*\/)+/, '').length);
      const bodyEnd = depth ? j : j - 1;
      if (/^@(media|supports|layer|container|document)\b/i.test(prelude)) {
        const inner = /^@layer\b/i.test(prelude) ? media : [media, prelude].filter(Boolean).join(' and ');
        // nested in a rule: its own declarations belong to the parent selector, in that condition
        if (parent) { const ds = declSpans(text, i + 1, bodyEnd); if (ds.length) out.push({ selector: parent, start: lead, end: j, bodyStart: i + 1, bodyEnd, decls: ds, media: inner, source, order: 0, nested: true }); }
        readRules(text, i + 1, bodyEnd, source, inner, out, parent);
      } else if (prelude && !prelude.startsWith('@')) {
        const own = prelude.replace(/\s+/g, ' ');
        const selector = parent ? nestSelector(parent, own) : own;
        out.push({ selector, start: lead, end: j, bodyStart: i + 1, bodyEnd, decls: declSpans(text, i + 1, bodyEnd), media, source, order: 0, ...(parent ? { nested: true } : {}) });
        // CSS nesting: rules written inside this one
        if (text.slice(i + 1, bodyEnd).includes('{')) readRules(text, i + 1, bodyEnd, source, media, out, selector);
      }
      i = j; preStart = j;
      continue;
    }
    i++;
  }
  return out;
}

/** Structural problems of a stylesheet (unbalanced braces, unclosed comments or strings): edits must not add any. */
export function cssProblems(text: string, from = 0, to = text.length): number {
  let depth = 0, n = 0, q = '';
  for (let i = from; i < to; i++) {
    const c = text[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = ''; else if (c === '\n') { q = ''; n++; } continue; }
    if (text.startsWith('/*', i)) { const e = text.indexOf('*/', i + 2); if (e < 0 || e >= to) { n++; break; } i = e + 1; continue; }
    if (c === '"' || c === "'") q = c; else if (c === '{') depth++; else if (c === '}') { if (depth) depth--; else n++; }
  }
  return n + depth + (q ? 1 : 0);
}

// ---------------------------------------------------------------- the page's style sources

export interface ProjFile { path: string; content: string; lang?: string }
const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');
/** project path of a file referenced from the page (relative to it) */
export function resolvePath(page: string, href0: string): string {
  if (/^([a-z][\w+.-]*:|\/\/)/i.test(href0)) return href0;
  // `style.css?v=2`, `app.js#x`: the file is style.css / app.js
  const href = href0.replace(/[?#].*$/, '');
  const parts = (href.startsWith('/') ? href.slice(1) : dirOf(page) + href.replace(/^\.\//, '')).split('/');
  const out: string[] = [];
  for (const p of parts) { if (p === '..') out.pop(); else if (p !== '.' && p !== '') out.push(p); }
  return out.join('/');
}
const baseName = (p: string) => p.split('/').pop() || p;
export function findFile(files: ProjFile[], path: string): ProjFile | undefined {
  return files.find((f) => f.path === path) || files.find((f) => baseName(f.path) === baseName(path) && dirOf(path) === '');
}

export interface StyleModel { sources: StyleSource[]; rules: Rule[]; inline: Map<El, Rule>; missing: string[] }

/** Every place the page's CSS comes from, in the order the browser reads them. */
export function styleModel(dom: Dom, pagePath: string, files: ProjFile[]): StyleModel {
  const sources: StyleSource[] = [];
  const rules: Rule[] = [];
  const inline = new Map<El, Rule>();
  const missing: string[] = [];
  let order = 0, ruleOrder = 0;
  const take = (rs: Rule[]) => { for (const r of rs) { r.order = ruleOrder++; rules.push(r); } };
  // a stylesheet: the files it @imports come first (in their order), then its own rules
  const reading = new Set<string>();
  const readSheet = (path: string, text: string, from: number, to: number, el: El, media: string | undefined, kind: 'external' | 'internal') => {
    if (kind === 'external') { if (reading.has(path)) return; reading.add(path); }
    for (const im of imports(text, from, to)) {
      const ip = resolvePath(kind === 'external' ? path : pagePath, im.href);
      const f = findFile(files, ip);
      if (!f) { if (!/^([a-z][\w+.-]*:|\/\/)/i.test(im.href)) missing.push(im.href); continue; }
      readSheet(f.path, f.content, 0, f.content.length, el, [media, im.media].filter(Boolean).join(' and ') || undefined, 'external');
    }
    const src: StyleSource = { kind, path, start: from, end: to, el, media, order: order++ };
    sources.push(src);
    take(readRules(text, from, to, src, media));
    if (kind === 'external') reading.delete(path);
  };
  for (const el of dom.all) {
    if (el.tag === 'link' && /(^|\s)stylesheet(\s|$)/i.test(attr(el, 'rel') || '')) {
      const href = attr(el, 'href');
      if (!href) continue;
      const path = resolvePath(pagePath, href);
      const f = findFile(files, path);
      if (!f) { if (!/^([a-z][\w+.-]*:|\/\/)/i.test(href)) missing.push(href); continue; }
      readSheet(f.path, f.content, 0, f.content.length, el, attr(el, 'media') || undefined, 'external');
    } else if (el.tag === 'style') {
      readSheet(pagePath, dom.text, el.innerStart, el.innerEnd, el, attr(el, 'media') || undefined, 'internal');
    }
  }
  // style="" comes after every stylesheet in the cascade (and beats them by specificity)
  for (const el of dom.all) {
    const a = el.attrs.find((x) => x.name.toLowerCase() === 'style');
    if (!a || a.value == null) continue;
    const at = valueRange(dom.text, el, 'style');
    if (!at) continue;
    const src: StyleSource = { kind: 'inline', path: pagePath, start: at[0], end: at[1], el, order: order++ };
    sources.push(src);
    const r: Rule = { selector: 'style=""', start: at[0], end: at[1], bodyStart: at[0], bodyEnd: at[1], decls: declSpans(dom.text, at[0], at[1]), source: src, order: ruleOrder++ };
    inline.set(el, r);
  }
  return { sources, rules, inline, missing };
}

/** `@import "x.css";` / `@import url(x.css) screen;` at the top of a stylesheet. */
export function imports(text: string, from = 0, to = text.length): { href: string; media?: string }[] {
  const out: { href: string; media?: string }[] = [];
  const re = /@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?\s*([^;]*);/gi;
  re.lastIndex = from;
  for (let m: RegExpExecArray | null; (m = re.exec(text)) && m.index < to;) {
    // only before the first rule
    if (text.slice(from, m.index).replace(/\/\*[\s\S]*?\*\//g, '').includes('{')) break;
    out.push({ href: m[1], media: m[2].trim() || undefined });
  }
  return out;
}

/** Where an attribute's value is in the page text (inside its quotes). */
export function valueRange(text: string, el: El, name: string): [number, number] | null {
  const open = text.slice(el.attrStart, el.attrEnd);
  const re = new RegExp(`(^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s"'=<>\`]+))`, 'i');
  const m = re.exec(open);
  if (!m) return null;
  const valStart = el.attrStart + m.index + m[0].length - m[2].length + (m[2][0] === '"' || m[2][0] === "'" ? 1 : 0);
  const len = (m[3] ?? m[4] ?? m[5] ?? '').length;
  return [valStart, valStart + len];
}

// ---------------------------------------------------------------- the cascade

/** Properties a child takes from its parent when it does not set them. */
export const INHERITED = new Set(['color', 'font', 'font-family', 'font-size', 'font-style', 'font-variant', 'font-weight', 'font-stretch', 'line-height', 'letter-spacing', 'word-spacing', 'text-align', 'text-indent', 'text-transform', 'text-shadow', 'white-space', 'direction', 'visibility', 'cursor', 'list-style', 'list-style-type', 'list-style-position', 'list-style-image', 'quotes', 'caret-color', 'accent-color', 'color-scheme', 'tab-size', 'hyphens', 'word-break', 'overflow-wrap', 'writing-mode', 'border-collapse', 'border-spacing', 'empty-cells', 'caption-side', 'orphans', 'widows', 'text-rendering', '-webkit-font-smoothing']);

const SIDES = ['top', 'right', 'bottom', 'left'];
const SHORTHANDS: Record<string, string[]> = {
  margin: SIDES.map((s) => 'margin-' + s), padding: SIDES.map((s) => 'padding-' + s), inset: SIDES,
  border: [...SIDES.flatMap((s) => ['width', 'style', 'color'].map((k) => `border-${s}-${k}`))],
  'border-width': SIDES.map((s) => `border-${s}-width`), 'border-style': SIDES.map((s) => `border-${s}-style`), 'border-color': SIDES.map((s) => `border-${s}-color`),
  ...Object.fromEntries(SIDES.map((s) => [`border-${s}`, ['width', 'style', 'color'].map((k) => `border-${s}-${k}`)])),
  'border-radius': ['border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius'],
  background: ['background-color', 'background-image', 'background-position', 'background-size', 'background-repeat', 'background-attachment', 'background-origin', 'background-clip'],
  font: ['font-style', 'font-variant', 'font-weight', 'font-stretch', 'font-size', 'line-height', 'font-family'],
  flex: ['flex-grow', 'flex-shrink', 'flex-basis'], 'flex-flow': ['flex-direction', 'flex-wrap'],
  gap: ['row-gap', 'column-gap'], outline: ['outline-width', 'outline-style', 'outline-color'],
  overflow: ['overflow-x', 'overflow-y'], 'list-style': ['list-style-type', 'list-style-position', 'list-style-image'],
  transition: ['transition-property', 'transition-duration', 'transition-timing-function', 'transition-delay'],
  animation: ['animation-name', 'animation-duration', 'animation-timing-function', 'animation-delay', 'animation-iteration-count', 'animation-direction', 'animation-fill-mode', 'animation-play-state'],
  'text-decoration': ['text-decoration-line', 'text-decoration-color', 'text-decoration-style', 'text-decoration-thickness'],
  'grid-template': ['grid-template-rows', 'grid-template-columns', 'grid-template-areas'],
  'place-items': ['align-items', 'justify-items'], 'place-content': ['align-content', 'justify-content'],
};
/** The longhand properties a declaration sets (`margin` sets the four margins). */
export function longhands(prop: string): string[] {
  const p = prop.startsWith('--') ? prop : prop.toLowerCase();
  const l = SHORTHANDS[p];
  if (!l) return [p];
  return l.flatMap((x) => (SHORTHANDS[x] ? longhands(x) : [x]));
}

export interface Applied {
  decl: DeclSpan; rule: Rule;
  spec: Spec; match: Match;
  /** applied: wins for at least one property it sets; overridden: loses everywhere */
  status: 'applied' | 'overridden';
  /** for an overridden declaration: what wins over it */
  by?: { decl: DeclSpan; rule: Rule };
  /** the value with var() resolved (when it uses variables) */
  resolved?: string;
  vars?: { name: string; value?: string; from?: Rule }[];
}
export interface Conditional { decl: DeclSpan; rule: Rule; spec: Spec; when: string[] }
export interface Inherited { decl: DeclSpan; rule: Rule; from: El }
export interface PseudoRule { rule: Rule; pseudoEl: string; spec: Spec }
export interface Cascade { applied: Applied[]; conditional: Conditional[]; inherited: Inherited[]; pseudo: PseudoRule[]; vars: Map<string, { value: string; rule: Rule; el: El }> }

type Cand = { decl: DeclSpan; rule: Rule; spec: Spec; match: Match; when: string[] };
const INLINE_SPEC: Spec = [1000, 0, 0];

function candidates(el: El, dom: Dom, sm: StyleModel): { base: Cand[]; cond: Cand[]; pseudo: PseudoRule[] } {
  const base: Cand[] = [], cond: Cand[] = [], pseudo: PseudoRule[] = [];
  for (const r of sm.rules) {
    const m = bestMatch(r.selector, el, dom);
    if (!m) continue;
    if (m.pseudoEl) { pseudo.push({ rule: r, pseudoEl: m.pseudoEl, spec: m.spec }); continue; }
    const when = [...(m.match === 'state' ? statesOf(m.text) : []), ...(r.media ? [r.media] : [])];
    for (const d of r.decls) (when.length || m.match === 'state' ? cond : base).push({ decl: d, rule: r, spec: m.spec, match: m.match, when: when.length ? when : [':state'] });
  }
  const inl = sm.inline.get(el);
  if (inl) for (const d of inl.decls) base.push({ decl: d, rule: inl, spec: INLINE_SPEC, match: 'yes', when: [] });
  return { base, cond, pseudo };
}
/** Does a beat b? (importance, then specificity — style="" is highest — then source order) */
const beats = (a: Cand, b: Cand) => (a.decl.important !== b.decl.important ? a.decl.important : cmpSpec(a.spec, b.spec) !== 0 ? cmpSpec(a.spec, b.spec) > 0 : a.rule.order !== b.rule.order ? a.rule.order > b.rule.order : a.decl.start > b.decl.start);

function resolveCascade(cands: Cand[]): Map<string, Cand> {
  const win = new Map<string, Cand>();
  for (const c of cands) for (const lh of longhands(c.decl.prop)) { const cur = win.get(lh); if (!cur || beats(c, cur)) win.set(lh, c); }
  return win;
}

/** The cascade for one element. */
export function cascade(el: El, dom: Dom, sm: StyleModel): Cascade {
  const memo = new Map<El, Map<string, Cand>>();
  const winners = (e: El) => { let w = memo.get(e); if (!w) { w = resolveCascade(candidates(e, dom, sm).base); memo.set(e, w); } return w; };
  const { base, cond, pseudo } = candidates(el, dom, sm);
  // the same candidate objects: a declaration is applied when it is the winner itself
  const own = resolveCascade(base);
  memo.set(el, own);
  // custom properties: own, else the nearest ancestor's
  const vars = new Map<string, { value: string; rule: Rule; el: El }>();
  for (let e: El | null = el; e; e = e.parent) for (const [k, c] of winners(e)) if (k.startsWith('--') && !vars.has(k)) vars.set(k, { value: c.decl.value, rule: c.rule, el: e });
  const resolve = (v: string, depth = 0): { value: string; used: { name: string; value?: string; from?: Rule }[] } => {
    const used: { name: string; value?: string; from?: Rule }[] = [];
    const value = depth > 8 ? v : v.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/g, (_m, name: string, fb?: string) => {
      const d = vars.get(name);
      if (d) { const r = resolve(d.value, depth + 1); used.push({ name, value: r.value, from: d.rule }, ...r.used); return r.value; }
      used.push({ name });
      return fb !== undefined ? resolve(fb.trim(), depth + 1).value : `var(${name})`;
    });
    return { value, used };
  };
  const applied: Applied[] = base.map((c) => {
    const lh = longhands(c.decl.prop);
    const wins = lh.some((p) => own.get(p) === c);
    const w = wins ? undefined : own.get(lh[0]);
    const a: Applied = { decl: c.decl, rule: c.rule, spec: c.spec, match: c.match, status: wins ? 'applied' : 'overridden', by: w ? { decl: w.decl, rule: w.rule } : undefined };
    if (/var\(/.test(c.decl.value)) { const r = resolve(c.decl.value); a.resolved = r.value; a.vars = r.used; }
    return a;
  });
  // inherited: properties the element does not set, from the nearest ancestor that does
  const inherited: Inherited[] = [];
  const seen = new Set<string>(own.keys());
  for (let a = el.parent; a; a = a.parent) {
    for (const [k, c] of winners(a)) {
      if (seen.has(k) || k.startsWith('--') || !INHERITED.has(k) && !INHERITED.has(c.decl.prop.toLowerCase())) continue;
      seen.add(k);
      if (!inherited.some((x) => x.decl === c.decl)) inherited.push({ decl: c.decl, rule: c.rule, from: a });
    }
  }
  return { applied, conditional: cond.map((c) => ({ decl: c.decl, rule: c.rule, spec: c.spec, when: c.when })), inherited, pseudo, vars };
}

/** Elements a rule applies to (now or in a state), for "this rule is shared by N elements". */
export function ruleTargets(rule: Rule, dom: Dom, sm: StyleModel): El[] {
  if (rule.source.kind === 'inline') return rule.source.el ? [rule.source.el] : [];
  void sm;
  return dom.all.filter((e) => !!bestMatch(rule.selector, e, dom));
}

/** Global theme variables: custom properties declared for `:root` / `html`. */
export function themeVars(sm: StyleModel): { decl: DeclSpan; rule: Rule }[] {
  const out: { decl: DeclSpan; rule: Rule }[] = [];
  for (const r of sm.rules) {
    if (!r.selector.split(',').some((s) => /^\s*(:root|html)\s*$/i.test(s))) continue;
    for (const d of r.decls) if (d.prop.startsWith('--')) out.push({ decl: d, rule: r });
  }
  return out;
}

/** Every use of a CSS variable: where it is declared and where `var(--name)` reads it. */
export function varUses(sm: StyleModel, name: string): { declared: { decl: DeclSpan; rule: Rule }[]; used: { decl: DeclSpan; rule: Rule }[] } {
  const declared: { decl: DeclSpan; rule: Rule }[] = [], used: { decl: DeclSpan; rule: Rule }[] = [];
  const all = [...sm.rules, ...sm.inline.values()];
  const re = new RegExp(`var\\(\\s*${name.replace(/[-]/g, '\\-')}\\s*[,)]`);
  for (const r of all) for (const d of r.decls) { if (d.prop === name) declared.push({ decl: d, rule: r }); if (re.test(d.value)) used.push({ decl: d, rule: r }); }
  return { declared, used };
}

/**
 * What the page looks like for an element, as text: the winning value of every property, in every state and
 * screen condition, and of its ::before/::after parts. Two versions of the code with the same signature for
 * every element style the page the same way (used to check that moving CSS changes nothing).
 */
export function styleSignature(el: El, dom: Dom, sm: StyleModel): string {
  const { base, cond, pseudo } = candidates(el, dom, sm);
  const show = (w: Map<string, Cand>) => [...w].map(([k, c]) => `${k}=${c.decl.value.trim()}${c.decl.important ? '!' : ''}`).sort().join(';');
  const parts = [show(resolveCascade(base))];
  const whens = [...new Set(cond.map((c) => c.when.join('&')))].sort();
  for (const w of whens) parts.push(`[${w}]` + show(resolveCascade([...base, ...cond.filter((c) => c.when.join('&') === w)])));
  const pe = new Map<string, Cand[]>();
  for (const x of pseudo) for (const d of x.rule.decls) { const l = pe.get(x.pseudoEl) || []; l.push({ decl: d, rule: x.rule, spec: x.spec, match: 'yes', when: [] }); pe.set(x.pseudoEl, l); }
  for (const [k, l] of [...pe].sort()) parts.push(`${k}` + show(resolveCascade(l)));
  return parts.join(' | ');
}

