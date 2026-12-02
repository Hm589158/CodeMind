import RunnerWorker from './runner.worker.ts?worker';

export interface RunResult { stdout: string; error?: string; steps: [number, string, Record<string, string>][]; ms: number; timedOut?: boolean }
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

function getWorker() { if (!worker) worker = new RunnerWorker(); return worker; }

/** Run code in an isolated worker with a hard timeout (the worker is killed and recreated on timeout). */
export function runCode(lang: string, code: string, opts: { stdin?: string[]; trace?: boolean; timeoutMs?: number; maxSteps?: number; onStatus?: (s: string) => void } = {}): Promise<RunResult> {
  const w = getWorker();
  const id = ++seq;
  const timeout = opts.timeoutMs ?? (lang === 'python' ? 20000 : 5000);
  return new Promise((resolve) => {
    // the time limit applies to the program itself, not to downloading the Python runtime the first time
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = (ms: number, msg: string) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        w.terminate(); worker = null;
        resolve({ stdout: '', error: msg, steps: [], ms, timedOut: true });
      }, ms);
    };
    arm(timeout, `Timed out after ${timeout / 1000}s (infinite loop?) — execution stopped.`);
    const onMsg = (ev: MessageEvent) => {
      if (ev.data.id !== id) return;
      if (ev.data.status) {
        if (ev.data.status === 'loading-python') arm(180000, 'The Python runtime took too long to download. Check the connection and press Run again.');
        if (ev.data.status === 'running') arm(timeout, `Timed out after ${timeout / 1000}s (infinite loop?) — execution stopped.`);
        opts.onStatus?.(ev.data.status); return;
      }
      clearTimeout(timer);
      w.removeEventListener('message', onMsg);
      resolve(ev.data as RunResult);
    };
    w.addEventListener('message', onMsg);
    w.postMessage({ id, lang, code, stdin: opts.stdin || [], trace: !!opts.trace, maxSteps: opts.maxSteps ?? 2000, pyodideUrls: PYODIDE_URLS });
  });
}

export function stopRunner() { worker?.terminate(); worker = null; }
