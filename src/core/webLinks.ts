/**
 * Links between an HTML element and the project's CSS and JavaScript: the style rules that apply to it, the
 * scripts that use it, and the edits that connect them (new rules, event handlers, <link>/<script> tags).
 * Plain text functions, so they work on any file of the project and are easy to test.
 */
import { parseAttrs, serializeAttrs } from './htmlAttrs';
import { parseHtml } from './web/dom';
import { select, isValidSelector } from './web/selector';

export interface ElementRef { tag: string; id?: string; classes: string[] }
export interface Decl { prop: string; value: string }
export interface CssRule { selector: string; start: number; end: number; bodyStart: number; bodyEnd: number; decls: Decl[]; media?: string }
export interface JsRef { line: number; text: string }

export function elementRef(tag: string, attrs?: string): ElementRef {
  const a = parseAttrs(attrs);
  const id = a.find((x) => x.name === 'id')?.value || undefined;
  const classes = (a.find((x) => x.name === 'class')?.value || '').split(/\s+/).filter(Boolean);
  return { tag: tag.toLowerCase(), id, classes };
}

/** Selectors that pick this element, most specific first: #id, .class…, tag. */
export function selectorsFor(el: ElementRef): string[] {
  return [...(el.id ? ['#' + el.id] : []), ...el.classes.map((c) => '.' + c), el.tag];
}

// ---------------------------------------------------------------- CSS

function skipComment(css: string, i: number): number { const e = css.indexOf('*/', i + 2); return e < 0 ? css.length : e + 2; }

/** Top-level rules of a stylesheet (rules inside @media / @supports are included with their condition). */
export function parseCss(css: string, offset = 0, media?: string): CssRule[] {
  const out: CssRule[] = [];
  let i = 0, preStart = 0;
  while (i < css.length) {
    if (css.startsWith('/*', i)) { i = skipComment(css, i); if (css.slice(preStart, i).trim().startsWith('/*')) preStart = i; continue; }
    const ch = css[i];
    if (ch === '"' || ch === "'") { const e = css.indexOf(ch, i + 1); i = e < 0 ? css.length : e + 1; continue; }
    if (ch === ';') { preStart = i + 1; i++; continue; }
    if (ch === '}') { preStart = i + 1; i++; continue; }
    if (ch === '{') {
      let depth = 1, j = i + 1;
      while (j < css.length && depth) {
        if (css.startsWith('/*', j)) { j = skipComment(css, j); continue; }
        if (css[j] === '{') depth++; else if (css[j] === '}') depth--;
        j++;
      }
      const prelude = css.slice(preStart, i).replace(/\/\*[\s\S]*?\*\//g, '').trim();
      const body = css.slice(i + 1, j - 1);
      const lead = preStart + (css.slice(preStart, i).length - css.slice(preStart, i).trimStart().length);
      if (/^@(media|supports|layer|container)\b/.test(prelude)) out.push(...parseCss(body, offset + i + 1, prelude));
      else if (!prelude.startsWith('@')) out.push({ selector: prelude, start: offset + lead, end: offset + j, bodyStart: offset + i + 1, bodyEnd: offset + j - 1, decls: parseDecls(body), media });
      i = j; preStart = j;
      continue;
    }
    i++;
  }
  return out;
}

export function parseDecls(body: string): Decl[] {
  return body.replace(/\/\*[\s\S]*?\*\//g, '').split(';').map((d) => d.trim()).filter(Boolean)
    .map((d) => { const k = d.indexOf(':'); return k < 0 ? null : { prop: d.slice(0, k).trim(), value: d.slice(k + 1).trim() }; })
    .filter((d): d is Decl => !!d && !!d.prop);
}

/** Does one compound selector (`a.btn#x:hover`) select the element? */
function compoundMatches(comp: string, el: ElementRef): boolean {
  const c = comp.replace(/::?[\w-]+(\([^)]*\))?/g, '').replace(/\[[^\]]*\]/g, '').trim();
  if (!c) return false;
  const tag = c.match(/^[a-zA-Z][\w-]*|^\*/)?.[0];
  const ids = [...c.matchAll(/#([\w-]+)/g)].map((m) => m[1]);
  const classes = [...c.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
  if (tag && tag !== '*' && tag.toLowerCase() !== el.tag) return false;
  if (ids.some((x) => x !== el.id)) return false;
  if (classes.some((x) => !el.classes.includes(x))) return false;
  return !!(tag || ids.length || classes.length);
}

/** Does a selector list apply to the element (judging by the last part of each selector)? */
export function selectorMatches(selector: string, el: ElementRef): boolean {
  return selector.split(',').some((s) => {
    const parts = s.trim().split(/\s*[>+~]\s*|\s+/).filter(Boolean);
    return parts.length > 0 && compoundMatches(parts[parts.length - 1], el);
  });
}

export function rulesFor(css: string, el: ElementRef): CssRule[] {
  return parseCss(css).filter((r) => selectorMatches(r.selector, el));
}

/** The CSS text with one rule's declarations replaced (or the rule removed when none are left). */
export function setRuleDecls(css: string, rule: CssRule, decls: Decl[]): string {
  const kept = decls.filter((d) => d.prop.trim() && d.value.trim());
  const ind = (css.slice(0, rule.start).match(/([ \t]*)$/)?.[1] || '') ;
  if (!kept.length) {
    let s = rule.start, e = rule.end;
    while (s > 0 && /[ \t]/.test(css[s - 1])) s--;
    if (css[e] === '\n') e++;
    return css.slice(0, s) + css.slice(e);
  }
  const body = '\n' + kept.map((d) => `${ind}  ${d.prop.trim()}: ${d.value.trim()};`).join('\n') + '\n' + ind;
  return css.slice(0, rule.bodyStart) + body + css.slice(rule.bodyEnd);
}

/** The CSS text with a new rule appended. */
export function addRule(css: string, selector: string, decls: Decl[]): string {
  const kept = decls.filter((d) => d.prop.trim());
  const rule = `${selector} {\n${kept.map((d) => `  ${d.prop.trim()}: ${d.value.trim()};`).join('\n')}${kept.length ? '\n' : ''}}\n`;
  return (css.trimEnd() ? css.trimEnd() + '\n\n' : '') + rule;
}

// ---------------------------------------------------------------- JavaScript

/** Lines of a script that use the element: by id, by class, by tag in selectors. */
export function jsRefsFor(js: string, el: ElementRef): JsRef[] {
  const out: JsRef[] = [];
  const lines = js.split('\n');
  const strs = (l: string) => [...l.matchAll(/(["'`])((?:\\.|(?!\1).)*)\1/g)].map((m) => m[2]);
  lines.forEach((l, i) => {
    const byId = el.id && (new RegExp(`getElementById\\(\\s*["'\`]${el.id}["'\`]`).test(l));
    const byClass = el.classes.some((c) => new RegExp(`getElementsByClassName\\(\\s*["'\`]${c}["'\`]`).test(l));
    const bySel = /querySelector(All)?\s*\(|\$\s*\(/.test(l) && strs(l).some((s) => /^[\w.#\s>+~:[\]=*"'-]+$/.test(s) && selectorMatches(s, el));
    if (byId || byClass || bySel) out.push({ line: i + 1, text: l.trim() });
  });
  return out;
}

/** JavaScript that runs `code` when `event` happens on the element with this id. */
export function eventSnippet(id: string, event: string, code: string): string {
  const body = (code.trim() || `console.log('${event} on #${id}');`).split('\n').map((l) => '  ' + l).join('\n');
  return `document.getElementById('${id}').addEventListener('${event}', (event) => {\n${body}\n});\n`;
}

// ---------------------------------------------------------------- HTML

/** A new id for an element that has none: from its text or tag, not used elsewhere in the page. */
export function newId(html: string, tag: string, text?: string): string {
  const base = ((text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) || tag.toLowerCase()).replace(/^(\d)/, 'x$1');
  let id = base, n = 2;
  while (new RegExp(`\\bid=["']${id}["']`).test(html)) id = `${base}-${n++}`;
  return id;
}

/** Add or change one attribute in the opening tag that starts at `start`. */
export function setAttrAt(html: string, start: number, name: string, value: string | ((old: string | null) => string)): string {
  const m = html.slice(start).match(/^<\s*([A-Za-z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*?)(\s*\/?)>/);
  if (!m) return html;
  const attrs = parseAttrs(m[2]);
  const cur = attrs.find((a) => a.name === name);
  const v = typeof value === 'function' ? value(cur ? cur.value : null) : value;
  if (cur) cur.value = v; else attrs.push({ name, value: v });
  const tag = `<${m[1]} ${serializeAttrs(attrs)}${m[3].trim() ? ' /' : ''}>`;
  return html.slice(0, start) + tag + html.slice(start + m[0].length);
}

/** Make sure the page loads the stylesheet / script (adds <link> before </head>, <script> before </body>). */
export function ensureLinked(html: string, kind: 'css' | 'js', path: string): string {
  const esc = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (kind === 'css' && new RegExp(`<link[^>]+href=["']${esc}["']`, 'i').test(html)) return html;
  if (kind === 'js' && new RegExp(`<script[^>]+src=["']${esc}["']`, 'i').test(html)) return html;
  const tag = kind === 'css' ? `<link rel="stylesheet" href="${path}">` : `<script src="${path}"></script>`;
  const close = kind === 'css' ? /<\/head\s*>/i : /<\/body\s*>/i;
  const m = html.match(close);
  if (m && m.index !== undefined) {
    const lineStart = html.lastIndexOf('\n', m.index - 1) + 1;
    const lead = html.slice(lineStart, m.index);
    // closing tag on its own line: add the new tag on the line above, indented one step more
    if (!lead.trim()) return html.slice(0, lineStart) + `${lead}  ${tag}\n` + html.slice(lineStart);
    return html.slice(0, m.index) + tag + html.slice(m.index);
  }
  return kind === 'css' ? tag + '\n' + html : html.trimEnd() + '\n' + tag + '\n';
}

/** Stylesheets and scripts a page links to (local paths only). */
export function linkedFiles(html: string): { css: string[]; js: string[] } {
  const local = (p: string) => !/^(https?:)?\/\//.test(p) && !p.startsWith('data:');
  return {
    css: [...html.matchAll(/<link\b[^>]*\brel=["']?stylesheet["']?[^>]*>/gi)].map((m) => m[0].match(/href=["']([^"']+)["']/i)?.[1] || '').filter((p) => p && local(p)),
    js: [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)].map((m) => m[1]).filter(local),
  };
}

/** Elements of a page that a selector applies to: line and opening tag. */
export function elementsMatching(html: string, selector: string): { line: number; tag: string }[] {
  const short = (t: string) => (t.length > 70 ? t.slice(0, 67) + '…>' : t);
  // the page's element tree: descendant / child / sibling combinators, attributes and structural pseudo-classes
  if (isValidSelector(selector)) {
    const dom = parseHtml(html);
    return select(dom, selector).map(({ el }) => ({ line: el.line, tag: short(html.slice(el.start, el.openEnd)) }));
  }
  const out: { line: number; tag: string }[] = [];
  const re = /<([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (selectorMatches(selector, elementRef(m[1], m[2]))) out.push({ line: html.slice(0, m.index).split('\n').length, tag: short(m[0]) });
  }
  return out;
}

export const CSS_PROPS = ['color', 'background', 'background-color', 'font-size', 'font-weight', 'font-family', 'text-align', 'line-height', 'margin', 'padding', 'border', 'border-radius', 'width', 'height', 'max-width', 'display', 'flex-direction', 'gap', 'justify-content', 'align-items', 'grid-template-columns', 'position', 'top', 'left', 'opacity', 'box-shadow', 'cursor', 'transition', 'transform', 'text-decoration', 'overflow', 'z-index'];
export const EVENTS = ['click', 'input', 'change', 'submit', 'mouseover', 'mouseout', 'keydown', 'focus', 'blur', 'dblclick'];
