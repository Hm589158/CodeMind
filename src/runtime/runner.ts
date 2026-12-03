import RunnerWorker from './runner.worker.ts?worker';

export interface RunResult { stdout: string; error?: string; steps: [number, string, Record<string, string>][]; ms: number; timedOut?: boolean; needInput?: boolean }
export interface RunOptions {
  /** answers to the program's input requests, in order */
  stdin?: string[];
  /** when the answers run out: stop and report `needInput` (true) or give end-of-input as a real program would (false) */
  interactive?: boolean;
  /** seed for random numbers: the same seed repeats a run exactly */
  seed?: number;
  /** file name shown in error messages */
  file?: string;
  trace?: boolean; timeoutMs?: number; maxSteps?: number;
  onStatus?: (s: string) => void;
  /** output as the program prints it */
  onOutput?: (chunk: string) => void;
}
/** Where the Python runtime is downloaded from (first run only); tried in order. VITE_PYODIDE_URL overrides it. */
export const PYODIDE_URLS: string[] = (import.meta.env.VITE_PYODIDE_URL as string | undefined)
  ? [import.meta.env.VITE_PYODIDE_URL as string]
  : ['https://cdn.jsdelivr.net/pyodide/v314.0.8/full/', 'https://cdn.jsdelivr.net/npm/pyodide@314.0.8/'];
export const RUNNABLE = new Set(['python', 'javascript']);
/** Languages the Run button can run: Python and JavaScript directly, the others translated to JavaScript first. */
export const RUN_VIA_JS = new Set(['java', 'kotlin', 'csharp', 'cpp']);
export const canRun = (lang?: string) => !!lang && (RUNNABLE.has(lang) || RUN_VIA_JS.has(lang));

let worker: Worker | null = null;
let seq = 0;
let cancelCurrent: (() => void) | null = null;

function getWorker() { if (!worker) worker = new RunnerWorker(); return worker; }

/** Run code in an isolated worker with a hard timeout (the worker is killed and recreated on timeout). */
export function runCode(lang: string, code: string, opts: RunOptions = {}): Promise<RunResult> {
  const w = getWorker();
  const id = ++seq;
  const timeout = opts.timeoutMs ?? (lang === 'python' ? 20000 : 5000);
  const t0 = performance.now();
  let streamed = '';
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let settled = false;
    const finish = (r: RunResult) => {
      if (settled) return; settled = true;
      clearTimeout(timer); w.removeEventListener('message', onMsg);
      if (cancelCurrent === cancel) cancelCurrent = null;
      resolve(r);
    };
    const kill = () => { w.terminate(); if (worker === w) worker = null; };
    const cancel = () => { kill(); finish({ stdout: streamed, error: 'Stopped', steps: [], ms: Math.round(performance.now() - t0) }); };
    cancelCurrent = cancel;
    // the time limit applies to the program itself, not to downloading the Python runtime the first time
    const arm = (ms: number, msg: string) => {
      clearTimeout(timer);
      timer = setTimeout(() => { kill(); finish({ stdout: streamed, error: msg, steps: [], ms, timedOut: true }); }, ms);
    };
    const limit = `Timed out after ${timeout / 1000}s (an endless loop?) — execution stopped.`;
    arm(timeout, limit);
    const onMsg = (ev: MessageEvent) => {
      const d = ev.data;
      if (d.id !== id) return;
      if (d.out !== undefined) { streamed += d.out; opts.onOutput?.(d.out); return; }
      if (d.needInput && !d.done) {
        // the program asked for input: it normally stops at once; one that caught the request and went on is stopped
        const at = d.at as number;
        clearTimeout(timer);
        timer = setTimeout(() => { kill(); finish({ stdout: streamed.slice(0, at), steps: [], ms: Math.round(performance.now() - t0), needInput: true }); }, 1500);
        return;
      }
      if (d.status) {
        if (d.status === 'loading-python') arm(180000, 'The Python runtime took too long to download. Check the connection and press Run again.');
        if (d.status === 'running') arm(timeout, limit);
        opts.onStatus?.(d.status); return;
      }
      finish(d as RunResult);
    };
    w.addEventListener('message', onMsg);
    w.postMessage({
      id, lang, code, stdin: opts.stdin || [], interactive: !!opts.interactive, seed: opts.seed ?? 1, file: opts.file || (lang === 'python' ? 'main.py' : 'main.js'),
      trace: !!opts.trace, maxSteps: opts.maxSteps ?? 2000, pyodideUrls: PYODIDE_URLS,
    });
  });
}

/** Stop the running program (its partial output is kept). */
export function stopRunner() { if (cancelCurrent) cancelCurrent(); else { worker?.terminate(); worker = null; } }
