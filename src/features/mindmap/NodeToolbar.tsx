import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal, Plus, CornerDownRight, Palette, Smile, StickyNote, Spline, Trash2, Sparkles, SlidersHorizontal, Pencil, Shapes, X } from 'lucide-react';
import { useApp } from '../../state/store';
import { useT } from '../../shared/i18n';
import { addChild, addAfter, deleteNodes, htmlTextTag } from '../../state/actions';
import { nodeFromLabel } from '../../core/formats';
import { langFromFilename } from '../../core/languages';
import { KIND_NAME, KindIcon, PALETTE } from '../../shared/kinds';
import type { Kind, UIProps } from '../../core/types';
import { BRANCH_COLORS } from './theme';
import { AttrCard } from './AttrCard';
import { CodeCard, hasCodeCard } from './CodeCard';
import type { MapNode } from './layout';

const EMOJIS = ['⭐', '✅', '❗', '❓', '💡', '🔥', '🚀', '🎯', '📌', '⚠️', '🐞', '🔒', '📦', '🧪', '⏱️', '❤️'];
const SHAPES: [UIProps['shape'] | undefined, string, string][] = [[undefined, 'تلقائي', 'Auto'], ['rounded', 'مستدير', 'Rounded'], ['rect', 'مستطيل', 'Rectangle'], ['pill', 'كبسولة', 'Pill']];

interface Props {
  n: MapNode; design: boolean; isRoot: boolean;
  onAddChild: () => void; onAddSibling: () => void; onEdit: () => void; onConnect: () => void;
  /** changes each time the insert box should open (Tab = child, Enter = sibling in a code map) */
  insertSignal?: { n: number; mode: 'child' | 'sibling'; seed?: string };
  onInspect?: (tab?: 'format' | 'details' | 'explain' | 'ai') => void;
  /** Phones: show only the essential actions; the rest live in the actions menu. */
  compact?: boolean; onMore?: () => void;
}

/** Ready-made elements offered in the add panel of HTML and CSS files. */
const HTML_PICKS: [string, string, string][] = [
  ['فقرة', 'Paragraph', '<p>Text</p>'], ['عنوان', 'Heading', '<h2>Title</h2>'], ['رابط', 'Link', '<a href="#">Link</a>'],
  ['صورة', 'Image', '<img src="image.jpg" alt="">'], ['زر', 'Button', '<button type="button">Button</button>'], ['قائمة', 'List', '<ul></ul>'],
  ['عنصر قائمة', 'List item', '<li>Item</li>'], ['قسم', 'Section', '<section></section>'], ['حاوية', 'Container', '<div></div>'],
  ['نموذج', 'Form', '<form></form>'], ['حقل إدخال', 'Input', '<input type="text" name="name">'], ['تسمية', 'Label', '<label for="name">Name</label>'],
];
const CSS_PICKS: [string, string, string][] = [
  ['قاعدة جديدة', 'New rule', '.new-class'], ['اللون', 'Colour', 'color: #1f2937'], ['الخلفية', 'Background', 'background: #ffffff'],
  ['حجم الخط', 'Font size', 'font-size: 1rem'], ['الحشو', 'Padding', 'padding: 1rem'], ['الهامش', 'Margin', 'margin: 0 auto'],
  ['زوايا مستديرة', 'Rounded corners', 'border-radius: 8px'], ['صف مرن', 'Flex row', 'display: flex'], ['تباعد', 'Gap', 'gap: 1rem'],
];

/** Floating contextual toolbar shown above the selected topic. */
export function NodeToolbar({ n, design, isRoot, onAddChild, onAddSibling, onEdit, onConnect, onInspect, compact, onMore, insertSignal }: Props) {
  const t = useT();
  const [pop, setPop] = useState<'color' | 'emoji' | 'note' | 'insert' | null>(null);
  const [note, setNote] = useState(n.ui?.note || '');
  // a new topic closes the popovers — but text being typed in the add box survives a re-analysis of the code
  const typedRef = useRef('');
  useEffect(() => { setPop((p) => (p === 'insert' && typedRef.current ? p : null)); setNote(n.ui?.note || ''); }, [n.ref]); // eslint-disable-line react-hooks/exhaustive-deps
  const [mode, setMode] = useState<'child' | 'sibling'>('child');
  const popRef = useRef(pop); popRef.current = pop;
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!insertSignal?.n) return;
    const seed = insertSignal.seed;
    // keys typed on the map before the box has focus are appended, so nothing typed is lost
    if (seed) setTyped(seed); else if (popRef.current !== 'insert') setTyped('');
    setMode(insertSignal.mode); setPop('insert');
    requestAnimationFrame(() => { const el = inputRef.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
  }, [insertSignal]);
  const [typed, setTyped] = useState('');
  typedRef.current = typed;
  const lang = useApp((s) => langFromFilename(s.project?.activeFile || '')?.id);
  const example = lang === 'html' ? '<p>Hello</p>' : lang === 'css' ? 'color: teal' : lang === 'python' ? 'print(total)' : 'if x > 0';
  const insertTyped = () => {
    const v = typed.trim(); if (!v) return;
    const node = nodeFromLabel(v);
    const extra = { name: node.name, props: node.props, children: node.children };
    if (mode === 'sibling' && !isRoot) addAfter(n.ref, node.kind, extra); else addChild(n.ref, node.kind, extra);
    setTyped(''); setPop(null); setMode('child');
  };
  const detected = typed.trim() ? nodeFromLabel(typed.trim()).kind : null;
  const insertPanel = (
            <div className={`mm-scroll grid grid-cols-2 gap-0.5 overflow-auto ${compact ? 'max-h-[38vh] w-full' : 'max-h-[46vh] w-[300px]'}`}>
              {!design && (
                <form className="col-span-2 mb-1" onSubmit={(e) => { e.preventDefault(); insertTyped(); }}>
                  <input
                    ref={inputRef} autoFocus className="field h-9 w-full font-mono text-[12.5px] max-md:h-11 max-md:text-[16px]" value={typed} onChange={(e) => setTyped(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setPop(null); } }}
                    placeholder={`${t('اكتب كودًا أو نصًا، مثل', 'Type code or text, e.g.')} ${example}`} aria-label={t('العنصر الجديد', 'New element')}
                  />
                  <span className="mt-1 flex items-center gap-1.5 px-1 text-[11.5px] text-muted">
                    {detected
                      ? <><span>{t('سيصبح:', 'Becomes:')}</span><KindIcon kind={detected} /><b className="text-text">{detected === 'note' ? (lang === 'html' ? (() => { const tg = htmlTextTag(n.ref, mode); return tg === 'p' ? t('فقرة <p>', 'a paragraph <p>') : t(`عنصر <${tg}>`, `an item <${tg}>`); })() : t('تعليق', 'a comment')) : t(...(KIND_NAME[detected] || [detected, detected]))}</b><span className="ms-auto">{mode === 'sibling' ? t('بعد هذا العنصر', 'after this one') : t('داخل هذا العنصر', 'inside / after this one')}</span></>
                      : t('Enter للإضافة — أو اختر نوعًا:', 'Enter to add — or pick a kind:')}
                  </span>
                </form>
              )}
              {!design && (lang === 'html' || lang === 'css') && (lang === 'html' ? HTML_PICKS : CSS_PICKS).map(([ar, en, snip]) => (
                <button key={en} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-start text-[12.5px] hover:bg-hover" title={snip}
                  onClick={() => { const nd = nodeFromLabel(snip); const ex = { name: nd.name, props: nd.props, children: nd.children }; if (mode === 'sibling' && !isRoot) addAfter(n.ref, nd.kind, ex); else addChild(n.ref, nd.kind, ex); setPop(null); }}>
                  <span className="w-[1.6rem] shrink-0 font-mono text-[11px] text-brand">{snip.match(/^<(\w+)/)?.[1] || (snip.startsWith('.') ? '{ }' : ':')}</span>{t(ar, en)}
                </button>
              ))}
              {(design || (lang !== 'html' && lang !== 'css')) && PALETTE.map((kind: Kind) => (
                <button key={kind} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-start text-[12.5px] hover:bg-hover" onClick={() => { if (mode === 'sibling' && !isRoot && !design) addAfter(n.ref, kind); else addChild(n.ref, kind); setPop(null); }}>
                  <KindIcon kind={kind} />{t(...(KIND_NAME[kind] || [kind, kind]))}
                </button>
              ))}
            </div>
  );
  const style = (ui: UIProps) => useApp.getState().setStyle(n.ref, ui);
  const Btn = ({ icon: I, label, on, active, danger }: { icon: typeof Plus; label: string; on: () => void; active?: boolean; danger?: boolean }) => (
    <button className={`icon-btn ${active ? 'bg-brand-soft text-brand' : ''} ${danger ? 'hover:text-danger' : ''}`} title={label} aria-label={label} onClick={on}><I size={16} /></button>
  );
  return (
    <div
      className="mm-ui mm-toolbar no-print absolute left-1/2 top-3 z-20 flex max-w-[calc(100%-24px)] -translate-x-1/2 flex-col items-center max-md:bottom-16 max-md:top-auto max-md:flex-col-reverse md:@max-[820px]:top-[58px]"
      onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
    >
      <div className="pill mm-scroll flex max-w-full items-center gap-0.5 overflow-x-auto p-1">
        <span className="hidden max-w-[160px] truncate px-2 text-[12.5px] font-medium lg:inline" style={{ borderInlineStart: `3px solid ${n.color}` }} dir="auto">{n.label}</span>
        <span className="mx-0.5 hidden h-5 w-px bg-line lg:inline-block" />
        {design ? <Btn icon={Plus} label={`${t('فكرة فرعية', 'Subtopic')} (Tab)`} on={onAddChild} /> : <Btn icon={Plus} label={`${t('إضافة كود', 'Add code')} (Tab)`} on={() => { setMode('child'); setPop(pop === 'insert' ? null : 'insert'); }} active={pop === 'insert'} />}
        {design && !isRoot && <Btn icon={CornerDownRight} label={`${t('فكرة شقيقة', 'Sibling topic')} (Enter)`} on={onAddSibling} />}
        {design && !compact && <Btn icon={Shapes} label={t('إدراج عنصر برمجي', 'Insert code element')} on={() => setPop(pop === 'insert' ? null : 'insert')} active={pop === 'insert'} />}
        <Btn icon={Pencil} label={`${t('تحرير النص', 'Edit text')} (F2)`} on={onEdit} />
        <span className="mx-0.5 h-5 w-px bg-line" />
        <Btn icon={Palette} label={t('اللون', 'Colour')} on={() => setPop(pop === 'color' ? null : 'color')} active={pop === 'color'} />
        {!compact && <Btn icon={Smile} label={t('أيقونة', 'Icon')} on={() => setPop(pop === 'emoji' ? null : 'emoji')} active={pop === 'emoji'} />}
        <Btn icon={StickyNote} label={t('ملاحظة', 'Note')} on={() => setPop(pop === 'note' ? null : 'note')} active={pop === 'note' || !!n.ui?.note} />
        {!compact && <>
          <Btn icon={Spline} label={t('ربط بفكرة أخرى', 'Connect to another topic')} on={onConnect} />
          <span className="mx-0.5 h-5 w-px bg-line" />
          <Btn icon={Sparkles} label={t('اشرح', 'Explain')} on={() => onInspect?.('explain')} />
          <Btn icon={SlidersHorizontal} label={t('التفاصيل', 'Details')} on={() => onInspect?.('details')} />
        </>}
        {!isRoot && <Btn icon={Trash2} label={`${t('حذف', 'Delete')} (Del)`} on={() => deleteNodes([n.ref])} danger />}
        {compact && onMore && <Btn icon={MoreHorizontal} label={t('المزيد', 'More')} on={onMore} />}
      </div>

      {n.kind === 'element' && !pop && <AttrCard refId={n.ref} />}
      {hasCodeCard(n.kind) && !pop && !isRoot && <CodeCard refId={n.ref} onAddInside={design ? onAddChild : () => { setMode('child'); setTyped(''); setPop('insert'); }} />}
      {pop === 'insert' && compact && !design && createPortal(
        // phones: a panel under the header, outside the map (never under the on-screen keyboard or off-screen)
        <div className="pill slide-in fixed inset-x-3 top-[calc(66px+env(safe-area-inset-top))] z-[60] p-2" onPointerDown={(e) => e.stopPropagation()}>
          <div className="mb-1 flex items-center justify-between px-1 text-[12.5px] font-semibold">
            <span>{mode === 'sibling' ? t('إضافة بعد', 'Add after') : t('إضافة إلى', 'Add to')} <span className="rounded px-1" style={{ boxShadow: `inset 0 -2px 0 ${n.color}` }}>{n.label}</span></span>
            <button className="icon-btn h-8 w-8" onClick={() => setPop(null)} aria-label={t('إغلاق', 'Close')}><X size={15} /></button>
          </div>
          {insertPanel}
        </div>,
        document.body,
      )}
      {pop && !(pop === 'insert' && compact && !design) && (
        <div className={pop === 'insert' && compact
          // phones: under the header, where the on-screen keyboard never covers it
          ? 'pill fixed inset-x-3 top-[112px] z-30 p-2'
          : 'pill absolute left-1/2 top-full mt-2 w-max max-w-[320px] -translate-x-1/2 p-2 max-md:bottom-full max-md:top-auto max-md:mb-2 max-md:mt-0'}>
          {pop === 'color' && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {BRANCH_COLORS.map((c) => <button key={c} className="h-6 w-6 rounded-full ring-offset-2 ring-offset-[var(--surface)]" style={{ background: c, boxShadow: n.ui?.color === c ? '0 0 0 2px var(--text)' : undefined }} onClick={() => style({ color: c })} aria-label={c} />)}
                <button className="chip" onClick={() => style({ color: undefined })}>{t('تلقائي', 'Auto')}</button>
              </div>
              {!isRoot && (
                <div className="flex flex-wrap gap-1">
                  {SHAPES.map(([sh, ar, en]) => <button key={en} className={`chip ${n.ui?.shape === sh ? 'border-brand text-brand' : ''}`} onClick={() => style({ shape: sh })}>{t(ar, en)}</button>)}
                </div>
              )}
            </div>
          )}
          {pop === 'emoji' && (
            <div className="grid grid-cols-8 gap-0.5">
              {EMOJIS.map((e) => <button key={e} className="h-8 w-8 rounded-md text-[17px] hover:bg-hover" onClick={() => style({ icon: e })}>{e}</button>)}
              <button className="col-span-8 mt-1 text-[12px] text-muted hover:text-text" onClick={() => style({ icon: undefined })}>{t('إزالة الأيقونة', 'Remove icon')}</button>
            </div>
          )}
          {pop === 'note' && (
            <div className="w-[280px] space-y-1.5">
              <textarea autoFocus className="field min-h-[90px]" dir="auto" value={note} placeholder={t('اكتب ملاحظة على هذه الفكرة…', 'Write a note on this topic…')} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
              <div className="flex justify-end gap-1.5">
                <button className="btn btn-ghost" onClick={() => setPop(null)}>{t('إلغاء', 'Cancel')}</button>
                <button className="btn btn-primary" onClick={() => { style({ note: note.trim() || undefined }); setPop(null); }}>{t('حفظ', 'Save')}</button>
              </div>
            </div>
          )}
          {pop === 'insert' && !(compact && !design) && insertPanel}
        </div>
      )}
    </div>
  );
}
