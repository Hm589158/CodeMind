import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Network, Code2, RefreshCw, Save, Play, Share2, Download, Upload, Settings as Cog, Undo2, Redo2, Moon, Sun, Languages, PanelLeft, PanelRight,
  PanelBottom, Columns2, Loader2, CircleOff, X, Copy as CopyIcon,
} from 'lucide-react';
import { useApp, currentRoot } from '../store';
import { useT } from '../i18n';
import { CodeEditor } from '../ui/CodeEditor';
import { MapCanvas } from '../ui/MapCanvas';
import { LeftSidebar } from '../ui/LeftSidebar';
import { BottomPanel, runActive, type BottomTab } from '../ui/BottomPanel';
import { PropertiesPanel, ExplainPanel, RelationsPanel, ProblemsPanel, SuggestionsPanel } from '../ui/panels';
import { Assistant } from '../ui/Assistant';
import { DiffModal } from '../ui/DiffModal';
import { GenerateModal } from '../ui/GenerateModal';
import { ImportModal } from '../ui/ImportModal';
import { ExportMenu, ShareModal } from '../ui/ExportMenu';
import { findNode, type CNode } from '../core/types';
import { LANGUAGES, LANG_BY_ID } from '../core/languages';
import { nodeAtOffset, loadProjectById, codeToDesignMap } from '../actions';
import { RUNNABLE } from '../runtime/runner';

type RightTab = 'assistant' | 'props' | 'explain' | 'relations' | 'problems' | 'suggest';

function useNarrow() {
  const [n, setN] = useState(typeof window !== 'undefined' && window.innerWidth < 900);
  useEffect(() => { const f = () => setN(window.innerWidth < 900); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  return n;
}

export function Workspace({ id }: { id: string }) {
  const t = useT();
  const s = useApp();
  const p = s.project;
  const narrow = useNarrow();
  const [right, setRight] = useState<RightTab>('props');
  const [bottom, setBottom] = useState<BottomTab>('output');
  const [modal, setModal] = useState<'gen' | 'import' | 'export' | 'share' | null>(null);
  const [mobilePane, setMobilePane] = useState<'code' | 'map'>('map');
  const [seed, setSeed] = useState<{ task: string; text?: string; nonce: number } | undefined>();
  const [astHl, setAstHl] = useState<{ from: number; to: number } | null>(null);
  const [jumpLine, setJumpLine] = useState<number | null>(null);
  const center = useRef<HTMLDivElement>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => { if (!p || p.id !== id) loadProjectById(id).then((x) => setNotFound(!x)); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const h = (e: Event) => setAstHl((e as CustomEvent).detail); window.addEventListener('cm-highlight', h); return () => window.removeEventListener('cm-highlight', h); }, []);
  // automatic version every 10 minutes while there are changes
  useEffect(() => { const iv = setInterval(() => { const st = useApp.getState(); if (st.project && st.past.length) st.save(undefined, true); }, 10 * 60 * 1000); return () => clearInterval(iv); }, []);
  useEffect(() => { if (s.trace.active) { setBottom('trace'); } }, [s.trace.active]);

  const root = currentRoot(s);
  const file = p?.files.find((f) => f.path === p.activeFile);
  const selNode = s.selected && root ? findNode(root, s.selected) : null;
  const highlight = astHl || (selNode?.ranges?.node ? { from: selNode.ranges.node.start.index, to: selNode.ranges.node.end.index } : null);
  const traceLine = s.trace.active ? s.run.steps[s.trace.step]?.[0] ?? null : jumpLine;

  const onCursor = useCallback((off: number) => {
    setAstHl(null); setJumpLine(null);
    const st = useApp.getState(); const r = currentRoot(st);
    if (!r || st.project?.mode !== 'code') return;
    const n = nodeAtOffset(r, off);
    if (n && n.id !== st.selected) st.select(n.id);
  }, []);

  const save = useCallback(async () => { await useApp.getState().save(new Date().toLocaleString()); useApp.getState().log_('info', t('تم الحفظ', 'Saved')); }, [t]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const inEditor = (e.target as HTMLElement)?.closest?.('.cm-editor');
      const inField = ['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName);
      if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
      else if (mod && e.key === 'Enter') { e.preventDefault(); runActive(); setBottom('output'); }
      else if (mod && !inEditor && !inField && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); useApp.getState().undo(); }
      else if (mod && !inEditor && !inField && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); useApp.getState().redo(); }
      else if (mod && e.shiftKey && e.key.toLowerCase() === 'g') { e.preventDefault(); setModal('gen'); }
      else if (mod && e.key.toLowerCase() === 'b') { e.preventDefault(); useApp.getState().setView({ left: !useApp.getState().view.left }); }
      else if (mod && e.key.toLowerCase() === 'j') { e.preventDefault(); useApp.getState().setView({ bottomOpen: !useApp.getState().view.bottomOpen }); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [save]);

  const dragSplit = (e: React.PointerEvent, axis: 'x' | 'y') => {
    const el = center.current; if (!el) return;
    const rect = el.getBoundingClientRect();
    const rtl = document.dir === 'rtl';
    const target = e.currentTarget as HTMLElement; target.classList.add('active');
    const move = (ev: PointerEvent) => {
      if (axis === 'x') { let r = (ev.clientX - rect.left) / rect.width; if (rtl) r = 1 - r; useApp.getState().setView({ split: Math.max(0.15, Math.min(0.85, r)) }); }
      else useApp.getState().setView({ bottom: Math.max(90, Math.min(rect.height - 120, rect.bottom - ev.clientY)) });
    };
    const up = () => { target.classList.remove('active'); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  if (notFound) return <div className="flex h-full flex-col items-center justify-center gap-3"><p>{t('المشروع غير موجود على هذا الجهاز.', 'Project not found on this device.')}</p><a className="btn btn-primary" href="#/dashboard">{t('لوحة التحكم', 'Dashboard')}</a></div>;
  if (!p) return <div className="flex h-full items-center justify-center text-muted"><Loader2 className="animate-spin" /></div>;

  const v = s.view;
  const showCode = p.mode === 'code' && (narrow ? mobilePane === 'code' : v.maximized !== 'map' && v.showCode);
  const showMap = narrow ? mobilePane === 'map' || p.mode === 'design' : v.maximized !== 'code' && v.showMap;
  const askAI = (n: CNode) => { setRight('assistant'); setSeed({ task: 'explain-node', text: undefined, nonce: Date.now() }); s.select(n.id); };
  const errCount = s.analyses[p.activeFile]?.diagnostics.filter((d) => d.severity === 'error').length || 0;
  const designPreview = p.mode === 'design';

  const rightTabs: [RightTab, string][] = [['assistant', t('المساعد الذكي', 'AI assistant')], ['props', t('الخصائص', 'Properties')], ['explain', t('شرح', 'Explain')], ['relations', t('العلاقات', 'Relations')], ['problems', t('الأخطاء', 'Problems')], ['suggest', t('اقتراحات', 'Suggestions')]];

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* top bar */}
      <header className="no-print flex flex-wrap items-center gap-1.5 border-b border-line bg-panel px-2 py-1.5">
        <a href="#/dashboard" className="flex items-center gap-1.5 pe-1 font-semibold" aria-label="CodeMind AI"><img src="./icon.svg" alt="" width={22} height={22} /><span className="hidden lg:inline">CodeMind</span></a>
        <input className="field h-[30px] w-36 sm:w-48" value={p.name} onChange={(e) => s.patchProject({ name: e.target.value })} aria-label={t('اسم المشروع', 'Project name')} />
        {p.mode === 'code' && file && (
          <select className="field h-[30px] w-auto" value={file.lang} aria-label={t('لغة البرمجة', 'Programming language')}
            onChange={(e) => { const files = p.files.map((f) => f.path === file.path ? { ...f, lang: e.target.value } : f); s.patchProject({ files }); setTimeout(() => s.analyzeNow(file.path), 0); }}>
            {LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        )}
        <span className="mx-0.5 h-5 w-px bg-line" />
        <button className="btn" onClick={() => { if (p.mode === 'code') { s.analyzeNow(); s.setView({ showMap: true, maximized: null }); setMobilePane('map'); } else if (p.files.length) s.patchProject({ mode: 'code' }); }} title={t('تحليل الكود وعرضه كخريطة', 'Analyze code and show it as a map')}>
          <Network size={14} /><span className="hidden sm:inline">{t('إلى خريطة', 'To map')}</span>
        </button>
        <button className="btn" onClick={() => setModal('gen')} disabled={!root} title="Ctrl+Shift+G"><Code2 size={14} /><span className="hidden sm:inline">{p.mode === 'code' ? t('ترجمة إلى لغة', 'Translate') : t('إلى كود', 'To code')}</span></button>
        {p.mode === 'code' && (
          <button className={`btn ${v.liveSync ? 'text-synapse' : ''}`} onClick={() => { s.setView({ liveSync: !v.liveSync }); if (!v.liveSync) s.analyzeNow(); }} aria-pressed={v.liveSync} title={t('المزامنة الحية بين الكود والخريطة', 'Live sync between code and map')}>
            {v.liveSync ? <RefreshCw size={14} className={s.analyzing ? 'animate-spin' : ''} /> : <CircleOff size={14} />}<span className="hidden md:inline">{t('مزامنة', 'Sync')}</span>
          </button>
        )}
        {p.mode === 'code' && <button className="btn" title={t('نسخ خريطة الكود إلى خريطة تصميم قابلة للتحرير الحر', 'Copy the code map into a freely editable design map')} onClick={codeToDesignMap}><CopyIcon size={14} /><span className="hidden xl:inline">{t('خريطة تصميم', 'Design copy')}</span></button>}
        <button className="btn" onClick={save} title="Ctrl+S"><Save size={14} /><span className="hidden md:inline">{t('حفظ', 'Save')}</span>{s.dirty && <span className="h-1.5 w-1.5 rounded-full bg-saffron" aria-label="unsaved" />}</button>
        {p.mode === 'code' && <button className="btn btn-primary" onClick={() => { runActive(); setBottom('output'); s.setView({ bottomOpen: true }); }} disabled={!file || !RUNNABLE.has(file.lang) || s.run.running} title={file && RUNNABLE.has(file.lang) ? 'Ctrl+Enter' : t('التشغيل متاح لـ Python وJS وTS', 'Run is available for Python, JS and TS')}><Play size={14} />{t('تشغيل', 'Run')}</button>}
        <div className="ms-auto flex items-center gap-0.5">
          <button className="btn btn-ghost btn-icon" onClick={() => s.undo()} disabled={!s.past.length} aria-label={t('تراجع', 'Undo')} title="Ctrl+Z"><Undo2 size={15} /></button>
          <button className="btn btn-ghost btn-icon" onClick={() => s.redo()} disabled={!s.future.length} aria-label={t('إعادة', 'Redo')} title="Ctrl+Y"><Redo2 size={15} /></button>
          <button className="btn btn-ghost btn-icon" onClick={() => setModal('import')} aria-label={t('استيراد', 'Import')} title={t('استيراد', 'Import')}><Upload size={15} /></button>
          <button className="btn btn-ghost btn-icon" onClick={() => setModal('export')} aria-label={t('تصدير', 'Export')} title={t('تصدير', 'Export')}><Download size={15} /></button>
          <button className="btn btn-ghost btn-icon" onClick={() => setModal('share')} aria-label={t('مشاركة', 'Share')} title={t('مشاركة', 'Share')}><Share2 size={15} /></button>
          {!narrow && <>
            <span className="mx-0.5 h-5 w-px bg-line" />
            <button className={`btn btn-ghost btn-icon ${v.left ? 'text-synapse' : ''}`} onClick={() => s.setView({ left: !v.left })} aria-label={t('الشريط الجانبي', 'Sidebar')} title="Ctrl+B"><PanelLeft size={15} className="rtl:-scale-x-100" /></button>
            {p.mode === 'code' && <button className="btn btn-ghost btn-icon" onClick={() => s.setView({ maximized: v.maximized ? null : 'map' })} aria-label={t('تبديل العرض', 'Toggle layout')} title={t('الكود والخريطة جنبًا إلى جنب / الخريطة فقط', 'Side by side / map only')}><Columns2 size={15} /></button>}
            <button className={`btn btn-ghost btn-icon ${v.bottomOpen ? 'text-synapse' : ''}`} onClick={() => s.setView({ bottomOpen: !v.bottomOpen })} aria-label={t('اللوحة السفلية', 'Bottom panel')} title="Ctrl+J"><PanelBottom size={15} /></button>
            <button className={`btn btn-ghost btn-icon ${v.right ? 'text-synapse' : ''}`} onClick={() => s.setView({ right: !v.right })} aria-label={t('اللوحة اليمنى', 'Side panel')}><PanelRight size={15} className="rtl:-scale-x-100" /></button>
          </>}
          <button className="btn btn-ghost btn-icon" onClick={() => s.setSettings({ theme: s.settings.theme === 'dark' ? 'light' : 'dark' })} aria-label={t('الوضع الليلي/النهاري', 'Dark/light mode')}>{s.settings.theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}</button>
          <button className="btn btn-ghost btn-icon" onClick={() => s.setSettings({ lang: s.settings.lang === 'ar' ? 'en' : 'ar' })} aria-label="language"><Languages size={15} /></button>
          <a className="btn btn-ghost btn-icon" href="#/settings" aria-label={t('الإعدادات', 'Settings')}><Cog size={15} /></a>
        </div>
      </header>

      {narrow && (
        <div className="flex border-b border-line bg-panel" role="tablist">
          {p.mode === 'code' && <button role="tab" aria-selected={mobilePane === 'code'} className="tab flex-1" onClick={() => setMobilePane('code')}>{t('الكود', 'Code')}</button>}
          <button role="tab" aria-selected={mobilePane === 'map'} className="tab flex-1" onClick={() => setMobilePane('map')}>{t('الخريطة', 'Map')}</button>
          <button className="tab" onClick={() => s.setView({ left: !v.left })}>{t('الملفات', 'Files')}</button>
          <button className="tab" onClick={() => s.setView({ right: !v.right })}>{t('اللوحات', 'Panels')}</button>
        </div>
      )}

      <div className="relative flex min-h-0 flex-1">
        {v.left && (
          <aside className={`${narrow ? 'absolute inset-y-0 start-0 z-30 w-[85%] max-w-[300px] shadow-2xl' : 'w-[250px] shrink-0'} border-e border-line`}>
            {narrow && <button className="btn btn-ghost btn-icon absolute end-1 top-1 z-20" onClick={() => s.setView({ left: false })} aria-label="close"><X size={15} /></button>}
            <LeftSidebar />
          </aside>
        )}
        <main ref={center} className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1">
            {showCode && file && (
              <section className="flex min-w-0 flex-col" style={{ width: showMap && !narrow ? `${v.split * 100}%` : '100%' }} aria-label={t('محرر الأكواد', 'Code editor')} data-pane="code">
                <div className="flex items-center overflow-x-auto border-b border-line bg-panel">
                  {p.openFiles.filter((x) => p.files.some((f) => f.path === x)).map((path) => (
                    <div key={path} className={`group flex items-center border-e border-line ${path === p.activeFile ? 'bg-ink' : ''}`}>
                      <button className="mono px-2.5 py-1.5 text-[12px]" onClick={() => s.setActiveFile(path)}>{path.split('/').pop()}</button>
                      {p.openFiles.length > 1 && <button className="pe-1.5 text-muted opacity-0 group-hover:opacity-100" aria-label="close tab" onClick={() => s.patchProject({ openFiles: p.openFiles.filter((x) => x !== path), activeFile: path === p.activeFile ? p.openFiles.find((x) => x !== path)! : p.activeFile })}><X size={12} /></button>}
                    </div>
                  ))}
                  <div className="ms-auto flex items-center gap-1 px-2 text-[11.5px] text-muted">
                    {errCount > 0 ? <button className="text-danger" onClick={() => { setBottom('problems'); s.setView({ bottomOpen: true }); }}>● {errCount} {t('خطأ', 'errors')}</button> : <span className="text-ok">● {t('سليم', 'valid')}</span>}
                    <span>{LANG_BY_ID[file.lang]?.name}</span>
                    <button className="px-1" onClick={() => s.setSettings({ fontSize: Math.max(10, s.settings.fontSize - 1) })} aria-label="smaller font">A−</button>
                    <button className="px-1" onClick={() => s.setSettings({ fontSize: Math.min(24, s.settings.fontSize + 1) })} aria-label="larger font">A+</button>
                  </div>
                </div>
                <div className="min-h-0 flex-1">
                  <CodeEditor key={file.path} value={file.content} lang={file.lang} dark={s.settings.editorTheme === 'one-dark' || (s.settings.editorTheme === 'auto' && s.settings.theme === 'dark')}
                    onChange={(c) => s.setCode(file.path, c)} onCursor={onCursor} highlight={highlight} traceLine={traceLine} diagnostics={s.analyses[file.path]?.diagnostics} />
                </div>
              </section>
            )}
            {showCode && showMap && !narrow && file && <div className="gutter-v shrink-0" role="separator" aria-orientation="vertical" onPointerDown={(e) => dragSplit(e, 'x')} />}
            {showMap && (
              <section className="min-w-0 flex-1" aria-label={t('محرر الخرائط', 'Map editor')} data-pane="map">
                <MapCanvas />
              </section>
            )}
          </div>
          {v.bottomOpen && (
            <>
              <div className="gutter-h shrink-0 border-t border-line" role="separator" aria-orientation="horizontal" onPointerDown={(e) => dragSplit(e, 'y')} />
              <div style={{ height: v.bottom }} className="shrink-0">
                <BottomPanel tab={designPreview && bottom === 'output' ? 'problems' : bottom} setTab={setBottom} onJump={(l) => { setJumpLine(l); s.setView({ showCode: true }); setMobilePane('code'); }} />
              </div>
            </>
          )}
        </main>
        {v.right && (
          <aside className={`${narrow ? 'absolute inset-y-0 end-0 z-30 w-[92%] max-w-[380px] shadow-2xl' : 'w-[340px] shrink-0'} flex min-h-0 flex-col border-s border-line bg-panel`}>
            <div className="flex items-center overflow-x-auto border-b border-line" role="tablist">
              {rightTabs.map(([k, l]) => <button key={k} role="tab" aria-selected={right === k} className="tab" onClick={() => setRight(k)}>{l}</button>)}
              {narrow && <button className="btn btn-ghost btn-icon ms-auto" onClick={() => s.setView({ right: false })} aria-label="close"><X size={15} /></button>}
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              {right === 'assistant' && <Assistant seed={seed} />}
              {right === 'props' && <PropertiesPanel />}
              {right === 'explain' && <ExplainPanel onAskAI={askAI} />}
              {right === 'relations' && <RelationsPanel />}
              {right === 'problems' && <ProblemsPanel onJump={(l) => setJumpLine(l)} />}
              {right === 'suggest' && <SuggestionsPanel />}
            </div>
          </aside>
        )}
      </div>

      <DiffModal />
      {modal === 'gen' && <GenerateModal onClose={() => setModal(null)} />}
      {modal === 'import' && <ImportModal onClose={() => setModal(null)} />}
      {modal === 'export' && <ExportMenu onClose={() => setModal(null)} />}
      {modal === 'share' && <ShareModal onClose={() => setModal(null)} />}
    </div>
  );
}
