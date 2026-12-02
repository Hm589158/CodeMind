import type { Kind, SupportLevel } from './types';

/**
 * Language registry. Adding a language = adding one entry here (+ optionally a code generator).
 * `types` maps tree-sitter node types to IR kinds; everything else is handled by the generic walker.
 */
export interface LangSpec {
  id: string;
  name: string;
  exts: string[];
  wasm?: string;              // tree-sitter grammar file name (without extension)
  support: SupportLevel;
  codegen: boolean;           // deterministic code generator available
  run: 'js' | 'ts' | 'pyodide' | null;
  comment: string;            // line comment token
  indent: string;
  types: Record<string, Kind>;
  blocks: string[];           // node types that contain statement lists
  calls: string[];            // call expression node types
  wrappers: string[];         // statement wrappers that are transparent (expression_statement…)
  bases: string[];            // node types holding superclass/interface lists
  declVars: string[];         // declaration node types → variable
  assigns: string[];          // assignment node types → assign/variable
  firstAssignDeclares?: boolean; // python/ruby/php/bash: first assignment declares
  fnValueTypes?: string[];    // JS: const f = () => {}
  sigTypes?: string[];        // dart: signature followed by sibling function_body
  keywords: RegExp;           // detection hints
}

const COMMON_COMMENTS = ['comment', 'line_comment', 'block_comment', 'multiline_comment'];
export const COMMENT_TYPES = new Set(COMMON_COMMENTS);

export const IO_OUT = new Set([
  'print', 'println', 'printf', 'puts', 'echo', 'console.log', 'console.error', 'console.warn', 'console.info',
  'System.out.println', 'System.out.print', 'System.out.printf', 'fmt.Println', 'fmt.Printf', 'fmt.Print',
  'println!', 'print!', 'eprintln!', 'Console.WriteLine', 'Console.Write', 'disp', 'cat', 'fprintf', 'alert', 'document.write', 'log.Println',
]);
export const IO_IN = new Set([
  'input', 'scanf', 'gets', 'readLine', 'readline', 'Console.ReadLine', 'fmt.Scan', 'fmt.Scanln', 'fmt.Scanf', 'prompt', 'read', 'readln', 'stdin.readLineSync', 'raw_input',
]);

const C_LIKE_BLOCKS = ['compound_statement', 'block', 'statement_block', 'declaration_list', 'class_body', 'field_declaration_list', 'translation_unit', 'program', 'source_file', 'switch_block', 'switch_body', 'constructor_body', 'case_statement', 'switch_case', 'switch_default'];

export const LANGUAGES: LangSpec[] = [
  {
    id: 'python', name: 'Python', exts: ['py', 'pyw'], wasm: 'python', support: 'full', codegen: true, run: 'pyodide', comment: '#', indent: '    ',
    types: {
      import_statement: 'import', import_from_statement: 'import', future_import_statement: 'import',
      class_definition: 'class', function_definition: 'function',
      if_statement: 'if', for_statement: 'for', while_statement: 'while',
      try_statement: 'try', except_clause: 'catch', finally_clause: 'finally',
      raise_statement: 'throw', return_statement: 'return', break_statement: 'break', continue_statement: 'continue',
      match_statement: 'switch', case_clause: 'case', with_statement: 'statement',
    },
    blocks: ['module', 'block'], calls: ['call'], wrappers: ['expression_statement', 'decorated_definition'],
    bases: ['argument_list'], declVars: [], assigns: ['assignment', 'augmented_assignment'], firstAssignDeclares: true,
    keywords: /^\s*(def |class |import |from \S+ import|elif |print\(|if __name__)/m,
  },
  {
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
  },
  {
    id: 'typescript', name: 'TypeScript', exts: ['ts', 'tsx', 'mts'], wasm: 'typescript', support: 'full', codegen: true, run: 'ts', comment: '//', indent: '  ',
    types: {
      import_statement: 'import', class_declaration: 'class', abstract_class_declaration: 'class', interface_declaration: 'interface', enum_declaration: 'enum',
      function_declaration: 'function', method_definition: 'method', method_signature: 'method', abstract_method_signature: 'method',
      if_statement: 'if', for_statement: 'for', for_in_statement: 'for', while_statement: 'while', do_statement: 'while',
      try_statement: 'try', catch_clause: 'catch', finally_clause: 'finally', throw_statement: 'throw',
      return_statement: 'return', break_statement: 'break', continue_statement: 'continue',
      switch_statement: 'switch', switch_case: 'case', switch_default: 'case', public_field_definition: 'field', property_signature: 'field',
      type_alias_declaration: 'interface', module: 'module', internal_module: 'module',
    },
    blocks: ['program', 'statement_block', 'class_body', 'interface_body', 'object_type', 'switch_body', 'switch_case', 'switch_default', 'enum_body'], calls: ['call_expression', 'new_expression'],
    wrappers: ['expression_statement', 'export_statement'], bases: ['class_heritage', 'extends_type_clause'],
    declVars: ['lexical_declaration', 'variable_declaration'], assigns: ['assignment_expression', 'augmented_assignment_expression'],
    fnValueTypes: ['arrow_function', 'function_expression', 'function'],
    keywords: /(:\s*(number|string|boolean)\b|interface \w+|<\w+>\(|implements |private |readonly )/,
  },
  {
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
  },
  {
    id: 'c', name: 'C', exts: ['c', 'h'], wasm: 'c', support: 'structural', codegen: false, run: null, comment: '//', indent: '    ',
    types: {
      preproc_include: 'import', preproc_def: 'constant', function_definition: 'function', struct_specifier: 'struct', enum_specifier: 'enum',
      if_statement: 'if', for_statement: 'for', while_statement: 'while', do_statement: 'while', return_statement: 'return',
      break_statement: 'break', continue_statement: 'continue', switch_statement: 'switch', case_statement: 'case',
    },
    blocks: ['translation_unit', 'compound_statement', 'case_statement', 'field_declaration_list'], calls: ['call_expression'], wrappers: ['expression_statement'], bases: [],
    declVars: ['declaration'], assigns: ['assignment_expression'],
    keywords: /(#include\s*<stdio|printf\(|scanf\(|int main\s*\(|malloc\()/,
  },
  {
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
  },
  {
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
  },
  {
    id: 'go', name: 'Go', exts: ['go'], wasm: 'go', support: 'full', codegen: true, run: null, comment: '//', indent: '\t',
    types: {
      import_declaration: 'import', package_clause: 'module', function_declaration: 'function', method_declaration: 'method',
      type_spec: 'struct', const_declaration: 'constant', field_declaration: 'field',
      if_statement: 'if', for_statement: 'for', return_statement: 'return', break_statement: 'break', continue_statement: 'continue',
      expression_switch_statement: 'switch', type_switch_statement: 'switch', expression_case: 'case', default_case: 'case', type_case: 'case',
    },
    blocks: ['source_file', 'block', 'field_declaration_list', 'expression_case', 'default_case'], calls: ['call_expression'], wrappers: ['expression_statement', 'type_declaration'], bases: [],
    declVars: ['short_var_declaration', 'var_declaration'], assigns: ['assignment_statement', 'inc_statement', 'dec_statement'],
    keywords: /(^package \w+|func \w+\(|fmt\.Print|:= )/m,
  },
  {
    id: 'rust', name: 'Rust', exts: ['rs'], wasm: 'rust', support: 'structural', codegen: false, run: null, comment: '//', indent: '    ',
    types: {
      use_declaration: 'import', mod_item: 'module', struct_item: 'struct', enum_item: 'enum', trait_item: 'interface', impl_item: 'class',
      function_item: 'function', function_signature_item: 'method', const_item: 'constant', static_item: 'constant', field_declaration: 'field',
      if_expression: 'if', for_expression: 'for', while_expression: 'while', loop_expression: 'while',
      return_expression: 'return', break_expression: 'break', continue_expression: 'continue', match_expression: 'switch', match_arm: 'case',
    },
    blocks: ['source_file', 'block', 'declaration_list', 'field_declaration_list', 'match_block'], calls: ['call_expression', 'macro_invocation'], wrappers: ['expression_statement'], bases: [],
    declVars: ['let_declaration'], assigns: ['assignment_expression', 'compound_assignment_expr'],
    keywords: /(fn main\(\)|let mut |println!|impl \w+|use std::)/,
  },
  {
    id: 'php', name: 'PHP', exts: ['php'], wasm: 'php', support: 'structural', codegen: false, run: null, comment: '//', indent: '    ',
    types: {
      namespace_use_declaration: 'import', include_expression: 'import', require_once_expression: 'import', require_expression: 'import',
      class_declaration: 'class', interface_declaration: 'interface', trait_declaration: 'class', enum_declaration: 'enum',
      function_definition: 'function', method_declaration: 'method', property_declaration: 'field', const_declaration: 'constant',
      if_statement: 'if', else_if_clause: 'elif', else_clause: 'else', for_statement: 'for', foreach_statement: 'for', while_statement: 'while', do_statement: 'while',
      try_statement: 'try', catch_clause: 'catch', finally_clause: 'finally', throw_expression: 'throw', return_statement: 'return',
      break_statement: 'break', continue_statement: 'continue', switch_statement: 'switch', case_statement: 'case', default_statement: 'case', echo_statement: 'io',
    },
    blocks: ['program', 'compound_statement', 'declaration_list', 'switch_block', 'case_statement', 'default_statement'], calls: ['function_call_expression', 'member_call_expression', 'scoped_call_expression', 'object_creation_expression'], wrappers: ['expression_statement'], bases: ['base_clause', 'class_interface_clause'],
    declVars: [], assigns: ['assignment_expression', 'augmented_assignment_expression'], firstAssignDeclares: true,
    keywords: /(<\?php|\$\w+\s*=|echo |->)/,
  },
  {
    id: 'ruby', name: 'Ruby', exts: ['rb'], wasm: 'ruby', support: 'structural', codegen: false, run: null, comment: '#', indent: '  ',
    types: {
      class: 'class', module: 'module', method: 'method', singleton_method: 'method',
      if: 'if', unless: 'if', elsif: 'elif', else: 'else', for: 'for', while: 'while', until: 'while',
      begin: 'try', rescue: 'catch', ensure: 'finally', return: 'return', break: 'break', next: 'continue', case: 'switch', when: 'case',
    },
    blocks: ['program', 'body_statement', 'then', 'do', 'do_block', 'block', 'begin_block'], calls: ['call'], wrappers: [], bases: ['superclass'],
    declVars: [], assigns: ['assignment', 'operator_assignment'], firstAssignDeclares: true,
    keywords: /(^\s*def \w+[?!]?\s*(\(|$)|^\s*end\s*$|puts |attr_accessor)/m,
  },
  {
    id: 'kotlin', name: 'Kotlin', exts: ['kt', 'kts'], wasm: 'kotlin', support: 'structural', codegen: false, run: null, comment: '//', indent: '    ',
    types: {
      import_header: 'import', class_declaration: 'class', object_declaration: 'class', function_declaration: 'function', property_declaration: 'variable',
      if_expression: 'if', for_statement: 'for', while_statement: 'while', do_while_statement: 'while', try_expression: 'try', catch_block: 'catch', finally_block: 'finally',
      when_expression: 'switch', when_entry: 'case', jump_expression: 'return',
    },
    blocks: ['source_file', 'statements', 'class_body', 'function_body', 'control_structure_body', 'block'], calls: ['call_expression'], wrappers: [], bases: ['delegation_specifier'],
    declVars: [], assigns: ['assignment'],
    keywords: /(fun main\(|\bval \w+|\bfun \w+\(|println\()/,
  },
  {
    id: 'swift', name: 'Swift', exts: ['swift'], wasm: 'swift', support: 'structural', codegen: false, run: null, comment: '//', indent: '    ',
    types: {
      import_declaration: 'import', class_declaration: 'class', protocol_declaration: 'interface', function_declaration: 'function', init_declaration: 'constructor',
      property_declaration: 'variable', if_statement: 'if', guard_statement: 'if', for_statement: 'for', while_statement: 'while', repeat_while_statement: 'while',
      do_statement: 'try', catch_block: 'catch', control_transfer_statement: 'return', switch_statement: 'switch', switch_entry: 'case',
    },
    blocks: ['source_file', 'statements', 'class_body', 'function_body', 'protocol_body'], calls: ['call_expression'], wrappers: [], bases: ['inheritance_specifier'],
    declVars: [], assigns: ['assignment'],
    keywords: /(import (Foundation|UIKit|SwiftUI)|\bfunc \w+\(|\blet \w+\s*[:=]|guard )/,
  },
  {
    id: 'dart', name: 'Dart', exts: ['dart'], wasm: 'dart', support: 'structural', codegen: false, run: null, comment: '//', indent: '  ',
    types: {
      import_or_export: 'import', class_definition: 'class', enum_declaration: 'enum', mixin_declaration: 'class',
      function_signature: 'function', method_signature: 'method',
      if_statement: 'if', for_statement: 'for', while_statement: 'while', do_statement: 'while', try_statement: 'try', return_statement: 'return',
      break_statement: 'break', continue_statement: 'continue', switch_statement: 'switch', switch_statement_case: 'case',
    },
    blocks: ['program', 'block', 'class_body', 'function_body'], calls: [], wrappers: ['expression_statement'], bases: ['superclass', 'interfaces'],
    declVars: ['local_variable_declaration'], assigns: ['assignment_expression'],
    sigTypes: ['function_signature', 'method_signature'],
    keywords: /(void main\(\)|import 'package:|\bfinal \w+ = |Widget build)/,
  },
  {
    id: 'bash', name: 'Bash', exts: ['sh', 'bash'], wasm: 'bash', support: 'structural', codegen: false, run: null, comment: '#', indent: '  ',
    types: {
      function_definition: 'function', if_statement: 'if', elif_clause: 'elif', else_clause: 'else', for_statement: 'for', c_style_for_statement: 'for',
      while_statement: 'while', case_statement: 'switch', case_item: 'case', variable_assignment: 'variable',
    },
    blocks: ['program', 'compound_statement', 'do_group', 'if_statement', 'elif_clause', 'else_clause'], calls: ['command'], wrappers: [], bases: [],
    declVars: [], assigns: [],
    keywords: /(^#!\/bin\/(ba)?sh|\bfi$|\bdone$|\$\{?\w+\}?|echo )/m,
  },
  {
    id: 'html', name: 'HTML', exts: ['html', 'htm'], wasm: 'html', support: 'structural', codegen: false, run: null, comment: '<!--', indent: '  ',
    types: { element: 'element', script_element: 'element', style_element: 'element' },
    blocks: ['document', 'element'], calls: [], wrappers: [], bases: [], declVars: [], assigns: [],
    keywords: /(<!DOCTYPE html|<html|<div|<body)/i,
  },
  {
    id: 'css', name: 'CSS', exts: ['css'], wasm: 'css', support: 'structural', codegen: false, run: null, comment: '/*', indent: '  ',
    types: { rule_set: 'rule', media_statement: 'rule', keyframes_statement: 'rule', import_statement: 'import', declaration: 'statement' },
    blocks: ['stylesheet', 'block'], calls: [], wrappers: [], bases: [], declVars: [], assigns: [],
    keywords: /([.#]?[\w-]+\s*\{[^}]*:[^}]*;|@media|:root)/,
  },
  // Heuristic (no WASM grammar bundled) — structural extraction by patterns + AI assistance.
  { id: 'r', name: 'R', exts: ['r', 'R'], support: 'heuristic', codegen: false, run: null, comment: '#', indent: '  ', types: {}, blocks: [], calls: [], wrappers: [], bases: [], declVars: [], assigns: [], keywords: /(<-\s*function|<-\s*c\(|library\()/ },
  { id: 'matlab', name: 'MATLAB', exts: ['m'], support: 'heuristic', codegen: false, run: null, comment: '%', indent: '  ', types: {}, blocks: [], calls: [], wrappers: [], bases: [], declVars: [], assigns: [], keywords: /(^\s*function .*=|^\s*end\s*$|disp\(|zeros\()/m },
  { id: 'sql', name: 'SQL', exts: ['sql'], support: 'heuristic', codegen: false, run: null, comment: '--', indent: '  ', types: {}, blocks: [], calls: [], wrappers: [], bases: [], declVars: [], assigns: [], keywords: /\b(SELECT|CREATE TABLE|INSERT INTO|UPDATE \w+ SET)\b/i },
];

export const LANG_BY_ID: Record<string, LangSpec> = Object.fromEntries(LANGUAGES.map((l) => [l.id, l]));

export function langFromFilename(file: string): LangSpec | undefined {
  const ext = file.split('.').pop() || '';
  return LANGUAGES.find((l) => l.exts.includes(ext)) || LANGUAGES.find((l) => l.exts.includes(ext.toLowerCase()));
}

/** Cheap keyword-based guess; refined in the engine by parse-error counts. Returns candidates ordered by score. */
export function guessLanguages(code: string): string[] {
  const scores: [string, number][] = [];
  for (const l of LANGUAGES) {
    const re = new RegExp(l.keywords.source, l.keywords.flags.includes('g') ? l.keywords.flags : l.keywords.flags + 'g');
    const m = code.match(re);
    if (m) scores.push([l.id, m.length]);
  }
  scores.sort((a, b) => b[1] - a[1]);
  return scores.map((s) => s[0]);
}

export const SUPPORT_LABEL: Record<SupportLevel, { ar: string; en: string }> = {
  full: { ar: 'دعم كامل: تحليل AST + توليد كود + مزامنة', en: 'Full: AST analysis + code generation + sync' },
  structural: { ar: 'تحليل بنيوي كامل عبر Tree-sitter + مزامنة؛ التوليد بالذكاء الاصطناعي', en: 'Structural AST analysis + sync; generation via AI' },
  heuristic: { ar: 'تحليل جزئي بالأنماط + الذكاء الاصطناعي', en: 'Partial pattern-based analysis + AI' },
};
