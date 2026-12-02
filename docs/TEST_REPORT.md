# تقرير الاختبارات الفعلية — Test report

تاريخ التنفيذ: 2026-12-01 21:24 · كل الأرقام أدناه من تشغيل فعلي في بيئة التطوير (Linux، Node 22، Python 3.13، Java 21.0.13.1، g++ 13.3، Go 1.24، Chrome عبر Playwright 1.63، PostgreSQL 16).

| المجموعة | النتيجة |
|---|---|
| اختبارات المحرك والتكامل (Vitest) | **81 / 81 ناجح** (7 ملفات، ~12 ث) |
| اختبارات الخادم على PostgreSQL حقيقي (node:test) | **10 / 10 ناجح** |
| سيناريو القبول في Chrome (Playwright) | **32 / 32 خطوة ناجحة** |
| اختبار التكامل الكامل (واجهة + خادم + قاعدة بيانات + مزود AI وهمي) | **8 / 8 ناجح** |
| فحص الأنواع `tsc --noEmit` والبناء الإنتاجي | بلا أخطاء |

## سيناريو القبول (القسم 24 من المتطلبات)

نُفّذ بالكامل بلغتين مدعومتين (JavaScript و Python)، والإنشاء من الصفر بثلاث لغات (JavaScript و Python و TypeScript) مع تشغيل الناتج فعليًا في المتصفح:

- ✅ [javascript] 1 open site
- ✅ [javascript] 2 paste code with variables/functions/conditions/loops
- ✅ [javascript] 4 detailed map — `level3=18 nodes, level5=22`
- ✅ [javascript] 5 node explanation + code highlight — `highlight marks=7`
- ✅ [javascript] 6-7 visual edit shows code diff
- ✅ [javascript] 8 new code validated
- ✅ [javascript]   code updated in editor, rest preserved
- ✅ [javascript]   program runs after edit — `10 small | 50 medium | 120 large | done 0 | — 0 ms`
- ✅ [javascript] 9 project saved (version listed)
- ✅ [javascript] 10 export map SVG — `2656959 bytes`
- ✅ [javascript] 10 export map PDF — `7824033 bytes`
- ✅ [javascript] 11 download code — `main.js`
- ✅ [javascript]   no uncaught page errors
- ✅ [python] 1 open site
- ✅ [python] 2 paste code with variables/functions/conditions/loops
- ✅ [python] 4 detailed map — `level3=18 nodes, level5=22`
- ✅ [python] 5 node explanation + code highlight — `highlight marks=6`
- ✅ [python] 6-7 visual edit shows code diff
- ✅ [python] 8 new code validated
- ✅ [python]   code updated in editor, rest preserved
- ✅ [python]   program runs after edit — `10 small | 50 medium | 120 large | done 0 | — 1930 ms`
- ✅ [python] 9 project saved (version listed)
- ✅ [python] 10 export map SVG — `2656935 bytes`
- ✅ [python] 10 export map PDF — `7824033 bytes`
- ✅ [python] 11 download code — `main.py`
- ✅ [python]   no uncaught page errors
- ✅ [scratch→javascript] 12 new map from scratch → runnable program — `answer 42
— 0 ms | function twice(x) {`
- ✅ [scratch→javascript]   no uncaught page errors
- ✅ [scratch→python] 12 new map from scratch → runnable program — `answer 42
— 2199 ms | def twice(x: int) -> int:`
- ✅ [scratch→python]   no uncaught page errors
- ✅ [scratch→typescript] 12 new map from scratch → runnable program — `answer 42
— 3 ms | function twice(x: number): number {`
- ✅ [scratch→typescript]   no uncaught page errors

## التكامل الكامل مع الخادم

- ✅ sign up and session
- ✅ sandboxed run works under the production CSP
- ✅ cloud save + view-only share link — `GSbfEPyU6A0qlYosKlv4BKkepZnlI0`
- ✅ AI assistant reply via backend proxy
- ✅ AI code suggestion opens a diff preview before applying
- ✅ anonymous visitor opens the shared project
- ✅ API key page lists server-configured providers
- ✅ no CSP violations or page errors

## اختبارات المحرك (Vitest) بالتفصيل

### الأداء على مدخلات كبيرة (`perf.test.ts`) — 3 ناجح
- ✅ performance on large inputs > analyses a ~12,000 line file and builds a mind map with thousands of nodes quickly
- ✅ performance on large inputs > incremental re-analysis after a small edit is faster than the first parse
- ✅ performance on large inputs > patches a large file in place and regenerates code for 1000 functions

### التوليد: ترجمة وتشغيل فعلي بالمترجمات الحقيقية (`codegen.test.ts`) — 9 ناجح
- ✅ map → code: generated programs compile, run and pass their generated tests > python
- ✅ map → code: generated programs compile, run and pass their generated tests > javascript
- ✅ map → code: generated programs compile, run and pass their generated tests > typescript
- ✅ map → code: generated programs compile, run and pass their generated tests > java
- ✅ map → code: generated programs compile, run and pass their generated tests > cpp
- ✅ map → code: generated programs compile, run and pass their generated tests > go
- ✅ map → code: generated programs compile, run and pass their generated tests > csharp
- ✅ completeness checks before generation > reports missing information and structural mistakes
- ✅ completeness checks before generation > surfaces type assumptions for statically typed targets

### تحليل كل اللغات المدعومة (`analyze.test.ts`) — 33 ناجح
- ✅ analysis of every supported language > sample.py: real structure extracted without syntax errors
- ✅ analysis of every supported language > sample.js: real structure extracted without syntax errors
- ✅ analysis of every supported language > sample.ts: real structure extracted without syntax errors
- ✅ analysis of every supported language > Sample.java: real structure extracted without syntax errors
- ✅ analysis of every supported language > sample.c: real structure extracted without syntax errors
- ✅ analysis of every supported language > sample.cpp: real structure extracted without syntax errors
- ✅ analysis of every supported language > Sample.cs: real structure extracted without syntax errors
- ✅ analysis of every supported language > sample.go: real structure extracted without syntax errors
- ✅ analysis of every supported language > sample.rs: real structure extracted without syntax errors
- ✅ analysis of every supported language > sample.php: real structure extracted without syntax errors
- ✅ analysis of every supported language > sample.rb: real structure extracted without syntax errors
- ✅ analysis of every supported language > sample.kt: real structure extracted without syntax errors
- ✅ analysis of every supported language > sample.swift: real structure extracted without syntax errors
- ✅ analysis of every supported language > sample.dart: real structure extracted without syntax errors
- ✅ analysis of every supported language > sample.sh: real structure extracted without syntax errors
- ✅ analysis of every supported language > sample.html: real structure extracted without syntax errors
- ✅ analysis of every supported language > sample.css: real structure extracted without syntax errors
- ✅ analysis of every supported language > sample.r: real structure extracted without syntax errors
- ✅ analysis of every supported language > sample.m: real structure extracted without syntax errors
- ✅ analysis of every supported language > sample.sql: real structure extracted without syntax errors
- ✅ analysis of every supported language > every registered language is covered by a sample
- ✅ semantic details > python: maps nodes to exact source lines, params, types and relations
- ✅ semantic details > reports syntax errors with line numbers
- ✅ semantic details > incremental re-parse yields the same result as a fresh parse
- ✅ language detection > detects python
- ✅ language detection > detects javascript
- ✅ language detection > detects java
- ✅ language detection > detects go
- ✅ language detection > detects cpp
- ✅ language detection > detects rust
- ✅ language detection > detects csharp
- ✅ language detection > detects php
- ✅ language detection > detects sql

### الذهاب والعودة: كود ← خريطة ← كود (نفس اللغة وبين اللغات) (`roundtrip.test.ts`) — 7 ناجح
- ✅ code → map → code > python sample: same language regeneration preserves behaviour and comments
- ✅ code → map → code > javascript sample: same language regeneration preserves behaviour
- ✅ code → map → code > cross-language: python → map → javascript keeps the program logic
- ✅ code → map → code > cross-language: python → map → java keeps the program logic
- ✅ code → map → code > cross-language: javascript → map → go keeps the program logic
- ✅ code → map → code > cross-language: javascript → map → cpp keeps the program logic
- ✅ code → map → code > cross-language: java → map → python keeps the program logic

### المزامنة ثنائية الاتجاه (`sync.test.ts`) — 14 ناجح
- ✅ map edit → code patch (python) > rename function updates definition and every call site, output unchanged
- ✅ map edit → code patch (python) > editing a condition changes only that expression
- ✅ map edit → code patch (python) > adding a node generates the matching statement inside the right block
- ✅ map edit → code patch (python) > deleting the only statement of a block inserts pass to keep it valid
- ✅ map edit → code patch (python) > deleting an elif branch keeps the rest of the chain
- ✅ map edit → code patch (python) > adding an else branch to an if
- ✅ map edit → code patch (python) > editing function parameters keeps self
- ✅ map edit → code patch (brace languages) > javascript: rename / condition / add / delete / else keep the file syntactically valid
- ✅ map edit → code patch (brace languages) > java: rename / condition / add / delete / else keep the file syntactically valid
- ✅ map edit → code patch (brace languages) > go: rename / condition / add / delete / else keep the file syntactically valid
- ✅ map edit → code patch (brace languages) > cpp: rename / condition / add / delete / else keep the file syntactically valid
- ✅ map edit → code patch (brace languages) > csharp: rename / condition / add / delete / else keep the file syntactically valid
- ✅ map edit → code patch (brace languages) > typescript: rename / condition / add / delete / else keep the file syntactically valid
- ✅ map edit → code patch (brace languages) > javascript edits produce runnable code

### القوالب الجاهزة برامج كاملة (`templates.test.ts`) — 8 ناجح
- ✅ built-in map templates are complete programs > hello: parses into typed nodes and runs as Python
- ✅ built-in map templates are complete programs > calc: parses into typed nodes and runs as Python
- ✅ built-in map templates are complete programs > fizzbuzz: parses into typed nodes and runs as Python
- ✅ built-in map templates are complete programs > grades: parses into typed nodes and runs as Python
- ✅ built-in map templates are complete programs > bank: parses into typed nodes and runs as Python
- ✅ built-in map templates are complete programs > bubble: parses into typed nodes and runs as Python
- ✅ built-in map templates are complete programs > binsearch: parses into typed nodes and runs as Python
- ✅ built-in map templates are complete programs > temp: parses into typed nodes and runs as Python

### صيغ الاستيراد والتصدير (`formats.test.ts`) — 7 ناجح
- ✅ map file formats > OPML export → import keeps the structure and stays convertible to code
- ✅ map file formats > FreeMind export → import keeps the structure and stays convertible to code
- ✅ map file formats > Markdown export → import keeps the structure and stays convertible to code
- ✅ map file formats > XMind content.json export → import keeps the structure and stays convertible to code
- ✅ map file formats > Mermaid mindmap export → import keeps the structure and stays convertible to code
- ✅ map file formats > detects formats from file names / content
- ✅ map file formats > understands Arabic node labels

## أرقام الأداء المقاسة

- ملف Python من 13,003 سطرًا: تحليل كامل **393 مللي ث**، 14,005 عقدة IR، بناء خريطة المستوى 5 **11 مللي ث**.
- إعادة تحليل تزايدية بعد تعديل صغير في ملف 7,800 سطر: **99 مللي ث**.
- ترجمة 1,000 دالة إلى JavaScript: 17,004 سطرًا ناتجًا.

## ما لم يُختبر ولماذا

- **C#:** لا يوجد .NET SDK في بيئة الاختبار؛ الكود المولّد يُتحقق منه نحويًا بـ Tree-sitter فقط.
- **مزودو الذكاء الاصطناعي الحقيقيون:** اختُبرت الطبقة مع خادم وهمي يحاكي واجهات Anthropic و OpenAI؛ لم تُستخدم مفاتيح حقيقية.
- **Safari و Firefox:** الاختبارات الآلية على Chrome فقط. الواجهة تستخدم واجهات قياسية (WebAssembly، Web Workers، IndexedDB) المدعومة فيهما.
- **المزامنة دون اتصال على متصفح حقيقي:** عامل الخدمة يُبنى ويُسجَّل على HTTPS فقط؛ لم يُختبر سيناريو قطع الشبكة آليًا.
- **رفع صور الخرائط:** يعتمد على مزود يدعم الصور؛ اختُبر مسار التحقق من البنية والإعادة فقط.

## إعادة التشغيل

```bash
npm test
TEST_DATABASE_URL=postgres://user:pass@host/db npm run test:server
npm run build && npm run preview &   # ثم
python3 e2e/acceptance.py http://localhost:4173/
```
