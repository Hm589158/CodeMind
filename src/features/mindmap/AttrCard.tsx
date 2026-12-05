import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Plus, Trash2, Check, Palette, Zap, Tag, FileCode2, Boxes } from 'lucide-react';
import { useApp, currentRoot } from '../../state/store';
import { useT } from '../../shared/i18n';
import { usePhone } from '../../shared/useDevice';
import { findNode, type CNode } from '../../core/types';
import { labelOf } from '../../core/labels';
import { parseAttrs, serializeAttrs, type Attr } from '../../core/htmlAttrs';
import {
  elementRef, selectorsFor, rulesFor, setRuleDecls, addRule, jsRefsFor, eventSnippet, newId, setAttrAt, ensureLinked, linkedFiles,
  CSS_PROPS, EVENTS, type Decl, type CssRule,
} from '../../core/webLinks';
import { setElementAttrs, performEdit, updateNode, applyFileEdits, freshAdd } from '../../state/actions';
import { isCoarse } from '../../shared/useDevice';
import { useWebModel, elementOf, cardTabRequest } from '../web/nav';
import { Inspector } from '../web/Inspector';
import { StylePanel } from '../web/StylePanel';
import { BehaviourPanel } from '../web/BehaviourPanel';
import { ComponentPanel } from '../web/ComponentPanel';

const KEY = 'cm-attr-card-open';
const NO_FILES: { path: string; content: string; lang: string }[] = [];
type Tab = 'attrs' | 'style' | 'js' | 'comp';
type Inspecting = { kind: 'class' | 'id'; name: string };

/**
 * Card of an HTML element topic. Attributes: every attribute and its value, editable, plus new ones and the
 * element's text. Style: the CSS rules of the project that apply to it (by tag, class or id), editable, and new
 * rules. Behaviour: the JavaScript that uses it and new event handlers. Everything is written into the files,
 * and the stylesheet / script are created and linked to the page when needed.
 */
export function AttrCard({ refId }: { refId: string }) {
  const t = useT();
  const phone = usePhone();
  const node = useApp((s) => { const r = currentRoot(s); return r ? findNode(r, refId) : null; }) as CNode | null;
  const design = useApp((s) => s.project?.mode === 'design');
  const files = useApp((s) => s.project?.files || NO_FILES);
  const pagePath = useApp((s) => s.project?.activeFile || '');
  const page = files.find((f) => f.path === pagePath);
  const [open, setOpen] = useState(() => { try { const v = localStorage.getItem(KEY); return v === null ? !phone : v !== '0'; } catch { return !phone; } });
  const [tab, setTab] = useState<Tab>('attrs');
  const [insp, setInsp] = useState<Inspecting | null>(null);
  const web = !design && page?.lang === 'html';
  const m = useWebModel(web ? pagePath : undefined);
  const el = elementOf(m, node);
  // another topic: back to its own card
  useEffect(() => { setInsp(null); }, [refId]);
  // a CSS / JS badge on the map asks for a tab
  useEffect(() => {
    const take = () => { if (cardTabRequest.ref === refId && Date.now() - cardTabRequest.at < 3000) { setTab(cardTabRequest.tab); setInsp(null); setOpen(true); cardTabRequest.ref = ''; } };
    take();
    window.addEventListener('cm-card-tab', take);
    return () => window.removeEventListener('cm-card-tab', take);
  }, [refId]);
  if (!node || node.kind !== 'element') return null;
  const onInspect = web && m ? (kind: 'class' | 'id', name: string) => { setInsp({ kind, name }); if (!open) setOpen(true); } : undefined;
  const toggle = () => { setOpen(!open); try { localStorage.setItem(KEY, open ? '0' : '1'); } catch { /* storage unavailable */ } };
  const tag = node.props.tag || node.name || 'element';
  return (
    <div className="pill mt-2 w-[min(460px,calc(100vw-24px))] p-0 text-[12.5px] max-md:mb-2 max-md:mt-0" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <button className="flex w-full items-center gap-2 px-3 py-2 text-start" onClick={toggle} aria-expanded={open}>
        <span className="sr-only">{t('بطاقة العنصر', 'Element card')}: </span>
        <span className="font-mono font-semibold text-brand">&lt;{tag}&gt;</span>
        {!onInspect && <span className="truncate text-muted">{selectorsFor(elementRef(tag, node.props.attrs)).slice(0, -1).join(' ')}</span>}
        <ChevronDown size={14} className={`ms-auto shrink-0 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {onInspect && el && (el.id || el.classes.length > 0) && (
        <div className="flex flex-wrap items-center gap-1 px-3 pb-2" aria-label={t('أصناف ومعرّف العنصر', 'Classes and id of the element')}>
          {el.id && <SelChip on={insp?.kind === 'id' && insp.name === el.id} onClick={() => onInspect('id', el.id!)} label={'#' + el.id} title={t('كل ما يرتبط بهذا المعرّف', 'Everything connected to this id')} />}
          {el.classes.map((c) => <SelChip key={c} on={insp?.kind === 'class' && insp.name === c} onClick={() => onInspect('class', c)} label={'.' + c} title={t('كل ما يرتبط بهذا الصنف', 'Everything connected to this class')} />)}
        </div>
      )}
      {open && <>
        {web && !insp && (
          <div className="mm-scroll flex overflow-x-auto border-t border-line px-1.5" role="tablist">
            {([['attrs', Tag, t('السمات', 'Attributes'), ''], ['style', Palette, t('التنسيق', 'Style'), 'CSS'], ['js', Zap, t('السلوك', 'Behaviour'), 'JS'], ...(m && el ? [['comp', Boxes, t('مكوّن', 'Component'), '']] as const : [])] as const).map(([k, I, l, x]) => (
              <button key={k} role="tab" aria-selected={tab === k} className="tab flex shrink-0 items-center gap-1.5" onClick={() => setTab(k)}><I size={13} className="max-[420px]:hidden" />{l}{x && <span className="text-muted max-[480px]:hidden">({x})</span>}</button>
            ))}
          </div>
        )}
        <div className="mm-scroll max-h-[min(44vh,max(120px,calc(var(--mm-h,100vh)-250px)))] overflow-auto border-t border-line px-3 pb-3 pt-2">
          {insp && m && onInspect && <Inspector m={m} kind={insp.kind} name={insp.name} el={el} onBack={() => setInsp(null)} onInspect={onInspect} />}
          {!insp && (tab === 'attrs' || !web) && <Attributes node={node} design={design} />}
          {!insp && web && tab === 'style' && (m && el ? <StylePanel m={m} el={el} onInspect={onInspect!} /> : page && <Style node={node} page={page} />)}
          {!insp && web && tab === 'js' && (m && el ? <BehaviourPanel m={m} el={el} onInspect={onInspect!} /> : page && <Behaviour node={node} page={page} />)}
          {!insp && web && tab === 'comp' && m && el && <ComponentPanel m={m} el={el} />}
        </div>
      </>}
    </div>
  );
}

function SelChip({ on, onClick, label, title }: { on: boolean; onClick: () => void; label: string; title: string }) {
  return <button className={`chip font-mono text-[11.5px] hover:bg-hover hover:text-brand ${on ? 'bg-hover text-brand ring-1 ring-brand' : ''}`} aria-pressed={on} onClick={onClick} title={title}>{label}</button>;
}

// ---------------------------------------------------------------- <style> / <script> code

/**
 * The code of a <style> / <script>, read with its language: its rules, functions, variables… each one opens
 * its own topic on the map (and its place in the code), where it is edited like any CSS or JavaScript.
 */
function EmbedOutline({ node }: { node: CNode }) {
  const t = useT();
  const lang = node.props.embed!.lang;
  const go = (id: string) => useApp.getState().select(id);
  const row = (c: CNode, depth: number) => (
    <li key={c.id}>
      <button className="flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-start hover:bg-hover" style={{ paddingInlineStart: 6 + depth * 14 }} onClick={() => go(c.id)}
        title={t('افتح على الخريطة وفي الكود', 'Open on the map and in the code')} data-embed-topic={c.id}>
        <span className="w-14 shrink-0 text-[10.5px] uppercase tracking-wide text-muted">{kindWord(c, lang)}</span>
        <span className="truncate font-mono text-[12px]">{c.label || labelOf(c)}</span>
      </button>
    </li>
  );
  const items: React.ReactNode[] = [];
  for (const c of node.children) {
    if (c.props.inline) continue;
    items.push(row(c, 0));
    for (const k of c.children.filter((x) => !x.props.inline && x.kind !== 'comment').slice(0, 6)) items.push(row(k, 1));
  }
  return (
    <div className="mt-3" aria-label={lang === 'css' ? t('قواعد CSS في هذا العنصر', 'CSS in this element') : t('كود JavaScript في هذا العنصر', 'JavaScript in this element')}>
      <p className="mb-1 text-muted">{node.props.text}</p>
      {items.length ? <ul className="max-h-48 overflow-auto rounded-lg bg-canvas p-1">{items}</ul> : <p className="text-muted">{t('فارغ: أضف كودًا من الخريطة (+).', 'Empty: add code from the map (+).')}</p>}
    </div>
  );
}
const kindWord = (c: CNode, lang: string) => (c.kind === 'rule' ? (/^@/.test(c.props.selector || '') ? '@rule' : 'rule') : lang === 'css' && c.kind === 'statement' ? 'decl' : c.kind);

// ---------------------------------------------------------------- attributes

function Attributes({ node, design }: { node: CNode; design: boolean }) {
  const t = useT();
  const refId = node.id;
  const [rows, setRows] = useState<Attr[]>([]);
  const [text, setText] = useState('');
  const [expandedValue, setExpandedValue] = useState<number | null>(null);
  const sig = `${refId}|${node.props.attrs || ''}|${node.props.content ?? node.props.text ?? ''}`;
  useEffect(() => {
    setRows(parseAttrs(node.props.attrs));
    setText(node.props.content ?? node.props.text ?? '');
    setExpandedValue(null);
  }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  // an element just added from the list (a heading, a paragraph, a list item…): its text is ready to type over
  const textRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (freshAdd.ref !== refId || Date.now() - freshAdd.at > 5000) return;
    freshAdd.ref = '';
    if (isCoarse()) return;
    requestAnimationFrame(() => { const el = textRef.current; if (el) { el.focus(); el.select(); } });
  }, [refId]);
  const tag = node.props.tag || node.name || 'element';
  const hasKids = node.children.some((c) => c.kind === 'element');
  const raw = /^(script|style)$/i.test(tag);
  const VOID = /^(meta|link|img|br|hr|input|source|area|base|col|embed|param|track|wbr)$/i.test(tag);
  const original = serializeAttrs(parseAttrs(node.props.attrs));
  const current = serializeAttrs(rows);
  const origText = node.props.content ?? node.props.text ?? '';
  const dirty = current !== original || (!hasKids && !VOID && !raw && text !== origText);
  const set = (i: number, patch: Partial<Attr>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const save = () => {
    if (current !== original) setElementAttrs(refId, current);
    if (!hasKids && !VOID && !raw && text !== origText) {
      if (design) updateNode(refId, { props: { text: text.split('\n')[0].slice(0, 60), content: text } });
      else setTimeout(() => performEdit({ type: 'set', id: refId, field: 'element', value: `<${tag}> ${text}` }), current !== original ? 600 : 0);
    }
  };
  const key = (e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); save(); } e.stopPropagation(); };
  return (
    <>
      {rows.length === 0 && <p className="mb-2 text-muted">{t('لا توجد سمات بعد.', 'No attributes yet.')}</p>}
      <div className="space-y-1.5">
        {rows.map((r, i) => (
          <div key={i} className="flex items-start gap-1.5">
            <input className="field h-8 w-[38%] font-mono text-[12px] max-md:text-[16px]" value={r.name} onChange={(e) => set(i, { name: e.target.value })} onKeyDown={key} aria-label={t('اسم السمة', 'Attribute name')} placeholder="name" />
            <span className="pt-1.5 text-muted">=</span>
            <textarea className={`field min-w-0 flex-1 resize-none py-1.5 font-mono text-[12px] [overflow-wrap:anywhere] max-md:text-[16px] ${expandedValue === i ? 'h-24' : 'h-8'}`}
              rows={1} dir="auto" value={r.value ?? ''} title={r.value || undefined} onChange={(e) => set(i, { value: e.target.value })}
              onFocus={() => setExpandedValue(i)}
              onKeyDown={(e) => { if (!e.shiftKey) key(e); else e.stopPropagation(); }}
              aria-label={`${t('قيمة', 'Value of')} ${r.name}`} placeholder={t('(بلا قيمة)', '(no value)')} />
            <button className="icon-btn h-8 w-8 hover:text-danger" onClick={() => { setRows(rows.filter((_, j) => j !== i)); setExpandedValue(null); }} aria-label={`${t('حذف', 'Remove')} ${r.name}`}><Trash2 size={14} /></button>
          </div>
        ))}
      </div>
      <button className="tap-target mt-2 flex items-center gap-1.5 text-brand" onClick={() => setRows([...rows, { name: '', value: '' }])}><Plus size={14} />{t('إضافة سمة', 'Add attribute')}</button>
      {!hasKids && !VOID && !raw && (
        <label className="mt-3 block">
          <span className="mb-1 block text-muted">{t('النص', 'Text')}</span>
          <textarea className="field min-h-[34px] w-full py-1.5 text-[12.5px] max-md:text-[16px]" rows={text.includes('\n') ? 3 : 1} ref={textRef} value={text} onChange={(e) => setText(e.target.value)} aria-label={t('نص العنصر', 'Element text')}
            onKeyDown={(e) => {
              e.stopPropagation();
              // Enter saves (Shift+Enter starts a new line) and hands the keyboard back to the map
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (dirty) save(); e.currentTarget.closest<HTMLElement>('.mm-canvas')?.focus({ preventScroll: true }); }
            }} />
        </label>
      )}
      {raw && node.props.embed ? <EmbedOutline node={node} /> : raw && node.props.content ? <pre className="mono mt-3 max-h-32 overflow-auto rounded-lg bg-canvas p-2 text-[11.5px]">{node.props.content}</pre> : null}
      {dirty && (
        <div className="mt-3 flex justify-end gap-1.5">
          <button className="btn h-8" onClick={() => { setRows(parseAttrs(node.props.attrs)); setText(origText); setExpandedValue(null); }}>{t('تراجع', 'Reset')}</button>
          <button className="btn btn-primary h-8" onClick={save}><Check size={14} />{t('حفظ', 'Save')}</button>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- style

type PFile = { path: string; content: string; lang: string };
const dir = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');
/** project path of a file the page links to (relative to the page) */
const resolve = (page: string, href: string) => (dir(page) + href.replace(/^\.\//, '')).replace(/[^/]+\/\.\.\//g, '');

function useWebFiles(page: PFile) {
  const files = useApp((s) => s.project?.files || NO_FILES);
  return useMemo(() => {
    const links = linkedFiles(page.content);
    const css = files.filter((f) => f.lang === 'css' || /\.css$/i.test(f.path));
    const js = files.filter((f) => f.lang === 'javascript' || /\.m?js$/i.test(f.path));
    const linkedCss = links.css.map((h) => resolve(page.path, h));
    const linkedJs = links.js.map((h) => resolve(page.path, h));
    return { css, js, linkedCss, linkedJs, links };
  }, [files, page.path, page.content]);
}

/** where the element's opening tag starts in the page */
const startOf = (node: CNode) => node.ranges?.node?.start.index;

function Style({ node, page }: { node: CNode; page: PFile }) {
  const t = useT();
  const { css, linkedCss } = useWebFiles(page);
  const el = elementRef(node.props.tag || 'div', node.props.attrs);
  const found = css.flatMap((f) => rulesFor(f.content, el).map((r) => ({ file: f, rule: r })));
  const [newSel, setNewSel] = useState(selectorsFor(el)[0]);
  const [newClass, setNewClass] = useState('');
  useEffect(() => { setNewSel(selectorsFor(el)[0]); }, [node.props.attrs]); // eslint-disable-line react-hooks/exhaustive-deps
  const target = css.find((f) => linkedCss.includes(f.path))?.path || linkedCss[0] || css[0]?.path || dir(page.path) + 'style.css'; // a stylesheet the page links but that does not exist yet is created
  const href = target.startsWith(dir(page.path)) ? target.slice(dir(page.path).length) : target;

  const create = () => {
    let sel = newSel;
    let html = page.content;
    const at = startOf(node);
    if (sel === '+class') {
      const c = newClass.trim().replace(/^\./, '').replace(/\s+/g, '-');
      if (!c || at === undefined) return;
      html = setAttrAt(html, at, 'class', (old) => [old, c].filter(Boolean).join(' '));
      sel = '.' + c;
    }
    const cur = css.find((f) => f.path === target)?.content || '';
    const edits = [{ path: target, content: addRule(cur, sel, []) }];
    html = ensureLinked(html, 'css', href);
    if (html !== page.content) edits.push({ path: page.path, content: html });
    applyFileEdits(edits);
    setNewClass('');
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-muted">{t('يُختار بـ', 'Selected by')}</span>
        {selectorsFor(el).map((s) => <code key={s} className="chip font-mono">{s}</code>)}
      </div>
      {found.length === 0 && <p className="text-muted">{t('لا توجد قواعد CSS لهذا العنصر بعد.', 'No CSS rules for this element yet.')}</p>}
      {found.map(({ file, rule }) => <RuleEditor key={file.path + rule.start} file={file} rule={rule} />)}
      <div className="rounded-lg border border-dashed border-line p-2">
        <span className="mb-1.5 block font-medium">{t('قاعدة تنسيق جديدة', 'New style rule')}</span>
        <div className="flex flex-wrap items-center gap-1.5">
          <select className="field h-8 w-auto font-mono text-[12px] max-md:text-[16px]" value={newSel} onChange={(e) => setNewSel(e.target.value)} aria-label={t('المحدد', 'Selector')}>
            {selectorsFor(el).map((s) => <option key={s} value={s}>{s}</option>)}
            <option value="+class">{t('+ صنف جديد…', '+ new class…')}</option>
          </select>
          {newSel === '+class' && <input className="field h-8 w-28 font-mono text-[12px] max-md:text-[16px]" value={newClass} onChange={(e) => setNewClass(e.target.value)} placeholder="card" aria-label={t('اسم الصنف الجديد', 'New class name')} />}
          <button className="btn h-8" onClick={create}><Plus size={14} />{t('إضافة إلى', 'Add to')} <span className="font-mono">{target}</span></button>
        </div>
        {!css.length && <p className="mt-1.5 text-[11.5px] text-muted">{t('سيُنشأ الملف ويُربط بالصفحة تلقائيًا.', 'The file is created and linked to the page automatically.')}</p>}
      </div>
    </div>
  );
}

function RuleEditor({ file, rule }: { file: PFile; rule: CssRule }) {
  const t = useT();
  const [rows, setRows] = useState<Decl[]>(rule.decls);
  const sig = JSON.stringify(rule.decls);
  useEffect(() => { setRows(rule.decls.length ? rule.decls : [{ prop: '', value: '' }]); }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(rows.filter((d) => d.prop.trim() && d.value.trim())) !== sig;
  const set = (i: number, p: Partial<Decl>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const save = () => applyFileEdits([{ path: file.path, content: setRuleDecls(file.content, rule, rows) }]);
  const listId = 'css-props';
  return (
    <div className="rounded-lg border border-line p-2">
      <div className="mb-1.5 flex items-center gap-1.5">
        <code className="font-mono font-semibold">{rule.selector}</code>
        {rule.media && <span className="chip text-[11px]">{rule.media}</span>}
        <span className="ms-auto flex items-center gap-1 text-[11px] text-muted"><FileCode2 size={12} />{file.path}</span>
      </div>
      <datalist id={listId}>{CSS_PROPS.map((p) => <option key={p} value={p} />)}</datalist>
      <div className="space-y-1">
        {rows.map((d, i) => (
          <div key={i} className="flex items-center gap-1">
            <input className="field h-8 w-[42%] font-mono text-[12px] max-md:text-[16px]" list={listId} value={d.prop} onChange={(e) => set(i, { prop: e.target.value })} placeholder={t('خاصية', 'property')} aria-label={t('خاصية CSS', 'CSS property')} />
            <span className="text-muted">:</span>
            <input className="field h-8 min-w-0 flex-1 font-mono text-[12px] max-md:text-[16px]" value={d.value} onChange={(e) => set(i, { value: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} placeholder={t('قيمة', 'value')} aria-label={`${t('قيمة', 'Value of')} ${d.prop || 'property'}`} />
            {/^(colou?r|background(-color)?|fill|stroke|outline-color|caret-color|accent-color|text-decoration-color|border(-(top|right|bottom|left|block|inline))?-color)$/i.test(d.prop.trim()) && (
              <input type="color" className="h-7 w-7 shrink-0 cursor-pointer rounded border border-line bg-transparent p-0.5" value={toHex(d.value)} onChange={(e) => set(i, { value: e.target.value })} aria-label={`${t('اختيار لون', 'Pick a colour for')} ${d.prop}`} />
            )}
            <button className="icon-btn h-8 w-7 shrink-0 hover:text-danger" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={`${t('حذف', 'Remove')} ${d.prop}`}><Trash2 size={13} /></button>
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <button className="tap-target flex items-center gap-1.5 text-brand" onClick={() => setRows([...rows, { prop: '', value: '' }])}><Plus size={14} />{t('خاصية', 'Property')}</button>
        {dirty && <button className="btn btn-primary ms-auto h-8" onClick={save}><Check size={14} />{t('حفظ في', 'Save to')} {file.path}</button>}
      </div>
    </div>
  );
}

/** A colour value as #rrggbb for the colour picker (names and other formats start from black). */
function toHex(v: string): string {
  const s = v.trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return s;
  if (/^#[0-9a-f]{3}$/i.test(s)) return '#' + s.slice(1).split('').map((c) => c + c).join('');
  const named: Record<string, string> = { white: '#ffffff', black: '#000000', red: '#ff0000', green: '#008000', blue: '#0000ff', orange: '#ffa500', gray: '#808080', grey: '#808080', yellow: '#ffff00', purple: '#800080', teal: '#008080', navy: '#000080' };
  return named[s.toLowerCase()] || '#000000';
}

// ---------------------------------------------------------------- behaviour

const TEMPLATES: [string, string, string][] = [
  ['رسالة', 'Message', "alert('Hello!');"],
  ['تغيير النص', 'Change text', "event.currentTarget.textContent = 'Done!';"],
  ['تبديل صنف', 'Toggle a class', "event.currentTarget.classList.toggle('active');"],
  ['إظهار/إخفاء', 'Show / hide', "const box = document.querySelector('.box');\nbox.hidden = !box.hidden;"],
];

function Behaviour({ node, page }: { node: CNode; page: PFile }) {
  const t = useT();
  const { js, linkedJs } = useWebFiles(page);
  const el = elementRef(node.props.tag || 'div', node.props.attrs);
  const refs = js.flatMap((f) => jsRefsFor(f.content, el).map((r) => ({ file: f.path, ...r })));
  const [event, setEvent] = useState(/^(input|textarea|select)$/.test(el.tag) ? 'input' : el.tag === 'form' ? 'submit' : 'click');
  const [code, setCode] = useState('');
  const target = js.find((f) => linkedJs.includes(f.path))?.path || linkedJs[0] || js[0]?.path || dir(page.path) + 'script.js';
  const src = target.startsWith(dir(page.path)) ? target.slice(dir(page.path).length) : target;
  const add = () => {
    const at = startOf(node);
    let html = page.content;
    let id = el.id;
    if (!id) {
      if (at === undefined) return;
      id = newId(html, el.tag, node.props.text);
      html = setAttrAt(html, at, 'id', id);
    }
    const body = event === 'submit' ? `event.preventDefault();\n${code}` : code;
    const cur = js.find((f) => f.path === target)?.content || '';
    const edits = [{ path: target, content: (cur.trimEnd() ? cur.trimEnd() + '\n\n' : '') + eventSnippet(id, event, body) }];
    html = ensureLinked(html, 'js', src);
    if (html !== page.content) edits.push({ path: page.path, content: html });
    applyFileEdits(edits);
    setCode('');
  };
  return (
    <div className="space-y-3">
      <div>
        <span className="mb-1 block font-medium">{t('يستخدمه في JavaScript', 'Used in JavaScript')} ({refs.length})</span>
        {refs.length === 0 && <p className="text-muted">{t('لا يوجد كود JavaScript يستخدم هذا العنصر بعد.', 'No JavaScript uses this element yet.')}</p>}
        <ul className="space-y-1">
          {refs.slice(0, 12).map((r) => (
            <li key={r.file + r.line} className="rounded-md bg-canvas px-2 py-1 font-mono text-[11.5px]"><span className="text-muted">{r.file}:{r.line}</span> {r.text}</li>
          ))}
        </ul>
      </div>
      <div className="rounded-lg border border-dashed border-line p-2">
        <span className="mb-1.5 block font-medium">{t('عند حدوث', 'When this happens')}</span>
        <div className="flex flex-wrap items-center gap-1.5">
          <select className="field h-8 w-auto font-mono text-[12px] max-md:text-[16px]" value={event} onChange={(e) => setEvent(e.target.value)} aria-label={t('الحدث', 'Event')}>
            {EVENTS.map((e) => <option key={e} value={e}>{e}</option>)}
          </select>
          {TEMPLATES.map(([ar, en, c]) => <button key={en} className="chip hover:bg-hover" onClick={() => setCode(c)}>{t(ar, en)}</button>)}
        </div>
        <textarea className="field mt-1.5 min-h-[70px] w-full font-mono text-[12px] max-md:text-[16px]" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder={t('الكود الذي يُنفذ، مثل: alert("مرحبًا")', 'Code to run, e.g. alert("Hello")')} aria-label={t('كود الحدث', 'Event code')} />
        <div className="mt-1.5 flex items-center gap-2">
          {!el.id && <span className="text-[11.5px] text-muted">{t('سيُضاف id للعنصر.', 'An id is added to the element.')}</span>}
          <button className="btn btn-primary ms-auto h-8" onClick={add}><Plus size={14} />{t('إضافة إلى', 'Add to')} {target}</button>
        </div>
      </div>
    </div>
  );
}
