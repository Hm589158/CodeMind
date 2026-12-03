// What a developer building a program from the map needs: each step of the round-11 developer sessions
// (a small project in every language, built only with the add panel and the topic cards) as a check.
import { describe, it, expect } from 'vitest';
import { analyzeCode } from '../src/core/analyze';
import { applyEdit, type EditOp } from '../src/core/sync';
import { generate } from '../src/core/codegen';
import { blankNode } from '../src/core/blank';
import { labelOf } from '../src/core/labels';
import { walk, type CNode } from '../src/core/types';

const find = (r: CNode, pred: (n: CNode) => boolean): CNode => { let h: CNode | null = null; walk(r, (n) => { if (!h && pred(n)) h = n; }); if (!h) throw new Error('not found'); return h; };
/** apply one map edit to the code (as the app does) */
async function edit(code: string, lang: string, op: (root: CNode) => EditOp) {
  const a = await analyzeCode(code, lang, 'main');
  return applyEdit(code, a, op(a.root));
}
/** the JavaScript the Run button executes for a program in another language, run with typed input */
async function runAsJs(code: string, lang: string, stdin: string[] = []): Promise<string> {
  const a = await analyzeCode(code, lang, 'main.' + lang);
  const g = generate(a.root, { lang: 'javascript', sourceLang: lang, tests: false });
  let text = '';
  const prompt = (q?: string) => { if (q) text += q; return stdin.shift() ?? ''; };
  new Function('console', 'prompt', 'process', g.main)({ log: (...x: unknown[]) => { text += x.join(' ') + '\n'; } }, prompt, { stdout: { write: (s: string) => { text += s; } } });
  return text.trimEnd();
}

describe('adding code from the map', () => {
  it('Python: the first code added to a block replaces its `pass`', async () => {
    const r = await edit('def average(scores):\n    pass\n', 'python', (root) => ({ type: 'add', parentId: find(root, (n) => n.kind === 'function').id, node: blankNode('variable', { name: 'total', props: { value: '0' } }) }));
    expect(r.code).toBe('def average(scores):\n    total = 0\n');
  });
  it('an assignment changes a variable that exists: never a new declaration (Java, C#, C++, Kotlin)', async () => {
    for (const [lang, code, want] of [
      ['java', 'class A {\n    static int f(int[] xs) {\n        int sum = 0;\n        for (int p : xs) {\n        }\n        return sum;\n    }\n}\n', 'sum += p;'],
      ['csharp', 'class A {\n    static int F(int[] xs) {\n        int sum = 0;\n        foreach (int p in xs) {\n        }\n        return sum;\n    }\n}\n', 'sum += p;'],
      ['cpp', 'int f() {\n    int sum = 0;\n    for (int p = 0; p < 3; p++) {\n    }\n    return sum;\n}\n', 'sum += p;'],
      ['kotlin', 'fun f(xs: IntArray): Int {\n    var sum = 0\n    for (p in xs) {\n    }\n    return sum\n}\n', 'sum += p'],
    ] as const) {
      const r = await edit(code, lang, (root) => ({ type: 'add', parentId: find(root, (n) => n.kind === 'for').id, node: blankNode('assign', { name: 'sum', props: { op: '+=', value: 'p' } }) }));
      expect(r.code, lang).toContain(want);
      expect(r.code, lang).not.toMatch(/(int|var|auto)\s+sum\s*\+?=\s*p/);
      expect(r.valid, lang).toBe(true);
    }
  });
  it('Java: a class added at the top of a file is a plain class (not `static class`)', async () => {
    const r = await edit('', 'java', (root) => ({ type: 'add', parentId: root.id, node: blankNode('class', { name: 'Shop' }) }));
    expect(r.code.trim()).toMatch(/^class Shop \{/);
  });
  it('what the new code uses from the standard library comes with it (using System; #include <iostream>)', async () => {
    const cs = await edit('class A {\n    static void Main(string[] args) {\n    }\n}\n', 'csharp', (root) => ({ type: 'add', parentId: find(root, (n) => n.kind === 'method').id, node: blankNode('io') }));
    expect(cs.code.startsWith('using System;\n\n')).toBe(true);
    const cpp = await edit('int main() {\n}\n', 'cpp', (root) => ({ type: 'add', parentId: find(root, (n) => n.kind === 'function').id, node: blankNode('io') }));
    expect(cpp.code).toContain('#include <iostream>');
    expect(cpp.code).toContain('std::cout << "Hello" << std::endl;'); // no `using namespace std` in the file
    expect(cpp.addedAt).toBe(cpp.code.indexOf('std::cout'));
  });
  it('Java: reading input uses one Scanner, declared with its import', async () => {
    const code = 'class App {\n    public static void main(String[] args) {\n    }\n}\n';
    const node = blankNode('io', { name: 'answer', props: { direction: 'in', prompt: '"Name: "' } });
    const r = await edit(code, 'java', (root) => ({ type: 'add', parentId: find(root, (n) => n.kind === 'method').id, node }));
    expect(r.code).toContain('import java.util.Scanner;');
    expect(r.code).toContain('Scanner scanner = new Scanner(System.in);');
    expect(r.code).toContain('String answer = scanner.nextLine();');
    const again = await edit(r.code, 'java', (root) => ({ type: 'add', parentId: find(root, (n) => n.kind === 'method').id, node: blankNode('io', { name: 'city', props: { direction: 'in' } }) }));
    expect(again.code.match(/new Scanner/g)).toHaveLength(1);
    expect(again.code).toContain('String city = scanner.nextLine();');
  });
  it('a blank line separates CSS rules', async () => {
    const r = await edit('.card {\n  color: red;\n}\n', 'css', (root) => ({ type: 'add', parentId: root.id, node: blankNode('rule', { name: '.card:hover', props: { selector: '.card:hover' } }) }));
    expect(r.code).toMatch(/\}\n\n\.card:hover \{/);
  });
});

describe('editing from the cards', () => {
  it('Python: the loop header is the part after `for` (its closing parenthesis is range\'s own)', async () => {
    const r = await edit('for i in range(10):\n    pass\n', 'python', (root) => ({ type: 'set', id: find(root, (n) => n.kind === 'for').id, field: 'header', value: 's in scores' }));
    expect(r.code).toBe('for s in scores:\n    pass\n');
  });
  it('C#: the loop keyword follows its header (foreach for `x in items`, for for `i = 0; …`)', async () => {
    const code = 'class A {\n    static void M(int[] xs) {\n        for (int i = 0; i < 10; i++) {\n        }\n    }\n}\n';
    const r = await edit(code, 'csharp', (root) => ({ type: 'set', id: find(root, (n) => n.kind === 'for').id, field: 'header', value: 'int p in xs' }));
    expect(r.code).toContain('foreach (int p in xs) {');
    expect(r.valid).toBe(true);
  });
  it('the printed value changes in place, formatting kept (Python print, C++ cout)', async () => {
    const py = await edit('print("Hello")\n', 'python', (root) => ({ type: 'set', id: find(root, (n) => n.kind === 'io').id, field: 'args', value: '"Average:", avg' }));
    expect(py.code).toBe('print("Average:", avg)\n');
    expect(py.infoLoss).toBeFalsy();
    const cpp = await edit('int main() {\n    std::cout << "Hello" << std::endl;\n}\n', 'cpp', (root) => ({ type: 'set', id: find(root, (n) => n.kind === 'io').id, field: 'args', value: '"Total: " << t' }));
    expect(cpp.code).toContain('std::cout << "Total: " << t << std::endl;');
  });
  it('an assignment is edited as its code; a statement typed without `;` keeps it', async () => {
    const a = await analyzeCode('let t = 0;\nt = 1;\n', 'javascript', 'm');
    const as = find(a.root, (n) => n.kind === 'assign');
    expect(as.props.text).toBe('t = 1');
    const r = await applyEdit('let t = 0;\nt = 1;\n', a, { type: 'set', id: as.id, field: 'text', value: 't += 2' });
    expect(r.code).toBe('let t = 0;\nt += 2;\n');
  });
  it('`static` is added and removed after the access modifiers (Java, C#)', async () => {
    const code = 'class Shop {\n    public int total(int[] p) {\n        return 0;\n    }\n}\n';
    const on = await edit(code, 'java', (root) => ({ type: 'set', id: find(root, (n) => n.kind === 'method').id, field: 'static', value: '1' }));
    expect(on.code).toContain('public static int total(int[] p) {');
    const off = await edit(on.code, 'java', (root) => ({ type: 'set', id: find(root, (n) => n.kind === 'method').id, field: 'static', value: '' }));
    expect(off.code).toBe(code);
  });
  it('a type guessed from the value is not shown on the topic as if it were written', async () => {
    const a = await analyzeCode('total = 0\nint_val: int = 3\n', 'python', 'm');
    expect(labelOf(find(a.root, (n) => n.name === 'total'))).toBe('total = 0');
    expect(labelOf(find(a.root, (n) => n.name === 'int_val'))).toBe('int_val: int = 3');
  });
});

describe('Run: programs built from the map run as JavaScript, with what the user types', () => {
  const programs: [string, string][] = [
    ['java', 'import java.util.Scanner;\n\nclass Shop {\n    public static int total(int[] prices) {\n        int sum = 0;\n        for (int p : prices) {\n            sum += p;\n        }\n        return sum;\n    }\n\n    public static void main(String[] args) {\n        Scanner scanner = new Scanner(System.in);\n        System.out.print("Name: ");\n        String name = scanner.nextLine();\n        int n = Integer.parseInt(scanner.nextLine().trim());\n        int t = total(new int[] {3, 4, n});\n        System.out.println(name + " " + t);\n    }\n}\n'],
    ['csharp', 'using System;\n\npublic class Shop {\n    public static int total(int[] prices) {\n        int sum = 0;\n        foreach (int p in prices) {\n            sum += p;\n        }\n        return sum;\n    }\n\n    static void Main(string[] args) {\n        Console.Write("Name: ");\n        string name = Console.ReadLine() ?? "";\n        int n = int.Parse(Console.ReadLine() ?? "0");\n        int t = total(new int[] {3, 4, n});\n        Console.WriteLine(name + " " + t);\n    }\n}\n'],
    ['cpp', '#include <iostream>\n#include <string>\n#include <vector>\n\nint total(std::vector<int> prices) {\n    int sum = 0;\n    for (int p : prices) {\n        sum += p;\n    }\n    return sum;\n}\n\nint main() {\n    std::cout << "Name: ";\n    std::string name;\n    std::getline(std::cin, name);\n    int n;\n    std::cin >> n;\n    int t = total({3, 4, n});\n    std::cout << name << " " << t << std::endl;\n}\n'],
    ['kotlin', 'fun total(prices: IntArray): Int {\n    var sum = 0\n    for (p in prices) {\n        sum += p\n    }\n    return sum\n}\n\nfun main() {\n    print("Name: ")\n    val name = readLine() ?: ""\n    val n = (readLine() ?: "0").trim().toInt()\n    val t = total(intArrayOf(3, 4, n))\n    println(name + " " + t)\n}\n'],
  ];
  for (const [lang, code] of programs) {
    it(lang, async () => {
      expect(await runAsJs(code, lang, ['Sara', '5'])).toMatch(/Sara 12$/);
      const a = await analyzeCode(code, lang, 'main.' + lang);
      // the standard library needs no translation note
      expect(generate(a.root, { lang: 'javascript', sourceLang: lang, tests: false }).issues.filter((i) => /Import/.test(i.message))).toEqual([]);
    });
  }
});
