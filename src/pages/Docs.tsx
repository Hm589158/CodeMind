import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useT } from '../i18n';
import { Shell } from './Pages';
import { api } from '../api';
import { createProject } from '../actions';
import type { Project } from '../store';

const GUIDE: { ar: [string, string]; en: [string, string] }[] = [
  { ar: ['البدء', 'من «مشاريعي» اختر «من كود» والصق برنامجك، أو «خريطة فارغة» لتصميم برنامج بصريًا، أو ابدأ من قالب. تُحفظ المشاريع تلقائيًا في متصفحك ولا تحتاج حسابًا.'], en: ['Getting started', 'In My projects choose “From code” and paste a program, “Blank map” to design visually, or start from a template. Projects autosave in your browser — no account needed.'] },
  { ar: ['من الكود إلى الخريطة', 'اكتب في المحرر يسارًا وستتحدث الخريطة تلقائيًا (زر «مزامنة»). غيّر مستوى التفصيل من 1 (نظرة عامة) إلى 5 (كل سطر) دون إعادة التحليل. اضغط أي سطر لتمييز عقدته، أو أي عقدة لتمييز سطورها.'], en: ['Code to map', 'Type in the editor and the map updates (Sync button). Switch detail level 1 (overview) to 5 (every line) without re-analysing. Click a line to highlight its node, or a node to highlight its lines.'] },
  { ar: ['تعديل الكود من الخريطة', 'انقر نقرًا مزدوجًا على عقدة (أو F2) لتعديل اسمها أو شرطها، أو استخدم لوحة «الخصائص». أضف عقدة بـ Tab أو قائمة «عقدة»، واحذف بـ Delete، واسحب عقدة فوق أخرى لنقلها. كل تعديل يظهر كفرق (diff) مع فحص نحوي قبل الاعتماد، ويمكن التراجع بـ Ctrl+Z.'], en: ['Editing code from the map', 'Double-click a node (or F2) to edit its name or condition, or use the Properties panel. Add with Tab or the Node menu, delete with Delete, drag a node onto another to move it. Every edit shows a diff with a syntax check before applying; undo with Ctrl+Z.'] },
  { ar: ['من الخريطة إلى الكود', 'في خريطة التصميم أضف عقدًا من «أدوات الرسم» واملأ خصائصها (المعاملات، الشروط، المدى…). يمكنك أيضًا كتابة النص مباشرة مثل «if x > 3» أو «for i from 1 to 10» أو «def add(a: int, b: int) -> int». اضغط «إلى كود»: ستظهر المعلومات الناقصة والافتراضات، ثم الكود والاختبارات بلغتك المختارة.'], en: ['Map to code', 'In a design map add nodes from Drawing tools and fill their properties. You can type labels directly like “if x > 3”, “for i from 1 to 10”, “def add(a: int, b: int) -> int”. Press To code: missing info and assumptions are listed, then the code and tests in your chosen language.'] },
  { ar: ['أنواع المخططات', 'من القائمة أعلى الخريطة: خريطة ذهنية، انسيابي، مفاهيمي، أصناف UML، تسلسلي، استدعاءات، تدفق تحكم، تدفق بيانات، تبعيات، شجرة AST، هندسة النظام، ER، حالات، شجرة قرارات، وخوارزمية شبه برمجية. المخططات الخاصة بدالة تستخدم الدالة المحددة.'], en: ['Diagram types', 'From the menu above the map: mind map, flowchart, concept, UML class, sequence, call graph, CFG, DFD, dependencies, AST, architecture, ER, state machine, decision tree and pseudocode. Function-scoped diagrams use the selected function.'] },
  { ar: ['التشغيل والتتبع', 'زر «تشغيل» (Ctrl+Enter) ينفذ Python وJavaScript وTypeScript داخل بيئة معزولة في المتصفح. من تبويب «تتبع التنفيذ» شغّل البرنامج خطوة بخطوة: تضيء العقدة والسطر وتظهر قيم المتغيرات. للغات الأخرى تتوفر «محاكاة تعليمية» تعرض ترتيب الخطوات فقط وهي مميزة بوضوح.'], en: ['Run and trace', 'Run (Ctrl+Enter) executes Python, JavaScript and TypeScript in an isolated in-browser sandbox. In Execution trace step through the program: node and line light up with variable values. Other languages get a clearly labelled educational simulation (order only).'] },
  { ar: ['الاستيراد والتصدير', 'استورد ملفات ومجلدات وZIP ومستودعات GitHub العامة وخرائط XMind وFreeMind وOPML وMarkdown وMermaid. صدّر الخريطة PNG/JPG/SVG/PDF، والمشروع JSON/ZIP، والخريطة Markdown/OPML/FreeMind/XMind/HTML/Mermaid.'], en: ['Import and export', 'Import files, folders, ZIP, public GitHub repos and XMind, FreeMind, OPML, Markdown, Mermaid maps. Export the map as PNG/JPG/SVG/PDF, the project as JSON/ZIP, and the map as Markdown/OPML/FreeMind/XMind/HTML/Mermaid.'] },
  { ar: ['المساعد الذكي', 'يحتاج إلى خادم CodeMind (يحمي مفاتيح API) أو Ollama على جهازك. لا يُرسل الكود إلا بعد تفعيل الموافقة. اختر المهمة والمستوى (من مبتدئ جدًا إلى خبير). الردود التي تحتوي كودًا لها زر Apply يفتح معاينة الفرق.'], en: ['AI assistant', 'Needs the CodeMind server (which protects API keys) or Ollama on your machine. Code is only sent after you enable consent. Pick the task and level. Replies with code get an Apply button that opens a diff.'] },
  { ar: ['اختصارات لوحة المفاتيح', 'Ctrl+S حفظ إصدار · Ctrl+Enter تشغيل · Ctrl+Shift+G توليد كود · Ctrl+B الشريط الجانبي · Ctrl+J اللوحة السفلية · في الخريطة: Tab ابن، Enter شقيق، F2 تحرير، Delete حذف، Space طي، Ctrl+C/V نسخ/لصق، Ctrl+D تكرار، Ctrl+G تجميع، الأسهم للتنقل.'], en: ['Keyboard shortcuts', 'Ctrl+S save version · Ctrl+Enter run · Ctrl+Shift+G generate · Ctrl+B sidebar · Ctrl+J bottom panel · Map: Tab child, Enter sibling, F2 edit, Delete, Space fold, Ctrl+C/V, Ctrl+D duplicate, Ctrl+G group, arrows navigate.'] },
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
  ['تحليل 17 لغة بـ Tree-sitter + 3 لغات بالأنماط', 'Analysis: 17 languages via Tree-sitter + 3 by patterns', 'done', '', ''],
  ['توليد كود حتمي (7 لغات) مع اختبارات', 'Deterministic code generation (7 languages) with tests', 'done', '', ''],
  ['مزامنة ثنائية الاتجاه بتعديلات دقيقة على النص', 'Two-way sync via precise text patches', 'done', 'لغات بدون مولد كود: الإضافة تعتمد على النص الحرفي', 'Languages without a generator: adding nodes uses raw text'],
  ['15 نوع مخطط', '15 diagram types', 'done', 'آلة الحالات استدلالية', 'State machine is heuristic'],
  ['التشغيل المعزول والتتبع', 'Sandboxed run & trace', 'partial', 'Python/JS/TS فقط؛ لغات أخرى محاكاة تعليمية', 'Python/JS/TS only; others simulated'],
  ['المساعد الذكي متعدد المزودين', 'Multi-provider AI assistant', 'partial', 'يتطلب الخادم الخلفي أو Ollama ومفاتيح API', 'Needs the backend or Ollama, plus API keys'],
  ['استيراد صور الخرائط', 'Mind map image import', 'partial', 'يتطلب مزود ذكاء اصطناعي يدعم الصور', 'Needs a vision-capable AI provider'],
  ['الحسابات والتخزين السحابي والمشاركة', 'Accounts, cloud storage, sharing', 'partial', 'تعمل مع الخادم الخلفي (PostgreSQL)؛ غير متاحة في نسخة المعاينة الثابتة', 'Work with the backend (PostgreSQL); not in the static preview'],
  ['التعاون اللحظي (CRDT)', 'Real-time collaboration (CRDT)', 'missing', 'غير مكتمل: المتاح حاليًا مشاركة بروابط مع كشف تعارض الحفظ', 'Not complete: link sharing with save-conflict detection only'],
  ['تشغيل Java/C++/Go على الخادم', 'Running Java/C++/Go server-side', 'missing', 'يتطلب حاوية تنفيذ معزولة غير مضمنة', 'Requires an isolated runner container (not included)'],
];

export function Help() {
  const t = useT();
  const faq: [string, string, string, string][] = [
    ['هل يُرسل الكود إلى أي خادم؟', 'Is my code sent anywhere?', 'لا. التحليل والتحويل والتوليد والتشغيل تحدث داخل متصفحك. فقط المساعد الذكي يرسل الكود، وبعد موافقتك الصريحة.', 'No. Analysis, conversion, generation and execution run in your browser. Only the AI assistant sends code, after your explicit consent.'],
    ['لماذا لا تظهر بعض الأسطر في الخريطة؟', 'Why are some lines missing from the map?', 'كل مستوى تفصيل يعرض أنواعًا معينة. المستوى 5 يعرض كل تعليمة وتعليق.', 'Each detail level shows certain kinds. Level 5 shows every statement and comment.'],
    ['هل تحفظ الخريطة المبسطة كل تفاصيل الكود؟', 'Does a simplified map keep every detail?', 'التمثيل الوسيط يحتفظ بالمواقع والنصوص الأصلية، والتعديل يتم كتعديل نصي دقيق. لكن التحويل بين لغات مختلفة قد يفقد تفاصيل؛ يظهر ذلك كتحذيرات قبل الاعتماد.', 'The IR keeps source ranges and text, and edits are precise text patches. Translating between languages can lose details; this is shown as warnings before accepting.'],
    ['ماذا يعمل دون إنترنت؟', 'What works offline?', 'التحرير، الخرائط، التحليل، التوليد، تشغيل JS/TS، الحفظ المحلي والتصدير. Python يحتاج الإنترنت أول مرة لتحميل Pyodide.', 'Editing, maps, analysis, generation, JS/TS runs, local saving and export. Python needs internet the first time to load Pyodide.'],
  ];
  return (
    <Shell title={t('مركز المساعدة', 'Help center')}>
      <div className="grid gap-6 lg:grid-cols-2">
        <section><h2 className="mb-2 font-semibold">{t('أسئلة شائعة', 'FAQ')}</h2>
          {faq.map(([qa, qe, aa, ae], i) => <details key={i} className="border-b border-line py-2"><summary className="cursor-pointer">{t(qa, qe)}</summary><p className="mt-1 leading-7 text-muted">{t(aa, ae)}</p></details>)}
        </section>
        <section><h2 className="mb-2 font-semibold">{t('حالة الميزات بصدق', 'Honest feature status')}</h2>
          <ul className="space-y-1.5">{STATUS.map(([a, e, st, na, ne], i) => (
            <li key={i} className="flex gap-2 text-[13px]"><span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${st === 'done' ? 'bg-ok' : st === 'partial' ? 'bg-saffron' : 'bg-danger'}`} aria-label={st} /><span>{t(a, e)}{na && <span className="block text-[12px] text-muted">{t(na, ne)}</span>}</span></li>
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
