import { useEffect, useMemo, useRef, useState } from 'react';
import { Boxes, Save, Download, Upload, Eye, EyeOff, Trash2, Plus, AlertTriangle, Check, Pencil, Lightbulb } from 'lucide-react';
import { useT } from '../../shared/i18n';
import type { WebModel } from '../../core/web/model';
import { elLabel, type El } from '../../core/web/dom';
import { extract, insertInstance, suggestComponents, standalone, parseComponents, type Component, type Extraction, type Where } from '../../core/web/component';
import type { Place } from '../../core/web/edit';
import { download } from '../../state/actions';
import { useApp } from '../../state/store';
import { Section, CodeLink, ElLink, PlacePicker, defaultPlace, ErrorNote, inp } from './ui';
import { applyEdit, selectElement, showInPreview } from './nav';

// ---------------------------------------------------------------- the library (this browser)

const KEY = 'cm-components';
const EVT = 'cm-components-changed';
function readLib(): Component[] {
  try { return parseComponents(localStorage.getItem(KEY) || '[]') || []; } catch { return []; }
}
function writeLib(list: Component[]): boolean {
  try { localStorage.setItem(KEY, JSON.stringify(list)); window.dispatchEvent(new Event(EVT)); return true; } catch { return false; }
}
function useLibrary(): [Component[], (l: Component[]) => boolean] {
  const [lib, setLib] = useState<Component[]>(readLib);
  useEffect(() => {
    const on = () => setLib(readLib());
    window.addEventListener(EVT, on); window.addEventListener('storage', on);
    return () => { window.removeEventListener(EVT, on); window.removeEventListener('storage', on); };
  }, []);
  return [lib, (l) => { const ok = writeLib(l); if (ok) setLib(l); return ok; }];
}
const fileName = (c: Component, ext: string) => (c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'component') + ext;

/**
 * The Component tab of an element: the element and everything inside it, with its CSS, JavaScript and what they
 * still need, as one editable piece — previewed on its own, saved to a library, exported, and inserted again as
 * independent copies. Below it, the saved components and parts of the page worth making components.
 */
export function ComponentPanel({ m, el }: { m: WebModel; el: El }) {
  const t = useT();
  const [lib, setLib] = useLibrary();
  const [x, setX] = useState<Extraction | null>(null);
  const [draft, setDraft] = useState<Component | null>(null);
  const [editing, setEditing] = useState<number | null>(null); // index in the library of the component being edited
  const [msg, setMsg] = useState<string>();
  const fileIn = useRef<HTMLInputElement>(null);
  const suggestions = useMemo(() => suggestComponents(m), [m]);
  useEffect(() => { setX(null); setDraft(null); setEditing(null); setMsg(undefined); }, [el.start]);

  const take = (target: El) => { const r = extract(m, target); setX(r); setDraft(r.component); setEditing(null); setMsg(undefined); };
  const save = () => {
    if (!draft) return;
    const c = { ...draft, name: draft.name.trim() || 'component', created: Date.now() };
    const list = editing !== null ? lib.map((y, i) => (i === editing ? c : y)) : [...lib.filter((y) => y.name !== c.name), c];
    setMsg(setLib(list) ? t(`حُفظ "${c.name}" في المكتبة.`, `"${c.name}" is saved in the library.`) : t('تعذّر الحفظ: تخزين المتصفح غير متاح.', 'Could not save: browser storage is not available.'));
    if (editing === null) setEditing(list.indexOf(c));
  };
  const importFile = async (f: File) => {
    const list = parseComponents(await f.text());
    if (!list) { setMsg(t('هذا الملف ليس مكوّنًا مُصدَّرًا.', 'This file is not an exported component.')); return; }
    const names = new Set(list.map((c) => c.name));
    setMsg(setLib([...lib.filter((c) => !names.has(c.name)), ...list]) ? t(`استُورد ${list.length}.`, `Imported ${list.length}.`) : t('تعذّر الحفظ.', 'Could not save.'));
  };

  return (
    <div className="space-y-1">
      <Section id="c-this" title={t('هذا العنصر كمكوّن', 'This element as a component')}>
        {!draft && (
          <div className="space-y-1.5">
            <p className="text-[11.5px] text-muted">{t(`يجمع ${elLabel(el)} وما بداخله مع تنسيقه وكوده وما يحتاجه.`, `Gathers ${elLabel(el)} and what is inside it, with its CSS, its JavaScript and what they need.`)}</p>
            <button className="btn btn-primary h-8" onClick={() => take(el)}><Boxes size={14} />{t('استخراج كمكوّن', 'Extract as a component')}</button>
          </div>
        )}
        {draft && <Editor m={m} el={el} x={x} draft={draft} setDraft={setDraft} onSave={save} onClose={() => { setDraft(null); setX(null); setEditing(null); }} saved={editing !== null} />}
        {msg && <p className="text-[11.5px] text-ok">{msg}</p>}
      </Section>

      <Section id="c-lib" title={t('المكتبة', 'Library')} count={lib.length} open={lib.length > 0}>
        {lib.length === 0 && <p className="text-muted">{t('لا توجد مكوّنات محفوظة بعد.', 'No saved components yet.')}</p>}
        {lib.map((c, i) => (
          <LibItem key={c.name + c.created} m={m} el={el} c={c}
            onEdit={() => { setDraft(c); setX(null); setEditing(i); setMsg(undefined); }}
            onDelete={() => setLib(lib.filter((_, j) => j !== i))} />
        ))}
        <div className="flex flex-wrap gap-1.5 pt-1">
          <button className="btn h-7 px-2 text-[12px]" onClick={() => fileIn.current?.click()}><Upload size={13} />{t('استيراد', 'Import')}</button>
          {lib.length > 1 && <button className="btn h-7 px-2 text-[12px]" onClick={() => download('components.json', JSON.stringify({ components: lib }, null, 2), 'application/json')}><Download size={13} />{t('تصدير الكل', 'Export all')}</button>}
          <input ref={fileIn} type="file" accept=".json,application/json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ''; }} />
        </div>
      </Section>

      <Section id="c-sugg" title={t('اقتراحات', 'Suggestions')} count={suggestions.length} open={false}>
        {suggestions.length === 0 && <p className="text-muted">{t('لا توجد أجزاء متكررة في الصفحة.', 'No repeated parts in the page.')}</p>}
        {suggestions.map((s) => (
          <div key={s.kind + s.el.order} className="rounded-md bg-canvas px-2 py-1">
            <p className="flex items-start gap-1.5 text-[12px]"><Lightbulb size={13} className="mt-0.5 shrink-0 text-saffron" />{s.reason}</p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <ElLink el={s.el} m={m} />
              <button className="btn h-7 px-2 text-[12px]" onClick={() => showInPreview({ orders: s.elements.map((e) => e.order) })}><Eye size={13} />{t('في المعاينة', 'In preview')}</button>
              <button className="btn h-7 px-2 text-[12px]" onClick={() => { if (s.el !== el) selectElement(s.el); else take(el); }}><Boxes size={13} />{s.el === el ? t('استخراج', 'Extract') : t('افتح لاستخراجه', 'Open to extract')}</button>
            </div>
          </div>
        ))}
      </Section>
    </div>
  );
}

/** The component being made or edited: its parts, what it needs, a preview, and saving / exporting / inserting. */
function Editor({ m, el, x, draft, setDraft, onSave, onClose, saved }: { m: WebModel; el: El; x: Extraction | null; draft: Component; setDraft: (c: Component) => void; onSave: () => void; onClose: () => void; saved: boolean }) {
  const t = useT();
  const [part, setPart] = useState<'html' | 'css' | 'js'>('html');
  const [preview, setPreview] = useState(false);
  const open = x?.deps.filter((d) => !d.resolved) || [];
  const info = x?.deps.filter((d) => d.resolved) || [];
  return (
    <div className="space-y-2">
      <label className="flex items-center gap-1.5"><span className="text-muted">{t('الاسم', 'Name')}</span>
        <input className={`${inp} flex-1`} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} onKeyDown={(e) => e.stopPropagation()} aria-label={t('اسم المكوّن', 'Component name')} />
      </label>
      {x && (
        <div className="rounded-md bg-canvas px-2 py-1 text-[11.5px]">
          <p>{x.elements.length} {t('عنصر', x.elements.length === 1 ? 'element' : 'elements')} · {x.rules.length} {t('قاعدة CSS', x.rules.length === 1 ? 'CSS rule' : 'CSS rules')} · {x.statements.length} {t('جملة JavaScript', 'JavaScript statements')}
            {x.events.length > 0 && <> · {t('الأحداث', 'events')}: <span className="font-mono">{x.events.join(', ')}</span></>}
            {x.functions.length > 0 && <> · {t('الدوال', 'functions')}: <span className="font-mono">{x.functions.map((f) => f + '()').join(', ')}</span></>}
            {x.vars.length > 0 && <> · {t('المتغيرات', 'variables')}: <span className="whitespace-nowrap font-mono">{x.vars.join(', ')}</span></>}
          </p>
          {x.statements.length > 0 && <p className="mt-0.5 flex flex-wrap items-center gap-1 text-muted">{t('من', 'From')} {[...new Map(x.statements.map((s) => [s.path + s.line, s] as const)).values()].slice(0, 8).map((s) => <CodeLink key={s.path + s.line} path={s.path} line={s.line} />)}</p>}
        </div>
      )}
      {open.length > 0 && (
        <div className="rounded-md border border-saffron/40 px-2 py-1">
          <p className="mb-0.5 flex items-center gap-1.5 text-[12px] font-medium text-saffron"><AlertTriangle size={13} />{t('يعتمد على أشياء خارجه', 'Depends on things outside it')}</p>
          {open.map((d, i) => <p key={i} className="text-[11.5px]"><code className="font-mono">{d.name}</code> <span className="text-muted">— {d.detail}</span></p>)}
        </div>
      )}
      {info.length > 0 && (
        <details className="text-[11.5px]"><summary className="cursor-pointer text-muted">{t('ملاحظات', 'Notes')} ({info.length})</summary>
          {info.map((d, i) => <p key={i}><code className="font-mono">{d.name}</code> <span className="text-muted">— {d.detail}</span></p>)}
        </details>
      )}
      <div className="flex items-center gap-1">
        <div className="flex items-center gap-1" role="tablist" aria-label={t('أجزاء المكوّن', 'Parts of the component')}>
        {(['html', 'css', 'js'] as const).map((k) => <button key={k} role="tab" aria-selected={part === k} className={`chip font-mono ${part === k ? 'bg-hover text-brand ring-1 ring-brand' : ''}`} onClick={() => setPart(k)}>{k.toUpperCase()}{draft[k].trim() ? '' : ' ∅'}</button>)}
        </div>
        <button className="btn ms-auto h-7 px-2 text-[12px]" onClick={() => setPreview(!preview)} aria-pressed={preview}>{preview ? <EyeOff size={13} /> : <Eye size={13} />}{t('معاينة', 'Preview')}</button>
      </div>
      <textarea className="field min-h-[120px] w-full font-mono text-[12px] max-md:text-[16px]" value={draft[part]} spellCheck={false}
        onChange={(e) => setDraft({ ...draft, [part]: e.target.value })} onKeyDown={(e) => e.stopPropagation()} aria-label={`${part.toUpperCase()} ${t('للمكوّن', 'of the component')}`} />
      {preview && <ComponentPreview c={draft} />}
      <div className="flex flex-wrap justify-end gap-1.5">
        <button className="btn h-8" onClick={onClose}>{t('إغلاق', 'Close')}</button>
        <button className="btn h-8" onClick={() => download(fileName(draft, '.html'), standalone(draft), 'text/html;charset=utf-8')}><Download size={14} />HTML</button>
        <button className="btn h-8" onClick={() => download(fileName(draft, '.json'), JSON.stringify(draft, null, 2), 'application/json')}><Download size={14} />JSON</button>
        <button className="btn btn-primary h-8" onClick={onSave}><Save size={14} />{saved ? t('حفظ التعديلات', 'Save changes') : t('حفظ في المكتبة', 'Save to library')}</button>
      </div>
      <InsertForm m={m} el={el} c={draft} />
    </div>
  );
}

/** The component alone in a sandboxed frame: its scripts run but cannot reach the app or the page. */
function ComponentPreview({ c }: { c: Component }) {
  const t = useT();
  const [doc, setDoc] = useState(() => standalone(c));
  useEffect(() => { const id = setTimeout(() => setDoc(standalone(c)), 300); return () => clearTimeout(id); }, [c]);
  return <iframe title={t('معاينة المكوّن', 'Component preview')} sandbox="allow-scripts" srcDoc={doc} className="h-48 w-full rounded-md border border-line bg-white" />;
}

/** Insert a copy next to or inside the selected element. */
function InsertForm({ m, el, c }: { m: WebModel; el: El; c: Component }) {
  const t = useT();
  const [where, setWhere] = useState<Where>(el.tag === 'body' || el.tag === 'main' ? 'inside' : 'after');
  const [cssPlace, setCssPlace] = useState<Place>(() => defaultPlace(m, 'css'));
  const [jsPlace, setJsPlace] = useState<Place>(() => defaultPlace(m, 'js'));
  const [err, setErr] = useState<string>();
  const [ok, setOk] = useState(false);
  const insert = () => {
    const r = insertInstance(m, c, el, { where, cssPlace, jsPlace });
    const e = applyEdit(r); setErr(e); setOk(!e);
  };
  useEffect(() => { setOk(false); setErr(undefined); }, [el.start, c]);
  return (
    <div className="space-y-1.5 rounded-lg border border-dashed border-line p-2">
      <span className="block font-medium">{t('إدراج نسخة', 'Insert a copy')}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        <select className={`${inp} w-auto`} value={where} onChange={(e) => setWhere(e.target.value as Where)} aria-label={t('مكان النسخة', 'Where the copy goes')}>
          <option value="after">{t('بعد', 'After')}</option>
          <option value="before">{t('قبل', 'Before')}</option>
          <option value="inside">{t('داخل (في النهاية)', 'Inside (at the end)')}</option>
        </select>
        <span className="font-mono text-[12px]">{elLabel(el)}</span>
      </div>
      {c.css.trim() && <PlacePicker m={m} kind="css" place={cssPlace} setPlace={setCssPlace} allowInline={false} />}
      {c.js.trim() && <PlacePicker m={m} kind="js" place={jsPlace} setPlace={setJsPlace} allowInline={false} />}
      <p className="text-[11px] text-muted">{t('المعرّفات المتكررة تُعاد تسميتها، والتنسيق الموجود لا يُكرَّر، وكل نسخة تعمل وحدها.', 'Ids that would repeat are renamed, CSS already there is not written again, and each copy works on its own.')}</p>
      <ErrorNote msg={err} />
      {ok && <p className="flex items-center gap-1 text-[11.5px] text-ok"><Check size={13} />{t('أُدرجت النسخة (تراجع بـ Ctrl+Z).', 'The copy is inserted (undo with Ctrl+Z).')}</p>}
      <div className="flex justify-end"><button className="btn btn-primary h-8" onClick={insert}><Plus size={14} />{t('إدراج', 'Insert')}</button></div>
    </div>
  );
}

function LibItem({ m, el, c, onEdit, onDelete }: { m: WebModel; el: El; c: Component; onEdit: () => void; onDelete: () => void }) {
  const t = useT();
  const [open, setOpen] = useState<'none' | 'preview' | 'insert'>('none');
  const lang = useApp((s) => s.settings.lang);
  return (
    <div className="rounded-md bg-canvas px-2 py-1">
      <div className="flex items-center gap-1">
        <Boxes size={13} className="shrink-0 text-brand" />
        <span className="min-w-0 flex-1 truncate font-medium" title={c.name}>{c.name}</span>
        <span className="text-[11px] text-muted">{new Date(c.created).toLocaleDateString(lang === 'ar' ? 'ar' : 'en')}</span>
        <button className="icon-btn h-7 w-7" onClick={() => setOpen(open === 'preview' ? 'none' : 'preview')} aria-pressed={open === 'preview'} aria-label={`${t('معاينة', 'Preview')} ${c.name}`}><Eye size={13} /></button>
        <button className="icon-btn h-7 w-7" onClick={onEdit} aria-label={`${t('تعديل', 'Edit')} ${c.name}`}><Pencil size={13} /></button>
        <button className="icon-btn h-7 w-7" onClick={() => download(fileName(c, '.json'), JSON.stringify(c, null, 2), 'application/json')} aria-label={`${t('تصدير', 'Export')} ${c.name}`}><Download size={13} /></button>
        <button className="icon-btn h-7 w-7 hover:text-danger" onClick={() => { if (confirm(t(`حذف "${c.name}" من المكتبة؟`, `Delete "${c.name}" from the library?`))) onDelete(); }} aria-label={`${t('حذف', 'Delete')} ${c.name}`}><Trash2 size={13} /></button>
      </div>
      {open === 'preview' && <ComponentPreview c={c} />}
      <button className="text-[11.5px] text-brand hover:underline" onClick={() => setOpen(open === 'insert' ? 'none' : 'insert')} aria-expanded={open === 'insert'}>{t(`إدراج عند ${elLabel(el)}`, `Insert at ${elLabel(el)}`)}</button>
      {open === 'insert' && <InsertForm m={m} el={el} c={c} />}
    </div>
  );
}
