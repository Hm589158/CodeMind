import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { askConfirm } from '../../shared/ui/dialogs';
import { Plus, Upload, Trash2, Copy, Search, Download, FolderInput, Code2, Map as MapIcon, LogOut, KeyRound, ShieldCheck, Loader2, Lightbulb, FileCode2, Moon, Sun, Languages, Folder, Menu, X } from 'lucide-react';
import { useApp, type Project } from '../../state/store';
import { useT } from '../../shared/i18n';
import { storage } from '../../state/storage';
import { createProject, download } from '../../state/actions';
import { ImportModal } from '../io/ImportModal';
import { NewCodeModal } from '../projects/NewCodeModal';
import { MAP_TEMPLATES, templateMap, CODE_SAMPLES, IDEA_TEMPLATES, ideaMap } from '../projects/templates';
import { MapPreview } from '../mindmap/MapPreview';
import { LANG_BY_ID, langFromFilename } from '../../core/languages';
import { GEN_TARGETS } from '../../core/codegen';
import { api, ApiError } from '../../shared/api';
import { newId } from '../../core/types';
import { Assistant } from '../assistant/Assistant';
import { LANG_COLORS } from '../../shared/langMeta';

/** Page frame shared by the dashboard, templates, settings and account pages. */
export function Shell({ children, title, actions }: { children: ReactNode; title: string; actions?: ReactNode }) {
  const t = useT();
  const s = useApp();
  const links: [string, string][] = [['#/dashboard', t('مشاريعي', 'My projects')], ['#/templates', t('القوالب', 'Templates')], ['#/learn', t('التعلّم', 'Learn')], ['#/assistant', t('المساعد', 'Assistant')], ['#/guide', t('الدليل', 'Guide')]];
  const here = location.hash.split('?')[0];
  const dark = s.settings.theme === 'dark';
  const [menu, setMenu] = useState(false);
  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="safe-top shrink-0 border-b border-line bg-surface">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-1 px-3 sm:px-4">
          <a href="#/" className="flex shrink-0 items-center gap-2 pe-3 text-[16px] font-bold"><img src="./icon.svg" alt="" width={28} height={28} />CodeMind</a>
          <nav className="hidden gap-0.5 md:flex" aria-label="main">
            {links.map(([h, l]) => <a key={h} href={h} className={`rounded-lg px-3 py-1.5 text-[13.5px] whitespace-nowrap ${here === h ? 'bg-brand-soft font-medium text-brand' : 'text-muted hover:bg-hover hover:text-text'}`} aria-current={here === h ? 'page' : undefined}>{l}</a>)}
          </nav>
          <div className="ms-auto flex items-center gap-1">
            <button className="icon-btn" onClick={() => s.setSettings({ theme: dark ? 'light' : 'dark' })} aria-label={t('المظهر', 'Theme')}>{dark ? <Sun size={17} /> : <Moon size={17} />}</button>
            <button className="icon-btn hidden sm:inline-flex" onClick={() => s.setSettings({ lang: s.settings.lang === 'ar' ? 'en' : 'ar' })} aria-label="language"><Languages size={17} /></button>
            {s.user
              ? <span className="hidden items-center gap-1 text-[12.5px] text-muted md:flex">{s.user.email}<button className="icon-btn" onClick={() => api.logout()} aria-label={t('تسجيل الخروج', 'Sign out')}><LogOut size={16} /></button></span>
              : <a className="btn btn-ghost hidden md:inline-flex" href="#/login">{t('تسجيل الدخول', 'Sign in')}</a>}
            <button className="icon-btn md:hidden" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-label={t('القائمة', 'Menu')}>{menu ? <X size={20} /> : <Menu size={20} />}</button>
          </div>
        </div>
        {menu && (
          <nav className="slide-in border-t border-line px-3 pb-3 pt-2 md:hidden" aria-label="main">
            {links.map(([h, l]) => <a key={h} href={h} onClick={() => setMenu(false)} className={`menu-item ${here === h ? 'bg-brand-soft font-medium text-brand' : ''}`} aria-current={here === h ? 'page' : undefined}>{l}</a>)}
            <div className="my-1 border-t border-line" />
            <button className="menu-item" onClick={() => s.setSettings({ lang: s.settings.lang === 'ar' ? 'en' : 'ar' })}><Languages size={18} />{s.settings.lang === 'ar' ? 'English' : 'العربية'}</button>
            {s.user
              ? <button className="menu-item" onClick={() => api.logout()}><LogOut size={18} />{t('تسجيل الخروج', 'Sign out')} · <span className="truncate text-muted">{s.user.email}</span></button>
              : <a className="menu-item" href="#/login" onClick={() => setMenu(false)}>{t('تسجيل الدخول', 'Sign in')}</a>}
          </nav>
        )}
      </header>
      <main className="min-h-0 flex-1 overflow-auto">
        <div className="safe-bottom mx-auto max-w-6xl px-4 py-6 sm:px-5 sm:py-7">
          <div className="mb-6 flex flex-wrap items-center gap-2"><h1 className="text-[22px] font-bold tracking-tight sm:text-[24px]">{title}</h1><div className="ms-auto flex flex-wrap gap-2">{actions}</div></div>
          {children}
        </div>
      </main>
    </div>
  );
}

// ------------------------------------------------------------------ dashboard
function NewTile({ icon: I, color, title, sub, onClick }: { icon: typeof Plus; color: string; title: string; sub: string; onClick: () => void }) {
  return (
    <button className="card group flex w-full min-w-0 items-center gap-3 p-4 text-start transition hover:border-brand hover:shadow-[var(--shadow-md)]" onClick={onClick}>
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition group-hover:scale-105" style={{ background: `color-mix(in srgb, ${color} 13%, transparent)`, color }}><I size={22} /></span>
      <span className="min-w-0"><span className="block font-semibold">{title}</span><span className="block truncate text-[12.5px] text-muted">{sub}</span></span>
    </button>
  );
}

function ProjectThumb({ p }: { p: Project }) {
  if (p.mode === 'design' && p.map) return <div className="mm-canvas pointer-events-none"><MapPreview root={p.map} level={2} height={150} maxScale={0.7} /></div>;
  const langs = [...new Set(p.files.map((f) => f.lang))];
  return (
    <div className="mm-canvas flex h-[150px] flex-col justify-center gap-1.5 px-5">
      {p.files.slice(0, 4).map((f) => <div key={f.path} className="mono flex items-center gap-2 truncate text-[12px] text-muted"><FileCode2 size={14} style={{ color: LANG_COLORS[f.lang] }} />{f.path}</div>)}
      {p.files.length > 4 && <div className="text-[11.5px] text-muted">+{p.files.length - 4}</div>}
      {!p.files.length && <div className="text-[12px] text-muted">—</div>}
      <div className="mt-1 flex gap-1">{langs.map((l) => <span key={l} className="chip" style={{ borderColor: LANG_COLORS[l], color: LANG_COLORS[l] }}>{LANG_BY_ID[l]?.name || l}</span>)}</div>
    </div>
  );
}

export function Dashboard() {
  const t = useT();
  const s = useApp();
  const [list, setList] = useState<Project[]>([]);
  const [q, setQ] = useState('');
  const [folder, setFolder] = useState<string>('*');
  const [importing, setImporting] = useState(false);
  const [newCode, setNewCode] = useState(false);
  const reload = () => storage.listProjects().then((l) => setList(l.sort((a, b) => b.updatedAt - a.updatedAt)));
  useEffect(() => { reload(); }, []);
  const folders = [...new Set(list.map((p) => p.folder).filter(Boolean))] as string[];
  const shown = list.filter((p) => (folder === '*' || (p.folder || '') === folder) && (!q || p.name.toLowerCase().includes(q.toLowerCase()) || p.files.some((f) => f.path.includes(q) || f.content.includes(q))));
  const backup = async () => download(`codemind-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ format: 'codemind-backup', version: 1, projects: await storage.listProjects() }), 'application/json');
  const restore = (f?: File) => f && f.text().then(async (txt) => {
    const j = JSON.parse(txt);
    const ps: Project[] = j.format === 'codemind-backup' ? j.projects : j.format === 'codemind' && j.project ? [j.project] : [];
    for (const p of ps) await storage.saveProject({ ...p, id: list.some((x) => x.id === p.id) ? newId('p') : p.id });
    reload();
  });
  const lang = s.settings.lang;
  return (
    <Shell title={t('مشاريعي', 'My projects')} actions={<>
      <button className="btn" onClick={backup}><Download size={15} />{t('نسخة احتياطية', 'Backup')}</button>
      <label className="btn cursor-pointer"><FolderInput size={15} />{t('استعادة', 'Restore')}<input type="file" hidden accept=".json" onChange={(e) => restore(e.target.files?.[0])} /></label>
    </>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <NewTile icon={Lightbulb} color="#22A06B" title={t('خريطة أفكار جديدة', 'New idea map')} sub={t('ابدأ بفكرة مركزية وفرّعها', 'Start with a central idea and branch out')} onClick={() => createProject({ name: t('خريطة أفكار', 'Idea map'), mode: 'design' })} />
        <NewTile icon={Code2} color="#4F7DF3" title={t('خريطة من كود', 'Map from code')} sub={t('اختر اللغة ثم اكتب أو الصق كودًا', 'Pick a language, then write or paste code')} onClick={() => setNewCode(true)} />
        <NewTile icon={Upload} color="#8E5BE8" title={t('استيراد', 'Import')} sub={t('ملفات، ZIP، GitHub، XMind، OPML', 'Files, ZIP, GitHub, XMind, OPML')} onClick={() => setImporting(true)} />
      </div>

      <div className="mt-6 flex items-center gap-3 overflow-x-auto pb-1">
        <span className="shrink-0 text-[13px] font-medium text-muted">{t('ابدأ من قالب:', 'Start from a template:')}</span>
        {IDEA_TEMPLATES.slice(0, 4).map((m) => <button key={m.id} className="chip shrink-0 py-1 hover:border-brand hover:text-text" onClick={() => createProject({ name: t(m.ar, m.en), mode: 'design', map: ideaMap(m.id, lang) })}>{t(m.ar, m.en)}</button>)}
        <a className="tap-target shrink-0 text-[13px] font-medium text-brand" href="#/templates">{t('كل القوالب', 'All templates')}</a>
      </div>

      <div className="mb-4 mt-8 flex flex-wrap items-center gap-2">
        <h2 className="text-[16px] font-semibold">{t('الأحدث', 'Recent')}</h2>
        <div className="ms-auto flex items-center gap-2">
          <div className="flex h-9 items-center gap-1.5 rounded-[9px] border border-line bg-surface px-2.5"><Search size={15} className="text-muted" /><input className="w-48 bg-transparent text-[13.5px] outline-none" placeholder={t('بحث في المشاريع والأكواد', 'Search projects and code')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
          {folders.length > 0 && (
            <select className="field w-auto" value={folder} onChange={(e) => setFolder(e.target.value)} aria-label={t('المجلد', 'Folder')}>
              <option value="*">{t('كل المجلدات', 'All folders')}</option><option value="">{t('بدون مجلد', 'No folder')}</option>{folders.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
          )}
        </div>
      </div>
      {!list.length && (
        <div className="card border-dashed p-12 text-center">
          <p className="text-[16px] font-medium">{t('لا توجد مشاريع بعد على هذا الجهاز.', 'No projects on this device yet.')}</p>
          <p className="mt-1 text-muted">{t('أنشئ خريطة أفكار أو الصق كودًا لتراه كخريطة.', 'Create an idea map, or paste code to see it as a map.')}</p>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((p) => (
          <article key={p.id} className="card group overflow-hidden transition hover:border-brand/60 hover:shadow-[var(--shadow-md)]">
            <a href={`#/workspace/${p.id}`} className="block border-b border-line"><ProjectThumb p={p} /></a>
            <div className="flex items-start gap-2 p-3">
              <a href={`#/workspace/${p.id}`} className="min-w-0 flex-1">
                <h3 className="flex items-center gap-1.5 truncate font-semibold">{p.mode === 'design' ? <MapIcon size={15} className="shrink-0 text-[#22A06B]" /> : <Code2 size={15} className="shrink-0 text-[#4F7DF3]" />}{p.name}</h3>
                <p className="mt-0.5 text-[12px] text-muted">{new Date(p.updatedAt).toLocaleString()}{p.folder ? ` · ${p.folder}` : ''}</p>
              </a>
              <div className="flex opacity-60 transition group-hover:opacity-100">
                <button className="icon-btn" title={t('نقل إلى مجلد', 'Move to folder')} onClick={async () => { const f = prompt(t('اسم المجلد', 'Folder name'), p.folder || ''); if (f === null) return; await storage.saveProject({ ...p, folder: f || undefined }); reload(); }}><Folder size={15} /></button>
                <button className="icon-btn" title={t('نسخ المشروع', 'Duplicate')} onClick={async () => { await storage.saveProject({ ...structuredClone(p), id: newId('p'), name: p.name + ' (2)', updatedAt: Date.now(), cloudId: undefined }); reload(); }}><Copy size={15} /></button>
                <button className="icon-btn hover:text-danger" title={t('حذف', 'Delete')} onClick={async () => { if (await askConfirm(t(`حذف «${p.name}» نهائيًا؟`, `Delete "${p.name}" permanently?`), true)) { await storage.deleteProject(p.id); reload(); } }}><Trash2 size={15} /></button>
              </div>
            </div>
          </article>
        ))}
      </div>
      {importing && <ImportModal intoProject={false} onClose={() => { setImporting(false); reload(); }} />}
      {newCode && <NewCodeModal onClose={() => setNewCode(false)} />}
    </Shell>
  );
}

// ------------------------------------------------------------------ templates
export function Templates() {
  const t = useT();
  const s = useApp();
  const [tab, setTab] = useState<'ideas' | 'programs' | 'samples'>('ideas');
  const lang = s.settings.lang;
  const ideas = useMemo(() => IDEA_TEMPLATES.map((m) => ({ m, root: ideaMap(m.id, lang) })), [lang]);
  const programs = useMemo(() => MAP_TEMPLATES.map((m) => ({ m, root: templateMap(m.id) })), []);
  return (
    <Shell title={t('القوالب', 'Templates')}>
      <div className="seg mb-6" role="tablist">
        <button role="tab" aria-selected={tab === 'ideas'} onClick={() => setTab('ideas')}><Lightbulb size={15} />{t('خرائط أفكار', 'Idea maps')}</button>
        <button role="tab" aria-selected={tab === 'programs'} onClick={() => setTab('programs')}><MapIcon size={15} />{t('هياكل برامج', 'Program maps')}</button>
        <button role="tab" aria-selected={tab === 'samples'} onClick={() => setTab('samples')}><FileCode2 size={15} />{t('أمثلة كود', 'Code samples')}</button>
      </div>
      {tab !== 'samples' && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(tab === 'ideas' ? ideas.map(({ m, root }) => ({ id: m.id, title: t(m.ar, m.en), sub: t('خريطة حرة', 'Free-form map'), root, make: () => createProject({ name: t(m.ar, m.en), mode: 'design', map: ideaMap(m.id, lang) }) }))
            : programs.map(({ m, root }) => ({ id: m.id, title: t(m.ar, m.en), sub: m.level === 'beginner' ? t('مبتدئ · قابل للتوليد كود', 'Beginner · generates code') : t('متوسط · قابل للتوليد كود', 'Intermediate · generates code'), root, make: () => createProject({ name: t(m.ar, m.en), mode: 'design', map: templateMap(m.id) }) })))
            .map((x) => (
              <button key={x.id} className="card group overflow-hidden text-start transition hover:border-brand hover:shadow-[var(--shadow-md)]" onClick={x.make}>
                <div className="mm-canvas pointer-events-none border-b border-line"><MapPreview root={x.root} level={5} height={180} maxScale={0.75} /></div>
                <div className="flex items-center justify-between gap-2 p-3">
                  <span><span className="block font-semibold">{x.title}</span><span className="text-[12px] text-muted">{x.sub}</span></span>
                  <span className="btn btn-primary h-8 opacity-0 transition group-hover:opacity-100"><Plus size={14} />{t('استخدم', 'Use')}</span>
                </div>
              </button>
            ))}
        </div>
      )}
      {tab === 'samples' && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {CODE_SAMPLES.map((c) => { const l = langFromFilename(c.file); if (!l) return null; return (
            <button key={c.file} className="card p-4 text-start transition hover:border-brand hover:shadow-[var(--shadow-md)]" onClick={() => createProject({ name: `${l.name} sample`, mode: 'code', files: [{ path: c.file, content: c.content, lang: l.id }] })}>
              <span className="flex items-center gap-2 font-semibold"><span className="h-3 w-3 rounded-full" style={{ background: LANG_COLORS[l.id] }} />{l.name}</span>
              <span className="mono mt-1 block text-[12px] text-muted">{c.file} · {c.content.split('\n').length} {t('سطر', 'lines')}</span>
            </button>); })}
        </div>
      )}
    </Shell>
  );
}

// ------------------------------------------------------------------ settings
export function SettingsPage() {
  const t = useT();
  const s = useApp();
  const st = s.settings;
  const [installEvt, setInstallEvt] = useState<Event & { prompt?: () => void } | null>((window as unknown as { __pwaPrompt?: Event & { prompt?: () => void } }).__pwaPrompt || null);
  const [health, setHealth] = useState<string>('…');
  useEffect(() => { const h = (e: Event) => { e.preventDefault(); setInstallEvt(e as Event & { prompt?: () => void }); }; window.addEventListener('beforeinstallprompt', h); return () => window.removeEventListener('beforeinstallprompt', h); }, []);
  useEffect(() => { api.health().then((h) => setHealth(h ? `✓ ${t('متصل', 'connected')} (v${h.version}) · AI: ${h.ai.join(', ') || t('لا يوجد مزود مضبوط', 'no provider configured')}` : t('غير متصل — الميزات السحابية معطلة', 'not reachable — cloud features disabled'))); }, [st.apiBase]); // eslint-disable-line react-hooks/exhaustive-deps
  // a row is a <label> for its field (so screen readers name it); rows holding buttons/links stay plain
  const Row = ({ label, children, hint, plain }: { label: string; children: ReactNode; hint?: string; plain?: boolean }) => { const Tag = plain ? 'div' : 'label'; return <Tag className="grid gap-1 border-b border-line py-3 sm:grid-cols-[240px_1fr]"><div><div className="font-medium">{label}</div>{hint && <div className="text-[12px] text-muted">{hint}</div>}</div><div>{children}</div></Tag>; };
  return (
    <Shell title={t('الإعدادات', 'Settings')}>
      <section className="rounded-xl border border-line bg-panel px-4">
        <Row label={t('لغة الواجهة', 'Interface language')}><select className="field w-auto" value={st.lang} onChange={(e) => s.setSettings({ lang: e.target.value as 'ar' })}><option value="ar">العربية (RTL)</option><option value="en">English (LTR)</option></select></Row>
        <Row label={t('المظهر', 'Theme')}><select className="field w-auto" value={st.theme} onChange={(e) => s.setSettings({ theme: e.target.value as 'dark' })}><option value="dark">{t('ليلي', 'Dark')}</option><option value="light">{t('نهاري', 'Light')}</option></select></Row>
        <Row label={t('ثيم محرر الأكواد', 'Code editor theme')}><select className="field w-auto" value={st.editorTheme} onChange={(e) => s.setSettings({ editorTheme: e.target.value as 'auto' })}><option value="auto">{t('حسب المظهر', 'Follow theme')}</option><option value="one-dark">One Dark</option><option value="light">{t('فاتح', 'Light')}</option></select></Row>
        <Row label={t('حجم خط المحرر', 'Editor font size')}><input type="range" min={10} max={24} value={st.fontSize} onChange={(e) => s.setSettings({ fontSize: Number(e.target.value) })} /> <span className="mono">{st.fontSize}px</span></Row>
        <Row label={t('الحفظ التلقائي', 'Autosave')} hint={t('يحفظ في المتصفح (IndexedDB) بعد كل تعديل', 'Saves to the browser (IndexedDB) after each edit')}><input type="checkbox" checked={st.autosave} onChange={(e) => s.setSettings({ autosave: e.target.checked })} /></Row>
        <Row label={t('تطبيق تعديلات الخريطة على الكود تلقائيًا', 'Apply map edits to code automatically')} hint={t('عند الإيقاف تظهر معاينة الفرق قبل كل تعديل', 'When off, a diff preview appears before every edit')}><input type="checkbox" checked={st.autoApply} onChange={(e) => s.setSettings({ autoApply: e.target.checked })} /></Row>
        <Row label={t('اللغة الافتراضية للمشاريع الجديدة', 'Default language for new projects')}><select className="field w-auto" value={st.defaultTarget} onChange={(e) => s.setSettings({ defaultTarget: e.target.value })}>{GEN_TARGETS.map((id) => <option key={id} value={id}>{LANG_BY_ID[id]?.name || id}</option>)}</select></Row>
      </section>
      <h2 className="mb-2 mt-6 font-semibold">{t('الخصوصية والذكاء الاصطناعي', 'Privacy & AI')}</h2>
      <section className="rounded-xl border border-line bg-panel px-4">
        <Row label={t('إرسال الكود لمزود الذكاء الاصطناعي', 'Send code to the AI provider')} hint={t('معطّل افتراضيًا. التحليل والتحويل والتوليد تعمل محليًا ولا تُرسل شيئًا.', 'Off by default. Analysis, conversion and generation run locally and send nothing.')}><label className="flex items-center gap-2"><input type="checkbox" checked={st.aiConsent} onChange={(e) => s.setSettings({ aiConsent: e.target.checked })} /><ShieldCheck size={14} />{t('أوافق', 'I agree')}</label></Row>
        <Row label={t('عنوان الخادم الخلفي', 'Backend URL')} hint={health}><input className="field ltr" placeholder={t('فارغ = نفس النطاق', 'empty = same origin')} value={st.apiBase} onChange={(e) => s.setSettings({ apiBase: e.target.value })} /></Row>
        <Row label={t('عنوان Ollama المحلي', 'Local Ollama URL')} hint={t('للتشغيل المباشر من المتصفح شغّل Ollama مع OLLAMA_ORIGINS=*', 'For direct browser use run Ollama with OLLAMA_ORIGINS=*')}><input className="field ltr" value={st.ollamaUrl} onChange={(e) => s.setSettings({ ollamaUrl: e.target.value })} /></Row>
        <Row plain label={t('مفاتيح API', 'API keys')}><a className="btn" href="#/api-keys"><KeyRound size={14} />{t('إدارة المفاتيح', 'Manage keys')}</a></Row>
      </section>
      <h2 className="mb-2 mt-6 font-semibold">{t('التطبيق والبيانات', 'App & data')}</h2>
      <section className="rounded-xl border border-line bg-panel px-4">
        <Row plain label={t('الإصدار', 'Version')} hint={t('يتحدّث الموقع تلقائيًا عند نشر إصدار جديد', 'The site updates itself when a new version is published')}><span className="font-mono text-[12.5px]" dir="ltr">{__APP_VERSION__}</span></Row>
        <Row plain label={t('تثبيت كتطبيق (PWA)', 'Install as app (PWA)')} hint={t('اختياري. الموقع يعمل كاملًا من المتصفح بدون تثبيت.', 'Optional. The site works fully in the browser without installing.')}>
          {installEvt?.prompt ? <button className="btn" onClick={() => installEvt.prompt!()}>{t('تثبيت', 'Install')}</button> : <span className="text-[12.5px] text-muted">{t('غير متاح الآن (مثبت مسبقًا أو المتصفح لا يدعم ذلك من هذا العنوان).', 'Not available now (already installed or not supported from this address).')}</span>}
        </Row>
        <Row plain label={t('العمل دون اتصال', 'Offline')} hint={t('يعمل دون اتصال: التحرير، الخرائط، التحليل، التوليد، تشغيل JavaScript، الحفظ والتصدير. يحتاج إنترنت: Python (أول مرة)، GitHub، المساعد السحابي، المشاركة.', 'Offline: editing, maps, analysis, generation, JavaScript runs, saving, export. Needs internet: Python (first use), GitHub, cloud AI, sharing.')}><span className={navigator.onLine ? 'text-ok' : 'text-saffron'}>{navigator.onLine ? t('متصل الآن', 'Online now') : t('دون اتصال الآن', 'Offline now')}</span></Row>
        <Row plain label={t('حذف بيانات هذا الجهاز', 'Delete local data')}><button className="btn text-danger" onClick={async () => { if (await askConfirm(t('سيُحذف كل شيء محفوظ في هذا المتصفح. متابعة؟', 'Everything stored in this browser will be deleted. Continue?'), true)) { await storage.clearAll(); location.reload(); } }}><Trash2 size={14} />{t('حذف كل البيانات المحلية', 'Delete all local data')}</button></Row>
        {s.user && <Row plain label={t('حذف الحساب', 'Delete account')} hint={t('يحذف الحساب وكل المشاريع السحابية والمفاتيح نهائيًا من الخادم.', 'Permanently deletes your account, cloud projects and keys from the server.')}><button className="btn text-danger" onClick={async () => { if (await askConfirm(t('حذف الحساب نهائيًا؟', 'Delete your account permanently?'), true)) { await api.deleteAccount(); location.hash = '#/'; } }}>{t('حذف حسابي', 'Delete my account')}</button></Row>}
      </section>
    </Shell>
  );
}

// ------------------------------------------------------------------ auth
export function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const t = useT();
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  // check up front whether the optional server is there (it is not on static hosting such as GitHub Pages)
  const [backend, setBackend] = useState<'checking' | 'up' | 'down'>('checking');
  useEffect(() => { api.health().then((h) => setBackend(h ? 'up' : 'down')); }, []);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { mode === 'login' ? await api.login(email, pw) : await api.register(email, pw); location.hash = '#/dashboard'; }
    catch (x) { setErr(x instanceof ApiError ? (x.status === 0 || x.message === 'no-backend' ? t('الخادم الخلفي غير متاح في هذه النسخة. الحسابات اختيارية: كل الميزات المحلية تعمل بدونها.', 'The backend is not available in this deployment. Accounts are optional; all local features work without one.') : x.message) : String(x)); }
    setBusy(false);
  };
  return (
    <Shell title={mode === 'login' ? t('تسجيل الدخول', 'Sign in') : t('إنشاء حساب', 'Create account')}>
      {backend === 'down' && (
        <div className="mb-4 max-w-sm rounded-xl border border-warn/40 bg-warn/10 p-4 text-[13.5px] leading-6" role="status">
          <p className="font-semibold">{t('الحسابات غير متاحة هنا', 'Accounts are not available here')}</p>
          <p className="text-muted">{t('هذه النسخة تعمل دون خادم، لذا لا يمكن إنشاء حساب. لا تحتاج حسابًا: مشاريعك تُحفظ في متصفحك وكل ميزات الخرائط والكود تعمل.', 'This copy runs without the CodeMind server, so accounts cannot be created. You do not need one: your projects are saved in your browser and every map and code feature works.')}</p>
          <a className="btn btn-primary mt-3" href="#/dashboard">{t('اذهب إلى مشاريعي', 'Go to my projects')}</a>
        </div>
      )}
      <form onSubmit={submit} className={`max-w-sm space-y-3 rounded-xl border border-line bg-panel p-5 ${backend === 'down' ? 'pointer-events-none opacity-50' : ''}`} aria-disabled={backend === 'down'}>
        <label className="block"><span className="label">{t('البريد الإلكتروني', 'Email')}</span><input className="field ltr" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="block"><span className="label">{t('كلمة المرور (8 أحرف على الأقل)', 'Password (8+ characters)')}</span><input className="field ltr" type="password" required minLength={8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        {err && <p className="text-[12.5px] text-danger">{err}</p>}
        <button className="btn btn-primary w-full justify-center" disabled={busy || backend === 'down'}>{busy && <Loader2 size={14} className="animate-spin" />}{mode === 'login' ? t('دخول', 'Sign in') : t('إنشاء الحساب', 'Create account')}</button>
        <p className="text-[12.5px] text-muted">{mode === 'login' ? <a className="underline" href="#/signup">{t('ليس لديك حساب؟ أنشئ واحدًا', 'No account? Create one')}</a> : <a className="underline" href="#/login">{t('لديك حساب؟ سجّل الدخول', 'Have an account? Sign in')}</a>}</p>
        <p className="text-[12px] text-muted">{t('الحساب مطلوب فقط للتخزين السحابي والمشاركة والمساعد السحابي.', 'An account is only needed for cloud storage, sharing and the cloud assistant.')}</p>
      </form>
    </Shell>
  );
}

// ------------------------------------------------------------------ api keys
export function ApiKeysPage() {
  const t = useT();
  const s = useApp();
  const [keys, setKeys] = useState<{ provider: string; last4: string; updatedAt: string }[] | null>(null);
  const [prov, setProv] = useState<{ id: string; name: string; configured: boolean }[]>([]);
  const [err, setErr] = useState('');
  const [form, setForm] = useState({ provider: 'anthropic', key: '' });
  const load = async () => {
    try { setProv(await api.providers()); if (s.user) setKeys(await api.listKeys()); setErr(''); }
    catch (e) { setErr(e instanceof ApiError && (e.status === 0 || e.message === 'no-backend') ? t('الخادم الخلفي غير متاح في هذه النسخة.', 'The backend is not available in this deployment.') : String((e as Error).message)); }
  };
  useEffect(() => { load(); }, [s.user]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Shell title={t('إدارة مفاتيح API', 'API key management')}>
      <p className="mb-4 max-w-2xl leading-7 text-muted">{t('تُخزَّن المفاتيح على الخادم مشفرة (AES-256-GCM) ولا تُعاد إلى المتصفح أبدًا — تظهر هنا آخر 4 أحرف فقط. يمكن لمدير الخادم أيضًا ضبط مفاتيح عامة عبر متغيرات البيئة.', 'Keys are stored encrypted on the server (AES-256-GCM) and never sent back to the browser — only the last 4 characters are shown. Server admins can also set shared keys via environment variables.')}</p>
      {err && <p className="mb-3 text-saffron">{err}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-xl border border-line bg-panel p-4">
          <h2 className="mb-2 font-semibold">{t('المزودون', 'Providers')}</h2>
          {prov.map((p) => <div key={p.id} className="flex justify-between border-b border-line py-1.5"><span>{p.name}</span><span className={p.configured ? 'text-ok' : 'text-muted'}>{p.configured ? t('مضبوط على الخادم', 'Configured on server') : '—'}</span></div>)}
        </section>
        <section className="rounded-xl border border-line bg-panel p-4">
          <h2 className="mb-2 font-semibold">{t('مفاتيحي', 'My keys')}</h2>
          {!s.user ? <p className="text-muted">{t('سجّل الدخول لحفظ مفاتيحك الخاصة.', 'Sign in to store your own keys.')}</p> : <>
            {keys?.map((k) => <div key={k.provider} className="flex items-center gap-2 border-b border-line py-1.5"><span>{k.provider}</span><span className="mono text-muted">••••{k.last4}</span><button className="btn btn-ghost btn-icon ms-auto" aria-label="delete" onClick={async () => { await api.deleteKey(k.provider); load(); }}><Trash2 size={13} /></button></div>)}
            <form className="mt-3 space-y-2" onSubmit={async (e) => { e.preventDefault(); try { await api.setKey(form.provider, form.key); setForm({ ...form, key: '' }); load(); } catch (x) { setErr(String((x as Error).message)); } }}>
              <select className="field" value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })}><option value="anthropic">Anthropic (Claude)</option><option value="openai">OpenAI</option><option value="gemini">Google Gemini</option></select>
              <input className="field ltr" type="password" autoComplete="off" placeholder="sk-…" value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value })} required />
              <button className="btn btn-primary">{t('حفظ المفتاح', 'Save key')}</button>
            </form>
          </>}
        </section>
      </div>
    </Shell>
  );
}

export function AssistantPage() {
  const t = useT();
  return (
    <Shell title={t('المساعد الذكي', 'AI assistant')}>
      <p className="mb-3 text-muted">{t('للعمل على كود مشروع افتح المساعد من داخل مساحة العمل؛ هنا يمكنك السؤال أو توليد خريطة أو برنامج من فكرة.', 'To work on project code open the assistant inside the workspace; here you can ask questions or turn an idea into a map or a program.')}</p>
      <div className="h-[70vh] overflow-hidden rounded-xl border border-line bg-panel"><Assistant /></div>
    </Shell>
  );
}

