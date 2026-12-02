import RunnerWorker from './runner.worker.ts?worker';

export interface RunResult { stdout: string; error?: string; steps: [number, string, Record<string, string>][]; ms: number; timedOut?: boolean }
export const PYODIDE_URL = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/';
export const RUNNABLE = new Set(['python', 'javascript', 'typescript']);

let worker: Worker | null = null;
let seq = 0;

function getWorker() { if (!worker) worker = new RunnerWorker(); return worker; }

/** Run code in an isolated worker with a hard timeout (the worker is killed and recreated on timeout). */
export function runCode(lang: string, code: string, opts: { stdin?: string[]; trace?: boolean; timeoutMs?: number; maxSteps?: number; onStatus?: (s: string) => void } = {}): Promise<RunResult> {
  const w = getWorker();
  const id = ++seq;
  const timeout = opts.timeoutMs ?? (lang === 'python' ? 60000 : 5000);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      w.terminate(); worker = null;
      resolve({ stdout: '', error: `Timed out after ${timeout / 1000}s (infinite loop?) — execution stopped.`, steps: [], ms: timeout, timedOut: true });
    }, timeout);
    const onMsg = (ev: MessageEvent) => {
      if (ev.data.id !== id) return;
      if (ev.data.status) { opts.onStatus?.(ev.data.status); return; }
      clearTimeout(timer);
      w.removeEventListener('message', onMsg);
      resolve(ev.data as RunResult);
    };
    w.addEventListener('message', onMsg);
    w.postMessage({ id, lang, code, stdin: opts.stdin || [], trace: !!opts.trace, maxSteps: opts.maxSteps ?? 2000, pyodideUrl: PYODIDE_URL });
  });
}

export function stopRunner() { worker?.terminate(); worker = null; }
