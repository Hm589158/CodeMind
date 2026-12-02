import { describe, it, expect } from 'vitest';
import { fromIndentedText } from '../src/core/formats';
import { generate } from '../src/core/codegen';
import { runFiles } from './run-lang';
import { checkMap } from '../src/core/codegen';

// templates.ts uses import.meta.glob (vite) — re-declare the outlines here through the same parser
import fs from 'node:fs';
const src = fs.readFileSync('src/features/projects/templates.ts', 'utf8').split('IDEA_TEMPLATES')[0];
const outlines = [...src.matchAll(/id: '(\w+)'[^`]*`([^`]*)`/g)].map((m) => ({ id: m[1], outline: m[2] }));
const EXPECT: Record<string, string> = {
  calc: '9 18', fizzbuzz: 'FizzBuzz', grades: '95 A', bank: 'Balance: 100.0', bubble: '[1, 2, 5, 7, 9]', binsearch: '3', temp: '100 212.0',
};

describe('built-in map templates are complete programs', () => {
  for (const { id, outline } of outlines) {
    it(`${id}: parses into typed nodes and runs as Python`, () => {
      const lines = outline.split('\n');
      const root = fromIndentedText(lines.slice(1).map((l) => l.slice(2)).join('\n'), lines[0]);
      expect(checkMap(root).filter((i) => i.severity === 'error')).toEqual([]);
      let notes = 0; const walk = (n: typeof root) => { if (n.kind === 'note') notes++; n.children.forEach(walk); }; walk(root);
      expect(notes, 'every template line must map to a code node').toBe(0);
      const g = generate(root, { lang: 'python' });
      if (id === 'hello') return; // needs stdin
      const out = runFiles('python', g.files).out;
      expect(out).toContain(EXPECT[id]);
      const js = runFiles('javascript', generate(root, { lang: 'javascript' }).files).out;
      expect(js.length).toBeGreaterThan(0);
      if (['fizzbuzz', 'binsearch', 'bubble'].includes(id)) expect(js.replace(/\s+/g, '')).toBe(out.replace(/\s+/g, '').replace(/'/g, '"'));
    });
  }
});
