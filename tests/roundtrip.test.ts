import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { analyzeCode } from '../src/core/analyze';
import { generate } from '../src/core/codegen';
import { gradesMap, GRADES_OUTPUT } from './fixtures/maps';
import { runFiles } from './run-lang';

describe('code → map → code', () => {
  it('python sample: same language regeneration preserves behaviour and comments', async () => {
    const code = fs.readFileSync('examples/code/sample.py', 'utf8');
    const a = await analyzeCode(code, 'python', 'main');
    const g = generate(a.root, { lang: 'python', sourceLang: 'python' });
    expect(g.main).toContain('# Decide the letter grade');
    expect(runFiles('python', g.files).out).toBe(runFiles('python', [{ path: 'main.py', content: code }]).out);
  });
  it('javascript sample: same language regeneration preserves behaviour', async () => {
    const code = fs.readFileSync('examples/code/sample.js', 'utf8');
    const a = await analyzeCode(code, 'javascript', 'main');
    const g = generate(a.root, { lang: 'javascript', sourceLang: 'javascript' });
    expect(runFiles('javascript', g.files).out).toBe(runFiles('javascript', [{ path: 'main.js', content: code }]).out);
  });
  it('kotlin sample (primary constructors, expression bodies, ranges) → python runs with the same output', async () => {
    const code = fs.readFileSync('examples/code/sample.kt', 'utf8');
    const a = await analyzeCode(code, 'kotlin', 'main');
    const g = generate(a.root, { lang: 'python', sourceLang: 'kotlin' });
    expect(runFiles('python', g.files).out).toBe('2\n2\n3\n6.0\n');
  });
  for (const [from, to] of [['python', 'javascript'], ['python', 'java'], ['javascript', 'cpp'], ['java', 'python'], ['cpp', 'javascript'], ['kotlin', 'python'], ['python', 'kotlin']] as const) {
    it(`cross-language: ${from} → map → ${to} keeps the program logic`, async () => {
      const src = generate(gradesMap(), { lang: from }).main;     // real source text in `from`
      const a = await analyzeCode(src, from, 'main');               // parsed back into a map
      const g = generate(a.root, { lang: to, sourceLang: from });   // emitted in another language
      if (to === 'kotlin') { // no kotlinc here: syntax-check the result with the Kotlin grammar
        const back = await analyzeCode(g.main, 'kotlin', 'Main.kt');
        expect(back.diagnostics.filter((d) => d.severity === 'error'), g.main).toEqual([]);
        return;
      }
      expect(runFiles(to, g.files).out).toBe(GRADES_OUTPUT);
    }, 120000);
  }
});

describe('every sample translates into every target as valid code', () => {
  const SAMPLES = [['Sample.cs', 'csharp'], ['sample.py', 'python'], ['sample.js', 'javascript'], ['Sample.java', 'java'], ['sample.kt', 'kotlin'], ['sample.cpp', 'cpp']] as const;
  for (const [file, from] of SAMPLES) {
    it(`${file} → python, javascript, java, kotlin, csharp, cpp`, async () => {
      const a = await analyzeCode(fs.readFileSync('examples/code/' + file, 'utf8'), from, 'main');
      for (const to of ['python', 'javascript', 'java', 'kotlin', 'csharp', 'cpp'] as const) {
        const g = generate(a.root, { lang: to, sourceLang: from });
        const back = await analyzeCode(g.main, to, 'out');
        const errs = back.diagnostics.filter((d) => d.severity === 'error').map((d) => `L${d.line + 1}: ${g.main.split('\n')[d.line]?.trim()}`);
        expect(errs, `${from} → ${to}`).toEqual([]);
      }
    });
  }
});

describe('repeated translation is stable', () => {
  it('comments are not duplicated when translating back and forth', async () => {
    let code = 'def classify(score):\n    # letter grade for one score\n    if score >= 90:\n        return "A"\n    return "fail"\n';
    let lang = 'python';
    for (const to of ['java', 'cpp', 'python', 'kotlin', 'csharp', 'javascript', 'python'] as const) {
      code = generate((await analyzeCode(code, lang, 'demo')).root, { lang: to, sourceLang: lang, comments: true }).main;
      lang = to;
      expect(code.match(/letter grade for one score/g), `→ ${to}`).toHaveLength(1);
    }
  });
});
