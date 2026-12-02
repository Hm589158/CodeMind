import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { askConfirm } from '../ui/dialogs';
import { Plus, Upload, Trash2, Copy, Search, Download, FolderInput, Network, Code2, Map as MapIcon, LogOut, KeyRound, ShieldCheck, Loader2 } from 'lucide-react';
import { useApp, type Project } from '../store';
import { useT } from '../i18n';
import { storage } from '../storage';
import { createProject, download } from '../actions';
import { ImportModal } from '../ui/ImportModal';
import { MAP_TEMPLATES, templateMap, CODE_SAMPLES } from '../templates';
import { MiniMapSVG } from '../ui/MiniMapSVG';
import { LANGUAGES, langFromFilename, SUPPORT_LABEL } from '../core/languages';
import { CODEGEN_TARGETS } from '../core/codegen';
import { api, ApiError } from '../api';
import { newId } from '../core/types';
import { Assistant } from '../ui/Assistant';

export function Shell({ children, title, actions }: { children: ReactNode; title: string; actions?: ReactNode }) {
  const t = useT();
  const s = useApp();
  const links: [string, string][] = [['#/dashboard', t('المشاريع', 'Projects')], ['#/templates', t('القوالب', 'Templates')], ['#/learn', t('التعلّم', 'Learn')], ['#/assistant', t('المساعد', 'Assistant')], ['#/guide', t('الدليل', 'Guide')], ['#/help', t('المساعدة', 'Help')], ['#/settings', t('الإعدادات', 'Settings')]];
  const here = location.hash.split('?')[0];
  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-1 border-b border-line bg-panel px-4 py-2">
        <a href="#/" className="flex items-center gap-2 pe-3 font-semibold"><img src="./icon.svg" alt="" width={24} height={24} />CodeMind AI</a>
        <nav className="flex flex-wrap gap-0.5" aria-label="main">{links.map(([h, l]) => <a key={h} href={h} className={`btn btn-ghost ${here === h ? 'text-synapse' : ''}`} aria-current={here === h ? 'page' : undefined}>{l}</a>)}</nav>
        <div className="ms-auto">{s.user ? <span className="flex items-center gap-1 text-[12.5px] text-muted">{s.user.email}<button className="btn btn-ghost btn-icon" onClick={() => api.logout()} aria-label={t('تسجيل الخروج', 'Sign out')}><LogOut size={14} /></button></span> : <a className="btn" href="#/login">{t('تسجيل الدخول', 'Sign in')}</a>}</div>
      </header>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto max-w-6xl px-5 py-6">
          <div className="mb-5 flex flex-wrap items-center gap-2"><h1 className="text-[22px] font-bold">{title}</h1><div className="ms-auto flex flex-wrap gap-2">{actions}</div></div>
          {children}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ dashboard
export function Dashboard() {
  const t = useT();
  const s = useApp();
  const [list, setList] = useState<Project[]>([]);
  const [q, setQ] = useState('');
  const [folder, setFolder] = useState<string>('*');
  const [importing, setImporting] = useState(false);
  const reload = () => storage.listProjects().then(setList);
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
  return (
    <Shell title={t('مشاريعي', 'My projects')} actions={<>
      <button className="btn btn-primary" onClick={() => createProject({ mode: 'code' })}><Code2 size={14} />{t('من كود', 'From code')}</button>
      <button className="btn" onClick={() => createProject({ mode: 'design' })}><MapIcon size={14} />{t('خريطة فارغة', 'Blank map')}</button>
      <button className="btn" onClick={() => setImporting(true)}><Upload size={14} />{t('استيراد', 'Import')}</button>
    </>}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5 rounded-[7px] border border-line bg-panel px-2"><Search size={14} className="text-muted" /><input className="h-8 w-56 bg-transparent outline-none" placeholder={t('بحث في الأسماء والأكواد', 'Search names and code')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <select className="field w-auto" value={folder} onChange={(e) => setFolder(e.target.value)} aria-label={t('المجلد', 'Folder')}>
          <option value="*">{t('كل المجلدات', 'All folders')}</option><option value="">{t('بدون مجلد', 'No folder')}</option>{folders.map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
        <span className="ms-auto flex gap-2">
          <button className="btn" onClick={backup}><Download size={14} />{t('نسخة احتياطية', 'Backup')}</button>
          <label className="btn"><FolderInput size={14} />{t('استعادة', 'Restore')}<input type="file" hidden accept=".json" onChange={(e) => restore(e.target.files?.[0])} /></label>
        </span>
      </div>
      {!list.length && (
        <div className="rounded-xl border border-dashed border-line p-10 text-center">
          <p className="text-[15px]">{t('لا توجد مشاريع بعد على هذا الجهاز.', 'No projects on this device yet.')}</p>
          <p className="mt-1 text-muted">{t('الصق كودًا لتراه كخريطة، أو ابدأ من قالب جاهز.', 'Paste code to see it as a map, or start from a template.')}</p>
          <div className="mt-4 flex justify-center gap-2"><button className="btn btn-primary" onClick={() => setImporting(true)}>{t('لصق أو رفع كود', 'Paste or upload code')}</button><a className="btn" href="#/templates">{t('القوالب', 'Templates')}</a></div>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((p) => (
          <article key={p.id} className="flex flex-col rounded-xl border border-line bg-panel p-3">
            <a href={`#/workspace/${p.id}`} className="block">
              <h2 className="truncate font-semibold">{p.name}</h2>
              <p className="text-[12px] text-muted">{p.mode === 'design' ? t('خريطة تصميم', 'Design map') : `${p.files.length} ${t('ملف', 'files')} · ${[...new Set(p.files.map((f) => LANGUAGES.find((l) => l.id === f.lang)?.name))].join('، ')}`}</p>
              <p className="text-[12px] text-muted">{t('آخر تعديل', 'Updated')} {new Date(p.updatedAt).toLocaleString()}</p>
            </a>
            <div className="mt-3 flex items-center gap-1">
              <input className="field h-7 w-28 text-[12px]" placeholder={t('مجلد', 'Folder')} defaultValue={p.folder || ''} onBlur={async (e) => { await storage.saveProject({ ...p, folder: e.target.value || undefined }); reload(); }} aria-label={t('المجلد', 'Folder')} />
              <button className="btn btn-ghost btn-icon ms-auto" title={t('نسخ المشروع', 'Duplicate')} onClick={async () => { await storage.saveProject({ ...structuredClone(p), id: newId('p'), name: p.name + ' (2)', updatedAt: Date.now(), cloudId: undefined }); reload(); }}><Copy size={14} /></button>
              <button className="btn btn-ghost btn-icon text-danger" title={t('حذف', 'Delete')} onClick={async () => { if (await askConfirm(t(`حذف «${p.name}» نهائيًا؟`, `Delete "${p.name}" permanently?`), true)) { await storage.deleteProject(p.id); if (s.project?.id === p.id) s.closeProject(); reload(); } }}><Trash2 size={14} /></button>
            </div>
          </article>
        ))}
      </div>
      {importing && <ImportModal intoProject={false} onClose={() => { setImporting(false); reload(); }} />}
    </Shell>
  );
}

// ------------------------------------------------------------------ templates
export function Templates() {
  const t = useT();
  const s = useApp();
  const [pick, setPick] = useState(MAP_TEMPLATES[0].id);
  const root = useMemo(() => templateMap(pick), [pick]);
  return (
    <Shell title={t('مكتبة القوالب', 'Template library')}>
      <h2 className="mb-2 font-semibold">{t('هياكل برامج جاهزة (خرائط قابلة للتحويل إلى كود)', 'Program structures (maps that convert to code)')}</h2>
      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <ul className="space-y-1">{MAP_TEMPLATES.map((m) => <li key={m.id}><button className={`w-full rounded-lg border px-3 py-2 text-start ${pick === m.id ? 'border-synapse' : 'border-line'}`} onClick={() => setPick(m.id)}>{t(m.ar, m.en)}<span className="block text-[11.5px] text-muted">{m.level === 'beginner' ? t('مبتدئ', 'Beginner') : t('متوسط', 'Intermediate')}</span></button></li>)}</ul>
        <div className="rounded-xl border border-line bg-panel p-2">
          <MiniMapSVG root={root} rtl={s.settings.lang === 'ar'} level={5} height={380} />
          <div className="flex gap-2 border-t border-line p-2"><button className="btn btn-primary" onClick={() => createProject({ name: root.name, mode: 'design', map: templateMap(pick) })}>{t('استخدم القالب', 'Use template')}</button><span className="self-center text-[12px] text-muted">{t(`يولَّد إلى ${CODEGEN_TARGETS.length} لغات`, `Generates ${CODEGEN_TARGETS.length} languages`)}</span></div>
        </div>
      </div>
      <h2 className="mb-2 mt-8 font-semibold">{t('أمثلة برمجية لكل لغة مدعومة', 'Code samples for every supported language')}</h2>
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {CODE_SAMPLES.map((c) => { const l = langFromFilename(c.file)!; return (
          <button key={c.file} className="rounded-lg border border-line bg-panel px-3 py-2 text-start hover:border-synapse" onClick={() => createProject({ name: `${l.name} sample`, mode: 'code', files: [{ path: c.file, content: c.content, lang: l.id }] })}>
            <span className="mono block">{c.file}</span><span className="text-[11.5px] text-muted">{l.name} · {t(SUPPORT_LABEL[l.support].ar, SUPPORT_LABEL[l.support].en).split(':')[0]}</span>
          </button>); })}
      </div>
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
  const Row = ({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) => <div className="grid gap-1 border-b border-line py-3 sm:grid-cols-[240px_1fr]"><div><div className="font-medium">{label}</div>{hint && <div className="text-[12px] text-muted">{hint}</div>}</div><div>{children}</div></div>;
  return (
    <Shell title={t('الإعدادات', 'Settings')}>
      <section className="rounded-xl border border-line bg-panel px-4">
        <Row label={t('لغة الواجهة', 'Interface language')}><select className="field w-auto" value={st.lang} onChange={(e) => s.setSettings({ lang: e.target.value as 'ar' })}><option value="ar">العربية (RTL)</option><option value="en">English (LTR)</option></select></Row>
        <Row label={t('المظهر', 'Theme')}><select className="field w-auto" value={st.theme} onChange={(e) => s.setSettings({ theme: e.target.value as 'dark' })}><option value="dark">{t('ليلي', 'Dark')}</option><option value="light">{t('نهاري', 'Light')}</option></select></Row>
        <Row label={t('ثيم محرر الأكواد', 'Code editor theme')}><select className="field w-auto" value={st.editorTheme} onChange={(e) => s.setSettings({ editorTheme: e.target.value as 'auto' })}><option value="auto">{t('حسب المظهر', 'Follow theme')}</option><option value="one-dark">One Dark</option><option value="light">{t('فاتح', 'Light')}</option></select></Row>
        <Row label={t('حجم خط المحرر', 'Editor font size')}><input type="range" min={10} max={24} value={st.fontSize} onChange={(e) => s.setSettings({ fontSize: Number(e.target.value) })} /> <span className="mono">{st.fontSize}px</span></Row>
        <Row label={t('الحفظ التلقائي', 'Autosave')} hint={t('يحفظ في المتصفح (IndexedDB) بعد كل تعديل', 'Saves to the browser (IndexedDB) after each edit')}><input type="checkbox" checked={st.autosave} onChange={(e) => s.setSettings({ autosave: e.target.checked })} /></Row>
        <Row label={t('تطبيق تعديلات الخريطة على الكود تلقائيًا', 'Apply map edits to code automatically')} hint={t('عند الإيقاف تظهر معاينة الفرق قبل كل تعديل', 'When off, a diff preview appears before every edit')}><input type="checkbox" checked={st.autoApply} onChange={(e) => s.setSettings({ autoApply: e.target.checked })} /></Row>
        <Row label={t('لغة التوليد الافتراضية', 'Default target language')}><select className="field w-auto" value={st.defaultTarget} onChange={(e) => s.setSettings({ defaultTarget: e.target.value })}>{LANGUAGES.filter((l) => l.codegen).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Row>
      </section>
      <h2 className="mb-2 mt-6 font-semibold">{t('الخصوصية والذكاء الاصطناعي', 'Privacy & AI')}</h2>
      <section className="rounded-xl border border-line bg-panel px-4">
        <Row label={t('إرسال الكود لمزود الذكاء الاصطناعي', 'Send code to the AI provider')} hint={t('معطّل افتراضيًا. التحليل والتحويل والتوليد تعمل محليًا ولا تُرسل شيئًا.', 'Off by default. Analysis, conversion and generation run locally and send nothing.')}><label className="flex items-center gap-2"><input type="checkbox" checked={st.aiConsent} onChange={(e) => s.setSettings({ aiConsent: e.target.checked })} /><ShieldCheck size={14} />{t('أوافق', 'I agree')}</label></Row>
        <Row label={t('عنوان الخادم الخلفي', 'Backend URL')} hint={health}><input className="field ltr" placeholder={t('فارغ = نفس النطاق', 'empty = same origin')} value={st.apiBase} onChange={(e) => s.setSettings({ apiBase: e.target.value })} /></Row>
        <Row label={t('عنوان Ollama المحلي', 'Local Ollama URL')} hint={t('للتشغيل المباشر من المتصفح شغّل Ollama مع OLLAMA_ORIGINS=*', 'For direct browser use run Ollama with OLLAMA_ORIGINS=*')}><input className="field ltr" value={st.ollamaUrl} onChange={(e) => s.setSettings({ ollamaUrl: e.target.value })} /></Row>
        <Row label={t('مفاتيح API', 'API keys')}><a className="btn" href="#/api-keys"><KeyRound size={14} />{t('إدارة المفاتيح', 'Manage keys')}</a></Row>
      </section>
      <h2 className="mb-2 mt-6 font-semibold">{t('التطبيق والبيانات', 'App & data')}</h2>
      <section className="rounded-xl border border-line bg-panel px-4">
        <Row label={t('تثبيت كتطبيق (PWA)', 'Install as app (PWA)')} hint={t('اختياري. الموقع يعمل كاملًا من المتصفح بدون تثبيت.', 'Optional. The site works fully in the browser without installing.')}>
          {installEvt?.prompt ? <button className="btn" onClick={() => installEvt.prompt!()}>{t('تثبيت', 'Install')}</button> : <span className="text-[12.5px] text-muted">{t('غير متاح الآن (مثبت مسبقًا أو المتصفح لا يدعم ذلك من هذا العنوان).', 'Not available now (already installed or not supported from this address).')}</span>}
        </Row>
        <Row label={t('العمل دون اتصال', 'Offline')} hint={t('يعمل دون اتصال: التحرير، الخرائط، التحليل، التوليد، تشغيل JS/TS، الحفظ والتصدير. يحتاج إنترنت: Python (أول مرة)، GitHub، المساعد السحابي، المشاركة.', 'Offline: editing, maps, analysis, generation, JS/TS runs, saving, export. Needs internet: Python (first use), GitHub, cloud AI, sharing.')}><span className={navigator.onLine ? 'text-ok' : 'text-saffron'}>{navigator.onLine ? t('متصل الآن', 'Online now') : t('دون اتصال الآن', 'Offline now')}</span></Row>
        <Row label={t('حذف بيانات هذا الجهاز', 'Delete local data')}><button className="btn text-danger" onClick={async () => { if (await askConfirm(t('سيُحذف كل شيء محفوظ في هذا المتصفح. متابعة؟', 'Everything stored in this browser will be deleted. Continue?'), true)) { await storage.clearAll(); location.reload(); } }}><Trash2 size={14} />{t('حذف كل البيانات المحلية', 'Delete all local data')}</button></Row>
        {s.user && <Row label={t('حذف الحساب', 'Delete account')} hint={t('يحذف الحساب وكل المشاريع السحابية والمفاتيح نهائيًا من الخادم.', 'Permanently deletes your account, cloud projects and keys from the server.')}><button className="btn text-danger" onClick={async () => { if (await askConfirm(t('حذف الحساب نهائيًا؟', 'Delete your account permanently?'), true)) { await api.deleteAccount(); location.hash = '#/'; } }}>{t('حذف حسابي', 'Delete my account')}</button></Row>}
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
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { mode === 'login' ? await api.login(email, pw) : await api.register(email, pw); location.hash = '#/dashboard'; }
    catch (x) { setErr(x instanceof ApiError ? (x.status === 0 || x.message === 'no-backend' ? t('الخادم الخلفي غير متاح في هذه النسخة. الحسابات اختيارية: كل الميزات المحلية تعمل بدونها.', 'The backend is not available in this deployment. Accounts are optional; all local features work without one.') : x.message) : String(x)); }
    setBusy(false);
  };
  return (
    <Shell title={mode === 'login' ? t('تسجيل الدخول', 'Sign in') : t('إنشاء حساب', 'Create account')}>
      <form onSubmit={submit} className="max-w-sm space-y-3 rounded-xl border border-line bg-panel p-5">
        <label className="block"><span className="label">{t('البريد الإلكتروني', 'Email')}</span><input className="field ltr" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="block"><span className="label">{t('كلمة المرور (8 أحرف على الأقل)', 'Password (8+ characters)')}</span><input className="field ltr" type="password" required minLength={8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        {err && <p className="text-[12.5px] text-danger">{err}</p>}
        <button className="btn btn-primary w-full justify-center" disabled={busy}>{busy && <Loader2 size={14} className="animate-spin" />}{mode === 'login' ? t('دخول', 'Sign in') : t('إنشاء الحساب', 'Create account')}</button>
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

export function Plus_() { return <Plus />; }
export { Network };
