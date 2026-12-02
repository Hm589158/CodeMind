import EngineWorker from './engine.worker.ts?worker';
import type { FileAnalysis } from '../core/types';
import type { EditOp, PatchResult } from '../core/sync';
import type { GenOptions, GenResult } from '../core/codegen';
import type { CNode } from '../core/types';
import type { Graph } from '../core/graph';

/** RPC client for the analysis engine worker. Long jobs can be cancelled (the worker is restarted). */
let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void; onProgress?: (p: number, label: string) => void }>();

function boot(): Worker {
  if (worker) return worker;
  worker = new EngineWorker();
  worker.onmessage = (ev) => {
    const { id, result, error, progress, label } = ev.data;
    const p = pending.get(id);
    if (!p) return;
    if (progress !== undefined) { p.onProgress?.(progress, label); return; }
    pending.delete(id);
    if (error) p.reject(new Error(error)); else p.resolve(result);
  };
  const base = new URL(import.meta.env.BASE_URL || './', document.baseURI).href;
  worker.postMessage({ id: 0, type: 'init', payload: { base } });
  return worker;
}

function call<T>(type: string, payload: unknown, onProgress?: (p: number, label: string) => void): Promise<T> {
  const w = boot();
  const id = ++seq;
  return new Promise<T>((resolve, reject) => { pending.set(id, { resolve, reject, onProgress }); w.postMessage({ id, type, payload }); });
}

export const engine = {
  analyze: (code: string, lang: string, file: string) => call<FileAnalysis>('analyze', { code, lang, file }),
  analyzeProject: (files: { path: string; content: string; lang: string }[], onProgress?: (p: number, label: string) => void) => call<FileAnalysis[]>('analyzeProject', { files }, onProgress),
  edit: (code: string, analysis: FileAnalysis, op: EditOp) => call<PatchResult>('edit', { code, analysis, op }),
  detect: (code: string, filename?: string) => call<string>('detect', { code, filename }),
  generate: (root: CNode, opts: GenOptions) => call<GenResult>('generate', { root, opts }),
  ast: (code: string, lang: string, max = 600) => call<Graph>('ast', { code, lang, max }),
  /** Abort everything in flight (e.g. a huge project analysis). */
  cancel() {
    worker?.terminate(); worker = null;
    for (const [, p] of pending) p.reject(new Error('cancelled'));
    pending.clear();
  },
};
