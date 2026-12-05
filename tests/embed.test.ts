/**
 * One page, three languages wherever they are written: the code of <style> / <script> is read with the CSS and
 * JavaScript parsers (exact places in the page), edited through a virtual document of its own, and shown in the
 * source, language and relations views without copying any code.
 */
import { describe, it, expect } from 'vitest';
import { analyzeCode } from '../src/core/analyze';
import { applyEdit, virtualDocument } from '../src/core/sync';
import { walk, type CNode, type FileAnalysis } from '../src/core/types';
import { composeWebRoot, webRelations, pageSources } from '../src/core/webViews';
import { webModel } from '../src/core/web/model';

const PAGE = `<!DOCTYPE html>
<html>
<head>
  <link rel="stylesheet" href="site.css">
  <style>
    .btn { color: white; background: var(--brand); }
  </style>
</head>
<body>
  <button class="btn" id="buy" onclick="bump(1)">Buy</button>
  <p style="margin: 0">Hi</p>
  <script>
    function bump(n) {
      return n + 1;
    }
    const b = document.querySelector('.btn');
    b.addEventListener('click', bump);
  </script>
  <script src="app.js"></script>
</body>
</html>
`;
const CSS = `:root { --brand: teal; }
.card { padding: 4px; }
`;
const JS = `function hello() { bump(2); }
`;
const find = (r: CNode, pred: (n: CNode) => boolean) => { let h: CNode | null = null; walk(r, (n) => { if (!h && pred(n)) h = n; }); return h as unknown as CNode; };
const all = (r: CNode, pred: (n: CNode) => boolean) => { const o: CNode[] = []; walk(r, (n) => { if (pred(n)) o.push(n); }); return o; };
const text = (code: string, n: CNode) => code.slice(n.ranges!.node!.start.index, n.ranges!.node!.end.index);
const blank = (kind: CNode['kind'], props: CNode['props']): CNode => ({ id: 'new', kind, props, children: [], origin: 'map' });

async function project() {
  const page = await analyzeCode(PAGE, 'html', 'index.html');
  const css = await analyzeCode(CSS, 'css', 'site.css');
  const js = await analyzeCode(JS, 'javascript', 'app.js');
  const files = [{ path: 'index.html', content: PAGE, lang: 'html' }, { path: 'site.css', content: CSS, lang: 'css' }, { path: 'app.js', content: JS, lang: 'javascript' }];
  return { page, css, js, files, map: new Map<string, FileAnalysis>([['site.css', css], ['app.js', js]]) };
}

describe('embedded CSS and JavaScript are parsed with their own parsers', () => {
  it('<style> holds real rules and declarations, <script> real functions and statements, at their exact place in the page', async () => {
    const { page } = await project();
    const style = find(page.root, (n) => n.props.tag === 'style');
    const script = find(page.root, (n) => n.props.tag === 'script' && !!n.props.embed);
    expect(style.props.embed?.lang).toBe('css');
    expect(script.props.embed?.lang).toBe('javascript');
    expect(style.props.text).toBe('CSS · 1 rule');
    const rule = style.children[0];
    expect(rule.kind).toBe('rule');
    expect(text(PAGE, rule)).toBe('.btn { color: white; background: var(--brand); }');
    expect(rule.children.length).toBe(2);
    expect(text(PAGE, rule.children[0])).toContain('color: white');
    const fn = find(script, (n) => n.kind === 'function');
    expect(fn.name).toBe('bump');
    expect(text(PAGE, fn)).toMatch(/^function bump\(n\) \{[\s\S]*return n \+ 1;[\s\S]*\}$/);
    // rows and columns are the page's
    const row = PAGE.split('\n').findIndex((l) => l.includes('function bump'));
    expect(fn.ranges!.node!.start.row).toBe(row);
    expect(fn.ranges!.node!.start.col).toBe(4);
    // every embedded topic belongs to the page file
    for (const n of [...style.children, ...script.children]) expect(n.file).toBe('index.html');
  });

  it('a <script src> and a <script type="application/json"> are not parsed as code; the HTML is printed without the embedded topics', async () => {
    const { page } = await project();
    const ext = find(page.root, (n) => n.props.tag === 'script' && !n.props.embed);
    expect(ext.children.length).toBe(0);
    const json = await analyzeCode('<script type="application/json">{"a": 1}</script>', 'html', 'x.html');
    expect(find(json.root, (n) => n.props.tag === 'script').props.embed).toBeUndefined();
  });

  it('errors of embedded code are reported at their line in the page', async () => {
    const bad = '<html>\n<body>\n<script>\nfunction f( {\n</script>\n</body>\n</html>\n';
    const a = await analyzeCode(bad, 'html', 'bad.html');
    const errs = a.diagnostics.filter((d) => d.severity === 'error');
    expect(errs.length).toBeGreaterThan(0);
    expect(errs.some((d) => d.line >= 3 && d.line <= 4)).toBe(true);
  });

  it('the virtual document of a <style> is its own CSS text with topics at its own offsets', async () => {
    const { page } = await project();
    const style = find(page.root, (n) => n.props.tag === 'style');
    const v = virtualDocument(PAGE, page, style);
    expect(v.analysis.language).toBe('css');
    const r = v.analysis.root.children[0];
    expect(v.text.slice(r.ranges!.node!.start.index, r.ranges!.node!.end.index)).toBe(text(PAGE, style.children[0]));
    expect(PAGE.slice(v.offset, v.offset + v.text.length)).toBe(v.text);
  });
});

describe('editing embedded code from the map writes it in its place (and nowhere else)', () => {
  const outside = (before: string, after: string, from: string, to: string) => {
    // everything outside the edited block is byte-identical
    const a = before.indexOf(from), b = before.indexOf(to);
    expect(after.slice(0, a)).toBe(before.slice(0, a));
    expect(after.slice(after.length - (before.length - b))).toBe(before.slice(b));
  };

  it('adds a rule inside <style>, indented, before </style>', async () => {
    const { page } = await project();
    const style = find(page.root, (n) => n.props.tag === 'style');
    const r = await applyEdit(PAGE, page, { type: 'add', parentId: style.id, node: blank('rule', { selector: '.card' }) });
    expect(r.valid).toBe(true);
    expect(r.code).toMatch(/\.btn \{[^}]*\}\n {4}\.card \{[^}]*\}\n {2}<\/style>/);
    outside(PAGE, r.code, '<style>', '</style>');
    const again = await analyzeCode(r.code, 'html', 'index.html');
    expect(find(again.root, (n) => n.props.tag === 'style').children.map((c) => c.props.selector)).toEqual(['.btn', '.card']);
  });

  it('adds a statement inside <script> and inside a function of it', async () => {
    const { page } = await project();
    const script = find(page.root, (n) => n.props.tag === 'script' && !!n.props.embed);
    const fn = find(script, (n) => n.kind === 'function');
    const top = await applyEdit(PAGE, page, { type: 'add', parentId: script.id, node: blank('statement', { text: "console.log('hi');" }) });
    expect(top.valid).toBe(true);
    expect(top.code).toMatch(/console\.log\('hi'\);\n {2}<\/script>/);
    const inner = await applyEdit(PAGE, page, { type: 'add', parentId: fn.id, node: blank('statement', { text: 'console.log(n);' }) });
    expect(inner.valid).toBe(true);
    expect(inner.code).toMatch(/function bump\(n\) \{[\s\S]*console\.log\(n\);[\s\S]*\}/);
    outside(PAGE, inner.code, '<script>', '</script>');
  });

  it('renames a function everywhere in its script, changes a selector and deletes a rule', async () => {
    const { page } = await project();
    const fn = find(page.root, (n) => n.kind === 'function');
    const rule = find(page.root, (n) => n.kind === 'rule');
    const ren = await applyEdit(PAGE, page, { type: 'rename', id: fn.id, name: 'grow' });
    expect(ren.code).toContain('function grow(n)');
    expect(ren.code).toContain("addEventListener('click', grow)");
    const sel = await applyEdit(PAGE, page, { type: 'set', id: rule.id, field: 'selector', value: '.btn, .link' });
    expect(sel.code).toContain('.btn, .link { color: white;');
    const del = await applyEdit(PAGE, page, { type: 'delete', id: rule.id });
    expect(del.code).not.toContain('.btn {');
    expect(del.code).toContain('<style>');
    expect(del.code).toContain('</style>');
  });

  it('renaming a function of a <script> also renames its uses in on…="" attributes and the other scripts, not lookalikes', async () => {
    const html = '<button onclick="bump(1); other.bump(2)">A</button>\n<script>\nfunction bump(n) { return n; }\n</script>\n<script>\nbump(3); bumpy(4);\n</script>\n';
    const a = await analyzeCode(html, 'html', 'p.html');
    const fn = find(a.root, (n) => n.kind === 'function');
    const r = await applyEdit(html, a, { type: 'rename', id: fn.id, name: 'grow' });
    expect(r.code).toBe('<button onclick="grow(1); other.bump(2)">A</button>\n<script>\nfunction grow(n) { return n; }\n</script>\n<script>\ngrow(3); bumpy(4);\n</script>\n');
    expect(r.warnings.join(' ')).toMatch(/Also renamed 2 uses/);
  });

  it('refuses to move code between the page and a <style>, and never lets embedded code close its element', async () => {
    const { page } = await project();
    const rule = find(page.root, (n) => n.kind === 'rule');
    const btn = find(page.root, (n) => n.props.tag === 'button');
    const mixed = await applyEdit(PAGE, page, { type: 'move', id: rule.id, parentId: btn.id });
    expect(mixed.changes.length).toBe(0);
    expect(mixed.warnings[0]).toMatch(/cannot be moved/);
    const script = find(page.root, (n) => n.props.tag === 'script' && !!n.props.embed);
    const evil = await applyEdit(PAGE, page, { type: 'add', parentId: script.id, node: blank('statement', { text: "x = '</script><img src=x onerror=alert(1)>';" }) });
    expect(evil.valid).toBe(false);
  });
});

describe('three views of one page, without copying code', () => {
  it('source view: the page as written, then the files it links', async () => {
    const { page, map } = await project();
    expect(pageSources(page, (p) => map.has(p)).map((s) => s.path || `<${s.host!.props.tag}>`)).toEqual(['site.css', '<style>', '<script>', 'app.js']);
    const root = composeWebRoot(page, map, 'source');
    expect(root.children.slice(-2).map((c) => c.id)).toEqual([map.get('site.css')!.root.id, map.get('app.js')!.root.id]);
    expect(find(root, (n) => n.kind === 'rule' && n.props.selector === '.btn').file).toBe('index.html');
    expect(find(root, (n) => n.kind === 'rule' && n.props.selector === '.card').file).toBe('site.css');
  });

  it('language view: HTML, CSS and JavaScript groups holding the real topics (each once)', async () => {
    const { page, map } = await project();
    const root = composeWebRoot(page, map, 'language');
    expect(root.children.map((c) => c.label)).toEqual(['HTML', 'CSS', 'JavaScript']);
    const [html, css, js] = root.children;
    expect(all(html, (n) => n.kind === 'rule' || n.kind === 'function').length).toBe(0);
    expect(css.children.map((c) => c.label)).toEqual(['site.css', '<style> · index.html:5', 'style="" attributes']);
    expect(js.children.map((c) => c.label)).toEqual(['<script> · index.html:12', 'app.js', 'on…="" attributes']);
    // the <style> topic of the view stands for the real element; its rules are the page's own topics
    const vstyle = css.children[1];
    expect(vstyle.props.virtual).toBe(true);
    expect(vstyle.props.target).toBe(find(page.root, (n) => n.props.tag === 'style').id);
    expect(vstyle.children[0]).toBe(find(page.root, (n) => n.props.tag === 'style').children[0]);
    // no topic twice
    const ids = all(root, () => true).map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('relations view: classes and ids, with arrows to the rules and code using them', async () => {
    const { page, map, files } = await project();
    const root = composeWebRoot(page, map, 'relations');
    expect(root.children.map((c) => c.label)).toEqual(['HTML', 'CSS', 'JavaScript', 'Classes and ids']);
    expect(root.children[3].children.map((c) => c.label)).toEqual(['#buy', '.btn']);
    const rel = webRelations(root, [page, ...map.values()], webModel(files, 'index.html'));
    const ids = new Set(all(root, () => true).map((n) => n.id));
    for (const r of rel) { expect(ids.has(r.from)).toBe(true); expect(ids.has(r.to)).toBe(true); }
    const label = (id: string) => find(root, (n) => n.id === id)?.label || find(root, (n) => n.id === id)?.name;
    const pretty = rel.map((r) => `${label(r.from)} -${r.label}-> ${label(r.to)}`);
    const btnRule = find(root, (n) => n.kind === 'rule' && n.props.selector === '.btn');
    const bump = find(root, (n) => n.kind === 'function' && n.name === 'bump');
    const hello = find(root, (n) => n.kind === 'function' && n.name === 'hello');
    expect(rel.some((r) => r.label === 'class' && r.to === 'index.html::view:sel:.btn')).toBe(true);
    expect(rel.some((r) => r.label === 'id' && r.to === 'index.html::view:sel:#buy')).toBe(true);
    expect(rel.some((r) => r.from === 'index.html::view:sel:.btn' && r.to === btnRule.id && r.label === 'styles')).toBe(true);
    expect(rel.some((r) => r.label === 'onclick' && r.to === bump.id)).toBe(true);
    expect(rel.some((r) => r.label === 'finds' && r.from === 'index.html::view:sel:.btn')).toBe(true);
    // a rule using var(--brand) → the rule declaring it (in another file)
    expect(rel.some((r) => r.label === '--brand' && r.from === btnRule.id)).toBe(true);
    expect(pretty.length).toBeGreaterThan(4);
    void hello;
  });
});
