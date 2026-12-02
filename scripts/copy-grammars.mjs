// Copies the tree-sitter runtime and the grammars used by CodeMind into public/grammars.
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = path.join(root, 'public/grammars');
// The 8 supported languages
const langs = ['python', 'javascript', 'java', 'kotlin', 'c_sharp', 'cpp', 'html', 'css'];
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const l of langs) fs.copyFileSync(path.join(root, 'node_modules/tree-sitter-wasms/out', `tree-sitter-${l}.wasm`), path.join(out, `tree-sitter-${l}.wasm`));
fs.copyFileSync(path.join(root, 'node_modules/web-tree-sitter/tree-sitter.wasm'), path.join(out, 'tree-sitter.wasm'));
console.log('grammars copied:', langs.length + 1);
