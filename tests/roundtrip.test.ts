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
  for (const [from, to] of [['python', 'javascript'], ['python', 'java'], ['javascript', 'go'], ['javascript', 'cpp'], ['java', 'python']] as const) {
    it(`cross-language: ${from} → map → ${to} keeps the program logic`, async () => {
      const src = generate(gradesMap(), { lang: from }).main;     // real source text in `from`
      const a = await analyzeCode(src, from, 'main');               // parsed back into a map
      const g = generate(a.root, { lang: to, sourceLang: from });   // emitted in another language
      expect(runFiles(to, g.files).out).toBe(GRADES_OUTPUT);
    }, 120000);
  }
});
