import type { LangSpec } from './spec';

export const java: LangSpec = {
  id: 'java', name: 'Java', exts: ['java'], wasm: 'java', support: 'full', codegen: true, run: null, comment: '//', indent: '    ',
  types: {
    import_declaration: 'import', package_declaration: 'module',
    class_declaration: 'class', interface_declaration: 'interface', enum_declaration: 'enum', record_declaration: 'class',
    method_declaration: 'method', constructor_declaration: 'constructor', field_declaration: 'field',
    if_statement: 'if', for_statement: 'for', enhanced_for_statement: 'for', while_statement: 'while', do_statement: 'while',
    try_statement: 'try', try_with_resources_statement: 'try', catch_clause: 'catch', finally_clause: 'finally', throw_statement: 'throw',
    return_statement: 'return', break_statement: 'break', continue_statement: 'continue',
    switch_expression: 'switch', switch_block_statement_group: 'case', switch_rule: 'case',
  },
  blocks: ['program', 'block', 'class_body', 'interface_body', 'enum_body', 'constructor_body', 'switch_block', 'switch_block_statement_group'], calls: ['method_invocation', 'object_creation_expression'],
  wrappers: ['expression_statement'], bases: ['superclass', 'super_interfaces', 'extends_interfaces'],
  declVars: ['local_variable_declaration'], assigns: ['assignment_expression'],
  keywords: /(public\s+(static\s+)?(class|void)|System\.out\.|import java\.|private \w+ \w+;)/,
};
