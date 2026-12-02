import type { LangSpec } from './spec';

export const css: LangSpec = {
  id: 'css', name: 'CSS', exts: ['css'], wasm: 'css', support: 'markup', codegen: false, run: null, comment: '/*', indent: '  ',
  types: { rule_set: 'rule', media_statement: 'rule', keyframes_statement: 'rule', import_statement: 'import', declaration: 'statement' },
  blocks: ['stylesheet', 'block'], calls: [], wrappers: [], bases: [], declVars: [], assigns: [],
  keywords: /([.#]?[\w-]+\s*\{[^}]*:[^}]*;|@media|:root)/,
};
