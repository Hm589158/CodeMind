# CodeMind AI

منصة ويب لتحويل الأكواد البرمجية إلى خرائط ذهنية تفاعلية والعكس، مبنية على تحليل نحوي حقيقي (Tree-sitter) وتمثيل وسيط (IR) يربط كل عقدة بموقعها في الكود، مع مزامنة حية ثنائية الاتجاه.

> English summary at the end of this file.

## ما الذي يعمل فعليًا

| المحور | الحالة |
|---|---|
| تحليل الكود | 17 لغة عبر Tree-sitter (AST حقيقي) + R و MATLAB و SQL بتحليل جزئي بالأنماط |
| من الخريطة إلى الكود | مولّد حتمي لـ 7 لغات: Python, JavaScript, TypeScript, Java, C++, Go, C# — مع ملف اختبارات |
| المزامنة الحية | تعديل الخريطة يتحول إلى تعديل نصي دقيق على الكود (إعادة تسمية، شرط، قيمة، معاملات، إضافة، حذف، نقل) مع معاينة diff وفحص نحوي |
| المخططات | 15 نوعًا: ذهنية، انسيابي، مفاهيمي، أصناف UML، تسلسلي، استدعاءات، CFG، DFD، تبعيات، AST، هندسة النظام، ER، حالات، قرارات، شبه برمجي |
| مستويات التفصيل | 5 مستويات بدون إعادة تحليل |
| التشغيل | Python (Pyodide) و JavaScript و TypeScript داخل Web Worker معزول بمهلة زمنية، مع تتبع تنفيذ حقيقي للقيم |
| الذكاء الاصطناعي | Claude و OpenAI و Gemini و Ollama عبر طبقة موحدة على الخادم (المفاتيح لا تصل للمتصفح)، أو Ollama محلي مباشرة |
| الحسابات والسحابة | تسجيل، مشاريع سحابية مع كشف التعارض، روابط عرض/تعديل، خزنة مفاتيح مشفرة (PostgreSQL) |
| دون اتصال | PWA اختياري؛ كل الوظائف المحلية تعمل دون إنترنت |

التفاصيل الكاملة للوظائف المكتملة والقيود: [`docs/STATUS.md`](docs/STATUS.md) — نتائج الاختبارات الفعلية: [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md) — دليل المستخدم: [`docs/USER_GUIDE_AR.md`](docs/USER_GUIDE_AR.md).

## التشغيل المحلي

المتطلبات: Node.js 20+ (و PostgreSQL 13+ فقط إذا أردت الخادم الخلفي).

```bash
npm install
npm run dev            # الواجهة على http://localhost:5173 (تعمل كاملة بدون خادم)
```

تشغيل الخادم الخلفي (حسابات، سحابة، مشاركة، مساعد ذكي):

```bash
cd server && npm install
cp ../.env.example ../.env     # املأ JWT_SECRET و KEY_ENCRYPTION_KEY ومفاتيح المزودين
export $(grep -v '^#' ../.env | xargs)
npm run migrate && npm start   # http://localhost:8787
```

أثناء التطوير وجّه الواجهة إلى الخادم من «الإعدادات ← عنوان الخادم الخلفي» (مثال `http://localhost:8787`) وأضف أصل الواجهة إلى `CORS_ORIGINS`.

### بالـ Docker (خادم + قاعدة بيانات + الواجهة في حاوية واحدة)

```bash
cp .env.example .env    # املأ JWT_SECRET و KEY_ENCRYPTION_KEY (openssl rand -hex 32)
docker compose up --build
# افتح http://localhost:8787
```

## النشر

- **واجهة ثابتة فقط (Vercel / Cloudflare Pages / Netlify / GitHub Pages):** `npm run build` ثم ارفع مجلد `dist`. يعمل كل شيء محليًا في المتصفح؛ الميزات السحابية تظهر كـ «غير متاحة». ملف `vercel.json` جاهز. المسارات تستخدم `#/` فلا تحتاج إعادة توجيه.
- **واجهة + خادم على نطاقين:** انشر `dist` على Vercel/Cloudflare، والخادم (Docker) على أي VPS أو Render/Fly.io، واضبط `CORS_ORIGINS` على نطاق الواجهة، ثم ضع عنوان الخادم في الإعدادات.
- **خادم خاص واحد:** `docker compose up -d` خلف Nginx/Caddy مع HTTPS. الخادم يقدّم الواجهة ويضبط CSP صارمة؛ عامل تشغيل الأكواد وحده يُسمح له بـ `eval`.

## الاختبارات

```bash
npm test                 # 81 اختبار وحدة/تكامل: تحليل كل اللغات، التوليد مع ترجمة وتشغيل فعلي، الذهاب والعودة، المزامنة، الصيغ، الأداء
npm run test:server      # 10 اختبارات تكامل للخادم على PostgreSQL حقيقي (يتطلب TEST_DATABASE_URL)
npm run build && npm run preview &
npm run test:e2e         # سيناريو القبول الكامل في Chrome عبر Playwright (32 خطوة)
```

تستخدم اختبارات التوليد مترجمات حقيقية إن وُجدت: `python3`, `node`, `javac`, `g++`, `go`.

## هيكل المشروع

```
src/
  core/            محرك التحويل (مستقل عن الواجهة، يعمل في Node وفي Web Worker)
    languages.ts   سجل اللغات: كل لغة = جدول تحويل أنواع عقد Tree-sitter إلى أنواع IR
    parser.ts      تحميل Tree-sitter/WASM + إعادة تحليل تزايدية
    analyze.ts     الكود ← IR (أسماء، معاملات، أنواع، شروط، حلقات، تعليقات، مواقع، علاقات)
    heuristic.ts   محلل الأنماط لـ R / MATLAB / SQL
    codegen.ts     IR ← كود لـ 7 لغات + فحص الاكتمال + الاختبارات + تطبيع الترجمة بين اللغات
    sync.ts        تعديلات الخريطة ← تعديلات نصية دقيقة على الكود
    graph.ts       IR ← 15 نوع مخطط (+ Mermaid)
    formats.ts     استيراد/تصدير XMind/FreeMind/OPML/Markdown/Mermaid/JSON
    explain.ts     شرح محلي بخمسة مستويات + خوارزمية شبه برمجية
    lint.ts        اقتراحات تحسين حتمية
  engine/          Web Worker للتحليل + عميل RPC قابل للإلغاء
  runtime/         بيئة التشغيل المعزولة + تتبع التنفيذ
  ui/ pages/       الواجهة (React + React Flow + CodeMirror 6)
server/            Express + PostgreSQL: الحسابات، المشاريع، المشاركة، خزنة المفاتيح، وكيل الذكاء الاصطناعي
shared/prompts.js  تعليمات الذكاء الاصطناعي المشتركة بين المتصفح والخادم
examples/          أمثلة برمجية لكل لغة + خرائط جاهزة (JSON/OPML/Markdown/FreeMind)
tests/ e2e/        اختبارات Vitest + Playwright
```

## قرارات تقنية (ولماذا)

- **Vite + React بدل Next.js:** كل التحليل والتحويل يحدث في المتصفح، فالواجهة تطبيق ثابت يُنشر على أي CDN ويعمل دون اتصال؛ الخادم منفصل واختياري.
- **CodeMirror 6 بدل Monaco:** أخف بكثير، يدعم الجوال و RTL، ويُحزَّم دون عمّال إضافية. يوفر التلوين، الطي، البحث والاستبدال، الإكمال، الأخطاء، المقارنة.
- **Tree-sitter WASM:** محلل حقيقي لـ 17 لغة يعمل محليًا مع إعادة تحليل تزايدية؛ قواعد اللغات تُحمَّل عند الحاجة فقط.
- **تمثيل وسيط واحد للكود والخريطة:** كل عقدة تحمل مواقع الاسم/الشرط/القيمة/الرأس/الجسم في المصدر، لذا يمكن تعديل الكود بتغيير أصغر جزء ممكن والحفاظ على التنسيق والتعليقات.
- **الذكاء الاصطناعي مساعد لا أساس:** التحليل والتوليد والمزامنة حتمية وقابلة للاختبار؛ الذكاء الاصطناعي للشرح المعمّق والاقتراحات واللغات دون مولد.
- **Zustand + IndexedDB:** حالة بسيطة وتخزين محلي دائم دون خادم.
- لم يُستخدم Redis و Yjs: لا حاجة فعلية لهما في الإصدار الحالي (انظر القيود).

## الأمان والخصوصية

لا يُرسل الكود لأي جهة خارجية إلا عبر المساعد الذكي وبعد موافقة صريحة. الكود يُشغّل في Web Worker بلا وصول للصفحة أو التخزين ومع مهلة إجبارية، ولا يُنفّذ أي كود على الخادم. المفاتيح مشفرة AES-256-GCM ولا تعود للمتصفح. كلمات المرور bcrypt. استعلامات SQL مُعلَّمة بالكامل. المصادقة برموز Bearer (لا ملفات تعريف ارتباط ← لا CSRF). CSP صارمة عبر Helmet، تحديد معدل الطلبات، تحقق من المدخلات بـ Zod، حدود لأحجام الملفات والمشاريع، والتعليمات المضمنة في الأكواد المستوردة تُعامل كبيانات غير موثوقة في كل طلبات الذكاء الاصطناعي. حذف الحساب يحذف كل البيانات.

---

## English summary

CodeMind AI turns code into interactive mind maps and back. A Tree-sitter based engine (17 languages, plus pattern-based R/MATLAB/SQL) builds an intermediate representation that keeps exact source ranges, so map edits become minimal, syntax-checked code patches with a diff preview. Maps can be designed from scratch and generated as Python, JavaScript, TypeScript, Java, C++, Go or C# with tests. 15 diagram types, 5 detail levels, sandboxed execution with real step-by-step tracing (Python/JS/TS), a multi-provider AI assistant behind a key-protecting backend, accounts/cloud/sharing on PostgreSQL, Arabic RTL + English, dark/light themes, optional PWA.

`npm install && npm run dev` runs the full local app. `docker compose up --build` runs app + API + PostgreSQL. See `docs/STATUS.md` for an honest list of what is complete, limited or not done, and `docs/TEST_REPORT.md` for the executed test results.
