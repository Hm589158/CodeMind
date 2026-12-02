import { describe, it, expect } from 'vitest';
import { generate, checkMap, CODEGEN_TARGETS } from '../src/core/codegen';
import { analyzeCode } from '../src/core/analyze';
import { gradesMap, GRADES_OUTPUT, m } from './fixtures/maps';
import { runFiles, have } from './run-lang';

const TOOL: Record<string, string> = { python: 'python3', javascript: 'node', java: 'javac', cpp: 'g++', kotlin: 'kotlinc', csharp: 'dotnet' };

describe('map → code: generated programs compile, run and pass their generated tests', () => {
  for (const lang of CODEGEN_TARGETS) {
    it(`${lang}`, async () => {
      const r = generate(gradesMap(), { lang, tests: true });
      expect(r.issues.filter((i) => i.severity === 'error')).toEqual([]);
      // syntax validation with the real grammar
      const a = await analyzeCode(r.main, lang, 'gen');
      expect(a.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
      if (!have(TOOL[lang])) return; // toolchain missing (e.g. kotlinc / .NET SDK): syntax-checked only
      const out = runFiles(lang, r.files, { tests: true });
      expect(out.out).toBe(GRADES_OUTPUT);
      if (out.testOut !== undefined) expect(out.testOut).toMatch(/OK|passed|ok\s/);
    }, 120000);
  }
});

describe('completeness checks before generation', () => {
  it('reports missing information and structural mistakes', () => {
    const bad = m('program', 'p', {}, [
      m('function', undefined, {}, []),
      m('if', undefined, {}, []),
      m('for', undefined, {}, []),
      m('else', undefined, {}, []),
      m('return', undefined, { value: '1' }),
      m('break', undefined),
    ]);
    const msgs = checkMap(bad).map((i) => i.message);
    expect(msgs).toEqual(expect.arrayContaining(['function without a name', 'Missing condition', 'Loop needs a collection or a range', 'else must be a child of an if node', 'return outside a function', 'break outside a loop']));
  });
  it('surfaces type assumptions for statically typed targets', () => {
    const r = generate(m('program', 'p', {}, [m('function', 'twice', { params: [{ name: 'x' }] }, [m('return', undefined, { value: 'x * 2' })])]), { lang: 'java' });
    expect(r.issues.some((i) => i.severity === 'assumption' && /assumed int/.test(i.message))).toBe(true);
  });
});

describe('generated files are tidy', () => {
  it('never start with a blank line', () => {
    for (const lang of CODEGEN_TARGETS) {
      const r = generate(m('program', 'p', {}, [m('io', 'name', { direction: 'in', prompt: '"Name? "' }), m('io', undefined, { args: '"Hi", name' })]), { lang });
      expect(r.main.startsWith('\n'), lang).toBe(false);
    }
  });
});
