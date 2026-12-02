/// <reference lib="webworker" />
import { configureParser, parse } from '../core/parser';
import { analyzeCode } from '../core/analyze';
import { applyEdit, type EditOp } from '../core/sync';
import { detectLanguage } from '../core/detect';
import { generate, type GenOptions } from '../core/codegen';
import type { CNode, FileAnalysis } from '../core/types';
import type { Graph, GNode, GEdge } from '../core/graph';

const ctx = self as unknown as DedicatedWorkerGlobalScope;

async function ast(code: string, lang: string, max = 600): Promise<Graph> {
  const t = await parse(lang, code);
  if (!t) return { nodes: [], edges: [], layout: 'tree', empty: 'no-ast' };
  const nodes: GNode[] = [], edges: GEdge[] = [];
  let k = 0;
  const rec = (n: import('web-tree-sitter').Node, parent?: string) => {
    if (k >= max) return;
    const id = 'a' + k++;
    const leaf = n.namedChildCount === 0;
    nodes.push({ id, label: leaf ? `${n.type}: ${n.text.slice(0, 30)}` : n.type, kind: 'ast', ref: `${n.startIndex}:${n.endIndex}` });
    if (parent) edges.push({ id: 'e' + id, source: parent, target: id });
    for (const c of n.namedChildren) if (c) rec(c, id);
  };
  rec(t.rootNode);
  t.delete();
  return { nodes, edges, layout: 'tree', direction: 'DOWN', empty: k >= max ? 'truncated' : undefined };
}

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
      case 'ast': result = await ast(payload.code, payload.lang, payload.max); break;
      default: throw new Error('unknown request ' + type);
    }
    ctx.postMessage({ id, result });
  } catch (e) {
    ctx.postMessage({ id, error: String((e as Error)?.message || e) });
  }
};
