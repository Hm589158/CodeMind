/// <reference lib="webworker" />
// Sandboxed code runner. Runs in a dedicated Worker (no DOM, no access to the app's storage or cookies).
// The main thread enforces a wall-clock timeout by terminating this worker.
import { transform } from 'sucrase';
import { PY_TRACE } from './instrument';

interface RunReq { id: number; lang: string; code: string; stdin: string[]; trace: boolean; maxSteps: number; pyodideUrls: string[] }
type Step = [number, string, Record<string, string>];

const ctx = self as unknown as DedicatedWorkerGlobalScope;
let pyodide: any = null;

function fmt(v: unknown): string {
  if (typeof v === 'string') return v;
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  try { return typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v); } catch { return String(v); }
}

async function runJS(req: RunReq) {
  const out: string[] = [];
  const steps: Step[] = [];
  const stdin = [...req.stdin];
  const con = {
    log: (...a: unknown[]) => out.push(a.map(fmt).join(' ')),
    error: (...a: unknown[]) => out.push(a.map(fmt).join(' ')),
    warn: (...a: unknown[]) => out.push(a.map(fmt).join(' ')),
    info: (...a: unknown[]) => out.push(a.map(fmt).join(' ')),
  };
  let src = req.code;
  if (/\b(import|export)\s/.test(src)) src = transform(src, { transforms: ['imports'] }).code;
  const __g = (f: () => unknown) => { try { const v = f(); return typeof v === 'function' ? undefined : fmt(v).slice(0, 80); } catch { return undefined; } };
  const __t = (line: number, vars: () => Record<string, string | undefined>) => {
    if (steps.length >= req.maxSteps) throw new Error(`Step limit reached (${req.maxSteps})`);
    const v = vars(); const clean: Record<string, string> = {};
    for (const k in v) if (v[k] !== undefined) clean[k] = v[k]!;
    steps.push([line, '', clean]);
  };
  const module = { exports: {} as Record<string, unknown> };
  const prompt = (q?: string) => { if (q) out.push(String(q)); return stdin.length ? stdin.shift()! : ''; };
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
  const fn = new Function('console', 'prompt', 'require', 'module', 'exports', '__t', '__g', 'process', 'alert', '"use strict";\n' + src);
  let error: string | undefined;
  try {
    const r = fn(con, prompt, requireShim, module, module.exports, __t, __g, { argv: ['node', 'main.js'], env: {} }, (m: unknown) => out.push(fmt(m)));
    if (r instanceof Promise) await r;
  } catch (e) { error = e instanceof Error ? `${e.name}: ${e.message}` : String(e); }
  return { stdout: out.join('\n'), error, steps };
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
  const out: string[] = [];
  ctx.postMessage({ id: req.id, status: 'loading-python' });
  const py = await loadPyodide(req.pyodideUrls);
  ctx.postMessage({ id: req.id, status: 'running' });
  const stdin = [...req.stdin];
  py.setStdout({ batched: (s: string) => out.push(s) });
  py.setStderr({ batched: (s: string) => out.push(s) });
  py.setStdin({ stdin: () => (stdin.length ? stdin.shift()! : null) });
  let error: string | undefined;
  let steps: Step[] = [];
  const g = py.globals.get('dict')();
  try {
    g.set('__name__', '__main__');
    g.set('__cm_src', req.code);
    if (req.trace) {
      py.runPython(PY_TRACE.replace(/__CM_MAX/g, String(req.maxSteps)), { globals: g });
      py.runPython(`import sys\nsys.settrace(__cm_tr)\ntry:\n    exec(compile(__cm_src, '<main>', 'exec'), {'__name__': '__main__'})\nfinally:\n    sys.settrace(None)`, { globals: g });
    } else {
      py.runPython(`exec(compile(__cm_src, '<main>', 'exec'), {'__name__': '__main__'})`, { globals: g });
    }
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    const lines = msg.trim().split('\n');
    error = lines.slice(-3).join('\n');
  } finally {
    try { if (req.trace) steps = g.get('__cm_steps').toJs({ create_proxies: false }) as Step[]; } catch { /* ignore */ }
    g.destroy();
  }
  return { stdout: out.join('\n'), error, steps };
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
