import type { CNode, Kind } from './types';
import { newId, walk } from './types';
import { labelOf } from './labels';

/**
 * Turns a free-text mind-map label into a typed node ("if x > 3", "for i in 1..10", "def add(a, b)", "print total" …).
 * Unknown text becomes a `note` (kept, but not emitted as code). Works for English and Arabic keywords.
 */
export function nodeFromLabel(raw: string): CNode {
  const label = raw.trim().replace(/^[-*•]\s*/, '');
  const mk = (kind: Kind, name?: string, props: CNode['props'] = {}): CNode => ({ id: newId(), kind, name, props, children: [], origin: 'import' });
  let m: RegExpMatchArray | null;
  const L = label;
  // ---- web: <tag attrs>text</tag>, CSS selectors and declarations
  if ((m = L.match(/^<([a-zA-Z][\w-]*)((?:\s+[^<>]*?)?)\s*\/?>\s*([^<]*?)\s*(?:<\/\1\s*>)?$/))) {
    const attrs = m[2].trim();
    const id = attrs.match(/\bid=["']?([^"'\s>]+)/)?.[1];
    const cls = attrs.match(/\bclass=["']([^"']+)/)?.[1];
    const el = mk('element', m[1].toLowerCase() + (id ? '#' + id : '') + (cls ? '.' + cls.split(/\s+/).join('.') : ''), { tag: m[1].toLowerCase(), attrs: attrs || undefined, text: m[3] || undefined, content: m[3] || undefined });
    return el;
  }
  if ((m = L.match(CSS_DECL))) return mk('statement', undefined, { text: `${m[1]}: ${m[2].trim()};` });
  if ((m = L.match(/^(?:class|صنف|كلاس)\s+([\w؀-ۿ]+)\s*(?:\(([^)]*)\)|(?:extends|يرث من|:)\s*([\w, ]+))?/i))) return mk('class', m[1], { bases: (m[2] || m[3] || '').split(',').map((s) => s.trim()).filter(Boolean) });
  if ((m = L.match(/^(?:def|function|func|fn|دالة|الدالة)\s+([\w؀-ۿ]+)\s*\(([^)]*)\)\s*(?:(?:->|:|→)\s*([\w[\]<>]+))?/i))) return mk('function', m[1], { params: parseParams(m[2]), returnType: m[3] });
  if ((m = L.match(/^(?:method|طريقة)\s+([\w]+)\s*\(([^)]*)\)/i))) return mk('method', m[1], { params: parseParams(m[2]) });
  if ((m = L.match(/^(?:constructor|مُنشئ|منشئ)\s*\(([^)]*)\)$/i))) return mk('constructor', undefined, { params: parseParams(m[1]) });
  if ((m = L.match(/^([A-Za-z_]\w*)\s*\(([^)]*)\)\s*(?:->|→|:)\s*([\w[\]<>]+)$/))) return mk('function', m[1], { params: parseParams(m[2]), returnType: m[3] });
  if ((m = L.match(/^(?:else\s*if|elif|وإلا إذا)\s+(.+?):?$/i))) return mk('elif', undefined, { condition: m[1] });
  if (/^(?:else|وإلا|otherwise):?$/i.test(L)) return mk('else');
  if ((m = L.match(/^(?:if|إذا|اذا)\s+(.+?)(?:\s*(?:then|فإن|:))?$/i))) return mk('if', undefined, { condition: m[1].replace(/\?$/, '') });
  if ((m = L.match(/^(?:for|لكل)\s+(\w+)\s+(?:from|من)\s+(\S+)\s+(?:to|إلى|الى)\s+(\S+)$/i))) return mk('for', undefined, { iterVar: m[1], rangeStart: m[2], rangeEnd: `${m[3]} + 1`, rangeStep: '1' });
  if ((m = L.match(/^(?:for|لكل)\s+(\w+)\s+in\s+range\(([^)]*)\)$/i))) { const a = m[2].split(',').map((s) => s.trim()); return mk('for', undefined, { iterVar: m[1], rangeStart: a.length > 1 ? a[0] : '0', rangeEnd: a.length > 1 ? a[1] : a[0], rangeStep: a[2] || '1' }); }
  if ((m = L.match(/^(?:for|لكل)\s+(\w+)\s+(?:in|of|في)\s+(.+)$/i))) {
    const r = m[2].match(/^(\w+)\s*\.\.\s*(\w+)$/);
    return r ? mk('for', undefined, { iterVar: m[1], rangeStart: r[1], rangeEnd: `${r[2]} + 1`, rangeStep: '1' }) : mk('for', undefined, { iterVar: m[1], iterable: m[2] });
  }
  if ((m = L.match(/^(?:repeat|كرر)\s+(\d+|\w+)\s*(?:times|مرات|مرة)?$/i))) return mk('for', undefined, { iterVar: 'i', rangeStart: '0', rangeEnd: m[1], rangeStep: '1' });
  if ((m = L.match(/^(?:while|طالما|بينما)\s+(.+?):?$/i))) return mk('while', undefined, { condition: m[1] });
  if ((m = L.match(/^(?:return|أرجع|ارجع)\s*(.*)$/i))) return mk('return', undefined, { value: m[1] || undefined });
  if ((m = L.match(/^(?:print|output|اطبع|اعرض)\((.*)\)$/i)) && balanced(m[1])) return mk('io', 'print', { direction: 'out', args: m[1] });
  if ((m = L.match(/^(?:print|output|اطبع|اعرض)\s+(.*)$/i))) return mk('io', 'print', { direction: 'out', args: m[1] });
  if ((m = L.match(/^(?:input|read|اقرأ|أدخل|ادخل)\s+([\w؀-ۿ]+)(?:\s*:\s*(\w+))?(?:\s+["'](.*)["'])?$/i))) return mk('io', m[1], { direction: 'in', dataType: m[2], prompt: m[3] ? `"${m[3]}"` : undefined });
  if (/^(?:try|حاول)$/i.test(L)) return mk('try');
  if ((m = L.match(/^(?:catch|except|عند الخطأ)\s*(\w+)?(?:\s+(?:as\s+)?(\w+))?$/i))) return mk('catch', undefined, { exception: m[1], alias: m[2] || 'e' });
  if (/^(?:finally|أخيرا|أخيرًا)$/i.test(L)) return mk('finally');
  if ((m = L.match(/^(?:throw|raise|ارفع)\s+(.+)$/i))) return mk('throw', undefined, { value: m[1] });
  if (/^(?:break|اخرج)$/i.test(L)) return mk('break');
  if (/^(?:continue|تابع)$/i.test(L)) return mk('continue');
  if ((m = L.match(/^(?:import|use|استورد)\s+([\w.]+)$/i))) return mk('import', m[1], { module: m[1] });
  if ((m = L.match(/^(?:const|constant|ثابت)\s+([\w]+)\s*(?::\s*(\w+))?\s*=\s*(.+)$/i))) return mk('constant', m[1], { dataType: m[2], value: m[3] });
  if ((m = L.match(/^(?:field|خاصية)\s+([\w]+)\s*(?::\s*([\w[\]<>]+))?(?:\s*=\s*(.+))?$/i))) return mk('field', m[1], { dataType: m[2], value: m[3] });
  if ((m = L.match(/^(?:let|var|set|متغير|اجعل)?\s*([A-Za-z_][\w.]*(?:\[[^\]]+\])?)\s*(?::\s*([\w[\]<>]+))?\s*(\+=|-=|\*=|\/=|=|←|<-)\s*(.+)$/))) {
    const op = m[3] === '←' || m[3] === '<-' ? '=' : m[3];
    if (op !== '=' || /[.[]/.test(m[1])) return mk('assign', m[1], { op, value: m[4] });
    return mk('variable', m[1], { dataType: m[2], value: m[4] });
  }
  if (isCssSelector(L)) { const sel = L.replace(/\s*\{$/, '').trim(); return mk('rule', sel, { selector: sel }); }
  if ((m = L.match(/^(?:call|استدع[يِ]?)\s+([\w.]+)\s*\((.*)\)$/i)) || (m = L.match(/^([A-Za-z_][\w.]*)\s*\((.*)\)$/))) return mk('call', m[1], { callee: m[1], args: m[2] });
  const n = mk('note', label);
  n.props.description = label;
  return n;
}

/** CSS declarations typed as topics: `color: red`, `--gap: 8px`, `max-width: 600px` … */
const CSS_DECL = /^(--[\w-]+|color|background(?:-[\w-]+)?|margin(?:-[\w-]+)?|padding(?:-[\w-]+)?|border(?:-[\w-]+)?|outline(?:-[\w-]+)?|font(?:-[\w-]+)?|display|position|inset|top|left|right|bottom|(?:max-|min-)?(?:width|height)|aspect-ratio|gap|row-gap|column-gap|flex(?:-[\w-]+)?|grid(?:-[\w-]+)?|justify-[\w-]+|align-[\w-]+|place-[\w-]+|text-[\w-]+|line-height|letter-spacing|white-space|opacity|visibility|transition(?:-[\w-]+)?|transform|animation(?:-[\w-]+)?|box-shadow|box-sizing|z-index|overflow(?:-[xy])?|cursor|list-style(?:-[\w-]+)?|content|filter|object-fit)\s*:\s*([^;?]+);?$/;

const HTML_TAGS = new Set('html head body header footer main nav section article aside div span p a h1 h2 h3 h4 h5 h6 ul ol li img button input form label select textarea table tr td th thead tbody figure figcaption video audio canvas svg strong em small code pre blockquote'.split(' '));

/** `.card`, `#app`, `nav a:hover`, `@media (…)`, `header {` — but not prose such as "for i from 1 to 10". */
function isCssSelector(L: string): boolean {
  if (/^@(media|supports|keyframes|font-face|layer|container)\b/.test(L)) return true;
  const braced = /\{$/.test(L);
  const sel = L.replace(/\s*\{$/, '').trim();
  if (!sel || /[;=]|\)\s*\(/.test(sel)) return false;
  const tokens = sel.split(/\s*[>+~,]\s*|\s+/).filter(Boolean);
  const tokenOk = (t: string) => /^(?:[a-z][\w-]*|\*)?(?:[.#][\w-]+|::?[\w-]+(?:\([^)]*\))?|\[[^\]]+\])*$/.test(t) && (/[.#:[*]/.test(t) || HTML_TAGS.has(t.replace(/[.#:[].*$/, '')));
  if (!tokens.every(tokenOk)) return false;
  return braced || tokens.length > 1 || /[.#:[]/.test(sel);
}

function balanced(s: string) { let d = 0; for (const c of s) { if (c === '(') d++; if (c === ')' && --d < 0) return false; } return d === 0; }

function parseParams(s: string) {
  return s.split(',').map((p) => p.trim()).filter(Boolean).map((p) => {
    const [lhs, def] = p.split('=').map((x) => x.trim());
    const [name, type] = lhs.split(':').map((x) => x.trim());
    return { name, type: type || undefined, default: def };
  });
}

/** Attach elif/else that were imported as siblings onto the preceding if. Same for catch/finally after try. */
export function fixBranches(root: CNode): CNode {
  walk(root, (n) => {
    const out: CNode[] = [];
    for (const c of n.children) {
      const prev = out[out.length - 1];
      if ((c.kind === 'elif' || c.kind === 'else') && prev?.kind === 'if') { prev.children.push(c); continue; }
      if ((c.kind === 'catch' || c.kind === 'finally') && prev?.kind === 'try') { prev.children.push(c); continue; }
      out.push(c);
    }
    n.children = out;
  });
  return root;
}

function finalize(root: CNode): CNode {
  fixBranches(root);
  walk(root, (n) => { n.label = labelOf(n); });
  return root;
}

function outlineToTree(items: { depth: number; text: string; note?: string }[], title = 'Imported map'): CNode {
  const root: CNode = { id: newId(), kind: 'program', name: title, props: {}, children: [], origin: 'import' };
  const stack: { d: number; n: CNode }[] = [{ d: -1, n: root }];
  for (const it of items) {
    const node = nodeFromLabel(it.text);
    if (it.note) node.ui = { ...(node.ui || {}), note: it.note };
    while (stack.length > 1 && stack[stack.length - 1].d >= it.depth) stack.pop();
    stack[stack.length - 1].n.children.push(node);
    stack.push({ d: it.depth, n: node });
  }
  if (root.children.length === 1 && root.children[0].kind === 'note') {
    const only = root.children[0];
    root.name = only.name; root.children = only.children;
  }
  return finalize(root);
}

// ------------------------------------------------------------------ export

/** A label that nodeFromLabel() parses back into the same node kind and properties (used by every text export). */
export function canonicalLabel(n: CNode): string {
  const P = n.props;
  const ps = (P.params || []).map((p) => p.name + (p.type ? `: ${p.type}` : '') + (p.default !== undefined ? ` = ${p.default}` : '')).join(', ');
  switch (n.kind) {
    case 'function': case 'method': return `def ${n.name || 'f'}(${ps})${P.returnType ? ` -> ${P.returnType}` : ''}`;
    case 'constructor': return `constructor(${ps})`;
    case 'class': case 'struct': case 'interface': return `class ${n.name || 'C'}${P.bases?.length ? `(${P.bases.join(', ')})` : ''}`;
    case 'field': return `field ${n.name}${P.dataType ? `: ${P.dataType}` : ''}${P.value !== undefined ? ` = ${P.value}` : ''}`;
    case 'constant': return `const ${n.name} = ${P.value ?? '0'}`;
    case 'variable': return `${n.name}${P.dataType ? `: ${P.dataType}` : ''} = ${P.value ?? '0'}`;
    case 'assign': return `${n.name} ${P.op || '='} ${P.value ?? ''}`;
    case 'for':
      if (P.rangeEnd !== undefined && P.rangeEnd !== '') return `for ${P.iterVar || 'i'} in range(${[P.rangeStart || '0', P.rangeEnd, ...(P.rangeStep && P.rangeStep !== '1' ? [P.rangeStep] : [])].join(', ')})`;
      return `for ${P.iterVar || '_'} in ${P.iterable || P.header || ''}`;
    case 'io': return P.direction === 'in' ? `input ${n.name || 'value'}${P.dataType ? `: ${P.dataType}` : ''}${P.prompt ? ` ${P.prompt}` : ''}` : `print ${P.args ?? ''}`;
    case 'call': return `call ${P.callee || n.name}(${P.args || ''})`;
    case 'catch': return `catch ${P.exception || 'Exception'} ${P.alias || 'e'}`;
    case 'import': return `import ${P.module || n.name}`;
    default: return n.label || labelOf(n);
  }
}


export function toMarkdown(root: CNode): string {
  const out = [`# ${root.name || 'Program'}`, ''];
  if (root.doc || root.props.description) out.push(String(root.doc || root.props.description), '');
  const rec = (n: CNode, d: number) => { for (const c of n.children) { if (c.props.inline || c.kind === 'comment') continue; out.push(`${'  '.repeat(d)}- ${canonicalLabel(c)}${c.ui?.note ? ` — _${c.ui.note}_` : ''}`); rec(c, d + 1); } };
  rec(root, 0);
  return out.join('\n') + '\n';
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function toOPML(root: CNode): string {
  const rec = (n: CNode, d: number): string => n.children.filter((c) => !c.props.inline && c.kind !== 'comment').map((c) => {
    const kids = rec(c, d + 1);
    const attrs = `text="${esc(canonicalLabel(c))}" _kind="${c.kind}"${c.ui?.note ? ` _note="${esc(c.ui.note)}"` : ''}`;
    return `${'  '.repeat(d)}<outline ${attrs}${kids ? `>\n${kids}\n${'  '.repeat(d)}</outline>` : '/>'}`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n<head><title>${esc(root.name || 'CodeMind map')}</title></head>\n<body>\n<outline text="${esc(root.name || 'Program')}">\n${rec(root, 1)}\n</outline>\n</body>\n</opml>\n`;
}

export function toFreeMind(root: CNode): string {
  const rec = (n: CNode, d: number): string => n.children.filter((c) => !c.props.inline && c.kind !== 'comment').map((c) => {
    const kids = rec(c, d + 1);
    const color = c.ui?.color ? ` COLOR="${c.ui.color}"` : '';
    return `${'  '.repeat(d)}<node TEXT="${esc(canonicalLabel(c))}"${color}${kids ? `>\n${kids}\n${'  '.repeat(d)}</node>` : '/>'}`;
  }).join('\n');
  return `<map version="1.0.1">\n<node TEXT="${esc(root.name || 'Program')}">\n${rec(root, 1)}\n</node>\n</map>\n`;
}

export function toProjectJSON(data: unknown): string {
  return JSON.stringify({ format: 'codemind', version: 1, ...((data as object) || {}) }, null, 2);
}

/** Minimal XMind (zen) content.json — packaged as .xmind by the caller with JSZip. */
export function toXMindContent(root: CNode) {
  const topic = (n: CNode): Record<string, unknown> => ({ id: n.id.slice(-24), title: canonicalLabel(n), ...(n.ui?.note ? { notes: { plain: { content: n.ui.note } } } : {}), children: { attached: n.children.filter((c) => !c.props.inline && c.kind !== 'comment').map(topic) } });
  return [{ id: 'sheet1', class: 'sheet', title: root.name || 'Sheet 1', rootTopic: { ...topic(root), title: root.name || 'Program' } }];
}

// ------------------------------------------------------------------ import

export function fromMarkdown(md: string): CNode {
  const items: { depth: number; text: string }[] = [];
  let title = 'Imported map';
  let headingDepth = 0;
  for (const line of md.split('\n')) {
    if (!line.trim()) continue;
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) { if (h[1].length === 1 && !items.length) { title = h[2]; continue; } headingDepth = h[1].length - 1; items.push({ depth: (headingDepth - 1) * 1, text: h[2] }); continue; }
    const b = line.match(/^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/);
    if (b) items.push({ depth: headingDepth + Math.floor(b[1].replace(/\t/g, '  ').length / 2), text: b[2].replace(/\s+—\s+_.*_$/, '') });
  }
  return outlineToTree(items, title);
}

export function fromIndentedText(text: string, title = 'Imported map'): CNode {
  const items = text.split('\n').filter((l) => l.trim()).map((l) => ({ depth: Math.floor(l.replace(/\t/g, '    ').match(/^\s*/)![0].length / 2), text: l.trim() }));
  return outlineToTree(items, title);
}

/** Parses OPML / FreeMind / generic XML outlines with DOMParser (browser) or a regex fallback (node tests). */
export function fromXmlOutline(xml: string): CNode {
  const items: { depth: number; text: string; note?: string }[] = [];
  let title = 'Imported map';
  const tagRe = /<(\/?)(outline|node|topic)\b([^>]*?)(\/?)>/gi;
  let depth = -1, m: RegExpExecArray | null;
  const attr = (s: string, a: string) => { const r = s.match(new RegExp(`\\b${a}="([^"]*)"`, 'i')); return r ? r[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&') : undefined; };
  const t = xml.match(/<title>([^<]*)<\/title>/i); if (t) title = t[1];
  while ((m = tagRe.exec(xml))) {
    if (m[1]) { depth--; continue; }
    depth++;
    const text = attr(m[3], 'text') ?? attr(m[3], 'TEXT') ?? attr(m[3], 'title') ?? '';
    items.push({ depth, text, note: attr(m[3], '_note') });
    if (m[4]) depth--;
  }
  if (items.length && items.filter((i) => i.depth === 0).length === 1) { title = items[0].text || title; items.shift(); items.forEach((i) => i.depth--); }
  return outlineToTree(items, title);
}

export function fromMermaidMindmap(src: string): CNode {
  const lines = src.split('\n').filter((l) => l.trim() && !/^\s*mindmap\s*$/.test(l) && !/^\s*%%/.test(l));
  const base = lines.length ? lines[0].match(/^\s*/)![0].length : 0;
  const items = lines.map((l) => ({ depth: Math.floor((l.match(/^\s*/)![0].length - base) / 2), text: l.trim().replace(/^\w*\(\((.*)\)\)$|^\w*\[(.*)\]$|^\w*\((.*)\)$/, (_a, x, y, z) => x || y || z).replace(/^"(.*)"$/, '$1').replace(/#quot;/g, '"') }));
  const root = items.shift();
  return outlineToTree(items.map((i) => ({ ...i, depth: i.depth - 1 })), root?.text || 'Imported map');
}

export function fromXMindContent(json: unknown): CNode {
  const sheets = Array.isArray(json) ? json : [json];
  const rt = (sheets[0] as { rootTopic?: unknown })?.rootTopic as { title?: string; children?: { attached?: unknown[] } } | undefined;
  const items: { depth: number; text: string; note?: string }[] = [];
  const rec = (t: { title?: string; notes?: { plain?: { content?: string } }; children?: { attached?: unknown[] } }, d: number) => {
    for (const c of (t.children?.attached || []) as typeof t[]) { items.push({ depth: d, text: c.title || '', note: c.notes?.plain?.content }); rec(c, d + 1); }
  };
  if (rt) rec(rt, 0);
  return outlineToTree(items, rt?.title || 'XMind map');
}

export function fromProjectJSON(text: string): { root?: CNode; project?: unknown } {
  const j = JSON.parse(text);
  if (j && j.format === 'codemind') return { project: j };
  if (j && j.kind && Array.isArray(j.children)) return { root: finalize(j as CNode) };
  // generic {name/title/text, children:[...]} trees
  const conv = (o: Record<string, unknown>): CNode => {
    const n = nodeFromLabel(String(o.label ?? o.title ?? o.name ?? o.text ?? 'node'));
    n.children = ((o.children as Record<string, unknown>[]) || []).map(conv);
    return n;
  };
  return { root: finalize({ ...conv(j), kind: 'program' }) };
}

/** Sniff the format of an imported text file. */
export function importText(name: string, text: string): CNode | null {
  const ext = name.split('.').pop()?.toLowerCase();
  if (ext === 'json') return fromProjectJSON(text).root || null;
  if (ext === 'opml' || ext === 'mm' || ext === 'xml' || /^\s*<\?xml|<opml|<map/i.test(text)) return fromXmlOutline(text);
  if (ext === 'mmd' || ext === 'mermaid' || /^\s*mindmap\b/.test(text)) return fromMermaidMindmap(text);
  if (ext === 'md' || ext === 'markdown' || /^#\s/m.test(text)) return fromMarkdown(text);
  if (ext === 'txt') return fromIndentedText(text, name);
  return null;
}
