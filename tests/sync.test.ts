import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { analyzeCode } from '../src/core/analyze';
import { applyEdit, type EditOp } from '../src/core/sync';
import { walk, type CNode } from '../src/core/types';
import { m } from './fixtures/maps';
import { runFiles } from './run-lang';

const find = (r: CNode, pred: (n: CNode) => boolean): CNode => { let h: CNode | null = null; walk(r, (n) => { if (!h && pred(n)) h = n; }); if (!h) throw new Error('not found'); return h; };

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
  const cases: [string, string][] = [['examples/code/sample.js', 'javascript'], ['examples/code/Sample.java', 'java'], ['examples/code/sample.go', 'go'], ['examples/code/sample.cpp', 'cpp'], ['examples/code/Sample.cs', 'csharp'], ['examples/code/sample.ts', 'typescript']];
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
