import { useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal, Plus, Palette, Smile, StickyNote, Spline, Trash2, Sparkles, SlidersHorizontal, Pencil, Shapes, X, ChevronDown, Check } from 'lucide-react';
import { useApp, currentRoot, topicLang } from '../../state/store';
import { useT } from '../../shared/i18n';
import { addChild, addAfter, deleteNodes, htmlTextTag, insertPlace, freshAdd } from '../../state/actions';
import { nodeFromLabel } from '../../core/formats';
import { langFromFilename } from '../../core/languages';
import { KIND_NAME, KindIcon } from '../../shared/kinds';
import { addOptions, cssPicks, htmlPicks, type Pick } from '../../core/addOptions';
import { walk, findNode, type CNode, type Kind, type UIProps } from '../../core/types';
import { parseAttrs } from '../../core/htmlAttrs';
import { BRANCH_COLORS } from './theme';
import { AttrCard } from './AttrCard';
import { ChildIcon, SiblingIcon } from './AddIcons';
import { CodeCard, hasCodeCard } from './CodeCard';
import type { MapNode } from './layout';

const EMOJIS = ['⭐', '✅', '❗', '❓', '💡', '🔥', '🚀', '🎯', '📌', '⚠️', '🐞', '🔒', '📦', '🧪', '⏱️', '❤️'];
const SHAPES: [UIProps['shape'] | undefined, string, string][] = [[undefined, 'تلقائي', 'Auto'], ['rounded', 'مستدير', 'Rounded'], ['rect', 'مستطيل', 'Rectangle'], ['pill', 'كبسولة', 'Pill']];

interface Props {
  n: MapNode; design: boolean; isRoot: boolean;
  onAddChild: () => void; onAddSibling: () => void; onEdit: () => void; onConnect: () => void;
  /** changes each time the insert box should open (Tab = child, Enter = sibling in a code map) */
  insertSignal?: { n: number; mode: 'child' | 'sibling'; seed?: string; useDefault?: boolean; submit?: boolean };
  /** number of the last insert signal acted on: shared with the map so a signal is acted on once, not again when the toolbar reappears */
  signalDone?: { current: number };
  onInspect?: (tab?: 'format' | 'details' | 'explain' | 'ai') => void;
  /** Phones: show only the essential actions; the rest live in the actions menu. */
  compact?: boolean; onMore?: () => void;
}

/** What + adds without asking, per language (the last thing picked in the add panel). */
const DEFAULTS_KEY = 'cm.addDefault';
function loadDefaults(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(DEFAULTS_KEY) || '{}') || {}; } catch { return {}; }
}
function saveDefaults(d: Record<string, string>) {
  try { localStorage.setItem(DEFAULTS_KEY, JSON.stringify(d)); } catch { /* private mode: the default lasts for this visit */ }
}

/** Java / C#: `static void main` in a class; Kotlin / C++: `main` at the top of the file — when the file has none. */
function mainEntry(lang: string, container: string, root: CNode | null): { kind: Kind; extra: Partial<CNode>; title: string } | null {
  let has = false;
  if (root) walk(root, (x) => { if (has) return false; if (['function', 'method'].includes(x.kind) && /^main$/i.test(x.name || '')) has = true; });
  if (has) return null;
  const inClass = ['class', 'struct'].includes(container);
  // written out as code: the parameter types stay exactly as the language wants them (String[], not a translated list)
  const st = (text: string) => ({ kind: 'statement' as Kind, title: text.split('\n')[0].replace(/ \{$/, ''), extra: { props: { text } } });
  if (lang === 'java' && inClass) return st('public static void main(String[] args) {\n}');
  if (lang === 'csharp' && inClass) return st('static void Main(string[] args) {\n}');
  if (lang === 'kotlin' && container === 'file') return st('fun main() {\n}');
  if (lang === 'cpp' && container === 'file') return st('int main() {\n}');
  return null;
}

const COARSE = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

interface Opt { key: string; label: string; icon: ReactNode; title?: string; add: (mode: 'child' | 'sibling') => void }

/** Floating contextual toolbar shown above the selected topic. */
export function NodeToolbar({ n, design, isRoot, onAddChild, onAddSibling, onEdit, onConnect, onInspect, compact, onMore, insertSignal, signalDone }: Props) {
  const t = useT();
  const [pop, setPop] = useState<'color' | 'emoji' | 'note' | 'insert' | null>(null);
  const [note, setNote] = useState(n.ui?.note || '');
  // a new topic closes the popovers — but text being typed in the add box survives a re-analysis of the code
  const typedRef = useRef('');
  useEffect(() => { setPop((p) => (p === 'insert' && typedRef.current ? p : null)); setNote(n.ui?.note || ''); }, [n.ref]); // eslint-disable-line react-hooks/exhaustive-deps
  const [mode, setMode] = useState<'child' | 'sibling'>('child');
  const popRef = useRef(pop); popRef.current = pop;
  const inputRef = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState('');
  typedRef.current = typed;
  // the language of the code at this place: CSS / JavaScript inside a page's <style> / <script> or a file it links
  const lang = useApp((s) => topicLang(s, n.ref, mode === 'child') || langFromFilename(s.project?.activeFile || '')?.id);
  const targetLang = useApp((s) => s.project?.targetLang);
  // a topic made by a page view (a group, a <style> / <script> shown with its language, a class or id): not code itself
  const vnode = useApp((s) => { const r = currentRoot(s); const x = r ? findNode(r, n.ref) : null; return x?.props.virtual ? x : null; });
  const root = useApp(currentRoot); // options follow the code as it changes
  const langKey = design ? `design:${targetLang || ''}` : lang || '';
  const [defaults, setDefaults] = useState(loadDefaults);
  const defKey = design ? undefined : defaults[langKey];
  const chooseDefault = (key: string | undefined) => {
    const d = { ...loadDefaults() };
    if (key) d[langKey] = key; else delete d[langKey];
    saveDefaults(d); setDefaults(d);
  };
  /** Only what can be added at that place, in that language. */
  const optionsFor = (m: 'child' | 'sibling'): Opt[] => {
    void root;
    const place = insertPlace(n.ref, isRoot ? 'child' : m);
    if (!place) return [];
    const lang = topicLang(useApp.getState(), n.ref, isRoot || m === 'child') || langFromFilename(useApp.getState().project?.activeFile || '')?.id;
    // the page's first heading is its main title: <h1>
    const h1 = (snip: string) => {
      if (snip !== '<h2>Title</h2>' || !root) return snip;
      let has = false; walk(root, (x) => { if (has) return false; if (x.kind === 'element' && x.props.tag === 'h1') has = true; });
      return has ? snip : '<h1>Title</h1>';
    };
    const web = (picks: Pick[]): Opt[] => picks.map(([ar, en, snip]) => ({
      key: en, label: t(ar, en), title: snip,
      icon: <span className="min-w-[1.6rem] shrink-0 font-mono text-[11px] text-brand">{snip.match(/^<(\w+)/)?.[1] || (/^[\w-]+:\s/.test(snip) ? ':' : '{ }')}</span>,
      add: (md) => { freshAdd.want = lang === 'css' || /<\w+[^>]*>[^<]+</.test(snip); const nd = nodeFromLabel(h1(snip)); const ex = { name: nd.name, props: nd.props, children: nd.children }; if (md === 'sibling' && !isRoot) addAfter(n.ref, nd.kind, ex); else addChild(n.ref, nd.kind, ex); },
    }));
    if (!design && lang === 'html') return web(htmlPicks(place));
    if (!design && lang === 'css') return web(cssPicks(place));
    const opts: Opt[] = addOptions(design ? targetLang : lang, place, design).flatMap((kind): Opt[] => {
      const o: Opt = {
        key: kind, label: kind === 'io' ? t('طباعة (إخراج)', 'Print (output)') : t(...(KIND_NAME[kind] || [kind, kind])), icon: <KindIcon kind={kind} />,
        add: (md) => { freshAdd.want = true; if (md === 'sibling' && !isRoot && !design) addAfter(n.ref, kind); else addChild(n.ref, kind); },
      };
      if (kind !== 'io') return [o];
      // reading what the user types is its own entry: a variable that receives the input
      const input: Partial<CNode> = { name: 'answer', props: { direction: 'in', prompt: '"Your answer: "' } };
      return [o, {
        key: 'input', label: t('قراءة إدخال', 'Read input'), icon: <KindIcon kind="io" dir="in" />,
        add: (md) => { freshAdd.want = true; if (md === 'sibling' && !isRoot && !design) addAfter(n.ref, 'io', input); else addChild(n.ref, 'io', input); },
      }];
    });
    // the program's entry point, ready-made, where the language needs one and the file has none yet
    const entry = !design && lang ? mainEntry(lang, place.container, root) : null;
    if (entry) opts.unshift({
      key: 'main', label: t('الدالة الرئيسية main', 'Main entry point'), title: entry.title, icon: <span className="min-w-[1.6rem] shrink-0 font-mono text-[11px] text-brand">main</span>,
      add: (md) => { if (md === 'sibling' && !isRoot) addAfter(n.ref, entry.kind, entry.extra); else addChild(n.ref, entry.kind, entry.extra); },
    });
    return opts;
  };
  const childOpts = optionsFor('child');
  const childDefault = defKey ? childOpts.find((o) => o.key === defKey) : undefined;
  const latest = useRef(optionsFor); latest.current = optionsFor;
  const defRef = useRef(defKey); defRef.current = defKey;
  useEffect(() => {
    if (!insertSignal?.n) return;
    // a signal is acted on once: the toolbar goes away when nothing is selected and comes back with the last signal,
    // which used to add the same topic again each time its parent was selected
    if (signalDone) { if (insertSignal.n <= signalDone.current) return; signalDone.current = insertSignal.n; }
    // the + handles and double-clicks add the default pick straight away, when it fits there
    if (insertSignal.useDefault && defRef.current) {
      const o = latest.current(insertSignal.mode).find((x) => x.key === defRef.current);
      if (o) { o.add(insertSignal.mode); setPop(null); return; }
    }
    const seed = insertSignal.seed;
    // Enter typed before the box had focus adds what was typed
    if (insertSignal.submit) { insertTyped(seed ?? typedRef.current, insertSignal.mode); return; }
    // keys typed on the map before the box has focus are appended, so nothing typed is lost
    if (seed) setTyped(seed); else if (popRef.current !== 'insert') setTyped('');
    setMode(insertSignal.mode); setPop('insert');
    // phones: the list opens without the on-screen keyboard covering it (tap the box to type)
    if (COARSE() && !seed) return;
    requestAnimationFrame(() => { const el = inputRef.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
  }, [insertSignal]);
  const example = lang === 'html' ? '<p>Hello</p>' : lang === 'css' ? 'color: teal' : lang === 'python' ? 'print(total)' : 'if x > 0';
  const insertTyped = (text = typed, m = mode) => {
    const v = text.trim(); if (!v) return;
    const node = nodeFromLabel(v);
    const extra = { name: node.name, props: node.props, children: node.children };
    if (m === 'sibling' && !isRoot) addAfter(n.ref, node.kind, extra); else addChild(n.ref, node.kind, extra);
    setTyped(''); setPop(null); setMode('child');
  };
  const detected = typed.trim() ? nodeFromLabel(typed.trim()).kind : null;
  const insertPanel = (
            <div className={`mm-scroll grid grid-cols-2 gap-0.5 overflow-auto ${compact ? 'max-h-[38vh] w-full' : 'max-h-[46vh] w-[300px]'}`}>
              {!design && (
                <form className="col-span-2 mb-1" onSubmit={(e) => { e.preventDefault(); insertTyped(); }}>
                  <input
                    ref={inputRef} autoFocus={!COARSE()} className="field h-9 w-full font-mono text-[12.5px] max-md:h-11 max-md:text-[16px]" value={typed} onChange={(e) => setTyped(e.target.value)}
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
              {optionsFor(mode).map((o) => {
                const isDef = !design && o.key === defKey;
                return (
                  <button key={o.key} title={o.title} aria-current={isDef ? 'true' : undefined}
                    className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-start text-[12.5px] max-md:py-2.5 ${isDef ? 'bg-brand-soft text-brand' : 'hover:bg-hover'}`}
                    onClick={() => { o.add(mode); if (!design) chooseDefault(o.key); setPop(null); }}>
                    {o.icon}<span className="min-w-0 flex-1 truncate">{o.label}</span>{isDef && <Check size={13} aria-label={t('الافتراضي', 'default')} />}
                  </button>
                );
              })}
              {!design && (
                <p className="col-span-2 mt-1 flex items-center gap-2 border-t border-line px-1 pt-1.5 text-[11.5px] text-muted">
                  <span className="flex-1">{defKey ? t('ما تختاره يصبح ما يضيفه زر +', 'What you pick becomes what + adds') : t('اختر عنصرًا ليضيفه زر + مباشرة في المرات القادمة', 'Pick one and + will add it directly next time')}</span>
                  {defKey && <button className="underline hover:text-text" onClick={() => chooseDefault(undefined)}>{t('اسأل دائمًا', 'Always ask')}</button>}
                </p>
              )}
            </div>
  );
  const style = (ui: UIProps) => useApp.getState().setStyle(n.ref, ui);
  const Btn = ({ icon: I, label, on, active, danger }: { icon: typeof Plus | ComponentType<{ size?: number }>; label: string; on: () => void; active?: boolean; danger?: boolean }) => (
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
        {design ? <Btn icon={ChildIcon} label={`${t('فكرة فرعية', 'Subtopic')} (Tab)`} on={onAddChild} /> : vnode && !vnode.props.target && !/::view:(css|js)$/.test(vnode.id) ? null : <>
          {childDefault
            ? <button className="icon-btn w-auto gap-1 px-2 text-[12px] font-medium" title={`${t('إضافة', 'Add')} ${childDefault.label}`} aria-label={`${t('إضافة', 'Add')} ${childDefault.label}`} onClick={() => { childDefault.add('child'); setPop(null); }}><Plus size={15} aria-hidden />{childDefault.icon}</button>
            : <Btn icon={Plus} label={`${t('إضافة كود', 'Add code')} (Tab)`} on={() => { setMode('child'); setPop(pop === 'insert' ? null : 'insert'); }} active={pop === 'insert'} />}
          {childDefault && <button className={`icon-btn w-6 pointer-coarse:w-8 ${pop === 'insert' ? 'bg-brand-soft text-brand' : ''}`} title={`${t('اختر ما تضيفه', 'Choose what to add')} (Tab)`} aria-label={`${t('اختر ما تضيفه', 'Choose what to add')} (Tab)`} aria-expanded={pop === 'insert'} onClick={() => { setMode('child'); setPop(pop === 'insert' ? null : 'insert'); }}><ChevronDown size={15} /></button>}
        </>}
        {design && !isRoot && <Btn icon={SiblingIcon} label={`${t('فكرة شقيقة', 'Sibling topic')} (Enter)`} on={onAddSibling} />}
        {design && !compact && <Btn icon={Shapes} label={t('إدراج عنصر برمجي', 'Insert code element')} on={() => setPop(pop === 'insert' ? null : 'insert')} active={pop === 'insert'} />}
        {!vnode && <Btn icon={Pencil} label={`${t('تحرير النص', 'Edit text')} (F2)`} on={onEdit} />}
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
        {!isRoot && !vnode && <Btn icon={Trash2} label={`${t('حذف', 'Delete')} (Del)`} on={() => deleteNodes([n.ref])} danger />}
        {compact && onMore && <Btn icon={MoreHorizontal} label={t('المزيد', 'More')} on={onMore} />}
      </div>

      {vnode && !pop && <ViewCard node={vnode} />}
      {n.kind === 'element' && !pop && !vnode && <AttrCard refId={n.ref} />}
      {hasCodeCard(n.kind) && !pop && !isRoot && !vnode && <CodeCard refId={n.ref} onAddInside={design ? onAddChild : () => { setMode('child'); setTyped(''); setPop('insert'); }} />}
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

/** Card of a topic made by a page view: what it stands for, and the way to the code it shows. */
function ViewCard({ node }: { node: CNode }) {
  const t = useT();
  const root = useApp(currentRoot);
  const home = useApp((s) => s.project?.cssHome);
  const target = node.props.target && root ? findNode(root, node.props.target) : null;
  const sel = node.props.selector;
  const first = useMemo(() => {
    if (!sel || !root) return null;
    let hit: CNode | null = null;
    walk(root, (x) => {
      if (hit) return false;
      if (x.kind !== 'element' || x.props.virtual) return;
      const a = parseAttrs(x.props.attrs);
      const v = (k: string) => a.find((y) => y.name.toLowerCase() === k)?.value || '';
      if (sel[0] === '#' ? v('id').trim() === sel.slice(1) : v('class').split(/\s+/).includes(sel.slice(1))) hit = x;
    });
    return hit as CNode | null;
  }, [sel, root]);
  const go = (id: string) => useApp.getState().select(id);
  const text = sel
    ? t('الأسهم تُظهر العناصر التي تحمله، وقواعد CSS التي تنسّقه، وكود JavaScript الذي يستخدمه.', 'The arrows show the elements that carry it, the CSS rules styling it and the JavaScript using it.')
    : target?.props.embed
      ? t('كود هذا العنصر معروض مع لغته. أضف وعدّل هنا: يُكتب في مكانه داخل الصفحة.', 'The code of this element, shown with its language. Add and edit here: it is written in its place in the page.')
      : target
        ? t('هذا الكود مكتوب في سمة العنصر؛ عدّله من بطاقة العنصر.', 'This code is written in an attribute of the element; edit it from the element card.')
        : /::view:css$/.test(node.id)
          ? t(`كل CSS الصفحة أينما كُتب. ما تضيفه هنا (+) يُكتب في ${home || 'أول ملف CSS مرتبط أو <style>'}. لجمعه في مكان واحد: ⋯ ← جمع CSS في مكان واحد.`, `All the page's CSS, wherever it is written. What you add here (+) is written in ${home || 'the first linked stylesheet or <style>'}. To put it in one place: ⋯ → Gather CSS in one place.`)
          : /::view:js$/.test(node.id)
            ? t('كل JavaScript الصفحة أينما كُتب. ما تضيفه هنا (+) يُكتب في أول سكربت للصفحة.', "All the page's JavaScript, wherever it is written. What you add here (+) is written in the page's first script.")
            : t('مجموعة يصنعها العرض: الكود في ملفاته وأماكنه كما هو.', 'A group made by the view: the code stays in its own files and places.');
  return (
    <div className="pill mt-2 w-[min(420px,calc(100vw-24px))] p-3 text-[12.5px] max-md:mb-2 max-md:mt-0" onPointerDown={(e) => e.stopPropagation()} data-view-card>
      <p className="text-muted">{text}</p>
      {(target || first) && (
        <button className="btn mt-2 h-8" onClick={() => go((target || first)!.id)}>
          {target?.props.embed ? t(`افتح <${target.props.tag}> في الصفحة`, `Open <${target.props.tag}> in the page`) : target ? t('افتح العنصر', 'Open the element') : t('افتح أول عنصر يحمله', 'Open the first element carrying it')}
        </button>
      )}
    </div>
  );
}
