import { useEffect, useMemo, useState } from 'react';
import { askText, askConfirm, tell } from '../../shared/ui/dialogs';
import { Files, FolderTree, Shapes, Network, LayoutTemplate, History, FilePlus2, Trash2, RotateCcw, Save, FileCode2, Folder, Plus } from 'lucide-react';
import { useApp, currentRoot, type Version, type Project } from '../../state/store';
import { useT } from '../../shared/i18n';
import { storage } from '../../state/storage';
import { DIAGRAMS, type DiagramId } from '../../core/diagrams';
import { LANGUAGES, langFromFilename, SUPPORT_LABEL } from '../../core/languages';
import { addChild, createProject, loadProjectById } from '../../state/actions';
import { MAP_TEMPLATES, templateMap } from '../projects/templates';
import { KindIcon, KIND_NAME, PALETTE } from '../../shared/kinds';


/** Files of a code project. */
export function FilesTab() {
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


/** Saved versions of the project. */
export function HistoryTab() {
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
