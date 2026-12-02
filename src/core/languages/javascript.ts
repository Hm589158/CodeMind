import type { LangSpec } from './spec';

export const javascript: LangSpec = {
  id: 'javascript', name: 'JavaScript', exts: ['js', 'mjs', 'cjs', 'jsx'], wasm: 'javascript', support: 'full', codegen: true, run: 'js', comment: '//', indent: '  ',
  types: {
    import_statement: 'import', class_declaration: 'class', class: 'class',
    function_declaration: 'function', generator_function_declaration: 'function', method_definition: 'method',
    if_statement: 'if', for_statement: 'for', for_in_statement: 'for', while_statement: 'while', do_statement: 'while',
    try_statement: 'try', catch_clause: 'catch', finally_clause: 'finally', throw_statement: 'throw',
    return_statement: 'return', break_statement: 'break', continue_statement: 'continue',
    switch_statement: 'switch', switch_case: 'case', switch_default: 'case', field_definition: 'field',
  },
  blocks: ['program', 'statement_block', 'class_body', 'switch_body', 'switch_case', 'switch_default'], calls: ['call_expression', 'new_expression'],
  wrappers: ['expression_statement', 'export_statement'], bases: ['class_heritage'],
  declVars: ['lexical_declaration', 'variable_declaration'], assigns: ['assignment_expression', 'augmented_assignment_expression'],
  fnValueTypes: ['arrow_function', 'function_expression', 'function'],
  keywords: /(console\.log|=>|function\s+\w+\s*\(|const |let |require\(|document\.)/,
};
