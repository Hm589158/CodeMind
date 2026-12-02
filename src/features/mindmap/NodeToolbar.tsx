import { useEffect, useState } from 'react';
import { MoreHorizontal, Plus, CornerDownRight, Palette, Smile, StickyNote, Spline, Trash2, Sparkles, SlidersHorizontal, Pencil, Shapes } from 'lucide-react';
import { useApp } from '../../state/store';
import { useT } from '../../shared/i18n';
import { addChild, deleteNodes } from '../../state/actions';
import { nodeFromLabel } from '../../core/formats';
import { langFromFilename } from '../../core/languages';
import { KIND_NAME, KindIcon, PALETTE } from '../../shared/kinds';
import type { Kind, UIProps } from '../../core/types';
import { BRANCH_COLORS } from './theme';
import type { MapNode } from './layout';

const EMOJIS = ['⭐', '✅', '❗', '❓', '💡', '🔥', '🚀', '🎯', '📌', '⚠️', '🐞', '🔒', '📦', '🧪', '⏱️', '❤️'];
const SHAPES: [UIProps['shape'] | undefined, string, string][] = [[undefined, 'تلقائي', 'Auto'], ['rounded', 'مستدير', 'Rounded'], ['rect', 'مستطيل', 'Rectangle'], ['pill', 'كبسولة', 'Pill']];

interface Props {
  n: MapNode; design: boolean; isRoot: boolean;
  onAddChild: () => void; onAddSibling: () => void; onEdit: () => void; onConnect: () => void;
  /** changes each time the insert box should open (Tab in a code map) */
  insertSignal?: number;
  onInspect?: (tab?: 'format' | 'details' | 'explain' | 'ai') => void;
  /** Phones: show only the essential actions; the rest live in the actions menu. */
  compact?: boolean; onMore?: () => void;
}

/** Floating contextual toolbar shown above the selected topic. */
export function NodeToolbar({ n, design, isRoot, onAddChild, onAddSibling, onEdit, onConnect, onInspect, compact, onMore, insertSignal }: Props) {
  const t = useT();
  const [pop, setPop] = useState<'color' | 'emoji' | 'note' | 'insert' | null>(null);
  const [note, setNote] = useState(n.ui?.note || '');
  useEffect(() => { setPop(null); setNote(n.ui?.note || ''); }, [n.ref]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (insertSignal) setPop('insert'); }, [insertSignal]);
  const [typed, setTyped] = useState('');
  const lang = useApp((s) => langFromFilename(s.project?.activeFile || '')?.id);
  const example = lang === 'html' ? '<p>Hello</p>' : lang === 'css' ? 'color: teal' : lang === 'python' ? 'print(total)' : 'if x > 0';
  const insertTyped = () => {
    const v = typed.trim(); if (!v) return;
    const node = nodeFromLabel(v);
    addChild(n.ref, node.kind, { name: node.name, props: node.props, children: node.children });
    setTyped(''); setPop(null);
  };
  const style = (ui: UIProps) => useApp.getState().setStyle(n.ref, ui);
  const Btn = ({ icon: I, label, on, active, danger }: { icon: typeof Plus; label: string; on: () => void; active?: boolean; danger?: boolean }) => (
    <button className={`icon-btn ${active ? 'bg-brand-soft text-brand' : ''} ${danger ? 'hover:text-danger' : ''}`} title={label} aria-label={label} onClick={on}><I size={16} /></button>
  );
  return (
    <div
      className="mm-ui mm-toolbar no-print absolute left-1/2 top-3 z-20 max-w-[calc(100%-24px)] -translate-x-1/2 max-md:bottom-16 max-md:top-auto md:@max-[820px]:top-[58px]"
      onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
    >
      <div className="pill mm-scroll flex items-center gap-0.5 overflow-x-auto p-1">
        <span className="hidden max-w-[160px] truncate px-2 text-[12.5px] font-medium lg:inline" style={{ color: n.color }} dir="auto">{n.label}</span>
        <span className="mx-0.5 hidden h-5 w-px bg-line lg:inline-block" />
        {design ? <Btn icon={Plus} label={`${t('فكرة فرعية', 'Subtopic')} (Tab)`} on={onAddChild} /> : <Btn icon={Plus} label={t('إضافة عنصر', 'Add element')} on={() => setPop(pop === 'insert' ? null : 'insert')} active={pop === 'insert'} />}
        {design && !isRoot && <Btn icon={CornerDownRight} label={`${t('فكرة شقيقة', 'Sibling topic')} (Enter)`} on={onAddSibling} />}
        {design && !compact && <Btn icon={Shapes} label={t('إدراج عنصر برمجي', 'Insert code element')} on={() => setPop(pop === 'insert' ? null : 'insert')} active={pop === 'insert'} />}
        <Btn icon={Pencil} label={`${t('تحرير النص', 'Edit text')} (F2)`} on={onEdit} />
        <span className="mx-0.5 h-5 w-px bg-line" />
        <Btn icon={Palette} label={t('اللون', 'Colour')} on={() => setPop(pop === 'color' ? null : 'color')} active={pop === 'color'} />
        <Btn icon={Smile} label={t('أيقونة', 'Icon')} on={() => setPop(pop === 'emoji' ? null : 'emoji')} active={pop === 'emoji'} />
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

      {pop && (
        <div className="pill absolute left-1/2 top-full mt-2 w-max max-w-[320px] -translate-x-1/2 p-2">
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
          {pop === 'insert' && (
            <div className="mm-scroll grid max-h-[46vh] w-[300px] grid-cols-2 gap-0.5 overflow-auto">
              {!design && (
                <form className="col-span-2 mb-1" onSubmit={(e) => { e.preventDefault(); insertTyped(); }}>
                  <input
                    autoFocus className="input h-9 w-full font-mono text-[12.5px]" value={typed} onChange={(e) => setTyped(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setPop(null); } }}
                    placeholder={`${t('اكتب العنصر الجديد، مثل', 'Type the new element, e.g.')} ${example}`} aria-label={t('العنصر الجديد', 'New element')}
                  />
                  <span className="mt-1 block px-1 text-[11.5px] text-muted">{t('Enter للإضافة — أو اختر نوعًا:', 'Enter to add — or pick a kind:')}</span>
                </form>
              )}
              {PALETTE.map((kind: Kind) => (
                <button key={kind} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-start text-[12.5px] hover:bg-hover" onClick={() => { addChild(n.ref, kind); setPop(null); }}>
                  <KindIcon kind={kind} />{t(...(KIND_NAME[kind] || [kind, kind]))}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
