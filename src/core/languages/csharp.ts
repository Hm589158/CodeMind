import type { LangSpec } from './spec';

export const csharp: LangSpec = {
  id: 'csharp', name: 'C#', exts: ['cs'], wasm: 'c_sharp', support: 'full', codegen: true, run: null, comment: '//', indent: '    ',
  types: {
    using_directive: 'import', namespace_declaration: 'module', file_scoped_namespace_declaration: 'module',
    class_declaration: 'class', interface_declaration: 'interface', struct_declaration: 'struct', enum_declaration: 'enum', record_declaration: 'class',
    method_declaration: 'method', constructor_declaration: 'constructor', local_function_statement: 'function', field_declaration: 'field', property_declaration: 'field',
    if_statement: 'if', for_statement: 'for', for_each_statement: 'for', while_statement: 'while', do_statement: 'while',
    try_statement: 'try', catch_clause: 'catch', finally_clause: 'finally', throw_statement: 'throw', throw_expression: 'throw',
    return_statement: 'return', break_statement: 'break', continue_statement: 'continue', switch_statement: 'switch', switch_section: 'case',
  },
  blocks: ['compilation_unit', 'block', 'declaration_list', 'switch_body', 'switch_section'], calls: ['invocation_expression', 'object_creation_expression'], wrappers: ['expression_statement', 'global_statement'], bases: ['base_list'],
  declVars: ['local_declaration_statement'], assigns: ['assignment_expression'],
  keywords: /(using System|Console\.Write|namespace \w+|public (static )?void Main|\bvar \w+ = new )/,
};
