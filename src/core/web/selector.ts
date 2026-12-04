/**
 * CSS selectors, parsed into their parts and matched against the page tree: compound selectors, the four
 * combinators (descendant, `>`, `+`, `~`), attribute selectors, structural and logical pseudo-classes
 * (`:nth-child()`, `:not()`, `:is()`, `:where()`, `:has()`), pseudo-elements and specificity.
 *
 * A match is `yes` (the rule applies now), `state` (it applies only in a state the page cannot know in advance:
 * `:hover`, `:focus`, `:checked` set by the user…) or `no`.
 */
import { attr, siblings, type Dom, type El } from './dom';

export type Combinator = ' ' | '>' | '+' | '~';
export interface AttrSel { name: string; op?: '=' | '~=' | '|=' | '^=' | '$=' | '*='; value?: string; i?: boolean }
export interface Pseudo { name: string; arg?: string; list?: Complex[]; nth?: { a: number; b: number; of?: Complex[] } }
export interface Compound { tag?: string; ids: string[]; classes: string[]; attrs: AttrSel[]; pseudos: Pseudo[]; pseudoEl?: string }
export interface Complex { parts: { comb: Combinator | null; c: Compound }[]; text: string; /** `> img` inside :has() */ lead?: Combinator }
export type Match = 'yes' | 'state' | 'no';

/** Pseudo-classes that depend on what the user does or on the browser state. */
const STATE = new Set(['hover', 'focus', 'focus-within', 'focus-visible', 'active', 'visited', 'target', 'target-within', 'valid', 'invalid', 'user-valid', 'user-invalid', 'in-range', 'out-of-range', 'placeholder-shown', 'autofill', 'fullscreen', 'modal', 'popover-open', 'playing', 'paused', 'indeterminate', 'default', 'open', 'closed', 'defined', 'current', 'past', 'future', 'local-link', 'scope']);
const LEGACY_PSEUDO_EL = new Set(['before', 'after', 'first-line', 'first-letter']);

// ---------------------------------------------------------------- parsing

function readIdent(s: string, i: number): [string, number] {
  let out = '';
  while (i < s.length) {
    const c = s[i];
    if (c === '\\' && i + 1 < s.length) { out += s[i + 1]; i += 2; continue; }
    if (/[\w-]/.test(c) || c.charCodeAt(0) > 127) { out += c; i++; continue; }
    break;
  }
  return [out, i];
}
function readBalanced(s: string, i: number): [string, number] {
  // s[i] === '(' : the text up to the matching ')'
  let depth = 0, q = '';
  const st = i + 1;
  for (; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = ''; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return [s.slice(st, i), i + 1];
  }
  return [s.slice(st), s.length];
}

/** Split at top-level commas (not inside parentheses, brackets or strings). */
export function splitList(s: string): string[] {
  const out: string[] = []; let depth = 0, q = '', st = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = ''; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && depth === 0) { out.push(s.slice(st, i)); st = i + 1; }
  }
  out.push(s.slice(st));
  return out.map((x) => x.trim()).filter(Boolean);
}

function parseNth(arg: string): { a: number; b: number; of?: Complex[] } | undefined {
  const [head, ...rest] = arg.split(/\s+of\s+/i);
  const of = rest.length ? parseSelectorList(rest.join(' of ')) : undefined;
  const t = head.replace(/\s+/g, '').toLowerCase();
  if (t === 'odd') return { a: 2, b: 1, of };
  if (t === 'even') return { a: 2, b: 0, of };
  const m = /^([+-]?\d*)n([+-]\d+)?$/.exec(t);
  if (m) return { a: m[1] === '' || m[1] === '+' ? 1 : m[1] === '-' ? -1 : parseInt(m[1], 10), b: m[2] ? parseInt(m[2], 10) : 0, of };
  if (/^[+-]?\d+$/.test(t)) return { a: 0, b: parseInt(t, 10), of };
  return undefined;
}

function parseComplex(src: string): Complex | null {
  const s = src.trim();
  const parts: Complex['parts'] = [];
  let i = 0, comb: Combinator | null = null, lead: Combinator | undefined;
  let c: Compound = { ids: [], classes: [], attrs: [], pseudos: [] }, has = false;
  const push = () => { if (has) { parts.push({ comb: parts.length ? comb || ' ' : null, c }); comb = null; } c = { ids: [], classes: [], attrs: [], pseudos: [] }; has = false; };
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch) || ch === '>' || ch === '+' || ch === '~') {
      // a combinator: whitespace alone is the descendant combinator
      let k = i, explicit: Combinator | null = null;
      while (k < s.length && /[\s>+~]/.test(s[k])) { if (s[k] !== ' ' && !/\s/.test(s[k])) explicit = s[k] as Combinator; k++; }
      if (has) { push(); comb = explicit || ' '; } else if (!parts.length && explicit) lead = explicit; else if (explicit) comb = explicit;
      i = k; continue;
    }
    if (ch === '*') { c.tag = '*'; has = true; i++; continue; }
    if (ch === '#') { const [id, n] = readIdent(s, i + 1); if (!id) return null; c.ids.push(id); has = true; i = n; continue; }
    if (ch === '.') { const [cl, n] = readIdent(s, i + 1); if (!cl) return null; c.classes.push(cl); has = true; i = n; continue; }
    if (ch === '[') {
      const e = s.indexOf(']', i); if (e < 0) return null;
      const m = /^\s*([\w:-]+)\s*(?:([~|^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]+))\s*([iIsS])?)?\s*$/.exec(s.slice(i + 1, e));
      if (!m) return null;
      c.attrs.push({ name: m[1].toLowerCase(), op: m[2] as AttrSel['op'], value: m[3] ?? m[4] ?? m[5], i: m[6]?.toLowerCase() === 'i' });
      has = true; i = e + 1; continue;
    }
    if (ch === ':') {
      const dbl = s[i + 1] === ':';
      const [name0, n] = readIdent(s, i + (dbl ? 2 : 1));
      const name = name0.toLowerCase();
      if (!name) return null;
      i = n; has = true;
      let arg: string | undefined;
      if (s[i] === '(') { [arg, i] = readBalanced(s, i); }
      if (dbl || LEGACY_PSEUDO_EL.has(name)) { c.pseudoEl = name; continue; }
      const p: Pseudo = { name, arg };
      if (arg !== undefined && ['not', 'is', 'where', 'matches', 'any', '-webkit-any', 'has'].includes(name)) p.list = parseSelectorList(arg);
      if (arg !== undefined && /^nth-/.test(name)) { p.nth = parseNth(arg); if (!p.nth) return null; }
      c.pseudos.push(p);
      continue;
    }
    if (/[A-Za-z_-]/.test(ch) || ch.charCodeAt(0) > 127) { const [tg, n] = readIdent(s, i); c.tag = tg.toLowerCase(); has = true; i = n; continue; }
    if (ch === '|') { i++; continue; } // namespace bar: ignored
    return null;
  }
  push();
  if (!parts.length) return null;
  return { parts, text: s, lead };
}

const cache = new Map<string, Complex[]>();
/** A selector list (`h1, .title > a:hover`) as its complex selectors; parts that cannot be read are left out. */
export function parseSelectorList(s: string): Complex[] {
  const hit = cache.get(s); if (hit) return hit;
  const out = splitList(s).map(parseComplex).filter((x): x is Complex => !!x);
  if (cache.size > 2000) cache.clear();
  cache.set(s, out);
  return out;
}
/** Every part of the list could be read */
export function isValidSelector(s: string): boolean { return !!s.trim() && splitList(s).every((x) => !!parseComplex(x)); }

// ---------------------------------------------------------------- specificity

export type Spec = [number, number, number];
const add = (a: Spec, b: Spec): Spec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const cmpSpec = (a: Spec, b: Spec) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const maxOf = (l: Complex[] | undefined): Spec => (l || []).map(specificity).reduce((m, x) => (cmpSpec(x, m) > 0 ? x : m), [0, 0, 0] as Spec);

export function specificity(cx: Complex): Spec {
  let s: Spec = [0, 0, 0];
  for (const { c } of cx.parts) {
    s = add(s, [c.ids.length, c.classes.length + c.attrs.length, c.tag && c.tag !== '*' ? 1 : 0]);
    if (c.pseudoEl) s = add(s, [0, 0, 1]);
    for (const p of c.pseudos) {
      if (p.name === 'where') continue;
      if (p.list && ['not', 'is', 'matches', 'any', '-webkit-any', 'has'].includes(p.name)) s = add(s, maxOf(p.list));
      else if (p.nth?.of) s = add(add(s, [0, 1, 0]), maxOf(p.nth.of));
      else s = add(s, [0, 1, 0]);
    }
  }
  return s;
}
export const specText = (s: Spec) => s.join(',');

// ---------------------------------------------------------------- matching

const rank: Record<Match, number> = { no: 0, state: 1, yes: 2 };
const lower = (a: Match, b: Match): Match => (rank[a] <= rank[b] ? a : b);
const higher = (a: Match, b: Match): Match => (rank[a] >= rank[b] ? a : b);

function attrMatch(el: El, a: AttrSel): boolean {
  const v0 = attr(el, a.name);
  if (v0 === undefined) return false;
  if (!a.op) return true;
  const v = a.i ? (v0 ?? '').toLowerCase() : v0 ?? '';
  const w = a.i ? (a.value ?? '').toLowerCase() : a.value ?? '';
  switch (a.op) {
    case '=': return v === w;
    case '~=': return v.split(/\s+/).includes(w);
    case '|=': return v === w || v.startsWith(w + '-');
    case '^=': return !!w && v.startsWith(w);
    case '$=': return !!w && v.endsWith(w);
    case '*=': return !!w && v.includes(w);
  }
  return false;
}

function nthOk(pos: number, a: number, b: number): boolean {
  // pos is 1-based: is there n >= 0 with a*n + b = pos?
  if (a === 0) return pos === b;
  const n = (pos - b) / a;
  return Number.isInteger(n) && n >= 0;
}

function pseudoMatch(el: El, p: Pseudo, dom: Dom): Match {
  const sib = () => siblings(el, dom);
  switch (p.name) {
    case 'root': return el.parent === null && el.tag === 'html' ? 'yes' : el.parent === null && !dom.all.some((e) => e.tag === 'html') ? 'yes' : 'no';
    case 'first-child': return sib()[0] === el ? 'yes' : 'no';
    case 'last-child': { const s = sib(); return s[s.length - 1] === el ? 'yes' : 'no'; }
    case 'only-child': return sib().length === 1 ? 'yes' : 'no';
    case 'first-of-type': return sib().find((x) => x.tag === el.tag) === el ? 'yes' : 'no';
    case 'last-of-type': { const s = sib().filter((x) => x.tag === el.tag); return s[s.length - 1] === el ? 'yes' : 'no'; }
    case 'only-of-type': return sib().filter((x) => x.tag === el.tag).length === 1 ? 'yes' : 'no';
    case 'nth-child': case 'nth-last-child': case 'nth-of-type': case 'nth-last-of-type': {
      if (!p.nth) return 'no';
      let s = sib();
      if (/of-type/.test(p.name)) s = s.filter((x) => x.tag === el.tag);
      if (p.nth.of) { if (matchList(p.nth.of, el, dom) !== 'yes') return 'no'; s = s.filter((x) => matchList(p.nth!.of!, x, dom) === 'yes'); }
      if (/last/.test(p.name)) s = [...s].reverse();
      return nthOk(s.indexOf(el) + 1, p.nth.a, p.nth.b) ? 'yes' : 'no';
    }
    case 'empty': return !el.children.length && !dom.text.slice(el.innerStart, el.innerEnd).replace(/<!--[\s\S]*?-->/g, '').trim() ? 'yes' : 'no';
    case 'not': { const m = matchList(p.list || [], el, dom); return m === 'yes' ? 'no' : m === 'state' ? 'state' : 'yes'; }
    case 'is': case 'where': case 'matches': case 'any': case '-webkit-any': return matchList(p.list || [], el, dom);
    case 'has': {
      let best: Match = 'no';
      for (const cx of p.list || []) {
        // candidates: everything below el (or after it, for `+` / `~`); the anchor check places the first part
        const after = sib().slice(sib().indexOf(el) + 1);
        const pool = cx.lead === '+' || cx.lead === '~' ? [...after, ...after.flatMap(allBelow)] : allBelow(el);
        for (const d of pool) {
          const m = matchComplex(cx, d, dom, el);
          best = higher(best, m); if (best === 'yes') return 'yes';
        }
      }
      return best;
    }
    case 'link': case 'any-link': return ['a', 'area'].includes(el.tag) && attr(el, 'href') !== undefined ? 'yes' : 'no';
    case 'checked': return attr(el, 'checked') !== undefined || attr(el, 'selected') !== undefined ? 'yes' : ['input', 'option'].includes(el.tag) ? 'state' : 'no';
    case 'disabled': return attr(el, 'disabled') !== undefined ? 'yes' : ['button', 'input', 'select', 'textarea', 'fieldset', 'option'].includes(el.tag) ? 'state' : 'no';
    case 'enabled': return ['button', 'input', 'select', 'textarea', 'fieldset', 'option'].includes(el.tag) ? (attr(el, 'disabled') !== undefined ? 'state' : 'yes') : 'no';
    case 'required': return attr(el, 'required') !== undefined ? 'yes' : 'no';
    case 'optional': return ['input', 'select', 'textarea'].includes(el.tag) && attr(el, 'required') === undefined ? 'yes' : 'no';
    case 'read-only': return attr(el, 'readonly') !== undefined || !['input', 'textarea'].includes(el.tag) ? 'yes' : 'state';
    case 'read-write': return ['input', 'textarea'].includes(el.tag) && attr(el, 'readonly') === undefined ? 'yes' : 'no';
    case 'lang': return 'state';
    case 'dir': return 'state';
  }
  return STATE.has(p.name) ? 'state' : 'state'; // an unknown pseudo-class may apply: never "confirmed"
}

function allBelow(el: El): El[] { const out: El[] = []; const go = (e: El) => { for (const c of e.children) { out.push(c); go(c); } }; go(el); return out; }

function compoundMatch(c: Compound, el: El, dom: Dom): Match {
  if (c.tag && c.tag !== '*' && c.tag !== el.tag) return 'no';
  for (const id of c.ids) if (el.id !== id) return 'no';
  for (const cl of c.classes) if (!el.classes.includes(cl)) return 'no';
  for (const a of c.attrs) if (!attrMatch(el, a)) return 'no';
  let m: Match = 'yes';
  for (const p of c.pseudos) { m = lower(m, pseudoMatch(el, p, dom)); if (m === 'no') return 'no'; }
  return m;
}

/** Does the complex selector select `el`? `anchor`: for :has(), the element the relative selector starts from. */
export function matchComplex(cx: Complex, el: El, dom: Dom, anchor?: El): Match {
  const go = (k: number, e: El): Match => {
    const m = compoundMatch(cx.parts[k].c, e, dom);
    if (m === 'no') return 'no';
    if (k === 0) {
      if (!anchor) return m;
      // relative selector inside :has(): its first part must sit right below / inside the anchor
      const s = siblings(anchor, dom), at = s.indexOf(anchor);
      const ok = cx.lead === '>' ? e.parent === anchor : cx.lead === '+' ? s[at + 1] === e : cx.lead === '~' ? s.indexOf(e) > at && e.parent === anchor.parent : isInside(e, anchor);
      return ok ? m : 'no';
    }
    const comb = cx.parts[k].comb || ' ';
    let best: Match = 'no';
    if (comb === '>') { if (e.parent) best = go(k - 1, e.parent); }
    else if (comb === ' ') { for (let a = e.parent; a; a = a.parent) { best = higher(best, go(k - 1, a)); if (best === 'yes') break; } }
    else {
      const s = siblings(e, dom); const at = s.indexOf(e);
      if (comb === '+') { if (at > 0) best = go(k - 1, s[at - 1]); }
      else for (let x = at - 1; x >= 0; x--) { best = higher(best, go(k - 1, s[x])); if (best === 'yes') break; }
    }
    return lower(m, best);
  };
  return go(cx.parts.length - 1, el);
}
const isInside = (e: El, a: El) => { for (let p = e.parent; p; p = p.parent) if (p === a) return true; return false; };

export function matchList(list: Complex[], el: El, dom: Dom): Match {
  let best: Match = 'no';
  for (const cx of list) { best = higher(best, matchComplex(cx, el, dom)); if (best === 'yes') break; }
  return best;
}

/** The best matching selector of a list for an element: how it matches, its specificity and pseudo-element. */
export function bestMatch(selector: string, el: El, dom: Dom): { match: Match; spec: Spec; pseudoEl?: string; text: string } | null {
  let best: { match: Match; spec: Spec; pseudoEl?: string; text: string } | null = null;
  for (const cx of parseSelectorList(selector)) {
    const m = matchComplex(cx, el, dom);
    if (m === 'no') continue;
    const cand = { match: m, spec: specificity(cx), pseudoEl: cx.parts[cx.parts.length - 1].c.pseudoEl, text: cx.text };
    if (!best || rank[m] > rank[best.match] || (m === best.match && cmpSpec(cand.spec, best.spec) > 0)) best = cand;
  }
  return best;
}

/** Elements of the page a selector selects (now, or in a state). */
export function select(dom: Dom, selector: string): { el: El; match: Match }[] {
  const list = parseSelectorList(selector);
  if (!list.length) return [];
  const out: { el: El; match: Match }[] = [];
  for (const el of dom.all) { const m = matchList(list, el, dom); if (m !== 'no') out.push({ el, match: m }); }
  return out;
}

/** Where a selector mentions a class / id / tag: as the element it styles (`subject`) or as context around it. */
export function mentions(selector: string, kind: 'class' | 'id' | 'tag', name: string): 'subject' | 'context' | null {
  let found: 'subject' | 'context' | null = null;
  const inCompound = (c: Compound): boolean => {
    if (kind === 'class' && c.classes.includes(name)) return true;
    if (kind === 'id' && c.ids.includes(name)) return true;
    if (kind === 'tag' && c.tag === name.toLowerCase()) return true;
    if (kind === 'class' && c.attrs.some((a) => a.name === 'class' && a.value !== undefined && (a.op === '~=' ? a.value === name : a.op === '=' ? a.value.split(/\s+/).includes(name) : a.op === '*=' ? name.includes(a.value) || a.value.includes(name) : false))) return true;
    if (kind === 'id' && c.attrs.some((a) => a.name === 'id' && a.value === name)) return true;
    return c.pseudos.some((p) => (p.list || p.nth?.of || []).some((cx) => cx.parts.some((x) => inCompound(x.c))));
  };
  for (const cx of parseSelectorList(selector)) {
    cx.parts.forEach((p, k) => {
      if (!inCompound(p.c)) return;
      if (k === cx.parts.length - 1) found = 'subject'; else if (!found) found = 'context';
    });
  }
  return found;
}

/** Classes, ids and tags a selector is built from (for links between rules and pages). */
export function selectorNames(selector: string): { classes: string[]; ids: string[]; tags: string[] } {
  const out = { classes: new Set<string>(), ids: new Set<string>(), tags: new Set<string>() };
  const go = (cx: Complex) => cx.parts.forEach(({ c }) => {
    c.classes.forEach((x) => out.classes.add(x)); c.ids.forEach((x) => out.ids.add(x)); if (c.tag && c.tag !== '*') out.tags.add(c.tag);
    c.pseudos.forEach((p) => (p.list || p.nth?.of || []).forEach(go));
  });
  parseSelectorList(selector).forEach(go);
  return { classes: [...out.classes], ids: [...out.ids], tags: [...out.tags] };
}

/** State pseudo-classes used by a selector (`:hover`, `:focus`…), to say when a rule applies. */
export function statesOf(selector: string): string[] {
  const out = new Set<string>();
  const go = (cx: Complex) => cx.parts.forEach(({ c }) => c.pseudos.forEach((p) => { if (STATE.has(p.name) || ['checked', 'disabled', 'enabled'].includes(p.name)) out.add(':' + p.name); (p.list || []).forEach(go); }));
  parseSelectorList(selector).forEach(go);
  return [...out];
}
