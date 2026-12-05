import { describe, it, expect } from 'vitest';
import { webModel, inspect, linkCounts } from '../src/core/web/model';
import { cascade } from '../src/core/web/css';
import { addCss, addJs, editRule, editSelector, affected, addThemeVar, overrideForElement, places, replaceAt, checkEdits, type FileEdit } from '../src/core/web/edit';

const PAGE = `<!DOCTYPE html>
<html>
<head>
  <title>Shop</title>
  <link rel="stylesheet" href="style.css">
  <style>
    /* page-only styles */
    .note { font-style: italic; }
  </style>
</head>
<body>
  <button class="btn" id="buy">Buy</button>
  <button class="btn">Later</button>
  <p class="note" style="color: gray">Hi</p>
  <script>
    // page script
    console.log('ready');
  </script>
</body>
</html>
`;
const CSS = `/* theme */
:root {
  --brand: #3355ff;
}

/* buttons */
.btn {
  color: white; /* on brand */
  background: var(--brand);
}
`;
const base = () => [{ path: 'index.html', content: PAGE, lang: 'html' }, { path: 'style.css', content: CSS, lang: 'css' }];
/** apply edits to a copy of the files (what the store does) and read the page again */
const apply = (files: { path: string; content: string; lang: string }[], edits: FileEdit[]) => {
  const out = files.map((f) => ({ ...f }));
  for (const e of edits) { const f = out.find((x) => x.path === e.path); if (f) f.content = e.content; else out.push({ path: e.path, content: e.content, lang: e.path.endsWith('.css') ? 'css' : 'javascript' }); }
  return out;
};
const el = (m: NonNullable<ReturnType<typeof webModel>>, pred: (e: { id?: string; classes: string[]; tag: string }) => boolean) => m.dom.all.find(pred)!;

describe('shared rules are edited where they are written, once', () => {
  it('changing a rule two buttons share edits style.css only, keeping comments and formatting', () => {
    const files = base();
    const m = webModel(files, 'index.html')!;
    const btn = inspect(m, 'class', 'btn');
    expect(btn.elements).toHaveLength(2);
    const rule = btn.rules[0].rule;
    expect(rule.source.path).toBe('style.css');
    const r = editRule(m, rule, [{ prop: 'color', value: 'black', orig: 0 }, { prop: 'background', value: 'var(--brand)', orig: 1 }, { prop: 'border-radius', value: '6px' }]);
    expect(r.error).toBeUndefined();
    expect(r.edits.map((e) => e.path)).toEqual(['style.css']);
    expect(r.edits[0].content).toBe(CSS.replace('color: white; /* on brand */', 'color: black; /* on brand */').replace('  background: var(--brand);\n', '  background: var(--brand);\n  border-radius: 6px;\n'));
    // both buttons see the change: the rule is shared, not copied
    const m2 = webModel(apply(files, r.edits), 'index.html')!;
    for (const b of m2.dom.all.filter((e) => e.classes.includes('btn'))) expect(cascade(b, m2.dom, m2.css).applied.find((a) => a.decl.prop === 'color')?.decl.value).toBe('black');
    expect((m2.files.find((f) => f.path === 'style.css')!.content.match(/\.btn \{/g) || []).length).toBe(1);
  });

  it('edits <style> rules inside the page and style="" attributes in place', () => {
    const files = base();
    const m = webModel(files, 'index.html')!;
    const note = inspect(m, 'class', 'note').rules[0].rule;
    expect(note.source.kind).toBe('internal');
    const r = editRule(m, note, [{ prop: 'font-style', value: 'normal', orig: 0 }, { prop: 'color', value: 'teal' }]);
    expect(r.edits[0].content).toContain('    /* page-only styles */\n    .note { font-style: normal; color: teal; }\n');
    const p = el(m, (e) => e.tag === 'p');
    const inl = m.css.inline.get(p)!;
    const r2 = editRule(m, inl, [{ prop: 'color', value: 'red', orig: 0 }, { prop: 'margin', value: '0' }]);
    expect(r2.edits[0].content).toContain('<p class="note" style="color: red; margin: 0;">Hi</p>');
    const r3 = editRule(m, inl, []);
    expect(r3.edits[0].content).toContain('<p class="note" style="">Hi</p>');
  });

  it('removes a declaration with its line and changes a selector in place', () => {
    const m = webModel(base(), 'index.html')!;
    const rule = inspect(m, 'class', 'btn').rules[0].rule;
    const r = editRule(m, rule, [{ prop: 'background', value: 'var(--brand)', orig: 1 }]);
    expect(r.edits[0].content).toBe(CSS.replace('  color: white; /* on brand */\n', ''));
    const s = editSelector(m, rule, '.btn, .button');
    expect(s.edits[0].content).toContain('/* buttons */\n.btn, .button {\n  color: white;');
    expect(editSelector(m, rule, '.a[').error).toContain('not a valid');
  });
});

describe('scope and placement of new code', () => {
  it('shows which elements a scope affects', () => {
    const m = webModel(base(), 'index.html')!;
    const buy = el(m, (e) => e.id === 'buy');
    expect(affected(m, buy, { kind: 'element' }).map((x) => x.el.id)).toEqual(['buy']);
    expect(affected(m, buy, { kind: 'class', name: 'btn' })).toHaveLength(2);
    expect(affected(m, buy, { kind: 'tag', name: 'button' })).toHaveLength(2);
    expect(affected(m, buy, { kind: 'custom', selector: 'body > *' })).toHaveLength(4);
    expect(affected(m, buy, { kind: 'class', name: 'new-one' }).map((x) => x.el.id)).toEqual(['buy']);
  });

  it('adds CSS in a file, an existing <style>, a new <style> or style=""', () => {
    const files = base();
    const m = webModel(files, 'index.html')!;
    const later = el(m, (e) => e.tag === 'button' && !e.id);
    const ext = addCss(m, later, { scope: { kind: 'class', name: 'btn' }, place: { kind: 'external', path: 'style.css' }, decls: [{ prop: 'padding', value: '8px' }] });
    expect(ext.edits.map((e) => e.path)).toEqual(['style.css']);
    // .btn is already written in style.css: the property goes into that rule, not into a second .btn
    expect(ext.edits[0].content).toBe(CSS.replace('  background: var(--brand);\n', '  background: var(--brand);\n  padding: 8px;\n'));
    expect(ext.warnings).toContain('Added to the .btn rule already in style.css.');
    // a property the rule has is changed there
    const again = addCss(m, later, { scope: { kind: 'class', name: 'btn' }, place: { kind: 'external', path: 'style.css' }, decls: [{ prop: 'color', value: 'black' }] });
    expect(again.edits[0].content).toContain('  color: black; /* on brand */');
    expect(again.edits[0].content.match(/\.btn \{/g)!.length).toBe(1);
    // a later rule there sets the same property: merging up would lose to it, so a new rule is written at the end
    const files2 = files.map((f) => (f.path === 'style.css' ? { ...f, content: CSS + '\n.btn.big { padding: 2px; }\n' } : f));
    const m2 = webModel(files2, 'index.html')!;
    const ext2 = addCss(m2, el(m2, (e) => e.tag === 'button' && !e.id), { scope: { kind: 'class', name: 'btn' }, place: { kind: 'external', path: 'style.css' }, decls: [{ prop: 'padding', value: '8px' }] });
    expect(ext2.edits[0].content).toBe(CSS + '\n.btn.big { padding: 2px; }\n\n.btn {\n  padding: 8px;\n}\n');
    const internal = addCss(m, later, { scope: { kind: 'element' }, place: { kind: 'internal', block: 0 }, decls: [{ prop: 'opacity', value: '.5' }] });
    expect(internal.warnings).toContain('The element gets id="later".');
    expect(internal.edits[0].content).toContain('<button class="btn" id="later">Later</button>');
    expect(internal.edits[0].content).toContain('    .note { font-style: italic; }\n\n    #later {\n      opacity: .5;\n    }\n  </style>');
    const fresh = addCss(m, later, { scope: { kind: 'tag', name: 'p' }, place: { kind: 'internal' }, decls: [{ prop: 'margin', value: '0' }] });
    expect(fresh.edits[0].content).toContain('  </style>\n  <style>\n    p {\n      margin: 0;\n    }\n  </style>\n</head>');
    const inline = addCss(m, later, { scope: { kind: 'element' }, place: { kind: 'inline' }, decls: [{ prop: 'color', value: 'red' }] });
    expect(inline.edits[0].content).toContain('<button class="btn" style="color: red;">Later</button>');
    const p = el(m, (e) => e.tag === 'p');
    const merged = addCss(m, p, { scope: { kind: 'element' }, place: { kind: 'inline' }, decls: [{ prop: 'color', value: 'blue' }, { prop: 'margin', value: '0' }] });
    expect(merged.edits[0].content).toContain('<p class="note" style="color: blue; margin: 0;">Hi</p>');
    expect(addCss(m, p, { scope: { kind: 'class', name: 'note' }, place: { kind: 'inline' }, decls: [{ prop: 'a', value: 'b' }] }).error).toContain('one element only');
  });

  it('creates and links a new stylesheet, and never touches existing rules', () => {
    const m = webModel(base(), 'index.html')!;
    const buy = el(m, (e) => e.id === 'buy');
    const r = addCss(m, buy, { scope: { kind: 'element' }, place: { kind: 'external', path: 'css/extra.css' }, decls: [{ prop: 'color', value: 'gold' }] });
    expect(r.edits.find((e) => e.path === 'css/extra.css')?.content).toBe('#buy {\n  color: gold;\n}\n');
    expect(r.edits.find((e) => e.path === 'index.html')?.content).toContain('  <link rel="stylesheet" href="style.css">\n  <style>');
    expect(r.edits.find((e) => e.path === 'index.html')?.content).toContain('  </style>\n  <link rel="stylesheet" href="css/extra.css">\n</head>');
    expect(r.edits.some((e) => e.path === 'style.css')).toBe(false);
  });

  it('adds event handlers for one element, a class, in a <script>, a file or on…=""', () => {
    const files = base();
    const m = webModel(files, 'index.html')!;
    const buy = el(m, (e) => e.id === 'buy');
    const one = addJs(m, buy, { scope: { kind: 'element' }, place: { kind: 'internal', block: 0 }, event: 'click', code: "alert('Thanks')" });
    expect(one.edits[0].content).toContain("    console.log('ready');\n\n    document.getElementById('buy').addEventListener('click', (event) => {\n      alert('Thanks')\n    });\n  </script>");
    const cls = addJs(m, buy, { scope: { kind: 'class', name: 'btn' }, place: { kind: 'external', path: 'app.js' }, event: 'mouseover', code: 'el.classList.add("hot");' });
    expect(cls.edits.find((e) => e.path === 'app.js')?.content).toBe(`document.querySelectorAll('.btn').forEach((el) => {\n  el.addEventListener('mouseover', (event) => {\n    el.classList.add("hot");\n  });\n});\n`);
    expect(cls.edits.find((e) => e.path === 'index.html')?.content).toContain('  </script>\n  <script src="app.js"></script>\n</body>');
    const inl = addJs(m, buy, { scope: { kind: 'element' }, place: { kind: 'inline' }, event: 'click', code: 'buy("x")' });
    expect(inl.edits[0].content).toContain('<button class="btn" id="buy" onclick="buy(&quot;x&quot;)">Buy</button>');
    // the new listener is found again when the page is read back (two-way)
    const m2 = webModel(apply(files, cls.edits), 'index.html')!;
    expect(inspect(m2, 'class', 'btn').listeners.map((x) => `${x.l.event} ${x.certainty}`)).toEqual(['mouseover confirmed']);
  });

  it('lists the places code can go', () => {
    const m = webModel(base(), 'index.html')!;
    expect(places(m, 'css').map((x) => x.label)).toEqual(['style.css', '<style> on line 6', 'new <style> in the page', 'style="" of the element']);
    expect(places(m, 'js').map((x) => x.label)).toEqual(['script.js (new file)', '<script> on line 15', 'new <script> in the page', 'on…="" attribute of the element']);
  });
});

describe('theme variables and local overrides', () => {
  it('edits and adds global variables where the theme is', () => {
    const files = base();
    const m = webModel(files, 'index.html')!;
    const add = addThemeVar(m, 'accent', '#ff8800', { kind: 'external', path: 'style.css' });
    expect(add.edits[0].content).toContain(':root {\n  --brand: #3355ff;\n  --accent: #ff8800;\n}');
    expect(addThemeVar(m, '--brand', 'red', { kind: 'external', path: 'style.css' }).error).toContain('already exists');
    const noRoot = webModel([{ path: 'a.html', content: '<html><head></head><body></body></html>' }], 'a.html')!;
    expect(addThemeVar(noRoot, '--x', '1px', { kind: 'internal' }).edits[0].content).toBe('<html><head>\n  <style>\n    :root {\n      --x: 1px;\n    }\n  </style>\n</head><body></body></html>');
  });

  it('overrides a shared value for one element without changing the shared rule', () => {
    const files = base();
    const m = webModel(files, 'index.html')!;
    const buy = el(m, (e) => e.id === 'buy');
    const r = overrideForElement(m, buy, [{ prop: '--brand', value: 'crimson' }], { kind: 'external', path: 'style.css' });
    expect(r.edits[0].content).toBe(CSS + '\n#buy {\n  --brand: crimson;\n}\n');
    const m2 = webModel(apply(files, r.edits), 'index.html')!;
    const bg = (x: typeof m2, id?: string) => cascade(x.dom.all.find((e) => e.tag === 'button' && e.id === id)!, x.dom, x.css).applied.find((a) => a.decl.prop === 'background')?.resolved;
    expect(bg(m2, 'buy')).toBe('crimson');
    expect(bg(m2, undefined)).toBe('#3355ff');
    // a second override goes into the same #buy rule (no second copy)
    const again = overrideForElement(m2, m2.dom.all.find((e) => e.id === 'buy')!, [{ prop: 'color', value: 'gold' }], { kind: 'external', path: 'style.css' });
    expect(again.edits[0].content).toContain('#buy {\n  --brand: crimson;\n  color: gold;\n}');
  });
});

describe('invalid code is never made worse, and edits are kept', () => {
  it('refuses a change that breaks a file, and still edits a file that was already broken', () => {
    const files = base();
    const m = webModel(files, 'index.html')!;
    const rule = inspect(m, 'class', 'btn').rules[0].rule;
    const bad = editRule(m, rule, [{ prop: 'color', value: 'red; } .x {', orig: 0 }]);
    expect(bad.edits).toEqual([]);
    expect(bad.error).toBe('The value of color cannot contain ";".');
    const broken = [{ path: 'index.html', content: PAGE }, { path: 'style.css', content: CSS + '\n.open { color: red;\n' }];
    const mb = webModel(broken, 'index.html')!;
    const ok = editRule(mb, inspect(mb, 'class', 'btn').rules[0].rule, [{ prop: 'color', value: 'black', orig: 0 }, { prop: 'background', value: 'var(--brand)', orig: 1 }]);
    expect(ok.error).toBeUndefined();
    expect(ok.edits[0].content).toContain('color: black; /* on brand */');
    expect(checkEdits(files, [{ path: 'index.html', content: PAGE.replace('</p>', '') }])).toBeUndefined(); // <p> closes itself
    expect(checkEdits(files, [{ path: 'index.html', content: PAGE.replace('</button>', '') }])).toContain('would break');
  });

  it('replaces a handler in place, escaping quotes inside attributes', () => {
    const page = '<button onclick="go()">A</button><script>\nfunction go() { return 1; }\n</script>';
    const m = webModel([{ path: 'p.html', content: page }], 'p.html')!;
    const h = m.js.inline[0];
    expect(replaceAt(m, 'p.html', h.start, h.end, 'go("x")').edits[0].content).toBe('<button onclick="go(&quot;x&quot;)">A</button><script>\nfunction go() { return 1; }\n</script>');
    const f = m.js.functions[0];
    expect(replaceAt(m, 'p.html', f.start, f.end, 'function go() {\n  return 2;\n}').edits[0].content).toContain('function go() {\n  return 2;\n}\n</script>');
    expect(replaceAt(m, 'p.html', f.start, f.end, 'function go() {').error).toContain('would break');
  });
});

describe('two-way synchronization', () => {
  it('a change typed in the source shows up in the inspectors, the cascade and the map counts', () => {
    const files = base();
    const m = webModel(files, 'index.html')!;
    expect(inspect(m, 'class', 'note').rules).toHaveLength(1);
    // the user types a new rule and a listener in the code editor
    const typed = apply(files, [
      { path: 'style.css', content: CSS + '\n.note { color: navy; }\n' },
      { path: 'index.html', content: PAGE.replace("console.log('ready');", "console.log('ready');\n    document.querySelector('.note').addEventListener('click', () => {});") },
    ]);
    const m2 = webModel(typed, 'index.html')!;
    expect(m2).not.toBe(m);
    const note = inspect(m2, 'class', 'note');
    expect(note.rules.map((r) => r.rule.source.path).sort()).toEqual(['index.html', 'style.css']);
    expect(note.listeners.map((l) => l.l.event)).toEqual(['click']);
    const p = m2.dom.all.find((e) => e.tag === 'p')!;
    // style="" beats both rules; the new .note rule is listed as overridden by it
    const colors = cascade(p, m2.dom, m2.css).applied.filter((a) => a.decl.prop === 'color');
    expect(colors.find((a) => a.status === 'applied')?.rule.selector).toBe('style=""');
    expect(colors.find((a) => a.rule.selector === '.note')).toMatchObject({ status: 'overridden', by: { rule: { selector: 'style=""' } } });
    expect(linkCounts(m2).get(p.start)).toEqual({ css: 3, js: 1 });
  });

  it('edits made one after another use fresh positions and leave unrelated code as it was', () => {
    let files = base();
    for (const v of ['black', 'navy', 'teal']) {
      const m = webModel(files, 'index.html')!;
      const rule = inspect(m, 'class', 'btn').rules[0].rule;
      const r = editRule(m, rule, rule.decls.map((d, i) => ({ prop: d.prop, value: d.prop === 'color' ? v : d.value, orig: i })));
      expect(r.error).toBeUndefined();
      files = apply(files, r.edits);
    }
    expect(files.find((f) => f.path === 'style.css')!.content).toBe(CSS.replace('color: white;', 'color: teal;'));
    expect(files.find((f) => f.path === 'index.html')!.content).toBe(PAGE);
  });

  it('a page with mistakes in it is still read, and an edit elsewhere keeps the mistake as the user wrote it', () => {
    const broken = PAGE.replace('<p class="note" style="color: gray">Hi</p>', '<p class="note" style="color: gray">Hi\n  <div class="x">open');
    const files = [{ path: 'index.html', content: broken, lang: 'html' }, { path: 'style.css', content: CSS + '\n.half { color: red;\n', lang: 'css' }];
    const m = webModel(files, 'index.html')!;
    expect(m.dom.issues.length).toBeGreaterThan(0);
    expect(inspect(m, 'class', 'btn').elements).toHaveLength(2);
    const note = inspect(m, 'class', 'note').rules[0].rule;
    const r = editRule(m, note, [{ prop: 'font-style', value: 'normal', orig: 0 }]);
    expect(r.error).toBeUndefined();
    const out = apply(files, r.edits);
    expect(out[0].content).toBe(broken.replace('.note { font-style: italic; }', '.note { font-style: normal; }'));
    expect(out[1].content).toBe(files[1].content);
  });
});
