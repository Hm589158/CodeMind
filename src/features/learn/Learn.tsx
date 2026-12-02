import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, XCircle, Play, Footprints, RotateCcw } from 'lucide-react';
import { useApp } from '../../state/store';
import { useT } from '../../shared/i18n';
import { Shell } from '../pages/Pages';
import { engine } from '../../engine/client';
import type { CNode, FileAnalysis } from '../../core/types';
import { walk } from '../../core/types';
import { MapPreview } from '../mindmap/MapPreview';
import { CodeEditor } from '../editor/CodeEditor';
import { runCode } from '../../runtime/runner';
import { fromIndentedText } from '../../core/formats';
import { generate } from '../../core/codegen';
import { createProject } from '../../state/actions';
import { DiffView } from '../io/DiffModal';
import { explainNode } from '../../core/explain';

type Level = 'beginner' | 'intermediate' | 'advanced';

const LESSONS: { id: string; level: Level; ar: string; en: string; code: string }[] = [
  { id: 'vars', level: 'beginner', ar: 'المتغيرات والعمليات', en: 'Variables and operations', code: `price = 40\nqty = 3\ntotal = price * qty\ntotal = total - 10\nconsole.log("total", total)\n` },
  { id: 'cond', level: 'beginner', ar: 'الشروط', en: 'Conditions', code: `let temp = 31;\nif (temp > 30) {\n  console.log("hot");\n} else if (temp > 15) {\n  console.log("mild");\n} else {\n  console.log("cold");\n}\n` },
  { id: 'loops', level: 'beginner', ar: 'الحلقات', en: 'Loops', code: `let sum = 0;\nfor (let i = 1; i <= 5; i++) {\n  sum += i;\n}\nconsole.log("sum", sum);\n` },
  { id: 'funcs', level: 'intermediate', ar: 'الدوال ومراحل تنفيذها', en: 'Functions and their execution', code: `function square(x) {\n  const r = x * x;\n  return r;\n}\nfunction sumSquares(n) {\n  let s = 0;\n  for (let i = 1; i <= n; i++) {\n    s += square(i);\n  }\n  return s;\n}\nconsole.log(sumSquares(3));\n` },
  { id: 'recursion', level: 'advanced', ar: 'التعاود', en: 'Recursion', code: `function fact(n) {\n  if (n <= 1) {\n    return 1;\n  }\n  return n * fact(n - 1);\n}\nconsole.log(fact(5));\n` },
];
// lesson 1 uses implicit globals; make it strict-safe
LESSONS[0].code = `let price = 40;\nlet qty = 3;\nlet total = price * qty;\ntotal = total - 10;\nconsole.log("total", total);\n`;

const CHALLENGES: { id: string; level: Level; ar: string; en: string; expected: string; starter: string }[] = [
  { id: 'evens', level: 'beginner', ar: 'اطبع الأعداد الزوجية من 2 إلى 10، كل عدد في سطر.', en: 'Print the even numbers from 2 to 10, one per line.', expected: '2\n4\n6\n8\n10', starter: 'Evens\n  for i from 1 to 10\n    if i % 2 == 0\n      ' },
  { id: 'max', level: 'intermediate', ar: 'أكمل الدالة لتُرجع أكبر عنصر، والناتج المطبوع يجب أن يكون 9.', en: 'Complete the function to return the largest item; it must print 9.', expected: '9', starter: 'Max\n  def biggest(items: list) -> int\n    best = items[0]\n    for x in items\n      \n    return best\n  print biggest([3, 9, 2])' },
  { id: 'count', level: 'advanced', ar: 'عُدّ الحروف المتحركة في "education" (الناتج 5).', en: 'Count the vowels in "education" (prints 5).', expected: '5', starter: 'Vowels\n  count = 0\n  for ch in "education"\n    \n  print count' },
];

const BUGS: { id: string; level: Level; ar: string; en: string; buggy: string; fixed: string; expected: string; why: [string, string] }[] = [
  { id: 'off1', level: 'beginner', ar: 'المجموع يجب أن يكون 15 لكنه ليس كذلك', en: 'The sum should be 15 but is not', buggy: 'let sum = 0;\nfor (let i = 1; i < 5; i++) {\n  sum += i;\n}\nconsole.log(sum);\n', fixed: 'let sum = 0;\nfor (let i = 1; i <= 5; i++) {\n  sum += i;\n}\nconsole.log(sum);\n', expected: '15', why: ['خطأ بفارق واحد: الشرط i < 5 يتوقف قبل الرقم 5.', 'Off-by-one: i < 5 stops before 5.'] },
  { id: 'assign', level: 'intermediate', ar: 'الدالة يجب أن تُرجع "adult" للعمر 20', en: 'Should return "adult" for age 20', buggy: 'function kind(age) {\n  let label = "child";\n  if (age >= 18) {\n    let label = "adult";\n  }\n  return label;\n}\nconsole.log(kind(20));\n', fixed: 'function kind(age) {\n  let label = "child";\n  if (age >= 18) {\n    label = "adult";\n  }\n  return label;\n}\nconsole.log(kind(20));\n', expected: 'adult', why: ['تعريف متغير جديد داخل الشرط (let) يخفي المتغير الخارجي فلا يتغير.', 'Declaring a new let inside the block shadows the outer variable.'] },
];

function quizFrom(a: FileAnalysis, lang: 'ar' | 'en') {
  const k = (kind: string) => { let c = 0; walk(a.root, (n) => { if (n.kind === kind || (kind === 'if' && n.kind === 'elif')) c++; }); return c; };
  const fns: string[] = []; walk(a.root, (n) => { if (['function', 'method'].includes(n.kind) && n.name) fns.push(n.name); });
  const qs: { q: string; options: string[]; answer: string }[] = [];
  const num = (v: number) => [...new Set([v, v + 1, Math.max(0, v - 1), v + 2])].map(String).sort();
  qs.push({ q: lang === 'ar' ? 'كم حلقة تكرار في هذا الكود؟' : 'How many loops are in this code?', options: num(k('for') + k('while')), answer: String(k('for') + k('while')) });
  qs.push({ q: lang === 'ar' ? 'كم شرطًا (if / else if)؟' : 'How many conditions (if / else if)?', options: num(k('if')), answer: String(k('if')) });
  if (fns.length) qs.push({ q: lang === 'ar' ? 'كم دالة مُعرّفة؟' : 'How many functions are defined?', options: num(fns.length), answer: String(fns.length) });
  return qs;
}

export function Learn() {
  const t = useT();
  const s = useApp();
  const L = s.settings.lang;
  const [level, setLevel] = useState<Level | 'all'>('all');
  const [lesson, setLesson] = useState(LESSONS[0]);
  const [code, setCode] = useState(LESSONS[0].code);
  const [an, setAn] = useState<FileAnalysis | null>(null);
  const [steps, setSteps] = useState<[number, string, Record<string, string>][]>([]);
  const [i, setI] = useState(0);
  const [out, setOut] = useState('');
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [pick, setPick] = useState<CNode | null>(null);
  useEffect(() => { setCode(lesson.code); setSteps([]); setI(0); setAnswers({}); setPick(null); }, [lesson]);
  useEffect(() => { const h = setTimeout(() => engine.analyze(code, 'javascript', 'lesson.js').then(setAn), 200); return () => clearTimeout(h); }, [code]);
  const quiz = useMemo(() => (an ? quizFrom(an, L) : []), [an, L]);
  const trace = async () => {
    if (!an) return;
    const { instrumentJS } = await import('../../runtime/instrument');
    const r = await runCode('javascript', instrumentJS(code, an), { trace: true });
    setSteps(r.steps); setI(0); setOut(r.stdout + (r.error ? '\n' + r.error : ''));
  };
  const step = steps[i];
  const curNode = useMemo(() => {
    if (!step || !an) return null;
    let best: CNode | null = null;
    walk(an.root, (n) => { const r = n.ranges?.node; if (r && !n.props.inline && n.kind !== 'comment' && r.start.row === step[0] - 1) { if (!best) best = n; } });
    return best as CNode | null;
  }, [step, an]);
  const show = (l: Level) => level === 'all' || level === l;

  return (
    <Shell title={t('وضع التعلّم التفاعلي', 'Interactive learning')} actions={
      <select className="field w-auto" value={level} onChange={(e) => setLevel(e.target.value as Level)} aria-label={t('مستوى الصعوبة', 'Difficulty')}>
        <option value="all">{t('كل المستويات', 'All levels')}</option><option value="beginner">{t('مبتدئ', 'Beginner')}</option><option value="intermediate">{t('متوسط', 'Intermediate')}</option><option value="advanced">{t('متقدم', 'Advanced')}</option>
      </select>}>
      <h2 className="mb-2 text-[17px] font-semibold">{t('دروس: شاهد البرنامج يعمل خطوة بخطوة', 'Lessons: watch the program run step by step')}</h2>
      <div className="mb-3 flex flex-wrap gap-1.5">{LESSONS.filter((x) => show(x.level)).map((x) => <button key={x.id} className={`btn ${lesson.id === x.id ? 'border-synapse text-synapse' : ''}`} onClick={() => setLesson(x)}>{t(x.ar, x.en)}</button>)}</div>
      <div className="grid gap-3 lg:grid-cols-2 [&>*]:min-w-0">
        <div className="flex h-[340px] flex-col overflow-hidden rounded-xl border border-line bg-panel">
          <div className="min-h-0 flex-1"><CodeEditor value={code} lang="javascript" dark={s.settings.theme === 'dark'} onChange={setCode} traceLine={step?.[0] ?? null} /></div>
          <div className="flex flex-wrap items-center gap-1.5 border-t border-line p-1.5">
            <button className="btn btn-primary" onClick={trace}><Footprints size={13} />{t('نفّذ وتتبّع', 'Run & trace')}</button>
            <button className="btn btn-icon" onClick={() => setI(Math.max(0, i - 1))} disabled={!steps.length} aria-label="prev">‹</button>
            <button className="btn btn-icon" onClick={() => setI(Math.min(steps.length - 1, i + 1))} disabled={!steps.length} aria-label="next">›</button>
            <span className="mono text-[12px] text-muted">{steps.length ? `${i + 1}/${steps.length}` : ''}</span>
            {steps.length > 0 && <span className="chip text-ok">{t('تنفيذ فعلي', 'Real execution')}</span>}
            <button className="btn ms-auto" onClick={() => createProject({ name: t(lesson.ar, lesson.en), mode: 'code', files: [{ path: 'lesson.js', content: code, lang: 'javascript' }] })}>{t('افتح في مساحة العمل', 'Open in workspace')}</button>
          </div>
        </div>
        <div className="flex h-[340px] flex-col overflow-hidden rounded-xl border border-line bg-panel">
          <div className="min-h-0 flex-1 bg-ink p-1"><MapPreview root={an?.root || null} rtl={L === 'ar'} level={4} height={230} onPick={setPick} /></div>
          <div className="h-[110px] overflow-auto border-t border-line p-2 text-[12.5px]">
            {step ? <>
              <div className="mb-1">{t('الخطوة الحالية', 'Current step')}: <span className="mono">L{step[0]}</span> {curNode && <span className="text-muted">— {explainNode(curNode, L, 0)}</span>}</div>
              <div className="mono flex flex-wrap gap-1.5 ltr">{Object.entries(step[2]).map(([k, v]) => <span key={k} className="chip" style={{ borderColor: steps[i - 1]?.[2][k] !== v ? 'var(--saffron)' : undefined }}>{k} = {v}</span>)}</div>
            </> : pick ? <p>{explainNode(pick, L, 1)}</p> : <p className="text-muted">{t('اضغط «نفّذ وتتبّع» ثم تنقّل بين الخطوات، أو اضغط عقدة في الخريطة لشرحها.', 'Press Run & trace and move between steps, or click a map node for an explanation.')}</p>}
            {out && !step && <pre className="mono mt-1 ltr">{out}</pre>}
          </div>
        </div>
      </div>

      {quiz.length > 0 && (
        <section className="mt-6 rounded-xl border border-line bg-panel p-4">
          <h2 className="mb-2 font-semibold">{t('اختبار قصير عن هذا الكود', 'Short quiz on this code')}</h2>
          <p className="mb-2 text-[12px] text-muted">{t('الإجابات الصحيحة محسوبة من التحليل الفعلي للكود — عدّل الكود وستتغير الأسئلة.', 'Correct answers come from the real analysis — edit the code and the quiz changes.')}</p>
          <div className="grid gap-3 md:grid-cols-3 [&>*]:min-w-0">
            {quiz.map((q, k) => (
              <fieldset key={k} className="rounded-lg border border-line p-2"><legend className="px-1 text-[13px]">{q.q}</legend>
                <div className="flex flex-wrap gap-1">{q.options.map((o) => {
                  const chosen = answers[k] === o; const ok = o === q.answer;
                  return <button key={o} className="btn" style={chosen ? { borderColor: ok ? 'var(--ok)' : 'var(--danger)' } : undefined} onClick={() => setAnswers({ ...answers, [k]: o })}>{o}{chosen && (ok ? <CheckCircle2 size={13} className="text-ok" /> : <XCircle size={13} className="text-danger" />)}</button>;
                })}</div>
              </fieldset>
            ))}
          </div>
        </section>
      )}

      <h2 className="mb-2 mt-8 text-[17px] font-semibold">{t('تحديات: من الخريطة إلى الكود', 'Challenges: map to code')}</h2>
      <p className="mb-3 text-muted">{t('أكمل الخريطة (سطر لكل عقدة، مسافتان لكل مستوى). تُحوَّل إلى JavaScript وتُشغَّل ويُقارن الناتج بالمطلوب.', 'Complete the map (one node per line, 2 spaces per level). It is converted to JavaScript, run, and compared to the expected output.')}</p>
      <div className="grid gap-3 lg:grid-cols-3 [&>*]:min-w-0">{CHALLENGES.filter((c) => show(c.level)).map((c) => <Challenge key={c.id} c={c} />)}</div>

      <h2 className="mb-2 mt-8 text-[17px] font-semibold">{t('اكتشف الخطأ', 'Find the bug')}</h2>
      <div className="grid gap-3 lg:grid-cols-2 [&>*]:min-w-0">{BUGS.filter((b) => show(b.level)).map((b) => <BugHunt key={b.id} b={b} />)}</div>

      <h2 className="mb-2 mt-8 text-[17px] font-semibold">{t('تحدي: من الكود إلى الخريطة', 'Challenge: code to map')}</h2>
      <CodeToMap />
    </Shell>
  );
}

function Challenge({ c }: { c: (typeof CHALLENGES)[number] }) {
  const t = useT();
  const s = useApp();
  const [text, setText] = useState(c.starter);
  const [res, setRes] = useState<{ ok: boolean; out: string; code: string } | null>(null);
  const check = async () => {
    const lines = text.split('\n');
    const root = fromIndentedText(lines.slice(1).map((l) => l.slice(2)).join('\n'), lines[0]);
    const code = generate(root, { lang: 'javascript' }).main;
    const r = await runCode('javascript', code, { timeoutMs: 3000 });
    const out = (r.stdout + (r.error ? '\n' + r.error : '')).trim();
    setRes({ ok: out === c.expected, out, code });
  };
  return (
    <div className="rounded-xl border border-line bg-panel p-3">
      <p className="mb-2 text-[13.5px]">{t(c.ar, c.en)}</p>
      <textarea className="field mono ltr" rows={8} value={text} onChange={(e) => setText(e.target.value)} aria-label="map outline" />
      <div className="mt-2 flex gap-1.5"><button className="btn btn-primary" onClick={check}><Play size={13} />{t('تحقق', 'Check')}</button><button className="btn" onClick={() => { setText(c.starter); setRes(null); }} title={t('إعادة البدء', 'Start over')} aria-label={t('إعادة البدء', 'Start over')}><RotateCcw size={13} /></button></div>
      {res && <div className="mt-2 text-[12.5px]">
        <p className={res.ok ? 'text-ok' : 'text-danger'}>{res.ok ? t('أحسنت! الناتج صحيح.', 'Correct output!') : t('الناتج غير مطابق.', 'Output does not match.')}</p>
        {!res.ok && <div className="mono mt-1 grid grid-cols-2 gap-2 ltr"><pre className="rounded border border-line p-1">{t('ناتجك', 'yours')}:{'\n'}{res.out}</pre><pre className="rounded border border-line p-1">{t('المطلوب', 'expected')}:{'\n'}{c.expected}</pre></div>}
        <details className="mt-1"><summary className="cursor-pointer text-muted">{t('الكود المولَّد', 'Generated code')}</summary><pre className="mono overflow-auto text-[11.5px] ltr">{res.code}</pre></details>
        {s.settings.lang && null}
      </div>}
    </div>
  );
}

function BugHunt({ b }: { b: (typeof BUGS)[number] }) {
  const t = useT();
  const s = useApp();
  const [code, setCode] = useState(b.buggy);
  const [res, setRes] = useState<{ ok: boolean; out: string } | null>(null);
  const [tries, setTries] = useState(0);
  const check = async () => { const r = await runCode('javascript', code, { timeoutMs: 3000 }); const out = (r.stdout + (r.error ? '\n' + r.error : '')).trim(); setRes({ ok: out === b.expected, out }); setTries(tries + 1); };
  return (
    <div className="rounded-xl border border-line bg-panel p-3">
      <p className="mb-2 text-[13.5px]">{t(b.ar, b.en)} — {t('المطلوب', 'expected')}: <span className="mono">{b.expected}</span></p>
      <div className="h-44 overflow-hidden rounded-lg border border-line"><CodeEditor value={code} lang="javascript" dark={s.settings.theme === 'dark'} onChange={setCode} /></div>
      <button className="btn btn-primary mt-2" onClick={check}><Play size={13} />{t('شغّل وتحقق', 'Run & check')}</button>
      {res && <p className={`mt-2 text-[12.5px] ${res.ok ? 'text-ok' : 'text-danger'}`}>{res.ok ? t('تم الإصلاح!', 'Fixed!') : t(`الناتج: ${res.out}`, `Output: ${res.out}`)}</p>}
      {(res?.ok || tries >= 2) && <div className="mt-2 space-y-1"><p className="text-[12.5px] text-muted">{t(...b.why)}</p><DiffView before={b.buggy} after={b.fixed} /></div>}
    </div>
  );
}

function CodeToMap() {
  const t = useT();
  const s = useApp();
  const code = `function grade(score) {\n  if (score >= 90) {\n    return "A";\n  } else if (score >= 50) {\n    return "pass";\n  }\n  return "fail";\n}\nfor (const s of [95, 70, 20]) {\n  console.log(grade(s));\n}\n`;
  const [an, setAn] = useState<FileAnalysis | null>(null);
  const [ans, setAns] = useState({ fn: '', branches: '', loopVar: '' });
  const [checked, setChecked] = useState(false);
  useEffect(() => { engine.analyze(code, 'javascript', 'c2m.js').then(setAn); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const truth = useMemo(() => {
    if (!an) return null;
    let fn = '', br = 0, lv = '';
    walk(an.root, (n) => { if (n.kind === 'function') fn = n.name || ''; if (n.kind === 'if' || n.kind === 'elif') br++; if (n.kind === 'for') lv = (n.props.iterVar || '').replace(/^(const|let|var)\s+/, ''); });
    return { fn, branches: String(br), loopVar: lv };
  }, [an]);
  return (
    <div className="grid gap-3 rounded-xl border border-line bg-panel p-3 lg:grid-cols-2 [&>*]:min-w-0">
      <pre className="mono overflow-auto rounded-lg border border-line bg-ink p-2 text-[12.5px] ltr">{code}</pre>
      <div className="space-y-2">
        <p className="text-[13px]">{t('املأ عقد الخريطة كما تتوقعها، ثم قارن بخريطة المحلل:', 'Fill in the map nodes you expect, then compare with the analyzer’s map:')}</p>
        <label className="block"><span className="label">{t('اسم الدالة', 'Function name')}</span><input className="field ltr" value={ans.fn} onChange={(e) => setAns({ ...ans, fn: e.target.value })} /></label>
        <label className="block"><span className="label">{t('عدد عقد الشروط (if + else if)', 'Number of condition nodes (if + else if)')}</span><input className="field ltr" value={ans.branches} onChange={(e) => setAns({ ...ans, branches: e.target.value })} /></label>
        <label className="block"><span className="label">{t('متغير الحلقة', 'Loop variable')}</span><input className="field ltr" value={ans.loopVar} onChange={(e) => setAns({ ...ans, loopVar: e.target.value })} /></label>
        <button className="btn btn-primary" onClick={() => setChecked(true)}>{t('قارن', 'Compare')}</button>
        {checked && truth && <ul className="text-[12.5px]">{(['fn', 'branches', 'loopVar'] as const).map((k) => <li key={k} className={ans[k].trim() === truth[k] ? 'text-ok' : 'text-danger'}>{k}: {ans[k] || '—'} {ans[k].trim() === truth[k] ? '✓' : `✗ (${truth[k]})`}</li>)}</ul>}
        {checked && <div className="rounded-lg bg-ink p-1"><MapPreview root={an?.root || null} rtl={s.settings.lang === 'ar'} level={3} height={200} /></div>}
      </div>
    </div>
  );
}
