import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useApp, currentRoot } from '../../state/store';
import { useT } from '../../shared/i18n';
import { KindIcon } from '../../shared/kinds';
import { commitLabel } from '../../state/actions';
import { labelOf } from '../../core/labels';
import type { CNode } from '../../core/types';

const shown = (n: CNode) => !n.props.inline && n.kind !== 'comment';

/** Outline view of the map (like Mindomo's outline): an editable, foldable list of topics. */
export function Outline() {
  const t = useT();
  const s = useApp();
  const root = currentRoot(s);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [edit, setEdit] = useState<string | null>(null);
  const seeded = useRef('');
  useEffect(() => {
    if (!root || seeded.current === root.id) return;
    seeded.current = root.id;
    const o = new Set<string>([root.id]);
    root.children.forEach((c) => o.add(c.id));
    setOpen(o);
  }, [root]);
  // reveal the selected topic
  const path = useMemo(() => {
    const out: string[] = [];
    const rec = (n: CNode, trail: string[]): boolean => { if (n.id === s.selected) { out.push(...trail); return true; } return n.children.some((c) => rec(c, [...trail, n.id])); };
    if (root && s.selected) rec(root, []);
    return out;
  }, [root, s.selected]);
  useEffect(() => { if (path.length) setOpen((o) => { const n = new Set(o); path.forEach((p) => n.add(p)); return n; }); }, [path]);
  useEffect(() => { document.querySelector(`[data-outline="${CSS.escape(s.selected || '')}"]`)?.scrollIntoView({ block: 'nearest' }); }, [s.selected]);

  if (!root) return <p className="p-4 text-[13px] text-muted">{t('لا توجد خريطة بعد.', 'No map yet.')}</p>;

  const row = (n: CNode, depth: number): React.ReactNode => {
    const kids = n.children.filter(shown);
    const isOpen = open.has(n.id);
    const sel = s.selected === n.id;
    return (
      <li key={n.id}>
        <div
          data-outline={n.id}
          className={`group flex cursor-pointer items-center gap-1 rounded-lg py-1 pe-2 text-[13px] ${sel ? 'bg-brand-soft text-text' : 'hover:bg-hover'}`}
          style={{ paddingInlineStart: 4 + depth * 14 }}
          onClick={() => s.select(n.id)} onDoubleClick={() => setEdit(n.id)}
        >
          <button className={`flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted pointer-coarse:h-8 pointer-coarse:w-8 ${kids.length ? '' : 'invisible'}`}
            onClick={(e) => { e.stopPropagation(); setOpen((o) => { const x = new Set(o); x.has(n.id) ? x.delete(n.id) : x.add(n.id); return x; }); }} aria-label={isOpen ? 'collapse' : 'expand'}>
            <ChevronDown size={14} className={`transition-transform ${isOpen ? '' : 'ltr:-rotate-90 rtl:rotate-90'}`} />
          </button>
          {depth > 0 && <span className="shrink-0"><KindIcon kind={n.kind} size={14} dir={n.props.direction} /></span>}
          {edit === n.id ? (
            <input autoFocus className="field h-7" defaultValue={n.label || labelOf(n)} dir="auto"
              onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { commitLabel(n.id, e.currentTarget.value); setEdit(null); } if (e.key === 'Escape') setEdit(null); }}
              onBlur={(e) => { commitLabel(n.id, e.currentTarget.value); setEdit(null); }} onClick={(e) => e.stopPropagation()} />
          ) : (
            <span className={`truncate ${depth === 0 ? 'font-semibold' : depth === 1 ? 'font-medium' : ''} ${n.kind !== 'note' && n.kind !== 'program' && n.kind !== 'file' ? 'mono text-[12.5px]' : ''}`} dir="auto">{n.label || labelOf(n)}</span>
          )}
          {kids.length > 0 && !isOpen && <span className="ms-auto text-[11px] text-muted">{kids.length}</span>}
        </div>
        {isOpen && kids.length > 0 && <ul>{kids.map((c) => row(c, depth + 1))}</ul>}
      </li>
    );
  };
  return <ul className="p-2">{row(root, 0)}</ul>;
}
