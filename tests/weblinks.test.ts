import { describe, it, expect } from 'vitest';
import { elementRef, selectorsFor, parseCss, rulesFor, setRuleDecls, addRule, jsRefsFor, eventSnippet, newId, setAttrAt, ensureLinked, linkedFiles, selectorMatches } from '../src/core/webLinks';

const CSS = `/* site */
:root { --main: #3355ff; }
body { margin: 0; }
.btn { color: white; background: var(--main); }
header h1, .title { font-size: 2rem; }
a.btn:hover { opacity: .8; }
#buy { padding: 8px 12px; }
@media (max-width: 600px) { .btn { width: 100%; } }
`;

describe('linking an HTML element with CSS and JavaScript', () => {
  const el = elementRef('a', 'id="buy" class="btn big" href="#"');

  it('knows the selectors of an element', () => {
    expect(el).toEqual({ tag: 'a', id: 'buy', classes: ['btn', 'big'] });
    expect(selectorsFor(el)).toEqual(['#buy', '.btn', '.big', 'a']);
  });

  it('finds every rule that applies, including in @media and compound selectors', () => {
    const r = rulesFor(CSS, el);
    expect(r.map((x) => x.selector)).toEqual(['.btn', 'a.btn:hover', '#buy', '.btn']);
    expect(r[3].media).toBe('@media (max-width: 600px)');
    expect(r[0].decls).toEqual([{ prop: 'color', value: 'white' }, { prop: 'background', value: 'var(--main)' }]);
    expect(selectorMatches('header h1, .title', elementRef('h1'))).toBe(true);
    expect(selectorMatches('.btn', elementRef('a'))).toBe(false);
    expect(parseCss(CSS).length).toBe(7);
  });

  it('edits, removes and adds rules', () => {
    const rule = rulesFor(CSS, el)[0];
    const edited = setRuleDecls(CSS, rule, [{ prop: 'color', value: 'black' }, { prop: 'border-radius', value: '6px' }]);
    expect(edited).toContain('.btn {\n  color: black;\n  border-radius: 6px;\n}');
    expect(parseCss(edited).length).toBe(7);
    const removed = setRuleDecls(CSS, rulesFor(CSS, el)[2], []);
    expect(removed).not.toContain('#buy');
    expect(addRule('', '.card', [{ prop: 'padding', value: '1rem' }])).toBe('.card {\n  padding: 1rem;\n}\n');
  });

  it('finds the JavaScript that uses the element and writes event handlers', () => {
    const js = `const b = document.getElementById('buy');\nconst all = document.querySelectorAll('.btn');\nconst x = document.querySelector('#other');\n`;
    expect(jsRefsFor(js, el).map((r) => r.line)).toEqual([1, 2]);
    expect(eventSnippet('buy', 'click', 'alert("Thanks")')).toBe(`document.getElementById('buy').addEventListener('click', (event) => {\n  alert("Thanks")\n});\n`);
  });

  it('adds ids, classes, <link> and <script> to the page', () => {
    const html = '<html>\n<head>\n  <title>A</title>\n</head>\n<body>\n  <button>Buy now</button>\n</body>\n</html>\n';
    const at = html.indexOf('<button');
    expect(newId(html, 'button', 'Buy now')).toBe('buy-now');
    expect(setAttrAt(html, at, 'id', 'buy-now')).toContain('<button id="buy-now">Buy now</button>');
    expect(setAttrAt('<p class="a">x</p>', 0, 'class', (old) => `${old} b`)).toBe('<p class="a b">x</p>');
    const linked = ensureLinked(ensureLinked(html, 'css', 'style.css'), 'js', 'script.js');
    expect(linked).toContain('  <title>A</title>\n  <link rel="stylesheet" href="style.css">\n</head>');
    expect(linked).toContain('  <button>Buy now</button>\n  <script src="script.js"></script>\n</body>');
    expect(ensureLinked(linked, 'css', 'style.css')).toBe(linked);
    expect(linkedFiles(linked)).toEqual({ css: ['style.css'], js: ['script.js'] });
  });
});
