import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { analyzeCode } from '../src/core/analyze';
import { generate, genSnippet } from '../src/core/codegen';
import { fromIndentedText, nodeFromLabel } from '../src/core/formats';
import { walk, type CNode } from '../src/core/types';
import { runFiles } from './run-lang';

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
