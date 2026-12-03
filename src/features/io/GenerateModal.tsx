import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, XCircle, AlertTriangle, Info, Copy, Download, Play } from 'lucide-react';
import { useApp, currentRoot } from '../../state/store';
import { useT } from '../../shared/i18n';
import { GEN_TARGETS, checkMap, type GenResult } from '../../core/codegen';
import { LangDot } from '../../shared/ui/LanguagePicker';
import { PROGRAMMING, WEB, langName } from '../../shared/langMeta';
import { buildPreview } from '../preview/preview';
import { Eye } from 'lucide-react';
import { engine } from '../../engine/client';
import { download, languageName, sourceLangOf, zipLib } from '../../state/actions';
import { langFromFilename } from '../../core/languages';
import { CodeEditor } from '../editor/CodeEditor';
import { Modal } from '../../shared/ui/Modal';
import { runCode, RUNNABLE, canRun } from '../../runtime/runner';

export function GenerateModal({ onClose }: { onClose: () => void }) {
  const t = useT();
  const s = useApp();
  const p = s.project!;
  const root = currentRoot(s)!;
  const src = p.mode === 'code' ? s.analyses[p.activeFile]?.language : sourceLangOf(root);
  const code = p.mode === 'code';
  // translating: start with a language different from the file's own; generating: the project's chosen target
  // HTML / CSS hold no program logic: they only convert into each other
  const webSrc = src === 'html' || src === 'css';
  const initial = webSrc ? (src === 'html' ? 'css' : 'html')
    : (GEN_TARGETS as readonly string[]).includes(p.targetLang) && !(code && p.targetLang === src) ? p.targetLang : code && src === 'python' ? 'javascript' : 'python';
  const [lang, setLang] = useState<string>(initial);
  const [showPreview, setShowPreview] = useState(false);
  const web = lang === 'html' || lang === 'css';
  const [comments, setComments] = useState(true);
  const [tests, setTests] = useState(true);
  const [res, setRes] = useState<GenResult | null>(null);
  const [tab, setTab] = useState(0);
  const [valid, setValid] = useState<number | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [runOut, setRunOut] = useState('');
  const issues = useMemo(() => checkMap(root), [root]);
  const errors = issues.filter((i) => i.severity === 'error');

  useEffect(() => {
    let alive = true;
    setValid(null); setRunOut('');
    setShowPreview(false);
    engine.generate(root, { lang: lang as never, comments, tests, sourceLang: src, title: p.name }).then(async (r) => {
      if (!alive) return;
      setRes(r); setTab(0);
      const a = await engine.analyze(r.main, langFromFilename(r.mainPath)?.id || lang, 'generated');
      if (alive) setValid(a.diagnostics.filter((d) => d.severity === 'error').length);
    });
    return () => { alive = false; };
  }, [lang, comments, tests]); // eslint-disable-line react-hooks/exhaustive-deps

  const all = [...issues, ...(res?.issues || [])];
  const accept = () => {
    if (!res) return;
    const folder = p.mode === 'code' ? `generated/${lang}/` : '';
    for (const f of res.files) useApp.getState().addFile({ path: folder + f.path, content: f.content, lang: langFromFilename(f.path)?.id || lang });
    useApp.getState().patchProject({ targetLang: lang, mode: 'code', activeFile: folder + res.mainPath });
    useApp.getState().setActiveFile(folder + res.mainPath);
    setAccepted(true);
    onClose();
  };
  const zip = async () => {
    if (!res) return;
    const z = new (await zipLib())();
    for (const f of res.files) z.file(f.path, f.content);
    download(`${p.name.replace(/\s+/g, '_')}_${lang}.zip`, await z.generateAsync({ type: 'blob' }));
  };
  const tryRun = async () => {
    if (!res) return;
    setRunOut(t('جارٍ التشغيل…', 'Running…'));
    // Java, Kotlin, C# and C++ are tried out as JavaScript generated from the same map
    const direct = RUNNABLE.has(lang);
    const code = direct ? res.main : (await engine.generate(root, { lang: 'javascript', tests: false, sourceLang: src, title: p.name })).main;
    const r = await runCode(direct ? lang : 'javascript', code, { onStatus: () => setRunOut(t('جارٍ تحميل Python…', 'Loading Python…')) });
    setRunOut((r.stdout || '') + (r.error ? `\n⚠ ${r.error}` : '') + (direct ? '' : `\nⓘ ${t('جُرّب البرنامج بلغة JavaScript المولّدة من الخريطة نفسها.', 'Tried out as JavaScript generated from the same map.')}`));
  };
  const I = { error: XCircle, warning: AlertTriangle, assumption: Info } as const;
  const file = res?.files[tab];
  return (
    <Modal wide="xl" title={code ? t(`ترجمة ${p.activeFile.split('/').pop()} إلى لغة أخرى`, `Translate ${p.activeFile.split('/').pop()} to another language`) : t('توليد الكود من الخريطة', 'Generate code from the map')} onClose={onClose}
      footer={<>
        {src && src !== lang && <span className="me-auto text-[12px] text-muted">{t(`ترجمة من ${languageName(src)} إلى ${languageName(lang)}: راجع التحذيرات قبل الاعتماد.`, `Translating ${languageName(src)} → ${languageName(lang)}: review the warnings before accepting.`)}</span>}
        <button className="btn" onClick={() => res && navigator.clipboard.writeText(file?.content || '')}><Copy size={14} />{t('نسخ', 'Copy')}</button>
        <button className="btn" onClick={zip}><Download size={14} />ZIP</button>
        {canRun(lang) && <button className="btn" onClick={tryRun}><Play size={14} />{t('تجربة التشغيل', 'Test run')}</button>}
        {lang === 'html' && <button className={`btn ${showPreview ? 'border-brand text-brand' : ''}`} onClick={() => setShowPreview(!showPreview)} aria-pressed={showPreview}><Eye size={14} />{t('معاينة', 'Preview')}</button>}
        <button className="btn btn-primary" onClick={accept} disabled={!res || accepted}>{t('اعتماد الكود في المشروع', 'Accept into project')}</button>
      </>}>
      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <div className="space-y-3">
          <div role="radiogroup" aria-label={t('اللغة المستهدفة', 'Target language')}>
            <div className="label">{code ? t('ترجم إلى', 'Translate to') : t('ولّد الكود بلغة', 'Generate code in')}</div>
            <div className="text-[11px] uppercase tracking-wide text-muted">{t('لغات البرمجة', 'Programming')}</div>
            <div className="mt-1 grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-2">
              {PROGRAMMING.map((id) => <LangChip key={id} id={id} on={lang === id} src={src === id} pick={setLang} disabled={webSrc} />)}
            </div>
            {webSrc && <p className="mt-1 text-[11.5px] text-muted">{t('ملفات HTML و CSS لا تحتوي منطقًا برمجيًا، لذا تتحول إلى صفحة أو تنسيق فقط.', 'HTML and CSS files hold no program logic, so they convert into a page or a stylesheet only.')}</p>}
            <div className="mt-2 text-[11px] uppercase tracking-wide text-muted">{t('الويب', 'Web')}</div>
            <div className="mt-1 grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-2">
              {WEB.map((id) => <LangChip key={id} id={id} on={lang === id} src={src === id} pick={setLang} />)}
            </div>
            {web && <p className="mt-1.5 text-[12px] text-muted">{lang === 'html' ? t('صفحة ويب: الأفكار تصبح أقسامًا وقوائم، والبرامج تعمل داخل الصفحة، وعناصر HTML تبقى كما هي.', 'A web page: ideas become sections and lists, programs run inside the page, HTML elements stay as they are.') : t('ملف تنسيق: قواعد CSS من الخريطة، أو تنسيق الصفحة المولّدة.', 'A stylesheet: the CSS rules in the map, or the style of the generated page.')}</p>}
          </div>
          {!web && <label className="flex items-center gap-2"><input type="checkbox" checked={comments} onChange={(e) => setComments(e.target.checked)} />{t('تعليقات توضيحية من أوصاف العقد', 'Comments from node descriptions')}</label>}
          {!web && <label className="flex items-center gap-2"><input type="checkbox" checked={tests} onChange={(e) => setTests(e.target.checked)} />{t('توليد ملف اختبارات (من حقل الاختبارات)', 'Generate test file (from node tests)')}</label>}
          <div className="flex items-center gap-2 text-[12.5px]">
            {valid === null ? <span className="text-muted">{t('جارٍ التحقق…', 'Validating…')}</span> : valid === 0
              ? <span className="chip text-ok"><CheckCircle2 size={13} />{t('صحيح نحويًا (Tree-sitter)', 'Syntax valid (Tree-sitter)')}</span>
              : <span className="chip text-danger"><XCircle size={13} />{valid} {t('خطأ نحوي', 'syntax error(s)')}</span>}
          </div>
          <div>
            <div className="label">{t('المعلومات الناقصة والافتراضات', 'Missing information & assumptions')} ({all.length})</div>
            {errors.length > 0 && <p className="mb-1 text-[12px] text-danger">{t('أكمل العناصر المعلّمة بالأحمر في الخريطة؛ وإلا سيعمل الكود بقيم افتراضية.', 'Complete the red items in the map, otherwise defaults will be used.')}</p>}
            <div className="max-h-[40vh] space-y-1 overflow-auto">
              {all.length === 0 && <p className="text-[12px] text-muted">{t('لا توجد — الخريطة مكتملة.', 'None — the map is complete.')}</p>}
              {all.map((i, k) => { const Ic = I[i.severity]; return (
                <button key={k} className="flex w-full items-start gap-1.5 rounded px-1.5 py-1 text-start text-[12px] hover:bg-panel2" onClick={() => i.nodeId && s.select(i.nodeId)}>
                  <Ic size={13} className={`mt-0.5 shrink-0 ${i.severity === 'error' ? 'text-danger' : i.severity === 'warning' ? 'text-saffron' : 'text-synapse'}`} />{i.message}
                </button>); })}
            </div>
          </div>
        </div>
        <div className="flex min-h-[55vh] flex-col overflow-hidden rounded-lg border border-line">
          <div className="flex border-b border-line bg-panel2" role="tablist">{res?.files.map((f, i) => <button key={f.path} role="tab" aria-selected={tab === i} className="tab mono" onClick={() => setTab(i)}>{f.path}</button>)}</div>
          <div className="min-h-0 flex-1">
            {showPreview && res
              ? <iframe title={t('معاينة الصفحة', 'Page preview')} sandbox="allow-scripts allow-modals allow-forms" className="h-full min-h-[50vh] w-full border-0 bg-white"
                  srcDoc={buildPreview(res.files.map((f) => ({ path: f.path, content: f.content, lang: langFromFilename(f.path)?.id || lang })), { path: res.mainPath, content: res.main, lang: 'html' }).html} />
              : file && <CodeEditor key={file.path + lang} value={file.content} lang={langFromFilename(file.path)?.id || lang} dark={s.settings.theme === 'dark'} readOnly />}
          </div>
          {runOut && <pre className="mono max-h-40 overflow-auto border-t border-line bg-ink p-2 text-[12px] ltr">{runOut}</pre>}
        </div>
      </div>
    </Modal>
  );
}

function LangChip({ id, on, src, pick, disabled }: { id: string; on: boolean; src: boolean; pick: (id: string) => void; disabled?: boolean }) {
  return (
    <button role="radio" aria-checked={on} onClick={() => pick(id)} disabled={disabled}
      className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-start text-[13px] transition ${on ? 'border-brand bg-brand-soft font-semibold text-brand' : 'border-line hover:bg-hover'}`}>
      <LangDot id={id} /><span className="truncate">{langName(id)}</span>{src && <span className="ms-auto text-[10.5px] font-normal text-muted">src</span>}
    </button>
  );
}
