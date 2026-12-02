# CodeMind — خرائط ذهنية للكود

منصة ويب تحوّل الكود إلى **خريطة ذهنية تفاعلية** بأسلوب Mindomo، وتتيح تصميم البرامج كخرائط ثم توليد الكود منها. التحليل حقيقي (Tree-sitter)، والتحويل حتمي دون ذكاء اصطناعي، وكل شيء يعمل داخل المتصفح.

> English summary at the end of this file.

![خريطة أفكار](docs/screenshots/idea-map.png)

## ما الجديد في الإصدار 2

| قبل | بعد |
|---|---|
| 20 لغة بجودة متفاوتة | **8 لغات** بدعم حقيقي: HTML · CSS · JavaScript · Java · Kotlin · Python · C# · C++ |
| «خريطة ذهنية» مرسومة كمخطط انسيابي بعُقد صغيرة | **محرك خرائط ذهنية جديد**: موضوع مركزي، فروع ملوّنة منحنية تستدق، أفكار بأحجام هرمية، حركة ناعمة |
| 15 نوع مخطط متداخلة | 7 عروض واضحة: الخريطة الذهنية + انسيابي، أصناف، استدعاءات، تبعيات، تسلسلي، شبه كود |
| 14 زرًا في الشريط العلوي و 13 تبويبًا مفتوحة | شريط رفيع، مبدّل «خريطة · مقسوم · كود»، لوحات تُفتح عند الطلب فقط |
| تحرير العقد عبر نموذج جانبي | **لوحة المفاتيح أولًا**: Tab فرع، Enter فكرة، اكتب مباشرة، اسحب لإعادة الترتيب |
| هيكل مجلدات مسطح | هيكل حسب الميزات (`features/`) ومحرك مستقل (`core/`) |
| لا يوجد مولد Kotlin | **مولد Kotlin جديد** + تحليل Kotlin محسّن |

خطة إعادة الهيكلة الكاملة: [`docs/PLAN.md`](docs/PLAN.md).

## الميزات

**الخريطة الذهنية (بأسلوب Mindomo)**
- أربعة أشكال: متوازنة (يمين ويسار)، فروع لليمين، فروع لليسار، هيكل تنظيمي.
- لون لكل فرع رئيسي يرثه أبناؤه، فروع منحنية مستدقة، أفكار رئيسية مملوءة وفرعية مسطّرة.
- اختصارات: `Tab` فكرة فرعية · `Enter` فكرة شقيقة · `F2` أو الكتابة مباشرة للتحرير · `Space` طي · `Delete` حذف · الأسهم للتنقل · `Ctrl+F` بحث · `Ctrl+0` ملاءمة.
- سحب وإفلات لنقل فكرة إلى أب جديد، أسهم علاقات بين الأفكار، ألوان وأشكال وأيقونات وملاحظات.
- شريط سياقي للفكرة المحددة، مخطط تفصيلي (Outline)، خريطة مصغرة، وضع عرض تقديمي يتنقل بين الفروع.
- اكتب الفكرة كعنصر برمجي: «if x > 3» أو «for i from 1 to 10» أو «def add(a, b)» تصبح عناصر حقيقية.

**الكود ⇄ الخريطة**
- تحليل Tree-sitter لثماني لغات مع خمسة مستويات تفصيل، وربط كل فكرة بسطرها.
- مزامنة ثنائية الاتجاه: تعديل الخريطة يصبح تعديلًا نصيًا دقيقًا مع معاينة الفرق.
- توليد حتمي بست لغات (Python, JavaScript, Java, Kotlin, C#, C++) مع ملف اختبارات، وترجمة بين اللغات.
- تشغيل Python و JavaScript داخل المتصفح مع تتبع خطوة بخطوة.

**المشاريع والقوالب**
- خرائط أفكار جاهزة (عصف ذهني، خطة مشروع، ملخص دراسة، SWOT، هندسة تطبيق) وهياكل برامج قابلة للتوليد.
- استيراد/تصدير: XMind، FreeMind، OPML، Markdown، Mermaid، JSON، ZIP، GitHub، PNG/JPG/SVG/PDF.
- عربي RTL وإنجليزي، فاتح وداكن، متجاوب مع الجوال، يعمل دون اتصال (PWA).

| | |
|---|---|
| ![الكود والخريطة](docs/screenshots/code-map.png) | ![هيكل تنظيمي داكن](docs/screenshots/org-chart-dark.png) |
| ![القوالب](docs/screenshots/templates.png) | ![الصفحة الرئيسية](docs/screenshots/landing.png) |

## التشغيل

المتطلبات: Node.js 20+ (و PostgreSQL 13+ فقط للخادم الاختياري).

```bash
npm install
npm run dev        # http://localhost:5173 — يعمل كاملًا دون خادم
```

الخادم الاختياري (حسابات، سحابة، مشاركة، مساعد ذكي):

```bash
cd server && npm install
cp ../.env.example ../.env     # املأ JWT_SECRET و KEY_ENCRYPTION_KEY
export $(grep -v '^#' ../.env | xargs)
npm run migrate && npm start   # http://localhost:8787
```

أو بالـ Docker: `docker compose up --build` ثم افتح `http://localhost:8787`.

## الاختبارات

```bash
npm test               # 78 اختبار: تحليل اللغات الثماني، التوليد مع ترجمة وتشغيل فعلي، الذهاب والعودة، المزامنة، تخطيط الخريطة، الصيغ، الأداء
npm run build && npm run preview &
npm run test:e2e       # 20 خطوة قبول في متصفح حقيقي (Playwright)
npm run test:server    # تكامل الخادم (يتطلب TEST_DATABASE_URL)
```

تُستخدم مترجمات حقيقية عند توفرها: `python3`, `node`, `javac`, `g++`, `kotlinc`, `dotnet`. عند غيابها يُتحقق من الكود المولَّد نحويًا بـ Tree-sitter.

## هيكل المشروع

```
src/
  main.tsx
  app/App.tsx              التوجيه
  core/                    محرك التحويل (TypeScript نقي، يعمل في Node وفي Web Worker)
    languages/             ملف لكل لغة (python, javascript, java, kotlin, csharp, cpp, html, css) + السجل
    analyze.ts parser.ts   الكود ← تمثيل وسيط (IR) عبر Tree-sitter
    codegen.ts             IR ← كود بست لغات + فحص الاكتمال + الاختبارات
    sync.ts                تعديلات الخريطة ← تعديلات نصية دقيقة
    diagrams.ts            IR ← الخريطة الذهنية والمخططات الأخرى
    formats.ts explain.ts lint.ts labels.ts types.ts
  engine/                  Web Worker للتحليل + عميل RPC
  runtime/                 تشغيل معزول + تتبع
  state/                   store (Zustand) · actions · storage (IndexedDB)
  features/
    mindmap/               ★ محرك الخريطة الذهنية: layout · theme · MindMap · NodeToolbar · Outline · MapPreview
    diagrams/              المخططات الأخرى (React Flow + ELK + Mermaid)
    workspace/             مساحة العمل: الشريط العلوي، اللوحات، المخرجات
    editor/                محرر CodeMirror 6
    io/                    الاستيراد، التصدير، التوليد، معاينة الفرق
    projects/ pages/       المشاريع والقوالب والصفحات
    landing/ learn/ assistant/ canvas/
  shared/                  i18n · api · kinds (أيقونات وألوان الأنواع) · ui
server/                    Express + PostgreSQL
tests/ e2e/                Vitest + Playwright
```

---

## English summary

**CodeMind** turns code into an interactive, Mindomo-style **mind map** and lets you design programs as maps and generate the code. Version 2 is a full restructure and redesign:

- **8 languages**: HTML, CSS, JavaScript, Java, Kotlin, Python, C#, C++ (all others removed). Deterministic code generation in six of them — including a **new Kotlin generator** — with tests and cross-language translation.
- **New mind-map engine**: central topic, coloured tapered branches, balanced / right / left / org-chart layouts, smooth animations, keyboard-first editing (Tab, Enter, type-to-edit, Space, arrows), drag-to-reparent, relationships, notes, icons, outline view, mini map, presentation mode.
- **Calm workspace**: slim top bar, Map · Split · Code switcher, panels on demand, output console that appears when you run.
- **Feature-based structure** (`src/features/*`) on top of a framework-free engine (`src/core`).
- 78 unit/integration tests and a 20-step browser acceptance test (`npm test`, `npm run test:e2e`).
