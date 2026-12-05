/**
 * What the page's JavaScript does with its elements, read from the tokens of the code (comments, strings,
 * template literals and regular expressions are told apart, brackets are matched):
 * - lookups (`getElementById`, `querySelector(All)`, `getElementsByClassName`, jQuery `$()`) and the variables
 *   they are kept in, also through `forEach((el) => …)` and `for (const el of …)`;
 * - event listeners (`addEventListener`, `onclick = …`, jQuery `.on()`), their handler (a function written in
 *   place or a named one) and delegated events (`event.target.closest('.x')`);
 * - class changes (`classList.add/remove/toggle/replace`, `className =`), style changes;
 * - function declarations and the calls between them; `on…=""` attributes in the HTML.
 */
import type { Dom, El } from './dom';
import { lineAt, lineStarts } from './dom';

export type Tok = { t: 'id' | 'str' | 'tpl' | 'num' | 'p' | 're'; v: string; s: number; e: number };
const KW_BEFORE_REGEX = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);

/** Tokens of JavaScript code in text[from..to]. Never throws on invalid code. */
export function tokenize(text: string, from = 0, to = text.length): Tok[] {
  const out: Tok[] = [];
  let i = from;
  const prevAllowsRegex = () => {
    const p = out[out.length - 1];
    if (!p) return true;
    if (p.t === 'p') return !/^[)\]}]$/.test(p.v);
    if (p.t === 'id') return KW_BEFORE_REGEX.has(p.v);
    return false;
  };
  while (i < to) {
    const c = text[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && text[i + 1] === '/') { const e = text.indexOf('\n', i); i = e < 0 || e > to ? to : e; continue; }
    if (c === '/' && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2); i = e < 0 || e > to ? to : e + 2; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1, v = '';
      while (j < to && text[j] !== c && text[j] !== '\n') { if (text[j] === '\\') { v += text[j + 1] ?? ''; j += 2; continue; } v += text[j++]; }
      out.push({ t: 'str', v, s: i, e: Math.min(j + 1, to) }); i = j + 1; continue;
    }
    if (c === '`') {
      let j = i + 1, depth = 0;
      while (j < to) {
        if (text[j] === '\\') { j += 2; continue; }
        if (depth === 0 && text[j] === '`') break;
        if (text[j] === '$' && text[j + 1] === '{') { depth++; j += 2; continue; }
        if (depth && text[j] === '}') depth--;
        j++;
      }
      out.push({ t: 'tpl', v: text.slice(i + 1, j), s: i, e: Math.min(j + 1, to) }); i = j + 1; continue;
    }
    if (/[A-Za-z_$ -￿]/.test(c)) { let j = i + 1; while (j < to && /[\w$ -￿]/.test(text[j])) j++; out.push({ t: 'id', v: text.slice(i, j), s: i, e: j }); i = j; continue; }
    if (/\d/.test(c) || (c === '.' && /\d/.test(text[i + 1] || ''))) { let j = i + 1; while (j < to && /[\w.]/.test(text[j])) j++; out.push({ t: 'num', v: text.slice(i, j), s: i, e: j }); i = j; continue; }
    if (c === '/' && prevAllowsRegex()) {
      let j = i + 1, cls = false;
      while (j < to && text[j] !== '\n') { if (text[j] === '\\') { j += 2; continue; } if (text[j] === '[') cls = true; else if (text[j] === ']') cls = false; else if (text[j] === '/' && !cls) break; j++; }
      j++; while (j < to && /[a-z]/i.test(text[j])) j++;
      out.push({ t: 're', v: text.slice(i, j), s: i, e: j }); i = j; continue;
    }
    // punctuation: the multi-character ones that matter here
    const three = text.slice(i, i + 3), two = text.slice(i, i + 2);
    const p = ['===', '!==', '...', '?.('].includes(three) ? three.slice(0, three === '?.(' ? 2 : 3) : ['=>', '==', '!=', '&&', '||', '??', '?.', '+=', '-=', '++', '--'].includes(two) ? two : c;
    out.push({ t: 'p', v: p, s: i, e: i + p.length }); i += p.length;
  }
  return out;
}

/** Index of the token closing the bracket opened at k (or the last token). */
export function closeOf(toks: Tok[], k: number): number {
  const open = toks[k].v, close = open === '(' ? ')' : open === '[' ? ']' : '}';
  let d = 0;
  for (let j = k; j < toks.length; j++) { if (toks[j].t !== 'p') continue; if (toks[j].v === open) d++; else if (toks[j].v === close && --d === 0) return j; }
  return toks.length - 1;
}

export interface Loc { path: string; start: number; end: number; line: number }
export interface Lookup extends Loc {
  method: string;
  /** the CSS selector it looks for (`#buy` for getElementById('buy')), null when built at run time */
  selector: string | null;
  raw: string;
  /** looked up on `document` (whole page) — otherwise inside another element */
  global: boolean;
  /** the variable it is kept in */
  variable?: string;
  /** the lookup's code text */
  text: string;
}
export interface Handler extends Loc { kind: 'function' | 'name' | 'code'; name?: string; tokFrom?: number; tokTo?: number; srcIndex: number }
export interface Listener extends Loc {
  event: string;
  /** what the listener is attached to */
  target: { lookup?: Lookup; name: string; global?: 'document' | 'window' | 'this' };
  handler?: Handler;
  via: 'addEventListener' | 'property' | 'jquery' | 'attribute';
  /** delegated: the handler checks the element it was fired on (`event.target.closest('.x')`) */
  delegate?: string[];
  text: string;
}
/** `self`: the change is made to the element the event happened on (`this`, `event.currentTarget`), so to the listeners' elements */
export interface ClassChange extends Loc { op: 'add' | 'remove' | 'toggle' | 'replace' | 'set' | 'contains'; classes: string[]; target: { lookup?: Lookup; name: string; self?: Listener[] }; text: string }
export interface StyleChange extends Loc { prop: string; target: { lookup?: Lookup; name: string; self?: Listener[] }; text: string }
export interface Fn extends Loc { name: string; params: string[]; bodyFrom: number; bodyTo: number; srcIndex: number; text: string }
export interface Call extends Loc { name: string; /** the function or handler it is made from */ inFn?: string; inListener?: Listener }
export interface InlineHandler extends Loc { el: El; event: string; code: string; calls: string[] }
export interface ScriptSource { kind: 'external' | 'internal'; path: string; start: number; end: number; el?: El; module: boolean }
export interface JsModel {
  sources: ScriptSource[];
  lookups: Lookup[]; listeners: Listener[]; classChanges: ClassChange[]; styleChanges: StyleChange[];
  functions: Fn[]; calls: Call[]; inline: InlineHandler[];
  /** top-level variables and where they are declared */
  globals: { name: string; loc: Loc }[];
  missing: string[];
}

const LOOKUP_METHODS = new Set(['getElementById', 'querySelector', 'querySelectorAll', 'getElementsByClassName', 'getElementsByTagName', 'getElementsByName', 'closest']);
const NOT_CALLS = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'typeof', 'new', 'await', 'super', 'import', 'delete', 'void', 'class', 'with', 'yield']);
const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function selectorOf(method: string, arg: Tok | undefined): string | null {
  if (!arg) return null;
  if (arg.t === 'tpl' && /\$\{/.test(arg.v)) return null;
  if (arg.t !== 'str' && arg.t !== 'tpl') return null;
  const v = arg.v.trim();
  switch (method) {
    case 'getElementById': return '#' + v.replace(/([^\w-])/g, '\\$1');
    case 'getElementsByClassName': return v.split(/\s+/).filter(Boolean).map((c) => '.' + c).join('');
    case 'getElementsByTagName': return v === '*' ? '*' : v.toLowerCase();
    case 'getElementsByName': return `[name="${v}"]`;
    default: return v;
  }
}

/** Analyse one piece of JavaScript (a file, a <script> block). */
function scan(text: string, src: ScriptSource, srcIndex: number, m: JsModel, starts: number[]) {
  const toks = tokenize(text, src.start, src.end);
  const loc = (a: number, b: number): Loc => ({ path: src.path, start: a, end: b, line: lineAt(starts, a) });
  const vars = new Map<string, Lookup>();
  // which function / listener body each token is in (innermost)
  const fnAt: { from: number; to: number; name: string }[] = [];
  const lisAt: { from: number; to: number; l: Listener }[] = [];

  // 1. functions: `function f(...) {}`, `const f = (...) => {}`, `const f = function () {}`
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    let name: string | undefined, pOpen = -1, declStart = t.s;
    if (t.v === 'function' && t.t === 'id' && toks[k + 1]?.t === 'id' && toks[k + 2]?.v === '(') { name = toks[k + 1].v; pOpen = k + 2; if (toks[k - 1]?.v === 'async') declStart = toks[k - 1].s; }
    else if (t.t === 'id' && /^(const|let|var)$/.test(t.v) && toks[k + 1]?.t === 'id' && toks[k + 2]?.v === '=') {
      let j = k + 3; if (toks[j]?.v === 'async') j++;
      if (toks[j]?.v === 'function') { pOpen = toks[j + 1]?.v === '(' ? j + 1 : toks[j + 2]?.v === '(' ? j + 2 : -1; name = toks[k + 1].v; }
      else if (toks[j]?.v === '(') { const c = closeOf(toks, j); if (toks[c + 1]?.v === '=>') { pOpen = j; name = toks[k + 1].v; } }
      else if (toks[j]?.t === 'id' && toks[j + 1]?.v === '=>') { name = toks[k + 1].v; pOpen = -2; }
    }
    if (!name) continue;
    let bodyOpen: number, params: string[] = [];
    if (pOpen === -2) { const j = toks.findIndex((x, i) => i > k && x.v === '=>'); params = [toks[j - 1].v]; bodyOpen = j + 1; }
    else { const pc = closeOf(toks, pOpen); params = toks.slice(pOpen + 1, pc).filter((x, i, a) => x.t === 'id' && (i === 0 || a[i - 1].v === ',' || a[i - 1].v === '(' || a[i - 1].v === '{' || a[i - 1].v === '...')).map((x) => x.v); bodyOpen = toks[pc + 1]?.v === '=>' ? pc + 2 : pc + 1; }
    let bodyClose: number;
    if (toks[bodyOpen]?.v === '{') bodyClose = closeOf(toks, bodyOpen);
    else bodyClose = untilStatementEnd(toks, bodyOpen);
    if (!toks[bodyOpen]) continue;
    const end = toks[bodyClose]?.e ?? toks[bodyOpen].e;
    m.functions.push({ ...loc(declStart, end), name, params, bodyFrom: bodyOpen, bodyTo: bodyClose, srcIndex, text: text.slice(declStart, Math.min(end, text.indexOf('\n', declStart) < 0 ? end : text.indexOf('\n', declStart))).trim() });
    fnAt.push({ from: bodyOpen, to: bodyClose, name });
  }

  // 2. lookups and the variables they are kept in
  const lookupAt = new Map<number, Lookup>(); // index of the method token → lookup
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    const isJq = (t.v === '$' || t.v === 'jQuery') && t.t === 'id' && toks[k + 1]?.v === '(' && toks[k - 1]?.v !== '.';
    if (!(t.t === 'id' && LOOKUP_METHODS.has(t.v) && toks[k - 1]?.v === '.' && toks[k + 1]?.v === '(') && !isJq) continue;
    if (t.v === 'closest') continue; // handled with delegation
    const arg = toks[k + 2];
    const cl = closeOf(toks, k + 1);
    const recv = isJq ? 'document' : toks[k - 2]?.v;
    const global = isJq || recv === 'document';
    const startTok = isJq ? k : global ? k - 2 : k - 2;
    const lk: Lookup = { ...loc(toks[startTok].s, toks[cl].e), method: isJq ? '$' : t.v, selector: arg && (arg.t === 'str' || arg.t === 'tpl') && (!isJq || /^[#.\w[:*]/.test(arg.v.trim())) ? selectorOf(isJq ? 'querySelectorAll' : t.v, arg) : null, raw: arg ? text.slice(arg.s, toks[cl - 1]?.e ?? arg.e) : '', global, text: text.slice(toks[startTok].s, toks[cl].e) };
    if (isJq && arg && arg.t === 'str' && /^\s*</.test(arg.v)) continue; // $('<div>') creates an element
    // const x = document.getElementById(...)
    let b = startTok - 1;
    if (toks[b]?.v === '=' && toks[b - 1]?.t === 'id') { lk.variable = toks[b - 1].v; vars.set(lk.variable, lk); }
    m.lookups.push(lk);
    lookupAt.set(k, lk);
    // lookup.forEach((el) => …) / forEach(function (el) …)
    if (toks[cl + 1]?.v === '.' && toks[cl + 2]?.v === 'forEach' && toks[cl + 3]?.v === '(') {
      let j = cl + 4; if (toks[j]?.v === 'function') j++;
      if (toks[j]?.v === '(' && toks[j + 1]?.t === 'id') vars.set(toks[j + 1].v, lk);
      else if (toks[j]?.t === 'id' && toks[j + 1]?.v === '=>') vars.set(toks[j].v, lk);
    }
    void b;
  }
  // x.forEach((el) => …) and for (const el of x) where x holds a lookup
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.t === 'id' && vars.has(t.v) && toks[k + 1]?.v === '.' && toks[k + 2]?.v === 'forEach' && toks[k + 3]?.v === '(') {
      let j = k + 4; if (toks[j]?.v === 'function') j++;
      if (toks[j]?.v === '(' && toks[j + 1]?.t === 'id') vars.set(toks[j + 1].v, vars.get(t.v)!);
      else if (toks[j]?.t === 'id' && toks[j + 1]?.v === '=>') vars.set(toks[j].v, vars.get(t.v)!);
    }
    if (t.v === 'for' && toks[k + 1]?.v === '(' && /^(const|let|var)$/.test(toks[k + 2]?.v || '') && toks[k + 3]?.t === 'id' && toks[k + 4]?.v === 'of' && toks[k + 5]?.t === 'id' && vars.has(toks[k + 5].v)) vars.set(toks[k + 3].v, vars.get(toks[k + 5].v)!);
    // const y = x (an alias)
    if (/^(const|let|var)$/.test(t.v) && toks[k + 1]?.t === 'id' && toks[k + 2]?.v === '=' && toks[k + 3]?.t === 'id' && vars.has(toks[k + 3].v) && /^[;,)]?$/.test(toks[k + 4]?.v ?? ';')) vars.set(toks[k + 1].v, vars.get(toks[k + 3].v)!);
  }

  /** what the expression ending right before token k (a `.`) refers to */
  const receiver = (k: number): { lookup?: Lookup; name: string; global?: 'document' | 'window' | 'this'; from: number } | null => {
    const p = toks[k - 1];
    if (!p) return null;
    if (p.v === ')') {
      // a call: find its opening bracket and the method before it
      let d = 0, j = k - 1;
      for (; j >= 0; j--) { if (toks[j].v === ')') d++; else if (toks[j].v === '(' && --d === 0) break; }
      const meth = j - 1;
      const lk = lookupAt.get(meth);
      if (lk) return { lookup: lk, name: lk.text, from: lk.start };
      return { name: text.slice(toks[Math.max(0, meth)].s, p.e), from: toks[Math.max(0, meth)].s };
    }
    if (p.t === 'id') {
      // a.b.c: take the whole chain
      let j = k - 1;
      while (j >= 2 && toks[j - 1].v === '.' && toks[j - 2].t === 'id') j -= 2;
      const chain = text.slice(toks[j].s, p.e).replace(/\s+/g, '');
      if (chain === 'document' || chain === 'window' || chain === 'document.body') return { name: chain, global: chain === 'window' ? 'window' : 'document', from: toks[j].s };
      if (/^(this|event\.currentTarget|e\.currentTarget|evt\.currentTarget)$/.test(chain)) return { name: chain, global: 'this', from: toks[j].s };
      if (j === k - 1 && vars.has(p.v)) return { lookup: vars.get(p.v), name: p.v, from: p.s };
      return { name: chain, from: toks[j].s };
    }
    return null;
  };

  // 3. event listeners
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.t !== 'id') continue;
    let ev: string | null = null, hk = -1, via: Listener['via'] | null = null, dot = k - 1;
    if (t.v === 'addEventListener' && toks[k - 1]?.v === '.' && toks[k + 1]?.v === '(' && (toks[k + 2]?.t === 'str' || toks[k + 2]?.t === 'tpl')) { ev = toks[k + 2].v; hk = toks[k + 3]?.v === ',' ? k + 4 : -1; via = 'addEventListener'; }
    else if (/^on[a-z]+$/.test(t.v) && toks[k - 1]?.v === '.' && toks[k + 1]?.v === '=' && toks[k + 2]?.v !== '=') { ev = t.v.slice(2); hk = k + 2; via = 'property'; }
    else if (t.v === 'on' && toks[k - 1]?.v === '.' && toks[k + 1]?.v === '(' && toks[k + 2]?.t === 'str') {
      ev = toks[k + 2].v.split(/\s+/)[0]; via = 'jquery';
      // .on('click', '.child', handler): delegated
      if (toks[k + 3]?.v === ',' && toks[k + 4]?.t === 'str' && toks[k + 5]?.v === ',') hk = k + 6; else hk = toks[k + 3]?.v === ',' ? k + 4 : -1;
    }
    else if (/^(click|submit|change|input|keydown|keyup|focus|blur|hover|dblclick)$/.test(t.v) && toks[k - 1]?.v === '.' && toks[k + 1]?.v === '(' && toks[k + 2] && toks[k + 2].v !== ')') { const r = receiver(dot); if (r?.lookup?.method === '$') { ev = t.v; hk = k + 2; via = 'jquery'; } }
    if (!ev || !via) continue;
    const r = receiver(dot);
    if (!r) continue;
    let handler: Handler | undefined, end = toks[k].e;
    if (hk >= 0 && toks[hk]) {
      const h = toks[hk];
      let j = hk; if (toks[j].v === 'async') j++;
      if (toks[j].v === 'function') { const po = toks[j + 1].v === '(' ? j + 1 : j + 2; const pc = closeOf(toks, po); const bo = pc + 1; const bc = toks[bo]?.v === '{' ? closeOf(toks, bo) : bo; handler = { ...loc(h.s, toks[bc].e), kind: 'function', tokFrom: bo, tokTo: bc, srcIndex }; end = toks[bc].e; }
      else if (toks[j].v === '(' && toks[closeOf(toks, j) + 1]?.v === '=>') { const pc = closeOf(toks, j); const bo = pc + 2; const bc = toks[bo]?.v === '{' ? closeOf(toks, bo) : untilStatementEnd(toks, bo); handler = { ...loc(h.s, toks[bc].e), kind: 'function', tokFrom: bo, tokTo: bc, srcIndex }; end = toks[bc].e; }
      else if (toks[j].t === 'id' && toks[j + 1]?.v === '=>') { const bo = j + 2; const bc = toks[bo]?.v === '{' ? closeOf(toks, bo) : untilStatementEnd(toks, bo); handler = { ...loc(h.s, toks[bc].e), kind: 'function', tokFrom: bo, tokTo: bc, srcIndex }; end = toks[bc].e; }
      else if (toks[j].t === 'id' && /^[,);]$/.test(toks[j + 1]?.v ?? ';')) { handler = { ...loc(h.s, h.e), kind: 'name', name: h.v, srcIndex }; end = h.e; }
      else { const bc = untilStatementEnd(toks, j); handler = { ...loc(h.s, toks[bc].e), kind: 'code', tokFrom: j, tokTo: bc, srcIndex }; end = toks[bc].e; }
    }
    const l: Listener = { ...loc(r.from, end), event: ev, target: { lookup: r.lookup, name: r.name, global: r.global }, handler, via, text: text.slice(r.from, Math.min(end, text.indexOf('\n', r.from) < 0 ? end : text.indexOf('\n', r.from))).trim() };
    // delegated: the handler looks at event.target.closest('.x') / matches('.x') / classList.contains('x')
    if (handler?.tokFrom !== undefined) {
      const del: string[] = [];
      for (let j = handler.tokFrom; j <= (handler.tokTo ?? handler.tokFrom); j++) {
        const x = toks[j];
        if ((x.v === 'closest' || x.v === 'matches') && toks[j - 1]?.v === '.' && toks[j + 1]?.v === '(' && toks[j + 2]?.t === 'str') del.push(toks[j + 2].v);
        if (x.v === 'contains' && toks[j - 2]?.v === 'classList' && toks[j + 1]?.v === '(' && toks[j + 2]?.t === 'str' && /target/.test(text.slice(toks[Math.max(0, j - 6)].s, x.s))) del.push('.' + toks[j + 2].v);
      }
      if (via === 'jquery' && toks[k + 4]?.t === 'str' && toks[k + 5]?.v === ',') del.push(toks[k + 4].v);
      if (del.length && (r.global || !r.lookup || r.lookup)) l.delegate = del;
      lisAt.push({ from: handler.tokFrom, to: handler.tokTo ?? handler.tokFrom, l });
    } else if (via === 'jquery' && toks[k + 4]?.t === 'str' && toks[k + 5]?.v === ',') l.delegate = [toks[k + 4].v];
    m.listeners.push(l);
  }

  const enclosing = (k: number) => {
    let fn: string | undefined, lis: Listener | undefined, fs = -1, ls = -1;
    for (const f of fnAt) if (k > f.from && k < f.to && f.from > fs) { fn = f.name; fs = f.from; }
    for (const x of lisAt) if (k >= x.from && k <= x.to && x.from > ls) { lis = x.l; ls = x.from; }
    return { fn, lis };
  };
  /** listeners whose element `this` / `event.currentTarget` is at token k: the one written around it, or those using the named function it is in */
  const selfAt = (k: number): Listener[] | undefined => {
    const { fn, lis } = enclosing(k);
    if (lis) return [lis];
    const named = fn ? m.listeners.filter((l) => l.handler?.kind === 'name' && l.handler.name === fn) : [];
    return named.length ? named : undefined;
  };

  // 4. class and style changes, calls
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.t !== 'id') continue;
    if (t.v === 'classList' && toks[k - 1]?.v === '.' && toks[k + 1]?.v === '.' && /^(add|remove|toggle|replace|contains)$/.test(toks[k + 2]?.v || '') && toks[k + 3]?.v === '(') {
      const r = receiver(k - 1); if (!r) continue;
      const cl = closeOf(toks, k + 3);
      const classes = toks.slice(k + 4, cl).filter((x) => x.t === 'str').map((x) => x.v);
      const op = toks[k + 2].v as ClassChange['op'];
      const self = r.global === 'this' || /(\b|^)(e|evt|event)\.(target|currentTarget)$/.test(r.name) ? selfAt(k) : undefined;
      if (op === 'contains' && /target/.test(r.name)) continue; // delegation test, recorded with the listener
      m.classChanges.push({ ...loc(r.from, toks[cl].e), op, classes: op === 'replace' ? classes.slice(1) : classes, target: { lookup: r.lookup, name: r.name, self }, text: text.slice(r.from, toks[cl].e) });
      if (op === 'replace' && classes[0]) m.classChanges.push({ ...loc(r.from, toks[cl].e), op: 'remove', classes: [classes[0]], target: { lookup: r.lookup, name: r.name, self }, text: text.slice(r.from, toks[cl].e) });
    }
    if (t.v === 'className' && toks[k - 1]?.v === '.' && (toks[k + 1]?.v === '=' || toks[k + 1]?.v === '+=') && toks[k + 2]?.t === 'str') {
      const r = receiver(k - 1); if (!r) continue;
      const self = r.global === 'this' ? selfAt(k) : undefined;
      m.classChanges.push({ ...loc(r.from, toks[k + 2].e), op: toks[k + 1].v === '=' ? 'set' : 'add', classes: toks[k + 2].v.split(/\s+/).filter(Boolean), target: { lookup: r.lookup, name: r.name, self }, text: text.slice(r.from, toks[k + 2].e) });
    }
    // el.setAttribute('class', '…') sets the classes like className = '…'
    if (t.v === 'setAttribute' && toks[k - 1]?.v === '.' && toks[k + 1]?.v === '(' && toks[k + 2]?.t === 'str' && toks[k + 2].v.toLowerCase() === 'class' && toks[k + 3]?.v === ',' && toks[k + 4]?.t === 'str') {
      const r = receiver(k - 1); if (!r) continue;
      const self = r.global === 'this' ? selfAt(k) : undefined;
      m.classChanges.push({ ...loc(r.from, toks[k + 4].e), op: 'set', classes: toks[k + 4].v.split(/\s+/).filter(Boolean), target: { lookup: r.lookup, name: r.name, self }, text: text.slice(r.from, toks[k + 4].e + 1) });
    }
    if (/^(addClass|removeClass|toggleClass)$/.test(t.v) && toks[k - 1]?.v === '.' && toks[k + 1]?.v === '(' && toks[k + 2]?.t === 'str') {
      const r = receiver(k - 1); if (!r) continue;
      m.classChanges.push({ ...loc(r.from, toks[k + 2].e), op: t.v.replace('Class', '') as ClassChange['op'], classes: toks[k + 2].v.split(/\s+/).filter(Boolean), target: { lookup: r.lookup, name: r.name }, text: text.slice(r.from, toks[k + 2].e + 1) });
    }
    if (t.v === 'style' && toks[k - 1]?.v === '.' && toks[k + 1]?.v === '.' && toks[k + 2]?.t === 'id' && toks[k + 3]?.v === '=' && toks[k + 4]?.v !== '=') {
      const r = receiver(k - 1); if (!r) continue;
      const self = r.global === 'this' ? selfAt(k) : undefined;
      m.styleChanges.push({ ...loc(r.from, toks[k + 2].e), prop: toks[k + 2].v.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()), target: { lookup: r.lookup, name: r.name, self }, text: text.slice(r.from, Math.min(src.end, text.indexOf('\n', r.from) < 0 ? src.end : text.indexOf('\n', r.from))).trim() });
    }
    if (toks[k + 1]?.v === '(' && toks[k - 1]?.v !== '.' && !NOT_CALLS.has(t.v) && toks[k - 1]?.v !== 'function') {
      const { fn, lis } = enclosing(k);
      m.calls.push({ ...loc(t.s, t.e), name: t.v, inFn: fn, inListener: lis });
    }
  }
  // top-level variables (for the dependencies of components)
  let depth = 0;
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.t === 'p' && (t.v === '{' || t.v === '(' || t.v === '[')) depth++;
    else if (t.t === 'p' && (t.v === '}' || t.v === ')' || t.v === ']')) depth = Math.max(0, depth - 1);
    else if (depth === 0 && t.t === 'id' && /^(const|let|var)$/.test(t.v) && toks[k + 1]?.t === 'id') m.globals.push({ name: toks[k + 1].v, loc: loc(t.s, toks[k + 1].e) });
  }
}

function untilStatementEnd(toks: Tok[], j: number): number {
  let d = 0;
  for (let k = j; k < toks.length; k++) {
    const v = toks[k].t === 'p' ? toks[k].v : '';
    if (v === '(' || v === '[' || v === '{') d++;
    else if (v === ')' || v === ']' || v === '}') { if (d === 0) return Math.max(j, k - 1); d--; }
    else if ((v === ';' || v === ',') && d === 0) return Math.max(j, k - 1);
  }
  return toks.length - 1;
}

/** Calls made by a piece of inline handler code (`onclick="save(); log('x')"`). */
export function callsIn(code: string): string[] {
  const toks = tokenize(code);
  return [...new Set(toks.filter((t, k) => t.t === 'id' && toks[k + 1]?.v === '(' && toks[k - 1]?.v !== '.' && !NOT_CALLS.has(t.v)).map((t) => t.v))];
}

/** The JavaScript of a page: linked scripts, <script> blocks and on…="" attributes. */
export function jsModel(dom: Dom, pagePath: string, files: { path: string; content: string }[], resolve: (page: string, href: string) => string): JsModel {
  const m: JsModel = { sources: [], lookups: [], listeners: [], classChanges: [], styleChanges: [], functions: [], calls: [], inline: [], globals: [], missing: [] };
  const pageStarts = lineStarts(dom.text);
  for (const el of dom.all) {
    if (el.tag !== 'script') continue;
    const type = el.attrs.find((a) => a.name.toLowerCase() === 'type')?.value || '';
    if (type && !/javascript|module|^$/.test(type)) continue;
    const module = type === 'module';
    const srcAttr = el.attrs.find((a) => a.name.toLowerCase() === 'src')?.value;
    if (srcAttr) {
      const path = resolve(pagePath, srcAttr);
      const f = files.find((x) => x.path === path) || files.find((x) => x.path.split('/').pop() === path.split('/').pop());
      if (!f) { if (!/^([a-z][\w+.-]*:|\/\/)/i.test(srcAttr)) m.missing.push(srcAttr); continue; }
      const src: ScriptSource = { kind: 'external', path: f.path, start: 0, end: f.content.length, el, module };
      m.sources.push(src);
      scan(f.content, src, m.sources.length - 1, m, lineStarts(f.content));
    } else {
      const src: ScriptSource = { kind: 'internal', path: pagePath, start: el.innerStart, end: el.innerEnd, el, module };
      m.sources.push(src);
      scan(dom.text, src, m.sources.length - 1, m, pageStarts);
    }
  }
  for (const el of dom.all) for (const a of el.attrs) {
    if (!/^on[a-z]+$/i.test(a.name) || !a.value) continue;
    const re = new RegExp(`(^|\\s)${reEsc(a.name)}\\s*=\\s*(["'])`, 'i');
    const mm = re.exec(dom.text.slice(el.attrStart, el.attrEnd));
    const at = mm ? el.attrStart + mm.index + mm[0].length : el.start;
    m.inline.push({ path: pagePath, start: at, end: at + a.value.length, line: lineAt(pageStarts, at), el, event: a.name.slice(2).toLowerCase(), code: a.value, calls: callsIn(a.value) });
  }
  return m;
}
