import { describe, it, expect } from 'vitest';
import { webModel, elementJs, inspect } from '../src/core/web/model';
import { extract, insertInstance, suggestComponents, topStatements, parseComponents, standalone } from '../src/core/web/component';
import type { FileEdit } from '../src/core/web/edit';

const PAGE = `<!DOCTYPE html>
<html>
<head>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <h1 class="title">Shop</h1>
  <div class="card" id="c1">
    <img src="pic.png" alt="">
    <h2 class="card-title">Tea</h2>
    <button class="add" id="add">Add</button>
    <span id="count">0</span>
  </div>
  <div class="card">
    <img src="pic.png" alt="">
    <h2 class="card-title">Coffee</h2>
    <button class="add">Add</button>
    <span>0</span>
  </div>
  <p id="total">Total: 0</p>
  <script src="app.js"></script>
</body>
</html>
`;
const CSS = `:root {
  --accent: #e60;
}
* { box-sizing: border-box; }
.title { font-size: 2rem; }
.card {
  border: 1px solid var(--accent);
}
#count { color: var(--accent); }
.add:hover { background: var(--missing); }
@media (max-width: 600px) {
  .card { padding: 4px; }
}
`;
const JS = `// how many were added
let added = 0;

function bump(n) {
  added += n;
  return added;
}

// the first card's button
const btn = document.getElementById('add');
btn.addEventListener('click', () => {
  document.getElementById('count').textContent = bump(1);
  document.getElementById('total').textContent = 'Total: ' + added;
});

document.querySelectorAll('.card .add').forEach((b) => {
  b.addEventListener('mouseover', () => b.classList.add('hot'));
});
`;
const base = () => [
  { path: 'index.html', content: PAGE, lang: 'html' },
  { path: 'style.css', content: CSS, lang: 'css' },
  { path: 'app.js', content: JS, lang: 'javascript' },
  { path: 'pic.png', content: '', lang: 'text' },
];
const apply = (files: { path: string; content: string; lang: string }[], edits: FileEdit[]) => {
  const out = files.map((f) => ({ ...f }));
  for (const e of edits) { const f = out.find((x) => x.path === e.path); if (f) f.content = e.content; else out.push({ path: e.path, content: e.content, lang: e.path.endsWith('.css') ? 'css' : 'javascript' }); }
  return out;
};

describe('JavaScript statements', () => {
  it('splits a script into its top-level statements, with the comments above them', () => {
    const st = topStatements(JS).map((s) => JS.slice(s.start, s.end));
    expect(st[0]).toBe('// how many were added\nlet added = 0;');
    expect(st[1]).toMatch(/^function bump\(n\) \{[\s\S]*\n\}$/);
    expect(st[2]).toMatch(/^\/\/ the first card's button\nconst btn = /);
    expect(st[3]).toMatch(/^btn\.addEventListener[\s\S]*\}\);$/);
    expect(st).toHaveLength(5);
    // without semicolons, a new line ends a statement
    const noSemi = 'const a = 1\nconst b = a\n  + 2\nfoo()\n';
    expect(topStatements(noSemi).map((s) => noSemi.slice(s.start, s.end))).toEqual(['const a = 1', 'const b = a\n  + 2', 'foo()']);
  });
});

describe('extracting a component', () => {
  it('takes the HTML, the CSS that styles it, the JavaScript that reaches it and what that code needs', () => {
    const m = webModel(base(), 'index.html')!;
    const card = m.dom.all.find((e) => e.id === 'c1')!;
    const x = extract(m, card);
    expect(x.component.name).toBe('c1');
    expect(x.component.html.startsWith('<div class="card" id="c1">\n  <img')).toBe(true);
    expect(x.component.html.endsWith('</div>')).toBe(true);
    // rules: .card (shared with the second card), #count, .add:hover, the @media rule — not the page-wide * rule or .title
    const sels = x.rules.map((r) => r.rule.selector);
    expect(sels).toEqual(expect.arrayContaining(['.card', '#count', '.add:hover']));
    expect(sels).not.toContain('.title');
    expect(sels).not.toContain('*');
    expect(x.rules.find((r) => r.rule.selector === '.card' && !r.rule.media)!.shared).toBe(true);
    expect(x.component.css).toContain('@media (max-width: 600px) {\n  .card { padding: 4px; }\n}');
    expect(x.component.css).toContain(':root {\n  --accent: #e60;\n}');
    // JavaScript: the listener, the lookup it uses, the function it calls and the variable that function reads
    expect(x.component.js).toContain("const btn = document.getElementById('add');");
    expect(x.component.js).toContain('function bump(n)');
    expect(x.component.js).toContain('let added = 0;');
    expect(x.component.js).toContain("document.querySelectorAll('.card .add')");
    expect(x.events.sort()).toEqual(['click', 'mouseover']);
    expect(x.functions).toContain('bump');
    // what stays outside
    const deps = x.deps.filter((d) => !d.resolved).map((d) => `${d.kind}:${d.name}`);
    expect(deps).toContain('element:#total');
    expect(deps).toContain('css-var:--missing');
    expect(x.deps.find((d) => d.kind === 'asset')).toMatchObject({ name: 'pic.png', resolved: true });
    expect(x.deps.some((d) => d.kind === 'shared-rule' && d.name === '.card')).toBe(true);
  });

  it('reports a function the code calls that does not exist', () => {
    const files = base();
    files[0].content = PAGE.replace('<span id="count">0</span>', '<span id="count" onclick="reset()">0</span>');
    const m = webModel(files, 'index.html')!;
    const x = extract(m, m.dom.all.find((e) => e.id === 'c1')!);
    expect(x.deps.some((d) => d.kind === 'function' && d.name === 'reset()' && !d.resolved)).toBe(true);
  });
});

describe('inserting copies of a component', () => {
  it('a copy gets its own ids and its own code; shared CSS is not written twice', () => {
    const files = base();
    const m = webModel(files, 'index.html')!;
    const card = m.dom.all.find((e) => e.id === 'c1')!;
    const comp = extract(m, card).component;
    const total = m.dom.all.find((e) => e.id === 'total')!;
    const r = insertInstance(m, comp, total, { where: 'before', cssPlace: { kind: 'external', path: 'style.css' }, jsPlace: { kind: 'external', path: 'app.js' } });
    expect(r.error).toBeUndefined();
    const out = apply(files, r.edits);
    const page = out.find((f) => f.path === 'index.html')!.content;
    expect(page).toContain('<div class="card" id="c1-2" data-cm-instance="c1-2">');
    expect(page).toContain('<button class="add" id="add-2">Add</button>');
    expect(page).toMatch(/<\/div>\n  <p id="total">/);
    // CSS: the .card rule is already there; #count gets a rule for the new id
    const css = out.find((f) => f.path === 'style.css')!.content;
    expect((css.match(/^\.card \{/gm) || []).length).toBe(1);
    expect(css).toContain('#count-2 { color: var(--accent); }');
    expect((css.match(/--accent: #e60/g) || []).length).toBe(1);
    // JavaScript: the copy's code is limited to the copy; the page's own loop over every .card .add is not repeated
    const js = out.find((f) => f.path === 'app.js')!.content;
    expect(js.startsWith(JS.trimEnd())).toBe(true);
    expect(js).toContain(`const root = document.querySelector('[data-cm-instance="c1-2"]');`);
    expect(js).toContain("const btn = $one('#add-2');");
    expect(js).toContain("$one('#count-2').textContent = bump(1);");
    // #total is outside the component: still looked up in the whole page
    expect(js).toContain("document.getElementById('total').textContent = 'Total: ' + added;");
    expect((js.match(/querySelectorAll\('\.card \.add'\)/g) || []).length).toBe(1);
    // the new page reads back: the copy's button has a listener from the copy's code, the original keeps its own
    const m2 = webModel(out, 'index.html')!;
    expect(m2.dom.issues).toHaveLength(0);
    expect(inspect(m2, 'class', 'card').elements).toHaveLength(3);
    const add2 = m2.dom.all.find((e) => e.id === 'add-2')!;
    expect(elementJs(m2, add2).listeners.map((l) => l.l.event).sort()).toEqual(['mouseover']);
    const add1 = m2.dom.all.find((e) => e.id === 'add')!;
    expect(elementJs(m2, add1).listeners.map((l) => l.l.event)).toContain('click');
  });

  it('two copies are independent, and ids that do not clash are kept', () => {
    let files = base();
    const m = webModel(files, 'index.html')!;
    const comp = extract(m, m.dom.all.find((e) => e.id === 'c1')!).component;
    const body = () => { const mm = webModel(files, 'index.html')!; return { mm, body: mm.dom.all.find((e) => e.tag === 'body')! }; };
    for (let i = 0; i < 2; i++) {
      const { mm, body: b } = body();
      const r = insertInstance(mm, comp, b, { where: 'inside', cssPlace: { kind: 'external', path: 'style.css' }, jsPlace: { kind: 'external', path: 'app.js' } });
      expect(r.error).toBeUndefined();
      files = apply(files, r.edits);
    }
    const page = files.find((f) => f.path === 'index.html')!.content;
    expect(page).toContain('id="c1-2"');
    expect(page).toContain('id="c1-3"');
    const js = files.find((f) => f.path === 'app.js')!.content;
    expect(js).toContain('data-cm-instance="c1-2"');
    expect(js).toContain('data-cm-instance="c1-3"');
    // a component from elsewhere, into a page without those ids: names stay as they were
    const plain = { name: 'Badge', html: '<span class="badge" id="b">New</span>', css: '.badge { color: red; }', js: '', created: 0 };
    const m3 = webModel(files, 'index.html')!;
    const r3 = insertInstance(m3, plain, m3.dom.all.find((e) => e.id === 'total')!, { where: 'after', cssPlace: { kind: 'external', path: 'style.css' }, jsPlace: { kind: 'external', path: 'app.js' } });
    const out3 = apply(files, r3.edits);
    expect(out3.find((f) => f.path === 'index.html')!.content).toContain('<p id="total">Total: 0</p>\n  <span class="badge" id="b">New</span>');
    expect(out3.find((f) => f.path === 'style.css')!.content).toContain('.badge { color: red; }');
    expect(r3.edits.some((e) => e.path === 'app.js')).toBe(false);
  });

  it('inline handlers of a copy call the copy\'s own functions', () => {
    const comp = { name: 'Counter', html: '<div class="counter">\n  <button onclick="inc()">+</button>\n  <b class="n">0</b>\n</div>', css: '', js: "let n = 0;\nfunction inc() {\n  n++;\n  document.querySelector('.n').textContent = n;\n}", created: 0 };
    const files = [{ path: 'index.html', content: '<!DOCTYPE html>\n<html>\n<body>\n  <main></main>\n  <script src="app.js"></script>\n</body>\n</html>\n', lang: 'html' }, { path: 'app.js', content: '', lang: 'javascript' }];
    const m = webModel(files, 'index.html')!;
    const r = insertInstance(m, comp, m.dom.all.find((e) => e.tag === 'main')!, { where: 'inside', cssPlace: { kind: 'internal' }, jsPlace: { kind: 'external', path: 'app.js' } });
    expect(r.error).toBeUndefined();
    const out = apply(files, r.edits);
    expect(out[0].content).toContain('<button onclick="inc_2()">+</button>');
    const js = out.find((f) => f.path === 'app.js')!.content;
    expect(js).toContain('window.inc_2 = inc;');
    expect(js).toContain("$one('.n').textContent = n;");
  });

  it('refuses a place that cannot hold the copy', () => {
    const m = webModel(base(), 'index.html')!;
    const comp = extract(m, m.dom.all.find((e) => e.id === 'c1')!).component;
    const img = m.dom.all.find((e) => e.tag === 'img')!;
    expect(insertInstance(m, comp, img, { where: 'inside', cssPlace: { kind: 'internal' }, jsPlace: { kind: 'internal' } }).error).toMatch(/cannot hold/);
  });
});

describe('suggestions, export and import', () => {
  it('finds repeated structures and shared behaviour', () => {
    const m = webModel(base(), 'index.html')!;
    const s = suggestComponents(m);
    const rep = s.find((x) => x.kind === 'repeat')!;
    expect(rep.elements.map((e) => e.classes[0])).toEqual(['card', 'card']);
    expect(rep.reason).toMatch(/^2 × the same structure/);
  });

  it('exports a standalone page and reads exported files back', () => {
    const c = { name: 'Badge', html: '<b class="x">1</b>', css: '.x{color:red}', js: 'console.log(1)', created: 5 };
    const page = standalone(c);
    expect(page).toContain('<style>\n.x{color:red}\n</style>');
    expect(page).toContain('<script>\nconsole.log(1)\n</script>');
    expect(parseComponents(JSON.stringify(c))).toEqual([c]);
    expect(parseComponents(JSON.stringify({ components: [c, c] }))).toHaveLength(2);
    expect(parseComponents('{"html": 5}')).toBeNull();
    expect(parseComponents('not json')).toBeNull();
  });
});
