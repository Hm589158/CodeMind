import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useT } from '../../shared/i18n';
import { Shell } from './Pages';
import { api } from '../../shared/api';
import { createProject } from '../../state/actions';
import type { Project } from '../../state/store';

const GUIDE: { ar: [string, string]; en: [string, string] }[] = [
  { ar: ['البدء', 'من «مشاريعي» اختر «خريطة أفكار جديدة» لتبدأ بفكرة مركزية، أو «خريطة من كود» لتلصق برنامجًا، أو ابدأ من قالب. تُحفظ المشاريع تلقائيًا في متصفحك ولا تحتاج حسابًا.'], en: ['Getting started', 'In My projects choose "New idea map" to start from a central idea, "Map from code" to paste a program, or start from a template. Projects are saved automatically in your browser — no account needed.'] },
  { ar: ['بناء الخريطة بلوحة المفاتيح', 'حدد فكرة ثم: Tab لإضافة فكرة فرعية، Enter لفكرة شقيقة، F2 أو ابدأ الكتابة مباشرة للتحرير، Space للطي، Delete للحذف، والأسهم للتنقل. اسحب أي فكرة وأفلتها فوق أخرى لنقلها.'], en: ['Building a map with the keyboard', 'Select a topic, then: Tab adds a subtopic, Enter a sibling, F2 (or just start typing) edits, Space folds, Delete removes, arrows move around. Drag any topic onto another to move it.'] },
  { ar: ['الشريط العائم', 'عند تحديد فكرة يظهر شريط في أعلى الخريطة: إضافة، تحرير، اللون والشكل، أيقونة، ملاحظة، ربط بفكرة أخرى بسهم علاقة، شرح، تفاصيل، حذف.'], en: ['Contextual toolbar', 'When a topic is selected a toolbar appears at the top of the map: add, edit, colour and shape, icon, note, connect to another topic with a relationship arrow, explain, details, delete.'] },
  { ar: ['من الكود إلى الخريطة', 'في وضع «مقسوم» تكتب الكود ويتحدث الخريطة فورًا. غيّر مستوى التفصيل من 1 (نظرة عامة) إلى 5 (كل سطر). انقر أي سطر لتمييز فكرته، أو انقر أي فكرة لتمييز سطرها. تعديل الفكرة يصبح تعديلًا دقيقًا على الكود مع معاينة الفرق.'], en: ['Code to map', 'In Split view, type code and the map updates instantly. Change the detail level from 1 (overview) to 5 (every line). Click a line to highlight its topic, or a topic to highlight its line. Editing a topic becomes a precise code patch with a diff preview.'] },
  { ar: ['من الخريطة إلى الكود', 'اكتب نص الفكرة مثل «if x > 3» أو «for i from 1 to 10» أو «def add(a: int, b: int) -> int» لتصبح عنصرًا برمجيًا، أو أدرج العنصر من زر «إدراج عنصر برمجي». ثم اختر اللغة من زر اللغة بجانب «توليد الكود»: Python أو JavaScript أو Java أو Kotlin أو C# أو C++، أو HTML و CSS لصفحة ويب.'], en: ['Map to code', 'Type topics such as "if x > 3", "for i from 1 to 10" or "def add(a: int, b: int) -> int" and they become code elements — or insert one from "Insert code element". Then pick the language with the language button next to "Generate code": Python, JavaScript, Java, Kotlin, C# or C++ — or HTML and CSS for a web page.'] },
  { ar: ['أشكال الخريطة والعروض', 'من الشريط السفلي: خريطة متوازنة، فروع لليمين أو لليسار، أو هيكل تنظيمي. ومن القائمة أعلى الخريطة: مخطط انسيابي، أصناف، استدعاءات، تبعيات، تسلسلي، وشبه كود. زر العرض التقديمي يتنقل بين الفروع الرئيسية.'], en: ['Layouts and views', 'From the bottom bar: balanced map, branches right or left, or org chart. From the menu at the top of the map: flowchart, classes, calls, dependencies, sequence and pseudocode. Presentation mode walks through the main branches.'] },
  { ar: ['التشغيل والتتبع', 'زر «تشغيل» (Ctrl+Enter) ينفذ Python و JavaScript داخل بيئة معزولة في المتصفح. من «تتبع التنفيذ» شغّل البرنامج خطوة بخطوة: تضيء الفكرة والسطر وتظهر قيم المتغيرات.'], en: ['Run and trace', 'Run (Ctrl+Enter) executes Python and JavaScript in an isolated in-browser sandbox. In "Execution trace" step through the program: the topic and the line light up and variable values are shown.'] },
  { ar: ['الاستيراد والتصدير', 'استورد ملفات ومجلدات و ZIP ومستودعات GitHub العامة وخرائط XMind و FreeMind و OPML و Markdown و Mermaid. صدّر الخريطة PNG/JPG/SVG/PDF، والمشروع JSON/ZIP، والخريطة Markdown/OPML/FreeMind/XMind/HTML/Mermaid.'], en: ['Import & export', 'Import files, folders, ZIPs, public GitHub repos, and XMind, FreeMind, OPML, Markdown and Mermaid maps. Export the map as PNG/JPG/SVG/PDF, the project as JSON/ZIP, and the map as Markdown/OPML/FreeMind/XMind/HTML/Mermaid.'] },
  { ar: ['المساعد الذكي', 'يحتاج إلى خادم CodeMind (يحمي مفاتيح API) أو Ollama على جهازك. لا يُرسل الكود إلا بعد تفعيل الموافقة.'], en: ['AI assistant', 'Needs the CodeMind server (which protects API keys) or Ollama on your machine. Code is only sent after you enable consent.'] },
];

export function Guide() {
  const t = useT();
  return (
    <Shell title={t('دليل الاستخدام', 'User guide')}>
      <div className="max-w-3xl space-y-5">
        {GUIDE.map((g, i) => (
          <section key={i}>
            <h2 className="text-[16px] font-semibold">{t(g.ar[0], g.en[0])}</h2>
            <p className="mt-1 leading-8 text-muted">{t(g.ar[1], g.en[1])}</p>
          </section>
        ))}
      </div>
    </Shell>
  );
}

const STATUS: [string, string, 'done' | 'partial' | 'missing', string, string][] = [
  ['تحليل 8 لغات بـ Tree-sitter', 'Analysis of 8 languages via Tree-sitter', 'done', 'HTML و CSS: بنية العناصر والقواعد', 'HTML & CSS: element and rule structure'],
  ['توليد كود حتمي بثماني لغات (ست لغات برمجة مع اختبارات + HTML و CSS)', 'Deterministic code generation in all 8 languages (6 programming languages with tests + HTML and CSS)', 'done', 'Kotlin و C# يُتحقق منهما نحويًا هنا', 'Kotlin and C# are syntax-checked here'],
  ['مزامنة ثنائية الاتجاه بتعديلات دقيقة على النص', 'Two-way sync via precise text patches', 'done', '', ''],
  ['محرر خرائط ذهنية بأسلوب Mindomo', 'Mindomo-style mind map editor', 'done', '', ''],
  ['التشغيل المعزول والتتبع', 'Sandboxed run & trace', 'partial', 'Python و JavaScript داخل المتصفح', 'Python and JavaScript in the browser'],
  ['المساعد الذكي متعدد المزودين', 'Multi-provider AI assistant', 'partial', 'يتطلب الخادم الخلفي أو Ollama ومفاتيح API', 'Needs the backend or Ollama, plus API keys'],
  ['الحسابات والتخزين السحابي والمشاركة', 'Accounts, cloud storage, sharing', 'partial', 'تعمل مع الخادم الخلفي (PostgreSQL)', 'Work with the backend (PostgreSQL)'],
  ['التعاون اللحظي', 'Real-time collaboration', 'missing', 'المتاح: مشاركة بروابط مع كشف تعارض الحفظ', 'Available: link sharing with save-conflict detection'],
  ['تشغيل Java و Kotlin و C# و C++', 'Running Java, Kotlin, C# and C++', 'missing', 'يتطلب حاوية تنفيذ على الخادم', 'Requires a server-side runner container'],
];

export function Help() {
  const t = useT();
  const faq: [string, string, string, string][] = [
    ['هل يُرسل الكود إلى أي خادم؟', 'Is my code sent anywhere?', 'لا. التحليل والتحويل والتوليد والتشغيل تحدث داخل متصفحك. فقط المساعد الذكي يرسل الكود، وبعد موافقتك الصريحة.', 'No. Analysis, conversion, generation and execution run in your browser. Only the AI assistant sends code, after your explicit consent.'],
    ['لماذا لا تظهر بعض الأسطر في الخريطة؟', 'Why are some lines missing from the map?', 'كل مستوى تفصيل يعرض أنواعًا معينة. المستوى 5 يعرض كل تعليمة وتعليق.', 'Each detail level shows certain kinds. Level 5 shows every statement and comment.'],
    ['هل تحفظ الخريطة المبسطة كل تفاصيل الكود؟', 'Does a simplified map keep every detail?', 'التمثيل الوسيط يحتفظ بالمواقع والنصوص الأصلية، والتعديل يتم كتعديل نصي دقيق. لكن التحويل بين لغات مختلفة قد يفقد تفاصيل؛ يظهر ذلك كتحذيرات قبل الاعتماد.', 'The IR keeps source ranges and text, and edits are precise text patches. Translating between languages can lose details; this is shown as warnings before accepting.'],
    ['ماذا يعمل دون إنترنت؟', 'What works offline?', 'التحرير، الخرائط، التحليل، التوليد، تشغيل JavaScript، الحفظ المحلي والتصدير. Python يحتاج الإنترنت أول مرة لتحميل Pyodide.', 'Editing, maps, analysis, generation, JavaScript runs, local saving and export. Python needs internet the first time to load Pyodide.'],
  ];
  return (
    <Shell title={t('مركز المساعدة', 'Help center')}>
      <div className="grid gap-6 lg:grid-cols-2">
        <section><h2 className="mb-2 font-semibold">{t('أسئلة شائعة', 'FAQ')}</h2>
          {faq.map(([qa, qe, aa, ae], i) => <details key={i} className="border-b border-line py-2"><summary className="cursor-pointer">{t(qa, qe)}</summary><p className="mt-1 leading-7 text-muted">{t(aa, ae)}</p></details>)}
        </section>
        <section><h2 className="mb-2 font-semibold">{t('حالة الميزات بصدق', 'Honest feature status')}</h2>
          <ul className="space-y-1.5">{STATUS.map(([a, e, st, na, ne], i) => (
            <li key={i} className="flex gap-2 text-[13px]"><span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${st === 'done' ? 'bg-ok' : st === 'partial' ? 'bg-saffron' : 'bg-danger'}`} role="img" aria-label={st} /><span>{t(a, e)}{na && <span className="block text-[12px] text-muted">{t(na, ne)}</span>}</span></li>
          ))}</ul>
        </section>
      </div>
    </Shell>
  );
}

export function SharedView({ token }: { token: string }) {
  const t = useT();
  const [state, setState] = useState<'loading' | 'error'>('loading');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    api.getShared(token).then(async (r) => {
      const p = r.data as Project;
      await createProject({ name: `${r.name} (${r.role === 'edit' ? t('مشترك - تعديل', 'shared - edit') : t('مشترك - عرض', 'shared - view')})`, mode: p.mode, files: p.files, map: p.mode === 'design' ? p.map || undefined : undefined });
    }).catch((e) => { setState('error'); setMsg(String(e.message)); });
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="flex h-full items-center justify-center p-6 text-center">{state === 'loading' ? <Loader2 className="animate-spin" /> : <p>{t('تعذر فتح الرابط المشترك: ', 'Could not open the shared link: ')}{msg}</p>}</div>;
}
