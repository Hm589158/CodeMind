import { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Square, StepBack, StepForward, Pause, FlaskConical, Footprints } from 'lucide-react';
import { useApp, currentRoot } from '../../state/store';
import { useT } from '../../shared/i18n';
import { runCode, stopRunner, RUNNABLE, RUN_VIA_JS, canRun } from '../../runtime/runner';
import { generate, GEN_TARGETS } from '../../core/codegen';
import { instrumentJS } from '../../runtime/instrument';
import { walk, type CNode } from '../../core/types';
import { summarize } from '../../core/explain';
import { ProblemsPanel } from './panels';
import { languageName } from '../../state/actions';
import { PreviewFrame } from '../preview/PreviewFrame';

export type BottomTab = 'output' | 'trace' | 'problems' | 'tests' | 'log' | 'info';

export async function runActive(opts: { trace?: boolean; stdin?: string[] } = {}) {
  const s = useApp.getState();
  const p = s.project; if (!p) return;
  const ar = s.settings.lang === 'ar';
  const f = p.files.find((x) => x.path === p.activeFile);
  let lang = f?.lang || '';
  let code = f?.content || '';
  let note: string | undefined;
  if (p.mode === 'design' || !f) {
    // idea maps: run the program the map describes, in the chosen language (others run as JavaScript)
    const root = currentRoot(s); if (!root) return;
    const target = (GEN_TARGETS as readonly string[]).includes(p.targetLang) ? p.targetLang : 'python';
    lang = target === 'python' ? 'python' : 'javascript';
    code = generate(root, { lang: lang as 'python', tests: false, title: p.name }).main;
    note = lang === target ? undefined : (ar ? `شُغّل البرنامج المولّد بلغة JavaScript (التشغيل المباشر لـ ${languageName(target)} غير متاح في المتصفح).` : `Ran the generated program as JavaScript (${languageName(target)} cannot run directly in the browser).`);
  } else if (RUN_VIA_JS.has(f.lang)) {
    // Java, Kotlin, C# and C++ run in the browser by translating them to JavaScript first
    const a = s.analyses[f.path];
    if (!a) { s.log_('warn', ar ? 'انتظر انتهاء تحليل الكود ثم أعد التشغيل.' : 'Wait for the code analysis to finish, then run again.'); return; }
    const g = generate(a.root, { lang: 'javascript', sourceLang: f.lang, tests: false });
    code = g.main; lang = 'javascript';
    const review = g.issues.filter((i) => i.severity !== 'assumption').length;
    note = ar
      ? `يعمل ${languageName(f.lang)} هنا بعد ترجمته إلى JavaScript${review ? ` — ${review} ملاحظة على الترجمة في «المشكلات»` : ''}. قد تختلف النتائج عن المترجم الحقيقي في الحالات المتقدمة.`
      : `${languageName(f.lang)} runs here by translating it to JavaScript${review ? ` (${review} translation note${review > 1 ? 's' : ''})` : ''}. Advanced programs can behave differently from a real compiler.`;
  } else if (!RUNNABLE.has(f.lang)) {
    s.log_('warn', `${languageName(f.lang)}: ${ar ? 'لا يمكن تشغيل هذا الملف. استخدم المعاينة لملفات HTML و CSS.' : 'This file cannot be run. HTML and CSS files are previewed instead.'}`); return;
  }
  // answers typed in advance (optional): the program uses them first, then asks for the rest in the output
  const pre = opts.stdin ?? (s.stdinText ? s.stdinText.split('\n') : []);
  while (pre.length && !pre[pre.length - 1].trim()) pre.pop();
  if (opts.trace && f && f.lang === 'javascript' && p.mode !== 'design') { const a = s.analyses[f.path]; if (a) code = instrumentJS(f.content, a); }
  const file = lang === 'python' ? (f?.lang === 'python' ? f.path.split('/').pop()! : 'main.py') : 'main.js';
  const sess: Session = { lang, code, file, note, trace: !!opts.trace, answers: pre, seed: Math.floor(Math.random() * 2 ** 31), shown: '', label: f?.path || p.name };
  session = sess;
  useApp.setState({ trace: { step: 0, active: false } });
  await runStep(sess);
}

/**
 * One run of a program: the answers typed so far go to its input requests. When it asks for one more, the
 * output waits with an input field after the question; the answer runs the program again from the start
 * with all the answers (same random numbers), so its output continues exactly where it stopped.
 */
interface Session { lang: string; code: string; file: string; note?: string; trace: boolean; answers: string[]; seed: number; shown: string; label: string }
let session: Session | null = null;

async function runStep(sess: Session) {
  const shown = sess.shown;
  let cur = '';
  useApp.setState({ run: { running: true, stdout: shown, steps: [], status: undefined } });
  const r = await runCode(sess.lang, sess.code, {
    trace: sess.trace, stdin: sess.answers, interactive: true, seed: sess.seed, file: sess.file,
    onStatus: (st) => { if (session === sess) useApp.setState({ run: { ...useApp.getState().run, status: st } }); },
    // the replay first repeats what is already shown; new output appears once it goes further
    onOutput: (c) => { cur += c; if (session === sess && cur.length > shown.length) useApp.setState({ run: { ...useApp.getState().run, stdout: cur } }); },
  });
  if (session !== sess) return; // stopped, or a new run started
  sess.shown = r.stdout;
  if (r.needInput) {
    useApp.setState({ run: { running: false, waiting: true, stdout: r.stdout, steps: [], note: sess.note } });
    return;
  }
  session = null;
  useApp.setState({ run: { running: false, stdout: r.stdout, error: r.error, steps: r.steps || [], ms: r.ms, note: sess.note }, trace: { step: 0, active: sess.trace && (r.steps?.length || 0) > 0 } });
  useApp.getState().log_('info', `${sess.label}: ${r.error ? r.error.split('\n').pop() : 'OK'} (${r.ms} ms)`);
}

/** The user typed a line for the waiting program. */
export function answerInput(line: string) {
  const sess = session; if (!sess || !useApp.getState().run.waiting) return;
  sess.answers.push(line);
  sess.shown += line + '\n';
  runStep(sess);
}

/** Stop the program (running or waiting for input); what it printed stays. */
export function stopProgram() {
  const st = useApp.getState();
  session = null;
  if (st.run.running) stopRunner();
  useApp.setState({ run: { running: false, stdout: st.run.stdout, steps: [], error: st.settings.lang === 'ar' ? 'أُوقف التنفيذ' : 'Stopped' } });
}

/** The line the user types for a program waiting for input, right after its question. */
function AnswerField() {
  const t = useT();
  const [v, setV] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); ref.current?.scrollIntoView({ block: 'nearest' }); }, []);
  return (
    <input
      ref={ref} id="program-answer" value={v} onChange={(e) => setV(e.target.value)}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); answerInput(v); } }}
      className="mono inline-block w-[16ch] max-w-full border-0 border-b-2 border-brand bg-transparent p-0 text-[12.5px] text-text caret-brand outline-none placeholder:text-muted focus-visible:outline-none max-md:text-[16px]"
      aria-label={t('إدخال البرنامج: اكتب ثم Enter', 'Program input: type, then press Enter')} placeholder={t('اكتب ثم Enter', 'type, then Enter')}
      autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} enterKeyHint="send" dir="auto"
    />
  );
}

/** Static walk through statements in source order — an educational simulation, not a real execution. */
function simulate(root: CNode): [number, string, Record<string, string>][] {
  const out: [number, string, Record<string, string>][] = [];
  walk(root, (n) => { if (n.props.inline || n.kind === 'comment' || ['file', 'program', 'class', 'import'].includes(n.kind)) return; const r = n.ranges?.node; if (r) out.push([r.start.row + 1, n.label || n.kind, {}]); });
  return out;
}

export function BottomPanel({ tab, setTab, onJump }: { tab: BottomTab; setTab: (t: BottomTab) => void; onJump: (line: number) => void }) {
  const t = useT();
  const s = useApp();
  const p = s.project!;
  const f = p.files.find((x) => x.path === p.activeFile);
  const a = s.analyses[p.activeFile];
  const stdin = s.stdinText;
  const setStdin = (v: string) => useApp.setState({ stdinText: v });
  const [playing, setPlaying] = useState(false);
  const [simulated, setSimulated] = useState(false);
  const [testOut, setTestOut] = useState('');
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const outRef = useRef<HTMLPreElement>(null);
  // the output follows the program as it prints
  useEffect(() => { const el = outRef.current; if (el) el.scrollTop = el.scrollHeight; }, [s.run.stdout, s.run.waiting, s.run.error]);
  const steps = s.run.steps;
  const step = steps[s.trace.step];
  const prev = steps[s.trace.step - 1];
  const root = currentRoot(s);

  useEffect(() => {
    if (!playing) { if (timer.current) clearInterval(timer.current); return; }
    timer.current = setInterval(() => {
      const st = useApp.getState();
      if (st.trace.step >= st.run.steps.length - 1) { setPlaying(false); return; }
      useApp.setState({ trace: { ...st.trace, step: st.trace.step + 1 } });
    }, 650);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [playing]);

  const go = (i: number) => useApp.setState({ trace: { active: true, step: Math.max(0, Math.min(steps.length - 1, i)) } });
  const startTrace = async () => {
    setSimulated(false);
    if (f && RUNNABLE.has(f.lang)) await runActive({ trace: true, stdin: stdin.split('\n') });
    else if (root) { setSimulated(true); useApp.setState({ run: { running: false, stdout: '', steps: simulate(root) }, trace: { step: 0, active: true } }); }
  };

  const testFiles = p.files.filter((x) => /(^|\/)(test_\w+\.py|\w+\.test\.(js|ts))$/.test(x.path));
  const runTests = async () => {
    setTestOut(t('جارٍ تشغيل الاختبارات…', 'Running tests…'));
    const outs: string[] = [];
    for (const tf of testFiles) {
      const dir = tf.path.includes('/') ? tf.path.slice(0, tf.path.lastIndexOf('/') + 1) : '';
      const main = p.files.find((x) => x.path === dir + (tf.lang === 'python' ? 'main.py' : 'main.js'));
      if (!main) { outs.push(`${tf.path}: main file not found`); continue; }
      let code = '';
      if (tf.lang === 'python') code = main.content.replace(/^if __name__ == "__main__":[\s\S]*$/m, '') + '\n' + tf.content.replace(/^from main import \*$/m, '').replace(/unittest\.main\(\)/, 'unittest.main(argv=["t"], exit=False, verbosity=2)');
      else code = main.content.replace(/^if \(typeof (module|require|process)[\s\S]*?\n\}\n/m, '').replace(/^export \{[^}]*\};?$/m, '').replace(/^if \(typeof module !== "undefined"\).*$/m, '') + '\n' + tf.content.replace(/^(const|import) \{[^}]*\} = require\(['"]\.\/main(\.js)?['"]\);?$|^import \{[^}]*\} from ['"]\.\/main(\.ts)?['"];?$/m, '').replace(/^import assert from 'node:assert';$/m, "const assert = require('node:assert');");
      const r = await runCode(tf.lang, code, { timeoutMs: 60000 });
      outs.push(`▶ ${tf.path}\n${r.stdout}${r.error ? `\n✗ ${r.error}` : '\n✓ ' + t('اكتمل', 'done')}`);
    }
    setTestOut(outs.join('\n\n') || t('لا توجد ملفات اختبار. ولّد الكود من الخريطة مع خيار الاختبارات.', 'No test files. Generate code from a map with tests enabled.'));
  };

  const changed = useMemo(() => new Set(step ? Object.keys(step[2]).filter((k) => !prev || prev[2][k] !== step[2][k]) : []), [step, prev]);
  const web = !!f && (f.lang === 'html' || f.lang === 'css');
  const tabs: [BottomTab, string][] = [['output', web ? t('المعاينة', 'Preview') : t('المخرجات', 'Output')], ['trace', t('تتبع التنفيذ', 'Execution trace')], ['problems', t('الأخطاء', 'Problems') + (a?.diagnostics.filter((d) => d.severity === 'error').length ? ` (${a.diagnostics.filter((d) => d.severity === 'error').length})` : '')], ['tests', t('الاختبارات', 'Tests')], ['log', t('سجل العمليات', 'Activity log')], ['info', t('معلومات التحليل', 'Analysis info')]];
  // idea maps have no source file: only the program output and the activity log apply
  const shown = p.mode === 'design' ? tabs.filter(([k]) => k === 'output' || k === 'log') : tabs;
  const sum = root ? summarize(root) : null;
  return (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <div className="flex items-center overflow-x-auto border-b border-line" role="tablist">
        {shown.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className="tab shrink-0" onClick={() => setTab(k)}>{l}</button>)}
        {/* room for the panel's close button, so the last tab can scroll out from under it */}
        <span aria-hidden className="w-12 shrink-0 self-stretch" />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === 'output' && f && (f.lang === 'html' || f.lang === 'css') && <div className="flex h-full min-h-0 flex-col"><PreviewFrame /></div>}
        {tab === 'output' && !(f && (f.lang === 'html' || f.lang === 'css')) && (
          <div className="flex h-full min-h-0 flex-col md:flex-row">
            <pre ref={outRef} className="mono min-h-[96px] flex-1 overflow-auto whitespace-pre-wrap p-2.5 text-[12.5px] ltr" aria-live="polite" onClick={() => document.getElementById('program-answer')?.focus()}>
              {s.run.stdout}
              {s.run.running && !s.run.stdout && <span className="text-muted">{s.run.status === 'loading-python' ? t('جارٍ تحميل بيئة Python (Pyodide) لأول مرة — يتطلب الإنترنت…', 'Loading Python (Pyodide) for the first time — needs internet…') : t('جارٍ التشغيل في بيئة معزولة…', 'Running in an isolated sandbox…')}</span>}
              {s.run.waiting && <AnswerField key={s.run.stdout.length} />}
              {s.run.error && <span className="text-danger">{s.run.stdout && !s.run.stdout.endsWith('\n') ? '\n' : ''}{s.run.error}</span>}
              {!s.run.running && !s.run.waiting && s.run.ms !== undefined && <span className="text-muted">{'\n'}— {s.run.ms} ms</span>}
              {!s.run.running && s.run.note && <span className="text-muted">{'\n'}ⓘ {s.run.note}</span>}
              {!s.run.running && !s.run.waiting && !s.run.stdout && !s.run.error && s.run.ms !== undefined && <span className="text-muted">{'\n'}{t('(انتهى البرنامج دون أن يطبع شيئًا)', '(the program finished without printing anything)')}</span>}
            </pre>
            <div className="w-full shrink-0 border-t border-line p-2 max-md:flex max-md:items-end max-md:justify-end max-md:gap-2 md:w-56 md:border-s md:border-t-0">
              <div className="min-w-0 flex-1 max-md:hidden">
              <label className="label" htmlFor="program-input">{t('إجابات مسبقة (اختياري، سطر لكل إدخال)', 'Answers in advance (optional, one per line)')}</label>
              <textarea id="program-input" className="field mono ltr" value={stdin} onChange={(e) => setStdin(e.target.value)} placeholder={t('مثال:\nسارة\n20', 'e.g.\nSara\n20')} rows={2} />
              </div>
              <div className="mt-1.5 flex gap-1.5 max-md:mt-0">
                <button className="btn btn-primary" onClick={() => runActive({ stdin: stdin.split('\n') })} disabled={s.run.running || (p.mode !== 'design' && !canRun(f?.lang))}><Play size={13} />{t('تشغيل', 'Run')}</button>
                {(s.run.running || s.run.waiting) && <button className="btn" onClick={stopProgram}><Square size={13} />{t('إيقاف', 'Stop')}</button>}
              </div>
              <p className="mt-1.5 text-[11px] text-muted max-md:hidden">{t('عندما يطلب البرنامج إدخالاً، اكتب الإجابة في المخرجات واضغط Enter. يعمل في Web Worker معزول مع مهلة زمنية.', 'When the program asks for input, type the answer in the output and press Enter. Runs in an isolated Web Worker with a time limit.')}</p>
            </div>
          </div>
        )}
        {tab === 'trace' && (
          <div className="flex h-full min-h-0 flex-col">
            <div className="flex flex-wrap items-center gap-1.5 border-b border-line p-1.5">
              <button className="btn btn-primary" onClick={startTrace} disabled={s.run.running}><Footprints size={13} />{t('ابدأ التتبع', 'Start trace')}</button>
              <button className="btn btn-icon" onClick={() => go(s.trace.step - 1)} disabled={!steps.length} aria-label={t('السابق', 'Previous')}><StepBack size={14} className="rtl:rotate-180" /></button>
              <button className="btn btn-icon" onClick={() => setPlaying(!playing)} disabled={!steps.length} aria-label={playing ? 'pause' : 'play'}>{playing ? <Pause size={14} /> : <Play size={14} />}</button>
              <button className="btn btn-icon" onClick={() => go(s.trace.step + 1)} disabled={!steps.length} aria-label={t('التالي', 'Next')}><StepForward size={14} className="rtl:rotate-180" /></button>
              <input type="range" min={0} max={Math.max(0, steps.length - 1)} value={s.trace.step} onChange={(e) => go(Number(e.target.value))} className="min-w-[120px] flex-1" aria-label={t('الخطوة', 'Step')} />
              <span className="mono text-[12px] text-muted">{steps.length ? `${s.trace.step + 1}/${steps.length}` : '—'}</span>
              {steps.length > 0 && <span className={`chip ${simulated ? 'text-saffron' : 'text-ok'}`}>{simulated ? t('محاكاة تعليمية (بدون تنفيذ)', 'Educational simulation (not executed)') : t('تنفيذ فعلي', 'Real execution')}</span>}
              {steps.length > 0 && <button className="btn btn-ghost" onClick={() => useApp.setState({ trace: { step: 0, active: false } })}>{t('إنهاء', 'End')}</button>}
            </div>
            {step ? (
              <div className="grid min-h-0 flex-1 gap-2 overflow-auto p-2 md:grid-cols-[200px_1fr]">
                <div><div className="label">{t('السطر الحالي', 'Current line')}</div><div className="mono text-[13px]">L{step[0]} {step[1] && step[1] !== '<module>' ? `· ${step[1]}()` : ''}</div>
                  <button className="btn mt-1 h-7" onClick={() => onJump(step[0])}>{t('اذهب للسطر', 'Go to line')}</button></div>
                <table className="mono w-full text-[12.5px] ltr"><thead><tr className="text-muted"><th className="text-left font-normal">{t('المتغير', 'variable')}</th><th className="text-left font-normal">{t('القيمة', 'value')}</th></tr></thead>
                  <tbody>{Object.entries(step[2]).map(([k, v]) => <tr key={k} style={{ background: changed.has(k) ? 'color-mix(in srgb, var(--saffron) 18%, transparent)' : undefined }}><td className="pe-4">{k}</td><td className="break-all">{v}</td></tr>)}</tbody></table>
                {!Object.keys(step[2]).length && <p className="text-muted">{simulated ? t('المحاكاة التعليمية تعرض ترتيب الخطوات فقط بدون قيم. للتتبع الحقيقي بالقيم استخدم Python أو JavaScript.', 'The simulation shows step order only. Use Python or JavaScript for real values.') : t('لا توجد متغيرات في هذا النطاق بعد.', 'No variables in scope yet.')}</p>}
              </div>
            ) : <p className="p-3 text-muted">{s.run.error ? <span className="text-danger">{s.run.error}</span> : t('اضغط «ابدأ التتبع» لتنفيذ البرنامج خطوة بخطوة؛ ستضيء العقدة والسطر الحاليان وتظهر قيم المتغيرات.', 'Press Start trace to run step by step; the current node and line light up with variable values.')}</p>}
          </div>
        )}
        {tab === 'problems' && <ProblemsPanel onJump={onJump} />}
        {tab === 'tests' && (
          <div className="p-2">
            <button className="btn btn-primary" onClick={runTests} disabled={!testFiles.length}><FlaskConical size={13} />{t('تشغيل الاختبارات', 'Run tests')} ({testFiles.length})</button>
            <pre className="mono mt-2 whitespace-pre-wrap text-[12.5px] ltr">{testOut || (testFiles.length ? '' : t('لا توجد ملفات اختبار قابلة للتشغيل في المتصفح (test_*.py أو *.test.js/ts).', 'No browser-runnable test files (test_*.py or *.test.js/ts).'))}</pre>
          </div>
        )}
        {tab === 'log' && (
          <ul className="mono space-y-0.5 p-2 text-[12px]">
            {[...s.log].reverse().map((l, i) => <li key={i} className={l.level === 'error' ? 'text-danger' : l.level === 'warn' ? 'text-saffron' : 'text-muted'}>{new Date(l.ts).toLocaleTimeString()} {l.msg}</li>)}
          </ul>
        )}
        {tab === 'info' && (
          <div className="grid gap-x-6 gap-y-1 p-3 text-[12.5px] sm:grid-cols-2">
            {a ? <>
              <span>{t('اللغة', 'Language')}: <b>{languageName(a.language)}</b></span>
              <span>{t('محرك التحليل', 'Engine')}: <b>{a.engine === 'tree-sitter' ? 'Tree-sitter (AST)' : t('أنماط جزئية', 'Partial patterns')}</b></span>
              <span>{t('الأسطر', 'Lines')}: <b>{a.stats.lines}</b></span>
              <span>{t('عقد التمثيل الوسيط', 'IR nodes')}: <b>{a.stats.nodes}</b></span>
              <span>{t('الدوال', 'Functions')}: <b>{a.stats.functions}</b> · {t('الأصناف', 'Classes')}: <b>{a.stats.classes}</b></span>
              <span>{t('زمن التحليل', 'Analysis time')}: <b>{a.stats.ms} ms</b></span>
              <span>{t('العلاقات', 'Relations')}: <b>{a.edges.length}</b></span>
              {sum && <span>{t('شروط/حلقات', 'Branches/loops')}: <b>{sum.branches}/{sum.loops}</b></span>}
              <span>{t('ملفات المشروع', 'Project files')}: <b>{p.files.length}</b></span>
            </> : <span className="text-muted">{p.mode === 'design' ? t('وضع التصميم: الخريطة هي المصدر. حوّلها إلى كود لرؤية التحليل.', 'Design mode: the map is the source. Convert it to code to see analysis.') : t('لا يوجد تحليل بعد.', 'No analysis yet.')}</span>}
          </div>
        )}
      </div>
    </div>
  );
}
