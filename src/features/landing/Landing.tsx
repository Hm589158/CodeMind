import { useEffect, useRef, useState } from 'react';
import { Moon, Sun, Languages, FileCode2, Lightbulb, Network, Wand2, Play, GraduationCap, ArrowLeft, ArrowRight, Keyboard, Presentation } from 'lucide-react';
import { useApp } from '../../state/store';
import { useT } from '../../shared/i18n';
import { LazyCodeEditor as CodeEditor } from '../editor/LazyCodeEditor';
import { MapPreview } from '../mindmap/MapPreview';
import { engine } from '../../engine/client';
import type { CNode } from '../../core/types';
import { LANGUAGES } from '../../core/languages';
import { createProject } from '../../state/actions';
import { generate, type Target } from '../../core/codegen';
import { LANG_COLORS } from '../../shared/langMeta';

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

const DEMO_LANGS: [Target | 'html' | 'css', string][] = [['python', 'Python'], ['javascript', 'JavaScript'], ['java', 'Java'], ['kotlin', 'Kotlin'], ['csharp', 'C#'], ['cpp', 'C++'], ['html', 'HTML'], ['css', 'CSS']];

const WEB_DEMO: Record<'html' | 'css', string> = {
  html: `<!DOCTYPE html>
<html>
  <head>
    <title>Shop</title>
    <link rel="stylesheet" href="style.css">
  </head>
  <body>
    <header>
      <h1>Shop</h1>
      <nav><a href="#">Home</a><a href="#">Cart</a></nav>
    </header>
    <main>
      <section class="product">
        <h2>Coffee</h2>
        <p>Fresh beans</p>
        <button class="buy">Buy</button>
      </section>
    </main>
  </body>
</html>
`,
  css: `:root { --brand: #5b5bd6; }

body { margin: 0; font-family: system-ui, sans-serif; }

header { display: flex; justify-content: space-between; }

.product { padding: 16px; border-radius: 12px; }

.buy { background: var(--brand); color: white; }

@media (max-width: 600px) {
  header { flex-direction: column; }
}
`,
};

export function Landing() {
  const t = useT();
  const s = useApp();
  const [lang, setLang] = useState<Target | 'html' | 'css'>('python');
  const program = useRef<{ root: CNode; lang: Target } | null>(null);
  const [code, setCode] = useState(DEMO);
  const [root, setRoot] = useState<CNode | null>(null);
  const [ms, setMs] = useState(0);
  const [dims, setDims] = useState(() => (typeof window !== "undefined" && window.innerWidth >= 1024 ? 460 : 380));
  useEffect(() => { const f = () => setDims(window.innerWidth >= 1024 ? 460 : 380); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []);
  useEffect(() => {
    const h = setTimeout(async () => {
      try {
        const a = await engine.analyze(code, lang, 'demo'); setRoot(a.root); setMs(a.stats.ms);
        if (lang !== 'html' && lang !== 'css') program.current = { root: a.root, lang };
      } catch { /* keep last map */ }
    }, 220);
    return () => clearTimeout(h);
  }, [code, lang]);
  const switchLang = (to: Target | 'html' | 'css') => {
    if (to === lang || !root) return;
    if (to === 'html' || to === 'css') setCode(WEB_DEMO[to]);   // web languages show their own example
    else if (program.current) setCode(generate(program.current.root, { lang: to, sourceLang: program.current.lang, comments: true }).main);
    setLang(to);
  };
  const rtl = s.settings.lang === 'ar';
  const dark = s.settings.theme === 'dark';
  const Arrow = rtl ? ArrowLeft : ArrowRight;

  return (
    <div className="h-full overflow-auto bg-canvas">
      <header className="safe-top sticky top-0 z-20 border-b border-line/70 bg-surface/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-2 px-5 max-[360px]:px-3">
          <a href="#/" className="flex shrink-0 items-center gap-2.5 text-[17px] font-bold max-[360px]:gap-1.5 max-[360px]:text-[15px]"><img src="./icon.svg" alt="" width={30} height={30} />CodeMind</a>
          <nav className="ms-auto flex min-w-0 items-center gap-1 text-[13.5px] max-[360px]:gap-0">
            <a className="btn btn-ghost hidden sm:inline-flex" href="#/templates">{t('القوالب', 'Templates')}</a>
            <a className="btn btn-ghost hidden sm:inline-flex" href="#/learn">{t('تعلّم', 'Learn')}</a>
            <a className="btn btn-ghost hidden md:inline-flex" href="#/guide">{t('الدليل', 'Guide')}</a>
            <button className="icon-btn" onClick={() => s.setSettings({ theme: dark ? 'light' : 'dark' })} aria-label={t('المظهر', 'Theme')}>{dark ? <Sun size={17} /> : <Moon size={17} />}</button>
            <button className="icon-btn" onClick={() => s.setSettings({ lang: rtl ? 'en' : 'ar' })} aria-label="language"><Languages size={17} /></button>
            <a className="btn btn-primary max-[360px]:px-2.5" href="#/dashboard">{t('ابدأ الآن', 'Get started')}</a>
          </nav>
        </div>
      </header>

      <main>
      {/* ------------------------------------------------ hero */}
      <section className="mx-auto max-w-6xl px-5 pb-8 pt-14 text-center">
        <span className="chip mx-auto border-brand/30 bg-brand-soft text-brand">{t('خرائط ذهنية للكود · 8 لغات', 'Mind maps for code · 8 languages')}</span>
        <h1 className="mx-auto mt-5 max-w-4xl text-[clamp(30px,5vw,56px)] font-bold leading-[1.12] tracking-tight">
          {t('افهم أي كود في نظرة واحدة.', 'Understand any code at a glance.')}<br />
          <span className="bg-gradient-to-l from-[#7A4FD9] to-[#4F7DF3] bg-clip-text text-transparent">{t('وصمّم برامجك كخريطة ذهنية.', 'Design programs as mind maps.')}</span>
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-[16.5px] leading-8 text-muted">
          {t('الصق الكود فيتحوّل إلى خريطة ذهنية ملوّنة تتفرّع فيها الأصناف والدوال والشروط والحلقات. عدّل الخريطة فيتعدّل الكود، أو ابدأ بفكرة وولّد منها كودًا بأي من اللغات الثماني.',
            'Paste code and watch it become a colourful mind map of classes, functions, conditions and loops. Edit the map and the code follows — or start from an idea and generate code in any of the eight languages.')}
        </p>
        <div className="mx-auto mt-8 grid max-w-3xl gap-3 sm:grid-cols-2">
          <button className="card group flex items-start gap-3 p-4 text-start transition hover:border-brand hover:shadow-[var(--shadow-md)]" onClick={() => createProject({ name: t('مشروع من كود', 'Project from code'), mode: 'code', lang, content: code })}>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#4F7DF3]/12 text-[#4F7DF3]"><FileCode2 size={22} /></span>
            <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold">{t('ابدأ من الكود', 'Start from code')}</span><span className="mt-0.5 block text-[13px] text-muted">{t('الصق كودًا أو افتح ملفات أو مستودع GitHub', 'Paste code, open files or a GitHub repo')}</span></span>
            <Arrow size={18} className="mt-3 text-muted transition group-hover:text-brand" />
          </button>
          <button className="card group flex items-start gap-3 p-4 text-start transition hover:border-brand hover:shadow-[var(--shadow-md)]" onClick={() => createProject({ name: t('خريطة أفكار', 'Idea map'), mode: 'design' })}>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#22A06B]/12 text-[#22A06B]"><Lightbulb size={22} /></span>
            <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold">{t('ابدأ من فكرة', 'Start from an idea')}</span><span className="mt-0.5 block text-[13px] text-muted">{t('خريطة فارغة تفرّع منها أفكارك', 'A blank map to branch out your ideas')}</span></span>
            <Arrow size={18} className="mt-3 text-muted transition group-hover:text-brand" />
          </button>
        </div>
      </section>

      {/* ------------------------------------------------ live demo */}
      <section className="mx-auto max-w-6xl px-5 pb-16">
        <div className="overflow-hidden rounded-3xl border border-line bg-surface shadow-[var(--shadow-lg)]">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
            <div className="hidden gap-1.5 sm:flex" aria-hidden><span className="h-3 w-3 rounded-full bg-[#FF5F57]" /><span className="h-3 w-3 rounded-full bg-[#FEBC2E]" /><span className="h-3 w-3 rounded-full bg-[#28C840]" /></div>
            <div className="seg mm-scroll max-w-full overflow-x-auto sm:ms-2" role="tablist" aria-label={t('لغة العرض', 'Demo language')}>
              {DEMO_LANGS.map(([id, name]) => <button key={id} role="tab" aria-selected={lang === id} onClick={() => switchLang(id)}>{name}</button>)}
            </div>
            <span className="ms-auto text-[12px] text-muted">{t('تحليل حي', 'Live analysis')} · {ms.toFixed(0)} ms</span>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,0.75fr)_minmax(0,1.5fr)] [&>*]:min-w-0">
            <div className="h-[340px] border-b border-line lg:h-[460px] lg:border-b-0 lg:border-e"><CodeEditor value={code} lang={lang} dark={dark} onChange={setCode} /></div>
            <div className="mm-canvas relative h-[380px] lg:h-[460px]">
              <MapPreview root={root} level={3} height={dims} maxScale={1} />
            </div>
          </div>
        </div>
        <p className="mt-3 text-center text-[13px] text-muted">{t('غيّر الكود أو اللغة — الخريطة تتحدّث فورًا، والتحويل بين اللغات حتمي دون ذكاء اصطناعي.', 'Change the code or the language — the map updates instantly, and translation is deterministic, no AI.')}</p>
      </section>

      {/* ------------------------------------------------ features */}
      <section className="border-y border-line bg-surface" aria-labelledby="features-title">
        <h2 id="features-title" className="sr-only">{t('المزايا', 'Features')}</h2>
        <div className="mx-auto grid max-w-6xl gap-6 px-5 py-14 sm:grid-cols-2 lg:grid-cols-3">
          {([
            [Network, '#4F7DF3', t('من الكود إلى الخريطة', 'Code → map'), t('محلل نحوي حقيقي يبني خريطة بخمسة مستويات تفصيل، ويربط كل فكرة بسطرها في الكود.', 'A real parser builds a map with five levels of detail, linking each topic to its line of code.')],
            [Wand2, '#8E5BE8', t('من الخريطة إلى الكود', 'Map → code'), t('صمّم البرنامج بالأفكار ثم ولّده بلغة Python أو JavaScript أو Java أو Kotlin أو C# أو C++ مع اختبارات، أو صفحة ويب بـ HTML و CSS.', 'Design with ideas, then generate Python, JavaScript, Java, Kotlin, C# or C++ with tests — or a web page with HTML and CSS.')],
            [Keyboard, '#F0803C', t('تحرير سلس', 'Fluid editing'), t('Tab للفروع، Enter للأفكار، اسحب لإعادة الترتيب، ألوان وأيقونات وملاحظات وعلاقات.', 'Tab for branches, Enter for ideas, drag to reorganise, colours, icons, notes and relationships.')],
            [Play, '#22A06B', t('شغّل وتتبّع', 'Run & trace'), t('شغّل Python و JavaScript داخل المتصفح وشاهد الفكرة الحالية تضيء خطوة بخطوة.', 'Run Python and JavaScript in the browser and watch the current topic light up step by step.')],
            [Presentation, '#E5484D', t('اعرض أفكارك', 'Present'), t('وضع عرض تقديمي يتنقل بين الفروع الرئيسية، ومخطط تفصيلي، وتصدير PNG و PDF و XMind.', 'Presentation mode across main branches, an outline view, and PNG, PDF and XMind export.')],
            [GraduationCap, '#0EA5B7', t('تعلّم بالرؤية', 'Learn visually'), t('دروس واختبارات قصيرة وتحديات تُصحَّح بالتشغيل الفعلي.', 'Lessons, quizzes and challenges graded by actually running your code.')],
          ] as const).map(([I, c, h, d]) => (
            <div key={h} className="flex gap-3.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ background: `color-mix(in srgb, ${c} 13%, transparent)`, color: c }}><I size={20} /></span>
              <div><h3 className="text-[15.5px] font-semibold">{h}</h3><p className="mt-1 text-[13.5px] leading-6 text-muted">{d}</p></div>
            </div>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------ languages */}
      <section className="mx-auto max-w-6xl px-5 py-14">
        <h2 className="text-center text-[22px] font-bold">{t('ثماني لغات، دعم حقيقي', 'Eight languages, real support')}</h2>
        <div className="mt-7 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {LANGUAGES.map((l) => (
            <div key={l.id} className="card p-4">
              <div className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: LANG_COLORS[l.id] }} /><span className="font-semibold">{l.name}</span></div>
              <ul className="mt-2.5 space-y-1 text-[12.5px] text-muted">
                <li>✓ {t('خريطة من الكود + مزامنة', 'Map from code + sync')}</li>
                <li>✓ {t('توليد من الخريطة', 'Generate from map')}</li>
                <li>✓ {l.id === 'html' ? t('معاينة في المتصفح', 'Preview in browser') : l.id === 'css' ? t('يُطبّق في المعاينة', 'Applied in the preview') : l.id === 'python' || l.id === 'javascript' ? t('تشغيل في المتصفح', 'Run in browser') : t('تشغيل في المتصفح (مترجَم إلى JavaScript)', 'Run in browser (via JavaScript)')}</li>
              </ul>
            </div>
          ))}
        </div>
      </section>

      </main>
      <footer className="border-t border-line px-5 py-7 text-center text-[12.5px] text-muted">
        CodeMind · <a className="tap-target hover:text-text" href="#/help">{t('مركز المساعدة', 'Help center')}</a> · <a className="tap-target hover:text-text" href="#/guide">{t('دليل الاستخدام', 'User guide')}</a>
      </footer>
    </div>
  );
}
