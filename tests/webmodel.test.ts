import { describe, it, expect } from 'vitest';
import { parseHtml, elLabel } from '../src/core/web/dom';
import { parseSelectorList, specificity, select, mentions, bestMatch, isValidSelector } from '../src/core/web/selector';
import { cascade, declSpans, themeVars, cssProblems } from '../src/core/web/css';
import { webModel, inspect, elementJs, elementStyle } from '../src/core/web/model';
import { resolvePath } from '../src/core/web/css';
import { jsModel, tokenize } from '../src/core/web/js';

const PAGE = `<!DOCTYPE html>
<html>
<head>
  <link rel="stylesheet" href="css/site.css">
  <style>
    /* internal */
    .card .btn { padding: 4px; }
    .btn.active { color: red; }
  </style>
</head>
<body>
  <nav class="menu"><a href="#buy" class="btn">Go</a></nav>
  <div class="card">
    <button id="buy" class="btn primary" onclick="track('buy')">Buy</button>
    <button class="btn" style="color: green; margin: 0">Later</button>
    <p>Text <span>inside</span></p>
  </div>
  <label for="buy">Buy label</label>
  <script src="js/app.js"></script>
  <script>
    function track(what) { log(what); }
    function log(x) { console.log(x); }
  </script>
</body>
</html>
`;
const CSS = `:root {
  --brand: #3355ff;
  --pad: 8px;
}
body { color: #222; font-family: sans-serif; }
.btn { color: white; background: var(--brand); padding: var(--pad); }
#buy { background-color: black; }
.btn:hover { opacity: .8; }
nav > a.btn { text-decoration: none; }
@media (max-width: 600px) { .btn { width: 100%; } }
.btn::after { content: "→"; }
.card { color: navy !important; }
`;
const JS = `const buy = document.getElementById('buy');
buy.addEventListener('click', () => {
  buy.classList.add('active');
  save();
});
document.querySelectorAll('.btn').forEach((b) => {
  b.addEventListener('mouseover', onOver);
});
function onOver(event) { event.currentTarget.classList.toggle('hot'); }
function save() { localStorage.setItem('x', '1'); }
document.addEventListener('click', (e) => {
  const b = e.target.closest('.primary');
  if (b) b.style.outline = '1px solid';
});
const sel = document.querySelector(\`#\${'buy'}\`);
`;
const files = [{ path: 'index.html', content: PAGE, lang: 'html' }, { path: 'css/site.css', content: CSS, lang: 'css' }, { path: 'js/app.js', content: JS, lang: 'javascript' }];

describe('HTML tree with offsets', () => {
  it('reads the page, tolerating invalid markup', () => {
    const d = parseHtml(PAGE);
    const buy = d.all.find((e) => e.id === 'buy')!;
    expect(elLabel(buy)).toBe('<button#buy.btn.primary>');
    expect(PAGE.slice(buy.start, buy.openEnd)).toBe(`<button id="buy" class="btn primary" onclick="track('buy')">`);
    expect(buy.parent?.classes).toEqual(['card']);
    const bad = parseHtml('<div><p>one<p>two</div></span><ul><li>a<li>b</ul><b>open');
    expect(bad.all.map((e) => e.tag)).toEqual(['div', 'p', 'p', 'ul', 'li', 'li', 'b']);
    expect(bad.all[2].parent?.tag).toBe('div');
    expect(bad.issues.map((x) => x.message)).toEqual(['</span> closes nothing', '<b> is not closed']);
  });
});

describe('CSS selectors', () => {
  const d = parseHtml(PAGE);
  const tags = (s: string) => select(d, s).map((x) => elLabel(x.el) + (x.match === 'state' ? ':state' : ''));
  it('matches compound selectors, hierarchy, attributes and pseudo-classes', () => {
    expect(tags('.card .btn')).toEqual(['<button#buy.btn.primary>', '<button.btn>']);
    expect(tags('nav > a.btn')).toEqual(['<a.btn>']);
    expect(tags('.card > button + button')).toEqual(['<button.btn>']);
    expect(tags('label ~ script')).toHaveLength(2);
    expect(tags('[href^="#"]')).toEqual(['<a.btn>']);
    expect(tags('button[onclick*=track]')).toEqual(['<button#buy.btn.primary>']);
    expect(tags('.card :first-child')).toEqual(['<button#buy.btn.primary>', '<span>']);
    expect(tags('.card button:nth-child(2)')).toEqual(['<button.btn>']);
    expect(tags('.btn:not(.primary)')).toEqual(['<a.btn>', '<button.btn>']);
    expect(tags(':is(nav, .card) > .btn')).toHaveLength(3);
    expect(tags('div:has(> p span)')).toEqual(['<div.card>']);
    expect(tags('.btn:hover')).toEqual(['<a.btn>:state', '<button#buy.btn.primary>:state', '<button.btn>:state']);
    expect(tags('a:link')).toEqual(['<a.btn>']);
  });
  it('computes specificity', () => {
    const s = (x: string) => specificity(parseSelectorList(x)[0]).join(',');
    expect(s('#buy')).toBe('1,0,0');
    expect(s('nav > a.btn:hover')).toBe('0,2,2');
    expect(s(':where(#a) .x')).toBe('0,1,0');
    expect(s(':is(#a, .b) p::before')).toBe('1,0,2');
    expect(isValidSelector('.a >> b[')).toBe(false);
  });
  it('knows where a selector mentions a class', () => {
    expect(mentions('.card .btn', 'class', 'card')).toBe('context');
    expect(mentions('.card .btn', 'class', 'btn')).toBe('subject');
    expect(mentions('a:not(.btn)', 'class', 'btn')).toBe('subject');
    expect(mentions('.btn-large', 'class', 'btn')).toBe(null);
    expect(bestMatch('.btn::after', d.all.find((e) => e.id === 'buy')!, d)?.pseudoEl).toBe('after');
  });
});

describe('styles from every place, and the cascade', () => {
  const m = webModel(files, 'index.html')!;
  const buy = m.dom.all.find((e) => e.id === 'buy')!;
  const later = m.dom.all.find((e) => e.tag === 'button' && !e.id)!;
  it('reads linked, <style> and style="" CSS with exact offsets', () => {
    expect(m.css.sources.map((s) => `${s.kind}:${s.path}`)).toEqual(['external:css/site.css', 'internal:index.html', 'inline:index.html']);
    const internal = m.css.rules.find((r) => r.selector === '.card .btn')!;
    expect(PAGE.slice(internal.start, internal.end)).toBe('.card .btn { padding: 4px; }');
    const inl = m.css.inline.get(later)!;
    expect(inl.decls.map((d) => `${d.prop}=${d.value}`)).toEqual(['color=green', 'margin=0']);
    expect(PAGE.slice(inl.decls[0].valueStart, inl.decls[0].valueEnd)).toBe('green');
    const ds = 'a: url("x;y"); b: c /* note */ ; d: e !important';
    expect(declSpans(ds, 0, ds.length).map((x) => [x.prop, x.value, x.important])).toEqual([['a', 'url("x;y")', false], ['b', 'c', false], ['d', 'e', true]]);
  });
  it('tells applied, overridden, inherited and conditional declarations apart', () => {
    const c = cascade(buy, m.dom, m.css);
    const st = (p: string, sel: string) => c.applied.find((a) => a.decl.prop === p && a.rule.selector === sel)?.status;
    expect(st('background-color', '#buy')).toBe('applied');
    // `background` sets background-color too, but #buy is more specific: the shorthand still applies for the image etc.
    expect(st('background', '.btn')).toBe('applied');
    expect(st('padding', '.btn')).toBe('overridden'); // .card .btn (0,2,0) beats .btn (0,1,0)
    expect(c.applied.find((a) => a.decl.prop === 'padding' && a.rule.selector === '.btn')?.by?.rule.selector).toBe('.card .btn');
    expect(c.applied.find((a) => a.decl.prop === 'background')?.resolved).toBe('#3355ff');
    expect(c.conditional.map((x) => `${x.rule.selector} ${x.when.join(' ')}`)).toEqual(['.btn:hover :hover', '.btn @media (max-width: 600px)']);
    expect(c.pseudo.map((x) => x.pseudoEl)).toEqual(['after']);
    // color: own rule (.btn white) wins; the card's navy !important is on the parent, so it is not inherited
    expect(st('color', '.btn')).toBe('applied');
    expect(c.inherited.map((x) => `${x.decl.prop} from ${elLabel(x.from)}`)).toEqual(['font-family from <body>']);
    const inl = cascade(later, m.dom, m.css);
    expect(inl.applied.find((a) => a.rule.selector === '.btn' && a.decl.prop === 'color')?.by?.rule.selector).toBe('style=""');
    const span = m.dom.all.find((e) => e.tag === 'span')!;
    expect(cascade(span, m.dom, m.css).inherited.find((x) => x.decl.prop === 'color')?.from.classes).toEqual(['card']);
  });
  it('shows rules JavaScript makes apply, theme variables and stylesheet problems', () => {
    const s = elementStyle(m, buy);
    expect(s.dynamic.map((x) => `${x.rule.selector} after .${x.cls}`)).toEqual(['.btn.active after .active']);
    expect(themeVars(m.css).map((x) => `${x.decl.prop}: ${x.decl.value}`)).toEqual(['--brand: #3355ff', '--pad: 8px']);
    expect(cssProblems('a { b: c; ')).toBe(1);
    expect(cssProblems('a { b: c; }')).toBe(0);
  });
});

describe('JavaScript relationships', () => {
  const m = webModel(files, 'index.html')!;
  const buy = m.dom.all.find((e) => e.id === 'buy')!;
  const later = m.dom.all.find((e) => e.tag === 'button' && !e.id)!;
  it('tokenizes strings, templates, comments and regular expressions', () => {
    expect(tokenize('a = /x\\/y/g; // c\nb = `t ${1}` + "s"').map((t) => t.t)).toEqual(['id', 'p', 're', 'p', 'id', 'p', 'tpl', 'p', 'str']);
  });
  it('connects lookups, listeners, handlers, functions and class changes to the element', () => {
    const j = elementJs(m, buy);
    expect(j.lookups.map((x) => `${x.lk.text} ${x.certainty}`)).toEqual([`document.getElementById('buy') confirmed`, `document.querySelectorAll('.btn') confirmed`]);
    expect(j.listeners.map((x) => `${x.l.event}:${x.certainty}${x.delegated ? ':delegated' : ''}`)).toEqual(['click:confirmed', 'mouseover:confirmed', 'click:inferred:delegated']);
    expect(j.listeners[0].fns.map((f) => f.name)).toEqual(['save']);
    expect(j.listeners[1].fns.map((f) => f.name)).toEqual(['onOver']);
    expect(j.inline.map((x) => `${x.event} → ${x.fns.map((f) => f.name).join(',')}`)).toEqual(['click → track,log']);
    expect(j.classChanges.map((x) => `${x.c.op} ${x.c.classes} ${x.certainty}`)).toEqual(['add active confirmed', 'toggle hot inferred']);
    expect(j.styleChanges.map((x) => x.c.prop)).toEqual(['outline']);
    expect(j.functions.map((f) => f.name).sort()).toEqual(['log', 'onOver', 'save', 'track']);
    // the other button: only the class-based ones
    expect(elementJs(m, later).listeners.map((x) => x.l.event)).toEqual(['mouseover']);
    // a selector built at run time is not matched, but it is recorded
    expect(m.js.lookups.find((x) => x.selector === null)?.raw).toBe("`#${'buy'}`");
  });
  it('inspects a class and an id across HTML, CSS and JavaScript', () => {
    const btn = inspect(m, 'class', 'btn');
    expect(btn.elements).toHaveLength(3);
    expect(btn.rules.map((r) => `${r.rule.selector} ${r.role} ${r.elements.length}`)).toEqual([
      '.btn subject 3', '.btn:hover subject 3', 'nav > a.btn subject 1', '.btn subject 3', '.btn::after subject 3', '.card .btn subject 2', '.btn.active subject 0',
    ]);
    expect(btn.listeners.map((x) => x.l.event)).toEqual(['mouseover']);
    expect(btn.events).toEqual(['mouseover', 'click']);
    const active = inspect(m, 'class', 'active');
    expect(active.elements).toHaveLength(0);
    expect(active.dynamic.map((x) => elLabel(x.el))).toEqual(['<button#buy.btn.primary>']);
    expect(active.warnings).toEqual([]);
    const id = inspect(m, 'id', 'buy');
    expect(id.htmlRefs.map((x) => x.attr)).toEqual(['href="#buy"', 'for="buy"']);
    expect(id.rules.map((r) => r.rule.selector)).toEqual(['#buy']);
    expect(id.listeners.map((x) => `${x.l.event} ${x.certainty}`)).toEqual(['click confirmed']);
    expect(id.classChanges.map((c) => c.classes.join())).toEqual(['active']);
    const dup = webModel([{ path: 'a.html', content: '<p id="x"></p><p id="x"></p>' }], 'a.html')!;
    expect(inspect(dup, 'id', 'x').warnings[0]).toContain('used by 2 elements');
  });
  it('reads <script> blocks of the page and resolves relative paths', () => {
    expect(resolvePath('pages/a/index.html', '../../css/x.css')).toBe('css/x.css');
    const d = parseHtml('<script>document.getElementById("a").onclick = go;</script><b id="a"></b>');
    const j = jsModel(d, 'p.html', [], resolvePath);
    expect(j.listeners.map((l) => `${l.event} ${l.handler?.name} ${l.via}`)).toEqual(['click go property']);
  });
});
