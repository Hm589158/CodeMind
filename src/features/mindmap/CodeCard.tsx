import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Plus, Trash2, Check, ArrowUp, ArrowDown, CornerDownRight } from 'lucide-react';
import { useApp, currentRoot } from '../../state/store';
import { useT } from '../../shared/i18n';
import { usePhone } from '../../shared/useDevice';
import { KindIcon, KIND_NAME } from '../../shared/kinds';
import { findNode, walk, type Param, type NodeProps } from '../../core/types';
import { formatParams } from '../../core/params';
import type { EditOp } from '../../core/sync';
import { performEdits, updateNode, freshAdd } from '../../state/actions';
import { isCoarse } from '../../shared/useDevice';
import { elementsMatching } from '../../core/webLinks';

const KEY = 'cm-code-card-open';
const FN = ['function', 'method', 'constructor'];
/** Kinds that get a card, and the fields it edits. */
type FieldKey = 'name' | 'condition' | 'value' | 'header' | 'args' | 'text' | 'selector' | 'prop' | 'val';
type Field = { key: FieldKey; label: [string, string] };
const FIELDS: Record<string, Field[]> = {
  if: [{ key: 'condition', label: ['الشرط', 'Condition'] }],
  elif: [{ key: 'condition', label: ['الشرط', 'Condition'] }],
  while: [{ key: 'condition', label: ['الشرط', 'Condition'] }],
  switch: [{ key: 'condition', label: ['القيمة المختبرة', 'Value tested'] }],
  for: [{ key: 'header', label: ['رأس الحلقة', 'Loop header'] }],
  variable: [{ key: 'name', label: ['الاسم', 'Name'] }, { key: 'value', label: ['القيمة', 'Value'] }],
  constant: [{ key: 'name', label: ['الاسم', 'Name'] }, { key: 'value', label: ['القيمة', 'Value'] }],
  field: [{ key: 'name', label: ['الاسم', 'Name'] }, { key: 'value', label: ['القيمة', 'Value'] }],
  assign: [{ key: 'text', label: ['الكود', 'Code'] }],
  return: [{ key: 'value', label: ['القيمة المرجعة', 'Returned value'] }],
  call: [{ key: 'args', label: ['المعطيات', 'Arguments'] }],
  io: [{ key: 'args', label: ['ما يُطبع', 'What is printed'] }],
  statement: [{ key: 'text', label: ['الكود', 'Code'] }],
  class: [{ key: 'name', label: ['اسم الصنف', 'Class name'] }],
  struct: [{ key: 'name', label: ['الاسم', 'Name'] }],
  interface: [{ key: 'name', label: ['الاسم', 'Name'] }],
  rule: [{ key: 'selector', label: ['المحدد', 'Selector'] }],
};
/** A CSS declaration `color: red;` is edited as a property and its value. */
const cssDecl = (n: { kind: string; props: NodeProps }, lang: string) => {
  if (lang !== 'css' || n.kind !== 'statement') return null;
  const m = (n.props.text || '').trim().match(/^([\w-]+)\s*:\s*([\s\S]*?)\s*;?$/);
  return m ? { prop: m[1], val: m[2] } : null;
};
const fieldsOf = (n: { kind: string; props: NodeProps }, lang: string): Field[] =>
  cssDecl(n, lang) ? [{ key: 'prop', label: ['الخاصية', 'Property'] }, { key: 'val', label: ['القيمة', 'Value'] }] : FIELDS[n.kind] || [];
const origOf = (n: { kind: string; name?: string; props: NodeProps }, lang: string, key: FieldKey): string => {
  const d = cssDecl(n, lang);
  if (d && (key === 'prop' || key === 'val')) return d[key];
  if (key === 'name') return n.name || '';
  if (key === 'selector') return n.props.selector || n.name || '';
  return String((n.props as Record<string, unknown>)[key] ?? '');
};
export const hasCodeCard = (kind: string) => FN.includes(kind) || !!FIELDS[kind];

type Row = Param & { orig?: number; callValue?: string };

/**
 * Card of a code topic: everything needed to change it, written back into the code.
 * Functions: name, parameters (add, remove, reorder, types, defaults — and the calls are updated), return type,
 * their body and where they are used. Other topics: their condition, value, header, arguments or code.
 */
export function CodeCard({ refId, onAddInside }: { refId: string; onAddInside?: () => void }) {
  const t = useT();
  const phone = usePhone();
  const root = useApp((s) => currentRoot(s));
  const node = root ? findNode(root, refId) : null;
  const design = useApp((s) => s.project?.mode === 'design');
  const lang = useApp((s) => (s.project?.mode === 'design' ? s.project.targetLang : s.analyses[s.project?.activeFile || '']?.language)) || 'python';
  const [open, setOpen] = useState(() => { try { const v = localStorage.getItem(KEY); return v === null ? !phone : v === '1'; } catch { return !phone; } });
  const isFn = !!node && FN.includes(node.kind);
  const sig = JSON.stringify([refId, node?.name, node?.props.isStatic, node?.props.params, node?.props.returnType, node?.props.condition, node?.props.value, node?.props.header, node?.props.args, node?.props.text]);
  const [name, setName] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [ret, setRet] = useState('');
  const [stat, setStat] = useState(false);
  const [vals, setVals] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!node) return;
    setName(node.name || '');
    setRows((node.props.params || []).map((p, i) => ({ ...p, orig: i })));
    setRet(node.props.returnType || '');
    setStat(!!node.props.isStatic);
    const v: Record<string, string> = {};
    for (const f of fieldsOf(node, lang)) v[f.key] = origOf(node, lang, f.key);
    setVals(v);
  }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  // a topic just added from the add panel: its first field is ready to type in (its name, condition or value)
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (freshAdd.ref !== refId || Date.now() - freshAdd.at > 5000) return;
    freshAdd.ref = '';
    // touch screens: the card opens to be filled, without bringing up the keyboard over it
    if (isCoarse()) { setOpen(true); return; }
    if (!open) return;
    requestAnimationFrame(() => { const el = boxRef.current?.querySelector<HTMLInputElement>('[data-first]') || boxRef.current?.querySelector<HTMLInputElement>('input:not([type=checkbox]):not([type=color]), textarea'); if (el) { el.focus(); el.select(); } });
  }, [refId]); // eslint-disable-line react-hooks/exhaustive-deps
  const uses = useMemo(() => {
    if (!root || !node?.name || !isFn) return 0;
    let c = 0;
    walk(root, (x) => { if (x.kind === 'call' && (x.props.callee || '').split(/\.|->|::/).pop() === node.name) c++; });
    return c;
  }, [root, node?.name, isFn]);
  if (!node || !hasCodeCard(node.kind)) return null;

  const typed = lang !== 'javascript';
  const hasReturn = isFn && node.kind !== 'constructor' && typed;
  // `static` (a method called without an object, like the ones main() calls) where the language has it
  const hasStatic = node.kind === 'method' && ['java', 'csharp', 'cpp', 'javascript'].includes(lang);
  const origParams = node.props.params || [];
  const paramsChanged = JSON.stringify(rows.map(({ name: n, type, default: d }) => ({ n: n.trim(), type: type?.trim() || undefined, d: d?.trim() || undefined })))
    !== JSON.stringify(origParams.map(({ name: n, type, default: d }) => ({ n, type: type || undefined, d: d || undefined })));
  const dirty = isFn
    ? (node.kind !== 'constructor' && name.trim() !== (node.name || '')) || paramsChanged || (hasReturn && ret.trim() !== (node.props.returnType || '')) || (hasStatic && stat !== !!node.props.isStatic)
    : fieldsOf(node, lang).some((f) => (vals[f.key] ?? '') !== origOf(node, lang, f.key));

  const toggle = () => { setOpen(!open); try { localStorage.setItem(KEY, open ? '0' : '1'); } catch { /* storage unavailable */ } };
  const reset = () => {
    setName(node.name || ''); setRows(origParams.map((p, i) => ({ ...p, orig: i }))); setRet(node.props.returnType || ''); setStat(!!node.props.isStatic);
    const v: Record<string, string> = {}; for (const f of fieldsOf(node, lang)) v[f.key] = origOf(node, lang, f.key); setVals(v);
  };
  const setRow = (i: number, p: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const move = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= rows.length) return; const r = [...rows]; [r[i], r[j]] = [r[j], r[i]]; setRows(r); };

  const save = async () => {
    if (design) {
      if (isFn) updateNode(refId, { name: name.trim() || node.name, props: { params: rows.filter((r) => r.name.trim()).map(({ name: n, type, default: d }) => ({ name: n.trim(), type: type?.trim() || undefined, default: d?.trim() || undefined })), returnType: ret.trim() || undefined, ...(hasStatic ? { isStatic: stat } : {}) } });
      else {
        const props: Partial<NodeProps> = {};
        for (const f of fieldsOf(node, lang)) if (f.key !== 'name') (props as Record<string, string>)[f.key] = vals[f.key];
        updateNode(refId, { ...(vals.name !== undefined ? { name: vals.name } : {}), props });
      }
      return;
    }
    const ops: EditOp[] = [];
    if (isFn) {
      const kept = rows.filter((r) => r.name.trim());
      if (paramsChanged) {
        ops.push({ type: 'set', id: refId, field: 'params', value: formatParams(kept, lang) });
        // keep the calls working: drop removed arguments, add a value for new parameters
        const removed = origParams.map((_, i) => i).filter((i) => !kept.some((r) => r.orig === i)).sort((a, b) => b - a);
        if (node.name && node.kind !== 'constructor') {
          for (const i of removed) ops.push({ type: 'callArgs', fn: node.name, removeIndex: i });
          for (const r of kept) if (r.orig === undefined && (r.callValue || '').trim()) ops.push({ type: 'callArgs', fn: node.name, add: r.callValue!.trim() });
        }
      }
      if (hasReturn && ret.trim() !== (node.props.returnType || '')) ops.push({ type: 'set', id: refId, field: 'returnType', value: ret.trim() });
      if (hasStatic && stat !== !!node.props.isStatic) ops.push({ type: 'set', id: refId, field: 'static', value: stat ? '1' : '' });
      if (node.kind !== 'constructor' && name.trim() && name.trim() !== node.name) ops.push({ type: 'rename', id: refId, name: name.trim() });
    } else if (cssDecl(node, lang)) {
      ops.push({ type: 'set', id: refId, field: 'text', value: `${(vals.prop || '').trim()}: ${(vals.val || '').trim()};` });
    } else {
      for (const f of fieldsOf(node, lang)) {
        const v = vals[f.key] ?? '';
        if (v === origOf(node, lang, f.key)) continue;
        if (f.key === 'name') ops.push({ type: 'rename', id: refId, name: v.trim() });
        else ops.unshift({ type: 'set', id: refId, field: f.key as 'value', value: v });
      }
    }
    await performEdits(ops);
  };

  // Enter saves and hands the keyboard back to the map: Tab / Enter then go on adding code
  const key = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement)) { e.preventDefault(); save(); (e.currentTarget as HTMLElement).closest<HTMLElement>('.mm-canvas')?.focus({ preventScroll: true }); }
    else if (e.key === 'Escape') { e.preventDefault(); reset(); (e.currentTarget as HTMLElement).closest<HTMLElement>('.mm-canvas')?.focus({ preventScroll: true }); }
  };
  const reordered = rows.some((r, i) => r.orig !== undefined && r.orig !== i && rows.filter((x) => x.orig !== undefined).indexOf(r) !== r.orig);
  const body = node.children.filter((c) => !c.props.inline && c.kind !== 'comment');
  const inp = 'field h-8 min-w-0 font-mono text-[12px] max-md:h-10 max-md:text-[16px]';
  return (
    <div className="pill mt-2 w-[min(460px,calc(100vw-24px))] p-0 text-[12.5px] max-md:mb-2 max-md:mt-0" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <button className="flex w-full items-center gap-2 px-3 py-2 text-start" onClick={toggle} aria-expanded={open}>
        <span className="sr-only">{t('بطاقة العنصر', 'Topic card')}: </span>
        <KindIcon kind={node.kind} size={15} dir={node.props.direction} />
        <span className="font-semibold">{t(...(KIND_NAME[node.kind as keyof typeof KIND_NAME] || [node.kind, node.kind]))}</span>
        {isFn && <span className="truncate font-mono text-muted">{node.name}({(node.props.params || []).map((p) => p.name).join(', ')})</span>}
        {isFn && node.kind !== 'constructor' && <span className="chip ms-auto shrink-0">{uses} {t('استدعاء', uses === 1 ? 'call' : 'calls')}</span>}
        {open ? <ChevronUp size={14} className={isFn && node.kind !== 'constructor' ? '' : 'ms-auto'} /> : <ChevronDown size={14} className={isFn && node.kind !== 'constructor' ? '' : 'ms-auto'} />}
      </button>
      {open && (
        <div ref={boxRef} className="mm-scroll max-h-[min(42vh,max(120px,calc(var(--mm-h,100vh)-250px)))] space-y-3 overflow-auto border-t border-line px-3 pb-3 pt-2.5" onKeyDown={key}>
          {isFn && <>
            {node.kind !== 'constructor' && (
              <label className="block"><span className="label">{t('الاسم', 'Name')}</span>
                <input className={`${inp} w-full`} value={name} onChange={(e) => setName(e.target.value)} aria-label={t('اسم الدالة', 'Function name')} />
              </label>
            )}
            <div>
              <span className="label">{t('المعاملات', 'Parameters')}</span>
              {rows.length === 0 && <p className="mb-1 text-muted">{t('لا توجد معاملات.', 'No parameters.')}</p>}
              <div className="space-y-1.5">
                {rows.map((r, i) => (
                  <div key={i} className="rounded-lg border border-line p-1.5">
                    <div className="flex flex-wrap items-center gap-1">
                      <input className={`${inp} w-0 min-w-[7.5rem] flex-[1.2]`} value={r.name} placeholder={t('الاسم', 'name')} onChange={(e) => setRow(i, { name: e.target.value })} aria-label={t('اسم المعامل', 'Parameter name')} />
                      {typed && <input className={`${inp} w-0 min-w-[5.5rem] flex-1`} value={r.type || ''} placeholder={t('النوع', 'type')} onChange={(e) => setRow(i, { type: e.target.value })} aria-label={`${t('نوع', 'Type of')} ${r.name}`} />}
                      {lang !== 'java' && <input className={`${inp} w-0 min-w-[5.5rem] flex-1`} value={r.default || ''} placeholder={t('افتراضي', 'default')} onChange={(e) => setRow(i, { default: e.target.value })} aria-label={`${t('القيمة الافتراضية لـ', 'Default of')} ${r.name}`} />}
                      <span className="ms-auto flex shrink-0">
                      <button className="icon-btn h-8 w-7 shrink-0" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t('أعلى', 'Move up')}><ArrowUp size={13} /></button>
                      <button className="icon-btn h-8 w-7 shrink-0" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label={t('أسفل', 'Move down')}><ArrowDown size={13} /></button>
                      <button className="icon-btn h-8 w-7 shrink-0 hover:text-danger" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={`${t('حذف', 'Remove')} ${r.name}`}><Trash2 size={13} /></button>
                      </span>
                    </div>
                    {r.orig === undefined && uses > 0 && node.kind !== 'constructor' && (
                      <label className="mt-1 flex items-center gap-1.5 text-[11.5px] text-muted">
                        <CornerDownRight size={12} className="shrink-0" />{t('القيمة في الاستدعاءات الحالية', 'Value in the existing calls')}
                        <input className={`${inp} h-7 w-0 flex-1`} value={r.callValue ?? ''} placeholder={r.default ? t('(تُستخدم القيمة الافتراضية)', '(the default is used)') : t('مطلوبة', 'needed')} onChange={(e) => setRow(i, { callValue: e.target.value })} aria-label={`${t('القيمة في الاستدعاءات لـ', 'Call value for')} ${r.name}`} />
                      </label>
                    )}
                  </div>
                ))}
              </div>
              <button className="tap-target mt-1.5 flex items-center gap-1.5 text-brand" onClick={() => setRows([...rows, { name: '', type: '', default: '' }])}><Plus size={14} />{t('إضافة معامل', 'Add parameter')}</button>
              {reordered && uses > 0 && <p className="mt-1 text-[11.5px] text-saffron">{t('تغيير الترتيب لا يعيد ترتيب المعطيات في الاستدعاءات.', 'Reordering does not reorder the arguments of existing calls.')}</p>}
            </div>
            {hasStatic && (
              <label className="flex items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={stat} onChange={(e) => setStat(e.target.checked)} />
                <span><span className="font-mono">static</span> <span className="text-muted">— {t('تُستدعى بدون كائن (مثل الدوال التي تستدعيها main)', 'called without an object (like the methods main() calls)')}</span></span>
              </label>
            )}
            {hasReturn && (
              <label className="block"><span className="label">{t('نوع القيمة المرجعة', 'Return type')}</span>
                <input className={`${inp} w-full`} value={ret} placeholder={lang === 'python' || lang === 'kotlin' ? t('(بدون)', '(none)') : 'void'} onChange={(e) => setRet(e.target.value)} aria-label={t('نوع القيمة المرجعة', 'Return type')} />
              </label>
            )}
            <div>
              <span className="label">{t('ما تفعله الدالة', 'What it does')} ({body.length})</span>
              <ul className="space-y-0.5">
                {body.slice(0, 8).map((c) => (
                  <li key={c.id}><button className="flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-start font-mono text-[12px] hover:bg-hover" onClick={() => useApp.getState().select(c.id)}><KindIcon kind={c.kind} size={12} dir={c.props.direction} /><span className="truncate">{c.label}</span></button></li>
                ))}
                {body.length > 8 && <li className="px-1.5 text-muted">+{body.length - 8}</li>}
              </ul>
              {onAddInside && <button className="tap-target mt-1 flex items-center gap-1.5 text-brand" onClick={onAddInside}><Plus size={14} />{t('إضافة كود داخلها', 'Add code inside')}</button>}
            </div>
          </>}
          {node.kind === 'rule' && <RuleUses selector={node.props.selector || node.name || ''} />}
          {!isFn && fieldsOf(node, lang).map((f) => (
            <label key={f.key} className="block"><span className="label">{t(...f.label)}</span>
              {f.key === 'text' && node.kind === 'statement'
                ? <textarea className="field min-h-[60px] w-full font-mono text-[12px] max-md:text-[16px]" value={vals[f.key] ?? ''} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} aria-label={t(...f.label)} />
                : <span className="flex items-center gap-1.5">
                    <input className={`${inp} w-full`} value={vals[f.key] ?? ''} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} aria-label={t(...f.label)} data-first={f.key === 'val' ? '' : undefined} />
                    {f.key === 'val' && /colou?r|background|border|fill|stroke|shadow/.test(vals.prop || '') && (
                      <input type="color" className="h-8 w-9 shrink-0 cursor-pointer rounded border border-line bg-transparent p-0.5" value={/^#[0-9a-f]{6}$/i.test((vals.val || '').trim()) ? vals.val.trim() : /^#[0-9a-f]{3}$/i.test((vals.val || '').trim()) ? '#' + vals.val.trim().slice(1).split('').map((c) => c + c).join('') : '#000000'}
                        onChange={(e) => setVals({ ...vals, val: e.target.value })} aria-label={t('اختيار لون', 'Pick a colour')} />
                    )}
                  </span>}
            </label>
          ))}
          {!isFn && onAddInside && ['if', 'elif', 'while', 'for', 'class', 'struct', 'interface', 'switch'].includes(node.kind) && <button className="tap-target flex items-center gap-1.5 text-brand" onClick={onAddInside}><Plus size={14} />{t('إضافة كود داخله', 'Add code inside')}</button>}
          {dirty && (
            <div className="flex justify-end gap-1.5">
              <button className="btn h-8" onClick={reset}>{t('تراجع', 'Reset')}</button>
              <button className="btn btn-primary h-8" onClick={save}><Check size={14} />{t('حفظ في الكود', design ? 'Save' : 'Save to code')}</button>
            </div>
          )}
          {!design && !dirty && <p className="text-[11.5px] text-muted">{t('عدّل هنا ثم احفظ: يتغير الكود الأصلي مباشرة (Ctrl+Z للتراجع).', 'Edit here, then save: the original code changes at once (Ctrl+Z to undo).')}</p>}
        </div>
      )}
    </div>
  );
}

/** CSS rule card: the elements of the project's pages that the rule styles. */
function RuleUses({ selector }: { selector: string }) {
  const t = useT();
  const files = useApp((s) => s.project?.files);
  const hits = useMemo(() => (files || []).filter((f) => f.lang === 'html').flatMap((f) => elementsMatching(f.content, selector).map((h) => ({ file: f.path, ...h }))), [files, selector]);
  return (
    <div>
      <span className="label">{t('يُطبّق على', 'Applies to')} ({hits.length})</span>
      {hits.length === 0 && <p className="text-muted">{t('لا يوجد عنصر في صفحات المشروع يطابق هذا المحدد.', 'No element in the project pages matches this selector.')}</p>}
      <ul className="space-y-1">
        {hits.slice(0, 10).map((h) => <li key={h.file + h.line} className="rounded-md bg-canvas px-2 py-1 font-mono text-[11.5px]"><span className="text-muted">{h.file}:{h.line}</span> {h.tag}</li>)}
      </ul>
    </div>
  );
}
