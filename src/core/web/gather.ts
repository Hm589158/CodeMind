/**
 * CSS written in several places — linked files, `<style>` blocks, `style=""` — seen as one, and gathered into one
 * place on request.
 *
 * - `selectorView`: every rule written for one selector, wherever it is, and the value each property ends up with
 *   (the one place where a selector's CSS can be read; edits still go where each declaration is written).
 * - `gatherCss`: moves CSS into one place (a stylesheet or the page's `<style>`), merging rules with the same
 *   selector. Nothing is moved on trust: the cascade is computed for every element of every page that uses the
 *   changed files, before and after (with the classes JavaScript adds), and a piece of CSS whose move would change
 *   how anything looks stays where it is, with the reason.
 */
import { attr, type El } from './dom';
import { bestMatch } from './selector';
import { styleSignature, findFile, type Rule, type DeclSpan } from './css';
import { webModel, dynamicClasses, type WebModel } from './model';
import { Patch, addToTag, appendToBlock, appendToFile, checkEdits, link, newBlock, newIdFor, patchDecls, styleBlocks, type DeclEdit, type FileEdit } from './edit';

type Files = { path: string; content: string; lang?: string }[];

/** One way of writing a selector: spaces, combinators and the order of a list do not matter. */
export function normSelector(sel: string): string {
  const parts: string[] = [];
  let depth = 0, cur = '';
  for (const c of sel) {
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    if (c === ',' && depth === 0) { parts.push(cur); cur = ''; } else cur += c;
  }
  parts.push(cur);
  return parts.map((p) => p.replace(/\s*([>+~])\s*/g, '$1').replace(/\s+/g, ' ').trim()).filter(Boolean).sort().join(',');
}

// ---------------------------------------------------------------- one selector, everywhere

export interface PropResult { prop: string; value: string; important: boolean; rule: Rule; decl: DeclSpan; overridden: { rule: Rule; decl: DeclSpan }[] }
export interface SelectorView {
  selector: string;
  /** every rule written for this selector, in cascade order (files, <style>, nested, @media) */
  rules: Rule[];
  /** the value each property ends up with for this selector (rules without a condition) */
  result: PropResult[];
  /** the same, for each condition (@media / states) */
  conditional: { when: string; result: PropResult[] }[];
}

const winsOver = (a: { decl: DeclSpan; rule: Rule }, b: { decl: DeclSpan; rule: Rule }) =>
  a.decl.important !== b.decl.important ? a.decl.important : a.rule.order !== b.rule.order ? a.rule.order > b.rule.order : a.decl.start > b.decl.start;

function resultOf(rules: Rule[]): PropResult[] {
  const by = new Map<string, { decl: DeclSpan; rule: Rule }[]>();
  for (const r of rules) for (const d of r.decls) { const k = d.prop.startsWith('--') ? d.prop : d.prop.toLowerCase(); const l = by.get(k) || []; l.push({ decl: d, rule: r }); by.set(k, l); }
  const out: PropResult[] = [];
  for (const [prop, l] of by) {
    const win = l.reduce((a, b) => (winsOver(b, a) ? b : a));
    out.push({ prop, value: win.decl.value, important: win.decl.important, rule: win.rule, decl: win.decl, overridden: l.filter((x) => x !== win) });
  }
  return out;
}

/** Every rule written for a selector in the page's CSS (wherever it is) and the value each property ends up with. */
export function selectorView(m: WebModel, selector: string): SelectorView {
  const key = normSelector(selector);
  const rules = m.css.rules.filter((r) => normSelector(r.selector) === key).sort((a, b) => a.order - b.order);
  const plain = rules.filter((r) => !r.media);
  const whens = [...new Set(rules.filter((r) => r.media).map((r) => r.media!))];
  return { selector, rules, result: resultOf(plain), conditional: whens.map((w) => ({ when: w, result: resultOf(rules.filter((r) => r.media === w)) })) };
}

// ---------------------------------------------------------------- top-level blocks of a stylesheet

interface Block { path: string; start: number; end: number; kind: 'rule' | 'at' | 'import' | 'other'; prelude: string; text: string; line: number }

function skipComment(t: string, i: number) { const e = t.indexOf('*/', i + 2); return e < 0 ? t.length : e + 2; }
const lineAt = (t: string, at: number) => { let n = 1; for (let i = 0; i < at && i < t.length; i++) if (t.charCodeAt(i) === 10) n++; return n; };

/** The top-level rules, at-rule blocks and statements of CSS text, each with the comment written just above it. */
export function blocksOf(path: string, text: string, from: number, to: number): Block[] {
  const out: Block[] = [];
  let i = from;
  let attached = -1; // a comment right above the next block
  while (i < to) {
    const c = text[i];
    if (/\s/.test(c)) { if (c === '\n' && attached >= 0 && /\n[ \t]*$/.test(text.slice(attached, i))) attached = -1; i++; continue; }
    if (text.startsWith('/*', i)) { const e = skipComment(text, i); if (attached < 0) attached = i; i = e; continue; }
    // the block: up to `;` (a statement) or its `{ … }`
    let j = i, q = '', end = -1, brace = -1;
    while (j < to) {
      const x = text[j];
      if (q) { if (x === '\\') j++; else if (x === q) q = ''; j++; continue; }
      if (text.startsWith('/*', j)) { j = skipComment(text, j); continue; }
      if (x === '"' || x === "'") q = x;
      else if (x === ';') { end = j + 1; break; }
      else if (x === '{') { brace = j; break; }
      else if (x === '}') { end = j + 1; break; }
      j++;
    }
    if (brace >= 0) {
      let d = 1, k = brace + 1; q = '';
      while (k < to && d) {
        const x = text[k];
        if (q) { if (x === '\\') k++; else if (x === q) q = ''; k++; continue; }
        if (text.startsWith('/*', k)) { k = skipComment(text, k); continue; }
        if (x === '"' || x === "'") q = x; else if (x === '{') d++; else if (x === '}') d--;
        k++;
      }
      end = k;
    }
    if (end < 0) end = to;
    const prelude = text.slice(i, brace >= 0 ? brace : end).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/;$/, '').trim();
    const start = attached >= 0 ? attached : i;
    const kind: Block['kind'] = brace < 0 ? (/^@import\b/i.test(prelude) ? 'import' : 'other') : prelude.startsWith('@') ? 'at' : 'rule';
    out.push({ path, start, end, kind, prelude, text: text.slice(start, end), line: lineAt(text, i) });
    attached = -1;
    i = end;
  }
  return out;
}

/** The text of a block without the indentation it had where it was written. */
function dedent(t: string): string {
  const lines = t.split('\n');
  const ind = Math.min(...lines.slice(1).filter((l) => l.trim()).map((l) => /^[ \t]*/.exec(l)![0].length), Infinity);
  return lines.map((l, i) => (i === 0 || !Number.isFinite(ind) ? l.trimStart() : l.slice(ind))).join('\n').trimEnd();
}
/** Where a block is taken out: its whole lines when it is alone on them. */
function cutRange(text: string, s: number, e: number, from: number, to: number): [number, number] {
  const ls = text.lastIndexOf('\n', s - 1) + 1;
  let le = text.indexOf('\n', e); if (le < 0 || le > to) le = to;
  if (ls >= from && !text.slice(ls, s).trim() && !text.slice(e, le).trim()) return [ls, Math.min(le + 1, to)];
  return [s, e];
}

// ---------------------------------------------------------------- what the pages look like

/** Every element of every page that uses these files, with how it is styled (and after JavaScript adds a class). */
function signatures(files: Files, pages: string[]): string {
  const out: string[] = [];
  for (const page of pages) {
    const m = webModel(files, page); if (!m) continue;
    for (const el of m.dom.all) {
      if (/^(style|link|script|head|meta|title|base)$/.test(el.tag)) continue;
      out.push(`${page}#${el.tag}:${styleSignature(el, m.dom, m.css)}`);
      for (const d of dynamicClasses(m, el)) {
        const ghost: El = { ...el, classes: [...el.classes, d.cls] };
        out.push(`  +.${d.cls}:${styleSignature(ghost, { ...m.dom, all: m.dom.all.map((e) => (e === el ? ghost : e)) }, m.css)}`);
      }
    }
  }
  return out.join('\n');
}
/** The project's pages that use any of these files (the page itself included). */
function pagesUsing(files: Files, paths: Set<string>): string[] {
  const out: string[] = [];
  for (const f of files) {
    if (!/\.html?$/i.test(f.path) && f.lang !== 'html') continue;
    if (paths.has(f.path)) { out.push(f.path); continue; }
    const m = webModel(files, f.path);
    if (m && m.css.sources.some((s) => paths.has(s.path))) out.push(f.path);
  }
  return out;
}

// ---------------------------------------------------------------- gathering

export type GatherTarget = { kind: 'external'; path: string } | { kind: 'internal' } | { kind: 'rule'; rule: Rule };
export interface GatherOptions {
  target: GatherTarget;
  /** what is gathered (for a rule target: the rules with its selector) */
  internal?: boolean; inline?: boolean; external?: boolean;
}
export interface GatherItem { label: string; path: string; line: number; how?: 'merged' | 'moved'; why?: string }
export interface GatherReport { edits: FileEdit[]; moved: GatherItem[]; kept: GatherItem[]; warnings: string[]; error?: string }

interface Unit {
  label: string; path: string; line: number;
  /** a rule block / at-rule block / style="" */
  block?: Block; media?: string;
  inline?: { el: El; rule: Rule; selector: string; addId?: string };
  /** selector of a rule (for merging) */
  selector?: string;
  decls?: DeclSpan[];
  /** the <style> element it is in */
  styleEl?: El;
}
type Mode = 'merge' | 'append';

const declText = (d: { prop: string; value: string; important?: boolean }) => `${d.prop}: ${d.value}${d.important ? ' !important' : ''};`;

/**
 * Gather the page's CSS into one place. Returns the edits (one step to undo), what was moved or merged, and
 * what stayed where it is and why.
 */
export function gatherCss(files: Files, pagePath: string, o: GatherOptions): GatherReport {
  const m = webModel(files, pagePath);
  if (!m) return { edits: [], moved: [], kept: [], warnings: [], error: 'The page is not in the project.' };
  const t = o.target;
  const targetPath = t.kind === 'external' ? t.path : t.kind === 'rule' ? t.rule.source.path : pagePath;
  const targetStyle = t.kind === 'internal' ? styleBlocks(m)[0] : t.kind === 'rule' && t.rule.source.kind === 'internal' ? t.rule.source.el : undefined;
  const ruleKey = t.kind === 'rule' ? normSelector(t.rule.selector) : '';

  // ---- what can be gathered
  const units: Unit[] = [];
  const sheetBlocks = new Map<El, Block[]>();
  if (o.internal !== false) for (const st of styleBlocks(m)) {
    const bs = blocksOf(pagePath, m.dom.text, st.innerStart, st.innerEnd);
    sheetBlocks.set(st, bs);
    if (st === targetStyle && t.kind !== 'rule') continue;
    const media = attr(st, 'media') || undefined;
    for (const b of bs) {
      if (b.kind === 'import' || b.kind === 'other') continue;
      const rule = b.kind === 'rule' ? m.css.rules.find((r) => r.source.path === pagePath && r.start >= b.start && r.start < b.end && !r.nested) : undefined;
      if (t.kind === 'rule' && (b.kind !== 'rule' || media || !rule || normSelector(rule.selector) !== ruleKey || rule === t.rule)) continue;
      units.push({ label: b.prelude, path: pagePath, line: b.line, block: b, media, selector: rule?.selector, decls: rule?.decls, styleEl: st });
    }
  }
  if (o.external) for (const src of m.css.sources) {
    if (src.kind !== 'external' || src.path === targetPath && t.kind !== 'rule') continue;
    const f = findFile(m.files, src.path); if (!f) continue;
    for (const b of blocksOf(src.path, f.content, 0, f.content.length)) {
      if (b.kind === 'import' || b.kind === 'other') continue;
      const rule = b.kind === 'rule' ? m.css.rules.find((r) => r.source.path === src.path && r.start >= b.start && r.start < b.end && !r.nested) : undefined;
      if (t.kind === 'rule' && (b.kind !== 'rule' || src.media || !rule || normSelector(rule.selector) !== ruleKey || rule === t.rule)) continue;
      units.push({ label: b.prelude, path: src.path, line: b.line, block: b, media: src.media, selector: rule?.selector, decls: rule?.decls });
    }
  }
  if (o.inline && t.kind !== 'rule') for (const [el, rule] of m.css.inline) {
    if (!rule.decls.length) continue;
    const unique = el.id && m.dom.all.filter((e) => e.id === el.id).length === 1;
    const id = unique ? el.id! : newIdFor(m, el);
    const tag = `<${el.tag}${el.id ? '#' + el.id : ''}>`;
    units.push({ label: `style="" of ${tag}`, path: pagePath, line: el.line, inline: { el, rule, selector: '#' + id, addId: unique ? undefined : id }, selector: '#' + id, decls: rule.decls });
  }
  if (!units.length) return { edits: [], moved: [], kept: [], warnings: [], error: t.kind === 'rule' ? `"${t.rule.selector}" is written only here.` : 'There is no CSS to gather: it is already in one place.' };

  // ---- the rules of the target a unit can be merged into (a plain top-level rule with the same selector)
  const targetRules = t.kind === 'rule' ? [t.rule] : m.css.rules.filter((r) => !r.nested && !r.media && r.source.kind !== 'inline' && r.source.path === targetPath && (t.kind === 'external' || r.source.el === targetStyle));
  const mergeInto = (u: Unit): Rule | undefined => {
    if (!u.selector || u.media || (u.block && u.block.kind !== 'rule')) return undefined;
    const k = normSelector(u.selector);
    const same = targetRules.filter((r) => normSelector(r.selector) === k);
    return same[same.length - 1];
  };

  // ---- the code with a set of units gathered
  const build = (take: { u: Unit; mode: Mode }[]): FileEdit[] | string => {
    const p = new Patch(m.files);
    const warnings: string[] = [];
    const textOf = (path: string) => (path === pagePath ? m.dom.text : p.text(path) ?? '');
    const merged = new Map<Rule, DeclEdit[]>();
    const notes = new Map<Rule, string[]>();
    const appended: string[] = [];
    for (const { u, mode } of take) {
      // take it out where it is written
      if (u.inline) {
        const a = /\sstyle\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i.exec(m.dom.text.slice(u.inline.el.attrStart - 1, u.inline.el.attrEnd));
        if (a) p.splice(pagePath, u.inline.el.attrStart - 1 + a.index, u.inline.el.attrStart - 1 + a.index + a[0].length, '');
        if (u.inline.addId) addToTag(p, m, u.inline.el, 'id', u.inline.addId);
      } else if (u.block) {
        const txt = textOf(u.path);
        const from = u.styleEl ? u.styleEl.innerStart : 0, to = u.styleEl ? u.styleEl.innerEnd : txt.length;
        const [s, e] = cutRange(txt, u.block.start, u.block.end, from, to);
        p.splice(u.path, s, e, '');
      }
      // and write it in the target
      const into = mode === 'merge' ? mergeInto(u) : undefined;
      if (into) {
        const cur = merged.get(into) || into.decls.map((d, i) => ({ prop: d.prop, value: d.value, important: d.important, orig: i }));
        for (const d of u.decls || []) {
          const at = cur.map((x) => x.prop.toLowerCase()).lastIndexOf(d.prop.toLowerCase());
          if (at >= 0) cur[at] = { ...cur[at], value: d.value, important: d.important };
          else cur.push({ prop: d.prop, value: d.value, important: d.important });
        }
        merged.set(into, cur);
        // its comment goes with it, above the rule it is merged into
        const lead = u.block ? /^(\s*\/\*[\s\S]*?\*\/)+/.exec(u.block.text)?.[0].trim() : undefined;
        if (lead) notes.set(into, [...(notes.get(into) || []), dedent(lead)]);
      } else {
        let block = u.inline ? `${u.inline.selector} {\n${u.decls!.map((d) => '  ' + declText(d)).join('\n')}\n}` : dedent(u.block!.text);
        if (u.media) block = `@media ${u.media} {\n${block.split('\n').map((l) => (l ? '  ' + l : l)).join('\n')}\n}`;
        appended.push(block);
      }
    }
    for (const [rule, next] of merged) {
      const txt = textOf(rule.source.path);
      patchDecls(p, txt, rule.source.path, rule, next);
      const n = notes.get(rule);
      if (n) { const ind = /^[ \t]*/.exec(txt.slice(txt.lastIndexOf('\n', rule.start - 1) + 1))![0]; p.insert(rule.source.path, rule.start, n.map((c) => c.split('\n').join('\n' + ind)).join('\n' + ind) + '\n' + ind); }
    }
    if (appended.length) {
      const all = appended.join('\n\n');
      if (t.kind === 'external') { appendToFile(p, t.path, all); link(p, m, 'css', t.path, warnings); }
      else if (t.kind === 'internal') { if (targetStyle) appendToBlock(p, m, targetStyle, all); else newBlock(p, m, 'style', all); }
      else return 'cannot append';
    }
    // a <style> left with nothing in it is removed, with its line
    const removed = new Set(take.filter((x) => x.u.block).map((x) => x.u.block!));
    for (const [st, bs] of sheetBlocks) {
      if (st === targetStyle || !bs.length || !bs.every((b) => removed.has(b))) continue;
      const rest = m.dom.text.slice(st.innerStart, st.innerEnd).replace(/\/\*[\s\S]*?\*\//g, '');
      let leftover = rest; for (const b of bs) leftover = leftover.replace(b.text.replace(/\/\*[\s\S]*?\*\//g, ''), '');
      if (leftover.trim()) continue;
      // the element's own splices are replaced by removing the whole element
      const [s, e] = cutRange(m.dom.text, st.start, st.end, 0, m.dom.text.length);
      p.dropWithin(pagePath, st.start, st.end);
      p.splice(pagePath, s, e, '');
    }
    const edits = p.build();
    const err = checkEdits(m.files, edits);
    return err || edits;
  };
  const withEdits = (edits: FileEdit[]): Files => {
    const out = files.map((f) => { const e = edits.find((x) => x.path === f.path); return e ? { ...f, content: e.content } : f; });
    for (const e of edits) if (!files.some((f) => f.path === e.path)) out.push({ path: e.path, content: e.content, lang: 'css' });
    return out;
  };
  const touched = new Set<string>([pagePath, targetPath, ...units.map((u) => u.path)]);
  const pages = pagesUsing(files, touched);
  const before = signatures(files, pages);
  const same = (edits: FileEdit[]) => signatures(withEdits(edits), pages) === before;

  // ---- everything at once when it changes nothing, else one by one
  const prefer = (u: Unit): Mode[] => (mergeInto(u) ? ['merge', 'append'] : t.kind === 'rule' ? [] : ['append']);
  const first = units.map((u) => ({ u, mode: prefer(u)[0] })).filter((x) => x.mode) as { u: Unit; mode: Mode }[];
  let take: { u: Unit; mode: Mode }[] = [];
  const kept: GatherItem[] = [];
  const all = first.length === units.length ? build(first) : 'partial';
  if (typeof all !== 'string' && same(all)) take = first;
  else {
    for (const u of units) {
      let ok = false;
      for (const mode of prefer(u)) {
        const e = build([...take, { u, mode }]);
        if (typeof e !== 'string' && same(e)) { take.push({ u, mode }); ok = true; break; }
      }
      if (!ok) kept.push({ label: u.label, path: u.path, line: u.line, why: whyKept(u, prefer(u)) });
    }
  }
  const edits = take.length ? build(take) : [];
  if (typeof edits === 'string') return { edits: [], moved: [], kept, warnings: [], error: edits };
  const warnings: string[] = [];
  const noTargets = take.filter((x) => x.u.selector && !x.u.inline && !matchesAny(m, x.u.selector));
  if (noTargets.length) warnings.push(`${noTargets.length} moved rule(s) style no element of the page right now (elements made while it runs): check them in the preview.`);
  if (t.kind === 'external' && !findFile(files, t.path)) warnings.push(`${t.path} will be created and linked to the page.`);
  return {
    edits,
    moved: take.map(({ u, mode }) => ({ label: u.label, path: u.path, line: u.line, how: mode === 'merge' && mergeInto(u) ? 'merged' : 'moved' })),
    kept, warnings,
  };
}

function whyKept(u: Unit, modes: Mode[]): string {
  if (!modes.length) return 'It cannot be merged into this rule (it is written differently, or in a condition).';
  if (u.inline) return 'As a rule it would lose to other CSS (style="" is stronger than any selector), so the page would change.';
  return 'Moved there, it would come before or after other CSS than it does now, and the page would look different.';
}
function matchesAny(m: WebModel, selector: string): boolean {
  return m.dom.all.some((e) => { try { return !!bestMatch(selector, e, m.dom); } catch { return false; } });
}
