import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { analyzeCode } from '../src/core/analyze';
import { mindmap } from '../src/core/diagrams';
import { boxedLayout, buildTree, layoutTree, branchPath, type MapLayout, type MapNode } from '../src/features/mindmap/layout';
import { fromIndentedText } from '../src/core/formats';

const overlaps = (a: MapNode, b: MapNode) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 0.5 && Math.abs(a.y - b.y) < (a.h + b.h) / 2 - 0.5;

async function sampleTree() {
  const a = await analyzeCode(fs.readFileSync('examples/code/sample.py', 'utf8'), 'python', 'sample.py');
  return mindmap(a.root, 4, new Set());
}

describe('mind map layout', () => {
  for (const mode of ['balanced', 'right', 'left', 'down', 'tree', 'tree-down'] as MapLayout[]) {
    it(`${mode}: no two topics overlap`, async () => {
      const t = buildTree(await sampleTree(), { boxedAll: boxedLayout(mode) })!;
      const { list } = layoutTree(t, mode);
      expect(list.length).toBeGreaterThan(20);
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) expect(overlaps(list[i], list[j]), `${list[i].label} / ${list[j].label}`).toBe(false);
    });
  }
  it('balanced: main branches are split on both sides of the central topic', async () => {
    const { root } = layoutTree(buildTree(await sampleTree())!, 'balanced');
    const sides = new Set(root.children.map((c) => Math.sign(c.x - root.x)));
    expect(sides).toEqual(new Set([1, -1]));
  });
  it('right / left: every topic grows in one direction', async () => {
    for (const [mode, sign] of [['right', 1], ['left', -1]] as const) {
      const { root, list } = layoutTree(buildTree(await sampleTree())!, mode);
      for (const n of list) if (n !== root) expect(Math.sign(n.x - root.x)).toBe(sign);
    }
  });
  it('tree: every topic sits below its parent and indented to its right', async () => {
    const { list } = layoutTree(buildTree(await sampleTree())!, 'tree');
    for (const n of list) if (n.parent) {
      expect(n.y).toBeGreaterThan(n.parent.y);
      expect(n.x - n.w / 2).toBeGreaterThan(n.parent.x - n.parent.w / 2);
    }
  });
  it('top-down tree: children are below their parent and centred under it', async () => {
    const { list } = layoutTree(buildTree(await sampleTree(), { boxedAll: true })!, 'tree-down');
    for (const n of list) {
      for (const c of n.children) expect(c.y - c.h / 2).toBeGreaterThan(n.y + n.h / 2);
      if (n.children.length) {
        const a = n.children[0], z = n.children[n.children.length - 1];
        expect(Math.abs((a.x - a.sub / 2 + z.x + z.sub / 2) / 2 - n.x)).toBeLessThan(0.01);
      }
    }
  });
  it('each main branch gets its own colour, inherited by its sub-topics', () => {
    const g = mindmap(fromIndentedText('A\n  a1\nB\n  b1\nC', 'Root'), 5, new Set());
    const t = buildTree(g)!;
    const colours = t.children.map((c) => c.color);
    expect(new Set(colours).size).toBe(3);
    for (const c of t.children) for (const k of c.children) expect(k.color).toBe(c.color);
  });
  it('produces closed, finite branch shapes', async () => {
    for (const mode of ['balanced', 'down', 'tree', 'tree-down'] as MapLayout[]) {
      const { list } = layoutTree(buildTree(await sampleTree())!, mode);
      for (const n of list) if (n.parent) {
        const d = branchPath(n.parent, n.parent.depth, n, n.depth, n.side, mode, n.boxed, n.parent.boxed);
        expect(d.endsWith('Z')).toBe(true);
        expect(d).not.toMatch(/NaN|Infinity/);
      }
    }
  });
  it('lays out thousands of topics quickly', () => {
    const lines: string[] = [];
    for (let i = 0; i < 60; i++) { lines.push(`Branch ${i}`); for (let j = 0; j < 40; j++) lines.push(`  topic ${i}.${j} with some text`); }
    const g = mindmap(fromIndentedText(lines.join('\n'), 'Big'), 5, new Set());
    const t0 = performance.now();
    const { list } = layoutTree(buildTree(g)!, 'balanced');
    expect(list.length).toBe(1 + 60 + 2400);
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});
