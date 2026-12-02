import type { Kind, SupportLevel } from '../types';

/**
 * Language specification. One file per language in this folder; `types` maps tree-sitter node types
 * to IR kinds, everything else is handled by the generic walker in analyze.ts.
 */
export interface LangSpec {
  id: string;
  name: string;
  exts: string[];
  wasm?: string;              // tree-sitter grammar file name (without extension)
  support: SupportLevel;
  codegen: boolean;           // deterministic code generator available
  run: 'js' | 'pyodide' | null;
  comment: string;            // line comment token
  indent: string;
  types: Record<string, Kind>;
  blocks: string[];           // node types that contain statement lists
  calls: string[];            // call expression node types
  wrappers: string[];         // statement wrappers that are transparent (expression_statement…)
  bases: string[];            // node types holding superclass/interface lists
  declVars: string[];         // declaration node types → variable
  assigns: string[];          // assignment node types → assign/variable
  firstAssignDeclares?: boolean; // python: first assignment declares a variable
  fnValueTypes?: string[];    // JS: const f = () => {}
  keywords: RegExp;           // detection hints
}

const COMMON_COMMENTS = ['comment', 'line_comment', 'block_comment', 'multiline_comment'];
export const COMMENT_TYPES = new Set(COMMON_COMMENTS);

export const IO_OUT = new Set([
  'print', 'println', 'printf', 'puts', 'console.log', 'console.error', 'console.warn', 'console.info',
  'System.out.println', 'System.out.print', 'System.out.printf', 'Console.WriteLine', 'Console.Write', 'fprintf', 'alert', 'document.write',
]);
export const IO_IN = new Set([
  'input', 'scanf', 'gets', 'readLine', 'readline', 'readln', 'Console.ReadLine', 'prompt',
]);

export const C_LIKE_BLOCKS = ['compound_statement', 'block', 'statement_block', 'declaration_list', 'class_body', 'field_declaration_list', 'translation_unit', 'program', 'source_file', 'switch_block', 'switch_body', 'constructor_body', 'case_statement', 'switch_case', 'switch_default'];

