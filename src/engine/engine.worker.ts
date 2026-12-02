/// <reference lib="webworker" />
import { configureParser } from '../core/parser';
import { analyzeCode } from '../core/analyze';
import { applyEdit, type EditOp } from '../core/sync';
import { detectLanguage } from '../core/detect';
import { generate, type GenOptions } from '../core/codegen';
import type { CNode, FileAnalysis } from '../core/types';

const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = async (ev: MessageEvent) => {
  const { id, type, payload } = ev.data;
  try {
    let result: unknown;
    switch (type) {
      case 'init': configureParser((f) => new URL('grammars/' + f, payload.base).href); result = true; break;
      case 'analyze': result = await analyzeCode(payload.code, payload.lang, payload.file); break;
      case 'analyzeProject': {
        const out: FileAnalysis[] = [];
        const files = payload.files as { path: string; content: string; lang: string }[];
        for (let i = 0; i < files.length; i++) {
          try { out.push(await analyzeCode(files[i].content, files[i].lang, files[i].path)); } catch (e) { /* unsupported file */ }
          ctx.postMessage({ id, progress: (i + 1) / files.length, label: files[i].path });
        }
        result = out;
        break;
      }
      case 'edit': result = await applyEdit(payload.code, payload.analysis as FileAnalysis, payload.op as EditOp); break;
      case 'detect': result = (await detectLanguage(payload.code, payload.filename)).id; break;
      case 'generate': result = generate(payload.root as CNode, payload.opts as GenOptions); break;
      default: throw new Error('unknown request ' + type);
    }
    ctx.postMessage({ id, result });
  } catch (e) {
    ctx.postMessage({ id, error: String((e as Error)?.message || e) });
  }
};
