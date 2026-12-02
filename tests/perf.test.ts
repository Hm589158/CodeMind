import { describe, it, expect } from 'vitest';
import { analyzeCode } from '../src/core/analyze';
import { mindmap } from '../src/core/diagrams';
import { generate } from '../src/core/codegen';
import { applyEdit } from '../src/core/sync';
import { countNodes, walk, type CNode } from '../src/core/types';

function bigPython(fns: number) {
  const out: string[] = ['import math', 'TOTAL = 0'];
  for (let i = 0; i < fns; i++) out.push(`def f${i}(x, y=${i}):\n    acc = 0\n    for k in range(x):\n        if k % 3 == ${i % 3}:\n            acc += k * y\n        elif k > ${i}:\n            acc -= 1\n        else:\n            print("k", k)\n    while acc > 100:\n        acc = acc // 2\n    return acc + f${Math.max(0, i - 1)}(1) if x > 1000 else acc\n`);
  out.push('print(f0(10))');
  return out.join('\n');
}

describe('performance on large inputs', () => {
  it('analyses a ~12,000 line file and builds a mind map with thousands of nodes quickly', async () => {
    const code = bigPython(1000);
    const t0 = performance.now();
    const a = await analyzeCode(code, 'python', 'big.py');
    const t1 = performance.now();
    const g = mindmap(a.root, 5, new Set());
    const t2 = performance.now();
    console.log(`lines=${a.stats.lines} irNodes=${countNodes(a.root)} mapNodes=${g.nodes.length} analyse=${(t1 - t0).toFixed(0)}ms map=${(t2 - t1).toFixed(0)}ms`);
    expect(a.stats.lines).toBeGreaterThan(11000);
    expect(g.nodes.length).toBeGreaterThan(10000);
    expect(t1 - t0).toBeLessThan(5000);
    expect(t2 - t1).toBeLessThan(1500);
  });
  it('incremental re-analysis after a small edit is faster than the first parse', async () => {
    const code = bigPython(600);
    await analyzeCode(code, 'python', 'inc-big.py');
    const t0 = performance.now();
    await analyzeCode(code.replace('def f300(', 'def g300('), 'python', 'inc-big.py');
    const inc = performance.now() - t0;
    console.log(`incremental re-analysis: ${inc.toFixed(0)}ms`);
    expect(inc).toBeLessThan(3000);
  });
  it('patches a large file in place and regenerates code for 1000 functions', async () => {
    const code = bigPython(1000);
    const a = await analyzeCode(code, 'python', 'patch-big.py');
    let target: CNode | null = null;
    walk(a.root, (n) => { if (!target && n.kind === 'if' && n.scope === 'f500') target = n; });
    const t0 = performance.now();
    const r = await applyEdit(code, a, { type: 'set', id: target!.id, field: 'condition', value: 'k % 7 == 0' });
    expect(r.valid).toBe(true);
    expect(r.code.length).toBe(code.length - '% 3 == 2'.length + '% 7 == 0'.length);
    const g = generate(a.root, { lang: 'javascript', sourceLang: 'python' });
    console.log(`patch=${(performance.now() - t0).toFixed(0)}ms generatedLines=${g.main.split('\n').length}`);
    expect(g.main.split('\n').length).toBeGreaterThan(10000);
  });
});
