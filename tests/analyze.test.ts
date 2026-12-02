import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { analyzeCode } from '../src/core/analyze';
import { detectLanguage } from '../src/core/detect';
import { langFromFilename, LANGUAGES } from '../src/core/languages';
import { walk, type CNode, type Kind } from '../src/core/types';

const kinds = (r: CNode) => { const s = new Map<Kind, number>(); walk(r, (n) => { s.set(n.kind, (s.get(n.kind) || 0) + 1); }); return s; };
const SAMPLES: [string, Kind[]][] = [
  ['sample.py', ['import', 'class', 'method', 'constructor', 'function', 'if', 'elif', 'else', 'for', 'while', 'try', 'catch', 'return', 'io', 'variable', 'constant']],
  ['sample.js', ['class', 'method', 'constructor', 'function', 'if', 'elif', 'for', 'while', 'try', 'catch', 'throw', 'io', 'variable', 'constant']],
  ['sample.ts', ['interface', 'class', 'method', 'function', 'for', 'if', 'io']],
  ['Sample.java', ['import', 'class', 'method', 'constructor', 'field', 'if', 'for', 'while', 'try', 'catch', 'io']],
  ['sample.c', ['import', 'function', 'for', 'if', 'else', 'io', 'return']],
  ['sample.cpp', ['import', 'class', 'method', 'function', 'for', 'if', 'io']],
  ['Sample.cs', ['import', 'module', 'class', 'method', 'constructor', 'if', 'for', 'throw', 'io']],
  ['sample.go', ['import', 'struct', 'method', 'function', 'for', 'if', 'io']],
  ['sample.rs', ['import', 'struct', 'function', 'for', 'if', 'while', 'io']],
  ['sample.php', ['class', 'method', 'function', 'for', 'if', 'io']],
  ['sample.rb', ['class', 'method', 'for', 'if', 'else', 'io']],
  ['sample.kt', ['class', 'function', 'if', 'for', 'io']],
  ['sample.swift', ['class', 'function', 'for', 'if', 'io']],
  ['sample.dart', ['class', 'function', 'method', 'for', 'if', 'io']],
  ['sample.sh', ['function', 'for', 'if', 'else', 'io']],
  ['sample.html', ['element']],
  ['sample.css', ['rule']],
  ['sample.r', ['function', 'if', 'else', 'for', 'io']],
  ['sample.m', ['function', 'for', 'if', 'io']],
  ['sample.sql', ['table', 'query']],
];

describe('analysis of every supported language', () => {
  for (const [file, expected] of SAMPLES) {
    it(`${file}: real structure extracted without syntax errors`, async () => {
      const lang = langFromFilename(file)!.id;
      const r = await analyzeCode(fs.readFileSync('examples/code/' + file, 'utf8'), lang, file);
      expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
      const k = kinds(r.root);
      for (const e of expected) expect(k.get(e), `${file} should contain ${e}`).toBeGreaterThan(0);
    });
  }
  it('every registered language is covered by a sample', () => {
    const covered = new Set(SAMPLES.map(([f]) => langFromFilename(f)!.id));
    for (const l of LANGUAGES) expect(covered.has(l.id), l.id).toBe(true);
  });
});

describe('semantic details', () => {
  it('python: maps nodes to exact source lines, params, types and relations', async () => {
    const code = fs.readFileSync('examples/code/sample.py', 'utf8');
    const r = await analyzeCode(code, 'python', 'sample.py');
    let classify: CNode | null = null;
    walk(r.root, (n) => { if (n.kind === 'function' && n.name === 'classify') classify = n; });
    expect(classify).not.toBeNull();
    const c = classify! as CNode;
    expect(c.props.params).toEqual([{ name: 'score', type: 'float', default: undefined }]);
    expect(c.props.returnType).toBe('str');
    expect(code.split('\n')[c.ranges!.node!.start.row]).toContain('def classify');
    expect(c.children.find((x) => x.kind === 'if')!.comments).toEqual(['Decide the letter grade']);
    expect(r.edges.some((e) => e.type === 'inherits')).toBe(true);
    expect(r.edges.some((e) => e.type === 'calls' && e.to.endsWith('function:classify'))).toBe(true);
  });
  it('reports syntax errors with line numbers', async () => {
    const r = await analyzeCode('def f(:\n    return 1\n', 'python', 'bad.py');
    expect(r.diagnostics.length).toBeGreaterThan(0);
    expect(r.diagnostics[0].line).toBe(0);
  });
  it('incremental re-parse yields the same result as a fresh parse', async () => {
    const code = fs.readFileSync('examples/code/sample.js', 'utf8');
    await analyzeCode(code, 'javascript', 'inc.js');
    const edited = code.replace('const TAX = 0.15;', 'const TAX = 0.2;\nlet extra = 1;');
    const inc = await analyzeCode(edited, 'javascript', 'inc.js');
    const fresh = await analyzeCode(edited, 'javascript', 'fresh.js');
    expect(JSON.stringify(inc.root.children.map((x) => x.label))).toBe(JSON.stringify(fresh.root.children.map((x) => x.label)));
  });
});

describe('language detection', () => {
  const cases: [string, string][] = [['sample.py', 'python'], ['sample.js', 'javascript'], ['Sample.java', 'java'], ['sample.go', 'go'], ['sample.cpp', 'cpp'], ['sample.rs', 'rust'], ['Sample.cs', 'csharp'], ['sample.php', 'php'], ['sample.sql', 'sql']];
  for (const [f, lang] of cases) it(`detects ${lang}`, async () => {
    expect((await detectLanguage(fs.readFileSync('examples/code/' + f, 'utf8'))).id).toBe(lang);
  });
});
