// The Run button: programs behave as in a terminal — output exactly as printed, a question waits for its
// answer, the answer continues the run — in Python (real Pyodide) and in every language that runs as JavaScript.
import { describe, it, expect, beforeAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { PY_RUN } from '../src/runtime/python';
import { PY_TRACE } from '../src/runtime/instrument';
import { analyzeCode } from '../src/core/analyze';
import { generate } from '../src/core/codegen';

const CALC = `while True:
    print("\\n--- Calculator ---")
    print("1. Addition")
    print("5. Exit")
    choice = input("Choose an operation: ")
    if choice == "5":
        print("Goodbye!")
        break
    if choice not in ["1", "2", "3", "4"]:
        print("Invalid choice!")
        continue
    try:
        a = float(input("Enter first number: "))
        b = float(input("Enter second number: "))
    except ValueError:
        print("Please enter numbers only.")
        continue
    print("Result:", a + b, end="")
    print(" (done)")
`;

type PyCase = { src: string; stdin?: string[]; interactive?: boolean; trace?: boolean; seed?: number };
type PyResult = { out: string; needInput: boolean; error?: string; steps: number };
const python = (cases: PyCase[]): PyResult[] => JSON.parse(execFileSync('node', ['tests/run-python.mjs'], { input: JSON.stringify({ PY_RUN, PY_TRACE, cases }), encoding: 'utf8', timeout: 120000 }));

describe('Python runs like a terminal (real Python)', () => {
  let r: PyResult[] = [];
  beforeAll(() => {
    r = python([
      { src: CALC, stdin: [] },
      { src: CALC, stdin: ['1', '2'] },
      { src: CALC, stdin: ['1', '2', 'x', '9', '1', '2', '3', '5'] },
      { src: 'def f():\n    return 1/0\nf()\n' },
      { src: 'print("a"\n' },
      { src: 'n = input("n? ")\n', interactive: false },
      { src: 'while True:\n    try:\n        v = input("> ")\n    except:\n        print("caught")\n        break\n' },
      { src: 'import random\nprint(random.randint(1, 10**9))\nx = input()\n', stdin: [], seed: 5 },
      { src: 'import random\nprint(random.randint(1, 10**9))\nx = input()\n', stdin: ['y'], seed: 5 },
      { src: 'import sys\nname = sys.stdin.readline().strip()\nsys.stdout.write("hi " + name)\nsys.exit("bye")\n', stdin: ['Ali'] },
      { src: 'a = int(input())\nprint(a * 2)\n', stdin: ['4'], trace: true },
    ]);
  }, 180000);
  it('a question waits for its answer, after the question text', () => {
    expect(r[0]).toMatchObject({ needInput: true, out: '\n--- Calculator ---\n1. Addition\n5. Exit\nChoose an operation: ' });
    expect(r[1].needInput).toBe(true);
    expect(r[1].out.endsWith('Choose an operation: 1\nEnter first number: 2\nEnter second number: ')).toBe(true);
  });
  it('a menu loop runs to the end with the answers, output exact (end="" kept)', () => {
    expect(r[2].needInput).toBe(false);
    expect(r[2].error).toBeUndefined();
    expect(r[2].out).toContain('Enter second number: x\nPlease enter numbers only.\n');
    expect(r[2].out).toContain('Choose an operation: 9\nInvalid choice!\n');
    expect(r[2].out).toContain('Enter second number: 3\nResult: 5.0 (done)\n');
    expect(r[2].out.endsWith('Choose an operation: 5\nGoodbye!\n')).toBe(true);
  });
  it('errors read as in Python: the program\'s own lines only', () => {
    expect(r[3].error).toMatch(/^Traceback \(most recent call last\):\n {2}File "main\.py", line 3, in <module>[\s\S]*File "main\.py", line 2, in f[\s\S]*ZeroDivisionError: division by zero$/);
    expect(r[3].error).not.toMatch(/<exec>|<main>/);
    expect(r[4].error).toMatch(/File "main\.py", line 1[\s\S]*SyntaxError/);
    expect(r[5].error).toMatch(/line 1, in <module>\n {4}n = input\("n\? "\)\nEOFError: EOF when reading a line$/);
  });
  it('a program that catches the question still waits for the answer', () => {
    expect(r[6]).toMatchObject({ needInput: true, out: '> ' });
  });
  it('the same random numbers when the run continues after an answer', () => {
    expect(r[8].out.startsWith(r[7].out)).toBe(true);
  });
  it('sys.stdin, sys.stdout.write and sys.exit("message")', () => {
    expect(r[9].out).toBe('Ali\nhi Ali');
    expect(r[9].error).toBe('bye');
  });
  it('step-by-step trace', () => {
    expect(r[10].out).toBe('4\n8\n');
    expect(r[10].steps).toBe(2);
  });
});

// the runner worker, driven directly (it reports to `self.postMessage`)
type Msg = { id: number; out?: string; done?: boolean; needInput?: boolean; stdout?: string; error?: string };
let worker: { onmessage: (ev: { data: unknown }) => Promise<void> };
const posted: Msg[] = [];
async function runJs(code: string, stdin: string[], interactive = true, seed = 1) {
  const id = posted.length + 1000;
  await worker.onmessage({ data: { id, lang: 'javascript', code, stdin, interactive, seed, file: 'main.js', trace: false, maxSteps: 2000, pyodideUrls: [] } });
  const done = posted.find((m) => m.id === id && m.done)!;
  return { ...done, streamed: posted.filter((m) => m.id === id && m.out).map((m) => m.out).join('') };
}

describe('JavaScript and translated programs run like a terminal', () => {
  beforeAll(async () => {
    (globalThis as unknown as { self: unknown }).self = { postMessage: (m: Msg) => posted.push(m) };
    await import('../src/runtime/runner.worker');
    worker = (globalThis as unknown as { self: typeof worker }).self;
  });
  it('prompt() waits for an answer; the answers continue the run', async () => {
    const code = 'let total = 0;\nwhile (true) {\n  const v = prompt("Number (0 to stop): ");\n  if (Number(v) === 0) break;\n  total += Number(v);\n}\nconsole.log("Total:", total);\n';
    expect(await runJs(code, [])).toMatchObject({ needInput: true, stdout: 'Number (0 to stop): ' });
    const r = await runJs(code, ['4', '5', '0']);
    expect(r.needInput).toBeUndefined();
    expect(r.stdout).toBe('Number (0 to stop): 4\nNumber (0 to stop): 5\nNumber (0 to stop): 0\nTotal: 9\n');
    expect(r.streamed).toBe(r.stdout);
  });
  it('a program that catches the question still waits; output after it is not shown', async () => {
    const r = await runJs('try { prompt("> "); } catch (e) { console.log("caught", e); }\nconsole.log("after");\n', []);
    expect(r).toMatchObject({ needInput: true, stdout: '> ' });
  });
  it('Math.random repeats with the same seed', async () => {
    const a = await runJs('console.log(Math.random());', [], true, 9), b = await runJs('console.log(Math.random());', [], true, 9);
    expect(a.stdout).toBe(b.stdout);
  });
  it('without interaction, a missing answer is empty text (as before)', async () => {
    expect((await runJs('console.log("[" + prompt("q") + "]");', [], false)).stdout).toBe('q[]\n');
  });
  it('Java: the calculator from a user (Scanner named input, nextDouble, next().charAt(0), close) prints as Java does', async () => {
    const code = 'import java.util.Scanner;\n\npublic class Calculator {\n    public static void main(String[] args) {\n        Scanner input = new Scanner(System.in);\n        System.out.print("Enter first number: ");\n        double num1 = input.nextDouble();\n        System.out.print("Enter operator (+, -, *, /): ");\n        char op = input.next().charAt(0);\n        System.out.print("Enter second number: ");\n        double num2 = input.nextDouble();\n        if (op == \'+\') {\n            System.out.println(num1 + num2);\n        } else if (op == \'*\') {\n            System.out.println("Result: " + num1 * num2);\n        } else if (op == \'/\') {\n            if (num2 != 0) {\n                System.out.println(num1 / num2);\n            } else {\n                System.out.println("Cannot divide by zero");\n            }\n        } else {\n            System.out.println("Invalid operator");\n        }\n        input.close();\n    }\n}\n';
    const a = await analyzeCode(code, 'java', 'Main.java');
    const js = generate(a.root, { lang: 'javascript', sourceLang: 'java', tests: false }).main;
    const run = async (ans: string[]) => { const r = await runJs(js, ans); expect(r.error).toBeUndefined(); return (r.stdout ?? '').split('\n').slice(3).join('\n'); };
    expect(await run(['8', '+', '2'])).toBe('10.0\n');
    expect(await run(['8', '*', '2.5'])).toBe('Result: 20.0\n');
    expect(await run(['7', '/', '2'])).toBe('3.5\n');
    expect(await run(['1', '/', '0'])).toBe('Cannot divide by zero\n');
    expect(await run(['7', '%', '1'])).toBe('Invalid operator\n');
  });
  for (const [lang, code, answers, want] of [
    ['java', 'import java.util.Scanner;\n\nclass Shop {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        while (true) {\n            System.out.print("Price (0 = done): ");\n            double p = Double.parseDouble(sc.nextLine());\n            if (p == 0) break;\n            System.out.printf("With tax: %.2f%n", p * 1.15);\n        }\n        System.out.println("Bye");\n    }\n}\n', ['10', '0'], 'Price (0 = done): 10\nWith tax: 11.50\nPrice (0 = done): 0\nBye\n'],
    ['csharp', 'using System;\n\nclass Shop {\n    static void Main(string[] args) {\n        Console.Write("Name: ");\n        string name = Console.ReadLine();\n        Console.Write("Age: ");\n        int age = int.Parse(Console.ReadLine());\n        Console.WriteLine("{0} is {1}", name, age);\n        Console.WriteLine($"Next year: {age + 1}");\n    }\n}\n', ['Sara', '20'], 'Name: Sara\nAge: 20\nSara is 20\nNext year: 21\n'],
    ['cpp', '#include <iostream>\n#include <string>\n\nint main() {\n    std::string name;\n    std::cout << "Name: ";\n    std::getline(std::cin, name);\n    int n;\n    std::cout << "Count: ";\n    std::cin >> n;\n    for (int i = 1; i <= n; i++) {\n        std::cout << i << " ";\n    }\n    std::cout << std::endl;\n    std::cout << "Bye " << name << "\\n";\n}\n', ['Ali', '3'], 'Name: Ali\nCount: 3\n1 2 3 \nBye Ali\n'],
    ['kotlin', 'fun main() {\n    print("Name: ")\n    val name = readLine() ?: ""\n    println("Hello, $name!")\n    println("%.1f".format(2.25))\n}\n', ['Omar'], 'Name: Omar\nHello, Omar!\n2.3\n'],
  ] as const) {
    it(`${lang}: prints without a new line, formats, questions and answers as in a terminal`, async () => {
      const a = await analyzeCode(code, lang, 'main.' + lang);
      const js = generate(a.root, { lang: 'javascript', sourceLang: lang, tests: false }).main;
      expect((await runJs(js, [])).needInput).toBe(true);
      const r = await runJs(js, [...answers]);
      expect(r.error).toBeUndefined();
      expect(r.stdout).toBe(want);
    });
  }
});
