import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { toOPML, toFreeMind, toMarkdown, toXMindContent, fromXmlOutline, fromMarkdown, fromXMindContent, fromMermaidMindmap, importText, nodeFromLabel } from '../src/core/formats';
import { toMermaidMindmap } from '../src/core/diagrams';
import { generate } from '../src/core/codegen';
import { runFiles } from './run-lang';
import type { CNode } from '../src/core/types';

const bank = JSON.parse(fs.readFileSync('examples/maps/bank.json', 'utf8')) as CNode;
const shape = (n: CNode): unknown => [n.kind, n.label, n.children.map(shape)];

describe('map file formats', () => {
  it.each([
    ['OPML', (r: CNode) => fromXmlOutline(toOPML(r))],
    ['FreeMind', (r: CNode) => fromXmlOutline(toFreeMind(r))],
    ['Markdown', (r: CNode) => fromMarkdown(toMarkdown(r))],
    ['XMind content.json', (r: CNode) => fromXMindContent(toXMindContent(r))],
    ['Mermaid mindmap', (r: CNode) => fromMermaidMindmap(toMermaidMindmap(r))],
  ])('%s export → import keeps the structure and stays convertible to code', (_n, rt) => {
    const back = rt(bank);
    expect(back.children.map(shape)).toEqual(bank.children.map(shape));
    const out = runFiles('python', generate(back, { lang: 'python' }).files).out;
    expect(out).toContain('Balance: 100.0');
  });
  it('detects formats from file names / content', () => {
    expect(importText('a.opml', toOPML(bank))?.children.length).toBe(bank.children.length);
    expect(importText('a.md', toMarkdown(bank))?.children.length).toBe(bank.children.length);
    expect(importText('x.mmd', toMermaidMindmap(bank))?.children.length).toBe(bank.children.length);
  });
  it('understands Arabic node labels', () => {
    expect(nodeFromLabel('إذا x > 3').kind).toBe('if');
    expect(nodeFromLabel('لكل i من 1 إلى 5').props).toMatchObject({ iterVar: 'i', rangeStart: '1', rangeEnd: '5 + 1' });
    expect(nodeFromLabel('اطبع "مرحبا"').kind).toBe('io');
    expect(nodeFromLabel('دالة جمع(a, b)').kind).toBe('function');
    expect(nodeFromLabel('فكرة عامة عن المشروع').kind).toBe('note');
  });
});
