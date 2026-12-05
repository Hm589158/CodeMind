import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { analyzeCode } from '../src/core/analyze';
import { generate, genSnippet } from '../src/core/codegen';
import { fromIndentedText, nodeFromLabel } from '../src/core/formats';
import { walk, type CNode } from '../src/core/types';
import { runFiles } from './run-lang';
import { applyEdit } from '../src/core/sync';

const tags = (r: CNode) => { const o: string[] = []; walk(r, (n) => { if (n.kind === 'element') o.push(n.props.tag + (n.props.attrs ? `[${n.props.attrs}]` : '')); }); return o; };
const rules = (r: CNode) => { const o: string[] = []; walk(r, (n) => { if (n.kind === 'rule') o.push(`${n.props.selector}{${n.children.filter((c) => c.kind === 'statement').map((c) => c.props.text).join('')}}`); }); return o; };
const valid = async (code: string, lang: string) => (await analyzeCode(code, lang, 'x')).diagnostics.filter((d) => d.severity === 'error');

describe('HTML and CSS generation', () => {
  it('HTML → map → HTML keeps every element and attribute', async () => {
    const a = await analyzeCode(fs.readFileSync('examples/code/sample.html', 'utf8'), 'html', 'index.html');
    const g = generate(a.root, { lang: 'html' });
    expect(await valid(g.main, 'html')).toEqual([]);
    expect(tags((await analyzeCode(g.main, 'html', 'out')).root)).toEqual(tags(a.root));
  });
  it('CSS → map → CSS keeps every rule, at-rule and declaration', async () => {
    const a = await analyzeCode(fs.readFileSync('examples/code/sample.css', 'utf8'), 'css', 'style.css');
    const g = generate(a.root, { lang: 'css' });
    expect(await valid(g.main, 'css')).toEqual([]);
    expect(rules((await analyzeCode(g.main, 'css', 'out')).root)).toEqual(rules(a.root));
  });
  it('an idea map becomes a valid page with sections and its stylesheet', async () => {
    const m = fromIndentedText('Goals\n  Ship v1\n  100 users\nRisks\n  Cost', 'Project plan');
    const g = generate(m, { lang: 'html' });
    expect(g.files.map((f) => f.path)).toEqual(['index.html', 'style.css']);
    expect(await valid(g.main, 'html')).toEqual([]);
    expect(g.main).toContain('<h1>Project plan</h1>');
    expect(g.main.match(/<section/g)).toHaveLength(2);
    expect(await valid(g.files[1].content, 'css')).toEqual([]);
    const css = generate(m, { lang: 'css' });
    expect(css.main).toBe(g.files[1].content);
  });
  it('a program becomes a page whose script prints the same output as the program', async () => {
    const code = fs.readFileSync('examples/code/sample.py', 'utf8');
    const a = await analyzeCode(code, 'python', 'main');
    const g = generate(a.root, { lang: 'html', sourceLang: 'python', title: 'Grades' });
    expect(await valid(g.main, 'html')).toEqual([]);
    expect(g.main).toContain('<title>Grades</title>');
    const scripts = [...g.main.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((x) => x[1]);
    const program = scripts[scripts.length - 1];
    // Python prints 91.0 where JavaScript prints 91: compare the values, not the float formatting
    const norm = (x: string) => x.replace(/(\d)\.0\b/g, '$1');
    expect(norm(runFiles('javascript', [{ path: 'main.js', content: program }]).out)).toBe(norm(runFiles('python', [{ path: 'main.py', content: code }]).out));
  });
  it('typed topics become web elements', () => {
    expect(nodeFromLabel('<button class="primary">Save</button>')).toMatchObject({ kind: 'element', props: { tag: 'button', attrs: 'class="primary"', text: 'Save' } });
    expect(nodeFromLabel('<input type="email">')).toMatchObject({ kind: 'element', props: { tag: 'input' } });
    for (const s of ['.card', '#app', 'nav a:hover', '@media (max-width: 600px)', 'header {']) expect(nodeFromLabel(s).kind, s).toBe('rule');
    expect(nodeFromLabel('color: red')).toMatchObject({ kind: 'statement', props: { text: 'color: red;' } });
    for (const s of ['Goals', 'Display: why it matters?', 'Note: buy milk']) expect(nodeFromLabel(s).kind, s).toBe('note');
    // program lines and prose are never mistaken for CSS selectors
    expect(nodeFromLabel('for i from 1 to 100').kind).toBe('for');
    expect(nodeFromLabel('return a + b').kind).toBe('return');
    for (const s of ['main', 'Header ideas', 'a b c d']) expect(nodeFromLabel(s).kind, s).not.toBe('rule');
  });
  it('a map typed with web topics generates HTML and CSS', async () => {
    const root: CNode = { id: 'r', kind: 'program', name: 'Landing', props: {}, children: [
      nodeFromLabel('<header>'), nodeFromLabel('<button class="primary">Start</button>'),
      { ...nodeFromLabel('.primary'), children: [nodeFromLabel('color: white'), nodeFromLabel('background: #5b5bd6')] },
    ], origin: 'map' };
    const h = generate(root, { lang: 'html' });
    expect(await valid(h.main, 'html')).toEqual([]);
    expect(h.main).toContain('<button class="primary">Start</button>');
    const c = generate(root, { lang: 'css' });
    expect(c.main).toBe('.primary {\n  color: white;\n  background: #5b5bd6;\n}\n');
  });
  it('snippets for live sync', () => {
    expect(genSnippet(nodeFromLabel('<p>Hi</p>'), 'html', 0, '  ')).toBe('<p>Hi</p>');
    expect(genSnippet({ ...nodeFromLabel('.x'), children: [nodeFromLabel('margin: 0')] }, 'css', 0, '  ')).toBe('.x {\n  margin: 0;\n}');
  });
});

describe('live page preview', () => {
  it('inlines the project stylesheet and script, and never requests missing local files', async () => {
    const { buildPreview } = await import('../src/features/preview/preview');
    const page = { path: 'index.html', lang: 'html', content: '<html><head><link rel="stylesheet" href="style.css"><link rel="stylesheet" href="https://cdn.example/x.css"></head><body><h1>Hi</h1><script src="app.js"></script><script src="missing.js"></script></body></html>' };
    const files = [page, { path: 'style.css', lang: 'css', content: 'h1 { color: red; }' }, { path: 'app.js', lang: 'javascript', content: 'console.log(1)' }];
    const { html } = buildPreview(files, page);
    expect(html).toContain('<style>\nh1 { color: red; }\n</style>');
    expect(html).toContain('<script>\nconsole.log(1)\n</script>');
    expect(html).toContain('<!-- missing.js is not in the project -->');
    expect(html).toContain('https://cdn.example/x.css');
    expect(buildPreview([{ path: 'a.css', lang: 'css', content: 'p{}' }], { path: 'a.css', lang: 'css', content: 'p{}' }).note).toBe('no-html');
  });
});

describe('editing HTML and CSS from the map', () => {
  const PAGE = '<!DOCTYPE html>\n<html>\n<body>\n  <h1 class="big">Sweet Bakery</h1>\n  <section id="menu">\n    <h2>Menu</h2>\n  </section>\n</body>\n</html>\n';
  const find = (r: CNode, f: (n: CNode) => boolean) => { let x: CNode | undefined; walk(r, (n) => { if (!x && f(n)) x = n; }); return x!; };

  it('editing an element topic changes its text and keeps the tag and attributes', async () => {
    const a = await analyzeCode(PAGE, 'html', 'index.html');
    const h1 = find(a.root, (n) => n.kind === 'element' && n.props.tag === 'h1');
    const r = await applyEdit(PAGE, a, { type: 'set', id: h1.id, field: 'element', value: '<h1> Sweet Home Bakery' });
    expect(r.code).toContain('<h1 class="big">Sweet Home Bakery</h1>');
    const r2 = await applyEdit(PAGE, a, { type: 'set', id: h1.id, field: 'element', value: '<h2> Sweet Bakery' });
    expect(r2.code).toContain('<h2 class="big">Sweet Bakery</h2>');
    expect(await valid(r2.code, 'html')).toEqual([]);
  });

  it('an element holding other elements only changes its tag', async () => {
    const a = await analyzeCode(PAGE, 'html', 'index.html');
    const sec = find(a.root, (n) => n.kind === 'element' && n.props.tag === 'section');
    const r = await applyEdit(PAGE, a, { type: 'set', id: sec.id, field: 'element', value: '<article> Menu' });
    expect(r.code).toContain('<article id="menu">\n    <h2>Menu</h2>\n  </article>');
  });

  it('a new element topic under <body> is inserted as markup', async () => {
    const a = await analyzeCode(PAGE, 'html', 'index.html');
    const body = find(a.root, (n) => n.kind === 'element' && n.props.tag === 'body');
    const r = await applyEdit(PAGE, a, { type: 'add', parentId: body.id, node: nodeFromLabel('<p>Open daily</p>') });
    expect(r.code).toMatch(/<\/section>\n\s*<p>Open daily<\/p>\n<\/body>/);
  });

  it('renaming a CSS rule changes its selector only', async () => {
    const css = '.title {\n  color: red;\n}\n';
    const a = await analyzeCode(css, 'css', 'style.css');
    const rule = find(a.root, (n) => n.kind === 'rule');
    const r = await applyEdit(css, a, { type: 'set', id: rule.id, field: 'selector', value: 'h1.title' });
    expect(r.code).toBe('h1.title {\n  color: red;\n}\n');
  });
});

describe('HTML attributes on the map', () => {
  const PAGE = '<!DOCTYPE html>\n<html>\n<head>\n  <meta name="viewport" content="width=device-width">\n  <img src="a.png" alt="Logo" />\n</head>\n</html>\n';
  const find = (r: CNode, f: (n: CNode) => boolean) => { let x: CNode | undefined; walk(r, (n) => { if (!x && f(n)) x = n; }); return x!; };

  it('labels show every attribute, so no information is hidden', async () => {
    const a = await analyzeCode(PAGE, 'html', 'index.html');
    expect(find(a.root, (n) => n.props.tag === 'meta').label).toBe('<meta name="viewport" content="width=device-width">');
  });

  it('can show only the HTML tag in the map while keeping its attributes in the node', async () => {
    const { mindmap } = await import('../src/core/diagrams');
    const { root } = await analyzeCode('<p id="lead" class="intro" data-length="100">Hello</p>', 'html', 'index.html');
    const element = find(root, (n) => n.kind === 'element');
    const compact = mindmap(root, 5, new Set(), false);
    const full = mindmap(root, 5, new Set());
    expect(compact.nodes.find((n) => n.id === element.id)?.label).toBe('<p>');
    expect(full.nodes.find((n) => n.id === element.id)?.label).toBe('<p#lead.intro data-length="100"> Hello');
    expect(element.props.attrs).toContain('data-length="100"');
  });

  it('changing, adding and removing attributes rewrites only the opening tag', async () => {
    const a = await analyzeCode(PAGE, 'html', 'index.html');
    const meta = find(a.root, (n) => n.props.tag === 'meta');
    let r = await applyEdit(PAGE, a, { type: 'set', id: meta.id, field: 'attrs', value: 'name="viewport" content="width=device-width, initial-scale=1" data-x="1"' });
    expect(r.code).toContain('  <meta name="viewport" content="width=device-width, initial-scale=1" data-x="1">\n');
    const img = find(a.root, (n) => n.props.tag === 'img');
    r = await applyEdit(PAGE, a, { type: 'set', id: img.id, field: 'attrs', value: 'src="b.png"' });
    expect(r.code).toContain('<img src="b.png" />');
  });

  it('attribute lists parse and print back', async () => {
    const { parseAttrs, serializeAttrs } = await import('../src/core/htmlAttrs');
    const list = parseAttrs(`charset="utf-8" defer data-x='a b' width=10`);
    expect(list).toEqual([{ name: 'charset', value: 'utf-8' }, { name: 'defer', value: null }, { name: 'data-x', value: 'a b' }, { name: 'width', value: '10' }]);
    expect(serializeAttrs(list)).toBe('charset="utf-8" defer data-x="a b" width="10"');
  });
});

describe('HTML as an HTML developer writes it', () => {
  const find = (r: CNode, f: (n: CNode) => boolean) => { let x: CNode | undefined; walk(r, (n) => { if (!x && f(n)) x = n; }); return x!; };
  const PAGE = '<!DOCTYPE html>\n<html>\n<head>\n  <title>Bakery &amp; Caf&eacute;</title>\n  <style>\n    body { margin: 0; }\n  </style>\n</head>\n<body>\n  <!-- Site header -->\n  <h1>Fresh bread <em>every</em> morning</h1>\n  <ul class="menu"></ul>\n  <footer>&copy; 2026</footer>\n</body>\n</html>\n';

  it('nothing is lost on the map: entities, text around inline tags, comments, style content', async () => {
    const a = await analyzeCode(PAGE, 'html', 'index.html');
    const label = (tag: string) => find(a.root, (n) => n.props.tag === tag).label;
    expect(label('title')).toBe('<title> Bakery & Café');
    expect(label('h1')).toBe('<h1> Fresh bread every morning');
    expect(label('footer')).toBe('<footer> © 2026');
    // the style content is parsed as CSS: its rules are the topics under <style>, nothing is lost
    expect(label('style')).toBe('<style> CSS · 1 rule');
    expect(find(a.root, (n) => n.props.tag === 'style').children.map((c: { props: { selector?: string } }) => c.props.selector)).toEqual(['body']);
    expect(find(a.root, (n) => n.kind === 'comment').props.text).toBe('Site header');
    expect(find(a.root, (n) => n.props.tag === 'title').props.content).toBe('Bakery &amp; Caf&eacute;'); // the source is kept for editing
  });

  it('adds inside an empty element, and the top level of a page means inside <body>', async () => {
    const a = await analyzeCode(PAGE, 'html', 'index.html');
    const ul = find(a.root, (n) => n.props.tag === 'ul');
    const r = await applyEdit(PAGE, a, { type: 'add', parentId: ul.id, node: nodeFromLabel('<li>Bread</li>') });
    expect(r.code).toContain('  <ul class="menu">\n    <li>Bread</li>\n  </ul>');
    const r2 = await applyEdit(PAGE, a, { type: 'add', parentId: a.root.id, node: nodeFromLabel('<p>Open daily</p>') });
    expect(r2.code).toMatch(/<footer>&copy; 2026<\/footer>\n\s*<p>Open daily<\/p>\n<\/body>/);
    expect(await valid(r2.code, 'html')).toEqual([]);
  });

  it('text typed into an element is escaped, tags and entities the author wrote are kept', async () => {
    const { escapeHtmlText } = await import('../src/core/htmlAttrs');
    expect(escapeHtmlText('Prices < 5 € & more')).toBe('Prices &lt; 5 € &amp; more');
    expect(escapeHtmlText('Fish &amp; chips <b>now</b>')).toBe('Fish &amp; chips <b>now</b>');
    expect(escapeHtmlText(escapeHtmlText('a < b & c'))).toBe('a &lt; b &amp; c');
    const a = await analyzeCode(PAGE, 'html', 'index.html');
    const h1 = find(a.root, (n) => n.props.tag === 'footer');
    const r = await applyEdit(PAGE, a, { type: 'set', id: h1.id, field: 'element', value: '<footer> Prices < 5 € & more' });
    expect(r.code).toContain('<footer>Prices &lt; 5 € &amp; more</footer>');
  });

  it('the HTML example is a small site whose page links its stylesheet and script', async () => {
    const page = fs.readFileSync('examples/web/index.html', 'utf8');
    expect(page).toContain('href="style.css"');
    expect(page).toContain('src="app.js"');
    expect(fs.existsSync('examples/web/style.css') && fs.existsSync('examples/web/app.js')).toBe(true);
    expect(await valid(page, 'html')).toEqual([]);
  });
});
