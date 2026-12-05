import { escapeHtmlText } from './htmlAttrs';
import type { CNode, Kind } from './types';
import { walk } from './types';
import type { GenIssue, GenResult } from './codegen';

/**
 * HTML and CSS generators.
 *
 * - A map of HTML elements / CSS rules (from code, or typed as `<button>` / `.card` / `color: red` topics)
 *   is turned back into markup and stylesheets.
 * - An idea map becomes a structured web page (index.html) with its stylesheet (style.css).
 * - A program map becomes a web page that runs the program (generated JavaScript) and shows its output.
 */

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const BRANCH = ['#3F6FE6', '#F0803C', '#22A06B', '#D23A40', '#7C4BDF', '#E2A400', '#0EA5B7', '#C93A8E'];
const PROGRAM_KINDS: Kind[] = ['function', 'method', 'constructor', 'class', 'struct', 'interface', 'enum', 'variable', 'constant', 'assign', 'if', 'for', 'while', 'switch', 'try', 'io', 'call', 'return', 'throw'];

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const has = (root: CNode, kinds: Kind[]) => { let hit = false; walk(root, (n) => { if (hit) return false; if (kinds.includes(n.kind) && !n.props.inline) hit = true; }); return hit; };
const text = (n: CNode) => (n.name || n.props.description || n.label || '').trim();
const decl = (s: string) => { const t = s.trim().replace(/;+$/, ''); return t ? `${t};` : ''; };

export interface WebOptions { lang: 'html' | 'css'; title?: string; script?: string }

export function generateWeb(root: CNode, opts: WebOptions): GenResult {
  const issues: GenIssue[] = [];
  const title = opts.title || (root.kind === 'file' ? '' : text(root)) || 'Page';
  const files: { path: string; content: string }[] = [];
  const elements = has(root, ['element']);
  const rules = has(root, ['rule']);

  if (opts.lang === 'css') {
    let css: string;
    if (rules) css = cssFromRules(root);
    else if (elements) { css = cssSkeleton(root); issues.push({ severity: 'assumption', message: 'No CSS rules in the map: generated empty rules for the ids, classes and main tags of the HTML elements' }); }
    else { css = pageStylesheet(); issues.push({ severity: 'assumption', message: 'No CSS rules in the map: generated the stylesheet of the HTML page made from this map. Add topics such as ".card" with children like "color: red" to write your own rules.' }); }
    files.push({ path: 'style.css', content: css });
    return { files, main: css, mainPath: 'style.css', issues };
  }

  let html: string;
  if (elements) {
    html = htmlFromElements(root, title);
    if (rules) files.push({ path: 'style.css', content: cssFromRules(root) });
  } else if (opts.script !== undefined && has(root, PROGRAM_KINDS)) {
    html = programPage(root, title, opts.script);
    files.push({ path: 'style.css', content: pageStylesheet() });
    issues.push({ severity: 'assumption', message: 'The program is generated as JavaScript inside the page; its output is shown on the page' });
  } else {
    html = outlinePage(root, title);
    files.push({ path: 'style.css', content: rules ? cssFromRules(root) : pageStylesheet() });
  }
  files.unshift({ path: 'index.html', content: html });
  return { files, main: html, mainPath: 'index.html', issues };
}

// ---------------------------------------------------------------- HTML

function htmlFromElements(root: CNode, title: string): string {
  const out: string[] = [];
  const hasDocument = root.children.some((c) => c.kind === 'element' && c.props.tag === 'html');
  const rec = (n: CNode, d: number) => {
    const pad = '  '.repeat(d);
    if (n.kind === 'element') {
      const tag = n.props.tag || 'div';
      const attrs = n.props.attrs ? ' ' + n.props.attrs : '';
      // the topics of a <style> / <script> are its code, written from its content
      const kids = tag === 'script' || tag === 'style' ? [] : n.children.filter((c) => c.kind !== 'rule' && c.kind !== 'comment' && !c.props.inline);
      // an element's own text is written when it has no child elements (with them, the text is theirs)
      const content = tag === 'script' || tag === 'style' ? (n.props.content || '') : kids.length ? '' : n.props.content ? escapeHtmlText(n.props.content) : n.props.text ? escapeHtmlText(n.props.text) : '';
      if (VOID.has(tag)) { out.push(`${pad}<${tag}${attrs}>`); return; }
      if (!kids.length && !content.includes('\n')) { out.push(`${pad}<${tag}${attrs}>${content}</${tag}>`); return; }
      out.push(`${pad}<${tag}${attrs}>`);
      if (content) out.push(...content.split('\n').map((l) => (l.trim() ? pad + '  ' + l.trim() : '')));
      for (const k of kids) rec(k, d + 1);
      out.push(`${pad}</${tag}>`);
      return;
    }
    if (n.kind === 'statement' && /^<!doctype/i.test(n.props.text || '')) { out.push('<!DOCTYPE html>'); return; }
    if (n.kind === 'rule' || n.kind === 'comment') return;
    const t = text(n);
    if (t) out.push(`${pad}<p>${esc(t)}</p>`);
    for (const k of n.children) rec(k, d);
  };
  if (hasDocument) { for (const c of root.children) rec(c, 0); return out.join('\n') + '\n'; }
  // only fragments: wrap them in a complete page
  const isFile = root.kind === 'file';
  for (const c of root.children) rec(c, 2);
  return [
    '<!DOCTYPE html>', '<html lang="en">', '  <head>', '    <meta charset="utf-8">', '    <meta name="viewport" content="width=device-width, initial-scale=1">',
    `    <title>${esc(isFile ? 'Page' : title)}</title>`, '    <link rel="stylesheet" href="style.css">', '  </head>', '  <body>',
    ...out, '  </body>', '</html>', '',
  ].join('\n');
}

function head(title: string): string[] {
  return ['<!DOCTYPE html>', '<html lang="en">', '<head>', '  <meta charset="utf-8">', '  <meta name="viewport" content="width=device-width, initial-scale=1">', `  <title>${esc(title)}</title>`, '  <link rel="stylesheet" href="style.css">', '</head>'];
}

/** Idea map → readable page: central topic as the title, one section per main branch, nested lists below. */
function outlinePage(root: CNode, title: string): string {
  const out = [...head(title), '<body>', '  <main class="map">', `    <h1>${esc(title)}</h1>`];
  if (root.ui?.note) out.push(`    <p class="lead">${esc(root.ui.note)}</p>`);
  const list = (kids: CNode[], d: number): string[] => {
    const shown = kids.filter((k) => k.kind !== 'comment' && !k.props.inline);
    if (!shown.length) return [];
    const pad = '  '.repeat(d);
    const lines = [`${pad}<ul>`];
    for (const k of shown) {
      const label = `${k.ui?.icon ? k.ui.icon + ' ' : ''}${esc(k.label || text(k))}`;
      const note = k.ui?.note ? ` <small>${esc(k.ui.note)}</small>` : '';
      const sub = list(k.children, d + 2);
      if (sub.length) lines.push(`${pad}  <li>${label}${note}`, ...sub, `${pad}  </li>`);
      else lines.push(`${pad}  <li>${label}${note}</li>`);
    }
    lines.push(`${pad}</ul>`);
    return lines;
  };
  root.children.filter((c) => c.kind !== 'comment' && !c.props.inline).forEach((c, i) => {
    out.push(`    <section style="--branch: ${c.ui?.color || BRANCH[i % BRANCH.length]}">`, `      <h2>${c.ui?.icon ? c.ui.icon + ' ' : ''}${esc(c.label || text(c))}</h2>`);
    if (c.ui?.note) out.push(`      <p>${esc(c.ui.note)}</p>`);
    out.push(...list(c.children, 3), '    </section>');
  });
  out.push('  </main>', '</body>', '</html>', '');
  return out.join('\n');
}

/** Program map → page that runs the generated JavaScript and prints its output. */
function programPage(root: CNode, title: string, script: string): string {
  const body = script.replace(/^if \(typeof module !== "undefined"\).*$/m, '').trimEnd();
  return [
    ...head(title), '<body>', '  <main class="program">', `    <h1>${esc(title)}</h1>`,
    ...(root.props.description ? [`    <p class="lead">${esc(root.props.description)}</p>`] : []),
    '    <h2>Output</h2>', '    <pre id="output" aria-live="polite"></pre>', '  </main>', '  <script>',
    '    // show console.log output on the page (in its own scope, so it never clashes with the program\'s names)',
    '    (() => {',
    '      const output = document.getElementById("output");',
    '      const log = console.log.bind(console);',
    '      console.log = (...args) => { output.textContent += args.map(String).join(" ") + "\\n"; log(...args); };',
    '      // text printed without a new line (print / Console.Write / cout without endl)',
    '      window.process = window.process || { stdout: { write: (s) => { output.textContent += String(s); return true; } } };',
    '    })();',
    '  </script>', '  <script>',
    ...body.split('\n').map((l) => (l ? '    ' + l : '')),
    '  </script>', '</body>', '</html>', '',
  ].join('\n');
}

// ---------------------------------------------------------------- CSS

function cssFromRules(root: CNode): string {
  const out: string[] = [];
  const rule = (n: CNode, d: number) => {
    const pad = '  '.repeat(d);
    const sel = (n.props.selector || n.name || n.label || '').trim().replace(/\s*\{$/, '');
    out.push(`${pad}${sel} {`);
    for (const c of n.children) {
      if (c.kind === 'rule') rule(c, d + 1);
      else if (c.kind === 'comment') out.push(`${pad}  /* ${(c.props.text || '').replace(/\*\//g, '')} */`);
      else { const t = decl(c.props.text || text(c)); if (t) out.push(`${pad}  ${t}`); }
    }
    out.push(`${pad}}`);
  };
  const tops: CNode[] = [];
  walk(root, (n) => { if (n.kind === 'rule') { tops.push(n); return false; } });
  tops.forEach((r, i) => { if (i) out.push(''); rule(r, 0); });
  return out.join('\n') + '\n';
}

function cssSkeleton(root: CNode): string {
  const sels = new Set<string>();
  walk(root, (n) => {
    if (n.kind !== 'element') return;
    const a = n.props.attrs || '';
    const id = a.match(/\bid=["']?([^"'\s>]+)/)?.[1];
    const cls = a.match(/\bclass=["']([^"']+)/)?.[1];
    if (['body', 'header', 'main', 'footer', 'nav', 'section', 'h1', 'h2', 'button', 'form', 'input'].includes(n.props.tag || '')) sels.add(n.props.tag!);
    if (id) sels.add('#' + id);
    if (cls) for (const c of cls.split(/\s+/)) sels.add('.' + c);
  });
  return [...sels].map((s) => `${s} {\n}\n`).join('\n');
}

/** Stylesheet for the pages generated from idea maps and programs. */
function pageStylesheet(): string {
  return `:root {
  --text: #1b1f2e;
  --muted: #687086;
  --bg: #f5f6fa;
  --card: #ffffff;
  --brand: #5b5bd6;
}

* { box-sizing: border-box; }

body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font: 16px/1.6 system-ui, sans-serif;
}

main {
  max-width: 760px;
  margin: 0 auto;
  padding: 32px 20px;
}

h1 {
  margin: 0 0 8px;
  font-size: 2rem;
  color: var(--brand);
}

.lead { color: var(--muted); }

section {
  margin: 16px 0;
  padding: 16px 20px;
  background: var(--card);
  border-radius: 14px;
  border-inline-start: 6px solid var(--branch, var(--brand));
}

section h2 {
  margin: 0 0 8px;
  font-size: 1.25rem;
  color: var(--branch, var(--brand));
}

ul { margin: 4px 0; padding-inline-start: 1.2rem; }
li { margin: 2px 0; }
small { color: var(--muted); }

pre {
  padding: 16px;
  border-radius: 12px;
  background: #0f121b;
  color: #e8eaf2;
  overflow: auto;
}
`;
}
