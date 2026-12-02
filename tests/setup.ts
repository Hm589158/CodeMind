import { configureParser } from '../src/core/parser';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
configureParser((f) => f.startsWith('tree-sitter-') && f !== 'tree-sitter.wasm'
  ? path.join(root, 'node_modules/tree-sitter-wasms/out', f)
  : path.join(root, 'node_modules/web-tree-sitter', f));
