/**
 * Components: a piece of a page (an element and everything inside it) together with the CSS that styles it, the
 * JavaScript that makes it work, the functions and variables that code needs, and what it still depends on
 * outside itself. A component can be edited, saved, exported and inserted again — each copy works on its own.
 */
import { parseHtml, descendants, attr, elLabel, type El } from './dom';
import { bestMatch, select, isValidSelector } from './selector';
import { readRules, resolvePath, findFile, themeVars, type Rule } from './css';
import { tokenize, callsIn } from './js';
import { elementJs, functionsUsed, type WebModel } from './model';
import { Patch, done, placeCode, scriptBlocks, type Place, type EditResult } from './edit';

export interface Component { name: string; html: string; css: string; js: string; created: number }
export type DepKind = 'function' | 'variable' | 'css-var' | 'element' | 'asset' | 'shared-rule' | 'library';
export interface Dependency { kind: DepKind; name: string; detail: string; resolved: boolean }
export interface Extraction {
  component: Component;
  elements: El[];
  rules: { rule: Rule; shared: boolean; others: number }[];
  statements: { path: string; line: number; text: string }[];
  functions: string[];
  events: string[];
  vars: string[];
  deps: Dependency[];
}

// ---------------------------------------------------------------- JavaScript statements

/** The top-level statements of a script (declarations, calls, listeners…), with any comment lines right above them. */
export function topStatements(text: string, from = 0, to = text.length): { start: number; end: number }[] {
  const toks = tokenize(text, from, to);
  const out: { start: number; end: number }[] = [];
  let depth = 0, s = -1;
  const nl = (a: number, b: number) => text.slice(a, b).includes('\n');
  for (let k = 0; k < toks.length; k++) {
    const tk = toks[k];
    if (s < 0) { if (tk.v === ';') continue; s = tk.s; }
    if (tk.t === 'p') { if ('([{'.includes(tk.v)) depth++; else if (')]}'.includes(tk.v)) depth = Math.max(0, depth - 1); }
    if (depth !== 0) continue;
    const next = toks[k + 1];
    let end = false;
    if (tk.v === ';') end = true;
    else if (!next) end = true;
    else if (nl(tk.e, next.s)) {
      // a new line ends the statement when what follows cannot continue it
      const cont = (next.t === 'p' && /^(\.|\?\.|\)|\]|,|;|\?|:|=>|[-+*/%=<>&|^!]=?|&&|\|\||\?\?|===?|!==?)$/.test(next.v)) || /^(else|catch|finally|in|of|instanceof)$/.test(next.v);
      const open = tk.t === 'p' && /^([-+*/%=<>&|^!,?:]|=>|&&|\|\||\?\?|===?|!==?|\.|\(|\[|\{)$/.test(tk.v);
      if (!cont && !open && !(tk.t === 'id' && /^(return|const|let|var|new|typeof|await|async|function|class|extends|throw|case|export|import|yield|delete|void)$/.test(tk.v) && next.t !== 'p')) end = true;
    }
    if (end) { out.push({ start: withComments(text, s, from), end: tk.e }); s = -1; }
  }
  return out;
}
function withComments(text: string, s: number, from: number): number {
  let start = s;
  for (;;) {
    const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    if (text.slice(lineStart, start).trim()) return start; // something else on the line
    const prevEnd = lineStart - 1;
    if (prevEnd < from) return start;
    const prevStart = text.lastIndexOf('\n', prevEnd - 1) + 1;
    const prev = text.slice(Math.max(prevStart, from), prevEnd);
    if (!/^\s*\/\//.test(prev)) return start;
    start = Math.max(prevStart, from) + (prev.length - prev.trimStart().length);
  }
}

const BUILTINS = new Set(['alert', 'confirm', 'prompt', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame', 'fetch', 'parseInt', 'parseFloat', 'Number', 'String', 'Boolean', 'Array', 'Object', 'Symbol', 'BigInt', 'Date', 'RegExp', 'Error', 'Promise', 'Map', 'Set', 'WeakMap', 'WeakSet', 'isNaN', 'isFinite', 'encodeURIComponent', 'decodeURIComponent', 'encodeURI', 'decodeURI', 'structuredClone', 'queueMicrotask', 'atob', 'btoa', 'getComputedStyle', 'matchMedia', 'require', 'Intl', 'URL', 'URLSearchParams', 'FormData', 'Event', 'CustomEvent', 'Image', 'Audio']);
const SKIP_TAGS = new Set(['html', 'head', 'body', 'script', 'style', 'meta', 'link', 'title', 'base', 'template', 'noscript']);

const sourceText = (m: WebModel, path: string) => (path === m.page.path ? m.dom.text : findFile(m.files, path)?.content ?? m.files.find((f) => f.path === path)?.content ?? '');
const lineOf = (text: string, at: number) => { let n = 1; for (let i = 0; i < at && i < text.length; i++) if (text.charCodeAt(i) === 10) n++; return n; };

/** Remove the indentation the first line had in the page from every line. */
function dedent(text: string, indent: string): string {
  if (!indent) return text;
  return text.split('\n').map((l, i) => (i && l.startsWith(indent) ? l.slice(indent.length) : l)).join('\n');
}
const lineIndent = (text: string, at: number) => /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', at - 1) + 1))![0];
const indentAll = (text: string, pad: string) => text.split('\n').map((l) => (l.trim() ? pad + l : l)).join('\n');
const universal = (sel: string) => sel.split(',').every((s) => /^\s*\*(\s*::?[\w-]+(\([^)]*\))?)*\s*$/.test(s));
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'component';

// ---------------------------------------------------------------- extraction

/** Everything an element and its contents need: the component and what it depends on. */
export function extract(m: WebModel, el: El, name?: string): Extraction {
  const elements = [el, ...descendants(el)];
  const inside = new Set(elements);
  const deps: Dependency[] = [];
  const html = dedent(m.dom.text.slice(el.start, el.end), lineIndent(m.dom.text, el.start));

  // CSS: every rule that styles an element of the component, written as it is (inside its @media)
  const rules: Extraction['rules'] = [];
  for (const r of m.css.rules) {
    if (r.source.kind === 'inline') continue;
    if (!elements.some((e) => bestMatch(r.selector, e, m.dom))) continue;
    if (universal(r.selector)) { deps.push({ kind: 'shared-rule', name: r.selector, detail: 'A page-wide rule (it styles every element) is left out.', resolved: true }); continue; }
    const others = m.dom.all.filter((e) => !inside.has(e) && bestMatch(r.selector, e, m.dom)).length;
    rules.push({ rule: r, shared: others > 0, others });
    if (others) deps.push({ kind: 'shared-rule', name: r.selector, detail: `Also styles ${others} element${others === 1 ? '' : 's'} outside the component.`, resolved: true });
  }
  const ruleCss = rules.map(({ rule }) => {
    const text = sourceText(m, rule.source.path).slice(rule.start, rule.end).trim();
    return rule.media && /^@/.test(rule.media) && rule.media.split('@').length === 2 ? `${rule.media} {\n${indentAll(text, '  ')}\n}` : text;
  });
  // theme variables used by those rules or by style="" inside the component
  const used = new Set<string>();
  for (const t of [...ruleCss, html]) for (const v of t.matchAll(/var\(\s*(--[\w-]+)/g)) used.add(v[1]);
  const theme = themeVars(m.css);
  const rootDecls: string[] = [];
  for (const v of used) {
    const def = theme.find((x) => x.decl.prop === v);
    const local = rules.some(({ rule }) => rule.decls.some((d) => d.prop === v));
    if (def) rootDecls.push(`  ${v}: ${def.decl.value};`);
    else if (!local) deps.push({ kind: 'css-var', name: v, detail: 'Used but not defined anywhere: the value falls back or is empty.', resolved: false });
  }
  const css = [rootDecls.length ? `:root {\n${rootDecls.join('\n')}\n}` : '', ...ruleCss].filter(Boolean).join('\n\n');

  // JavaScript: the top-level statements that reach the component, and what they need
  const relevant: { path: string; start: number; end: number }[] = [];
  const fnNames = new Set<string>();
  const events = new Set<string>();
  for (const e of elements) {
    const j = elementJs(m, e);
    for (const x of j.listeners) { relevant.push(x.l); events.add(x.l.event); x.fns.forEach((f) => fnNames.add(f.name)); }
    for (const x of j.lookups) relevant.push(x.lk);
    for (const x of j.classChanges) relevant.push(x.c);
    for (const x of j.styleChanges) relevant.push(x.c);
    for (const h of j.inline) { events.add(h.event); h.fns.forEach((f) => fnNames.add(f.name)); }
  }
  for (const f of m.js.functions) if (fnNames.has(f.name)) relevant.push(f);
  type Stmt = { path: string; start: number; end: number; text: string; src: number };
  const all: Stmt[] = [];
  m.js.sources.forEach((s, i) => {
    const text = sourceText(m, s.path);
    for (const st of topStatements(text, s.start, s.end)) all.push({ path: s.path, ...st, text: text.slice(st.start, st.end), src: i });
  });
  const chosen = new Set<Stmt>();
  const pick = (path: string, start: number, end: number) => { for (const st of all) if (st.path === path && st.start <= start && end <= st.end) chosen.add(st); };
  for (const r of relevant) pick(r.path, r.start, r.end);
  // what the chosen code needs: functions it calls, top-level variables it reads, the calls that start a chosen function
  const fnByName = new Map(m.js.functions.map((f) => [f.name, f] as const));
  const globals = new Map(m.js.globals.map((g) => [g.name, g.loc] as const));
  for (let round = 0; round < 6; round++) {
    const before = chosen.size;
    for (const st of [...chosen]) {
      for (const n of callsIn(st.text)) { const f = fnByName.get(n); if (f) { pick(f.path, f.start, f.end); fnNames.add(n); for (const g of functionsUsed(m, { names: [n] })) { pick(g.path, g.start, g.end); fnNames.add(g.name); } } }
      for (const t of tokenize(st.text)) if (t.t === 'id') { const g = globals.get(t.v); if (g && !(g.path === st.path && st.start <= g.start && g.end <= st.end)) pick(g.path, g.start, g.end); }
    }
    for (const c of m.js.calls) if (!c.inFn && !c.inListener && fnNames.has(c.name)) pick(c.path, c.start, c.end);
    if (chosen.size === before) break;
  }
  const statements = [...chosen].sort((a, b) => a.src - b.src || a.start - b.start);
  const js = statements.map((s) => s.text.trim()).join('\n\n');

  // what is still outside: functions that are not there, elements the code looks for elsewhere, files, libraries
  const defined = new Set([...fnNames, ...[...chosen].flatMap((s) => [...s.text.matchAll(/\b(?:function\s+|(?:const|let|var)\s+)([\w$]+)/g)].map((x) => x[1]))]);
  const inlineCalls = elements.flatMap((e) => e.attrs.filter((a) => /^on/i.test(a.name)).flatMap((a) => callsIn(a.value || '')));
  for (const n of new Set([...callsIn(js), ...inlineCalls])) {
    if (defined.has(n) || BUILTINS.has(n) || n === '$' || n === 'jQuery') continue;
    deps.push({ kind: 'function', name: n + '()', detail: fnByName.has(n) ? 'Defined in the page but not taken along.' : 'Called but not defined in the project (a library, or a mistake).', resolved: false });
  }
  if (/(^|[^\w$.])(\$|jQuery)\s*\(/.test(js)) {
    const lib = m.dom.all.find((e) => e.tag === 'script' && /jquery/i.test(attr(e, 'src') || ''));
    deps.push({ kind: 'library', name: 'jQuery', detail: lib ? `Loaded by ${attr(lib, 'src')}: the page that uses the component needs it too.` : 'The code uses $() but the page does not load jQuery.', resolved: !!lib });
  }
  const seenSel = new Set<string>();
  for (const lk of m.js.lookups) {
    if (!statements.some((s) => s.path === lk.path && s.start <= lk.start && lk.end <= s.end)) continue;
    if (!lk.selector || !lk.global || seenSel.has(lk.selector) || !isValidSelector(lk.selector)) continue;
    seenSel.add(lk.selector);
    const found = select(m.dom, lk.selector).map((x) => x.el);
    if (found.some((e) => inside.has(e))) continue;
    deps.push({ kind: 'element', name: lk.selector, detail: found.length ? `The code also uses ${elLabel(found[0])}, which is outside the component.` : 'The code looks for it, but no element of the page matches.', resolved: false });
  }
  for (const v of m.js.globals) if (!statements.some((s) => s.path === v.loc.path && s.start <= v.loc.start && v.loc.end <= s.end) && new RegExp(`(^|[^\\w$.])${v.name.replace(/\$/g, '\\$')}\\b`).test(js) && !defined.has(v.name)) deps.push({ kind: 'variable', name: v.name, detail: 'A top-level variable of the page.', resolved: false });
  // files: images, links, url() in the CSS
  const refs = new Set<string>();
  for (const e of elements) for (const a of ['src', 'href', 'poster', 'data']) { const v = attr(e, a); if (v && !/^(#|[a-z][\w+.-]*:|\/\/)/i.test(v)) refs.add(v); }
  for (const u of css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) if (!/^(data:|[a-z][\w+.-]*:|\/\/|#)/i.test(u[1])) refs.add(u[1]);
  for (const r of refs) {
    const p = resolvePath(m.page.path, r);
    const ok = m.files.some((f) => f.path === p);
    deps.push({ kind: 'asset', name: r, detail: ok ? 'A file of the project: copy it along when the component is used elsewhere.' : 'Not in the project.', resolved: ok });
  }
  const vars = [...used];
  return {
    component: { name: name || defaultName(el), html, css, js, created: Date.now() },
    elements, rules, statements: statements.map((s) => ({ path: s.path, line: lineOf(sourceText(m, s.path), s.start), text: s.text })),
    functions: [...fnNames], events: [...events], vars, deps,
  };
}
const defaultName = (el: El) => el.id || el.classes[0] || el.tag;

/** A complete page showing the component on its own (for the preview and the HTML export). */
export function standalone(c: Component): string {
  return `<!doctype html>\n<html>\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${c.name.replace(/[<&]/g, '')}</title>\n<style>\n${c.css.replace(/<\/style/gi, '<\\/style')}\n</style>\n</head>\n<body>\n${c.html}\n${c.js.trim() ? `<script>\n${c.js.replace(/<\/script/gi, '<\\/script')}\n</script>\n` : ''}</body>\n</html>\n`;
}

/** A component (or a list of them) read back from an exported file; null when the file is not one. */
export function parseComponents(text: string): Component[] | null {
  let data: unknown;
  try { data = JSON.parse(text); } catch { return null; }
  const list = Array.isArray(data) ? data : (data as { components?: unknown })?.components ? (data as { components: unknown[] }).components : [data];
  const out: Component[] = [];
  for (const x of list) {
    const c = x as Partial<Component>;
    if (!c || typeof c.html !== 'string' || typeof c.name !== 'string') return null;
    out.push({ name: c.name.slice(0, 80), html: c.html, css: typeof c.css === 'string' ? c.css : '', js: typeof c.js === 'string' ? c.js : '', created: typeof c.created === 'number' ? c.created : Date.now() });
  }
  return out.length ? out : null;
}

// ---------------------------------------------------------------- inserting a copy

/** The top-level blocks of a stylesheet (`rule {…}` or `@media … {…}`). */
function cssBlocks(css: string): string[] {
  const out: string[] = [];
  let i = 0, start = 0, depth = 0, q = '';
  while (i < css.length) {
    const c = css[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = ''; i++; continue; }
    if (css.startsWith('/*', i)) { const e = css.indexOf('*/', i + 2); i = e < 0 ? css.length : e + 2; if (depth === 0 && !css.slice(start, i).replace(/\/\*[\s\S]*?\*\//g, '').trim()) start = i; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === '{') depth++;
    else if (c === '}' && depth > 0 && --depth === 0) { out.push(css.slice(start, i + 1).trim()); start = i + 1; }
    i++;
  }
  return out.filter(Boolean);
}
const norm = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').replace(/\s+/g, '');
const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ID_ATTRS = ['id', 'for', 'form', 'list', 'headers', 'aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-owns', 'aria-activedescendant', 'aria-details', 'aria-errormessage'];

export type Where = 'after' | 'before' | 'inside';
export interface InsertOptions { where: Where; cssPlace: Place; jsPlace: Place }

/**
 * Insert a copy of a component next to (or inside) an element. Ids that already exist in the page get a suffix;
 * CSS already in the project is not written again; JavaScript that already covers every copy (it works on all
 * matching elements) is not repeated, and the rest is wrapped so it works on this copy only.
 */
export function insertInstance(m: WebModel, c: Component, target: El, o: InsertOptions): EditResult & { instance?: string } {
  const warnings: string[] = [];
  const cdom = parseHtml(c.html);
  if (!cdom.root.children.length) return { edits: [], warnings, error: 'The component has no HTML element.' };
  if (o.where === 'inside' && (!target.closed || /^(img|input|br|hr|meta|link)$/.test(target.tag))) return { edits: [], warnings, error: `${elLabel(target)} cannot hold other elements.` };
  if (target.tag === 'html' || (target.tag === 'body' && o.where !== 'inside') || target.tag === 'head') return { edits: [], warnings, error: `Choose an element inside <body>${target.tag === 'body' ? ', or "inside"' : ''}.` };
  const pageIds = new Set(m.dom.all.map((e) => e.id).filter(Boolean) as string[]);
  const used = new Set(m.dom.all.map((e) => attr(e, 'data-cm-instance')).filter(Boolean) as string[]);
  const base = slug(c.name);
  let k = 2;
  const ids = cdom.all.map((e) => e.id).filter(Boolean) as string[];
  while (used.has(`${base}-${k}`) || ids.some((id) => pageIds.has(`${id}-${k}`))) k++;
  const inst = `${base}-${k}`;
  // only ids that would clash are renamed
  const rename = new Map(ids.filter((id) => pageIds.has(id)).map((id) => [id, `${id}-${k}`] as const));
  const renameIds = (s: string) => s.split(/(\s+)/).map((p) => rename.get(p) ?? p).join('');

  // JavaScript: what the page already runs for every copy stays as it is
  const pageJs = norm(m.js.sources.map((s) => sourceText(m, s.path).slice(s.start, s.end)).join('\n'));
  const stmts = c.js.trim() ? topStatements(c.js).map((r) => c.js.slice(r.start, r.end)) : [];
  const idRef = (s: string) => ids.some((id) => new RegExp(`(['"\`])${reEsc(id)}\\1|#${reEsc(id)}(?![\\w-])`).test(s));
  const covered = (s: string) => pageJs.includes(norm(s)) && !idRef(s) && !/\.(querySelector|getElementById)\s*\(/.test(s);
  const own = stmts.filter((s) => !covered(s));
  const ownFns = own.flatMap((s) => [...s.matchAll(/^\s*(?:async\s+)?function\s*\*?\s*([\w$]+)|^\s*(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*=>|[\w$]+\s*=>)/gm)].map((x) => x[1] || x[2]));
  const wrap = own.length > 0;
  const inlineFns = new Set<string>();

  // HTML of the copy: renamed ids and references, inline handlers that call this copy's functions, its marker
  const p0 = new Patch([{ path: 'c', content: c.html }]);
  for (const e of cdom.all) {
    for (const a of ID_ATTRS) { const r = attr(e, a) !== undefined ? valueAt(c.html, e, a) : null; if (r) { const v = c.html.slice(r[0], r[1]); const nv = renameIds(v); if (nv !== v) p0.splice('c', r[0], r[1], nv); } }
    const href = attr(e, 'href');
    if (href && href.startsWith('#') && rename.has(href.slice(1))) { const r = valueAt(c.html, e, 'href'); if (r) p0.splice('c', r[0], r[1], '#' + rename.get(href.slice(1))); }
    if (wrap) for (const a of e.attrs) {
      if (!/^on/i.test(a.name) || !a.value) continue;
      const calls = callsIn(a.value).filter((n) => ownFns.includes(n));
      if (!calls.length) continue;
      const r = valueAt(c.html, e, a.name); if (!r) continue;
      let v = c.html.slice(r[0], r[1]);
      for (const n of calls) { inlineFns.add(n); v = v.replace(new RegExp(`(^|[^\\w$.])${reEsc(n)}\\s*\\(`, 'g'), `$1${n}_${k}(`); }
      p0.splice('c', r[0], r[1], v);
    }
  }
  const rootEl = cdom.root.children[0];
  if (wrap) p0.insert('c', rootEl.attrEnd, ` data-cm-instance="${inst}"`);
  if (cdom.root.children.length > 1 && wrap) warnings.push('The component has several top-level elements: its code works inside the first one.');
  const html = p0.build()[0]?.content ?? c.html;

  const p = new Patch(m.files);
  const text = m.dom.text;
  if (o.where === 'inside') {
    const pad = lineIndent(text, target.start) + '  ';
    const before = text.slice(target.innerStart, target.innerEnd);
    const closePad = lineIndent(text, target.innerEnd);
    if (/\n[ \t]*$/.test(before)) p.insert(m.page.path, target.innerEnd - closePad.length, indentAll(html, pad) + '\n' + closePad.replace(/^[^\n]*\n/, ''));
    else p.insert(m.page.path, target.innerEnd, '\n' + indentAll(html, pad) + '\n' + lineIndent(text, target.start));
  } else {
    const pad = lineIndent(text, target.start);
    if (o.where === 'after') p.insert(m.page.path, target.end, '\n' + indentAll(html, pad).replace(/^[ \t]*/, pad));
    else p.insert(m.page.path, target.start, indentAll(html, pad).replace(/^[ \t]*/, '') + '\n' + pad);
  }

  // CSS: rules already in the project are not written twice; rules for renamed ids are written for the new ids
  const pageCss = norm(m.css.sources.filter((s) => s.kind !== 'inline').map((s) => sourceText(m, s.path).slice(s.start, s.end)).join('\n'));
  const theme = new Set(themeVars(m.css).map((v) => v.decl.prop));
  const outCss: string[] = [];
  for (const b of cssBlocks(c.css)) {
    if (/^:root\s*\{/.test(b)) {
      const missing = readRules(b, 0, b.length, { kind: 'internal', path: 'c', start: 0, end: b.length, order: 0 })[0]?.decls.filter((d) => !theme.has(d.prop)) || [];
      if (missing.length) outCss.push(`:root {\n${missing.map((d) => `  ${d.prop}: ${d.value};`).join('\n')}\n}`);
      continue;
    }
    let nb = b;
    for (const [from, to] of rename) nb = nb.replace(new RegExp(`#${reEsc(from)}(?![\\w-])`, 'g'), '#' + to);
    if (nb === b && pageCss.includes(norm(b))) continue;
    outCss.push(nb);
  }
  if (outCss.length) placeCode(p, m, 'css', o.cssPlace, `/* ${c.name}${rename.size ? ` (copy ${k})` : ''} */\n` + outCss.join('\n\n'), warnings);

  // JavaScript of this copy, limited to its own elements
  if (wrap) {
    if (o.jsPlace.kind === 'inline') return { edits: [], warnings, error: 'Choose a script file or a <script> for the code of the copy.' };
    let code = own.join('\n\n');
    for (const [from, to] of rename) code = code.replace(new RegExp(`(['"\`])${reEsc(from)}\\1`, 'g'), `$1${to}$1`).replace(new RegExp(`#${reEsc(from)}(?![\\w-])`, 'g'), '#' + to);
    // lookups of the copy's own elements are limited to the copy; elements outside it are still found in the page
    const mine = (sel: string) => !isValidSelector(sel) || select(cdom, sel).length > 0;
    const inCopy = (sel: string) => { let x = sel; for (const [from, to] of rename) x = x.replace(new RegExp(`#${reEsc(to)}(?![\\w-])`, 'g'), '#' + from); return mine(x); };
    code = code
      .replace(/\bdocument\.getElementById\(\s*(['"])([\w-]+)\1\s*\)/g, (x, _q, id: string) => (inCopy('#' + id) ? `$one('#${id}')` : x))
      .replace(/\bdocument\.getElementsByClassName\(\s*(['"])([\w\s-]+)\1\s*\)/g, (x, _q, cl: string) => { const sel = cl.trim().split(/\s+/).map((y) => '.' + y).join(''); return inCopy(sel) ? `$all('${sel}')` : x; })
      .replace(/\bdocument\.getElementsByTagName\(\s*(['"])([\w-]+)\1\s*\)/g, (x, _q, tg: string) => (inCopy(tg) ? `$all('${tg}')` : x))
      .replace(/\bdocument\.querySelector(All)?\(\s*(?:(['"])((?:(?!\2)[^\\]|\\.)*)\2\s*\))?/g, (x, all: string | undefined, _q: string | undefined, sel: string | undefined) => {
        // a selector written in the code: only when it is about the copy; one built at run time: the copy
        if (sel !== undefined && !inCopy(sel)) return x;
        return x.replace(/^document\.querySelector(All)?\(/, all ? '$all(' : '$one(');
      });
    if (/(^|[^\w$.])(\$|jQuery)\s*\(\s*['"]/.test(code)) warnings.push('jQuery lookups in the copied code are not limited to the new copy.');
    const expose = [...inlineFns].map((n) => `window.${n}_${k} = ${n};`).join('\n');
    const block = `// ${c.name} — copy ${k}: this code works on this copy only\n(() => {\n  const root = document.querySelector('[data-cm-instance="${inst}"]');\n  if (!root) return;\n  const $one = (s) => (root.matches(s) ? root : root.querySelector(s));\n  const $all = (s) => [...(root.matches(s) ? [root] : []), ...root.querySelectorAll(s)];\n${indentAll(code, '  ')}${expose ? '\n' + indentAll(expose, '  ') : ''}\n})();`;
    // the code must run after the copy exists
    if (o.jsPlace.kind === 'internal') {
      const b = o.jsPlace.block !== undefined ? scriptBlocks(m)[o.jsPlace.block] : undefined;
      if (b && b.start < target.start && attr(b, 'type') !== 'module') warnings.push('This <script> comes before the copy: its code runs before the copy exists. Put it at the end of <body>.');
    } else {
      const path = o.jsPlace.path;
      const s = m.dom.all.find((e) => e.tag === 'script' && resolvePath(m.page.path, attr(e, 'src') || '') === path);
      if (s && s.start < target.start && attr(s, 'defer') === undefined && attr(s, 'type') !== 'module') warnings.push(`${path} is loaded before the copy without "defer": add defer to its <script> tag.`);
    }
    placeCode(p, m, 'js', o.jsPlace, block, warnings);
  }
  if (rename.size) warnings.push(`Ids renamed in the copy: ${[...rename].map(([a, b]) => `${a} → ${b}`).join(', ')}.`);
  if (stmts.length && !own.length) warnings.push('The page\'s code already works on every copy, so no code was added.');
  return { ...done(p, m.files, warnings), instance: wrap ? inst : undefined };
}
/** where an attribute's value is in an element of a piece of HTML */
function valueAt(text: string, el: El, name: string): [number, number] | null {
  const open = text.slice(el.attrStart, el.attrEnd);
  const re = new RegExp(`(^|\\s)${reEsc(name)}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s"'=<>\`]+))`, 'i');
  const x = re.exec(open);
  if (!x) return null;
  const s = el.attrStart + x.index + x[0].length - x[2].length + (x[2][0] === '"' || x[2][0] === "'" ? 1 : 0);
  return [s, s + (x[3] ?? x[4] ?? x[5] ?? '').length];
}

// ---------------------------------------------------------------- suggestions

export interface Suggestion { el: El; elements: El[]; reason: string; kind: 'repeat' | 'behaviour' }

/** Parts of the page worth making a component: repeated structures, and elements sharing the same behaviour. */
export function suggestComponents(m: WebModel, limit = 6): Suggestion[] {
  const sig = (e: El, d: number): string => {
    const own = e.tag + e.classes.slice().sort().map((c) => '.' + c).join('');
    if (d <= 0) return own;
    return own + '(' + e.children.filter((x) => !SKIP_TAGS.has(x.tag)).map((x) => sig(x, d - 1)).join(',') + ')';
  };
  const groups = new Map<string, El[]>();
  for (const e of m.dom.all) {
    if (SKIP_TAGS.has(e.tag) || !e.children.length) continue;
    const s = sig(e, 3);
    groups.set(s, [...(groups.get(s) || []), e]);
  }
  const repeated = [...groups.values()].filter((g) => g.length >= 2);
  const inRepeat = new Set(repeated.flat());
  const out: Suggestion[] = [];
  for (const g of repeated) {
    // the outermost repeated structure, not each of its parts
    if (g.every((e) => { for (let a = e.parent; a; a = a.parent) if (inRepeat.has(a)) return true; return false; })) continue;
    const size = descendants(g[0]).length + 1;
    out.push({ el: g[0], elements: g, kind: 'repeat', reason: `${g.length} × the same structure (${size} elements): ${elLabel(g[0])}` });
  }
  for (const l of m.js.listeners) {
    const sel = l.target.lookup?.selector;
    if (!sel || sel.startsWith('#') || !isValidSelector(sel)) continue;
    const els = select(m.dom, sel).map((x) => x.el);
    if (els.length < 2) continue;
    const host = (e: El) => { for (let a: El | null = e; a; a = a.parent) if (inRepeat.has(a)) return a; return e.children.length ? e : e.parent || e; };
    const h = host(els[0]);
    if (out.some((s) => s.elements.includes(h))) continue;
    out.push({ el: h, elements: els, kind: 'behaviour', reason: `${els.length} elements share the "${l.event}" handler of ${sel}` });
  }
  return out.sort((a, b) => b.elements.length * (descendants(b.el).length + 1) - a.elements.length * (descendants(a.el).length + 1)).slice(0, limit);
}

/** Text of the lines of an exported HTML preview for a component that came from another page. */
export const componentSize = (c: Component) => parseHtml(c.html).all.length;
