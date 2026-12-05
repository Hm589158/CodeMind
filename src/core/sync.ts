import type { Node as TSNode } from 'web-tree-sitter';
import type { CNode, FileAnalysis, Pos, Range } from './types';
import { PLACEHOLDER_NAMES } from './blank';
import { RETURN_TYPES } from './params';
import { escapeHtmlText } from './htmlAttrs';
import { canHoldCode, canRearrangeCode, findNode, findParent, walk } from './types';
import { LANG_BY_ID } from './languages';
import { parse } from './parser';
import { genSnippet, GEN_TARGETS, expr } from './codegen';
import { paramsText } from './labels';

/**
 * Two-way sync: an edit on the mind map becomes a minimal text patch on the source.
 * Untouched code (formatting, comments, names) is preserved byte-for-byte.
 */
export type EditOp =
  | { type: 'rename'; id: string; name: string }
  | { type: 'set'; id: string; field: 'condition' | 'value' | 'header' | 'params' | 'args' | 'text' | 'returnType' | 'op' | 'element' | 'selector' | 'attrs' | 'static' | 'dataType'; value: string }
  | { type: 'delete'; id: string }
  | { type: 'add'; parentId: string; node: CNode; after?: string }
  | { type: 'duplicate'; id: string }
  | { type: 'move'; id: string; parentId: string; sibling?: { id: string; position: 'before' | 'after' } }
  /** every call of function `fn`: add an argument at the end, or remove the one at `index` */
  | { type: 'callArgs'; fn: string; add?: string; removeIndex?: number };

export interface TextChange { start: number; end: number; text: string }
export interface PatchResult {
  code: string;
  changes: TextChange[];
  warnings: string[];
  valid: boolean;           // no new syntax errors introduced
  errorsBefore: number;
  errorsAfter: number;
  infoLoss?: boolean;
  /** add or duplicate: where the new code starts in the new text */
  addedAt?: number;
}

const IDENT = /^(identifier|simple_identifier|type_identifier|constant|name|word|field_identifier|property_identifier|variable_name|shorthand_property_identifier|namespace_identifier)$/;
const BRANCH = new Set(['elif', 'else']);
const HANDLER = new Set(['catch', 'finally']);

function lineStart(code: string, idx: number) { return code.lastIndexOf('\n', idx - 1) + 1; }
function lineEnd(code: string, idx: number) { const e = code.indexOf('\n', idx); return e === -1 ? code.length : e; }
function lineIndent(code: string, idx: number) { const s = lineStart(code, idx); return code.slice(s).match(/^[ \t]*/)![0]; }

function detectUnit(code: string, langId: string): string {
  const spec = LANG_BY_ID[langId];
  const m = code.match(/\n(\t+|[ ]{2,8})\S/);
  if (m) return m[1].startsWith('\t') ? '\t' : ' '.repeat(Math.min(...[...code.matchAll(/\n([ ]+)\S/g)].map((x) => x[1].length).filter((n) => n > 0)) || m[1].length);
  return spec?.indent || '    ';
}

function applyChanges(code: string, changes: TextChange[]): string {
  const sorted = [...changes].sort((a, b) => b.start - a.start || b.end - a.end);
  let out = code;
  for (const c of sorted) out = out.slice(0, c.start) + c.text + out.slice(c.end);
  return out;
}

async function errorCount(code: string, langId: string): Promise<number> {
  const t = await parse(langId, code);
  if (!t) return 0;
  let n = 0;
  const rec = (x: TSNode) => { if (x.type === 'ERROR' || x.isMissing) n++; if (x.hasError) for (const c of x.children) if (c) rec(c); };
  rec(t.rootNode);
  t.delete();
  return n;
}

function enclosingScope(root: CNode, id: string): CNode {
  let cur: CNode | null = findParent(root, id);
  while (cur && !['function', 'method', 'constructor', 'file', 'program'].includes(cur.kind)) cur = findParent(root, cur.id);
  return cur || root;
}

function stmtKids(n: CNode): CNode[] {
  return n.children.filter((c) => !c.props.inline && !BRANCH.has(c.kind) && !HANDLER.has(c.kind) && c.ranges?.node);
}

function fullLineRange(code: string, r: Range): { start: number; end: number; full: boolean } {
  const s = r.start.index, e = r.end.index;
  const ls = lineStart(code, s);
  const le = lineEnd(code, e);
  const before = code.slice(ls, s);
  const after = code.slice(e, le);
  if (/^\s*$/.test(before) && /^\s*[;,]?\s*$/.test(after)) {
    return { start: ls, end: Math.min(le + 1, code.length), full: true };
  }
  return { start: s, end: e, full: false };
}

/** Moves a generated snippet (its first line at column 0, the rest indented relative to it) to `indent`. */
function reindent(text: string, indent: string): string {
  const ls = text.split('\n');
  const minIndent = Math.min(...ls.filter((l) => l.trim()).map((l) => l.match(/^\s*/)![0].length), Infinity);
  const cut = Number.isFinite(minIndent) ? minIndent : 0;
  return ls.map((l) => (l.trim() ? indent + l.slice(cut) : l)).join('\n');
}

/** Insert beside the exact source range, including when siblings share a line. */
function insertBeside(code: string, anchor: Range, raw: string, position: 'before' | 'after', langId: string): TextChange {
  const range = fullLineRange(code, anchor);
  const after = position === 'after';
  if (!range.full) {
    const at = after ? anchor.end.index : anchor.start.index;
    const text = raw.trimStart();
    if (langId === 'html') return { start: at, end: at, text };
    if (langId === 'python' && !text.includes('\n')) return { start: at, end: at, text: after ? '; ' + text : text + '; ' };
    const ind = lineIndent(code, anchor.start.index);
    return { start: at, end: at, text: after ? '\n' + reindent(raw, ind) : reindent(raw, '').trimStart() + '\n' + ind };
  }
  const at = after ? range.end : range.start;
  const ind = lineIndent(code, anchor.start.index);
  const text = langId === 'html' ? ind + raw.trimStart() : reindent(raw, ind);
  const prefix = after && code[at - 1] !== '\n' ? '\n' : '';
  return { start: at, end: at, text: prefix + text + '\n' };
}

function appendHtmlChild(code: string, target: CNode, raw: string, unit: string): TextChange | null {
  const range = target.ranges?.node;
  if (target.kind === 'file' || target.kind === 'program') {
    const at = code.length;
    return { start: at, end: at, text: (at && !code.endsWith('\n') ? '\n' : '') + raw.trimStart() + '\n' };
  }
  if (!range || target.kind !== 'element') return null;
  const close = /<\/\s*[\w-]+\s*>$/.exec(code.slice(range.start.index, range.end.index));
  if (!close) return null;
  const at = range.start.index + close.index;
  const start = lineStart(code, at);
  if (code.slice(start, at).trim()) return { start: at, end: at, text: raw.trimStart() };
  const last = stmtKids(target).at(-1)?.ranges?.node;
  const ind = last && fullLineRange(code, last).full ? lineIndent(code, last.start.index) : lineIndent(code, range.start.index) + unit;
  return { start, end: start, text: ind + raw.trimStart() + '\n' };
}

/** Split call arguments at top-level commas. */
function splitArgs(s: string): string[] {
  const out: string[] = []; let depth = 0, cur = '', q = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { cur += ch; if (ch === '\\') { cur += s[++i] ?? ''; continue; } if (ch === q) q = ''; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { q = ch; cur += ch; continue; }
    if ('([{'.includes(ch)) depth++;
    if (')]}'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function snippetFor(node: CNode, langId: string, unit: string, inClass?: CNode): string | null {
  const target = langId;
  if (node.props.text && node.kind === 'statement') return node.props.text;
  if (node.kind === 'comment') {
    const text = node.props.text || node.name || '';
    if (langId === 'html') return `<!-- ${text} -->`;
    if (langId === 'css') return `/* ${text} */`;
    return `${LANG_BY_ID[langId]?.comment || '//'} ${text}`;
  }
  if (node.kind === 'import' && ['java', 'kotlin', 'csharp', 'cpp'].includes(langId)) {
    // typed languages: the new import line itself (whole programs collect imports instead)
    const std: Record<string, string> = { java: 'java.util.List', kotlin: 'kotlin.math.max', csharp: 'System.Linq', cpp: 'cmath' };
    const mod = !node.props.module || node.props.module === 'math' ? std[langId] : node.props.module;
    return langId === 'java' ? `import ${mod};` : langId === 'kotlin' ? `import ${mod}` : langId === 'csharp' ? `using ${mod};` : `#include <${mod.replace(/^<|>$/g, '')}>`;
  }
  if (!(GEN_TARGETS as readonly string[]).includes(target)) return null;
  if (node.kind === 'assign' && node.name && !['html', 'css'].includes(langId)) {
    // code added from the map assigns to a variable that already exists: never a new declaration
    const op = node.props.op || '=';
    const v = node.props.value ?? '1';
    const line = op === '++' || op === '--' ? (langId === 'python' ? `${node.name} ${op[0]}= 1` : `${node.name}${op}`) : `${node.name} ${op} ${v}`;
    return langId === 'python' || langId === 'kotlin' ? line : `${line};`;
  }
  const snip = genSnippet(node, target, 0, unit, inClass);
  // a Java class added at the top of a file is a plain class (whole programs nest classes, hence `static`)
  if (snip && langId === 'java' && !inClass) return snip.replace(/^static (class|interface) /, '$1 ');
  return snip;
}

// ---------------------------------------------------------------- code embedded in a page (<style>, <script>)

/** The <style> / <script> whose code holds a topic, or null when the topic is the page's own. */
export function embedHost(root: CNode, id: string, self = false): CNode | null {
  let cur = findNode(root, id);
  if (cur && !self && cur.props.embed) cur = findParent(root, cur.id);
  while (cur) { if (cur.props.embed) return cur; cur = findParent(root, cur.id); }
  return null;
}

/** Where an edit happens: in the page, or in the virtual document of one <style> / <script>; 'mixed' crosses them. */
function editHost(root: CNode, op: EditOp): CNode | null | 'mixed' {
  switch (op.type) {
    case 'add': return embedHost(root, op.parentId, true);
    case 'move': { const a = embedHost(root, op.id), b = embedHost(root, op.parentId, true); return a === b ? a : 'mixed'; }
    case 'callArgs': return null;
    default: return embedHost(root, op.id);
  }
}

const unshiftPos = (p: Pos, by: Pos): Pos => ({ index: p.index - by.index, row: p.row - by.row, col: p.row === by.row ? p.col - by.col : p.col });
function unshiftNode(n: CNode, by: Pos): CNode {
  const ranges: Record<string, Range> = {};
  for (const [k, r] of Object.entries(n.ranges || {})) if (r) ranges[k] = { start: unshiftPos(r.start, by), end: unshiftPos(r.end, by) };
  return { ...n, props: { ...n.props }, ranges, children: n.children.map((c) => unshiftNode(c, by)) };
}
function endOf(text: string): Pos {
  const rows = text.split('\n');
  return { index: text.length, row: rows.length - 1, col: rows[rows.length - 1].length };
}

/**
 * The code of a <style> or <script> as its own document: the CSS / JavaScript topics with their ranges in that
 * document, so an edit is made by that language's rules; the result is put back in its place in the page.
 */
export function virtualDocument(code: string, analysis: FileAnalysis, host: CNode): { text: string; offset: number; analysis: FileAnalysis } {
  const e = host.props.embed!;
  const text = code.slice(e.start.index, e.end.index);
  const whole = { start: { index: 0, row: 0, col: 0 }, end: endOf(text) };
  const root: CNode = { id: host.id, kind: 'file', name: host.id, props: {}, children: host.children.map((c) => unshiftNode(c, e.start)), file: host.id, origin: 'code', ranges: { node: whole, body: whole }, scope: 'global' };
  return { text, offset: e.start.index, analysis: { ...analysis, language: e.lang, root, edges: [], diagnostics: [] } };
}

async function applyEmbedded(code: string, analysis: FileAnalysis, op: EditOp, host: CNode): Promise<PatchResult> {
  const v = virtualDocument(code, analysis, host);
  const r = await applyEdit(v.text, v.analysis, op);
  const tag = host.props.tag || (host.props.embed!.lang === 'css' ? 'style' : 'script');
  const close = new RegExp(`</${tag}`, 'i');
  const warnings = [...r.warnings];
  let valid = r.valid;
  if (close.test(r.code) && !close.test(v.text)) { valid = false; warnings.push(`The code contains </${tag}>, which would end the <${tag}> early.`); }
  // new code at the top level of the block takes the block's indentation, before the line of the closing tag
  let inner = r.code;
  let changes = r.changes.map((c) => ({ start: c.start + v.offset, end: c.end + v.offset, text: c.text }));
  let addedAt = r.addedAt !== undefined ? r.addedAt + v.offset : undefined;
  if (op.type === 'add' && op.parentId === host.id && r.changes.length === 1 && r.changes[0].start === r.changes[0].end) {
    const c = placeInBlock(v.text, r.changes[0]);
    inner = v.text.slice(0, c.start) + c.text + v.text.slice(c.end);
    changes = [{ start: c.start + v.offset, end: c.end + v.offset, text: c.text }];
    addedAt = c.start + v.offset + (c.text.length - c.text.trimStart().length);
  }
  let out = code.slice(0, v.offset) + inner + code.slice(v.offset + v.text.length);
  // a function of a classic <script> is global: its calls in on…="" attributes and in the page's other scripts follow its new name
  if (op.type === 'rename' && host.props.embed!.lang === 'javascript' && r.changes.length) {
    const fn = findNode(v.analysis.root, op.id);
    if (fn && fn.name && FN_KINDS.has(fn.kind) && fn.name !== op.name && /^[A-Za-z_$][\w$]*$/.test(op.name)) {
      const extra = renameAcrossPage(code, analysis.root, host, fn.name, op.name);
      if (extra.length) {
        changes = [...changes, ...extra].sort((a, b) => a.start - b.start);
        out = code;
        for (const c of [...changes].sort((a, b) => b.start - a.start)) out = out.slice(0, c.start) + c.text + out.slice(c.end);
        warnings.push(`Also renamed ${extra.length} use${extra.length === 1 ? '' : 's'} of ${fn.name}() in the page's on…="" attributes and other scripts.`);
      }
    }
  }
  return { ...r, code: out, changes, warnings, valid, addedAt };
}
const FN_KINDS = new Set(['function', 'method']);
/** Uses of a global function outside its own <script>: calls and references in on…="" attributes, calls in the other inline scripts. */
function renameAcrossPage(code: string, root: CNode, own: CNode, from: string, to: string): TextChange[] {
  const out: TextChange[] = [];
  const hosts: { start: number; end: number; js: boolean; self: boolean }[] = [];
  walk(root, (n) => { const e = n.props.embed; if (e) hosts.push({ start: e.start.index, end: e.end.index, js: e.lang === 'javascript', self: n === own }); });
  const inside = (i: number) => hosts.find((h) => i >= h.start && i < h.end);
  const id = from.replace(/[$]/g, '\\$&');
  // on…="…" / on…='…' outside the code blocks
  const attr = /\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi;
  for (let m: RegExpExecArray | null; (m = attr.exec(code));) {
    if (inside(m.index)) continue;
    const vStart = m.index + m[0].length - m[1].length + 1;
    const value = m[1].slice(1, -1);
    for (const u of value.matchAll(new RegExp(`(?<![\\w$.])${id}(?![\\w$])`, 'g'))) out.push({ start: vStart + u.index!, end: vStart + u.index! + from.length, text: to });
  }
  // calls in the page's other inline scripts
  for (const h of hosts) {
    if (!h.js || h.self) continue;
    const text = code.slice(h.start, h.end);
    for (const u of text.matchAll(new RegExp(`(?<![\\w$.])${id}(?=\\s*\\()`, 'g'))) {
      if (/function\s*$/.test(text.slice(Math.max(0, u.index! - 12), u.index!))) continue;
      out.push({ start: h.start + u.index!, end: h.start + u.index! + from.length, text: to });
    }
  }
  return out;
}
/** Code added at the top level of a <style>/<script>: indented like the code there, and kept above the closing tag's line. */
function placeInBlock(text: string, c: TextChange): TextChange {
  const pad = /\n([ \t]*)\S/.exec(text)?.[1] ?? '';
  let start = c.start, t = c.text;
  const lastNl = text.lastIndexOf('\n');
  if (lastNl >= 0 && !text.slice(lastNl + 1).trim() && start > lastNl) {
    start = lastNl + 1;
    t = t.replace(/^\s*\n/, '');
    if (!t.endsWith('\n')) t += '\n';
  }
  const lines = t.split('\n');
  const first = lines.find((l) => l.trim()) ?? '';
  const has = /^[ \t]*/.exec(first)![0].length;
  if (pad && has < pad.length) t = lines.map((l, i) => (!l.trim() || (i === 0 && start > 0 && text[start - 1] !== '\n') ? l : pad + l)).join('\n');
  return { start, end: start, text: t };
}

export async function applyEdit(code: string, analysis: FileAnalysis, op: EditOp): Promise<PatchResult> {
  if (analysis.language === 'html') {
    const host = editHost(analysis.root, op);
    if (host === 'mixed') return { code, changes: [], warnings: ['Code cannot be moved between the page and its <style> / <script>, or between two of them.'], valid: true, errorsBefore: 0, errorsAfter: 0 };
    if (host) return applyEmbedded(code, analysis, op, host);
  }
  const langId = analysis.language;
  const root = analysis.root;
  const warnings: string[] = [];
  const changes: TextChange[] = [];
  const unit = detectUnit(code, langId);
  const py = langId === 'python';
  const braces = langId !== 'python';
  const before = await errorCount(code, langId);
  let infoLoss = false;

  const node = 'id' in op ? findNode(root, op.id) : null;
  if ('id' in op && !node) throw new Error('Node not found: ' + op.id);

  switch (op.type) {
    case 'rename': {
      const n = node!;
      const old = n.name || '';
      if (!old || old === op.name) break;
      if (/[.\->]/.test(old)) {
        const r = n.ranges?.name;
        if (r) changes.push({ start: r.start.index, end: r.end.index, text: op.name });
        warnings.push('Only the selected occurrence was renamed (member expression).');
        break;
      }
      const global = ['function', 'method', 'class', 'interface', 'struct', 'enum', 'constructor', 'constant', 'table', 'module'].includes(n.kind) || n.scope === 'global';
      const scope = global ? root : enclosingScope(root, n.id);
      const sr = scope.ranges?.node;
      const lo = sr ? sr.start.index : 0, hi = sr ? sr.end.index : code.length;
      const tree = await parse(langId, code);
      if (!tree) break;
      const allowProps = ['method', 'function', 'field', 'constructor'].includes(n.kind);
      const rec = (x: TSNode) => {
        if (x.endIndex < lo || x.startIndex > hi) return;
        if (IDENT.test(x.type) && x.text.replace(/^\$/, '') === old) {
          if (!allowProps && /property_identifier|field_identifier/.test(x.type)) return;
          const pre = x.text.startsWith('$') ? '$' : '';
          changes.push({ start: x.startIndex, end: x.endIndex, text: pre + op.name });
          return;
        }
        for (const c of x.namedChildren) if (c) rec(c);
      };
      rec(tree.rootNode);
      tree.delete();
      if (!changes.length && n.ranges?.name) changes.push({ start: n.ranges.name.start.index, end: n.ranges.name.end.index, text: op.name });
      if (changes.length > 1) warnings.push(`Renamed ${changes.length} occurrences of "${old}" in ${global ? 'the file' : 'the enclosing scope'}.`);
      break;
    }
    case 'set': {
      const n = node!;
      const R = n.ranges || {};
      const val = op.value;
      if (op.field === 'static' && R.node) {
        // value '1' / '': add or remove `static` in the declaration, after its access modifiers
        const orig = code.slice(R.node.start.index, R.node.end.index);
        const nameAt = R.name ? R.name.start.index - R.node.start.index : orig.indexOf((n.name || '') + '(');
        const head = orig.slice(0, Math.max(0, nameAt));
        const has = /\bstatic\b/.exec(head);
        if (val && !has) {
          const mods = head.match(/^(?:\s*@[^\n]*\n)*\s*(?:(?:public|private|protected|internal)\s+)*/)?.[0].length || 0;
          changes.push({ start: R.node.start.index + mods, end: R.node.start.index + mods, text: 'static ' });
        } else if (!val && has) {
          const sp = head.slice(has.index).match(/^static\s+/)![0].length;
          changes.push({ start: R.node.start.index + has.index, end: R.node.start.index + has.index + sp, text: '' });
        }
        break;
      }
      if (op.field === 'dataType' && ['variable', 'constant', 'field'].includes(n.kind)) {
        // the declared type of a variable: replaced, added (Python, Kotlin: `name: T`) or removed where the language allows it
        const v = val.trim();
        const tr = R.type;
        if (tr) {
          const orig = code.slice(tr.start.index, tr.end.index);
          const colon = orig.match(/^:\s*/)?.[0] || '';
          if (v) { changes.push({ start: tr.start.index, end: tr.end.index, text: colon + v }); break; }
          if (py || langId === 'kotlin') {
            let st = tr.start.index;
            if (!colon) while (st > 0 && /[\s:]/.test(code[st - 1])) st--;
            changes.push({ start: st, end: tr.end.index, text: '' });
            break;
          }
          // Java, C#, C++: a declaration needs a type; `var`/`auto` lets the language work it out
          const auto = langId === 'cpp' ? 'auto' : langId === 'java' || langId === 'csharp' ? 'var' : '';
          if (auto && n.kind === 'variable') changes.push({ start: tr.start.index, end: tr.end.index, text: auto });
          else warnings.push('A declaration in this language needs a type.');
          break;
        }
        if (!v) break;
        if ((py || langId === 'kotlin') && R.name) { changes.push({ start: R.name.end.index, end: R.name.end.index, text: `: ${v}` }); break; }
        warnings.push(langId === 'javascript' ? 'JavaScript variables do not declare a type.' : 'The type of this variable cannot be changed from the map; edit the code directly.');
        break;
      }
      if (op.field === 'element' && R.node) {
        // value: "<tag> text" — change the tag name and/or the text of an HTML element, keeping its attributes
        const orig = code.slice(R.node.start.index, R.node.end.index);
        const m = val.trim().match(/^<\s*([A-Za-z][\w-]*)[^>]*>\s*([\s\S]*?)\s*(?:<\/\s*\1\s*>)?$/);
        const open = orig.match(/^<\s*([A-Za-z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/);
        if (!open) { warnings.push('This element cannot be edited from the map; edit the code directly.'); break; }
        const tag = m ? m[1] : open[1];
        const text = m ? m[2] : val.trim();
        const close = orig.match(new RegExp(`<\\/\\s*${open[1]}\\s*>$`, 'i'));
        const inner = close ? orig.slice(open[0].length, orig.length - close[0].length) : '';
        const nested = /<[A-Za-z]/.test(inner);
        if (nested && text !== (n.props.text || '').trim()) warnings.push('Only the tag was changed: this element contains other elements, edit their text on their own topics.');
        const newInner = nested || !close ? inner : escapeHtmlText(text);
        changes.push({ start: R.node.start.index, end: R.node.end.index, text: `<${tag}${open[2]}>${close ? newInner + `</${tag}>` : ''}` });
        break;
      }
      if (op.field === 'returnType' && ['function', 'method'].includes(n.kind)) {
        const v = val.trim();
        const rr = R.returnType, pr = R.params;
        if (rr) {
          if (v) { changes.push({ start: rr.start.index, end: rr.end.index, text: v }); break; }
          if (py || langId === 'kotlin') {
            // remove "-> T" / ": T" together with its arrow or colon
            let st = rr.start.index;
            while (st > 0 && /[\s:>-]/.test(code[st - 1])) st--;
            changes.push({ start: st, end: rr.end.index, text: '' });
            break;
          }
          changes.push({ start: rr.start.index, end: rr.end.index, text: RETURN_TYPES[langId]?.none || 'void' });
          break;
        }
        if (v && pr && (py || langId === 'kotlin')) { changes.push({ start: pr.end.index, end: pr.end.index, text: py ? ` -> ${v}` : `: ${v}` }); break; }
        if (!v) break;
        warnings.push(langId === 'javascript' ? 'JavaScript functions do not declare a return type.' : 'The return type of this function cannot be changed from the map; edit the code directly.');
        break;
      }
      if (op.field === 'attrs' && R.node) {
        // value: the new attribute list of an HTML element — only its opening tag changes
        const orig = code.slice(R.node.start.index, R.node.end.index);
        const open = orig.match(/^<\s*([A-Za-z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*?)(\s*\/?)>/);
        if (!open) { warnings.push('This element cannot be edited from the map; edit the code directly.'); break; }
        const attrs = val.trim();
        changes.push({ start: R.node.start.index, end: R.node.start.index + open[0].length, text: `<${open[1]}${attrs ? ' ' + attrs : ''}${open[3].trim() ? ' /' : ''}>` });
        break;
      }
      if (op.field === 'selector' && R.node) {
        // CSS rule: replace the selector before "{"
        const orig = code.slice(R.node.start.index, R.node.end.index);
        const brace = orig.indexOf('{');
        if (brace < 0) break;
        const ws = orig.slice(0, brace).match(/\s*$/)![0] || ' ';
        changes.push({ start: R.node.start.index, end: R.node.start.index + brace, text: val.trim().replace(/\s*\{.*$/, '') + ws });
        break;
      }
      if (op.field === 'args' && R.node) {
        // a call or a print: only what is between its parentheses changes (applied at once, formatting kept)
        const orig = code.slice(R.node.start.index, R.node.end.index);
        const cout = orig.match(/^((?:std::)?cout\s*<<\s*)([\s\S]*?)(\s*<<\s*(?:std::)?endl)?\s*;?$/);
        if (cout && langId === 'cpp') {
          const at = R.node.start.index + cout[1].length;
          changes.push({ start: at, end: at + cout[2].length, text: val.trim() });
          break;
        }
        const m = orig.match(/^((?:[\w$.:]|->)+)\s*\(([\s\S]*)\)\s*;?\s*$/);
        if (m) {
          const open = R.node.start.index + orig.indexOf('(', m[1].length) + 1;
          const close = R.node.start.index + orig.lastIndexOf(')');
          changes.push({ start: open, end: close, text: val.trim() });
          break;
        }
      }
      const map: Record<string, Range | undefined> = { condition: R.cond, value: R.value, header: R.header, params: R.params, text: R.node };
      const r = map[op.field];
      if (r) {
        let text = val;
        if (op.field === 'params') {
          const orig = code.slice(r.start.index, r.end.index);
          const keepSelf = py && /^\(\s*(self|cls)\b/.test(orig) && !/^\s*(self|cls)\b/.test(val) ? orig.match(/^\(\s*(self|cls)/)![1] + (val.trim() ? ', ' : '') : '';
          text = orig.startsWith('(') ? `(${keepSelf}${val})` : val;
        }
        if (op.field === 'condition' || op.field === 'value') text = expr(val, langId);
        if (op.field === 'header' && langId === 'csharp' && R.node) {
          // C#: `x in items` needs foreach, `i = 0; i < n; i++` needs for — the keyword follows the header
          const kw = code.slice(R.node.start.index).match(/^(foreach|for)\b/)?.[1];
          const want = /;/.test(val) ? 'for' : /^\s*(?:var|[\w<>[\],.?]+)\s+\w+\s+in\s/.test(val) ? 'foreach' : kw;
          if (kw && want && want !== kw) changes.push({ start: R.node.start.index, end: R.node.start.index + kw.length, text: want });
        }
        // a statement typed without its semicolon keeps the one it had
        if (op.field === 'text' && code[r.end.index - 1] === ';' && !/[;}]\s*$/.test(text)) text = text.replace(/\s*$/, ';');
        changes.push({ start: r.start.index, end: r.end.index, text });
        break;
      }
      // fallback: regenerate the statement from updated props
      const updated: CNode = JSON.parse(JSON.stringify(n));
      if (op.field === 'args') updated.props.args = val;
      else if (op.field === 'returnType') updated.props.returnType = val;
      else if (op.field === 'op') updated.props.op = val;
      else (updated.props as Record<string, unknown>)[op.field] = val;
      updated.origin = 'map';
      if (['function', 'method', 'class', 'if', 'for', 'while', 'try', 'switch'].includes(n.kind)) {
        warnings.push(`This property cannot be edited in place for "${n.kind}" nodes; edit the code directly.`);
        break;
      }
      const snip = snippetFor(updated, langId, unit);
      if (!snip || !R.node) { warnings.push('Editing this property is not supported for this language yet.'); break; }
      const fr = fullLineRange(code, R.node);
      const ind = lineIndent(code, R.node.start.index);
      const body = reindent(snip, ind);
      changes.push(fr.full ? { start: fr.start, end: fr.end, text: body + '\n' } : { start: R.node.start.index, end: R.node.end.index, text: snip.trim().replace(/;$/, code.slice(R.node.end.index, R.node.end.index + 1) === ';' ? '' : ';') });
      infoLoss = true;
      warnings.push('Statement regenerated from the map (its original formatting was replaced).');
      break;
    }
    case 'delete': {
      const n = node!;
      const r = n.ranges?.node;
      if (!r) throw new Error('Node has no source range');
      if (n.props.inline) { warnings.push('Inline expressions cannot be deleted from the map; edit the parent statement.'); break; }
      const fr = fullLineRange(code, r);
      let start = fr.start, end = fr.end;
      if (!fr.full && braces && (n.kind === 'elif' || n.kind === 'else')) {
        // " else if (...) {...}" → remove including preceding whitespace
        while (start > 0 && /[ \t]/.test(code[start - 1])) start--;
      }
      // also remove attached comment lines directly above
      if (fr.full && n.comments?.length) {
        let s = start;
        for (let i = 0; i < n.comments.length; i++) {
          const prevEnd = s - 1;
          if (prevEnd <= 0) break;
          const ps = lineStart(code, prevEnd);
          const line = code.slice(ps, prevEnd).trim();
          if (/^(#|\/\/|--|%|\/\*|\*)/.test(line)) s = ps; else break;
        }
        start = s;
      }
      let replacement = '';
      const parent = findParent(root, n.id);
      if (py && parent && n.kind !== 'elif' && n.kind !== 'else' && n.kind !== 'catch' && n.kind !== 'finally') {
        const siblings = stmtKids(parent).filter((k) => k.kind !== 'comment');
        if (siblings.length === 1 && parent.kind !== 'file') replacement = lineIndent(code, r.start.index) + 'pass\n';
      }
      if (n.kind === 'if' && py === false) { /* deleting whole chain incl. branches */ }
      changes.push({ start, end, text: replacement });
      break;
    }
    case 'add': {
      const parent = findNode(root, op.parentId);
      if (!parent) throw new Error('Parent not found');
      const child = op.node;
      const inClass = ['class', 'struct', 'interface'].includes(parent.kind) ? parent : undefined;
      // ---- branches (elif/else/catch/finally) are attached to their chain
      if (BRANCH.has(child.kind) || HANDLER.has(child.kind)) {
        const pr = parent.ranges?.node;
        if (!pr) throw new Error('Parent has no range');
        const ind = lineIndent(code, pr.start.index);
        const existingElse = parent.children.find((c) => c.kind === (BRANCH.has(child.kind) ? 'else' : 'finally'));
        const condRaw = child.props.condition || 'true';
        const cond = expr(condRaw, langId);
        const kidsText = child.children.map((k) => snippetFor(k, langId, unit, inClass)).filter((x): x is string => !!x).map((s) => reindent(s, ind + unit)).join('\n');
        let text = '';
        if (py) {
          const head = child.kind === 'elif' ? `elif ${cond}:` : child.kind === 'else' ? 'else:' : child.kind === 'catch' ? `except ${child.props.exception || 'Exception'}${child.props.alias ? ' as ' + child.props.alias : ''}:` : 'finally:';
          text = `${ind}${head}\n${kidsText || ind + unit + 'pass'}\n`;
          const at = existingElse && child.kind !== existingElse.kind && existingElse.ranges?.node ? lineStart(code, existingElse.ranges.node.start.index) : Math.min(lineEnd(code, pr.end.index) + 1, code.length);
          changes.push({ start: at, end: at, text: at === code.length && !code.endsWith('\n') ? '\n' + text : text });
        } else if (braces) {
          const kt = langId === 'kotlin';
          const exc = langId === 'cpp' && (!child.props.exception || child.props.exception === 'Exception') ? 'const std::exception&' : child.props.exception;
          const head = child.kind === 'elif' ? `else if (${cond})` : child.kind === 'else' ? 'else' : child.kind === 'catch' ? (kt ? `catch (${child.props.alias || 'e'}: ${exc || 'Exception'})` : `catch (${exc ? exc + ' ' : ''}${child.props.alias || 'e'})`) : 'finally';
          const blockText = `${head} {\n${kidsText ? kidsText + '\n' : ''}${ind}}`;
          if (existingElse && child.kind !== existingElse.kind && existingElse.ranges?.node) {
            const at = existingElse.ranges.node.start.index;
            changes.push({ start: at, end: at, text: blockText + ' ' });
          } else {
            changes.push({ start: pr.end.index, end: pr.end.index, text: ' ' + blockText });
          }
        } else {
          warnings.push('Adding branches is not supported for this language yet.');
        }
        break;
      }
      if (child.kind === 'case' && parent.kind === 'switch' && braces) {
        // a new case goes last in its switch (before `default`), with a break so it never falls through
        const pr = parent.ranges?.node;
        if (!pr) throw new Error('Parent has no range');
        const close = code.lastIndexOf('}', pr.end.index - 1);
        const ind = lineIndent(code, pr.start.index) + unit;
        const def = parent.children.find((c) => c.kind === 'case' && (c.props.condition === 'default' || !c.props.condition) && c.ranges?.node);
        const at = def ? lineStart(code, def.ranges!.node!.start.index) : lineStart(code, close);
        const cond = child.props.condition || '1';
        const kidsText = child.children.map((k) => snippetFor(k, langId, unit, inClass)).filter((x): x is string => !!x).map((x) => reindent(x, ind + unit)).join('\n');
        const text = langId === 'kotlin'
          ? `${ind}${cond} -> {\n${kidsText ? kidsText + '\n' : ''}${ind}}\n`
          : `${ind}case ${cond}:\n${kidsText ? kidsText + '\n' : ''}${ind}${unit}break;\n`;
        changes.push({ start: at, end: at, text });
        break;
      }
      // a new topic's placeholder name must not clash with a name the code already uses
      if (child.name && ['variable', 'constant', 'field', 'function', 'method', 'class'].includes(child.kind) && PLACEHOLDER_NAMES.has(child.name) && new RegExp(`\\b${child.name}\\b`).test(code)) {
        let i = 2; while (new RegExp(`\\b${child.name}${i}\\b`).test(code)) i++;
        child.name = `${child.name}${i}`;
      }
      let snip = snippetFor(child, langId, unit, inClass);
      // C++ without `using namespace std;`: the standard names are written in full (std::cout…)
      if (snip && langId === 'cpp' && !/using\s+namespace\s+std\s*;/.test(code)) snip = withStd(snip);
      // Java input reads from the file's Scanner, declared once (whole programs have their own `__in`)
      if (snip && langId === 'java' && /\b__in\./.test(snip)) {
        const sc = code.match(/Scanner\s+(\w+)\s*=\s*new\s+Scanner\s*\(\s*System\.in\s*\)/)?.[1];
        snip = sc ? snip.replace(/\b__in\./g, sc + '.') : 'Scanner scanner = new Scanner(System.in);\n' + snip.replace(/\b__in\./g, 'scanner.');
      }
      if (!snip) { warnings.push(`Code generation for ${LANG_BY_ID[langId]?.name} is AI-assisted; the node was added to the map only.`); break; }
      if (op.after && child.kind !== 'import') { // imports always go with the other imports
        // insert right after a given statement, at its indentation (adding "under" a topic that cannot hold children)
        const anchor = findNode(root, op.after);
        const ar = anchor?.ranges?.node;
        if (!anchor || !ar) throw new Error('Cannot find where to insert the new code');
        const ind = lineIndent(code, ar.start.index);
        if (py && code.slice(ar.start.index, ar.end.index).trim() === 'pass') { changes.push({ start: ar.start.index, end: ar.end.index, text: reindent(snip, ind).trimStart() }); break; }
        const at = lineEnd(code, ar.end.index);
        const decl = ['function', 'method', 'class', 'constructor', 'struct', 'interface'].includes(child.kind) || ['function', 'method', 'class', 'struct', 'interface'].includes(anchor.kind);
        changes.push({ start: at, end: at, text: '\n' + (decl ? '\n' : '') + reindent(snip, ind) });
        break;
      }
      if (langId === 'html') {
        // HTML: the page's top level means inside <body>; an element without children gets the code between its tags
        let host = parent;
        if (parent.kind === 'file' || parent.kind === 'program') {
          let body: CNode | undefined;
          walk(root, (x) => { if (!body && x.kind === 'element' && x.props.tag === 'body') body = x; });
          if (body) host = body;
        }
        const hr = host.ranges?.node;
        if (host.kind === 'element' && hr && !host.children.some((c) => c.kind === 'element' || c.kind === 'comment')) {
          const txt = code.slice(hr.start.index, hr.end.index);
          const open = txt.match(/^<[^>]*>/), close = txt.match(/<\/\s*[\w-]+\s*>$/);
          if (open && close) {
            const ind = lineIndent(code, hr.start.index);
            const at = hr.start.index + open[0].length, end = hr.end.index - close[0].length;
            const inner = code.slice(at, end);
            const text = inner.trim() ? `\n${ind}${unit}${inner.trim()}` : '';
            changes.push({ start: at, end, text: `${text}\n${reindent(snip, ind + unit)}\n${ind}` });
            break;
          }
        }
        if (host !== parent) {
          const last = host.children[host.children.length - 1];
          const lr = last?.ranges?.node;
          if (lr) { const ind = lineIndent(code, lr.start.index); const at = lineEnd(code, lr.end.index); changes.push({ start: at, end: at, text: '\n' + reindent(snip, ind) }); break; }
        }
      }
      const kids = stmtKids(parent).filter((k) => !(parent.kind === 'class' && k.kind === 'comment'));
      if (parent.kind === 'file' || parent.kind === 'program') {
        const isDecl = ['function', 'class', 'struct', 'interface', 'enum', 'import', 'constant', 'rule'].includes(child.kind);
        if (['java', 'csharp'].includes(langId) && !(langId === 'csharp' && !isDecl)) warnings.push(`In ${LANG_BY_ID[langId].name}, top-level ${child.kind} declarations must be placed inside a class. Add it under a class node instead.`);
        if (langId === 'cpp' && !isDecl) warnings.push('Executable statements must be placed inside a function (e.g. main) in this language.');
        let at = code.length;
        let text = (code.endsWith('\n') || !code ? '' : '\n') + (isDecl && code.trim() ? '\n' : '') + snip + '\n';
        if (child.kind === 'import') {
          const imps = kids.filter((k) => k.kind === 'import');
          const last = imps[imps.length - 1];
          const pkg = /^(?:\s*(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/))*\s*package\b[^\n]*\n/.exec(code);
          at = last?.ranges?.node ? Math.min(lineEnd(code, last.ranges.node.end.index) + 1, code.length) : pkg ? pkg[0].length : 0;
          text = snip + '\n';
        } else if (py && !isDecl) {
          // keep statements before a trailing `if __name__ == "__main__":` guard? append at end is fine
        }
        changes.push({ start: at, end: at, text });
        break;
      }
      const body = parent.ranges?.body;
      // Python: the `pass` of an empty block is replaced by the first real code added to it
      const lonePass = py && kids.length === 1 && kids[0].ranges?.node && code.slice(kids[0].ranges.node.start.index, kids[0].ranges.node.end.index).trim() === 'pass' ? kids[0] : null;
      if (lonePass) {
        const r = lonePass.ranges!.node!;
        changes.push({ start: r.start.index, end: r.end.index, text: reindent(snip, lineIndent(code, r.start.index)).trimStart() });
      } else if (kids.length) {
        const anchor = kids[kids.length - 1];
        const ar = anchor.ranges!.node!;
        let ind = lineIndent(code, ar.start.index);
        let at = lineEnd(code, ar.end.index);
        if (body && at > body.end.index - 1) { at = ar.end.index; if (lineStart(code, ar.start.index) === lineStart(code, parent.ranges!.node!.start.index)) ind += unit; }
        const sep = ['function', 'method', 'class', 'constructor'].includes(child.kind) ? '\n' : '';
        changes.push({ start: at, end: at, text: '\n' + sep + reindent(snip, ind) });
      } else if (body) {
        const pInd = lineIndent(code, parent.ranges!.node!.start.index);
        const ind = pInd + unit;
        if (py) {
          const at = lineEnd(code, body.end.index);
          changes.push({ start: at, end: at, text: '\n' + reindent(snip, ind) });
        } else {
          const bodyText = code.slice(body.start.index, body.end.index);
          const open = bodyText.indexOf('{');
          const close = bodyText.lastIndexOf('}');
          if (open !== -1 && close > open) {
            changes.push({ start: body.start.index + open + 1, end: body.start.index + close, text: '\n' + reindent(snip, ind) + '\n' + pInd });
          } else {
            const at = lineEnd(code, body.end.index);
            changes.push({ start: at, end: at, text: '\n' + reindent(snip, ind) });
          }
        }
      } else {
        warnings.push('Could not find where to insert code for this parent.');
      }
      break;
    }
    case 'callArgs': {
      const short = (c: string) => c.replace(/^new\s+/, '').split(/\.|->|::/).pop() || '';
      walk(root, (x) => {
        if (x.kind !== 'call' || short(x.props.callee || x.name || '') !== op.fn || !x.ranges?.node) return;
        const r = x.ranges.node;
        if (changes.some((c) => r.start.index < c.end && r.end.index > c.start)) { warnings.push(`A call of ${op.fn}() inside another one was not updated; check it.`); return; }
        const txt = code.slice(r.start.index, r.end.index);
        const open = txt.indexOf('('), close = txt.lastIndexOf(')');
        if (open < 0 || close < open) return;
        const inner = txt.slice(open + 1, close);
        const args = splitArgs(inner);
        if (op.add !== undefined) args.push(op.add);
        if (op.removeIndex !== undefined && op.removeIndex < args.length) args.splice(op.removeIndex, 1);
        changes.push({ start: r.start.index + open + 1, end: r.start.index + close, text: args.join(', ') });
      });
      if (changes.length) warnings.push(`Updated ${changes.length} call${changes.length > 1 ? 's' : ''} of ${op.fn}().`);
      break;
    }
    case 'duplicate': {
      const n = node!;
      if (n === root || !canRearrangeCode(n)) { warnings.push('This topic cannot be duplicated from the map.'); break; }
      const r = n.ranges!.node!;
      const fr = fullLineRange(code, r);
      const raw = code.slice(fr.start, fr.end).trimEnd();
      changes.push(insertBeside(code, r, raw, 'after', langId));
      break;
    }
    case 'move': {
      const n = node!;
      const parent = findParent(root, n.id);
      const target = findNode(root, op.parentId);
      if (!parent || !target || !canRearrangeCode(n) || findNode(n, target.id)) { warnings.push('This topic cannot be moved to that location.'); break; }
      const anchor = op.sibling && target.children.find((c) => c.id === op.sibling!.id);
      if (op.sibling ? !anchor || anchor === n || !canRearrangeCode(anchor) : !canHoldCode(target)) {
        warnings.push('This topic cannot be moved to that location.'); break;
      }
      if (parent === target) {
        const index = parent.children.indexOf(n);
        if (anchor ? parent.children[index + (op.sibling!.position === 'before' ? 1 : -1)] === anchor : parent.children.at(-1) === n) break;
      }
      const r = n.ranges!.node!;
      const fr = fullLineRange(code, r);
      const del = await applyEdit(code, analysis, { type: 'delete', id: n.id });
      const removal = del.changes[0];
      warnings.push(...del.warnings);
      if (!removal) break;
      const raw = code.slice(removal.start, fr.end).trimEnd();
      let insertions: TextChange[];
      if (anchor && op.sibling) {
        insertions = [insertBeside(code, anchor.ranges!.node!, raw, op.sibling.position, langId)];
      } else if (langId === 'html') {
        const insertion = appendHtmlChild(code, target, raw, unit);
        insertions = insertion ? [insertion] : [];
      } else {
        const snippet: CNode = { id: 'tmp', kind: 'statement', props: { text: raw }, children: [], origin: 'map' };
        const ins = await applyEdit(code, analysis, { type: 'add', parentId: target.id, node: snippet });
        warnings.push(...ins.warnings);
        insertions = ins.changes;
      }
      if (!insertions.length || insertions.some((c) => c.start < removal.end && (c.start > removal.start || c.end > removal.start))) {
        warnings.push('Could not insert the moved topic safely at that location.'); break;
      }
      changes.push(removal, ...insertions);
      break;
    }
  }
  let addedAt: number | undefined;
  if (op.type === 'duplicate' && changes.length === 1) {
    const { start, text } = changes[0];
    addedAt = start + text.length - text.trimStart().length;
  } else if ((op.type === 'add' || op.type === 'set') && changes.length === 1) {
    // what the new code needs from the standard library comes with it (using System; #include <iostream>…)
    const main = changes[0];
    for (const inc of neededImports(main.text, code, langId)) changes.push(inc);
    const shift = changes.slice(1).filter((c) => c.start <= main.start).reduce((t, c) => t + c.text.length - (c.end - c.start), 0);
    if (op.type === 'add') addedAt = main.start + shift + (main.text.length - main.text.trimStart().length);
  }
  const newCode = applyChanges(code, changes);
  const after = newCode === code ? before : await errorCount(newCode, langId);
  return { code: newCode, changes, warnings, valid: after <= before, errorsBefore: before, errorsAfter: after, infoLoss, addedAt };
}

/** cout / string / vector… → std::cout… outside string literals and where not already qualified. */
function withStd(code: string): string {
  return code.split(/("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')/).map((part, i) => (i % 2 ? part : part.replace(/(?<![\w:.>])(cout|cin|cerr|endl|string|vector|to_string|getline)\b(?!\s*=[^=])/g, (m, w, off: number, all: string) => (w === 'string' && /\bstd::$/.test(all.slice(0, off)) ? m : `std::${w}`)))).join('');
}

const NEEDS: Record<string, [RegExp, string, RegExp][]> = {
  csharp: [[/\bConsole\./, 'using System;', /^\s*using\s+System\s*;/m], [/\b(List|Dictionary)</, 'using System.Collections.Generic;', /^\s*using\s+System\.Collections\.Generic\s*;/m], [/\.(Where|Select|Sum|OrderBy)\(/, 'using System.Linq;', /^\s*using\s+System\.Linq\s*;/m]],
  cpp: [[/\bstd::(cout|cin|endl|cerr)\b/, '#include <iostream>', /#include\s*<iostream>/], [/\bstd::vector\b/, '#include <vector>', /#include\s*<vector>/], [/\bstd::string\b/, '#include <string>', /#include\s*<(string|iostream)>/]],
  java: [[/\bScanner\b/, 'import java.util.Scanner;', /^\s*import\s+java\.util\.(Scanner|\*)\s*;/m], [/\b(ArrayList|List)</, 'import java.util.*;', /^\s*import\s+java\.util\.(\*|List|ArrayList)\s*;/m]],
};

/** Imports / includes the added text uses and the file does not have yet: inserted after the file's last one (or at its top). */
function neededImports(text: string, code: string, langId: string): TextChange[] {
  const out: string[] = [];
  for (const [use, line, has] of NEEDS[langId] || []) if (use.test(text) && !has.test(code) && !out.includes(line)) out.push(line);
  if (!out.length) return [];
  const re = langId === 'cpp' ? /^#include[^\n]*\n/gm : langId === 'csharp' ? /^using\s[^\n]*;\s*\n/gm : /^(?:package|import)\s[^\n]*;\s*\n/gm;
  let at = 0; for (const m of code.matchAll(re)) at = (m.index || 0) + m[0].length;
  return [{ start: at, end: at, text: out.join('\n') + '\n' + (at === 0 && code.trim() ? '\n' : '') }];
}

export function describeNodeForEdit(n: CNode): { field: string; value: string }[] {
  const out: { field: string; value: string }[] = [];
  if (n.props.condition !== undefined) out.push({ field: 'condition', value: n.props.condition });
  if (n.props.value !== undefined) out.push({ field: 'value', value: n.props.value });
  if (n.props.header !== undefined) out.push({ field: 'header', value: n.props.header });
  if (n.props.params) out.push({ field: 'params', value: paramsText(n) });
  return out;
}
