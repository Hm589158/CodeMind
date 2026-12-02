import { useEffect, useState } from 'react';
import { ArrowLeftRight, Moon, Sun, Languages } from 'lucide-react';
import { useApp } from '../store';
import { useT } from '../i18n';
import { CodeEditor } from '../ui/CodeEditor';
import { MiniMapSVG } from '../ui/MiniMapSVG';
import { engine } from '../engine/client';
import type { CNode } from '../core/types';
import { LANGUAGES, SUPPORT_LABEL } from '../core/languages';
import { createProject } from '../actions';
import { generate } from '../core/codegen';

const DEMO = `def classify(score):
    # letter grade for one score
    if score >= 90:
        return "A"
    elif score >= 60:
        return "pass"
    else:
        return "fail"

scores = [95, 72, 40]
for s in scores:
    print(s, classify(s))
`;

export function Landing() {
  const t = useT();
  const s = useApp();
  const [code, setCode] = useState(DEMO);
  const [root, setRoot] = useState<CNode | null>(null);
  const [ms, setMs] = useState(0);
  const [errs, setErrs] = useState(0);
  const [js, setJs] = useState('');
  useEffect(() => {
    const h = setTimeout(async () => {
      const a = await engine.analyze(code, 'python', 'demo.py');
      setRoot(a.root); setMs(a.stats.ms); setErrs(a.diagnostics.filter((d) => d.severity === 'error').length);
      setJs(generate(a.root, { lang: 'javascript', sourceLang: 'python', comments: true }).main);
    }, 250);
    return () => clearTimeout(h);
  }, [code]);
  const rtl = s.settings.lang === 'ar';
  const dark = s.settings.theme === 'dark';
  return (
    <div className="h-full overflow-auto">
      <header className="mx-auto flex max-w-6xl items-center gap-3 px-5 py-4">
        <a href="#/" className="flex items-center gap-2 text-[17px] font-semibold"><img src="./icon.svg" alt="" width={28} height={28} />CodeMind AI</a>
        <nav className="ms-auto flex items-center gap-1 text-[13.5px]">
          <a className="btn btn-ghost" href="#/learn">{t('تعلّم', 'Learn')}</a>
          <a className="btn btn-ghost" href="#/templates">{t('القوالب', 'Templates')}</a>
          <a className="btn btn-ghost" href="#/guide">{t('الدليل', 'Guide')}</a>
          <button className="btn btn-ghost btn-icon" onClick={() => s.setSettings({ theme: dark ? 'light' : 'dark' })} aria-label="theme">{dark ? <Sun size={15} /> : <Moon size={15} />}</button>
          <button className="btn btn-ghost btn-icon" onClick={() => s.setSettings({ lang: rtl ? 'en' : 'ar' })} aria-label="language"><Languages size={15} /></button>
          {s.user ? <a className="btn" href="#/dashboard">{s.user.email}</a> : <a className="btn" href="#/login">{t('تسجيل الدخول', 'Sign in')}</a>}
          <a className="btn btn-primary" href="#/dashboard">{t('افتح مساحة العمل', 'Open workspace')}</a>
        </nav>
      </header>

      <section className="mx-auto max-w-6xl px-5 pb-10 pt-6">
        <h1 className="max-w-3xl text-[clamp(28px,4.4vw,48px)] font-bold leading-[1.15] tracking-tight">
          {t('اكتب الكود، وشاهد منطقه يتفرّع أمامك.', 'Write code. Watch its logic branch out.')}
        </h1>
        <p className="mt-3 max-w-2xl text-[16px] leading-8 text-muted">
          {t('CodeMind يقرأ الكود بمحلل نحوي حقيقي (Tree-sitter) ويحوّله إلى خريطة ذهنية قابلة للتحرير — وأي تعديل على الخريطة يعود كتعديل دقيق على الكود. جرّب المحرر أدناه: عدّل الشرط أو أضف حلقة.', 'CodeMind reads code with a real parser (Tree-sitter) and turns it into an editable mind map — and every edit on the map returns as a precise code change. Try the editor below: change a condition or add a loop.')}
        </p>

        <div className="mt-7 grid overflow-hidden rounded-2xl border border-line bg-panel lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
          <div className="flex min-h-[340px] flex-col border-b border-line lg:border-b-0 lg:border-e">
            <div className="flex items-center gap-2 border-b border-line px-3 py-2 text-[12px] text-muted"><span className="mono">demo.py</span><span className="ms-auto">{errs ? <span className="text-danger">● {errs} {t('خطأ نحوي', 'syntax error')}</span> : <span className="text-ok">● {t('تم التحليل في', 'parsed in')} {ms} ms</span>}</span></div>
            <div className="min-h-0 flex-1"><CodeEditor value={code} lang="python" dark={dark} onChange={setCode} /></div>
          </div>
          <div className="relative min-h-[340px] bg-ink p-2">
            <MiniMapSVG root={root} rtl={rtl} level={4} height={380} />
            <span className="absolute start-3 top-2 flex items-center gap-1 text-[12px] text-muted"><ArrowLeftRight size={12} />{t('خريطة حية — المستوى 4 من 5', 'Live map — detail level 4 of 5')}</span>
          </div>
        </div>
        <details className="mt-3 rounded-lg border border-line bg-panel px-3 py-2">
          <summary className="cursor-pointer text-[13px] text-muted">{t('ونفس الخريطة مولَّدة كـ JavaScript (تحويل حتمي بدون ذكاء اصطناعي)', 'And the same map generated as JavaScript (deterministic, no AI)')}</summary>
          <pre className="mono mt-2 overflow-auto text-[12.5px] ltr" style={{ textAlign: 'left' }}>{js}</pre>
        </details>
        <div className="mt-6 flex flex-wrap gap-2">
          <button className="btn btn-primary h-10 px-4 text-[14px]" onClick={() => createProject({ name: t('مشروعي الأول', 'My first project'), mode: 'code', lang: 'python', content: code })}>{t('افتح هذا الكود في مساحة العمل', 'Open this code in the workspace')}</button>
          <button className="btn h-10 px-4 text-[14px]" onClick={() => createProject({ name: t('خريطة جديدة', 'New map'), mode: 'design' })}>{t('صمّم برنامجًا من خريطة فارغة', 'Design a program from a blank map')}</button>
        </div>
      </section>

      <section className="border-t border-line bg-panel">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-12 md:grid-cols-3">
          <div><h2 className="text-[17px] font-semibold">{t('من الكود إلى الخريطة', 'Code to map')}</h2><p className="mt-2 leading-7 text-muted">{t('خمسة مستويات تفصيل، من فكرة البرنامج إلى شرح كل سطر، و15 نوع مخطط: انسيابي، أصناف UML، تسلسلي، استدعاءات، تدفق بيانات، شجرة AST وغيرها.', 'Five detail levels — from the big idea to every line — and 15 diagram types: flowcharts, UML classes, sequence, call graphs, data flow, AST and more.')}</p></div>
          <div><h2 className="text-[17px] font-semibold">{t('من الخريطة إلى الكود', 'Map to code')}</h2><p className="mt-2 leading-7 text-muted">{t('صمّم البرنامج بصريًا ثم ولّده بلغة Python أو JavaScript أو TypeScript أو Java أو C++ أو Go أو C#، مع اختبارات وتنبيه للمعلومات الناقصة قبل الاعتماد.', 'Design visually, then generate Python, JavaScript, TypeScript, Java, C++, Go or C# — with tests, and a check for missing information before you accept.')}</p></div>
          <div><h2 className="text-[17px] font-semibold">{t('تعلّم بالرؤية', 'Learn by seeing')}</h2><p className="mt-2 leading-7 text-muted">{t('شغّل البرنامج خطوة بخطوة: تضيء العقدة الحالية ويظهر تغيّر قيم المتغيرات من تنفيذ حقيقي داخل المتصفح، مع تمارين تُصحَّح تلقائيًا.', 'Step through programs: the current node lights up and variable values change from a real in-browser execution, with auto-graded exercises.')}</p></div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-12">
        <h2 className="text-[20px] font-semibold">{t('اللغات المدعومة ومستوى الدعم الفعلي', 'Supported languages and real support level')}</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[560px] text-[13.5px]">
            <thead><tr className="border-b border-line text-start text-muted"><th className="py-2 text-start font-normal">{t('اللغة', 'Language')}</th><th className="text-start font-normal">{t('التحليل', 'Analysis')}</th><th className="text-start font-normal">{t('توليد الكود', 'Code generation')}</th><th className="text-start font-normal">{t('التشغيل في المتصفح', 'Runs in browser')}</th></tr></thead>
            <tbody>
              {LANGUAGES.map((l) => (
                <tr key={l.id} className="border-b border-line/60">
                  <td className="py-1.5 font-medium">{l.name}</td>
                  <td className={l.support === 'heuristic' ? 'text-saffron' : 'text-ok'}>{l.support === 'heuristic' ? t('جزئي بالأنماط + AI', 'Partial (patterns) + AI') : 'Tree-sitter AST'}</td>
                  <td className={l.codegen ? 'text-ok' : 'text-muted'}>{l.codegen ? t('حتمي', 'Deterministic') : t('عبر المساعد الذكي', 'Via AI assistant')}</td>
                  <td className={l.run ? 'text-ok' : 'text-muted'}>{l.run === 'pyodide' ? t('نعم (Pyodide، يتطلب الإنترنت أول مرة)', 'Yes (Pyodide, internet on first use)') : l.run ? t('نعم، دون اتصال', 'Yes, offline') : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[12.5px] text-muted">{t(SUPPORT_LABEL.full.ar, SUPPORT_LABEL.full.en)} · {t(SUPPORT_LABEL.structural.ar, SUPPORT_LABEL.structural.en)}</p>
        </div>
      </section>
      <footer className="border-t border-line px-5 py-6 text-center text-[12.5px] text-muted">
        CodeMind AI · <a className="underline" href="#/help">{t('مركز المساعدة', 'Help center')}</a> · <a className="underline" href="#/guide">{t('دليل الاستخدام', 'User guide')}</a>
      </footer>
    </div>
  );
}
