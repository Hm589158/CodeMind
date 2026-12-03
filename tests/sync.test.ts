import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { analyzeCode } from '../src/core/analyze';
import { applyEdit, type EditOp } from '../src/core/sync';
import { findParent, walk, type CNode } from '../src/core/types';
import { m } from './fixtures/maps';
import { runFiles } from './run-lang';

const find = (r: CNode, pred: (n: CNode) => boolean): CNode => { let h: CNode | null = null; walk(r, (n) => { if (!h && pred(n)) h = n; }); if (!h) throw new Error('not found'); return h; };

describe('topic placement in source code', () => {
  it('reorders Python siblings in either direction, preserving the moved subtree indentation', async () => {
    const first = '    if ready:\n        print("first")\n';
    const second = '    print("second")\n';
    const code = 'def run(ready):\n' + first + second;
    const a = await analyzeCode(code, 'python', 'main.py');
    const branch = find(a.root, (n) => n.kind === 'if');
    const anchor = find(a.root, (n) => n.kind === 'io' && n.props.args === '"second"');
    const parentId = findParent(a.root, branch.id)!.id;
    const after = await applyEdit(code, a, { type: 'move', id: branch.id, parentId, sibling: { id: anchor.id, position: 'after' } });
    const before = await applyEdit(code, a, { type: 'move', id: anchor.id, parentId, sibling: { id: branch.id, position: 'before' } });
    expect(after.valid && before.valid).toBe(true);
    expect(after.code).toBe('def run(ready):\n' + second + first);
    expect(before.code).toBe(after.code);
  });

  it('moves an HTML subtree beside and inside other elements on the same source line', async () => {
    const code = '<main><section><h2>Title</h2></section><aside><p>Keep</p></aside></main>';
    const a = await analyzeCode(code, 'html', 'index.html');
    const section = find(a.root, (n) => n.props.tag === 'section');
    const aside = find(a.root, (n) => n.props.tag === 'aside');
    const parentId = findParent(a.root, section.id)!.id;
    const reorder = await applyEdit(code, a, { type: 'move', id: section.id, parentId, sibling: { id: aside.id, position: 'after' } });
    const nest = await applyEdit(code, a, { type: 'move', id: section.id, parentId: aside.id });
    const invalid = await applyEdit(code, a, { type: 'move', id: section.id, parentId: section.children[0].id });
    expect(reorder.valid && nest.valid).toBe(true);
    expect(reorder.code).toBe('<main><aside><p>Keep</p></aside><section><h2>Title</h2></section></main>');
    expect(nest.code).toBe('<main><aside><p>Keep</p><section><h2>Title</h2></section></aside></main>');
    expect(invalid.code).toBe(code);
  });

  it('duplicates a compact HTML subtree immediately after the original inside its parent', async () => {
    const item = '<li data-label="a > b"><strong>One</strong></li>';
    const code = '<ul>' + item + '<li>Two</li></ul>';
    const a = await analyzeCode(code, 'html', 'index.html');
    const n = find(a.root, (node) => node.props.tag === 'li');
    const result = await applyEdit(code, a, { type: 'duplicate', id: n.id });
    expect(result.valid).toBe(true);
    expect(result.code).toBe('<ul>' + item + item + '<li>Two</li></ul>');
    expect(result.addedAt).toBe(4 + item.length);
  });
});

describe('map edit → code patch (python)', async () => {
  const code = fs.readFileSync('examples/code/sample.py', 'utf8');
  const a = await analyzeCode(code, 'python', 'sample.py');
  const run = (c: string) => runFiles('python', [{ path: 'main.py', content: c }]).out;
  const base = run(code);

  it('rename function updates definition and every call site, output unchanged', async () => {
    const fn = find(a.root, (n) => n.kind === 'function' && n.name === 'classify');
    const r = await applyEdit(code, a, { type: 'rename', id: fn.id, name: 'letter_grade' });
    expect(r.valid).toBe(true);
    expect(r.code).not.toMatch(/\bclassify\b/);
    expect(run(r.code)).toBe(base);
  });
  it('editing a condition changes only that expression', async () => {
    const ifn = find(a.root, (n) => n.kind === 'if' && n.props.condition === 'score >= 90');
    const r = await applyEdit(code, a, { type: 'set', id: ifn.id, field: 'condition', value: 'score >= 95' });
    expect(r.changes).toHaveLength(1);
    expect(r.code).toBe(code.replace('score >= 90', 'score >= 95'));
    expect(run(r.code)).not.toBe(base); // Sara (91) is now a B
  });
  it('adding a node generates the matching statement inside the right block', async () => {
    const fn = find(a.root, (n) => n.kind === 'function' && n.name === 'main');
    const r = await applyEdit(code, a, { type: 'add', parentId: fn.id, node: m('io', 'print', { direction: 'out', args: '"done"' }) });
    expect(r.valid).toBe(true);
    expect(run(r.code).trim().endsWith('done')).toBe(true);
  });
  it('deleting the only statement of a block inserts pass to keep it valid', async () => {
    const w = find(a.root, (n) => n.kind === 'while');
    const only = w.children.find((c) => !c.props.inline)!;
    const r = await applyEdit(code, a, { type: 'delete', id: only.id });
    expect(r.valid).toBe(true);
    expect(r.code).toMatch(/while count < 3:\n\s+pass/);
  });
  it('deleting an elif branch keeps the rest of the chain', async () => {
    const e = find(a.root, (n) => n.kind === 'elif');
    const r = await applyEdit(code, a, { type: 'delete', id: e.id });
    expect(r.valid).toBe(true);
    expect(r.code).not.toContain('score >= 75');
    expect(r.code).toContain('elif score >= PASS_MARK');
  });
  it('adding an else branch to an if', async () => {
    const ifn = find(a.root, (n) => n.kind === 'if' && n.props.condition === 'not self.grades');
    const r = await applyEdit(code, a, { type: 'add', parentId: ifn.id, node: m('else', undefined, {}, [m('io', 'print', { direction: 'out', args: '"has grades"' })]) });
    expect(r.valid).toBe(true);
    expect(run(r.code)).toContain('has grades');
  });
  it('editing function parameters keeps self', async () => {
    const meth = find(a.root, (n) => n.kind === 'method' && n.name === 'average');
    const r = await applyEdit(code, a, { type: 'set', id: meth.id, field: 'params', value: 'bonus: int = 0' });
    expect(r.code).toContain('def average(self, bonus: int = 0) -> float:');
    expect(r.valid).toBe(true);
  });
});

describe('map edit → code patch (brace languages)', () => {
  const cases: [string, string][] = [['examples/code/sample.js', 'javascript'], ['examples/code/Sample.java', 'java'], ['examples/code/sample.cpp', 'cpp'], ['examples/code/Sample.cs', 'csharp'], ['examples/code/sample.kt', 'kotlin']];
  for (const [file, lang] of cases) {
    it(`${lang}: rename / condition / add / delete / else keep the file syntactically valid`, async () => {
      const code = fs.readFileSync(file, 'utf8');
      const a = await analyzeCode(code, lang, file);
      const ifn = find(a.root, (n) => n.kind === 'if');
      const fn = find(a.root, (n) => ['function', 'method'].includes(n.kind) && n.children.some((c) => !c.props.inline));
      const ops: EditOp[] = [
        { type: 'rename', id: fn.id, name: (fn.name || 'f') + 'Renamed' },
        { type: 'set', id: ifn.id, field: 'condition', value: 'true' },
        { type: 'add', parentId: fn.id, node: m('variable', 'added', { value: '42', dataType: 'int' }) },
        { type: 'delete', id: ifn.id },
        { type: 'add', parentId: ifn.id, node: m(ifn.children.some((c) => c.kind === 'else') ? 'elif' : 'else', undefined, { condition: 'false' }, []) },
      ];
      for (const op of ops) {
        const r = await applyEdit(code, a, op);
        expect(r.valid, `${lang} ${op.type}\n${r.code}`).toBe(true);
        expect(r.code).not.toBe(code);
      }
    });
  }
  it('javascript edits produce runnable code', async () => {
    const code = fs.readFileSync('examples/code/sample.js', 'utf8');
    const a = await analyzeCode(code, 'javascript', 'x.js');
    const fn = find(a.root, (n) => n.kind === 'function' && n.name === 'grandTotal');
    const r = await applyEdit(code, a, { type: 'rename', id: fn.id, name: 'totalWithTax' });
    expect(runFiles('javascript', [{ path: 'main.js', content: r.code }]).out).toBe(runFiles('javascript', [{ path: 'main.js', content: code }]).out);
  });
});

describe('adding code from the map in any place', () => {
  const find = (r: CNode, f: (n: CNode) => boolean) => { let x: CNode | undefined; walk(r, (n) => { if (!x && f(n)) x = n; }); return x!; };
  const parentOf = (r: CNode, id: string) => { let p: CNode | undefined; walk(r, (n) => { if (n.children.some((c) => c.id === id)) p = n; }); return p!; };
  const add = async (code: string, lang: string, file: string, pick: (n: CNode) => boolean, label: string) => {
    const { nodeFromLabel } = await import('../src/core/formats');
    const a = await analyzeCode(code, lang, file);
    const anchor = find(a.root, pick);
    const host = parentOf(a.root, anchor.id);
    return applyEdit(code, a, { type: 'add', parentId: host.id, node: nodeFromLabel(label), after: anchor.id });
  };

  it('Python: after an import and after a print inside a function, at the right indentation, and it runs', async () => {
    const code = 'import math\n\ndef area(r):\n    print("r =", r)\n    return math.pi * r * r\n\nprint(round(area(2), 2))\n';
    let r = await add(code, 'python', 'main.py', (n) => n.kind === 'import', 'import random');
    expect(r.code.startsWith('import math\nimport random\n')).toBe(true);
    r = await add(code, 'python', 'main.py', (n) => n.kind === 'io' || (n.kind === 'call' && /print/.test(n.props.callee || '')), 'print("computing")');
    expect(r.code).toContain('    print("r =", r)\n    print("computing")\n    return');
    expect(runFiles('python', [{ path: 'main.py', content: r.code }]).out).toBe('r = 2\ncomputing\n12.57\n');
  });

  it('JavaScript: after a statement inside a loop', async () => {
    const code = 'let total = 0;\nfor (const x of [1, 2]) {\n  total += x;\n}\nconsole.log(total);\n';
    const r = await add(code, 'javascript', 'main.js', (n) => /total \+= x/.test(n.label || n.props.text || ''), 'console.log(x)');
    expect(runFiles('javascript', [{ path: 'main.js', content: r.code }]).out).toBe('1\n2\n3\n');
  });

  it('HTML: after a <meta> in the head', async () => {
    const code = '<!DOCTYPE html>\n<html>\n<head>\n  <meta charset="utf-8">\n  <title>A</title>\n</head>\n<body></body>\n</html>\n';
    const r = await add(code, 'html', 'index.html', (n) => n.kind === 'element' && n.props.tag === 'meta', '<meta name="viewport" content="width=device-width">');
    expect(r.code).toContain('  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width">\n  <title>');
  });
});

describe('editing a function from its card, in every language', () => {
  const find = (r: CNode, f: (n: CNode) => boolean) => { let x: CNode | undefined; walk(r, (n) => { if (!x && f(n)) x = n; }); return x!; };
  const CASES: [string, string, string, string, RegExp][] = [
    // lang, file, code, new return type, expected function header after the edits
    ['python', 'main.py', 'def area(w, h):\n    return w * h\n\nprint(area(2, 3))\n', 'float', /def surface\(w, h, scale: float = 1\) -> float:/],
    ['javascript', 'main.js', 'function area(w, h) {\n  return w * h;\n}\nconsole.log(area(2, 3));\n', '', /function surface\(w, h, scale = 1\) \{/],
    ['java', 'Main.java', 'public class Main {\n  static int area(int w, int h) {\n    return w * h;\n  }\n  public static void main(String[] a) {\n    System.out.println(area(2, 3));\n  }\n}\n', 'double', /static double surface\(int w, int h, double scale\) \{/],
    ['csharp', 'Main.cs', 'class P {\n  static int Area(int w, int h) {\n    return w * h;\n  }\n  static void Main() {\n    System.Console.WriteLine(Area(2, 3));\n  }\n}\n', 'double', /static double surface\(int w, int h, double scale = 1\) \{/],
    ['cpp', 'main.cpp', '#include <iostream>\nint area(int w, int h) {\n  return w * h;\n}\nint main() {\n  std::cout << area(2, 3);\n  return 0;\n}\n', 'double', /double surface\(int w, int h, double scale = 1\) \{/],
    ['kotlin', 'Main.kt', 'fun area(w: Int, h: Int): Int {\n    return w * h\n}\n\nfun main() {\n    println(area(2, 3))\n}\n', 'Double', /fun surface\(w: Int, h: Int, scale: Double = 1\): Double \{/],
  ];
  for (const [lang, file, code, rt, expected] of CASES) {
    it(`${lang}: add a parameter, change the return type, rename — valid code`, async () => {
      const { formatParams } = await import('../src/core/params');
      let a = await analyzeCode(code, lang, file);
      let fn = find(a.root, (n) => ['function', 'method'].includes(n.kind) && /area/i.test(n.name || ''));
      const params = [...(fn.props.params || []), { name: 'scale', type: lang === 'python' ? 'float' : lang === 'kotlin' ? 'Double' : lang === 'javascript' ? undefined : 'double', default: '1' }];
      let r = await applyEdit(code, a, { type: 'set', id: fn.id, field: 'params', value: formatParams(params, lang) });
      let cur = r.code;
      if (rt) {
        a = await analyzeCode(cur, lang, file); fn = find(a.root, (n) => ['function', 'method'].includes(n.kind) && /area/i.test(n.name || ''));
        r = await applyEdit(cur, a, { type: 'set', id: fn.id, field: 'returnType', value: rt }); cur = r.code;
      }
      a = await analyzeCode(cur, lang, file); fn = find(a.root, (n) => ['function', 'method'].includes(n.kind) && /area/i.test(n.name || ''));
      r = await applyEdit(cur, a, { type: 'rename', id: fn.id, name: 'surface' }); cur = r.code;
      expect(cur).toMatch(expected);
      expect(cur).not.toMatch(/\barea\(|\bArea\(/);
      const back = await analyzeCode(cur, lang, file);
      expect(back.diagnostics.filter((d) => d.severity === 'error'), cur).toEqual([]);
    });
  }
  it('python: removing the return type removes the arrow too', async () => {
    const code = 'def f(x) -> int:\n    return x\n';
    const a = await analyzeCode(code, 'python', 'main.py');
    const fn = find(a.root, (n) => n.kind === 'function');
    expect((await applyEdit(code, a, { type: 'set', id: fn.id, field: 'returnType', value: '' })).code).toBe('def f(x):\n    return x\n');
  });
});

describe('updating the calls of a function', () => {
  it('adds a value to every call and removes an argument', async () => {
    const code = 'def area(w, h):\n    return w * h\n\nprint(area(2, 3))\nx = area(3, 4) + area(5, 6)\nprint(x)\n';
    const a = await analyzeCode(code, 'python', 'main.py');
    const r = await applyEdit(code, a, { type: 'callArgs', fn: 'area', add: '10' });
    expect(r.code).toContain('print(area(2, 3, 10))\nx = area(3, 4, 10) + area(5, 6, 10)');
    const r2 = await applyEdit(code, a, { type: 'callArgs', fn: 'area', removeIndex: 0 });
    expect(r2.code).toContain('print(area(3))\nx = area(4) + area(6)');
  });
});
