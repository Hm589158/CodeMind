/**
 * A tolerant HTML parser that keeps exact source offsets: the page as a tree of elements, each knowing where its
 * opening tag, content and closing tag are in the text. Invalid markup never throws — unclosed elements end where
 * their parent ends, stray closing tags are ignored — so the inspectors keep working while a page is being typed.
 */
import { parseAttrs, type Attr } from '../htmlAttrs';

export interface El {
  tag: string;
  attrs: Attr[];
  id?: string;
  classes: string[];
  /** `<` of the opening tag */
  start: number;
  /** just after the opening tag's `>` */
  openEnd: number;
  /** the attribute text inside the opening tag */
  attrStart: number; attrEnd: number;
  /** content (between the tags) and the end of the element (after its closing tag, or where it implicitly ends) */
  innerStart: number; innerEnd: number; end: number;
  /** the closing tag was written */
  closed: boolean;
  parent: El | null;
  children: El[];
  /** position in document order (0 = first element) */
  order: number;
  depth: number;
  line: number;
}

export interface Dom {
  text: string;
  /** a virtual document node holding the top-level elements */
  root: El;
  /** every element in document order */
  all: El[];
  lineOf(index: number): number;
  /** problems found while reading (unclosed tags, stray closing tags) */
  issues: { index: number; message: string }[];
}

export const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const RAW = new Set(['script', 'style', 'textarea', 'title']);
/** an open element of this tag is closed when one of these starts */
const AUTO_CLOSE: Record<string, Set<string>> = {
  li: new Set(['li']), dt: new Set(['dt', 'dd']), dd: new Set(['dt', 'dd']), option: new Set(['option', 'optgroup']),
  tr: new Set(['tr']), td: new Set(['td', 'th', 'tr']), th: new Set(['td', 'th', 'tr']),
  p: new Set(['p', 'div', 'ul', 'ol', 'dl', 'table', 'section', 'article', 'aside', 'header', 'footer', 'nav', 'main', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'blockquote', 'figure', 'hr']),
};

export function lineStarts(text: string): number[] {
  const out = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) out.push(i + 1);
  return out;
}
export function lineAt(starts: number[], index: number): number {
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= index) lo = mid; else hi = mid - 1; }
  return lo + 1;
}

function makeEl(tag: string, attrText: string, start: number, attrStart: number, openEnd: number, parent: El | null, order: number, line: number): El {
  const attrs = parseAttrs(attrText);
  const id = attrs.find((a) => a.name.toLowerCase() === 'id')?.value || undefined;
  const classes = (attrs.find((a) => a.name.toLowerCase() === 'class')?.value || '').split(/\s+/).filter(Boolean);
  return { tag, attrs, id, classes, start, openEnd, attrStart, attrEnd: attrStart + attrText.length, innerStart: openEnd, innerEnd: openEnd, end: openEnd, closed: false, parent, children: [], order, depth: parent ? parent.depth + 1 : 0, line };
}

export function parseHtml(text: string): Dom {
  const starts = lineStarts(text);
  const lineOf = (i: number) => lineAt(starts, i);
  const root: El = { tag: '#document', attrs: [], classes: [], start: 0, openEnd: 0, attrStart: 0, attrEnd: 0, innerStart: 0, innerEnd: text.length, end: text.length, closed: true, parent: null, children: [], order: -1, depth: -1, line: 1 };
  const all: El[] = [];
  const issues: Dom['issues'] = [];
  const stack: El[] = [root];
  const top = () => stack[stack.length - 1];
  const closeTop = (at: number, endAt: number) => { const e = stack.pop()!; e.innerEnd = at; e.end = endAt; };
  let i = 0;
  while (i < text.length) {
    const lt = text.indexOf('<', i);
    if (lt < 0) break;
    i = lt;
    if (text.startsWith('<!--', i)) { const e = text.indexOf('-->', i + 4); i = e < 0 ? text.length : e + 3; continue; }
    if (text[i + 1] === '!' || text[i + 1] === '?') { const e = text.indexOf('>', i); i = e < 0 ? text.length : e + 1; continue; }
    const close = text[i + 1] === '/';
    const m = /^<\/?([A-Za-z][\w:-]*)/.exec(text.slice(i, i + 64));
    if (!m) { i++; continue; }
    const tag = m[1].toLowerCase();
    // the end of the tag: the first `>` outside quotes
    let j = i + m[0].length, q = '';
    for (; j < text.length; j++) {
      const c = text[j];
      if (q) { if (c === q) q = ''; continue; }
      if (c === '"' || c === "'") q = c; else if (c === '>') break;
      else if (c === '<' && !close) break; // `<div <p>`: an unfinished tag ends where the next one starts
    }
    const gtEnd = j < text.length && text[j] === '>' ? j + 1 : j;
    if (close) {
      let k = stack.length - 1;
      while (k > 0 && stack[k].tag !== tag) k--;
      if (k === 0) { issues.push({ index: i, message: `</${tag}> closes nothing` }); i = gtEnd; continue; }
      while (stack.length - 1 > k) { const e = top(); if (!AUTO_CLOSE[e.tag]) issues.push({ index: e.start, message: `<${e.tag}> is not closed` }); closeTop(i, i); }
      const e = top(); e.closed = true; closeTop(i, gtEnd);
      i = gtEnd; continue;
    }
    let attrText = text.slice(i + m[0].length, j);
    const selfClose = /\/\s*$/.test(attrText);
    if (selfClose) attrText = attrText.replace(/\/\s*$/, '');
    // tags that end the element still open (a new <li> ends the previous one)
    while (stack.length > 1 && AUTO_CLOSE[top().tag]?.has(tag)) closeTop(i, i);
    const parent = top();
    const el = makeEl(tag, attrText, i, i + m[0].length, gtEnd, parent === root ? root : parent, all.length, lineOf(i));
    parent.children.push(el);
    all.push(el);
    i = gtEnd;
    if (VOID.has(tag) || selfClose) { el.closed = true; continue; }
    if (RAW.has(tag)) {
      const re = new RegExp(`</${tag}\\s*>`, 'ig');
      re.lastIndex = i;
      const r = re.exec(text);
      if (r) { el.innerEnd = r.index; el.end = r.index + r[0].length; el.closed = true; i = el.end; }
      else { el.innerEnd = el.end = text.length; i = text.length; issues.push({ index: el.start, message: `<${tag}> is not closed` }); }
      continue;
    }
    stack.push(el);
  }
  while (stack.length > 1) { const e = top(); if (!AUTO_CLOSE[e.tag] && !['html', 'head', 'body'].includes(e.tag)) issues.push({ index: e.start, message: `<${e.tag}> is not closed` }); closeTop(text.length, text.length); }
  // the top-level elements' parent is the document
  for (const c of root.children) c.parent = null;
  return { text, root, all, lineOf, issues };
}

/** The attribute's value (null when written without a value, undefined when missing). */
export function attr(el: El, name: string): string | null | undefined {
  const a = el.attrs.find((x) => x.name.toLowerCase() === name);
  return a ? a.value : undefined;
}

/** Element children of an element's parent (the document's top level for a top element). */
export function siblings(el: El, dom: Dom): El[] { return el.parent ? el.parent.children : dom.root.children; }

/** The element whose opening tag starts at this offset. */
export function elementAt(dom: Dom, start: number): El | undefined { return dom.all.find((e) => e.start === start); }

/** The innermost element containing an offset. */
export function elementContaining(dom: Dom, index: number): El | undefined {
  let best: El | undefined;
  for (const e of dom.all) if (e.start <= index && index < Math.max(e.end, e.openEnd)) best = e;
  return best;
}

export function descendants(el: El): El[] {
  const out: El[] = [];
  const go = (e: El) => { for (const c of e.children) { out.push(c); go(c); } };
  go(el);
  return out;
}

/** A short label: `<button#buy.btn.big>` */
export function elLabel(el: El): string {
  return `<${el.tag}${el.id ? '#' + el.id : ''}${el.classes.map((c) => '.' + c).join('')}>`;
}

/** Text content of an element (tags removed, whitespace collapsed). */
export function textOf(dom: Dom, el: El): string {
  return dom.text.slice(el.innerStart, el.innerEnd).replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}
