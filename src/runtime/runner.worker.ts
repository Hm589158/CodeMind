/// <reference lib="webworker" />
// Sandboxed code runner. Runs in a dedicated Worker (no DOM, no access to the app's storage or cookies).
// The main thread enforces a wall-clock timeout by terminating this worker.
//
// Output is streamed to the main thread as the program prints it, exactly as printed (prompts and
// `end=""` included). Input: the answers typed so far are given in `stdin`; when the program asks for
// one more and `interactive` is set, the run stops there and reports `needInput` — the main thread
// shows an input field after the prompt and runs the program again with the new answer (a replay:
// random numbers use the same seed, so the run repeats exactly up to that point).
import { transform } from 'sucrase';
import { PY_TRACE } from './instrument';
import { PY_RUN } from './python';

interface RunReq { id: number; lang: string; code: string; stdin: string[]; interactive: boolean; seed: number; file: string; trace: boolean; maxSteps: number; pyodideUrls: string[] }
type Step = [number, string, Record<string, string>];

const ctx = self as unknown as DedicatedWorkerGlobalScope;
let pyodide: any = null;
const MAX_OUT = 1_000_000;

function fmt(v: unknown): string {
  if (typeof v === 'string') return v;
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  if (v === undefined) return 'undefined';
  if (typeof v === 'function') return `[Function: ${v.name || 'anonymous'}]`;
  try { return typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v); } catch { return String(v); }
}

/** The program's output: kept exactly as written, sent to the page in small batches while it runs. */
function makeOut(id: number) {
  let buf = '', sent = 0, last = 0, cut = -1, full = false;
  const flush = () => { if (buf.length > sent) { ctx.postMessage({ id, out: buf.slice(sent) }); sent = buf.length; } last = performance.now(); };
  return {
    write(s: string) {
      if (cut >= 0 || full) return; // after the input point nothing more is shown
      buf += s;
      if (buf.length > MAX_OUT) { buf = buf.slice(0, MAX_OUT) + '\n… (output cut: more than 1 MB)\n'; full = true; }
      if (performance.now() - last > 50) flush();
    },
    /** the program needs one more answer: stop showing output here and tell the page at once */
    needInput() { if (cut >= 0) return; flush(); cut = buf.length; ctx.postMessage({ id, needInput: true, at: cut }); },
    get waiting() { return cut >= 0; },
    text() { return cut >= 0 ? buf.slice(0, cut) : buf; },
    flush,
  };
}

/** Same seeded random numbers on every replay of one run, so answering a question repeats the run exactly. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const NEED_INPUT = { cmNeedInput: true, toString: () => 'Waiting for input' };

async function runJS(req: RunReq) {
  const out = makeOut(req.id);
  const steps: Step[] = [];
  const stdin = [...req.stdin];
  const line = (a: unknown[]) => out.write(a.map(fmt).join(' ') + '\n');
  const con = { log: (...a: unknown[]) => line(a), error: (...a: unknown[]) => line(a), warn: (...a: unknown[]) => line(a), info: (...a: unknown[]) => line(a), debug: (...a: unknown[]) => line(a) };
  let src = req.code;
  if (/\b(import|export)\s/.test(src)) src = transform(src, { transforms: ['imports'] }).code;
  const __g = (f: () => unknown) => { try { const v = f(); return typeof v === 'function' ? undefined : fmt(v).slice(0, 80); } catch { return undefined; } };
  const __t = (ln: number, vars: () => Record<string, string | undefined>) => {
    if (steps.length >= req.maxSteps) throw new Error(`Step limit reached (${req.maxSteps})`);
    const v = vars(); const clean: Record<string, string> = {};
    for (const k in v) if (v[k] !== undefined) clean[k] = v[k]!;
    steps.push([ln, '', clean]);
  };
  const module = { exports: {} as Record<string, unknown> };
  // prompt() reads one line: what was typed is shown after the question, as in a terminal
  const prompt = (q?: unknown) => {
    if (q !== undefined && q !== null && q !== '') out.write(String(q));
    if (stdin.length) { const v = stdin.shift()!; out.write(v + '\n'); return v; }
    if (req.interactive) { out.needInput(); throw NEED_INPUT; }
    return '';
  };
  const deepEq = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  const fail = (m: string) => { throw new Error('AssertionError: ' + m); };
  const assert = Object.assign((v: unknown, m?: string) => { if (!v) fail(m || 'value is falsy'); }, {
    ok: (v: unknown, m?: string) => { if (!v) fail(m || 'value is falsy'); },
    equal: (a: unknown, b: unknown) => { if (a != b) fail(`${fmt(a)} == ${fmt(b)}`); }, // eslint-disable-line eqeqeq
    strictEqual: (a: unknown, b: unknown) => { if (a !== b) fail(`${fmt(a)} === ${fmt(b)}`); },
    deepStrictEqual: (a: unknown, b: unknown) => { if (!deepEq(a, b)) fail(`${fmt(a)} deep-equals ${fmt(b)}`); },
    deepEqual: (a: unknown, b: unknown) => { if (!deepEq(a, b)) fail(`${fmt(a)} deep-equals ${fmt(b)}`); },
  });
  const requireShim = (m: string) => { if (m === 'assert' || m === 'node:assert' || m === 'assert/strict' || m === 'node:assert/strict') return assert; throw new Error(`require('${m}') is not available in the browser sandbox`); };
  const process = { argv: ['node', 'main.js'], env: {}, stdout: { write: (s: unknown) => { out.write(String(s)); return true; } }, exit: () => { throw { cmExit: true }; } };
  const MathS = Object.create(Math) as Math; MathS.random = seeded(req.seed);
  const fn = new Function('console', 'prompt', 'require', 'module', 'exports', '__t', '__g', 'process', 'alert', 'Math', '"use strict";\n' + src);
  let error: string | undefined;
  try {
    const r = fn(con, prompt, requireShim, module, module.exports, __t, __g, process, (m: unknown) => line([m]), MathS);
    if (r instanceof Promise) await r;
  } catch (e) {
    if (e !== NEED_INPUT && !(e && (e as { cmExit?: boolean }).cmExit)) error = e instanceof Error ? `${e.name}: ${e.message}` : `Uncaught ${fmt(e)}`;
  }
  out.flush();
  // a question the program caught and ignored (try/catch around it) still means it is waiting for an answer
  return out.waiting ? { stdout: out.text(), steps, needInput: true } : { stdout: out.text(), error, steps };
}

async function loadPyodide(urls: string[]) {
  if (pyodide) return pyodide;
  for (const url of urls) {
    try {
      const mod = await import(/* @vite-ignore */ url + 'pyodide.mjs');
      pyodide = await mod.loadPyodide({ indexURL: url });
      return pyodide;
    } catch { /* try the next mirror */ }
  }
  throw new Error('Could not download the Python runtime (Pyodide). Check your internet connection — it is needed the first time only.');
}


async function runPython(req: RunReq) {
  const out = makeOut(req.id);
  ctx.postMessage({ id: req.id, status: 'loading-python' });
  const py = await loadPyodide(req.pyodideUrls);
  ctx.postMessage({ id: req.id, status: 'running' });
  // anything Python writes outside the program's own streams (rare) still reaches the output
  py.setStdout({ write: (b: Uint8Array) => { out.write(new TextDecoder().decode(b)); return b.length; } });
  py.setStderr({ write: (b: Uint8Array) => { out.write(new TextDecoder().decode(b)); return b.length; } });
  let error: string | undefined;
  let steps: Step[] = [];
  const g = py.globals.get('dict')();
  const stdin = py.toPy(req.stdin);
  try {
    g.set('__cm_src', req.code);
    g.set('__cm_file', req.file || 'main.py');
    g.set('__cm_stdin', stdin);
    g.set('__cm_interactive', req.interactive);
    g.set('__cm_seed', req.seed);
    g.set('__cm_trace', req.trace);
    g.set('__cm_write', (s: string) => out.write(s));
    g.set('__cm_need', () => out.needInput());
    py.runPython(PY_TRACE.replace(/__CM_MAX/g, String(req.maxSteps)), { globals: g });
    py.runPython(PY_RUN, { globals: g });
    const e = g.get('__cm_error');
    if (e) error = String(e);
  } catch (e) {
    error = String((e as Error)?.message || e).trim();
  } finally {
    try { if (req.trace) steps = g.get('__cm_steps').toJs({ create_proxies: false }) as Step[]; } catch { /* ignore */ }
    stdin.destroy?.();
    g.destroy();
  }
  out.flush();
  return out.waiting ? { stdout: out.text(), steps, needInput: true } : { stdout: out.text(), error, steps };
}

ctx.onmessage = async (ev: MessageEvent<RunReq>) => {
  const req = ev.data;
  const t0 = performance.now();
  try {
    const r = req.lang === 'python' ? await runPython(req) : await runJS(req);
    ctx.postMessage({ id: req.id, done: true, ...r, ms: Math.round(performance.now() - t0) });
  } catch (e) {
    ctx.postMessage({ id: req.id, done: true, stdout: '', error: String((e as Error)?.message || e), steps: [], ms: Math.round(performance.now() - t0) });
  }
};
