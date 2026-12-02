import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { analyzeCode } from '../src/core/analyze';
import { generate } from '../src/core/codegen';
import { runFiles, have } from './run-lang';

// Modern JavaScript as a developer would paste it (template literals, private fields, getters, arrows, push)
const CART_JS = `const TAX = 0.5;

class Cart {
  #items = [];
  add(name, price, qty) {
    if (price < 0) throw new Error(\`Bad price for \${name}\`);
    this.#items.push({ name, price, qty });
  }
  get count() {
    return this.#items.length;
  }
  summary() {
    const parts = this.#items.map((i) => \`\${i.qty} x \${i.name}\`);
    return parts.join(", ");
  }
}

const cart = new Cart();
cart.add("Coffee", 3, 2);
cart.add("Cake", 4, 1);
console.log(cart.summary());
console.log(\`Items: \${cart.count}\`);
console.log(Math.max(2, 7) + TAX);
`;

const SHAPES_JAVA = `import java.util.*;

interface Shape {
    double area();
}

class Circle implements Shape {
    private final double r;
    Circle(double r) { this.r = r; }
    public double area() { return Math.PI * r * r; }
}

class Rect implements Shape {
    private final double w, h;
    Rect(double w, double h) { this.w = w; this.h = h; }
    public double area() { return w * h; }
}

public class Main {
    static String size(double a) {
        if (a > 50) return "large";
        else if (a > 10) return "medium";
        return "small";
    }

    public static void main(String[] args) {
        List<Shape> shapes = new ArrayList<>();
        shapes.add(new Circle(2));
        shapes.add(new Rect(3, 4));
        shapes.add(new Rect(10, 6));
        double total = 0;
        for (Shape s : shapes) {
            total += s.area();
            System.out.println(String.format("%.2f", s.area()) + " " + size(s.area()));
        }
        int count = 0;
        for (int i = 0; i < shapes.size(); i++) {
            if (shapes.get(i).area() > 10) count++;
        }
        System.out.println("big: " + count);
        StringBuilder sb = new StringBuilder();
        for (int i = 1; i <= 3; i++) sb.append(i).append(",");
        System.out.println(sb.toString());
        System.out.println(Math.round(total));
    }
}
`;
const SHAPES_OUT = '12.57 medium\n12.00 medium\n60.00 large\nbig: 3\n1,2,3,\n85\n';

const CART_OUT = '2 x Coffee, 1 x Cake\nItems: 2\n7.5\n';

async function translate(code: string, from: string, to: any) {
  const a = await analyzeCode(code, from, 'main.' + from);
  return generate(a.root, { lang: to, sourceLang: from, tests: false });
}

describe('language idioms in translation', () => {
  it('the JavaScript sample runs unchanged', () => {
    expect(runFiles('javascript', [{ path: 'main.js', content: CART_JS }]).out).toBe(CART_OUT);
  });

  it('modern JavaScript → Python runs with the same output', async () => {
    const g = await translate(CART_JS, 'javascript', 'python');
    expect(g.main).toContain('@property');
    expect(g.main).toMatch(/f"Bad price for \{name\}"/);
    expect(g.main).not.toMatch(/`|this\.|#items|console\./);
    // the object built later is not hoisted above its class
    expect(g.main.indexOf('cart = Cart()')).toBeGreaterThan(g.main.indexOf('class Cart'));
    expect(runFiles('python', g.files).out).toBe(CART_OUT.replace('7.5', '7.5'));
  });

  it('template literals become each language\'s string interpolation', async () => {
    const src = 'const name = "Ann";\nconsole.log(`Hi ${name}!`);\n';
    expect((await translate(src, 'javascript', 'kotlin')).main).toContain('"Hi ${name}!"');
    expect((await translate(src, 'javascript', 'csharp')).main).toContain('$"Hi {name}!"');
    expect((await translate(src, 'javascript', 'java')).main).toMatch(/"Hi " \+ \(name\) \+ "!"/);
  });

  it('Python f-strings, append and join translate to JavaScript and run', async () => {
    const py = 'names = []\nnames.append("Ann")\nnames.append("Bo")\nn = len(names)\nprint(f"{n} people: " + ", ".join(names))\n';
    const g = await translate(py, 'python', 'javascript');
    expect(g.main).not.toMatch(/\bf"|\.append\(/);
    expect(runFiles('javascript', g.files).out).toBe('2 people: Ann, Bo\n');
  });

  it('JavaScript → Java and C++ compile and run when the compilers exist', async () => {
    const src = 'const xs = [];\nxs.push(3);\nxs.push(4);\nconsole.log(`n=${xs.length}`);\n';
    if (have('javac')) expect(runFiles('java', (await translate(src, 'javascript', 'java')).files).out).toBe('n=2\n');
    if (have('g++')) expect(runFiles('cpp', (await translate(src, 'javascript', 'cpp')).files).out).toBe('n=2\n');
  });

  it('constructs that remain untranslated are reported with their line', async () => {
    const g = await translate('fetch(url).then((r) => r.json());\n', 'javascript', 'python');
    expect(g.issues.some((i) => /Line \d+ may still use javascript/.test(i.message) || /could not be translated/.test(i.message))).toBe(true);
  });

  it('typical Java (interface, generics, String.format, StringBuilder, ++) → Python, JavaScript and Java run with the same output', async () => {
    const a = await analyzeCode(SHAPES_JAVA, 'java', 'Main.java');
    for (const to of ['python', 'javascript', ...(have('javac') ? ['java'] : [])] as const) {
      const g = generate(a.root, { lang: to as any, sourceLang: 'java', tests: false });
      expect(runFiles(to, g.files).out, g.main).toBe(SHAPES_OUT);
    }
  }, 60000);

  it('typical Java → Kotlin and C# is valid code with real interfaces and typed lists', async () => {
    const a = await analyzeCode(SHAPES_JAVA, 'java', 'Main.java');
    for (const to of ['kotlin', 'csharp'] as const) {
      const g = generate(a.root, { lang: to, sourceLang: 'java', tests: false });
      const back = await analyzeCode(g.main, to, 'out');
      expect(back.diagnostics.filter((d) => d.severity === 'error'), g.main).toEqual([]);
      expect(g.main).toMatch(to === 'kotlin' ? /MutableList<Shape>/ : /List<Shape>/);
      expect(g.main).toMatch(to === 'kotlin' ? /\n\s+fun area\(\): Double\n/ : /\n\s+double area\(\);/);
      expect(g.main).not.toMatch(/StringBuilder|String\.format|\.size\(\)/);
    }
  });
});

describe('running Java, Kotlin, C# and C++ in the browser (translated to JavaScript)', () => {
  // expected = the output of the real compilers for the bundled examples
  const EXPECTED: Record<string, string> = {
    'Sample.java': 'f(1) = 1\nf(2) = 2\nf(3) = 6\nf(4) = 24\nf(5) = 120\nDivision error\n',
    'sample.kt': '2\n2\n3\n6\n',
    'Sample.cs': '30\n',
    'sample.cpp': 'count 8\n',
  };
  const LANG: Record<string, string> = { java: 'java', kt: 'kotlin', cs: 'csharp', cpp: 'cpp' };
  for (const [file, out] of Object.entries(EXPECTED)) {
    it(`${file} gives the same output as the real program`, async () => {
      const lang = LANG[file.split('.').pop()!];
      const a = await analyzeCode(fs.readFileSync('examples/code/' + file, 'utf8'), lang, file);
      const g = generate(a.root, { lang: 'javascript', sourceLang: lang, tests: false });
      expect(runFiles('javascript', g.files).out, g.main).toBe(out);
    });
  }

  it('integer division keeps whole numbers and fails on division by zero, like Java', async () => {
    const code = 'public class Main {\n  public static void main(String[] a) {\n    int x = 7 / 2;\n    int k = 0;\n    try {\n      int y = 10 / k;\n      System.out.println(y);\n    } catch (ArithmeticException e) {\n      System.out.println("Division error");\n    }\n    System.out.println(x);\n  }\n}\n';
    const a = await analyzeCode(code, 'java', 'Main.java');
    for (const to of ['python', 'javascript'] as const) expect(runFiles(to, generate(a.root, { lang: to, sourceLang: 'java', tests: false }).files).out).toBe('Division error\n3\n');
  });
});

describe('translations compile and run with the real compilers', () => {
  // the original programs' output; numbers are compared without a trailing ".0" (Python prints 91.0, C# prints 91)
  const ORIGINAL: Record<string, string> = {
    java: 'f(1) = 1\nf(2) = 2\nf(3) = 6\nf(4) = 24\nf(5) = 120\nDivision error\n',
    kotlin: '2\n2\n3\n6\n',
    csharp: '30\n',
    cpp: 'count 8\n',
    python: 'Sara 91.0 A\nAli 70.0 C\nroot 12.68857754044952\n',
  };
  const FILE: Record<string, string> = { java: 'Sample.java', kotlin: 'sample.kt', csharp: 'Sample.cs', cpp: 'sample.cpp', python: 'sample.py' };
  const TOOL: Record<string, string> = { java: 'javac', cpp: 'g++', csharp: 'dotnet' };
  const norm = (s: string) => s.replace(/(\d)\.0\b/g, '$1').trim();
  const PAIRS: [string, string][] = [
    ['csharp', 'cpp'], ['csharp', 'java'], ['csharp', 'kotlin'], ['csharp', 'python'],
    ['java', 'cpp'], ['java', 'python'], ['java', 'csharp'], ['java', 'kotlin'],
    ['cpp', 'java'], ['cpp', 'kotlin'], ['cpp', 'csharp'],
  ];
  for (const [to, from] of PAIRS) {
    it(`${from} → ${to}`, async () => {
      if (!have(TOOL[to])) return; // compiler not installed here
      const a = await analyzeCode(fs.readFileSync('examples/code/' + FILE[from], 'utf8'), from, FILE[from]);
      const g = generate(a.root, { lang: to as any, sourceLang: from, tests: false });
      expect(norm(runFiles(to, g.files).out), g.main).toBe(norm(ORIGINAL[from]));
    }, 120000);
  }
});
