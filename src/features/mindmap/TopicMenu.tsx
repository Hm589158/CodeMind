import { useLayoutEffect, useRef, useState } from 'react';
import { Plus, CornerDownRight, Pencil, FoldVertical, UnfoldVertical, Spline, Sparkles, SlidersHorizontal, Copy, CopyPlus, Trash2, Shapes, ChevronLeft } from 'lucide-react';
import { useApp } from '../../state/store';
import { useT } from '../../shared/i18n';
import { addChild, copyNodes, deleteNodes, duplicateNode, toggleCollapse } from '../../state/actions';
import { KIND_NAME, KindIcon, PALETTE } from '../../shared/kinds';
import { BRANCH_COLORS } from './theme';
import type { MapNode } from './layout';

interface Props {
  n: MapNode; x: number; y: number; sheet: boolean; design: boolean; isRoot: boolean; onClose: () => void;
  onAddChild: () => void; onAddSibling: () => void; onEdit: () => void; onConnect: () => void;
  onInspect?: (tab?: 'format' | 'details' | 'explain' | 'ai') => void;
}

/** Actions for one topic: opened by right-click (mouse) or long-press (touch). A bottom sheet on phones. */
export function TopicMenu({ n, x, y, sheet, design, isRoot, onClose, onAddChild, onAddSibling, onEdit, onConnect, onInspect }: Props) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [insert, setInsert] = useState(false);
  // a long-press is followed by a synthetic click on some browsers: ignore it so the sheet stays open
  const opened = useRef(Date.now());
  const dismiss = () => { if (Date.now() - opened.current > 450) onClose(); };
  useLayoutEffect(() => {
    if (sheet) return;
    const el = ref.current, host = el?.parentElement; if (!el || !host) return;
    setPos({ left: Math.max(8, Math.min(x, host.clientWidth - el.offsetWidth - 8)), top: Math.max(8, Math.min(y, host.clientHeight - el.offsetHeight - 8)) });
  }, [x, y, sheet, insert]);
  const run = (f: () => void) => () => { onClose(); f(); };
  const hasKids = n.children.length > 0 || n.hidden > 0;
  const Item = ({ icon: I, label, on, danger }: { icon: typeof Plus; label: string; on: () => void; danger?: boolean }) => (
    <button role="menuitem" className={`menu-item ${danger ? 'text-danger' : ''}`} onClick={on}><I size={18} />{label}</button>
  );
  const body = insert ? (
    <>
      <button className="menu-item font-medium" onClick={() => setInsert(false)}><ChevronLeft size={18} className="rtl:rotate-180" />{t('إدراج عنصر برمجي', 'Insert code element')}</button>
      <div className="mm-scroll grid max-h-[50vh] grid-cols-2 gap-0.5 overflow-auto">
        {PALETTE.map((k) => <button key={k} className="menu-item text-[13px]" onClick={run(() => addChild(n.ref, k))}><KindIcon kind={k} />{t(...(KIND_NAME[k] || [k, k]))}</button>)}
      </div>
    </>
  ) : (
    <>
      <div className="flex items-center gap-1.5 px-2.5 pb-1.5 pt-1">
        {BRANCH_COLORS.map((c) => <button key={c} className="h-7 w-7 rounded-full" style={{ background: c, boxShadow: n.ui?.color === c ? '0 0 0 2px var(--surface), 0 0 0 4px var(--text)' : undefined }} aria-label={c} onClick={run(() => useApp.getState().setStyle(n.ref, { color: c }))} />)}
      </div>
      <div className="my-1 border-t border-line" />
      {design && <Item icon={Plus} label={t('فكرة فرعية', 'Add subtopic')} on={run(onAddChild)} />}
      {design && !isRoot && <Item icon={CornerDownRight} label={t('فكرة شقيقة', 'Add sibling topic')} on={run(onAddSibling)} />}
      <Item icon={Shapes} label={t('إدراج عنصر برمجي…', 'Insert code element…')} on={() => setInsert(true)} />
      <Item icon={Pencil} label={t('تحرير النص', 'Edit text')} on={run(onEdit)} />
      {hasKids && !isRoot && <Item icon={n.collapsed ? UnfoldVertical : FoldVertical} label={n.collapsed ? t('فتح الفرع', 'Unfold branch') : t('طي الفرع', 'Fold branch')} on={run(() => toggleCollapse(n.ref))} />}
      <Item icon={Spline} label={t('ربط بفكرة أخرى', 'Connect to another topic')} on={run(onConnect)} />
      <div className="my-1 border-t border-line" />
      <Item icon={Sparkles} label={t('اشرح', 'Explain')} on={run(() => onInspect?.('explain'))} />
      <Item icon={SlidersHorizontal} label={t('التفاصيل', 'Details')} on={run(() => onInspect?.('details'))} />
      <Item icon={Copy} label={t('نسخ', 'Copy')} on={run(() => copyNodes([n.ref]))} />
      {!isRoot && <Item icon={CopyPlus} label={t('تكرار', 'Duplicate')} on={run(() => duplicateNode(n.ref))} />}
      {!isRoot && <Item icon={Trash2} label={t('حذف', 'Delete')} on={run(() => deleteNodes([n.ref]))} danger />}
    </>
  );
  if (sheet) {
    return (
      <div className="mm-ui absolute inset-0 z-40 flex flex-col justify-end bg-black/25" onClick={dismiss} onContextMenu={(e) => e.preventDefault()}>
        <div className="sheet slide-up max-h-[80%] overflow-auto" role="menu" aria-label={n.label} onClick={(e) => e.stopPropagation()}>
          <div className="mx-auto mb-1 mt-1 h-1.5 w-10 rounded-full bg-line" aria-hidden />
          <div className="truncate px-3 pb-1 pt-1.5 text-[14px] font-semibold" style={{ borderInlineStart: `3px solid ${n.color}` }} dir="auto">{n.label}</div>
          {body}
        </div>
      </div>
    );
  }
  return (
    <div ref={ref} className="mm-ui menu z-40 w-[240px] slide-in" style={pos} role="menu" aria-label={n.label} onContextMenu={(e) => e.preventDefault()}>
      {body}
    </div>
  );
}
