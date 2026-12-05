/**
 * CSS written in several places, seen as one (every rule of a selector and the value each property ends up
 * with) and gathered into one place only when the page stays exactly the same.
 */
import { describe, it, expect } from 'vitest';
import { webModel, elementStyle } from '../src/core/web/model';
import { gatherCss, selectorView, normSelector, blocksOf } from '../src/core/web/gather';
import { styleSignature } from '../src/core/web/css';

type F = { path: string; content: string; lang: string };
const html = (content: string, path = 'index.html'): F => ({ path, content, lang: 'html' });
const css = (path: string, content: string): F => ({ path, content, lang: 'css' });
const apply = (files: F[], edits: { path: string; content: string }[]) => {
  const out = files.map((f) => { const e = edits.find((x) => x.path === f.path); return e ? { ...f, content: e.content } : f; });
  for (const e of edits) if (!files.some((f) => f.path === e.path)) out.push(css(e.path, e.content));
  return out;
};
const looks = (files: F[], page = 'index.html') => { const m = webModel(files, page)!; return m.dom.all.filter((e) => !/^(style|link|script|head|meta|title)$/.test(e.tag)).map((e) => styleSignature(e, m.dom, m.css)).join('\n'); };

const PAGE = `<!DOCTYPE html>
<html>
<head>
  <link rel="stylesheet" href="style.css">
  <style>
    /* buttons */
    .btn { color: white; }
    .card { padding: 4px; }
  </style>
</head>
<body>
  <div class="card"><button class="btn">Buy</button></div>
  <p style="margin: 0; color: gray">Hi</p>
</body>
</html>
`;
const STYLE = `.btn {
  border: 0;
}
`;

describe('one selector, wherever it is written', () => {
  it('normalizes selectors (spaces, combinators, list order)', () => {
    expect(normSelector('.a  >  .b,  .c')).toBe(normSelector('.c,.a>.b'));
    expect(normSelector(':is(.a, .b) .c')).toBe(':is(.a, .b) .c');
  });

  it('lists every rule of a selector and the value each property ends up with, from files, <style> and nesting', () => {
    const files = [html(PAGE.replace('.card { padding: 4px; }', '.card { padding: 4px; .btn { color: black; } }')), css('style.css', '.btn { border: 0; color: red; }\n@media (max-width: 600px) { .btn { color: blue } }\n')];
    const m = webModel(files, 'index.html')!;
    const v = selectorView(m, '.btn');
    expect(v.rules.map((r) => `${r.source.kind}:${r.media || ''}`)).toEqual(['external:', 'external:@media (max-width: 600px)', 'internal:']);
    const color = v.result.find((x) => x.prop === 'color')!;
    expect(color.value).toBe('white');
    expect(color.rule.source.kind).toBe('internal');
    expect(color.overridden.map((x) => x.decl.value)).toEqual(['red']);
    expect(v.result.find((x) => x.prop === 'border')!.rule.source.path).toBe('style.css');
    expect(v.conditional).toEqual([{ when: '@media (max-width: 600px)', result: [expect.objectContaining({ prop: 'color', value: 'blue' })] }]);
    // the nested rule is its own selector
    expect(selectorView(m, '.card .btn').rules.length).toBe(1);
  });

  it('reads the top-level blocks of a stylesheet with the comment above them', () => {
    const t = '/* a */\n.a { x: 1; }\n\n/* lone */\n\n@media print { .b { y: 2 } }\n@import "x.css";\n';
    expect(blocksOf('s.css', t, 0, t.length).map((b) => [b.kind, b.prelude, b.text.startsWith('/*')])).toEqual([
      ['rule', '.a', true], ['at', '@media print', false], ['import', '@import "x.css"', false],
    ]);
  });
});

describe('gathering CSS into one place', () => {
  it('into the linked stylesheet: same selectors merged, other rules moved with their comment, the empty <style> removed — the page looks the same', () => {
    const files = [html(PAGE), css('style.css', STYLE)];
    const r = gatherCss(files, 'index.html', { target: { kind: 'external', path: 'style.css' } });
    expect(r.error).toBeUndefined();
    expect(r.kept).toEqual([]);
    expect(r.moved.map((x) => `${x.label}:${x.how}`)).toEqual(['/* buttons */ .btn:merged'.replace('/* buttons */ ', ''), '.card:moved']);
    const after = apply(files, r.edits);
    expect(after.find((f) => f.path === 'style.css')!.content).toBe('/* buttons */\n.btn {\n  border: 0;\n  color: white;\n}\n\n.card { padding: 4px; }\n');
    const page = after.find((f) => f.path === 'index.html')!.content;
    expect(page).not.toContain('<style>');
    expect(page).toContain('<link rel="stylesheet" href="style.css">\n</head>');
    expect(page).toContain('style="margin: 0; color: gray"'); // inline only when asked
    expect(looks(after)).toBe(looks(files));
  });

  it('style="" too: it becomes an #id rule (the element gets an id) when nothing else would win over it', () => {
    const files = [html(PAGE), css('style.css', STYLE)];
    const r = gatherCss(files, 'index.html', { target: { kind: 'external', path: 'style.css' }, inline: true });
    const after = apply(files, r.edits);
    const page = after.find((f) => f.path === 'index.html')!.content;
    expect(page).toMatch(/<p id="hi">Hi<\/p>/);
    expect(after.find((f) => f.path === 'style.css')!.content).toContain('#hi {\n  margin: 0;\n  color: gray;\n}');
    expect(looks(after)).toBe(looks(files));
  });

  it('keeps in place what would change the page: a rule that would land before a stronger one, an inline style a selector beats', () => {
    const page = `<html><head>
<style>
.btn { color: white; }
</style>
<link rel="stylesheet" href="style.css">
<style>
#w .t { color: green; }
</style>
</head><body><div id="w"><p class="t" style="color: blue">x</p><button class="btn">b</button></div></body></html>`;
    const files = [html(page), css('style.css', '.btn { color: red; }\n')];
    // today red wins (style.css comes after the first <style>); in style.css, white would come after red and win
    const before = elementStyle(webModel(files, 'index.html')!, webModel(files, 'index.html')!.dom.all.find((e) => e.tag === 'button')!).applied.find((a) => a.status === 'applied' && a.decl.prop === 'color')!;
    expect(before.decl.value).toBe('red');
    const r = gatherCss(files, 'index.html', { target: { kind: 'external', path: 'style.css' }, inline: true });
    expect(r.kept.map((k) => k.label).sort()).toEqual(['.btn', 'style="" of <p>']);
    expect(r.kept.find((k) => k.label === '.btn')!.why).toMatch(/look different/);
    expect(r.kept.find((k) => k.label.startsWith('style'))!.why).toMatch(/stronger/);
    // the rest moved, and the page looks the same
    expect(r.moved.map((m) => m.label)).toEqual(['#w .t']);
    const after = apply(files, r.edits);
    expect(looks(after)).toBe(looks(files));
    expect(after[0].content).toContain('.btn { color: white; }');
  });

  it('does not move CSS into a stylesheet other pages use when it would change them', () => {
    const files = [html(PAGE), html('<html><head><link rel="stylesheet" href="style.css"></head><body><div class="card">x</div></body></html>', 'about.html'), css('style.css', STYLE)];
    const r = gatherCss(files, 'index.html', { target: { kind: 'external', path: 'style.css' } });
    // .card would start styling about.html too
    expect(r.kept.map((k) => k.label)).toEqual(['.card']);
    const after = apply(files, r.edits);
    expect(looks(after, 'about.html')).toBe(looks(files, 'about.html'));
    expect(looks(after)).toBe(looks(files));
  });

  it('into the page: the linked files and style="" are gathered in its first <style>', () => {
    const files = [html(PAGE), css('style.css', STYLE)];
    const r = gatherCss(files, 'index.html', { target: { kind: 'internal' }, external: true, inline: true });
    expect(r.kept).toEqual([]);
    const after = apply(files, r.edits);
    expect(after.find((f) => f.path === 'style.css')!.content.trim()).toBe('');
    expect(after[0].content).toMatch(/\.btn \{ color: white; border: 0; \}/);
    expect(looks(after)).toBe(looks(files));
  });

  it('one selector into one rule: its rules in other places are merged into the chosen one', () => {
    const page = PAGE.replace('.card { padding: 4px; }', '.card { padding: 4px; }\n    .btn { cursor: pointer; }');
    const files = [html(page), css('style.css', STYLE)];
    const m = webModel(files, 'index.html')!;
    const target = m.css.rules.find((r) => r.selector === '.btn' && r.source.kind === 'internal')!;
    const r = gatherCss(files, 'index.html', { target: { kind: 'rule', rule: target }, external: true });
    expect(r.moved.map((x) => `${x.path}:${x.how}`)).toEqual(['index.html:merged', 'style.css:merged']);
    const after = apply(files, r.edits);
    expect(after[0].content).toContain('.btn { color: white; cursor: pointer; border: 0; }');
    expect(after[0].content.match(/\.btn \{/g)!.length).toBe(1);
    expect(after.find((f) => f.path === 'style.css')!.content.trim()).toBe('');
    expect(looks(after)).toBe(looks(files));
  });

  it('a new stylesheet is created and linked', () => {
    const files = [html(PAGE)];
    const r = gatherCss(files, 'index.html', { target: { kind: 'external', path: 'css/site.css' } });
    const after = apply(files, r.edits);
    expect(after.find((f) => f.path === 'css/site.css')!.content).toContain('.card { padding: 4px; }');
    expect(after[0].content).toContain('<link rel="stylesheet" href="css/site.css">');
    expect(looks(after)).toBe(looks(files));
  });

  it('says so when there is nothing to gather', () => {
    const files = [html('<html><head><link rel="stylesheet" href="s.css"></head><body></body></html>'), css('s.css', '.a{}')];
    expect(gatherCss(files, 'index.html', { target: { kind: 'external', path: 's.css' } }).error).toMatch(/already in one place/);
  });
});
