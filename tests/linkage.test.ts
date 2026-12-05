/**
 * HTML ↔ CSS ↔ JavaScript linkage: CSS reached in every way a page can load it (cache-busting links, @import,
 * nested rules), classes set by script, what the preview runs, and what the map shows of a rule.
 */
import { describe, it, expect } from 'vitest';
import { webModel, elementStyle, dynamicClasses } from '../src/core/web/model';
import { analyzeCode } from '../src/core/analyze';
import { mindmap } from '../src/core/diagrams';
import { canHoldCode, type CNode } from '../src/core/types';

type F = { path: string; content: string; lang: string };
const html = (content: string, path = 'index.html'): F => ({ path, content, lang: 'html' });
const css = (path: string, content: string): F => ({ path, content, lang: 'css' });
const styleOf = (files: F[], f: (e: { tag: string; id?: string }) => boolean) => {
  const m = webModel(files, 'index.html')!;
  const el = m.dom.all.find(f)!;
  return elementStyle(m, el).applied.filter((a) => a.status === 'applied').map((a) => `${a.decl.prop}: ${a.decl.value}`);
};

describe('every way a page loads its CSS reaches the element', () => {
  it('a link with ?v= or #hash is the file itself', () => {
    const files = [html('<html><head><link rel="stylesheet" href="css/site.css?v=3#x"></head><body><p class="a">x</p></body></html>'), css('css/site.css', '.a { color: red; }')];
    expect(styleOf(files, (e) => e.tag === 'p')).toEqual(['color: red']);
  });

  it('@import (with url(), quotes and media) brings its rules in before the sheet’s own', () => {
    const files = [
      html('<html><head><link rel="stylesheet" href="main.css"><style>@import "extra.css";</style></head><body><p class="a">x</p></body></html>'),
      css('main.css', '@import url("base.css");\n@import "print.css" print;\n.a { margin: 0; }'),
      css('base.css', '.a { color: red; padding: 1px; }'),
      css('print.css', '.a { color: black; }'),
      css('extra.css', '.a { padding: 2px; }'),
    ];
    const m = webModel(files, 'index.html')!;
    const rules = m.css.rules.filter((r) => r.selector === '.a').map((r) => `${r.source.path}${r.media ? ' ' + r.media : ''}`);
    expect(rules).toEqual(['base.css', 'print.css print', 'main.css', 'extra.css']);
    expect(styleOf(files, (e) => e.tag === 'p')).toEqual(expect.arrayContaining(['color: red', 'margin: 0', 'padding: 2px']));
  });

  it('an @import loop does not hang', () => {
    const files = [html('<html><head><link rel="stylesheet" href="a.css"></head><body><p class="a">x</p></body></html>'), css('a.css', '@import "b.css";\n.a{color:red}'), css('b.css', '@import "a.css";\n.a{margin:0}')];
    expect(styleOf(files, (e) => e.tag === 'p').sort()).toEqual(['color: red', 'margin: 0']);
  });

  it('nested CSS: & and descendant rules, @media inside a rule; the parent keeps only its own properties', () => {
    const files = [html('<html><head><style>.card { padding: 4px; &.big { padding: 8px; } .t { color: red; } @media (min-width: 1px) { margin: 0; } }</style></head><body><div class="card big"><p class="t">x</p></div></body></html>')];
    const m = webModel(files, 'index.html')!;
    const sels = m.css.rules.map((r) => `${r.selector}${r.media ? ' ' + r.media : ''}${r.nested ? ' (nested)' : ''}`);
    expect(sels).toEqual(['.card', '.card.big (nested)', '.card .t (nested)', '.card @media (min-width: 1px) (nested)']);
    expect(m.css.rules[0].decls.map((d) => d.prop)).toEqual(['padding']);
    expect(styleOf(files, (e) => e.tag === 'p')).toEqual(['color: red']);
  });
});

describe('classes set by script', () => {
  it('setAttribute("class", …) and className = … count as classes the element can have', () => {
    const JS = 'document.querySelector("#a").setAttribute("class", "on big");\nconst b = document.getElementById("b");\nb.className = "off";\n';
    const files = [html('<html><body><p id="a">x</p><p id="b">y</p><script src="app.js"></script></body></html>'), { path: 'app.js', content: JS, lang: 'javascript' }];
    const m = webModel(files, 'index.html')!;
    expect(m.js.classChanges.map((c) => `${c.op}:${c.classes.join(' ')}`)).toEqual(['set:on big', 'set:off']);
    const cls = (id: string) => dynamicClasses(m, m.dom.all.find((e) => e.id === id)!).map((x) => x.cls).sort();
    expect(cls('a')).toEqual(['big', 'on']);
    expect(cls('b')).toEqual(['off']);
  });
});

describe('preview', () => {
  it('inlines @import, keeps <link media>, and keeps defer / module order', async () => {
    const { buildPreview } = await import('../src/features/preview/preview');
    const page = { path: 'index.html', lang: 'html', content: '<html><head><link rel="stylesheet" href="s.css?v=2" media="print"><script defer src="a.js"></script><script type="module" src="m.js"></script></head><body></body></html>' };
    const files = [page, css('s.css', '@import "t.css" screen;\np{}'), css('t.css', 'h1{color:red}'), { path: 'a.js', lang: 'javascript', content: 'run()' }, { path: 'm.js', lang: 'javascript', content: 'mod()' }];
    const { html: out } = buildPreview(files, page);
    expect(out).toMatch(/<style media="print">/);
    expect(out).toContain('@media screen {\nh1{color:red}\n}');
    expect(out).not.toContain('@import');
    expect(out).toMatch(/<script defer src="data:text\/javascript;charset=utf-8,run\(\)"><\/script>/);
    expect(out).toMatch(/<script type="module">\nmod\(\)\n<\/script>/);
  });
});

describe('what the map shows of a rule', () => {
  it('a rule’s declarations show with the logic level (3), not only at full detail', async () => {
    const a = await analyzeCode('.btn {\n  color: red;\n  border: 0;\n}\n', 'css', 'style.css');
    const labels = (lv: number) => mindmap(a.root, lv, new Set()).nodes.map((n) => n.label);
    expect(labels(3)).toEqual(expect.arrayContaining(['.btn', 'color: red;', 'border: 0;']));
    expect(labels(2)).not.toContain('color: red;');
  });

  it('a page view’s CSS / JavaScript group can hold new code (it goes to the CSS home)', () => {
    const g = (id: string, target?: string) => ({ id, kind: 'group', name: 'CSS', children: [], props: { virtual: true, target } }) as unknown as CNode;
    expect(canHoldCode(g('index.html::view:css'))).toBe(true);
    expect(canHoldCode(g('index.html::view:js'))).toBe(true);
    expect(canHoldCode(g('index.html::view:html'))).toBe(false);
    expect(canHoldCode(g('index.html::view:x', 'real-id'))).toBe(true);
  });
});
