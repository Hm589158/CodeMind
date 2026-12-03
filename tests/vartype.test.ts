import { describe, it, expect } from 'vitest';
import { analyzeCode } from '../src/core/analyze';
import { applyEdit } from '../src/core/sync';
import { walk, type CNode } from '../src/core/types';
import { guessType } from '../src/core/params';
import { fieldsOf, origOf } from '../src/features/mindmap/cardFields';
import { KIND_NAME } from '../src/shared/kinds';

const find = (r: CNode, kind: string, name: string): CNode => { let h: CNode | null = null; walk(r, (n) => { if (!h && n.kind === kind && n.name === name) h = n; }); if (!h) throw new Error(`no ${kind} ${name}`); return h; };
/** set the type of a variable, re-read, then (optionally) its value — as the card does */
async function setType(code: string, lang: string, file: string, kind: string, name: string, type: string, value?: string) {
  let a = await analyzeCode(code, lang, file);
  let r = await applyEdit(code, a, { type: 'set', id: find(a.root, kind, name).id, field: 'dataType', value: type });
  if (value === undefined) return r;
  a = await analyzeCode(r.code, lang, file);
  r = await applyEdit(r.code, a, { type: 'set', id: find(a.root, kind, name).id, field: 'value', value });
  return r;
}

describe('a variable\'s type is shown and edited in its card', () => {
  it('a variable inside a Java class is a "Variable (field)" with a Type field', async () => {
    const code = 'class Book {\n    int value = 0;\n    String name;\n}\n';
    const a = await analyzeCode(code, 'java', 'Main.java');
    const v = find(a.root, 'field', 'value');
    expect(KIND_NAME.field[1]).toBe('Variable (field)');
    expect(fieldsOf(v, 'java').map((f) => f.key)).toEqual(['name', 'value', 'dataType']);
    expect(origOf(v, 'java', 'dataType')).toBe('int');
  });

  it('changes the type in Java, C#, C++ and Kotlin (fields and local variables)', async () => {
    expect((await setType('class Book {\n    int value = 0;\n}\n', 'java', 'Main.java', 'field', 'value', 'String', '"hi"')).code).toBe('class Book {\n    String value = "hi";\n}\n');
    expect((await setType('class P {\n    public static void main(String[] a) {\n        int n = 1;\n    }\n}\n', 'java', 'Main.java', 'variable', 'n', 'double')).code).toContain('double n = 1;');
    expect((await setType('class P {\n    int n = 1;\n}\n', 'csharp', 'Program.cs', 'field', 'n', 'long')).code).toContain('long n = 1;');
    expect((await setType('int main() {\n    int n = 1;\n    return 0;\n}\n', 'cpp', 'main.cpp', 'variable', 'n', 'double')).code).toContain('double n = 1;');
    expect((await setType('fun main() {\n    val n: Int = 1\n}\n', 'kotlin', 'Main.kt', 'variable', 'n', 'Long')).code).toContain('val n: Long = 1');
    expect((await setType('fun main() {\n    val n = 1\n}\n', 'kotlin', 'Main.kt', 'variable', 'n', 'Double')).code).toContain('val n: Double = 1');
  });

  it('Python: adds, changes and removes an annotation; a local Java variable without a type becomes var', async () => {
    expect((await setType('n = 1\n', 'python', 'main.py', 'variable', 'n', 'int')).code).toBe('n: int = 1\n');
    expect((await setType('n: int = 1\n', 'python', 'main.py', 'variable', 'n', 'float')).code).toBe('n: float = 1\n');
    expect((await setType('n: int = 1\n', 'python', 'main.py', 'variable', 'n', '')).code).toBe('n = 1\n');
    expect((await setType('class P {\n    void f() {\n        int n = 1;\n    }\n}\n', 'java', 'Main.java', 'variable', 'n', '')).code).toContain('var n = 1;');
  });

  it('the type a new value needs', () => {
    expect(['"hi"', '0', '2.5', "'c'", 'true', 'a + b'].map((v) => guessType(v, 'java'))).toEqual(['String', 'int', 'double', 'char', 'boolean', 'Object']);
    expect(['"hi"', '0', '2.5', 'true'].map((v) => guessType(v, 'kotlin'))).toEqual(['String', 'Int', 'Double', 'Boolean']);
    expect(['"hi"', '0', '2.5', 'True'].map((v) => guessType(v, 'python'))).toEqual(['str', 'int', 'float', 'bool']);
  });
});
