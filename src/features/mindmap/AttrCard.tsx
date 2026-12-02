import { useEffect, useState } from 'react';
import { ChevronDown, Plus, Trash2, Check } from 'lucide-react';
import { useApp, currentRoot } from '../../state/store';
import { useT } from '../../shared/i18n';
import { findNode, type CNode } from '../../core/types';
import { parseAttrs, serializeAttrs, type Attr } from '../../core/htmlAttrs';
import { setElementAttrs, performEdit, updateNode } from '../../state/actions';

const KEY = 'cm-attr-card-open';

/**
 * Information card of an HTML element topic: every attribute with its value, editable, plus new attributes
 * and the element's text. Changes are written into the code (code maps) or the map (idea maps).
 */
export function AttrCard({ refId }: { refId: string }) {
  const t = useT();
  const node = useApp((s) => { const r = currentRoot(s); return r ? findNode(r, refId) : null; }) as CNode | null;
  const design = useApp((s) => s.project?.mode === 'design');
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } });
  const [rows, setRows] = useState<Attr[]>([]);
  const [text, setText] = useState('');
  const sig = `${refId}|${node?.props.attrs || ''}|${node?.props.content ?? node?.props.text ?? ''}`;
  useEffect(() => { setRows(parseAttrs(node?.props.attrs)); setText(node?.props.content ?? node?.props.text ?? ''); }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!node || node.kind !== 'element') return null;
  const tag = node.props.tag || node.name || 'element';
  const hasKids = node.children.some((c) => c.kind === 'element');
  const raw = /^(script|style)$/i.test(tag);
  const VOID = /^(meta|link|img|br|hr|input|source|area|base|col|embed|param|track|wbr)$/i.test(tag);
  const original = serializeAttrs(parseAttrs(node.props.attrs));
  const current = serializeAttrs(rows);
  const origText = node.props.content ?? node.props.text ?? '';
  const dirty = current !== original || (!hasKids && !VOID && !raw && text !== origText);
  const toggle = () => { setOpen(!open); try { localStorage.setItem(KEY, open ? '0' : '1'); } catch { /* storage unavailable */ } };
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
    <div className="pill mt-2 w-[min(420px,calc(100vw-24px))] p-0 text-[12.5px] max-md:mb-2 max-md:mt-0" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <button className="flex w-full items-center gap-2 px-3 py-2 text-start" onClick={toggle} aria-expanded={open}>
        <span className="font-mono font-semibold text-brand">&lt;{tag}&gt;</span>
        <span className="text-muted">{t('السمات', 'Attributes')} ({rows.filter((r) => r.name.trim()).length})</span>
        <ChevronDown size={14} className={`ms-auto transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="mm-scroll max-h-[38vh] overflow-auto border-t border-line px-3 pb-3 pt-2">
          {rows.length === 0 && <p className="mb-2 text-muted">{t('لا توجد سمات بعد.', 'No attributes yet.')}</p>}
          <div className="space-y-1.5">
            {rows.map((r, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <input className="field h-8 w-[38%] font-mono text-[12px] max-md:text-[16px]" value={r.name} onChange={(e) => set(i, { name: e.target.value })} onKeyDown={key} aria-label={t('اسم السمة', 'Attribute name')} placeholder="name" />
                <span className="text-muted">=</span>
                <input className="field h-8 min-w-0 flex-1 font-mono text-[12px] max-md:text-[16px]" value={r.value ?? ''} onChange={(e) => set(i, { value: e.target.value })} onKeyDown={key} aria-label={`${t('قيمة', 'Value of')} ${r.name}`} placeholder={t('(بلا قيمة)', '(no value)')} />
                <button className="icon-btn h-8 w-8 hover:text-danger" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={`${t('حذف', 'Remove')} ${r.name}`}><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
          <button className="mt-2 flex items-center gap-1.5 text-brand" onClick={() => setRows([...rows, { name: '', value: '' }])}><Plus size={14} />{t('إضافة سمة', 'Add attribute')}</button>
          {!hasKids && !VOID && !raw && (
            <label className="mt-3 block">
              <span className="mb-1 block text-muted">{t('النص', 'Text')}</span>
              <textarea className="field min-h-[34px] w-full py-1.5 text-[12.5px] max-md:text-[16px]" rows={text.includes('\n') ? 3 : 1} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.stopPropagation()} aria-label={t('نص العنصر', 'Element text')} />
            </label>
          )}
          {raw && <pre className="mono mt-3 max-h-32 overflow-auto rounded-lg bg-canvas p-2 text-[11.5px]">{node.props.content || ''}</pre>}
          {dirty && (
            <div className="mt-3 flex justify-end gap-1.5">
              <button className="btn h-8" onClick={() => { setRows(parseAttrs(node.props.attrs)); setText(origText); }}>{t('تراجع', 'Reset')}</button>
              <button className="btn btn-primary h-8" onClick={save}><Check size={14} />{t('حفظ', 'Save')}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
