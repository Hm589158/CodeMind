import type { LangSpec } from './spec';

export const python: LangSpec = {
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
};
