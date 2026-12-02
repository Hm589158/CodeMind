import type { LangSpec } from './spec';

export const cpp: LangSpec = {
  id: 'cpp', name: 'C++', exts: ['cpp', 'cc', 'cxx', 'hpp', 'hh'], wasm: 'cpp', support: 'full', codegen: true, run: null, comment: '//', indent: '    ',
  types: {
    preproc_include: 'import', using_declaration: 'import', preproc_def: 'constant', namespace_definition: 'module',
    function_definition: 'function', class_specifier: 'class', struct_specifier: 'struct', enum_specifier: 'enum', field_declaration: 'field',
    if_statement: 'if', for_statement: 'for', for_range_loop: 'for', while_statement: 'while', do_statement: 'while',
    try_statement: 'try', catch_clause: 'catch', throw_statement: 'throw', return_statement: 'return',
    break_statement: 'break', continue_statement: 'continue', switch_statement: 'switch', case_statement: 'case',
  },
  blocks: ['translation_unit', 'compound_statement', 'field_declaration_list', 'declaration_list', 'case_statement'], calls: ['call_expression', 'new_expression'], wrappers: ['expression_statement'], bases: ['base_class_clause'],
  declVars: ['declaration'], assigns: ['assignment_expression'],
  keywords: /(#include\s*<iostream|std::|cout\s*<<|cin\s*>>|using namespace|template\s*<)/,
};
