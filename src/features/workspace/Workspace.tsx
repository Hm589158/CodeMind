import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Play, Share2, Download, Upload, Settings as Cog, Undo2, Redo2, Moon, Sun, Languages, Loader2, X, Code2, Wand2, MoreHorizontal,
  ListTree, Files, History, Map as MapIcon, Columns2, FileCode2, ChevronDown, RefreshCw, Copy as CopyIcon, Keyboard, SlidersHorizontal,
  Sparkles, Bot, ShieldCheck, Terminal, Check, Eye,
} from 'lucide-react';
import { useApp, currentRoot } from '../../state/store';
import { useT } from '../../shared/i18n';
import { CodeEditor } from '../editor/CodeEditor';
import { MindMap } from '../mindmap/MindMap';
import { Outline } from '../mindmap/Outline';
import { DiagramCanvas } from '../diagrams/DiagramCanvas';
import { FilesTab, HistoryTab } from './SidePanels';
import { BottomPanel, runActive, type BottomTab } from './BottomPanel';
import { PropertiesPanel, ExplainPanel, ProblemsPanel, SuggestionsPanel } from './panels';
import { Assistant } from '../assistant/Assistant';
import { DiffModal } from '../io/DiffModal';
import { GenerateModal } from '../io/GenerateModal';
import { ImportModal } from '../io/ImportModal';
import { ExportMenu, ShareModal } from '../io/ExportMenu';
import { Modal } from '../../shared/ui/Modal';
import { findNode, type CNode } from '../../core/types';
import { DIAGRAMS, type DiagramId } from '../../core/diagrams';
import { nodeAtOffset, loadProjectById, codeToDesignMap, setFileLanguage } from '../../state/actions';
import { canRun } from '../../runtime/runner';
import { GEN_TARGETS } from '../../core/codegen';
import { LanguagePicker } from '../../shared/ui/LanguagePicker';
import { langName } from '../../shared/langMeta';
import { useNarrow, usePhone } from '../../shared/useDevice';

type Inspect = 'details' | 'explain' | 'ai' | 'checks';
type LeftTab = 'outline' | 'files' | 'history';


function useClickAway(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const f = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    window.addEventListener('pointerdown', f);
    return () => window.removeEventListener('pointerdown', f);
  }, [open, close]);
  return ref;
}

export function Workspace({ id }: { id: string }) {
  const t = useT();
  const s = useApp();
  const p = s.project;
  const narrow = useNarrow();
  const phone = usePhone();
  const [left, setLeft] = useState<LeftTab | null>(null);
  const [inspect, setInspect] = useState<Inspect | null>(null);
  const [consoleTab, setConsoleTab] = useState<BottomTab>('output');
  const [modal, setModal] = useState<'gen' | 'import' | 'export' | 'share' | 'keys' | null>(null);
  const [more, setMore] = useState(false);
  const [mobilePane, setMobilePane] = useState<'code' | 'map'>('map');
  const [seed, setSeed] = useState<{ task: string; text?: string; nonce: number } | undefined>();
  const [jumpLine, setJumpLine] = useState<number | null>(null);
  const [notFound, setNotFound] = useState(false);
  const center = useRef<HTMLDivElement>(null);
  const moreRef = useClickAway(more, () => setMore(false));

  useEffect(() => { if (!p || p.id !== id) loadProjectById(id).then((x) => setNotFound(!x)); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const iv = setInterval(() => { const st = useApp.getState(); if (st.project && st.past.length) st.save(undefined, true); }, 10 * 60 * 1000); return () => clearInterval(iv); }, []);
  useEffect(() => { if (s.trace.active) { setConsoleTab('trace'); s.setView({ bottomOpen: true }); } }, [s.trace.active]); // eslint-disable-line react-hooks/exhaustive-deps

  const root = currentRoot(s);
  const file = p?.files.find((f) => f.path === p.activeFile);
  const selNode = s.selected && root ? findNode(root, s.selected) : null;
  const highlight = selNode?.ranges?.node && (!selNode.file || selNode.file === p?.activeFile) ? { from: selNode.ranges.node.start.index, to: selNode.ranges.node.end.index } : null;
  const traceLine = s.trace.active ? s.run.steps[s.trace.step]?.[0] ?? null : jumpLine;

  // the map follows what is typed: once the code is analysed again, the topic at the caret is selected (and shown)
  const typedAt = useRef<number | null>(null);
  const onType = useCallback((off: number) => { typedAt.current = off; }, []);
  const activeAnalysis = p ? s.analyses[p.activeFile] : undefined;
  useEffect(() => {
    const off = typedAt.current;
    if (off === null || !activeAnalysis) return;
    typedAt.current = null;
    const st = useApp.getState(); const r = currentRoot(st);
    if (!r || st.project?.mode !== 'code' || !document.activeElement?.closest('.cm-editor')) return;
    const n = nodeAtOffset(r, off, st.project?.activeFile);
    if (n && n.id !== st.selected && n.kind !== 'file') st.select(n.id);
  }, [activeAnalysis]);

  const onCursor = useCallback((off: number) => {
    setJumpLine(null);
    const st = useApp.getState(); const r = currentRoot(st);
    if (!r || st.project?.mode !== 'code') return;
    const n = nodeAtOffset(r, off, st.project?.activeFile);
    if (n && n.id !== st.selected) st.select(n.id);
  }, []);

  const save = useCallback(async () => { await useApp.getState().save(new Date().toLocaleString()); useApp.getState().log_('info', t('تم الحفظ', 'Saved')); }, [t]);
  const run = useCallback(() => {
    const st = useApp.getState(); const f = st.project?.files.find((x) => x.path === st.project?.activeFile);
    if (st.project?.mode === 'design' || (f && f.lang !== 'html' && f.lang !== 'css')) runActive(); // web files are previewed instead of run
    setConsoleTab('output'); st.setView({ bottomOpen: true });
  }, []);
  const openInspector = useCallback((tab: Inspect | 'format' = 'details') => setInspect(tab === 'format' ? 'details' : tab), []);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const inEditor = (e.target as HTMLElement)?.closest?.('.cm-editor');
      const inField = ['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName);
      if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
      else if (mod && e.key === 'Enter') { e.preventDefault(); run(); }
      else if (mod && !inEditor && !inField && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); useApp.getState().undo(); }
      else if (mod && !inEditor && !inField && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); useApp.getState().redo(); }
      else if (mod && e.shiftKey && e.key.toLowerCase() === 'g') { e.preventDefault(); setModal('gen'); }
      else if (mod && e.key.toLowerCase() === 'b') { e.preventDefault(); setLeft((l) => (l ? null : 'outline')); }
      else if (mod && e.key.toLowerCase() === 'j') { e.preventDefault(); useApp.getState().setView({ bottomOpen: !useApp.getState().view.bottomOpen }); }
      else if (mod && e.key === '/') { e.preventDefault(); setModal('keys'); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [save, run]);

  // the inspectors of a web page: open the code editor at a line, or the live preview
  const narrowRef = useRef(narrow); narrowRef.current = narrow;
  useEffect(() => {
    const reveal = (e: Event) => {
      const { line } = (e as CustomEvent<{ line: number }>).detail;
      const st = useApp.getState();
      if (narrowRef.current) setMobilePane('code'); else if (st.view.maximized === 'map') st.setView({ maximized: null });
      setTimeout(() => setJumpLine(line), 80);
    };
    const preview = () => { setConsoleTab('output'); useApp.getState().setView({ bottomOpen: true }); };
    window.addEventListener('cm-reveal', reveal); window.addEventListener('cm-preview', preview);
    return () => { window.removeEventListener('cm-reveal', reveal); window.removeEventListener('cm-preview', preview); };
  }, []);

  const dragSplit = (e: React.PointerEvent, axis: 'x' | 'y') => {
    const el = center.current; if (!el) return;
    const rect = el.getBoundingClientRect();
    const rtl = document.dir === 'rtl';
    const target = e.currentTarget as HTMLElement; target.classList.add('active');
    const move = (ev: PointerEvent) => {
      if (axis === 'x') { let r = (ev.clientX - rect.left) / rect.width; if (rtl) r = 1 - r; useApp.getState().setView({ split: Math.max(0.2, Math.min(0.8, r)) }); }
      else useApp.getState().setView({ bottom: Math.max(120, Math.min(rect.height - 160, rect.bottom - ev.clientY)) });
    };
    const up = () => { target.classList.remove('active'); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  if (notFound) return <div className="flex h-full flex-col items-center justify-center gap-3"><p>{t('المشروع غير موجود على هذا الجهاز.', 'Project not found on this device.')}</p><a className="btn btn-primary" href="#/dashboard">{t('مشاريعي', 'My projects')}</a></div>;
  if (!p) return <div className="flex h-full items-center justify-center text-muted"><Loader2 className="animate-spin" /></div>;

  const v = s.view;
  const code = p.mode === 'code';
  const viewMode: 'map' | 'split' | 'code' = !code ? 'map' : narrow ? mobilePane : v.maximized === 'map' ? 'map' : v.maximized === 'code' ? 'code' : 'split';
  const setViewMode = (m: 'map' | 'split' | 'code') => { if (narrow) setMobilePane(m === 'code' ? 'code' : 'map'); else s.setView({ maximized: m === 'split' ? null : m }); };
  const showCode = code && !!file && viewMode !== 'map';
  const showMap = viewMode !== 'code';
  const errCount = s.analyses[p.activeFile]?.diagnostics.filter((d) => d.severity === 'error').length || 0;
  const runnable = !!file && canRun(file.lang);
  const web = !!file && (file.lang === 'html' || file.lang === 'css');
  const target = (GEN_TARGETS as readonly string[]).includes(p.targetLang) ? p.targetLang : 'python';
  const preview = () => { setConsoleTab('output'); s.setView({ bottomOpen: true }); };
  const askAI = (n: CNode) => { setInspect('ai'); setSeed({ task: 'explain-node', text: undefined, nonce: Date.now() }); s.select(n.id); };
  const leftTabs: [LeftTab, typeof ListTree, string][] = [['outline', ListTree, t('المخطط التفصيلي', 'Outline')], ...(code ? [['files', Files, t('الملفات', 'Files')] as [LeftTab, typeof ListTree, string]] : []), ['history', History, t('الإصدارات', 'Versions')]];
  const inspectTabs: [Inspect, typeof ListTree, string][] = [['details', SlidersHorizontal, t('التفاصيل', 'Details')], ['explain', Sparkles, t('الشرح', 'Explain')], ['ai', Bot, t('المساعد', 'Assistant')], ['checks', ShieldCheck, t('الفحص', 'Checks')]];

  return (
    <div className="flex h-full min-h-0 flex-col bg-canvas">
      {/* ------------------------------------------------ top bar */}
      <header className="no-print safe-top relative z-30 box-content flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface px-2 sm:px-3">
        <a href="#/dashboard" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl hover:bg-hover" aria-label={t('مشاريعي', 'My projects')} title={t('مشاريعي', 'My projects')}><img src="./icon.svg" alt="" width={26} height={26} /></a>
        <div className="flex min-w-0 flex-1 flex-col sm:flex-none">
          <h1 className="sr-only">{p.name}</h1>
          <input className="h-6 w-full min-w-0 truncate rounded-md border border-transparent bg-transparent px-1.5 text-[14.5px] font-semibold outline-none hover:border-line focus:border-brand sm:w-56" value={p.name} onChange={(e) => s.patchProject({ name: e.target.value })} aria-label={t('اسم المشروع', 'Project name')} />
          <span className="flex items-center gap-1.5 truncate whitespace-nowrap px-1.5 text-[11.5px] text-muted">
            {code ? <><FileCode2 size={12} />{t('خريطة من الكود', 'Map from code')}</> : <><MapIcon size={12} />{t('خريطة أفكار', 'Idea map')}</>}
            <span aria-live="polite">{s.dirty ? '· ' + t('غير محفوظ', 'unsaved') : '· ' + t('محفوظ', 'saved')}</span>
          </span>
        </div>
        {code && file && !phone && <LanguagePicker mode="file" value={file.lang} fileName={file.path.split('/').pop()} onChange={(l) => setFileLanguage(file.path, l)} className="shrink-0" />}

        {code && (
          <div className="seg shrink-0 sm:mx-auto" role="tablist" aria-label={t('العرض', 'View')}>
            <button aria-selected={viewMode === 'map'} role="tab" aria-label={t('الخريطة', 'Map')} onClick={() => setViewMode('map')}><MapIcon size={14} /><span className="hidden sm:inline">{t('الخريطة', 'Map')}</span></button>
            {!narrow && <button aria-selected={viewMode === 'split'} role="tab" aria-label={t('مقسوم', 'Split')} onClick={() => setViewMode('split')}><Columns2 size={14} /><span className="hidden sm:inline">{t('مقسوم', 'Split')}</span></button>}
            <button aria-selected={viewMode === 'code'} role="tab" aria-label={t('الكود', 'Code')} onClick={() => setViewMode('code')}><Code2 size={14} /><span className="hidden sm:inline">{t('الكود', 'Code')}</span></button>
          </div>
        )}
        {!code && <div className="mx-auto" />}

        <div className="flex items-center gap-1">
          <div className="hidden items-center sm:flex">
            <button className="icon-btn" onClick={() => s.undo()} disabled={!s.past.length} aria-label={t('تراجع', 'Undo')} title="Ctrl+Z"><Undo2 size={17} /></button>
            <button className="icon-btn" onClick={() => s.redo()} disabled={!s.future.length} aria-label={t('إعادة', 'Redo')} title="Ctrl+Y"><Redo2 size={17} /></button>
          </div>
          {code && (web
            ? <button className="btn btn-primary" aria-label={t('معاينة', 'Preview')} onClick={preview} title={t('معاينة الصفحة', 'Preview the page')}><Eye size={15} /><span className="hidden sm:inline">{t('معاينة', 'Preview')}</span></button>
            : <button className="btn btn-primary" aria-label={t('تشغيل', 'Run')} onClick={run} disabled={!runnable || s.run.running} title="Ctrl+Enter">{s.run.running ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />}<span className="hidden sm:inline">{t('تشغيل', 'Run')}</span></button>)}
          {!code && <button className="btn" aria-label={`${t('تشغيل', 'Run')} (${langName(target)})`} onClick={run} disabled={!root || s.run.running} title={t('شغّل البرنامج الذي تصفه الخريطة', 'Run the program the map describes') + ' — Ctrl+Enter'}>{s.run.running ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />}<span className="hidden lg:inline">{t('تشغيل', 'Run')}</span></button>}
          {!code && <LanguagePicker mode="target" value={target} onChange={(l) => s.patchProject({ targetLang: l })} compact={phone} align="end" />}
          {(!code || !phone) && <button className={`btn ${code ? '' : 'btn-primary'}`} aria-label={code ? t('ترجمة إلى لغة أخرى', 'Translate to another language') : `${t('توليد الكود', 'Generate code')} (${langName(target)})`} onClick={() => setModal('gen')} disabled={!root} title="Ctrl+Shift+G"><Wand2 size={15} /><span className="hidden md:inline">{code ? t('ترجمة', 'Translate') : t('توليد الكود', 'Generate code')}</span></button>}
          <button className="btn hidden sm:inline-flex" aria-label={t('مشاركة', 'Share')} onClick={() => setModal('share')}><Share2 size={15} /><span className="hidden lg:inline">{t('مشاركة', 'Share')}</span></button>
          <div className="relative" ref={moreRef}>
            <button className="btn btn-icon" onClick={() => setMore(!more)} aria-expanded={more} aria-label={t('المزيد', 'More')}><MoreHorizontal size={17} /></button>
            {more && (
              <div className="menu end-0 top-11 slide-in" role="menu" onClick={() => setMore(false)}>
                <button className="menu-item" onClick={() => setModal('import')}><Upload size={16} />{t('استيراد…', 'Import…')}</button>
                <button className="menu-item" onClick={() => setModal('export')}><Download size={16} />{t('تصدير…', 'Export…')}</button>
                <button className="menu-item sm:hidden" onClick={() => setModal('share')}><Share2 size={16} />{t('مشاركة', 'Share')}</button>
                {code && phone && <button className="menu-item" onClick={() => setModal('gen')} disabled={!root}><Wand2 size={16} />{t('ترجمة إلى لغة أخرى', 'Translate to another language')}</button>}
                {phone && <button className="menu-item" onClick={() => { setInspect(null); setLeft('history'); }}><History size={16} />{t('الإصدارات', 'Versions')}</button>}
                {code && <>
                  <div className="my-1 border-t border-line" />
                  <button className="menu-item" onClick={() => { s.setView({ liveSync: !v.liveSync }); if (!v.liveSync) s.analyzeNow(); }}><RefreshCw size={16} />{t('مزامنة حية', 'Live sync')}{v.liveSync && <Check size={15} className="ms-auto text-brand" />}</button>
                  <button className="menu-item" onClick={codeToDesignMap}><CopyIcon size={16} />{t('نسخ كخريطة أفكار قابلة للتحرير', 'Copy as an editable idea map')}</button>
                  <button className="menu-item" onClick={() => s.setView({ bottomOpen: !v.bottomOpen })}><Terminal size={16} />{t('لوحة المخرجات', 'Output panel')}<span className="kbd ms-auto">Ctrl J</span></button>
                </>}
                <div className="my-1 border-t border-line" />
                <button className="menu-item" onClick={() => s.setSettings({ theme: s.settings.theme === 'dark' ? 'light' : 'dark' })}>{s.settings.theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}{s.settings.theme === 'dark' ? t('الوضع النهاري', 'Light mode') : t('الوضع الليلي', 'Dark mode')}</button>
                <button className="menu-item" onClick={() => s.setSettings({ lang: s.settings.lang === 'ar' ? 'en' : 'ar' })}><Languages size={16} />{s.settings.lang === 'ar' ? 'English' : 'العربية'}</button>
                <button className="menu-item hidden [@media(pointer:fine)]:flex" onClick={() => setModal('keys')}><Keyboard size={16} />{t('اختصارات لوحة المفاتيح', 'Keyboard shortcuts')}<span className="kbd ms-auto">Ctrl /</span></button>
                <a className="menu-item" href="#/settings"><Cog size={16} />{t('الإعدادات', 'Settings')}</a>
                <p className="px-3 pb-1 pt-1.5 text-[11px] text-muted" dir="ltr">CodeMind {__APP_VERSION__}</p>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        {/* ------------------------------------------------ left rail + panel */}
        {!phone && <nav className="no-print z-20 flex w-12 shrink-0 flex-col items-center gap-1 border-e border-line bg-surface py-2" aria-label={t('اللوحات', 'Panels')}>
          {leftTabs.map(([k, I, l]) => (
            <button key={k} title={l} aria-label={l} aria-pressed={left === k} onClick={() => setLeft(left === k ? null : k)}
              className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${left === k ? 'bg-brand-soft text-brand' : 'text-muted hover:bg-hover hover:text-text'}`}><I size={19} /></button>
          ))}
          <div className="mt-auto flex flex-col items-center gap-1">
            {inspectTabs.map(([k, I, l]) => (
              <button key={k} title={l} aria-label={l} aria-pressed={inspect === k} onClick={() => setInspect(inspect === k ? null : k)}
                className={`relative flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${inspect === k ? 'bg-brand-soft text-brand' : 'text-muted hover:bg-hover hover:text-text'}`}>
                <I size={18} />{k === 'checks' && errCount > 0 && <span className="absolute end-1.5 top-1.5 h-2 w-2 rounded-full bg-danger" />}
              </button>
            ))}
          </div>
        </nav>}
        {left && (
          <aside className={`${phone ? 'sheet-panel' : narrow ? 'absolute inset-y-0 start-12 z-30 w-[min(300px,80vw)] shadow-2xl' : 'w-[280px] shrink-0'} slide-in flex min-h-0 flex-col border-e border-line bg-surface`}>
            {phone && <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-line" aria-hidden />}
            <div className="flex h-11 shrink-0 items-center justify-between border-b border-line px-3">
              <h2 className="text-[13.5px] font-semibold">{leftTabs.find((x) => x[0] === left)?.[2]}</h2>
              <button className="icon-btn" onClick={() => setLeft(null)} aria-label={t('إغلاق', 'Close')}><X size={16} /></button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              {left === 'outline' && <Outline />}
              {left === 'files' && <FilesTab />}
              {left === 'history' && <HistoryTab />}
            </div>
          </aside>
        )}

        {/* ------------------------------------------------ center */}
        <main ref={center} className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1">
            {showCode && file && (
              <section className="flex min-w-0 flex-col bg-surface" style={{ width: showMap ? `${v.split * 100}%` : '100%' }} aria-label={t('محرر الأكواد', 'Code editor')} data-pane="code">
                <div className="flex h-10 shrink-0 items-center overflow-x-auto border-b border-line">
                  {p.openFiles.filter((x) => p.files.some((f) => f.path === x)).map((path) => (
                    <div key={path} className={`group flex h-full items-center border-e border-line ${path === p.activeFile ? 'bg-canvas' : ''}`}>
                      <button className="mono h-full px-3 text-[12.5px]" onClick={() => s.setActiveFile(path)}>{path.split('/').pop()}</button>
                      {p.openFiles.length > 1 && <button className="h-full pe-2 text-muted opacity-0 group-hover:opacity-100 pointer-coarse:px-2 pointer-coarse:opacity-100" aria-label="close tab" onClick={() => s.patchProject({ openFiles: p.openFiles.filter((x) => x !== path), activeFile: path === p.activeFile ? p.openFiles.find((x) => x !== path)! : p.activeFile })}><X size={13} /></button>}
                    </div>
                  ))}
                  <div className="ms-auto flex shrink-0 items-center gap-2 px-3 text-[12px] text-muted">
                    {errCount > 0 ? <button className="text-danger" onClick={() => setInspect('checks')}>● {errCount} {t('خطأ', 'errors')}</button> : <span className="text-ok">● {t('سليم', 'Valid')}</span>}
                    <LanguagePicker mode="file" value={file.lang} fileName={file.path.split('/').pop()} onChange={(l) => setFileLanguage(file.path, l)} compact align="end" className="[&>button]:h-7 [&>button]:text-[12px]" />
                    {s.analyzing && <Loader2 size={13} className="animate-spin text-brand" />}
                  </div>
                </div>
                <div className="min-h-0 flex-1">
                  <CodeEditor key={file.path} value={file.content} lang={file.lang} dark={s.settings.editorTheme === 'one-dark' || (s.settings.editorTheme === 'auto' && s.settings.theme === 'dark')}
                    onChange={(c) => s.setCode(file.path, c)} onCursor={onCursor} onType={onType} highlight={highlight} traceLine={traceLine} diagnostics={s.analyses[file.path]?.diagnostics} />
                </div>
              </section>
            )}
            {showCode && showMap && <div className="gutter-v shrink-0 bg-line" role="separator" aria-orientation="vertical" onPointerDown={(e) => dragSplit(e, 'x')} />}
            {showMap && (
              <section className="relative min-w-0 flex-1" aria-label={t('الخريطة', 'Map')} data-pane="map">
                <DiagramPicker />
                {s.diagram === 'mindmap' ? <MindMap onInspect={openInspector} /> : <DiagramCanvas />}
              </section>
            )}
          </div>
          {v.bottomOpen && (
            <>
              <div className="gutter-h shrink-0 bg-line" role="separator" aria-orientation="horizontal" onPointerDown={(e) => dragSplit(e, 'y')} />
              <div style={{ height: phone ? 'min(50dvh, 320px)' : v.bottom }} className="slide-in relative shrink-0 bg-surface">
                <button className="icon-btn absolute end-2 top-1.5 z-10 bg-panel text-danger hover:bg-[var(--hover)] hover:text-danger" onClick={() => s.setView({ bottomOpen: false })} aria-label={t('إغلاق', 'Close')}><X size={15} /></button>
                <BottomPanel tab={consoleTab} setTab={setConsoleTab} onJump={(l) => { setJumpLine(l); if (viewMode === 'map') setViewMode('split'); }} />
              </div>
            </>
          )}
        </main>

        {phone && (left || inspect) && <div className="absolute inset-0 z-30 bg-black/30" onClick={() => { setLeft(null); setInspect(null); }} aria-hidden />}
        {/* ------------------------------------------------ inspector */}
        {inspect && (
          <aside className={`${phone ? 'sheet-panel' : narrow ? 'absolute inset-y-0 end-0 z-30 w-[min(380px,92vw)] shadow-2xl' : 'w-[360px] shrink-0'} slide-in flex min-h-0 flex-col border-s border-line bg-surface`}>
            {phone && <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-line" aria-hidden />}
            <div className="flex h-11 shrink-0 items-center overflow-x-auto border-b border-line ps-1 pe-2" role="tablist">
              {inspectTabs.map(([k, , l]) => <button key={k} role="tab" aria-selected={inspect === k} className="tab" onClick={() => setInspect(k)}>{l}</button>)}
              <button className="icon-btn ms-auto" onClick={() => setInspect(null)} aria-label={t('إغلاق', 'Close')}><X size={16} /></button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              {inspect === 'details' && <PropertiesPanel />}
              {inspect === 'explain' && <ExplainPanel onAskAI={askAI} />}
              {inspect === 'ai' && <Assistant seed={seed} />}
              {inspect === 'checks' && <><ProblemsPanel onJump={(l) => { setJumpLine(l); if (viewMode === 'map') setViewMode('split'); }} /><div className="border-t border-line" /><SuggestionsPanel /></>}
            </div>
          </aside>
        )}
      </div>

      {phone && (
        <nav className="no-print safe-bottom z-20 flex shrink-0 items-stretch justify-around border-t border-line bg-surface" aria-label={t('اللوحات', 'Panels')}>
          {[...leftTabs.filter(([k]) => k !== 'history').map(([k, I, l]) => ({ k, I, l, on: left === k, go: () => { setInspect(null); setLeft(left === k ? null : k); } })),
            ...inspectTabs.map(([k, I, l]) => ({ k, I, l, on: inspect === k, go: () => { setLeft(null); setInspect(inspect === k ? null : k); } }))].map(({ k, I, l, on, go }) => (
            <button key={k} onClick={go} aria-pressed={on} aria-label={l}
              className={`relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 pb-1.5 pt-2 text-[10.5px] ${on ? 'text-brand' : 'text-muted'}`}>
              <I size={20} /><span className="max-w-full truncate px-0.5">{l}</span>
              {k === 'checks' && errCount > 0 && <span className="absolute top-1.5 h-2 w-2 translate-x-3 rounded-full bg-danger" />}
            </button>
          ))}
        </nav>
      )}

      <DiffModal />
      {modal === 'gen' && <GenerateModal onClose={() => setModal(null)} />}
      {modal === 'import' && <ImportModal onClose={() => setModal(null)} />}
      {modal === 'export' && <ExportMenu onClose={() => setModal(null)} />}
      {modal === 'share' && <ShareModal onClose={() => setModal(null)} />}
      {modal === 'keys' && <ShortcutsModal onClose={() => setModal(null)} />}
    </div>
  );
}

/** Switch between the mind map and the other views of the same code. */
type TreeLayout = 'tree' | 'tree-down';

function DiagramPicker() {
  const t = useT();
  const s = useApp();
  const [open, setOpen] = useState(false);
  const ref = useClickAway(open, () => setOpen(false));
  // the trees are the mind map drawn another way, so they are offered next to the mind map
  const TREES: { id: string; ar: string; en: string; layout: TreeLayout }[] = [
    { id: 'mindmap', ar: 'شجرة', en: 'Tree', layout: 'tree' },
    { id: 'mindmap', ar: 'شجرة عرضية', en: 'Top-down tree', layout: 'tree-down' },
  ];
  const curTree = s.diagram === 'mindmap' ? TREES.find((x) => x.layout === s.project?.mapLayout) : undefined;
  const cur = curTree || DIAGRAMS.find((d) => d.id === s.diagram) || DIAGRAMS[0];
  const items: { id: string; ar: string; en: string; layout?: TreeLayout }[] = [];
  for (const d of DIAGRAMS) { items.push(d); if (d.id === 'mindmap') items.push(...TREES); }
  const pick = (id: string, layout?: TreeLayout) => {
    useApp.setState({ diagram: id as DiagramId });
    if (id === 'mindmap' && s.project && (layout || undefined) !== curTree?.layout) s.patchProject({ mapLayout: layout || 'balanced' });
    setOpen(false);
  };
  return (
    <div ref={ref} className="mm-ui mm-picker no-print absolute start-3 top-3 z-20">
      <button className="pill flex h-9 items-center gap-2 px-3 text-[13px] font-medium" onClick={() => setOpen(!open)} aria-expanded={open}>
        <MapIcon size={15} className="text-brand" />{t(cur.ar, cur.en)}<ChevronDown size={14} className="text-muted" />
      </button>
      {open && (
        <div className="menu top-11 slide-in" role="menu">
          {items.map((d) => {
            const on = s.diagram === d.id && (d.id !== 'mindmap' || d.layout === curTree?.layout);
            return (
              <button key={d.id + (d.layout || '')} className="menu-item" role="menuitemradio" aria-checked={on} onClick={() => pick(d.id, d.layout)}>
                <span className="flex-1">{t(d.ar, d.en)}</span>{on && <Check size={15} className="text-brand" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ShortcutsModal({ onClose }: { onClose: () => void }) {
  const t = useT();
  const rows: [string, string][] = [
    ['Tab', t('فكرة فرعية', 'Add subtopic')], ['Enter', t('فكرة شقيقة', 'Add sibling topic')], ['F2', t('تحرير النص (أو ابدأ الكتابة مباشرة)', 'Edit text (or just start typing)')],
    ['Space', t('طي / فتح الفرع', 'Fold / unfold branch')], ['Delete', t('حذف', 'Delete')], ['← ↑ → ↓', t('التنقل بين الأفكار', 'Move between topics')],
    ['Ctrl C / V / D', t('نسخ / لصق / تكرار', 'Copy / paste / duplicate')], ['Ctrl F', t('بحث في الخريطة', 'Search the map')], ['Ctrl 0', t('ملاءمة الشاشة', 'Fit to screen')],
    ['Ctrl + / −', t('تكبير / تصغير', 'Zoom in / out')], ['Ctrl Z / Y', t('تراجع / إعادة', 'Undo / redo')], ['Ctrl S', t('حفظ إصدار', 'Save a version')],
    ['Ctrl Enter', t('تشغيل الكود', 'Run the code')], ['Ctrl Shift G', t('توليد / ترجمة الكود', 'Generate / translate code')], ['Ctrl B', t('المخطط التفصيلي', 'Outline panel')],
  ];
  return (
    <Modal title={t('اختصارات لوحة المفاتيح', 'Keyboard shortcuts')} onClose={onClose}>
      <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {rows.map(([k, l]) => <div key={k} className="flex items-center justify-between gap-3 text-[13px]"><span>{l}</span><span className="kbd whitespace-nowrap">{k}</span></div>)}
      </div>
    </Modal>
  );
}
