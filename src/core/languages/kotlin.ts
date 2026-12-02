import type { LangSpec } from './spec';

export const kotlin: LangSpec = {
  id: 'kotlin', name: 'Kotlin', exts: ['kt', 'kts'], wasm: 'kotlin', support: 'full', codegen: true, run: null, comment: '//', indent: '    ',
  types: {
    import_header: 'import', class_declaration: 'class', object_declaration: 'class', function_declaration: 'function', secondary_constructor: 'constructor', property_declaration: 'variable',
    if_expression: 'if', for_statement: 'for', while_statement: 'while', do_while_statement: 'while', try_expression: 'try', catch_block: 'catch', finally_block: 'finally',
    when_expression: 'switch', when_entry: 'case', jump_expression: 'return',
  },
  blocks: ['source_file', 'statements', 'class_body', 'function_body', 'control_structure_body', 'block'], calls: ['call_expression'], wrappers: [], bases: ['delegation_specifier'],
  declVars: [], assigns: ['assignment'],
  keywords: /(fun main\(|\bval \w+|\bfun \w+\(|println\()/,
};
