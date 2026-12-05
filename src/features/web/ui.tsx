/** Small pieces shared by the web inspectors: sections, badges, links to code, pickers and editable rules. */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ChevronRight, Check, Plus, Trash2, ExternalLink, Eye, AlertTriangle, Code2, MapPin } from 'lucide-react';
import { useT } from '../../shared/i18n';
import { useApp } from '../../state/store';
import type { WebModel, Certainty } from '../../core/web/model';
import type { El } from '../../core/web/dom';
import { elLabel } from '../../core/web/dom';
import { ruleTargets, type Rule } from '../../core/web/css';
import { specificity, parseSelectorList, specText } from '../../core/web/selector';
import { affected, editRule, overrideForElement, places, replaceAt, styleBlocks, type Scope, type Place, type DeclEdit } from '../../core/web/edit';
import { applyEdit, revealCode, selectElement, showInPreview, showOnMap } from './nav';
import { CSS_PROPS } from '../../core/webLinks';

export const inp = 'field h-8 min-w-0 font-mono text-[12px] max-md:h-9 max-md:text-[16px]';

/** A collapsible section; its open state is remembered per title. */
export function Section({ title, count, children, open: open0 = true, id }: { title: ReactNode; count?: number; children: ReactNode; open?: boolean; id: string }) {
  const key = 'cm-sec-' + id;
  const [open, setOpen] = useState(() => { try { const v = localStorage.getItem(key); return v === null ? open0 : v === '1'; } catch { return open0; } });
  const toggle = () => { setOpen(!open); try { localStorage.setItem(key, open ? '0' : '1'); } catch { /* storage unavailable */ } };
  return (
    <section className="border-b border-line py-1.5 last:border-b-0">
      <button className="flex w-full items-center gap-1.5 py-1 text-start font-medium" onClick={toggle} aria-expanded={open}>
        <ChevronRight size={13} className={`shrink-0 transition ${open ? 'rotate-90' : ''}`} />{title}
        {count !== undefined && <span className="chip h-5 px-1.5 text-[11px]">{count}</span>}
      </button>
      {open && <div className="space-y-1.5 pb-1 ps-1">{children}</div>}
    </section>
  );
}

export function CertaintyBadge({ c }: { c: Certainty }) {
  const t = useT();
  return c === 'confirmed'
    ? <span className="chip h-5 shrink-0 px-1.5 text-[10.5px] text-ok" title={t('مقروء مباشرة من الكود', 'Read directly from the code')}>{t('مؤكد', 'confirmed')}</span>
    : <span className="chip h-5 shrink-0 px-1.5 text-[10.5px] text-saffron" title={t('يعتمد على ما يحدث أثناء تشغيل الصفحة', 'Depends on what happens while the page runs')}>{t('مستنتج', 'inferred')}</span>;
}

const WHERE: Record<string, [string, string]> = { external: ['ملف', 'file'], internal: ['<style> في الصفحة', '<style>'], inline: ['style=""', 'style=""'] };
export function SourceBadge({ kind }: { kind: 'external' | 'internal' | 'inline' }) {
  const t = useT();
  return <span className="chip h-5 shrink-0 px-1.5 text-[10.5px]">{t(...WHERE[kind])}</span>;
}

/** `file:line`, opening the code there; the pin selects its topic on the map (when the map shows that code). */
export function CodeLink({ path, line }: { path: string; line: number }) {
  const t = useT();
  return (
    <span className="inline-flex max-w-full shrink-0 items-center gap-0.5">
      <button className="inline-flex min-w-0 items-center gap-1 truncate font-mono text-[11px] text-muted hover:text-brand" onClick={() => revealCode(path, line)} title={t('افتح في الكود', 'Open in the code')}>
        <Code2 size={11} />{path.split('/').pop()}:{line}
      </button>
      <button className="icon-btn h-6 w-6 shrink-0 text-muted hover:text-brand" data-map-link={`${path}:${line}`}
        onClick={() => { if (!showOnMap(path, line)) revealCode(path, line); }}
        title={t('أظهر على الخريطة', 'Show on the map')} aria-label={`${t('أظهر على الخريطة', 'Show on the map')} ${path.split('/').pop()}:${line}`}><MapPin size={11} /></button>
    </span>
  );
}

/** An element of the page: selects it on the map; the eye shows it in the preview. */
export function ElLink({ el, m }: { el: El; m: WebModel }) {
  const t = useT();
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <button className="min-w-0 truncate font-mono text-[12px] text-brand hover:underline" onClick={() => { if (!selectElement(el)) revealCode(m.page.path, el.line); }}>{elLabel(el)}</button>
      <span className="shrink-0 text-[11px] text-muted">:{el.line}</span>
      <button className="icon-btn h-6 w-6 shrink-0" onClick={() => showInPreview({ orders: [el.order] })} aria-label={`${t('أظهر في المعاينة', 'Show in preview')} ${elLabel(el)}`}><Eye size={12} /></button>
    </span>
  );
}

export function ErrorNote({ msg }: { msg?: string }) {
  if (!msg) return null;
  return <p role="alert" className="flex items-start gap-1.5 rounded-md border border-danger/40 bg-danger/10 px-2 py-1 text-[11.5px] text-danger"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{msg}</p>;
}

// ---------------------------------------------------------------- scope and place pickers

export function ScopePicker({ m, el, scope, setScope }: { m: WebModel; el: El; scope: Scope; setScope: (s: Scope) => void }) {
  const t = useT();
  const kinds: [Scope['kind'], string, string][] = [['element', 'هذا العنصر فقط', 'This element only'], ['class', 'صنف', 'A class'], ['id', 'معرّف', 'An id'], ['tag', 'كل العناصر من النوع', 'Every element of this tag'], ['custom', 'محدد مخصص', 'Custom selector']];
  const hits = useMemo(() => affected(m, el, scope), [m, el, scope]);
  const value = scope.kind === 'class' ? scope.name : scope.kind === 'id' ? scope.name : scope.kind === 'tag' ? scope.name : scope.kind === 'custom' ? scope.selector : '';
  const change = (k: Scope['kind']) => setScope(k === 'element' ? { kind: 'element' } : k === 'class' ? { kind: 'class', name: el.classes[0] || '' } : k === 'id' ? { kind: 'id', name: el.id || '' } : k === 'tag' ? { kind: 'tag', name: el.tag } : { kind: 'custom', selector: [el.tag, ...el.classes.map((c) => '.' + c)].join('') });
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-muted">{t('ينطبق على', 'Applies to')}</span>
        <select className={`${inp} w-auto`} value={scope.kind} onChange={(e) => change(e.target.value as Scope['kind'])} aria-label={t('النطاق', 'Scope')}>
          {kinds.map(([k, ar, en]) => <option key={k} value={k}>{t(ar, en)}</option>)}
        </select>
        {scope.kind === 'class' && (el.classes.length ? (
          <>
            <input className={`${inp} w-32`} list="cm-scope-classes" value={value} onChange={(e) => setScope({ kind: 'class', name: e.target.value.replace(/^\./, '') })} aria-label={t('الصنف', 'Class')} placeholder="card" />
            <datalist id="cm-scope-classes">{el.classes.map((c) => <option key={c} value={c} />)}</datalist>
          </>
        ) : <input className={`${inp} w-32`} value={value} onChange={(e) => setScope({ kind: 'class', name: e.target.value.replace(/^\./, '') })} aria-label={t('الصنف', 'Class')} placeholder="card" />)}
        {scope.kind === 'id' && <input className={`${inp} w-32`} value={value} onChange={(e) => setScope({ kind: 'id', name: e.target.value.replace(/^#/, '') })} aria-label={t('المعرّف', 'Id')} placeholder="main" />}
        {scope.kind === 'tag' && <input className={`${inp} w-24`} value={value} onChange={(e) => setScope({ kind: 'tag', name: e.target.value })} aria-label={t('الوسم', 'Tag')} />}
        {scope.kind === 'custom' && <input className={`${inp} min-w-[10rem] flex-1`} value={value} onChange={(e) => setScope({ kind: 'custom', selector: e.target.value })} aria-label={t('المحدد', 'Selector')} placeholder=".card > a:hover" />}
      </div>
      <p className="flex flex-wrap items-center gap-1 text-[11.5px] text-muted" aria-live="polite">
        {hits.length
          ? <>{t('سيتأثر', 'Affects')} <b className="text-text">{hits.length}</b> {t('عنصر', hits.length === 1 ? 'element' : 'elements')}:
            {hits.slice(0, 6).map((h) => <span key={h.el.order} className="font-mono">{elLabel(h.el)}{h.match === 'state' ? '*' : ''}</span>)}{hits.length > 6 && '…'}
            <button className="icon-btn h-6 w-6" onClick={() => showInPreview({ orders: hits.map((h) => h.el.order) })} aria-label={t('أظهرها في المعاينة', 'Show them in the preview')}><Eye size={12} /></button></>
          : t('لا يطابق أي عنصر الآن.', 'Matches no element right now.')}
      </p>
    </div>
  );
}

export function placeKey(p: Place) { return p.kind === 'external' ? 'f:' + p.path : p.kind === 'internal' ? 'b:' + (p.block ?? 'new') : 'inline'; }
export function PlacePicker({ m, kind, place, setPlace, allowInline }: { m: WebModel; kind: 'css' | 'js'; place: Place; setPlace: (p: Place) => void; allowInline: boolean }) {
  const t = useT();
  const opts = places(m, kind).filter((o) => allowInline || o.place.kind !== 'inline');
  const [custom, setCustom] = useState('');
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-muted">{t('يُكتب في', 'Written in')}</span>
      <select className={`${inp} w-auto max-w-full`} value={placeKey(place)} aria-label={t('مكان الكود', 'Where the code goes')}
        onChange={(e) => { const v = e.target.value; if (v === 'new-file') { setPlace({ kind: 'external', path: custom || (kind === 'css' ? 'styles/new.css' : 'scripts/new.js') }); return; } const o = opts.find((x) => placeKey(x.place) === v); if (o) setPlace(o.place); }}>
        {opts.map((o) => <option key={placeKey(o.place)} value={placeKey(o.place)}>{o.label}</option>)}
        <option value="new-file">{t('ملف جديد…', 'New file…')}</option>
        {place.kind === 'external' && !opts.some((o) => placeKey(o.place) === placeKey(place)) && <option value={placeKey(place)}>{place.path}</option>}
      </select>
      {place.kind === 'external' && !m.files.some((f) => f.path === place.path) && (
        <input className={`${inp} w-40`} value={place.path} onChange={(e) => { setCustom(e.target.value); setPlace({ kind: 'external', path: e.target.value.trim() }); }} aria-label={t('مسار الملف الجديد', 'Path of the new file')} />
      )}
    </div>
  );
}
/** The place offered first: where the page's code already is. */
export function defaultPlace(m: WebModel, kind: 'css' | 'js'): Place {
  // the project's home for CSS (chosen when gathering it in one place)
  const home = kind === 'css' ? useApp.getState().project?.cssHome : undefined;
  if (home === '<style>') return { kind: 'internal', ...(styleBlocks(m).length ? { block: 0 } : {}) };
  if (home && m.files.some((f) => f.path === home)) return { kind: 'external', path: home };
  // where the page's code already is: a linked file, else a block of the page, else a project file, else a new file
  const all = places(m, kind);
  const linked = new Set((kind === 'css' ? m.css.sources : m.js.sources).filter((s) => s.kind === 'external').map((s) => s.path));
  return (all.find((o) => o.place.kind === 'external' && linked.has(o.place.path)) || all.find((o) => o.place.kind === 'internal' && o.exists) || all.find((o) => o.exists && o.place.kind !== 'inline') || all[0]).place;
}

// ---------------------------------------------------------------- declarations

type Row = DeclEdit;
export function DeclRows({ rows, setRows, onEnter, listId = 'cm-css-props' }: { rows: Row[]; setRows: (r: Row[]) => void; onEnter?: () => void; listId?: string }) {
  const t = useT();
  const set = (i: number, p: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <div className="space-y-1">
      <datalist id={listId}>{CSS_PROPS.map((p) => <option key={p} value={p} />)}</datalist>
      {rows.map((d, i) => (
        <div key={i} className="flex items-center gap-1">
          <input className={`${inp} w-[42%]`} list={listId} value={d.prop} onChange={(e) => set(i, { prop: e.target.value })} placeholder={t('خاصية', 'property')} aria-label={t('خاصية CSS', 'CSS property')} />
          <span className="text-muted">:</span>
          <input className={`${inp} flex-1`} value={d.value} onChange={(e) => set(i, { value: e.target.value })} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') onEnter?.(); }} placeholder={t('قيمة', 'value')} aria-label={`${t('قيمة', 'Value of')} ${d.prop || 'property'}`} />
          {isColorProp(d.prop) && <input type="color" className="h-7 w-7 shrink-0 cursor-pointer rounded border border-line bg-transparent p-0.5" value={toHex(d.value)} onChange={(e) => set(i, { value: e.target.value })} aria-label={`${t('اختيار لون', 'Pick a colour for')} ${d.prop}`} />}
          <button className="icon-btn h-8 w-7 shrink-0 hover:text-danger" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={`${t('حذف', 'Remove')} ${d.prop}`}><Trash2 size={13} /></button>
        </div>
      ))}
      <button className="tap-target flex items-center gap-1.5 text-brand" onClick={() => setRows([...rows, { prop: '', value: '' }])}><Plus size={14} />{t('خاصية', 'Property')}</button>
    </div>
  );
}
export const isColorProp = (p: string) => /^(colou?r|background(-color)?|fill|stroke|outline-color|caret-color|accent-color|text-decoration-color|border(-(top|right|bottom|left|block|inline))?-color|--.*(colou?r|bg|brand|accent|text|primary|secondary).*)$/i.test(p.trim());
export function toHex(v: string): string {
  const s = v.trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return s;
  if (/^#[0-9a-f]{3}$/i.test(s)) return '#' + s.slice(1).split('').map((c) => c + c).join('');
  const named: Record<string, string> = { white: '#ffffff', black: '#000000', red: '#ff0000', green: '#008000', blue: '#0000ff', orange: '#ffa500', gray: '#808080', grey: '#808080', yellow: '#ffff00', purple: '#800080', teal: '#008080', navy: '#000080' };
  return named[s.toLowerCase()] || '#000000';
}

/**
 * A CSS rule, edited where it is written. When other elements share it, saving says so, and the change can be made
 * for this element only instead (an override in its own rule or style=""), leaving the shared rule as it is.
 */
export function RuleBox({ m, rule, el, status, role, compact }: { m: WebModel; rule: Rule; el?: El; status?: Map<number, { applied: boolean; by?: string; resolved?: string }>; role?: 'subject' | 'context'; compact?: boolean }) {
  const t = useT();
  const init = () => (rule.decls.length ? rule.decls.map((d, i) => ({ prop: d.prop, value: d.value, important: d.important, orig: i })) : [{ prop: '', value: '' }]);
  const sig = JSON.stringify([rule.source.path, rule.start, rule.decls.map((d) => [d.prop, d.value, d.important])]);
  const [rows, setRows] = useState<Row[]>(init);
  const [err, setErr] = useState<string>();
  const [editing, setEditing] = useState(false);
  useEffect(() => { setRows(init()); setErr(undefined); }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  const targets = useMemo(() => ruleTargets(rule, m.dom, m.css), [rule, m]);
  const shared = targets.length > 1;
  const clean = (r: Row[]) => JSON.stringify(r.filter((d) => d.prop.trim() && d.value.trim()).map((d) => [d.prop.trim(), d.value.trim(), !!d.important, d.orig]));
  const dirty = clean(rows) !== clean(init());
  const save = () => { const e = applyEdit(editRule(m, rule, rows)); setErr(e); if (!e) setEditing(false); };
  /** the changed / new declarations, for this element only */
  const overrideHere = () => {
    if (!el) return;
    const changed = rows.filter((d) => d.prop.trim() && d.value.trim() && (d.orig === undefined || rule.decls[d.orig]?.value !== d.value.trim() || rule.decls[d.orig]?.prop !== d.prop.trim()));
    const place: Place = rule.source.kind === 'external' ? { kind: 'external', path: rule.source.path } : rule.source.kind === 'internal' ? { kind: 'internal', block: m.dom.all.filter((x) => x.tag === 'style').indexOf(rule.source.el!) } : { kind: 'inline' };
    const e = applyEdit(overrideForElement(m, el, changed.map((d) => ({ prop: d.prop.trim(), value: d.value.trim() })), place));
    setErr(e); if (!e) { setRows(init()); setEditing(false); }
  };
  const spec = rule.source.kind === 'inline' ? '1,0,0,0' : specText(parseSelectorList(rule.selector).map(specificity).reduce((a, b) => (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) >= 0 ? a : b, [0, 0, 0]));
  return (
    <div className="rounded-lg border border-line p-2">
      <div className="mb-1 flex flex-wrap items-center gap-1.5">
        <code className="min-w-0 break-all font-mono text-[12px] font-semibold">{rule.selector}</code>
        {role === 'context' && <span className="chip h-5 px-1.5 text-[10.5px]" title={t('الصنف في سياق المحدد، لا العنصر المنسَّق', 'The class is context in the selector, not the styled element')}>{t('سياق', 'context')}</span>}
        {rule.media && <span className="chip h-5 max-w-full truncate px-1.5 text-[10.5px]">{rule.media}</span>}
        <span className="text-[10.5px] text-muted" title={t('الأولوية (specificity)', 'Specificity')}>({spec})</span>
        <span className="ms-auto flex items-center gap-1"><SourceBadge kind={rule.source.kind} /><CodeLink path={rule.source.path} line={lineOfRule(m, rule)} /></span>
      </div>
      {shared && <p className="mb-1 text-[11px] text-muted">{t('مشتركة بين', 'Shared by')} {targets.length} {t('عناصر', 'elements')} <button className="text-brand hover:underline" onClick={() => showInPreview({ orders: targets.map((x) => x.order) })}>{t('أظهرها', 'show')}</button></p>}
      {!editing ? (
        <ul className="space-y-0.5">
          {rule.decls.length === 0 && <li className="text-muted">{t('(فارغة)', '(empty)')}</li>}
          {rule.decls.map((d, i) => {
            const st = status?.get(d.start);
            return (
              <li key={i} className={`flex flex-wrap items-baseline gap-x-1.5 font-mono text-[12px] ${st && !st.applied ? 'text-muted line-through decoration-1' : ''}`}>
                <span>{d.prop}:</span><span className="break-all">{d.value}{d.important ? ' !important' : ''}</span>
                {st?.resolved && st.resolved !== d.value && <span className="no-underline text-[11px] text-muted" style={{ textDecoration: 'none' }}>= {st.resolved}</span>}
                {st && !st.applied && st.by && <span className="text-[10.5px] text-saffron" style={{ textDecoration: 'none' }}>{t('تتغلب عليها', 'overridden by')} {st.by}</span>}
              </li>
            );
          })}
        </ul>
      ) : <DeclRows rows={rows} setRows={setRows} onEnter={() => { if (!shared) save(); }} listId={'cm-props-' + rule.start} />}
      <ErrorNote msg={err} />
      <div className="mt-1.5 flex flex-wrap items-center justify-end gap-1.5">
        {!editing && !compact && <button className="btn h-7 px-2 text-[12px]" onClick={() => setEditing(true)}>{t('تعديل', 'Edit')}</button>}
        {editing && <button className="btn h-7 px-2 text-[12px]" onClick={() => { setRows(init()); setErr(undefined); setEditing(false); }}>{t('إلغاء', 'Cancel')}</button>}
        {editing && dirty && shared && el && rule.source.kind !== 'inline' && <button className="btn h-7 px-2 text-[12px]" onClick={overrideHere} title={t('تبقى القاعدة المشتركة كما هي', 'The shared rule stays as it is')}>{t('لهذا العنصر فقط', 'This element only')}</button>}
        {editing && dirty && <button className="btn btn-primary h-7 px-2 text-[12px]" onClick={save}><Check size={13} />{shared ? t(`حفظ للعناصر الـ${targets.length}`, `Save for all ${targets.length}`) : t('حفظ', 'Save')}</button>}
      </div>
    </div>
  );
}
export const lineOfRule = (m: WebModel, r: Rule) => {
  const text = r.source.path === m.page.path ? m.dom.text : m.files.find((f) => f.path === r.source.path)?.content || '';
  let n = 1; for (let i = 0; i < r.start && i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
};

/** A function's code, editable where it is written. */
export function FnBox({ m, fn }: { m: WebModel; fn: { name: string; params: string[]; path: string; start: number; end: number; line: number } }) {
  const t = useT();
  const src = (m.files.find((f) => f.path === fn.path)?.content ?? '').slice(fn.start, fn.end);
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState(src);
  const [err, setErr] = useState<string>();
  useEffect(() => { setCode(src); }, [src]);
  return (
    <div className="rounded-md bg-canvas px-2 py-1">
      <div className="flex items-center gap-1.5">
        <button className="min-w-0 truncate font-mono text-[12px] text-brand hover:underline" onClick={() => setOpen(!open)} aria-expanded={open}>{fn.name}({fn.params.join(', ')})</button>
        <span className="ms-auto"><CodeLink path={fn.path} line={fn.line} /></span>
      </div>
      {open && (
        <div className="mt-1">
          <textarea className="field min-h-[90px] w-full font-mono text-[12px] max-md:text-[16px]" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.stopPropagation()} aria-label={`${t('كود', 'Code of')} ${fn.name}`} spellCheck={false} />
          <ErrorNote msg={err} />
          {code !== src && (
            <div className="mt-1 flex justify-end gap-1.5">
              <button className="btn h-7 px-2 text-[12px]" onClick={() => { setCode(src); setErr(undefined); }}>{t('تراجع', 'Reset')}</button>
              <button className="btn btn-primary h-7 px-2 text-[12px]" onClick={() => setErr(applyEdit(replaceAt(m, fn.path, fn.start, fn.end, code)))}><Check size={13} />{t('حفظ', 'Save')}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function OpenLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return <button className="inline-flex items-center gap-1 text-[11.5px] text-brand hover:underline" onClick={onClick}>{children}<ExternalLink size={11} /></button>;
}
