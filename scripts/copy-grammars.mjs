// Copies the tree-sitter runtime and the grammars used by CodeMind into public/grammars.
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, 'public/grammars');
fs.mkdirSync(out, { recursive: true });
const langs = ['python', 'javascript', 'typescript', 'java', 'c', 'cpp', 'c_sharp', 'go', 'rust', 'php', 'ruby', 'kotlin', 'swift', 'dart', 'bash', 'html', 'css'];
for (const l of langs) fs.copyFileSync(path.join(root, 'node_modules/tree-sitter-wasms/out', `tree-sitter-${l}.wasm`), path.join(out, `tree-sitter-${l}.wasm`));
fs.copyFileSync(path.join(root, 'node_modules/web-tree-sitter/tree-sitter.wasm'), path.join(out, 'tree-sitter.wasm'));
console.log('grammars copied:', langs.length + 1);
