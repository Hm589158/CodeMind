import { describe, it, expect } from 'vitest';
import { analyzeCode } from '../src/core/analyze';
import { applyEdit } from '../src/core/sync';
import { addOptions, htmlPicks, cssPicks, type Place } from '../src/core/addOptions';
import { nodeFromLabel } from '../src/core/formats';
import { blankNode } from '../src/core/blank';
import { walk, findParent, type CNode } from '../src/core/types';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';

/** The languages' own parsers where they are at hand (tree-sitter forgives Python indentation). */
function realSyntaxError(lang: string, code: string): string {
  if (lang === 'python') {
    const r = spawnSync('python3', ['-c', 'import ast,sys; ast.parse(sys.stdin.read())'], { input: code, encoding: 'utf8' });
    return r.status === 0 || r.error ? '' : r.stderr.trim().split('\n').pop() || 'error';
  }
  if (lang === 'javascript') { try { new vm.Script(code); return ''; } catch (e) { return String(e); } }
  return '';
}

/** One sample per language with every kind of place: the file, a class, a function, a loop, an if, a try, a switch. */
const SAMPLES: Record<string, [string, string]> = {
  python: ['main.py', `class Shop:\n    def total(self, x):\n        for i in range(3):\n            x += i\n        if x > 0:\n            x = 1\n        try:\n            x = 2\n        except Exception as e:\n            x = 3\n        return x\n\nprint(Shop().total(1))\n`],
  javascript: ['app.js', `class Shop {\n  total(x) {\n    for (let i = 0; i < 3; i++) {\n      x += i;\n    }\n    if (x > 0) {\n      x = 1;\n    }\n    try {\n      x = 2;\n    } catch (e) {\n      x = 3;\n    }\n    switch (x) {\n      case 1:\n        x = 4;\n        break;\n    }\n    return x;\n  }\n}\nconsole.log(new Shop().total(1));\n`],
  java: ['Main.java', `public class Main {\n    static int total(int x) {\n        for (int i = 0; i < 3; i++) {\n            x += i;\n        }\n        if (x > 0) {\n            x = 1;\n        }\n        try {\n            x = 2;\n        } catch (Exception e) {\n            x = 3;\n        }\n        switch (x) {\n            case 1:\n                x = 4;\n                break;\n        }\n        return x;\n    }\n\n    public static void main(String[] args) {\n        System.out.println(total(1));\n    }\n}\n`],
  kotlin: ['Main.kt', `class Shop {\n    fun total(y: Int): Int {\n        var x = y\n        for (i in 0 until 3) {\n            x += i\n        }\n        if (x > 0) {\n            x = 1\n        }\n        try {\n            x = 2\n        } catch (e: Exception) {\n            x = 3\n        }\n        return x\n    }\n}\n\nfun main() {\n    println(Shop().total(1))\n}\n`],
  csharp: ['Program.cs', `using System;\n\nclass Program\n{\n    static int Total(int x)\n    {\n        for (int i = 0; i < 3; i++)\n        {\n            x += i;\n        }\n        if (x > 0)\n        {\n            x = 1;\n        }\n        try\n        {\n            x = 2;\n        }\n        catch (Exception e)\n        {\n            x = 3;\n        }\n        switch (x)\n        {\n            case 1:\n                x = 4;\n                break;\n        }\n        return x;\n    }\n\n    static void Main()\n    {\n        Console.WriteLine(Total(1));\n    }\n}\n`],
  cpp: ['main.cpp', `#include <iostream>\n\nclass Shop {\npublic:\n    int total(int x) {\n        for (int i = 0; i < 3; i++) {\n            x += i;\n        }\n        if (x > 0) {\n            x = 1;\n        }\n        try {\n            x = 2;\n        } catch (...) {\n            x = 3;\n        }\n        switch (x) {\n            case 1:\n                x = 4;\n                break;\n        }\n        return x;\n    }\n};\n\nint main() {\n    std::cout << Shop().total(1) << std::endl;\n    return 0;\n}\n`],
};

export function placeOf(root: CNode, container: CNode): Place {
  const chain: string[] = [];
  for (let c: CNode | null = container; c; c = findParent(root, c.id)) chain.push(c.kind);
  return { container: container.kind, chain, siblings: container.children.map((k) => k.kind) };
}

const CONTAINERS = ['file', 'program', 'module', 'class', 'function', 'method', 'for', 'if', 'try', 'switch'];

describe('the add panel offers only what can be added there', () => {
  for (const [lang, [path, code]] of Object.entries(SAMPLES)) {
    it(`${lang}: every option gives valid code`, async () => {
      const a = await analyzeCode(code, lang, path);
      const seen = new Set<string>();
      const bad: string[] = [];
      const places: CNode[] = [];
      walk(a.root, (n) => { if (CONTAINERS.includes(n.kind) && !n.props.inline && !seen.has(n.kind)) { seen.add(n.kind); places.push(n); } });
      for (const c of places) {
        for (const kind of addOptions(lang, placeOf(a.root, c))) {
          const r = await applyEdit(code, a, { type: 'add', parentId: c.id, node: blankNode(kind) });
          const err = r.changes.length ? realSyntaxError(lang, r.code) : '';
          if (!r.valid || !r.changes.length || err) bad.push(`${kind} in ${c.kind}${r.changes.length ? '' : ' (no change)'}: ${r.warnings.join(' ')} ${err}`);
          // also right after a statement of that block (adding "beside" a topic)
          const stmt = c.children.find((k) => !k.props.inline && !['elif', 'else', 'catch', 'finally', 'case', 'comment'].includes(k.kind) && k.ranges?.node);
          if (stmt && !['elif', 'else', 'catch', 'finally', 'case'].includes(kind)) {
            const r2 = await applyEdit(code, a, { type: 'add', parentId: c.id, node: blankNode(kind), after: stmt.id });
            const err2 = r2.changes.length ? realSyntaxError(lang, r2.code) : '';
            if (!r2.valid || !r2.changes.length || err2) bad.push(`${kind} after a ${stmt.kind} in ${c.kind}: ${r2.warnings.join(' ')} ${err2}`);
          }
        }
      }
      expect(bad).toEqual([]);
      expect(seen.size).toBeGreaterThanOrEqual(5);
    });
  }
  it('html and css: every pick fits where it is offered', async () => {
    const html = `<!DOCTYPE html>\n<html lang="en">\n<head>\n  <title>Shop</title>\n</head>\n<body>\n  <ul>\n    <li>Tea</li>\n  </ul>\n  <form>\n    <p>Hi</p>\n  </form>\n  <table>\n    <tr>\n      <td>1</td>\n    </tr>\n  </table>\n</body>\n</html>\n`;
    const css = `body {\n  color: #111;\n}\n`;
    const bad: string[] = [];
    for (const [lang, path, code] of [['html', 'index.html', html], ['css', 'style.css', css]] as const) {
      const a = await analyzeCode(code, lang, path);
      const hosts: CNode[] = [a.root];
      walk(a.root, (n) => { if (n.kind === 'element' && ['head', 'body', 'ul', 'form', 'p', 'tr', 'table'].includes(n.props.tag || '') || n.kind === 'rule') hosts.push(n); });
      const tags = new Set<string>();
      for (const h of hosts) {
        tags.add(h.props.tag || h.kind);
        const place = { ...placeOf(a.root, h), tag: h.props.tag, childTags: h.children.map((k) => k.props.tag || '') };
        for (const [, en, snip] of lang === 'html' ? htmlPicks(place) : cssPicks(place)) {
          const nd = nodeFromLabel(snip);
          const r = await applyEdit(code, a, { type: 'add', parentId: h.id, node: blankNode(nd.kind, { name: nd.name, props: nd.props, children: nd.children }) });
          if (!r.valid || !r.changes.length) bad.push(`${en} in ${h.props.tag || h.kind}: ${r.warnings.join(' ')}`);
        }
      }
      expect(tags.size).toBeGreaterThanOrEqual(lang === 'html' ? 7 : 2);
    }
    expect(htmlPicks({ container: 'element', chain: [], siblings: [], tag: 'ul' }).map((p) => p[1])).toEqual(['List item']);
    expect(cssPicks({ container: 'file', chain: ['file'], siblings: [] }).every((p) => !p[2].includes(':') || p[2].includes(':hover'))).toBe(true);
    expect(bad).toEqual([]);
  });
  it('statements that cannot go there are not offered', () => {
    const fileLevel = { container: 'file', chain: ['file'], siblings: [] };
    expect(addOptions('java', fileLevel)).not.toContain('if');
    expect(addOptions('python', { container: 'class', chain: ['class', 'file'], siblings: [] })).toEqual(['method', 'field', 'comment']);
    expect(addOptions('python', { container: 'function', chain: ['function', 'file'], siblings: [] })).not.toContain('switch');
    expect(addOptions('javascript', { container: 'function', chain: ['function', 'file'], siblings: [] })).not.toContain('break');
    expect(addOptions('javascript', { container: 'for', chain: ['for', 'function', 'file'], siblings: [] })).toContain('break');
    expect(addOptions('javascript', { container: 'if', chain: ['if', 'file'], siblings: ['else'] })).not.toContain('else');
    expect(addOptions('cpp', { container: 'switch', chain: ['switch', 'function'], siblings: [] })).toEqual(['case', 'comment']);
  });
});
