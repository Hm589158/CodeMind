import { useApp, currentRoot, blankProject, hasCurrentAnalysis, analysisOf, topicLang, type Project, type ProjectFile } from './store';
import { engine } from '../engine/client';
import type { CNode, FileAnalysis, Kind, NodeProps, TopicPlacement } from '../core/types';
import { newId, findNode, findParent, cloneWithNewIds, walk, canHoldCode } from '../core/types';
import type { EditOp, PatchResult } from '../core/sync';
import { labelOf } from '../core/labels';
import { blankNode as coreBlank } from '../core/blank';
import type { Place } from '../core/addOptions';
import { pageSources } from '../core/webViews';
import { formatParams } from '../core/params';
import { langFromFilename, LANG_BY_ID } from '../core/languages';
import { trNow } from '../shared/i18n';
import { importText, fromXMindContent, fixBranches, nodeFromLabel } from '../core/formats';
import { storage } from './storage';

const S = () => useApp.getState();

export function activeAnalysis(): FileAnalysis | null {
  const s = S(); const p = s.project; if (!p) return null;
  return s.analyses[p.activeFile] || null;
}

export function blankNode(kind: Kind, extra: Partial<CNode> = {}): CNode {
  return coreBlank(kind, { ...(kind === 'note' && !extra.name ? { name: trNow('فكرة', 'Idea') } : {}), ...extra });
}

// ---------------------------------------------------------------- code-linked edits

/**
 * Where an edit of the map goes. A web page's map also shows the files it loads and topics made by its views:
 * an edit is made in the file the topic comes from, and a view's topic stands for its real one (or cannot be edited).
 */
function editTarget(op: EditOp): { op: EditOp; a: FileAnalysis; file: ProjectFile } | null {
  const s = S(); const p = s.project; if (!p) return null;
  const root = currentRoot(s);
  const refuse = (ar: string, en: string) => { s.log_('warn', trNow(ar, en)); return null; };
  const real = (id: string, add: boolean): CNode | null | false => {
    const n = root ? findNode(root, id) : null;
    if (!n?.props.virtual) return n;
    if (add && !n.props.target && root && /::view:(css|js)$/.test(id)) return homeOf(root, id.endsWith(':css') ? 'css' : 'js') || false;
    return add && n.props.target ? (root && findNode(root, n.props.target)) || false : false;
  };
  /** Code added to the CSS / JavaScript group of a page view goes to the project's home for it (else where the page's code is). */
  const homeOf = (root: CNode, lang: 'css' | 'js'): CNode | null => {
    const page = s.analyses[p.activeFile]; if (!page) return null;
    const srcs = pageSources(page, (x) => !!s.analyses[x]).filter((x) => x.kind === lang);
    const fileRoot = (path: string) => (s.analyses[path] ? findNode(root, s.analyses[path].root.id) || s.analyses[path].root : null);
    const home = lang === 'css' ? p.cssHome : undefined;
    if (home === '<style>') { const h = srcs.find((x) => x.host); if (h) return h.host!; }
    else if (home && srcs.some((x) => x.path === home)) return fileRoot(home);
    const first = srcs[0];
    return first ? (first.host || (first.path ? fileRoot(first.path) : null)) : null;
  };
  let target: CNode | null = null;
  if (op.type === 'add') {
    const t = real(op.parentId, true);
    if (t === false) return refuse('لا يمكن إضافة كود هنا: اختر ملفًا أو <style> أو <script> (أو أضفه من بطاقة العنصر).', 'Code cannot be added here: pick a file, a <style> or a <script> (or add it from the element card).');
    target = t; if (t && t.id !== op.parentId) op = { ...op, parentId: t.id };
  } else if ('id' in op) {
    const t = real(op.id, false);
    if (t === false) return refuse('هذه الفكرة يصنعها العرض فقط: عدّل الكود الذي تمثّله من بطاقته.', 'This topic is made by the view: edit the code it stands for from its card.');
    if (t && t.kind === 'file' && t !== root) return refuse('الملف نفسه لا يُعدَّل من الخريطة؛ عدّل ما بداخله.', 'The file itself is not edited from the map; edit what is inside it.');
    target = t;
    if (op.type === 'move') {
      const dest = real(op.parentId, true);
      if (dest === false || (dest && t && (dest.file || p.activeFile) !== (t.file || p.activeFile))) return refuse('لا يمكن نقل الكود بين الملفات من الخريطة.', 'Code cannot be moved between files from the map.');
      if (dest && dest.id !== op.parentId) op = { ...op, parentId: dest.id };
    }
  }
  const a = analysisOf(s, target);
  if (!a) return null;
  const file = p.files.find((f) => f.path === a.file) || p.files.find((f) => f.path === p.activeFile)!;
  return { op, a, file };
}

export async function performEdit(op0: EditOp): Promise<void> {
  const s = S(); const p = s.project;
  const t = editTarget(op0);
  if (!p || !t) return;
  const { op, a, file } = t;
  const structural = op.type === 'move' || op.type === 'duplicate';
  const staleEdit = () => s.log_('warn', trNow('تغيّر الكود. حدّث الخريطة وحاول مرة أخرى.', 'The code changed. Sync the map and try again.'));
  if (structural && !hasCurrentAnalysis(a, file)) { staleEdit(); return; }
  try {
    const result = await engine.edit(file.content, a, op);
    if (structural) {
      const current = S().project;
      if (current?.id !== p.id || current.activeFile !== p.activeFile) return;
      if (current.files.find((f) => f.path === file.path)?.content !== file.content) { staleEdit(); return; }
    }
    for (const w of result.warnings) s.log_('warn', w);
    if (!result.changes.length) { if (!result.warnings.length) s.log_('info', trNow('لا يوجد تغيير', 'Nothing changed')); return; }
    // adding code is applied at once when the result is valid (Ctrl+Z undoes it); other edits are previewed as a diff
    const precise = op.type === 'add' || op.type === 'duplicate' || (op.type === 'set' && ['attrs', 'element', 'selector'].includes(op.field));
    if ((s.settings.autoApply || precise) && result.valid && !result.infoLoss) {
      applyPatch(file.path, result.code);
      if (precise && result.addedAt !== undefined) selectAdded(file.path, result.addedAt, result.changes[0].text);
    } else s.setPending({ result, op, path: file.path });
  } catch (e) {
    s.log_('error', String((e as Error).message || e));
  }
}

/**
 * Several edits of one topic made together (a card's Save): applied one after the other, re-analysing the code
 * in between, then applied at once when the result is valid — or shown as one diff when it is not.
 */
export async function performEdits(ops0: EditOp[]): Promise<boolean> {
  const s = S(); const p = s.project;
  if (!p || !ops0.length) return false;
  const t = editTarget(ops0[0]);
  if (!t) return false;
  let a = t.a; const file = t.file; const first = a;
  const ops = [t.op, ...ops0.slice(1)];
  let code = file.content;
  const warnings: string[] = [];
  let last: PatchResult | null = null, infoLoss = false;
  try {
    for (const op of ops) {
      const r = await engine.edit(code, a, op);
      warnings.push(...r.warnings);
      if (!r.changes.length) continue;
      code = r.code; last = r; infoLoss = infoLoss || !!r.infoLoss;
      a = await engine.analyze(code, a.language, file.path);
    }
  } catch (e) { s.log_('error', String((e as Error).message || e)); return false; }
  for (const w of warnings) s.log_(/^(Renamed|Updated) /.test(w) ? 'info' : 'warn', w);
  if (!last) { if (!warnings.length) s.log_('info', trNow('لا يوجد تغيير', 'Nothing changed')); return false; }
  const errorsAfter = a.diagnostics.filter((d) => d.severity === 'error').length;
  const errorsBefore = first.diagnostics.filter((d) => d.severity === 'error').length;
  const valid = errorsAfter <= errorsBefore;
  if (valid && !infoLoss) { applyPatch(file.path, code); return true; }
  s.setPending({ result: { ...last, code, warnings, valid, infoLoss, errorsBefore, errorsAfter, changes: [{ start: 0, end: file.content.length, text: code }] }, op: ops[0], path: file.path });
  return true;
}

/** The topic just added by the add panel: its card opens ready to type its name or value. */
export const freshAdd = { ref: '', at: 0, want: false };

/**
 * Code added from the map is selected as soon as the code is analysed again, so the developer can go on with it
 * (name it, fill its card, add inside it) without looking for it on the map.
 */
function selectAdded(path: string, from: number, text: string) {
  const to = from + text.trim().length;
  let done = false;
  const want = freshAdd.want; freshAdd.want = false;
  const pick = () => {
    const a = S().analyses[path]; if (!a || done) return;
    // the added code may be several statements (a prompt, then the read): the last one is where work goes on
    let hit: CNode | null = null;
    walk(a.root, (n) => {
      const r = n.ranges?.node; if (!r || n === a.root) return;
      if (r.start.index >= from && r.start.index < to && !n.props.inline) { hit = n; return false; }
    });
    if (!hit) return;
    done = true; unsub(); clearTimeout(timer);
    // only a blank topic picked from the list needs its card filled: typed code is already what was meant
    if (want) { freshAdd.ref = (hit as CNode).id; freshAdd.at = Date.now(); }
    S().select((hit as CNode).id);
  };
  const unsub = useApp.subscribe((st, prev) => { if (st.analyses[path] !== prev.analyses[path]) pick(); });
  const timer = setTimeout(() => { done = true; unsub(); }, 4000);
}

export function applyPatch(path: string, code: string) {
  S().setCode(path, code, { history: true });
  S().setPending(null);
  S().log_('info', trNow('تم تطبيق التعديل على الكود', 'Change applied to the code'));
}

// ---------------------------------------------------------------- unified node editing (design or code)

function isDesign() { return S().project?.mode === 'design'; }

function mutateMap(fn: (root: CNode) => void, history = true) {
  const p = S().project; if (!p?.map) return;
  const root = structuredClone(p.map);
  fn(root);
  walk(root, (n) => { n.label = labelOf(n); });
  S().setMap(root, history);
}

/** The tag plain text becomes when added inside (child) or after (sibling) a topic of an HTML file. */
export function htmlTextTag(refId: string, mode: 'child' | 'sibling'): string {
  const root = currentRoot(S()); if (!root) return 'p';
  const n = findNode(root, refId);
  const host = mode === 'sibling' || (n && !canHoldCode(n)) ? findParent(root, refId) : n;
  return asHtml('note', { name: 'x' }, host?.id)[1].props?.tag || 'p';
}

/** In an HTML file, plain text typed as a new topic becomes a paragraph — or the item its container expects (<li>, <option>, <td>…). */
function asHtml(kind: Kind, extra: Partial<CNode>, hostId?: string): [Kind, Partial<CNode>] {
  if (isDesign() || kind !== 'note' || (hostId ? topicLang(S(), hostId, true) : activeAnalysis()?.language) !== 'html') return [kind, extra];
  const text = (extra.name || extra.props?.description || '').trim();
  const root = currentRoot(S());
  const host = root && hostId ? findNode(root, hostId) : null;
  const ITEM: Record<string, string> = { ul: 'li', ol: 'li', menu: 'li', select: 'option', datalist: 'option', optgroup: 'option', tr: 'td', thead: 'tr', tbody: 'tr', dl: 'dt', head: 'title' };
  const tag = ITEM[(host?.props.tag || '').toLowerCase()] || 'p';
  return ['element', { name: tag, props: { tag, text, content: text } }];
}

export function addChild(parentId: string, kind0: Kind, extra0: Partial<CNode> = {}) {
  const r0 = currentRoot(S()); const p0 = r0 && findNode(r0, parentId);
  // a child of a topic that cannot hold code goes next to it: the container that matters is that topic's parent
  const hostId = p0 && !isDesign() && !canHoldCode(p0) ? findParent(r0!, parentId)?.id : parentId;
  const [kind, extra] = asHtml(kind0, extra0, hostId);
  const node = blankNode(kind, extra);
  if (isDesign()) {
    mutateMap((r) => {
      const par = findNode(r, parentId) || r;
      if (kind === 'elif' || kind === 'else') {
        // branches belong to an if; if the parent is not an if, add to its last if child
        const host = par.kind === 'if' ? par : [...par.children].reverse().find((c) => c.kind === 'if');
        if (host) { const elseIdx = host.children.findIndex((c) => c.kind === 'else'); if (kind === 'elif' && elseIdx >= 0) host.children.splice(elseIdx, 0, node); else host.children.push(node); return; }
      }
      par.children.push(node);
      par.ui = { ...(par.ui || {}), collapsed: false };
    });
    S().select(node.id);
    return node;
  }
  // code maps: a topic that cannot hold code (an import, a print, a variable…) gets the new code right after it
  const root = currentRoot(S()); const par = root && findNode(root, parentId);
  if (root && par && !canHoldCode(par)) {
    let anchor: CNode | null = par;
    while (anchor && anchor.props.inline) anchor = findParent(root, anchor.id);
    const host = anchor && findParent(root, anchor.id);
    if (anchor && host) { performEdit({ type: 'add', parentId: host.id, node, after: anchor.id }); return node; }
  }
  performEdit({ type: 'add', parentId, node });
  return node;
}

/**
 * Edits that connect a page with its stylesheet and script: several files changed (or created) as one undo step.
 * Files that do not exist yet are created next to the page without leaving it.
 */
export function applyFileEdits(edits: { path: string; content: string }[]) {
  const s = S(); const p = s.project; if (!p || !edits.length) return;
  s.pushHistory();
  for (const e of edits) {
    const f = S().project?.files.find((x) => x.path === e.path);
    if (f) { if (f.content !== e.content) S().setCode(e.path, e.content); }
    else S().addFile({ path: e.path, content: e.content, lang: langFromFilename(e.path)?.id || 'text' }, { activate: false });
  }
  const active = S().project?.activeFile;
  if (active && edits.some((e) => e.path === active)) setTimeout(() => S().analyzeNow(active), 50);
  for (const e of edits) if (e.path !== active) setTimeout(() => S().analyzeNow(e.path), 80);
}

/** Replace the attributes of an HTML element topic (code maps patch its opening tag). */
export function setElementAttrs(id: string, attrs: string) {
  if (isDesign()) { updateNode(id, { props: { attrs: attrs || undefined } }); return; }
  performEdit({ type: 'set', id, field: 'attrs', value: attrs });
}

/** Where code added from this topic goes (inside it, or next to it): what the add panel needs to offer the right things. */
export function insertPlace(ref: string, mode: 'child' | 'sibling'): Place | null {
  const root = currentRoot(S()); if (!root) return null;
  const n = findNode(root, ref); if (!n) return null;
  let c: CNode = n;
  if (mode === 'sibling' || (!isDesign() && !canHoldCode(n))) {
    let a: CNode | null = n;
    while (a && a.props.inline) a = findParent(root, a.id);
    c = (a && findParent(root, a.id)) || n;
  }
  // a view's topic stands for the code it shows; its CSS / JavaScript group is the top level of that code
  if (c.props.virtual && /::view:(css|js)$/.test(c.id)) return { container: 'file', chain: ['file'], siblings: [] };
  if (c.props.virtual && c.props.target) c = findNode(root, c.props.target) || c;
  // inside a <style> / <script> the code is a document of its own: its top level is that element
  if (c.props.embed) return { container: 'file', chain: ['file'], siblings: c.children.map((k) => k.kind) };
  const chain: string[] = [];
  for (let x: CNode | null = c; x; x = findParent(root, x.id)) { if (x.props.embed) { chain.push('file'); break; } chain.push(x.kind); }
  return { container: c.kind, chain, siblings: c.children.map((k) => k.kind), tag: c.props.tag, childTags: c.children.filter((k) => k.kind === 'element').map((k) => k.props.tag || '') };
}

/** Add code right after a topic (Enter in a code map). */
export function addAfter(id: string, kind0: Kind, extra0: Partial<CNode> = {}) {
  const r0 = currentRoot(S());
  const [kind, extra] = asHtml(kind0, extra0, r0 ? findParent(r0, id)?.id : undefined);
  const root = currentRoot(S()); if (!root) return;
  let anchor: CNode | null = findNode(root, id);
  while (anchor && anchor.props.inline) anchor = findParent(root, anchor.id);
  const host = anchor && findParent(root, anchor.id);
  if (!anchor || !host) { addChild(id, kind, extra); return; }
  performEdit({ type: 'add', parentId: host.id, node: blankNode(kind, extra), after: anchor.id });
}

export function addSibling(id: string, kind?: Kind) {
  const p = S().project; const root = currentRoot(S()); if (!p || !root) return;
  const par = findParent(root, id);
  const self = findNode(root, id);
  if (!par || !self) return;
  const k = kind || (['elif', 'else'].includes(self.kind) ? 'statement' : self.kind);
  if (isDesign()) {
    const node = blankNode(k);
    mutateMap((r) => { const pr = findNode(r, par.id)!; const idx = pr.children.findIndex((c) => c.id === id); pr.children.splice(idx + 1, 0, node); });
    S().select(node.id);
  } else addAfter(id, k);
}

export function deleteNodes(ids: string[]) {
  const root = currentRoot(S()); if (!root) return;
  const targets = ids.filter((id) => id !== root.id);
  if (!targets.length) return;
  if (isDesign()) {
    mutateMap((r) => { for (const id of targets) { const pr = findParent(r, id); if (pr) pr.children = pr.children.filter((c) => c.id !== id); } });
    S().select(null);
    return;
  }
  if (targets.length > 1) S().log_('warn', trNow('في وضع الكود يتم حذف عقدة واحدة في كل مرة مع معاينة الفرق.', 'In code mode nodes are deleted one at a time with a diff preview.'));
  performEdit({ type: 'delete', id: targets[0] });
}

/** Apply a property change. In code mode it becomes a source patch; in design mode it edits the tree. */
export function updateNode(id: string, patch: { name?: string; props?: Partial<NodeProps>; kind?: Kind }, opts: { history?: boolean } = {}) {
  const root = currentRoot(S()); if (!root) return;
  if (isDesign()) {
    mutateMap((r) => { const n = findNode(r, id); if (!n) return; if (patch.name !== undefined) n.name = patch.name; if (patch.kind) n.kind = patch.kind; if (patch.props) n.props = { ...n.props, ...patch.props }; }, opts.history !== false);
    return;
  }
  const n = findNode(root, id); if (!n) return;
  if (patch.name !== undefined && patch.name !== n.name) { performEdit({ type: 'rename', id, name: patch.name }); return; }
  const pr = patch.props || {};
  const fieldMap: [keyof NodeProps, 'condition' | 'value' | 'header' | 'args' | 'returnType' | 'op'][] = [['condition', 'condition'], ['value', 'value'], ['header', 'header'], ['args', 'args'], ['returnType', 'returnType'], ['op', 'op']];
  for (const [k, f] of fieldMap) if (pr[k] !== undefined && pr[k] !== n.props[k]) { performEdit({ type: 'set', id, field: f, value: String(pr[k]) }); return; }
  if (pr.params) { performEdit({ type: 'set', id, field: 'params', value: formatParams(pr.params, topicLang(S(), id) || 'python') }); return; }
  if (pr.text !== undefined && pr.text !== n.props.text) { performEdit({ type: 'set', id, field: 'text', value: pr.text }); return; }
  if (pr.description !== undefined) S().setStyle(id, { note: pr.description });
}

export function moveNode(id: string, targetId: string, placement: TopicPlacement = 'child') {
  const root = currentRoot(S()); if (!root || id === targetId || id === root.id) return;
  const node = findNode(root, id);
  const parent = findParent(root, id);
  const destination = placement === 'child' ? findNode(root, targetId) : findParent(root, targetId);
  if (!node || !parent || !destination || findNode(node, destination.id)) return;
  const from = parent.children.indexOf(node);
  const siblings = destination.children.filter((child) => child.id !== id);
  const at = placement === 'child' ? siblings.length : siblings.findIndex((child) => child.id === targetId) + Number(placement === 'after');
  if (parent === destination && at === from) return;
  if (isDesign()) {
    mutateMap((r) => {
      const oldParent = findNode(r, parent.id)!;
      const newParent = findNode(r, destination.id)!;
      const [moved] = oldParent.children.splice(from, 1);
      newParent.children.splice(at, 0, moved);
      if (placement === 'child' && newParent.ui?.collapsed) newParent.ui.collapsed = false;
    });
    S().select(id);
    return;
  }
  performEdit({ type: 'move', id, parentId: destination.id, sibling: placement === 'child' ? undefined : { id: targetId, position: placement } });
}

let clipboard: CNode[] = [];
export function copyNodes(ids: string[]) { const root = currentRoot(S()); if (!root) return; clipboard = ids.map((id) => findNode(root, id)).filter((x): x is CNode => !!x).map((n) => structuredClone(n)); S().log_('info', trNow(`نُسخت ${clipboard.length} عقدة`, `Copied ${clipboard.length} node(s)`)); }
export function pasteNodes(parentId: string) {
  if (!clipboard.length) return;
  if (isDesign()) { mutateMap((r) => { const par = findNode(r, parentId) || r; for (const c of clipboard) par.children.push(cloneWithNewIds(c)); }); return; }
  const p = S().project!; const f = p.files.find((x) => x.path === p.activeFile)!;
  const c = clipboard[0];
  const text = c.ranges?.node ? f.content.slice(c.ranges.node.start.index, c.ranges.node.end.index) : undefined;
  performEdit({ type: 'add', parentId, node: text ? { id: newId(), kind: 'statement', props: { text }, children: [], origin: 'map' } : cloneWithNewIds(c) });
}
export function duplicateNode(id: string) {
  const root = currentRoot(S()); if (!root) return;
  const parent = findParent(root, id); if (!parent) return;
  if (!isDesign()) { performEdit({ type: 'duplicate', id }); return; }
  const index = parent.children.findIndex((child) => child.id === id);
  const copy = cloneWithNewIds(parent.children[index]);
  mutateMap((r) => findNode(r, parent.id)!.children.splice(index + 1, 0, copy));
  S().select(copy.id);
}

export function groupNodes(ids: string[]) {
  if (!isDesign() || ids.length < 2) { S().log_('warn', trNow('التجميع متاح في وضع التصميم لعقدتين أو أكثر.', 'Grouping works in design mode with 2+ nodes.')); return; }
  mutateMap((r) => {
    const first = findParent(r, ids[0]); if (!first) return;
    const group: CNode = { id: newId(), kind: 'note', name: trNow('مجموعة', 'Group'), props: {}, children: [], origin: 'map', ui: { shape: 'rect' } };
    const idx = first.children.findIndex((c) => c.id === ids[0]);
    for (const id of ids) { const pr = findParent(r, id); const n = findNode(r, id); if (pr && n) { pr.children = pr.children.filter((c) => c.id !== id); group.children.push(n); } }
    first.children.splice(Math.max(0, idx), 0, group);
  });
}

export function toggleCollapse(id: string) {
  const p = S().project; if (!p) return;
  if (p.mode === 'design') {
    if (!p.map) return;
    const r = structuredClone(p.map); const n = findNode(r, id); if (!n) return;
    n.ui = { ...(n.ui || {}), collapsed: !n.ui?.collapsed };
    S().setMap(r, false);
    return;
  }
  const set = new Set(p.collapsed);
  set.has(id) ? set.delete(id) : set.add(id);
  S().patchProject({ collapsed: [...set] });
}

const FOLDABLE: Kind[] = ['class', 'function', 'method', 'constructor', 'if', 'for', 'while', 'try', 'struct', 'module', 'switch', 'element', 'rule', 'note'];

/** Fold / unfold every branch below the main topics. */
export function collapseAll(collapse: boolean) {
  const p = S().project; const root = currentRoot(S()); if (!p || !root) return;
  const ids: string[] = [];
  walk(root, (n, par, depth) => { if (par && depth >= 1 && n.children.length && FOLDABLE.includes(n.kind)) ids.push(n.id); });
  if (p.mode === 'design') {
    const r = structuredClone(root); walk(r, (n) => { if (ids.includes(n.id)) n.ui = { ...(n.ui || {}), collapsed: collapse }; });
    S().setMap(r, false);
  } else S().patchProject({ collapsed: collapse ? ids : [] });
}

/**
 * Commit the text typed on a topic. In design mode the text is parsed ("if x > 0", "for i in range(3)", "def f(a)")
 * so a typed topic becomes a typed node; in code mode the edit becomes a minimal source patch.
 */
export function commitLabel(id: string, text: string, opts: { fresh?: boolean } = {}) {
  const p = S().project; const root = currentRoot(S()); if (!p || !root) return;
  const n = findNode(root, id);
  const v = text.trim();
  if (!n || !v || v === (n.label || '').trim()) return;
  if (p.mode === 'design') {
    // naming a topic that was just created is part of the same undo step
    const h = { history: !opts.fresh };
    // renaming the central topic of a project that still has its default (or the same) name renames the project
    const isCentral = root.id === id || (root.kind === 'file' && root.children[0]?.id === id && root.children.length === 1);
    const oldLabel = (n.label || n.name || '').trim();
    if (isCentral && (p.name === oldLabel || /^(Idea map|Untitled|خريطة أفكار)( \d+)?$/.test(p.name))) S().patchProject({ name: v.slice(0, 80) });
    const parsed = nodeFromLabel(v);
    if (parsed.kind !== 'note' && n.kind !== 'program') updateNode(id, { kind: parsed.kind, name: parsed.name, props: { ...parsed.props } }, h);
    else updateNode(id, { name: v, props: n.kind === 'note' ? { description: v } : {} }, h);
    return;
  }
  if (n.kind === 'element') { performEdit({ type: 'set', id, field: 'element', value: v }); return; }
  if (n.kind === 'rule') { performEdit({ type: 'set', id, field: 'selector', value: v }); return; }
  if (['if', 'elif', 'while', 'switch', 'case'].includes(n.kind)) updateNode(id, { props: { condition: v.replace(/^(else if|elif|if|while|switch|case|when)\s+/i, '') } });
  else if (n.kind === 'for') updateNode(id, { props: { header: v.replace(/^for\s+/, '') } });
  else if (['variable', 'constant', 'assign', 'field'].includes(n.kind) && /=/.test(v)) updateNode(id, { props: { value: v.split(/[+\-*/]?=/).slice(1).join('=').trim() } });
  else if (n.kind === 'return') updateNode(id, { props: { value: v.replace(/^return\s*/, '') } });
  else if (['function', 'method', 'class', 'struct', 'interface', 'variable', 'constant', 'field'].includes(n.kind)) updateNode(id, { name: v.replace(/\(.*$/, '').replace(/^(class|struct|interface|fun|def|function)\s+/, '').trim() });
  else updateNode(id, { props: { text: v } });
}

/** Add a free relationship arrow between two topics. */
export function addRelation(from: string, to: string, label = '') {
  const p = S().project; if (!p || from === to) return;
  S().patchProject({ relations: [...p.relations, { id: newId('r'), from, to, label }] }, true);
}
export function removeRelation(id: string) {
  const p = S().project; if (!p) return;
  S().patchProject({ relations: p.relations.filter((r) => r.id !== id) }, true);
}

/** Copy the code-derived IR into a free design map (detached), keeping all props → can be regenerated in any language. */
export function codeToDesignMap() {
  const s = S(); const a = activeAnalysis(); const p = s.project; if (!a || !p) return;
  const root = structuredClone(a.root);
  walk(root, (n) => { n.origin = n.origin === 'code' ? 'code' : n.origin; });
  root.kind = 'program';
  root.props.description = root.doc || root.props.description;
  (root.props as NodeProps & { sourceLang?: string } as Record<string, unknown>).sourceLang = a.language;
  s.patchProject({ map: root, mode: 'design', targetLang: a.language }, true);
  s.log_('info', trNow('تم نسخ خريطة الكود إلى وضع التصميم الحر', 'Code map copied into free design mode'));
}

export function sourceLangOf(root: CNode | null): string | undefined {
  return root ? ((root.props as Record<string, unknown>).sourceLang as string | undefined) : undefined;
}

// ---------------------------------------------------------------- projects

export async function createProject(opts: { name?: string; mode: 'code' | 'design'; lang?: string; content?: string; map?: CNode; files?: ProjectFile[] }) {
  const p = blankProject(opts.name || trNow('مشروع جديد', 'New project'), opts.mode, opts.lang || S().settings.defaultTarget, opts.content || '');
  if (opts.files?.length) { p.files = opts.files; p.activeFile = opts.files[0].path; p.openFiles = opts.files.slice(0, 4).map((f) => f.path); p.mode = 'code'; }
  if (opts.map) { p.map = opts.map; p.mode = 'design'; }
  await storage.saveProject(p);
  await S().openProject(p);
  location.hash = `#/workspace/${p.id}`;
  return p;
}

export async function loadProjectById(id: string): Promise<Project | null> {
  const p = await storage.getProject(id);
  if (p && S().project?.id !== id) await S().openProject(p);
  return p || null;
}

// ---------------------------------------------------------------- import

const MAX_FILE = 2 * 1024 * 1024;
const MAX_TOTAL = 40 * 1024 * 1024;
const MAX_FILES = 2000;

/** The ZIP library is loaded only when a ZIP is read or written. */
export const zipLib = () => import('jszip').then((m) => m.default);

export function isCodeFile(name: string) { return !!langFromFilename(name) && !/(^|\/)(node_modules|\.git|dist|build|vendor|__pycache__|\.venv)\//.test(name); }

/** Validates and loads code files (individual files, folder uploads, ZIP archives). Untrusted content is only read as text. */
export async function readUploads(list: FileList | File[]): Promise<{ files: ProjectFile[]; skipped: string[]; maps: CNode[] }> {
  const files: ProjectFile[] = []; const skipped: string[] = []; const maps: CNode[] = [];
  let total = 0;
  for (const f of Array.from(list)) {
    const path = ((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name).replace(/^\/+/, '');
    if (f.size > 60 * 1024 * 1024) { skipped.push(`${path} (too large)`); continue; }
    if (/\.zip$/i.test(path)) {
      const zip = await (await zipLib()).loadAsync(await f.arrayBuffer());
      const names = Object.keys(zip.files).filter((k) => !zip.files[k].dir);
      const top = names[0]?.split('/')[0] + '/';
      const strip = names.length > 0 && names.every((k) => k.startsWith(top)) ? top.length : 0;
      for (const [p, entry] of Object.entries(zip.files)) {
        if (entry.dir) continue;
        if (files.length >= MAX_FILES) { skipped.push(`${p} (file limit)`); continue; }
        if (p.includes('..') || p.startsWith('/')) { skipped.push(`${p} (unsafe path)`); continue; }
        if (!isCodeFile(p)) continue;
        const text = await entry.async('string');
        if (text.length > MAX_FILE) { skipped.push(`${p} (>2MB)`); continue; }
        total += text.length; if (total > MAX_TOTAL) { skipped.push(`${p} (project size limit)`); continue; }
        files.push({ path: p.slice(strip), content: text, lang: langFromFilename(p)!.id });
      }
      continue;
    }
    if (/\.xmind$/i.test(path)) {
      const zip = await (await zipLib()).loadAsync(await f.arrayBuffer());
      const c = zip.file('content.json');
      if (c) maps.push(fromXMindContent(JSON.parse(await c.async('string'))));
      else skipped.push(`${path} (legacy XMind 8 XML format is not supported; export as .xmind from XMind 2020+ or OPML)`);
      continue;
    }
    if (/\.(opml|mm|md|markdown|mmd|mermaid|json)$/i.test(path)) {
      const t = await f.text();
      try { const m = importText(path, t); if (m) { maps.push(fixBranches(m)); continue; } } catch (e) { skipped.push(`${path} (${(e as Error).message})`); continue; }
    }
    if (!isCodeFile(path)) { skipped.push(`${path} (unsupported type)`); continue; }
    if (f.size > MAX_FILE) { skipped.push(`${path} (>2MB)`); continue; }
    const text = await f.text();
    if (/\u0000/.test(text.slice(0, 1000))) { skipped.push(`${path} (binary)`); continue; }
    files.push({ path, content: text, lang: langFromFilename(path)!.id });
  }
  return { files, skipped, maps };
}

/** Public GitHub repository import through the GitHub REST API (no token, rate limited to 60 requests/hour per IP). */
export async function importGitHub(url: string, onProgress?: (msg: string) => void): Promise<ProjectFile[]> {
  const m = url.trim().match(/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/tree\/([^/]+)(?:\/(.*))?)?\/?$/);
  if (!m) throw new Error(trNow('رابط GitHub غير صالح', 'Invalid GitHub URL'));
  const [, owner, repo, branchArg, sub] = m;
  const api = `https://api.github.com/repos/${owner}/${repo}`;
  const info = await fetch(api).then((r) => { if (!r.ok) throw new Error(`GitHub: ${r.status} ${r.statusText}`); return r.json(); });
  const branch = branchArg || info.default_branch;
  onProgress?.(`${owner}/${repo}@${branch}`);
  const tree = await fetch(`${api}/git/trees/${encodeURIComponent(branch)}?recursive=1`).then((r) => { if (!r.ok) throw new Error(`GitHub: ${r.status}`); return r.json(); });
  const blobs = (tree.tree as { path: string; type: string; size: number }[]).filter((t) => t.type === 'blob' && isCodeFile(t.path) && (!sub || t.path.startsWith(sub)) && t.size < MAX_FILE).slice(0, 300);
  const out: ProjectFile[] = [];
  let i = 0;
  for (const b of blobs) {
    const raw = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${b.path.split('/').map(encodeURIComponent).join('/')}`);
    if (raw.ok) out.push({ path: b.path, content: await raw.text(), lang: langFromFilename(b.path)!.id });
    onProgress?.(`${++i}/${blobs.length} ${b.path}`);
  }
  if (!out.length) throw new Error(trNow('لم يتم العثور على ملفات برمجية مدعومة', 'No supported code files found'));
  return out;
}

// ---------------------------------------------------------------- misc

export function download(name: string, data: Blob | string, type = 'text/plain;charset=utf-8') {
  const blob = typeof data === 'string' ? new Blob([data], { type }) : data;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function projectZip(p: Project): Promise<Blob> {
  const zip = new (await zipLib())();
  for (const f of p.files) zip.file(f.path, f.content);
  zip.file('codemind.project.json', JSON.stringify({ format: 'codemind', version: 1, project: p }, null, 2));
  return zip.generateAsync({ type: 'blob' });
}

export function nodeAtOffset(root: CNode, offset: number, file?: string): CNode | null {
  let best: CNode | null = null;
  walk(root, (n) => {
    const r = n.ranges?.node;
    if (!r || n.kind === 'comment' || n.props.virtual || (file && n.file && n.file !== file)) return;
    if (r.start.index <= offset && offset <= r.end.index) {
      if (!best || (r.end.index - r.start.index) <= (best.ranges!.node!.end.index - best.ranges!.node!.start.index)) best = n;
    }
  });
  return best;
}

export function languageName(id: string) { return LANG_BY_ID[id]?.name || id; }

/** Change the language of a code file; its extension follows (main.py → main.kt) and it is re-analysed. */
export function setFileLanguage(path: string, lang: string) {
  const st = S(); const p = st.project; if (!p) return;
  const f = p.files.find((x) => x.path === path); if (!f || f.lang === lang) return;
  const spec = LANG_BY_ID[lang]; if (!spec) return;
  const ext = path.includes('.') ? path.split('.').pop()! : '';
  let next = path;
  if (!ext || LANG_BY_ID[f.lang]?.exts.includes(ext)) {
    next = (ext ? path.slice(0, -ext.length - 1) : path) + '.' + spec.exts[0];
    if (next !== path && p.files.some((x) => x.path === next)) next = path; // never overwrite another file
  }
  const files = p.files.map((x) => (x.path === path ? { ...x, path: next, lang } : x));
  const ren = (x: string) => (x === path ? next : x);
  const analyses = { ...st.analyses }; delete analyses[path];
  useApp.setState({ analyses });
  st.patchProject({ files, openFiles: p.openFiles.map(ren), activeFile: ren(p.activeFile), targetLang: lang }, true);
  setTimeout(() => S().analyzeNow(next), 0);
}
