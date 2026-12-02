import { useEffect, useMemo, useState } from 'react';
import { askText, askConfirm, tell } from './dialogs';
import { Files, FolderTree, Shapes, Network, LayoutTemplate, History, FilePlus2, Trash2, RotateCcw, Save, FileCode2, Folder, Plus } from 'lucide-react';
import { useApp, currentRoot, type Version, type Project } from '../store';
import { useT } from '../i18n';
import { storage } from '../storage';
import { DIAGRAMS, type DiagramId } from '../core/graph';
import { LANGUAGES, langFromFilename, SUPPORT_LABEL } from '../core/languages';
import { addChild, createProject, loadProjectById } from '../actions';
import { MAP_TEMPLATES, templateMap } from '../templates';
import { KindIcon, KIND_NAME, PALETTE } from './kinds';

type Tab = 'files' | 'projects' | 'tools' | 'diagrams' | 'templates' | 'history';

export function LeftSidebar() {
  const t = useT();
  const [tab, setTab] = useState<Tab>('files');
  const tabs: [Tab, typeof Files, string][] = [['files', Files, t('الملفات', 'Files')], ['projects', FolderTree, t('المشاريع', 'Projects')], ['tools', Shapes, t('أدوات الرسم', 'Drawing tools')], ['diagrams', Network, t('المخططات', 'Diagrams')], ['templates', LayoutTemplate, t('القوالب', 'Templates')], ['history', History, t('الإصدارات', 'Versions')]];
  return (
    <div className="flex h-full min-h-0 bg-panel">
      <nav className="flex w-11 shrink-0 flex-col items-center gap-1 border-e border-line py-2" aria-label={t('الشريط الجانبي', 'Sidebar')}>
        {tabs.map(([k, I, l]) => (
          <button key={k} title={l} aria-label={l} aria-pressed={tab === k} className={`btn btn-ghost btn-icon h-9 w-9 ${tab === k ? 'bg-panel2 text-synapse' : 'text-muted'}`} onClick={() => setTab(k)}><I size={17} /></button>
        ))}
      </nav>
      <div className="min-w-0 flex-1 overflow-auto">
        <h2 className="sticky top-0 z-10 border-b border-line bg-panel px-3 py-2 text-[12.5px] font-semibold">{tabs.find((x) => x[0] === tab)![2]}</h2>
        {tab === 'files' && <FilesTab />}
        {tab === 'projects' && <ProjectsTab />}
        {tab === 'tools' && <ToolsTab />}
        {tab === 'diagrams' && <DiagramsTab />}
        {tab === 'templates' && <TemplatesTab />}
        {tab === 'history' && <HistoryTab />}
      </div>
    </div>
  );
}

function FilesTab() {
  const t = useT();
  const s = useApp();
  const p = s.project!;
  const tree = useMemo(() => {
    const groups = new Map<string, string[]>();
    for (const f of p.files) { const d = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : ''; if (!groups.has(d)) groups.set(d, []); groups.get(d)!.push(f.path); }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [p.files]);
  const newFile = async () => {
    const name = await askText(t('اسم الملف مع الامتداد (مثل utils.py)', 'File name with extension (e.g. utils.py)'));
    if (!name) return;
    const l = langFromFilename(name);
    if (!l) { await tell(t('امتداد غير مدعوم', 'Unsupported extension')); return; }
    s.addFile({ path: name.replace(/^\/+/, ''), content: '', lang: l.id });
  };
  return (
    <div className="p-1.5">
      <div className="mb-1 flex gap-1">
        <button className="btn h-7 flex-1" onClick={newFile}><FilePlus2 size={13} />{t('ملف جديد', 'New file')}</button>
      </div>
      {p.mode === 'design' && <p className="px-2 py-1 text-[12px] text-muted">{t('وضع التصميم: الخريطة هي المصدر. ملفات الكود تظهر هنا بعد التحويل.', 'Design mode: the map is the source. Code files appear after conversion.')}</p>}
      {p.mode === 'design' && p.files.length > 0 && <button className="btn mb-1 h-7 w-full" onClick={() => s.patchProject({ mode: 'code' })}>{t('عرض خريطة الكود', 'Show the code map')}</button>}
      {p.mode === 'code' && p.map && <button className="btn mb-1 h-7 w-full" onClick={() => s.patchProject({ mode: 'design' })}>{t('العودة إلى خريطة التصميم', 'Back to the design map')}</button>}
      {tree.map(([dir, paths]) => (
        <div key={dir}>
          {dir && <div className="flex items-center gap-1 px-2 pt-1.5 text-[12px] text-muted"><Folder size={12} />{dir}</div>}
          {paths.map((path) => {
            const f = p.files.find((x) => x.path === path)!;
            const errs = s.analyses[path]?.diagnostics.filter((d) => d.severity === 'error').length || 0;
            return (
              <div key={path} className={`group flex items-center gap-1 rounded-md px-2 py-1 ${p.activeFile === path && p.mode === 'code' ? 'bg-panel2' : 'hover:bg-panel2'}`} style={{ paddingInlineStart: dir ? 18 : 8 }}>
                <button className="flex min-w-0 flex-1 items-center gap-1.5 text-start" onClick={() => { if (p.mode !== 'code') s.patchProject({ mode: 'code' }); s.setActiveFile(path); }}>
                  <FileCode2 size={13} className="shrink-0 text-synapse" /><span className="mono truncate text-[12.5px]">{path.split('/').pop()}</span>
                  <span className="text-[10.5px] text-muted">{LANGUAGES.find((l) => l.id === f.lang)?.name}</span>
                  {errs > 0 && <span className="text-[10.5px] text-danger">●{errs}</span>}
                </button>
                <button className="btn btn-ghost btn-icon h-6 w-6 opacity-0 group-hover:opacity-100" aria-label={t('حذف', 'Delete')} onClick={async () => (await askConfirm(t(`حذف ${path}؟`, `Delete ${path}?`), true)) && s.removeFile(path)}><Trash2 size={12} /></button>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function ProjectsTab() {
  const t = useT();
  const s = useApp();
  const [list, setList] = useState<Project[]>([]);
  useEffect(() => { storage.listProjects().then(setList); }, [s.project?.id, s.dirty]);
  return (
    <div className="space-y-1 p-1.5">
      <div className="flex gap-1">
        <button className="btn h-7 flex-1" onClick={() => createProject({ mode: 'code' })}><Plus size={13} />{t('كود', 'Code')}</button>
        <button className="btn h-7 flex-1" onClick={() => createProject({ mode: 'design' })}><Plus size={13} />{t('خريطة', 'Map')}</button>
      </div>
      {list.map((x) => (
        <button key={x.id} className={`block w-full rounded-md px-2 py-1.5 text-start ${x.id === s.project?.id ? 'bg-panel2' : 'hover:bg-panel2'}`} onClick={() => { location.hash = `#/workspace/${x.id}`; loadProjectById(x.id); }}>
          <span className="block truncate">{x.name}</span>
          <span className="text-[11px] text-muted">{x.mode === 'design' ? t('خريطة', 'map') : `${x.files.length} ${t('ملف', 'files')}`} · {new Date(x.updatedAt).toLocaleDateString()}</span>
        </button>
      ))}
    </div>
  );
}

function ToolsTab() {
  const t = useT();
  const s = useApp();
  const root = currentRoot(s);
  return (
    <div className="p-1.5">
      <p className="px-1.5 pb-1.5 text-[12px] text-muted">{t('اضغط عنصرًا لإضافته كابن للعقدة المحددة.', 'Click an element to add it under the selected node.')}</p>
      <div className="grid grid-cols-2 gap-1">
        {PALETTE.map((k) => (
          <button key={k} className="btn h-8 justify-start" disabled={!root} onClick={() => root && addChild(s.selected || root.id, k)}>
            <KindIcon kind={k} />{t(...(KIND_NAME[k] || [k, k]))}
          </button>
        ))}
      </div>
    </div>
  );
}

function DiagramsTab() {
  const t = useT();
  const s = useApp();
  return (
    <div className="space-y-0.5 p-1.5">
      {DIAGRAMS.map((d) => (
        <button key={d.id} className={`block w-full rounded-md px-2 py-1.5 text-start text-[12.5px] ${s.diagram === d.id ? 'bg-panel2 text-synapse' : 'hover:bg-panel2'}`} onClick={() => useApp.setState({ diagram: d.id as DiagramId })}>{t(d.ar, d.en)}</button>
      ))}
      <div className="mt-3 border-t border-line px-1 pt-2">
        <div className="label">{t('مستوى دعم اللغات', 'Language support')}</div>
        <ul className="space-y-0.5 text-[11.5px]">
          {LANGUAGES.map((l) => <li key={l.id} className="flex justify-between gap-2" title={t(SUPPORT_LABEL[l.support].ar, SUPPORT_LABEL[l.support].en)}><span>{l.name}</span><span className={l.support === 'full' ? 'text-ok' : l.support === 'structural' ? 'text-synapse' : 'text-saffron'}>{l.support === 'full' ? t('كامل', 'Full') : l.support === 'structural' ? t('بنيوي', 'Structural') : t('جزئي + AI', 'Partial + AI')}</span></li>)}
        </ul>
      </div>
    </div>
  );
}

function TemplatesTab() {
  const t = useT();
  return (
    <div className="space-y-1 p-1.5">
      {MAP_TEMPLATES.map((m) => (
        <button key={m.id} className="block w-full rounded-md border border-line px-2 py-1.5 text-start hover:border-synapse" onClick={() => createProject({ name: t(m.ar, m.en), mode: 'design', map: templateMap(m.id) })}>
          <span className="block">{t(m.ar, m.en)}</span><span className="text-[11px] text-muted">{m.level === 'beginner' ? t('مبتدئ', 'Beginner') : t('متوسط', 'Intermediate')}</span>
        </button>
      ))}
      <a className="btn mt-2 w-full justify-center" href="#/templates">{t('مكتبة القوالب كاملة', 'Full template library')}</a>
    </div>
  );
}

function HistoryTab() {
  const t = useT();
  const s = useApp();
  const p = s.project!;
  const [list, setList] = useState<Version[]>([]);
  const reload = () => storage.listVersions(p.id).then(setList);
  useEffect(() => { reload(); }, [p.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveNamed = async () => { const label = await askText(t('اسم الإصدار', 'Version name'), new Date().toLocaleString()); if (label === null) return; await s.save(label || 'v'); reload(); };
  const restore = async (v: Version) => {
    if (!await askConfirm(t('استعادة هذا الإصدار؟ يمكنك التراجع بعدها.', 'Restore this version? You can undo afterwards.'))) return;
    s.pushHistory();
    s.patchProject({ files: v.files, map: v.map, activeFile: v.files[0]?.path || p.activeFile });
    for (const f of v.files) s.analyzeNow(f.path);
  };
  return (
    <div className="space-y-1 p-1.5">
      <div className="flex gap-1">
        <button className="btn h-7 flex-1" onClick={saveNamed}><Save size={13} />{t('حفظ إصدار', 'Save version')}</button>
        <button className="btn h-7" onClick={() => s.undo()} disabled={!s.past.length} title="Ctrl+Z">{t('تراجع', 'Undo')}</button>
        <button className="btn h-7" onClick={() => s.redo()} disabled={!s.future.length} title="Ctrl+Y">{t('إعادة', 'Redo')}</button>
      </div>
      {!list.length && <p className="px-1 text-[12px] text-muted">{t('لا توجد إصدارات محفوظة. يُحفظ إصدار تلقائي كل 10 دقائق من العمل.', 'No saved versions. An automatic version is saved every 10 minutes of work.')}</p>}
      {list.map((v) => (
        <div key={v.id} className="group flex items-center gap-1 rounded-md px-2 py-1 hover:bg-panel2">
          <div className="min-w-0 flex-1"><div className="truncate text-[12.5px]">{v.auto ? t('تلقائي', 'Automatic') : v.label}</div><div className="text-[11px] text-muted">{new Date(v.ts).toLocaleString()}</div></div>
          <button className="btn btn-ghost btn-icon h-6 w-6" title={t('استعادة', 'Restore')} onClick={() => restore(v)}><RotateCcw size={12} /></button>
          <button className="btn btn-ghost btn-icon h-6 w-6 opacity-0 group-hover:opacity-100" title={t('حذف', 'Delete')} onClick={async () => { await storage.deleteVersion(v.id); reload(); }}><Trash2 size={12} /></button>
        </div>
      ))}
    </div>
  );
}
