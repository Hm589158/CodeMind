/**
 * Edits that connect HTML, CSS and JavaScript, written as small splices into the files where the code already is:
 * unrelated code, comments and formatting are never touched, and existing code is never merged, moved or copied.
 *
 * - Scope: new CSS / JavaScript is for one element, a class, an id, a tag or any selector, and says which elements
 *   it affects.
 * - Placement: new code goes inline (`style=""`, `onclick=""`), into a `<style>` / `<script>` of the page (an
 *   existing one or a new one) or into a stylesheet / script file (created and linked when needed).
 * - Every result is checked: an edit that would leave a file more broken than before is refused, with a reason,
 *   so what the user typed is kept and nothing is lost.
 */
import { attr, parseHtml, type El } from './dom';
import { cssProblems, valueRange, resolvePath, type DeclSpan, type Rule } from './css';
import { tokenize } from './js';
import { select, isValidSelector, type Match } from './selector';
import type { WebModel } from './model';

export interface FileEdit { path: string; content: string }
export type Scope = { kind: 'element' } | { kind: 'class'; name: string } | { kind: 'id'; name: string } | { kind: 'tag'; name: string } | { kind: 'custom'; selector: string };
export type Place = { kind: 'external'; path: string } | { kind: 'internal'; block?: number } | { kind: 'inline' };
export interface EditResult { edits: FileEdit[]; warnings: string[]; error?: string; selector?: string }

const esc = (s: string) => s.replace(/([^\w-])/g, '\\$1');

// ---------------------------------------------------------------- splices

/** Collects splices per file and applies them all at once (offsets refer to the files as they were read). */
export class Patch {
  private sp = new Map<string, { s: number; e: number; t: string; seq: number }[]>();
  private seq = 0;
  constructor(private files: { path: string; content: string }[]) {}
  text(path: string): string | undefined { return this.files.find((f) => f.path === path)?.content; }
  splice(path: string, s: number, e: number, t: string) { const l = this.sp.get(path) || []; l.push({ s, e, t, seq: this.seq++ }); this.sp.set(path, l); }
  insert(path: string, at: number, t: string) { this.splice(path, at, at, t); }
  /** forget the splices made inside [s, e) (that part of the file is about to be replaced as a whole) */
  dropWithin(path: string, s: number, e: number) { const l = this.sp.get(path); if (l) this.sp.set(path, l.filter((x) => x.s < s || x.e > e)); }
  get empty() { return !this.sp.size; }
  build(): FileEdit[] {
    const out: FileEdit[] = [];
    for (const [path, list] of this.sp) {
      let text = this.text(path) ?? '';
      // from the end, so earlier offsets stay right; inserts at one place keep the order they were made in
      for (const x of [...list].sort((a, b) => b.s - a.s || b.e - a.e || b.seq - a.seq)) text = text.slice(0, x.s) + x.t + text.slice(x.e);
      out.push({ path, content: text });
    }
    return out;
  }
}

// ---------------------------------------------------------------- checks

const PAIR: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
/** Unmatched brackets in JavaScript code (strings, comments and regular expressions are skipped). */
const bracketProblems = (code: string) => {
  let n = 0; const st: string[] = [];
  for (const t of tokenize(code)) {
    if (t.t !== 'p') continue;
    if (t.v === '(' || t.v === '[' || t.v === '{') st.push(t.v);
    else if (PAIR[t.v] && st.pop() !== PAIR[t.v]) n++;
  }
  return n + st.length;
};
function problems(path: string, text: string): number {
  if (/\.css$/i.test(path)) return cssProblems(text);
  if (/\.(m?js|cjs)$/i.test(path)) return bracketProblems(text);
  if (/\.html?$/i.test(path)) {
    const d = parseHtml(text);
    let n = d.issues.length;
    for (const el of d.all) {
      if (el.tag === 'style') n += cssProblems(text, el.innerStart, el.innerEnd);
      if (el.tag === 'script' && !attr(el, 'src')) n += bracketProblems(text.slice(el.innerStart, el.innerEnd));
    }
    return n;
  }
  return 0;
}
/** Refuses edits that make a file more broken than it was (a broken file can still be edited without making it worse). */
export function checkEdits(files: { path: string; content: string }[], edits: FileEdit[]): string | undefined {
  for (const e of edits) {
    const before = files.find((f) => f.path === e.path)?.content ?? '';
    if (problems(e.path, e.content) > problems(e.path, before)) return `This change would break the code of ${e.path} (unbalanced brackets or tags), so it was not made. Check what you typed.`;
  }
  return undefined;
}
export function done(p: Patch, files: { path: string; content: string }[], warnings: string[], selector?: string): EditResult {
  const edits = p.build();
  const error = checkEdits(files, edits);
  return error ? { edits: [], warnings, error, selector } : { edits, warnings, selector };
}

// ---------------------------------------------------------------- scope

export function newIdFor(m: WebModel, el: El): string {
  const text = m.dom.text.slice(el.innerStart, Math.min(el.innerEnd, el.innerStart + 80)).replace(/<[^>]*>/g, ' ');
  const base = (text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) || el.tag).replace(/^(\d)/, 'x$1');
  let id = base, n = 2;
  while (m.dom.all.some((e) => e.id === id)) id = `${base}-${n++}`;
  return id;
}

/** The selector a scope stands for, and what the element needs for it (a new id or class). */
export function scopeSelector(m: WebModel, el: El, scope: Scope): { selector: string; addId?: string; addClass?: string } {
  switch (scope.kind) {
    case 'element': { if (el.id && m.dom.all.filter((e) => e.id === el.id).length === 1) return { selector: '#' + esc(el.id) }; const id = newIdFor(m, el); return { selector: '#' + id, addId: id }; }
    case 'id': return { selector: '#' + esc(scope.name), addId: el.id === scope.name ? undefined : scope.name };
    case 'class': { const c = scope.name.replace(/^\./, '').trim(); return { selector: '.' + esc(c), addClass: el.classes.includes(c) ? undefined : c }; }
    case 'tag': return { selector: scope.name.toLowerCase() };
    case 'custom': return { selector: scope.selector.trim() };
  }
}

/** Elements a selector affects (with the element about to get a new class or id counted in). */
export function affected(m: WebModel, el: El, scope: Scope): { el: El; match: Match }[] {
  const s = scopeSelector(m, el, scope);
  if (!isValidSelector(s.selector)) return [];
  const hits = select(m.dom, s.selector);
  if ((s.addId || s.addClass) && !hits.some((h) => h.el === el)) hits.push({ el, match: 'yes' });
  if (scope.kind === 'element') return [{ el, match: 'yes' }];
  return hits.sort((a, b) => a.el.order - b.el.order);
}

/** Give the element an id / a class (in its opening tag). */
export function addToTag(p: Patch, m: WebModel, el: El, name: 'id' | 'class', value: string) {
  const path = m.page.path;
  if (name === 'class') {
    const r = valueRange(m.dom.text, el, 'class');
    if (r) { p.insert(path, r[1], (r[1] > r[0] ? ' ' : '') + value); return; }
  } else if (attr(el, 'id') !== undefined) {
    const r = valueRange(m.dom.text, el, 'id');
    if (r) { p.splice(path, r[0], r[1], value); return; }
  }
  p.insert(path, el.attrEnd, `${/\s$/.test(m.dom.text.slice(el.attrStart, el.attrEnd)) ? '' : ' '}${name}="${value}"`);
}

// ---------------------------------------------------------------- layout helpers

const lineIndent = (text: string, at: number) => /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', at - 1) + 1))![0];
/** Insert a block before a closing tag (`</head>`, `</style>`…) on its own line, indented like its siblings. */
function beforeClose(text: string, at: number, block: string, childIndent?: string): { at: number; text: string } {
  const lineStart = text.lastIndexOf('\n', at - 1) + 1;
  const lead = text.slice(lineStart, at);
  if (!lead.trim()) {
    const ind = childIndent ?? lead + '  ';
    return { at: lineStart, text: block.split('\n').map((l) => (l ? ind + l : l)).join('\n') + '\n' };
  }
  const ind = childIndent ?? lineIndent(text, at) + '  ';
  return { at, text: '\n' + block.split('\n').map((l) => (l ? ind + l : l)).join('\n') + '\n' + lineIndent(text, at) };
}
function headClose(m: WebModel): number | null { const h = m.dom.all.find((e) => e.tag === 'head'); return h && h.closed ? h.innerEnd : null; }
function bodyClose(m: WebModel): number | null { const b = m.dom.all.find((e) => e.tag === 'body'); return b && b.closed ? b.innerEnd : null; }

export function ruleText(selector: string, decls: { prop: string; value: string }[], indent = '  '): string {
  const kept = decls.filter((d) => d.prop.trim() && d.value.trim());
  return `${selector} {\n${kept.map((d) => `${indent}${d.prop.trim()}: ${d.value.trim()};`).join('\n')}${kept.length ? '\n' : ''}}`;
}

/** The <style> (or <script> without src) elements of the page, in order. */
export const styleBlocks = (m: WebModel) => m.dom.all.filter((e) => e.tag === 'style');
export const scriptBlocks = (m: WebModel) => m.dom.all.filter((e) => e.tag === 'script' && attr(e, 'src') === undefined && !/json|template|text\/(?!javascript)/i.test(attr(e, 'type') || ''));

const relHref = (page: string, path: string) => { const d = page.includes('/') ? page.slice(0, page.lastIndexOf('/') + 1) : ''; return path.startsWith(d) ? path.slice(d.length) : '../'.repeat(d.split('/').length - 1) + path; };

/** Link a stylesheet / script file to the page when it is not yet (a <link> in <head>, a <script> before </body>). */
export function link(p: Patch, m: WebModel, kind: 'css' | 'js', path: string, warnings: string[]) {
  const linked = kind === 'css'
    ? m.css.sources.some((s) => s.kind === 'external' && s.path === path) || m.dom.all.some((e) => e.tag === 'link' && resolvePath(m.page.path, attr(e, 'href') || '') === path)
    : m.dom.all.some((e) => e.tag === 'script' && resolvePath(m.page.path, attr(e, 'src') || '') === path);
  if (linked) return;
  const href = relHref(m.page.path, path);
  const tag = kind === 'css' ? `<link rel="stylesheet" href="${href}">` : `<script src="${href}"></script>`;
  const at = kind === 'css' ? headClose(m) : bodyClose(m);
  if (at !== null) { const b = beforeClose(m.dom.text, at, tag); p.insert(m.page.path, b.at, b.text); }
  else if (kind === 'css') p.insert(m.page.path, 0, tag + '\n');
  else p.insert(m.page.path, m.dom.text.length, (m.dom.text.endsWith('\n') ? '' : '\n') + tag + '\n');
  warnings.push(`${path} is now linked to the page.`);
}

/** Append a block of code to a file (a blank line between it and what is there). */
export function appendToFile(p: Patch, path: string, block: string) {
  const cur = p.text(path) ?? '';
  const trimmed = cur.replace(/\s+$/, '');
  p.splice(path, trimmed.length, cur.length, (trimmed ? '\n\n' : '') + block + '\n');
}

/** Insert code at the end of a <style> / <script> block, indented like the code already in it. */
export function appendToBlock(p: Patch, m: WebModel, el: El, block: string) {
  const text = m.dom.text;
  const inner = text.slice(el.innerStart, el.innerEnd);
  const firstCode = /\n([ \t]*)\S/.exec(inner)?.[1];
  const ind = firstCode ?? lineIndent(text, el.start) + '  ';
  if (!inner.trim()) { p.splice(m.page.path, el.innerStart, el.innerEnd, '\n' + block.split('\n').map((l) => (l ? ind + l : l)).join('\n') + '\n' + lineIndent(text, el.start)); return; }
  const lastCode = el.innerStart + inner.replace(/\s+$/, '').length;
  p.insert(m.page.path, lastCode, '\n\n' + block.split('\n').map((l) => (l ? ind + l : l)).join('\n'));
}

/** A new <style> / <script> in the page. */
export function newBlock(p: Patch, m: WebModel, tag: 'style' | 'script', block: string) {
  const at = tag === 'style' ? headClose(m) : bodyClose(m);
  const body = `<${tag}>\n${block.split('\n').map((l) => (l ? '  ' + l : l)).join('\n')}\n</${tag}>`;
  if (at !== null) { const b = beforeClose(m.dom.text, at, body); p.insert(m.page.path, b.at, b.text); }
  else if (tag === 'style') p.insert(m.page.path, 0, body + '\n');
  else p.insert(m.page.path, m.dom.text.length, (m.dom.text.endsWith('\n') ? '' : '\n') + body + '\n');
}

// ---------------------------------------------------------------- declarations in place

export interface DeclEdit { prop: string; value: string; important?: boolean; /** index of the declaration it was in the rule (undefined: new) */ orig?: number }

/**
 * Change a rule's declarations where it is written, touching only what changed: a new value replaces the old one,
 * a removed declaration is taken out with its line, new ones are added after the last, indented like the others.
 */
export function patchDecls(p: Patch, text: string, path: string, rule: Pick<Rule, 'decls' | 'bodyStart' | 'bodyEnd'> & { inline?: boolean }, next: DeclEdit[]) {
  const old = rule.decls;
  const kept = new Set(next.filter((d) => d.orig !== undefined).map((d) => d.orig!));
  old.forEach((d, i) => {
    if (kept.has(i)) return;
    // removed: the whole line when it is alone on it
    let s = d.start, e = d.end;
    const ls = text.lastIndexOf('\n', s - 1) + 1;
    // a comment after it on the same line belongs to it
    if (!text.slice(ls, s).trim()) { const le = text.indexOf('\n', e); if (le >= 0 && !text.slice(e, le).replace(/\/\*[\s\S]*?\*\//g, '').trim()) { s = ls; e = le + 1; } }
    else if (rule.inline) { while (s > rule.bodyStart && /\s/.test(text[s - 1])) s--; }
    p.splice(path, s, e, '');
  });
  for (const n of next) {
    if (n.orig === undefined) continue;
    const d = old[n.orig]; if (!d) continue;
    const imp = n.important ?? d.important;
    if (n.prop.trim() !== d.prop) p.splice(path, d.start, d.start + d.prop.length, n.prop.trim());
    const want = n.value.trim();
    if (want !== d.value || imp !== d.important) {
      // the !important after the value goes with it
      const valEnd = d.important ? (/\s*!\s*important/i.exec(text.slice(d.valueEnd, d.end))?.[0].length ?? 0) + d.valueEnd : d.valueEnd;
      p.splice(path, d.valueStart, valEnd, want + (imp ? ' !important' : ''));
    }
  }
  const added = next.filter((d) => d.orig === undefined && d.prop.trim() && d.value.trim());
  if (!added.length) return;
  const decl = (d: DeclEdit) => `${d.prop.trim()}: ${d.value.trim()}${d.important ? ' !important' : ''};`;
  const last = [...old].reverse().find((_d, i) => kept.has(old.length - 1 - i));
  if (rule.inline) {
    // style="a: b": new declarations after the last one, separated by "; "
    const body = text.slice(rule.bodyStart, rule.bodyEnd);
    const tail = rule.bodyStart + body.replace(/\s+$/, '').length;
    const prefix = !body.trim() ? '' : /;\s*$/.test(body) ? ' ' : '; ';
    p.insert(path, tail, prefix + added.map(decl).join(' '));
    return;
  }
  const body = text.slice(rule.bodyStart, rule.bodyEnd);
  const multi = body.includes('\n');
  if (multi) {
    const ref = last || old[0];
    const ind = ref ? lineIndent(text, ref.start) : lineIndent(text, rule.bodyStart) + '  ';
    const at = last ? last.end : rule.bodyStart;
    const needSemi = last && text[last.end - 1] !== ';';
    p.insert(path, at, (needSemi ? ';' : '') + added.map((d) => '\n' + ind + decl(d)).join(''));
  } else if (last) {
    // one-line rule: `.a { b: c; }` → `.a { b: c; d: e; }`
    p.insert(path, last.end, (text[last.end - 1] !== ';' ? ';' : '') + ' ' + added.map(decl).join(' '));
  } else {
    p.insert(path, rule.bodyStart, ' ' + added.map(decl).join(' ') + (body.length ? '' : ' '));
  }
}

/** A property name and value that stay one declaration (no braces, no `;` outside strings and brackets). */
export function declProblem(prop: string, value: string): string | undefined {
  if (!/^(--[\w-]+|-?[a-zA-Z][\w-]*)$/.test(prop.trim())) return `"${prop}" is not a CSS property name.`;
  let depth = 0, q = '';
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = ''; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === '{' || c === '}' || (c === ';' && depth <= 0)) return `The value of ${prop.trim()} cannot contain "${c}".`;
  }
  return q || depth ? `The value of ${prop.trim()} has an unclosed ${q ? 'string' : 'bracket'}.` : undefined;
}
const declsProblem = (ds: { prop: string; value: string }[]) => ds.filter((d) => d.prop.trim() && d.value.trim()).map((d) => declProblem(d.prop, d.value)).find(Boolean);

/** Edit a rule (or a style="") where it is written. */
export function editRule(m: WebModel, rule: Rule, next: DeclEdit[]): EditResult {
  const bad = declsProblem(next);
  if (bad) return { edits: [], warnings: [], error: bad };
  const p = new Patch(m.files);
  const text = rule.source.path === m.page.path ? m.dom.text : p.text(rule.source.path) ?? '';
  patchDecls(p, text, rule.source.path, { ...rule, inline: rule.source.kind === 'inline' }, next);
  if (p.empty) return { edits: [], warnings: [] };
  return done(p, m.files, []);
}

/** Change the selector of a rule where it is written. */
export function editSelector(m: WebModel, rule: Rule, selector: string): EditResult {
  if (!isValidSelector(selector)) return { edits: [], warnings: [], error: `"${selector}" is not a valid CSS selector.` };
  if (rule.nested) return { edits: [], warnings: [], error: `"${rule.selector}" is written inside another rule (CSS nesting): change its selector in the code.` };
  const p = new Patch(m.files);
  const text = rule.source.path === m.page.path ? m.dom.text : p.text(rule.source.path) ?? '';
  const pre = text.slice(rule.start, rule.bodyStart - 1);
  p.splice(rule.source.path, rule.start, rule.start + pre.replace(/\s+$/, '').length, selector.trim());
  return done(p, m.files, []);
}

// ---------------------------------------------------------------- adding CSS

export interface AddCss { scope: Scope; place: Place; decls: { prop: string; value: string; important?: boolean }[] }

/** Add a style for a scope at a place: into the rule of that selector already there (when that ends the same), else a new rule. */
export function addCss(m: WebModel, el: El, o: AddCss): EditResult {
  const warnings: string[] = [];
  const p = new Patch(m.files);
  const decls = o.decls.filter((d) => d.prop.trim() && d.value.trim());
  const bad = declsProblem(decls);
  if (bad) return { edits: [], warnings, error: bad };
  if (o.place.kind === 'inline') {
    if (o.scope.kind !== 'element') return { edits: [], warnings, error: 'A style="" attribute styles one element only: choose "this element" or another place.' };
    if (!decls.length) return { edits: [], warnings, error: 'Add at least one property and value.' };
    const r = m.css.inline.get(el);
    if (r) {
      // a property the element already sets inline is changed there, not written twice
      const next: DeclEdit[] = r.decls.map((d, i) => ({ prop: d.prop, value: d.value, important: d.important, orig: i }));
      for (const d of decls) { const i = r.decls.findIndex((x) => x.prop.toLowerCase() === d.prop.trim().toLowerCase()); if (i >= 0) next[i] = { ...next[i], value: d.value, important: d.important }; else next.push(d); }
      patchDecls(p, m.dom.text, m.page.path, { ...r, inline: true }, next);
    } else p.insert(m.page.path, el.attrEnd, `${/\s$/.test(m.dom.text.slice(el.attrStart, el.attrEnd)) ? '' : ' '}style="${decls.map((d) => `${d.prop.trim()}: ${d.value.trim()}${d.important ? ' !important' : ''};`).join(' ').replace(/"/g, "'")}"`);
    return done(p, m.files, warnings, 'style=""');
  }
  const sc = scopeSelector(m, el, o.scope);
  if (!isValidSelector(sc.selector)) return { edits: [], warnings, error: `"${sc.selector}" is not a valid CSS selector.` };
  if (sc.addId) { if (m.dom.all.some((e) => e.id === sc.addId && e !== el)) warnings.push(`Another element already has the id "${sc.addId}".`); addToTag(p, m, el, 'id', sc.addId); warnings.push(`The element gets id="${sc.addId}".`); }
  if (sc.addClass) { addToTag(p, m, el, 'class', sc.addClass); warnings.push(`The element gets the class "${sc.addClass}".`); }
  // the selector is already written at this place: its properties go into that rule, not into a second one
  const into = sameRuleAt(m, sc.selector, o.place, decls.map((d) => d.prop.trim().toLowerCase()));
  if (into && decls.length) {
    const next: DeclEdit[] = into.decls.map((d, k) => ({ prop: d.prop, value: d.value, important: d.important, orig: k }));
    for (const d of decls) {
      const i = next.findIndex((x) => x.prop.toLowerCase() === d.prop.trim().toLowerCase());
      if (i >= 0) next[i] = { ...next[i], value: d.value.trim(), important: d.important }; else next.push({ prop: d.prop.trim(), value: d.value.trim(), important: d.important });
    }
    patchDecls(p, into.source.path === m.page.path ? m.dom.text : p.text(into.source.path) ?? '', into.source.path, into, next);
    warnings.push(`Added to the ${sc.selector} rule already in ${into.source.kind === 'external' ? into.source.path : 'the <style>'}.`);
    return done(p, m.files, warnings, sc.selector);
  }
  const block = ruleText(sc.selector, decls);
  placeCode(p, m, 'css', o.place, block, warnings);
  return done(p, m.files, warnings, sc.selector);
}

export function placeCode(p: Patch, m: WebModel, kind: 'css' | 'js', place: Place, block: string, warnings: string[]) {
  if (place.kind === 'external') {
    const exists = p.text(place.path) !== undefined;
    if (exists) appendToFile(p, place.path, block); else { p.splice(place.path, 0, 0, block + '\n'); warnings.push(`${place.path} is created.`); }
    link(p, m, kind, place.path, warnings);
  } else if (place.kind === 'internal') {
    const blocks = kind === 'css' ? styleBlocks(m) : scriptBlocks(m);
    const b = place.block !== undefined ? blocks[place.block] : undefined;
    if (b) appendToBlock(p, m, b, block); else newBlock(p, m, kind === 'css' ? 'style' : 'script', block);
  }
}

// ---------------------------------------------------------------- adding JavaScript

export interface AddJs { scope: Scope; place: Place; event: string; code: string }

export function listenerCode(selector: string, single: boolean, event: string, code: string, preventDefault = false): string {
  const body = [preventDefault ? 'event.preventDefault();' : '', code.trim() || `console.log('${event}');`].filter(Boolean).join('\n');
  if (single && /^#[\w-]+$/.test(selector)) {
    return `document.getElementById('${selector.slice(1)}').addEventListener('${event}', (event) => {\n${body.split('\n').map((l) => '  ' + l).join('\n')}\n});`;
  }
  const q = selector.replace(/'/g, "\\'");
  return `document.querySelectorAll('${q}').forEach((el) => {\n  el.addEventListener('${event}', (event) => {\n${body.split('\n').map((l) => '    ' + l).join('\n')}\n  });\n});`;
}

/** Add an event handler for a scope at a place. */
export function addJs(m: WebModel, el: El, o: AddJs): EditResult {
  const warnings: string[] = [];
  const p = new Patch(m.files);
  if (!/^[a-z][a-z0-9-]*$/i.test(o.event)) return { edits: [], warnings, error: `"${o.event}" is not an event name.` };
  if (o.place.kind === 'inline') {
    if (o.scope.kind !== 'element') return { edits: [], warnings, error: `An on${o.event}="" attribute is for one element only: choose "this element" or another place.` };
    if (attr(el, 'on' + o.event) !== undefined) return { edits: [], warnings, error: `The element already has on${o.event}="…": edit it in the list above.` };
    const code = (o.event === 'submit' ? 'event.preventDefault(); ' : '') + o.code.trim().replace(/\s*\n\s*/g, ' ');
    if (!code.trim()) return { edits: [], warnings, error: 'Write the code to run.' };
    p.insert(m.page.path, el.attrEnd, `${/\s$/.test(m.dom.text.slice(el.attrStart, el.attrEnd)) ? '' : ' '}on${o.event}="${code.replace(/"/g, '&quot;')}"`);
    return done(p, m.files, warnings);
  }
  const sc = scopeSelector(m, el, o.scope);
  if (!isValidSelector(sc.selector)) return { edits: [], warnings, error: `"${sc.selector}" is not a valid CSS selector.` };
  if (sc.addId) { addToTag(p, m, el, 'id', sc.addId); warnings.push(`The element gets id="${sc.addId}".`); }
  if (sc.addClass) { addToTag(p, m, el, 'class', sc.addClass); warnings.push(`The element gets the class "${sc.addClass}".`); }
  const single = o.scope.kind === 'element' || o.scope.kind === 'id';
  const block = listenerCode(sc.selector, single, o.event, o.code, o.event === 'submit');
  // the code must run after the element exists: a script in <head> without defer would find nothing
  if (o.place.kind === 'internal') {
    const b = o.place.block !== undefined ? scriptBlocks(m)[o.place.block] : undefined;
    if (b && b.start < el.start && attr(b, 'type') !== 'module') warnings.push('This <script> comes before the element: the code runs before the element exists. Put it at the end of <body> or wrap it in a DOMContentLoaded listener.');
  }
  const ext = o.place;
  if (ext.kind === 'external') {
    const s = m.dom.all.find((e) => e.tag === 'script' && resolvePath(m.page.path, attr(e, 'src') || '') === ext.path);
    if (s && s.start < el.start && attr(s, 'defer') === undefined && attr(s, 'type') !== 'module') warnings.push(`${ext.path} is loaded before the element without "defer": add defer to its <script> tag so the code finds the element.`);
  }
  placeCode(p, m, 'js', o.place, block, warnings);
  return done(p, m.files, warnings, sc.selector);
}

// ---------------------------------------------------------------- theme variables and local overrides

/** Add a global theme variable: into the existing `:root` rule where it is, else a new `:root` rule at a place. */
export function addThemeVar(m: WebModel, name: string, value: string, place: Place): EditResult {
  const n = name.trim().startsWith('--') ? name.trim() : '--' + name.trim().replace(/^-+/, '');
  if (!/^--[\w-]+$/.test(n)) return { edits: [], warnings: [], error: `"${name}" is not a valid variable name (it looks like --brand-color).` };
  const bad = declProblem(n, value);
  if (bad) return { edits: [], warnings: [], error: bad };
  const root = m.css.rules.find((r) => /^\s*:root\s*$/.test(r.selector) && !r.media);
  const p = new Patch(m.files);
  if (root) {
    if (root.decls.some((d) => d.prop === n)) return { edits: [], warnings: [], error: `${n} already exists: change its value in the list.` };
    const text = root.source.path === m.page.path ? m.dom.text : p.text(root.source.path) ?? '';
    patchDecls(p, text, root.source.path, root, [...root.decls.map((d, i) => ({ prop: d.prop, value: d.value, orig: i })), { prop: n, value }]);
  } else {
    if (place.kind === 'inline') return { edits: [], warnings: [], error: 'Theme variables go in a stylesheet or a <style> of the page.' };
    placeCode(p, m, 'css', place, ruleText(':root', [{ prop: n, value }]), []);
  }
  return done(p, m.files, []);
}

/**
 * Set a property for this element only, without changing a rule other elements share: in its style="" when the
 * place is inline, else in a rule for its id (the existing one at that place, or a new one).
 */
export function overrideForElement(m: WebModel, el: El, decls: { prop: string; value: string }[], place: Place): EditResult {
  if (place.kind === 'inline') return addCss(m, el, { scope: { kind: 'element' }, place, decls });
  if (el.id) {
    const own = m.css.rules.find((r) => r.selector.trim() === '#' + el.id && !r.media && samePlace(r, place, m));
    if (own) {
      const next: DeclEdit[] = own.decls.map((d, k) => ({ prop: d.prop, value: d.value, important: d.important, orig: k }));
      for (const d of decls) {
        const i = own.decls.findIndex((x) => x.prop.toLowerCase() === d.prop.trim().toLowerCase());
        if (i >= 0) next[i] = { ...next[i], value: d.value }; else next.push({ prop: d.prop.trim(), value: d.value });
      }
      return editRule(m, own, next);
    }
  }
  return addCss(m, el, { scope: { kind: 'element' }, place, decls });
}
const normSel = (s: string) => s.replace(/\s+/g, ' ').replace(/\s*([>+~,])\s*/g, '$1').trim();
/**
 * The last plain rule of a selector at a place, when properties added to it end up exactly as they would in a new
 * rule appended there: no later rule at that place sets one of them.
 */
export function sameRuleAt(m: WebModel, selector: string, place: Place, props: string[]): Rule | undefined {
  if (place.kind === 'inline') return undefined;
  const sel = normSel(selector);
  const here = m.css.rules.filter((r) => r.source.kind !== 'inline' && samePlace(r, place, m));
  const t = [...here].reverse().find((r) => !r.media && !r.nested && normSel(r.selector) === sel);
  if (!t) return undefined;
  const later = here.filter((r) => r.start > t.start);
  return later.some((r) => r.decls.some((d) => props.includes(d.prop.toLowerCase()))) ? undefined : t;
}
function samePlace(r: Rule, place: Place, m: WebModel): boolean {
  if (place.kind === 'external') return r.source.kind === 'external' && r.source.path === place.path;
  if (place.kind === 'internal') return r.source.kind === 'internal' && (place.block === undefined ? false : styleBlocks(m)[place.block] === r.source.el);
  return false;
}

// ---------------------------------------------------------------- code in place

/** Replace a piece of code where it is (a handler body, an inline handler, a <style> text). */
export function replaceAt(m: WebModel, path: string, start: number, end: number, text: string): EditResult {
  const p = new Patch(m.files);
  p.splice(path, start, end, path === m.page.path && isInAttr(m, start) ? text.replace(/"/g, '&quot;') : text);
  return done(p, m.files, []);
}
const isInAttr = (m: WebModel, at: number) => m.dom.all.some((e) => at > e.attrStart && at < e.attrEnd);

/** Where new CSS / JavaScript can go for this page: files, its <style>/<script> blocks, inline. */
export function places(m: WebModel, kind: 'css' | 'js'): { place: Place; label: string; exists: boolean }[] {
  const out: { place: Place; label: string; exists: boolean }[] = [];
  const files = m.files.filter((f) => (kind === 'css' ? /\.css$/i.test(f.path) || f.lang === 'css' : /\.m?js$/i.test(f.path) || f.lang === 'javascript'));
  const linked = new Set(kind === 'css' ? m.css.sources.filter((s) => s.kind === 'external').map((s) => s.path) : m.js.sources.filter((s) => s.kind === 'external').map((s) => s.path));
  for (const f of [...files].sort((a, b) => Number(linked.has(b.path)) - Number(linked.has(a.path)))) out.push({ place: { kind: 'external', path: f.path }, label: f.path + (linked.has(f.path) ? '' : ' (will be linked)'), exists: true });
  if (!files.length) { const d = m.page.path.includes('/') ? m.page.path.slice(0, m.page.path.lastIndexOf('/') + 1) : ''; const path = d + (kind === 'css' ? 'style.css' : 'script.js'); out.push({ place: { kind: 'external', path }, label: `${path} (new file)`, exists: false }); }
  (kind === 'css' ? styleBlocks(m) : scriptBlocks(m)).forEach((b, i) => out.push({ place: { kind: 'internal', block: i }, label: `<${kind === 'css' ? 'style' : 'script'}> on line ${b.line}`, exists: true }));
  out.push({ place: { kind: 'internal' }, label: `new <${kind === 'css' ? 'style' : 'script'}> in the page`, exists: false });
  out.push({ place: { kind: 'inline' }, label: kind === 'css' ? 'style="" of the element' : 'on…="" attribute of the element', exists: false });
  return out;
}

export type { DeclSpan };
