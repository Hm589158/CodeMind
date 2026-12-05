// End-to-end acceptance scenario for the redesigned CodeMind, executed in a real browser via Playwright.
// Usage:  npm run build && npm run preview &   then   node e2e/acceptance.mjs [base_url]
// Screenshots are written to $SHOTS (default: /tmp/codemind-shots).
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:4173/';
const OUT = process.env.SHOTS || '/tmp/codemind-shots';
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const step = (name, ok, detail = '') => { results.push({ step: name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const JS = `function grade(score) {
  if (score >= 90) {
    return "A";
  } else if (score >= 60) {
    return "pass";
  } else {
    return "fail";
  }
}

const scores = [95, 72, 40];
for (const s of scores) {
  console.log(s, grade(s));
}
`;

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const pg = await ctx.newPage();
// Python runs on Pyodide; it is served from the local npm copy (node_modules/pyodide) instead of the CDN
const PYO = new URL('../node_modules/pyodide/', import.meta.url).pathname;
await ctx.route(/cdn\.jsdelivr\.net\/(pyodide\/v[\d.]+\/full|npm\/pyodide@[\d.]+)\//, (r) => {
  const f = PYO + new URL(r.request().url()).pathname.split('/').pop();
  if (!fs.existsSync(f)) return r.fulfill({ status: 404 });
  const type = f.endsWith('.wasm') ? 'application/wasm' : /\.m?js$/.test(f) ? 'text/javascript' : f.endsWith('.json') ? 'application/json' : 'application/octet-stream';
  return r.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': type, 'access-control-allow-origin': '*' } });
});
const errors = [];
pg.on('pageerror', (e) => errors.push(String(e)));
pg.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const topics = () => pg.locator('.mm-topic').count();
const more = () => pg.locator('header button[aria-label="المزيد"], header button[aria-label="More"]').click();

try {
  // 1. landing + live demo
  await pg.goto(BASE + '#/');
  await pg.waitForSelector('[aria-label="mind map preview"] div div', { timeout: 20000 });
  step('landing shows a live mind map of the demo code', (await pg.locator('[aria-label="mind map preview"] div div').count()) > 5);
  await pg.getByRole('tab', { name: 'Kotlin' }).click();
  await wait(900);
  step('demo translates the same map to Kotlin', (await pg.locator('.cm-content').first().innerText()).includes('fun classify'));
  await pg.screenshot({ path: `${OUT}/01-landing.png` });

  // 2. start from code → split view with a map
  await pg.getByRole('tab', { name: 'Python' }).click();
  await wait(600);
  await pg.getByRole('button', { name: /ابدأ من الكود|Start from code/ }).click();
  await pg.waitForURL('**/#/workspace/**');
  await pg.waitForSelector('.mm-topic', { timeout: 20000 });
  const n0 = await topics();
  step('code becomes a mind map', n0 >= 5, `${n0} topics`);
  await pg.screenshot({ path: `${OUT}/02-code-map.png` });

  // 3. topic ↔ code linking
  await pg.locator('.mm-topic', { hasText: /classify\(score/ }).first().click();
  await wait(400);
  step('selecting a topic highlights its code', (await pg.locator('.cm-node-hl').count()) > 0);

  // 4. live sync: editing code updates the map
  await pg.locator('.cm-content').first().click();
  await pg.keyboard.press('Control+End');
  await pg.keyboard.type('\ndef extra(x):\n    return x * 2\n');
  await wait(1500);
  step('editing the code updates the map', (await pg.locator('.mm-topic', { hasText: 'extra(x)' }).count()) === 1);

  // 5. switch the file to JavaScript and run it in the sandbox
  // the language button in the top bar changes the file's language; the extension follows
  await pg.locator('header').getByRole('button', { name: /Language of|لغة / }).click();
  await pg.getByRole('menuitemradio', { name: /JavaScript/ }).click();
  await wait(600);
  step('the language picker switches the file to JavaScript (main.py → main.js)', (await pg.locator('[data-pane=code]').innerText()).includes('main.js'));
  await pg.locator('.cm-content').first().click();
  await pg.keyboard.press('Control+A');
  await pg.keyboard.press('Delete');
  await pg.keyboard.insertText(JS);
  await wait(1200);
  await pg.getByRole('button', { name: /^(تشغيل|Run)$/ }).first().click();
  const out = pg.locator('pre[aria-live=polite]');
  try { await out.filter({ hasText: '95 A' }).waitFor({ timeout: 15000 }); step('JavaScript runs in the sandbox', true); }
  catch { step('JavaScript runs in the sandbox', false, (await out.count()) ? (await out.innerText()).slice(0, 200) : 'no output panel'); }

  // 6. other views of the same code
  await pg.locator('.mm-picker button').first().click();
  await pg.getByRole('menuitemradio', { name: /مخطط انسيابي|Flowchart/ }).click();
  await pg.waitForSelector('.react-flow__node', { timeout: 15000 });
  step('flowchart view renders', (await pg.locator('.react-flow__node').count()) > 3);
  await pg.locator('.mm-picker button').first().click();
  await pg.getByRole('menuitemradio', { name: /خريطة ذهنية|Mind map/ }).click();
  await pg.waitForSelector('.mm-topic');

  // 7. idea map from a template, keyboard-first editing
  await pg.goto(BASE + '#/templates');
  await pg.locator('button.card').first().click();
  await pg.waitForURL('**/#/workspace/**');
  await pg.waitForSelector('.mm-topic', { timeout: 15000 });
  const before = await topics();
  step('idea template opens as a mind map', before >= 10, `${before} topics`);
  await pg.locator('.mm-topic').nth(1).click();
  await pg.keyboard.press('Tab');
  await pg.waitForSelector('textarea.mm-edit');
  await pg.keyboard.type('Keyboard idea');
  await pg.keyboard.press('Enter');
  await wait(300);
  await pg.keyboard.press('Enter');
  await pg.waitForSelector('textarea.mm-edit');
  await pg.keyboard.type('if total > 100');
  await pg.keyboard.press('Enter');
  await wait(700);
  step('Tab / Enter / typing add topics', (await topics()) === before + 2 && (await pg.locator('.mm-topic', { hasText: 'Keyboard idea' }).count()) === 1);
  step('typed code text becomes a typed element', (await pg.locator('.mm-topic', { hasText: 'if total > 100' }).count()) === 1);
  await pg.screenshot({ path: `${OUT}/03-idea-map.png` });

  // 7b. Esc on a topic that was just created cancels it (no empty placeholder left behind)
  const beforeEsc = await topics();
  await pg.locator('.mm-topic', { hasText: 'Keyboard idea' }).first().click();
  await pg.keyboard.press('Tab');
  await pg.waitForSelector('textarea.mm-edit');
  await pg.keyboard.press('Escape');
  await wait(500);
  step('Esc cancels a newly created topic', (await topics()) === beforeEsc);

  // 8. undo
  await pg.locator('.mm-canvas').click({ position: { x: 30, y: 300 } });
  await pg.keyboard.press('Control+z');
  await wait(600);
  step('undo removes the last change', (await topics()) === before + 1);

  // 9. drag a topic onto another to move it
  const src = pg.locator('.mm-topic', { hasText: 'Keyboard idea' }).first();
  const sb = await src.boundingBox();
  const db = await pg.locator('.mm-topic').nth(3).boundingBox();
  await pg.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
  await pg.mouse.down();
  await pg.mouse.move(db.x + db.width / 2, db.y + db.height / 2, { steps: 12 });
  await pg.mouse.up();
  await wait(800);
  const nb = await pg.locator('.mm-topic', { hasText: 'Keyboard idea' }).first().boundingBox();
  step('drag and drop moves a topic to a new parent', Math.abs(nb.y - sb.y) > 5 || Math.abs(nb.x - sb.x) > 5);

  // 10. layouts, outline, presentation
  const layout = async (name) => { await pg.locator('button[aria-label="Map layout"], button[aria-label="شكل الخريطة"]').click(); await pg.getByRole('radio', { name }).click(); await wait(700); };
  await layout(/Org chart|هيكل تنظيمي/);
  await pg.screenshot({ path: `${OUT}/04-org-chart.png` });
  step('org-chart layout', (await topics()) > 10);
  await layout(/Balanced map|خريطة متوازنة/);
  await pg.locator('nav[aria-label] button').first().click();
  await wait(400);
  step('outline panel lists the topics', (await pg.locator('[data-outline]').count()) >= before);
  await pg.locator('nav[aria-label] button').first().click();
  await pg.locator('button[title="عرض تقديمي"], button[title="Present"]').click();
  await wait(700);
  await pg.keyboard.press('ArrowRight');
  await wait(600);
  step('presentation mode steps through branches', (await pg.locator('.mm-canvas').innerText()).includes('2/'));
  await pg.keyboard.press('Escape');
  await wait(600);

  // 11. generate Kotlin from a program template
  await pg.goto(BASE + '#/templates');
  await pg.getByRole('tab', { name: /هياكل برامج|Program maps/ }).click();
  await pg.locator('button.card').nth(3).click();
  await pg.waitForSelector('.mm-topic', { timeout: 15000 });
  await pg.getByRole('button', { name: /^(Generate code|توليد الكود) \(/ }).click();
  const dlg = pg.getByRole('dialog');
  await dlg.getByRole('radio', { name: /Kotlin/ }).click();
  await wait(1000);
  step('map → Kotlin code generation', (await dlg.locator('.cm-content').first().innerText()).includes('fun main()'));
  await pg.screenshot({ path: `${OUT}/05-generate.png` });
  await pg.keyboard.press('Escape');
  await wait(300);

  // 11b. the same map as a web page with its stylesheet, previewed live
  await pg.getByRole('button', { name: /^(Generate code|توليد الكود) \(/ }).click();
  await pg.getByRole('dialog').getByRole('radio', { name: /HTML/ }).click();
  await wait(1000);
  const tabs = await pg.getByRole('dialog').getByRole('tab').allInnerTexts();
  await pg.getByRole('dialog').getByRole('button', { name: /^Preview$|^معاينة$/ }).click();
  await wait(800);
  const frame = pg.frameLocator('[role=dialog] iframe');
  step('map → HTML page + CSS, with a live preview', tabs.includes('index.html') && tabs.includes('style.css') && (await frame.locator('h1').innerText()).length > 0);
  await pg.keyboard.press('Escape');
  await wait(300);

  // 11c. "Map from code" asks for the language first, e.g. an HTML page with its preview
  await pg.goto(BASE + '#/dashboard');
  await pg.getByRole('button', { name: /خريطة من كود|Map from code/ }).click();
  await pg.getByRole('radio', { name: 'HTML' }).click();
  await pg.getByRole('button', { name: /ابدأ بمثال|Start with an example/ }).click();
  await pg.waitForURL('**/#/workspace/**');
  await pg.waitForSelector('.mm-topic', { timeout: 15000 });
  await pg.getByRole('button', { name: /^(Preview|معاينة)$/ }).first().click();
  await wait(1000);
  {
    // the example is a small site: page, stylesheet and script linked together and working in the preview
    const fr = pg.frameLocator('main iframe');
    const h1 = await fr.locator('h1').innerText();
    const bg = await fr.locator('.site-header').evaluate((e) => getComputedStyle(e).backgroundColor);
    await fr.locator('#name').fill('Sara'); await fr.locator('button.buy').click(); await wait(400);
    const msg = await fr.locator('#message').innerText();
    step('HTML project: language chosen up front, map of elements and live preview (page + CSS + JS)', (await pg.locator('header').innerText()).includes('HTML') && h1 === 'Sweet Bakery' && bg === 'rgb(194, 65, 12)' && msg.includes('Thank you, Sara'), `${h1} | ${bg} | ${msg}`);
  }

  // 12. export PNG
  await pg.goto(BASE + '#/templates');
  await pg.locator('button.card').first().click();
  await pg.waitForSelector('.mm-topic');
  await more();
  await pg.getByRole('menu').getByRole('button', { name: /تصدير|Export/ }).click();
  try {
    const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 25000 }), pg.getByRole('dialog').getByRole('button', { name: /PNG/ }).first().click()]);
    const file = await dl.path();
    const sig = fs.readFileSync(file).subarray(0, 8).toString('hex');
    step('export map as PNG', sig === '89504e470d0a1a0a', `${fs.statSync(file).size} bytes`);
  } catch (e) { step('export map as PNG', false, String(e).slice(0, 120)); }
  await pg.keyboard.press('Escape');
  await wait(300);

  // 12b. idea maps have no code file, so the export list offers no "Code" item
  await pg.goto(BASE + '#/templates');
  await pg.locator('button.card').first().click();
  await pg.waitForSelector('.mm-topic');
  await more();
  await pg.getByRole('menu').getByRole('button', { name: /تصدير|Export/ }).click();
  const items = (await pg.getByRole('dialog').getByRole('button').allInnerTexts()).map((x) => x.split('\n')[0]);
  step('export list has no dead "Code" item for idea maps', !items.includes('Code') && items.includes('PNG'));
  await pg.keyboard.press('Escape');
  await wait(300);

  // 13. English is the default UI language; dark mode and the optional Arabic UI
  step('English is the default interface language', await pg.evaluate(() => document.documentElement.lang === 'en' && document.documentElement.dir === 'ltr'));
  await more();
  await pg.getByRole('button', { name: /الوضع الليلي|Dark mode/ }).click();
  await wait(300);
  await pg.screenshot({ path: `${OUT}/06-dark.png` });
  await more();
  await pg.getByRole('button', { name: 'العربية' }).click();
  await wait(500);
  const rtl = await pg.evaluate(() => document.documentElement.classList.contains('dark') && document.documentElement.dir === 'rtl');
  await more();
  await pg.getByRole('button', { name: 'English' }).click();
  await wait(500);
  step('dark mode and optional Arabic (RTL) interface', rtl && await pg.evaluate(() => document.documentElement.dir === 'ltr'));

  // 13b. without the server the account pages say so before the user fills the form
  await pg.goto(BASE + '#/signup');
  await wait(1200);
  step('sign-up explains that accounts need the server', (await pg.locator('[role=status]').innerText()).includes('Accounts are not available here') && await pg.getByRole('button', { name: 'Create account', exact: true }).isDisabled());

  // 13c. human-testing regressions: Tab right after creating an idea map adds a subtopic (it used to leave the map)
  await pg.goto(BASE + '#/projects');
  await wait(800);
  await pg.getByRole('button', { name: /New idea map/ }).click();
  await pg.waitForURL(/workspace/);
  await wait(1200);
  await pg.keyboard.press('Tab'); await pg.keyboard.type('Flights'); await pg.keyboard.press('Enter');
  await wait(500);
  step('Tab works at once on a new idea map', pg.url().includes('workspace') && (await pg.locator('[data-key]', { hasText: 'Flights' }).count()) === 1);

  // 13d. editing an HTML element on the map keeps its tag and attributes
  await pg.goto(BASE + '#/projects');
  await wait(800);
  await pg.getByRole('button', { name: /Map from code/ }).click(); await wait(300);
  await pg.getByRole('radio', { name: /HTML/ }).click();
  await pg.getByRole('button', { name: /Start with an empty file/ }).click();
  await pg.waitForURL(/workspace/); await wait(1200);
  const ed = pg.locator('.cm-content').first();
  await ed.click(); await pg.keyboard.press('Control+a');
  await pg.keyboard.insertText('<!DOCTYPE html>\n<html>\n<body>\n  <h1 class="big">Sweet Bakery</h1>\n</body>\n</html>');
  await wait(1500);
  await pg.locator('[data-key]', { hasText: 'Sweet Bakery' }).first().dblclick(); await wait(300);
  await pg.keyboard.press('Control+a'); await pg.keyboard.type('<h1> Sweet Home Bakery'); await pg.keyboard.press('Enter'); await wait(1000);
  if (await pg.getByRole('button', { name: 'Apply change' }).count()) { await pg.getByRole('button', { name: 'Apply change' }).click(); await wait(800); }
  step('editing an HTML element topic keeps its markup', (await ed.innerText()).includes('<h1 class="big">Sweet Home Bakery</h1>'));

  // 13e. a program that reads input asks for it in the output, like a terminal: every answer continues the run
  await pg.goto(BASE + '#/projects'); await wait(800);
  await pg.getByRole('button', { name: /Map from code/ }).click(); await wait(300);
  await pg.getByRole('radio', { name: /JavaScript/ }).click();
  await pg.getByRole('button', { name: /Start with an empty file/ }).click();
  await pg.waitForURL(/workspace/); await wait(1200);
  const ed2 = pg.locator('.cm-content').first();
  await ed2.click(); await pg.keyboard.press('Control+a');
  await pg.keyboard.insertText('let total = 0;\nwhile (true) {\n  const v = prompt("Number (0 to stop): ");\n  if (Number(v) === 0) break;\n  total += Number(v);\n}\nconsole.log("Total: " + total);\n');
  await wait(800);
  await pg.getByRole('button', { name: /^Run/ }).first().click(); await wait(1000);
  const asked = await pg.evaluate(() => document.activeElement?.id === 'program-answer' && document.querySelector('pre[aria-live]').textContent.includes('Number (0 to stop): '));
  for (const v of ['4', '5', '0']) { await pg.keyboard.type(v); await pg.keyboard.press('Enter'); await wait(700); }
  const term = await pg.locator('pre[aria-live]').innerText();
  step('a program reading input in a loop: each question waits in the output, the answers continue the run', asked && term.includes('Number (0 to stop): 4\nNumber (0 to stop): 5\nNumber (0 to stop): 0\nTotal: 9'), term.slice(0, 200));

  // 13e2. Python: a menu loop with input() runs like a terminal; errors read as in Python
  await pg.goto(BASE + '#/projects'); await wait(800);
  await pg.getByRole('button', { name: /Map from code/ }).click(); await wait(300);
  await pg.getByRole('radio', { name: 'Python', exact: true }).click();
  await pg.getByRole('button', { name: /Start with an empty file/ }).click();
  await pg.waitForURL(/workspace/); await wait(1200);
  {
    const ed = pg.locator('.cm-content').first();
    await ed.click(); await pg.keyboard.press('Control+a');
    await pg.keyboard.insertText([
      'while True:', '    choice = input("Choose (1 = add, 5 = exit): ")', '    if choice == "5":', '        print("Goodbye!")', '        break',
      '    try:', '        a = float(input("First: "))', '        b = float(input("Second: "))', '    except ValueError:', '        print("Numbers only.")', '        continue',
      '    print("Result:", a + b, end="")', '    print(" (done)")', '',
    ].join('\n'));
    await wait(900);
    await pg.getByRole('button', { name: /^Run/ }).first().click();
    await pg.locator('#program-answer').waitFor({ timeout: 90000 });
    for (const v of ['1', 'x', '1', '2', '3', '5']) {
      await pg.keyboard.type(v); await pg.keyboard.press('Enter');
      await pg.waitForFunction(() => document.querySelector('#program-answer') || /Goodbye/.test(document.querySelector('pre[aria-live]').textContent), null, { timeout: 20000 });
    }
    const term = await pg.locator('pre[aria-live]').innerText();
    await ed.click(); await pg.keyboard.press('Control+a');
    await pg.keyboard.insertText('def f(x):\n    return 10 / x\n\nprint(f(0))\n'); await wait(900);
    await pg.getByRole('button', { name: /^Run/ }).first().click();
    await pg.waitForFunction(() => /ZeroDivisionError/.test(document.querySelector('pre[aria-live]').textContent), null, { timeout: 20000 });
    const err = await pg.locator('pre[aria-live]').innerText();
    step('Python: a menu loop asks each question in the output and goes on with the answers; errors show the program\'s lines',
      term.includes('Choose (1 = add, 5 = exit): 1\nFirst: x\nNumbers only.\nChoose (1 = add, 5 = exit): 1\nFirst: 2\nSecond: 3\nResult: 5.0 (done)\nChoose (1 = add, 5 = exit): 5\nGoodbye!')
        && /File "main\.py", line 4, in <module>[\s\S]*File "main\.py", line 2, in f[\s\S]*ZeroDivisionError: division by zero/.test(err) && !/<exec>/.test(err),
      term.slice(0, 300) + ' | ' + err.slice(0, 200));
  }

  // 13f. Mindomo-style: double-click just below a topic adds a subtopic, beside it a sibling
  await pg.goto(BASE + '#/projects'); await wait(800);
  await pg.getByRole('button', { name: /New idea map/ }).click();
  await pg.waitForURL(/workspace/); await wait(1200);
  {
    let c = await pg.locator('[data-key]').first().boundingBox();
    await pg.mouse.dblclick(c.x + c.width / 2, c.y + c.height + 18); await wait(400);
    await pg.keyboard.type('total = 3'); await pg.keyboard.press('Enter'); await wait(400);
    c = await pg.locator('[data-key]', { hasText: 'total = 3' }).boundingBox();
    await pg.mouse.dblclick(c.x + c.width + 24, c.y + c.height / 2); await wait(400);
    await pg.keyboard.type('print(total * 2)'); await pg.keyboard.press('Enter'); await wait(500);
    step('double-click below a topic adds a subtopic, beside it a sibling', (await pg.locator('[data-key]').count()) === 3 && (await pg.locator('[data-key]', { hasText: 'print(total * 2)' }).count()) === 1);
    // 13g. Run works on an idea map (in JavaScript here: Python needs the internet)
    await pg.getByRole('button', { name: /^Generate code in:/ }).click();
    await pg.getByRole('menuitemradio', { name: /JavaScript/ }).click(); await wait(300);
    await pg.getByRole('button', { name: /^Run \(/ }).click(); await wait(1500);
    step('Run on an idea map shows the output', (await pg.locator('pre[aria-live]').innerText()).includes('6'));
  }

  // 13h. code maps: adding under a topic that cannot hold code puts the code after it; typing adds code
  await pg.goto(BASE + '#/projects'); await wait(800);
  await pg.getByRole('button', { name: /Map from code/ }).click(); await wait(300);
  await pg.getByRole('radio', { name: 'JavaScript', exact: true }).click();
  await pg.getByRole('button', { name: /Start with an empty file/ }).click();
  await pg.waitForURL(/workspace/); await wait(1200);
  {
    const ed3 = pg.locator('.cm-content').first();
    await ed3.click(); await pg.keyboard.press('Control+a');
    await pg.keyboard.insertText('const price = 4;\nconsole.log(price * 2);\n');
    await wait(1500);
    await pg.locator('[data-key]', { hasText: /price.*= 4/ }).first().click(); await wait(300);
    await pg.keyboard.press('Tab'); await wait(300);
    await pg.keyboard.type('console.log("added")'); await pg.keyboard.press('Enter'); await wait(1500);
    const txt = await ed3.innerText();
    step('code maps: Tab under a statement adds code right after it', /const price = 4;\s*console\.log\("added"\);\s*console\.log\(price \* 2\)/.test(txt), txt.replace(/\n/g, ' | ').slice(0, 120));
    await pg.locator('[data-key]', { hasText: 'price * 2' }).first().click(); await wait(900);
    await pg.keyboard.type('let done = true');
    await pg.keyboard.press('Enter'); await wait(1500);
    const txt2 = await ed3.innerText();
    if (process.env.DEBUG_SHOTS && !/let done/.test(txt2)) await pg.screenshot({ path: process.env.DEBUG_SHOTS + '/typing-fail.png' });
    step('code maps: just typing on a selected topic adds code after it', /console\.log\(price \* 2\);\s*let done = true;/.test(txt2), txt2.replace(/\n/g, ' | ').slice(0, 160));
  }

  // 13i. Java runs in the browser (translated to JavaScript)
  await pg.goto(BASE + '#/projects'); await wait(800);
  await pg.getByRole('button', { name: /Map from code/ }).click(); await wait(300);
  await pg.getByRole('radio', { name: 'Java', exact: true }).click();
  await pg.getByRole('button', { name: /Start with an example/ }).click();
  await pg.waitForURL(/workspace/); await wait(1800);
  await pg.getByRole('button', { name: /^Run/ }).first().click(); await wait(1500);
  step('Java runs in the browser with the right output', (await pg.locator('pre[aria-live]').innerText()).includes('f(5) = 120\nDivision error'));

  // 13j. HTML: the attributes card edits and adds attributes
  await pg.goto(BASE + '#/projects'); await wait(800);
  await pg.getByRole('button', { name: /Map from code/ }).click(); await wait(300);
  await pg.getByRole('radio', { name: /HTML/ }).click();
  await pg.getByRole('button', { name: /Start with an empty file/ }).click();
  await pg.waitForURL(/workspace/); await wait(1200);
  {
    const ed4 = pg.locator('.cm-content').first();
    await ed4.click(); await pg.keyboard.press('Control+a');
    await pg.keyboard.insertText('<!DOCTYPE html>\n<html>\n<head>\n  <meta name="viewport" content="width=device-width">\n</head>\n</html>\n');
    await wait(1500);
    const shown = await pg.locator('[data-key]', { hasText: 'content="width=device-width"' }).count();
    await pg.locator('[data-key]', { hasText: 'viewport' }).first().click(); await wait(400);
    await pg.getByRole('textbox', { name: 'Value of content' }).fill('width=device-width, initial-scale=1');
    await pg.getByRole('button', { name: 'Add attribute' }).click();
    await pg.getByRole('textbox', { name: 'Attribute name' }).last().fill('data-x');
    await pg.getByRole('textbox', { name: /Value of/ }).last().fill('1');
    await pg.getByRole('button', { name: 'Save' }).click(); await wait(1500);
    step('HTML attributes are shown on the topic and edited in its card', shown === 1 && (await ed4.innerText()).includes('<meta name="viewport" content="width=device-width, initial-scale=1" data-x="1">'));
  }

  // 13k. the function card: add a parameter (and its value in the calls), rename — the code follows
  await pg.goto(BASE + '#/projects'); await wait(800);
  await pg.getByRole('button', { name: /Map from code/ }).click(); await wait(300);
  await pg.getByRole('radio', { name: /^Python/ }).click();
  await pg.getByRole('button', { name: /Start with an example/ }).click();
  await pg.waitForURL(/workspace/); await wait(1800);
  {
    await pg.locator('[data-key]', { hasText: 'classify(' }).first().click(); await wait(400);
    await pg.getByRole('button', { name: 'Add parameter' }).click();
    await pg.getByRole('textbox', { name: 'Parameter name' }).last().fill('pass_mark');
    await pg.getByRole('textbox', { name: /Type of/ }).last().fill('int');
    await pg.getByRole('textbox', { name: /Call value for/ }).last().fill('60');
    await pg.getByRole('textbox', { name: 'Function name' }).fill('grade');
    await pg.getByRole('button', { name: /Save to code/ }).click(); await wait(2500);
    const code = await pg.locator('.cm-content').first().innerText();
    step('function card: parameters, calls and name change in the code', code.includes('def grade(score: float, pass_mark: int) -> str:') && code.includes('grade(avg, 60)') && !code.includes('classify('));
  }

  // 13l. HTML + CSS + JS from the element card: a new class with its style rule, and a click handler
  await pg.goto(BASE + '#/projects'); await wait(800);
  await pg.getByRole('button', { name: /Map from code/ }).click(); await wait(300);
  await pg.getByRole('radio', { name: /HTML/ }).click();
  await pg.getByRole('button', { name: /Start with an empty file/ }).click();
  await pg.waitForURL(/workspace/); await wait(1200);
  {
    const ed5 = pg.locator('.cm-content').first();
    await ed5.click(); await pg.keyboard.press('Control+a');
    await pg.keyboard.insertText('<!DOCTYPE html>\n<html>\n<head>\n  <title>Shop</title>\n</head>\n<body>\n  <button>Buy now</button>\n</body>\n</html>\n');
    await wait(1500);
    await pg.locator('[data-key]', { hasText: 'Buy now' }).first().click(); await wait(500);
    await pg.getByRole('tab', { name: /Style/ }).click();
    // a new style for a new class, written in a new stylesheet linked to the page
    await pg.getByRole('combobox', { name: 'Scope' }).selectOption('class');
    await pg.getByRole('textbox', { name: 'Class', exact: true }).fill('buy');
    await pg.getByRole('combobox', { name: 'CSS property' }).last().fill('background');
    await pg.getByRole('textbox', { name: /Value of background/ }).last().fill('#e07a2f');
    await pg.getByRole('button', { name: /^Add \.buy/ }).click(); await wait(1300);
    await pg.getByRole('tab', { name: /Behaviour/ }).click();
    await pg.getByRole('button', { name: 'Change text' }).click();
    await pg.getByRole('button', { name: /^Add #/ }).click(); await wait(1300);
    await pg.getByRole('button', { name: /^Preview/ }).first().click(); await wait(1500);
    const btn = pg.frameLocator('iframe').first().locator('button');
    const bg = await btn.evaluate((e) => getComputedStyle(e).backgroundColor);
    await btn.click(); await wait(300);
    step('element card links HTML, CSS and JavaScript (preview shows the style and runs the handler)', bg === 'rgb(224, 122, 47)' && (await btn.innerText()) === 'Done!', bg);
  }

  // 13l2. class inspector: a rule two buttons share is edited once where it is written; a copy of a component; pick in the preview
  await pg.goto(BASE + '#/projects'); await wait(800);
  await pg.getByRole('button', { name: /Map from code/ }).click(); await wait(300);
  await pg.getByRole('radio', { name: /HTML/ }).click();
  await pg.getByRole('button', { name: /Start with an empty file/ }).click();
  await pg.waitForURL(/workspace/); await wait(1200);
  {
    const ed = pg.locator('.cm-content').first();
    await ed.click(); await pg.keyboard.press('Control+a');
    await pg.keyboard.insertText('<!DOCTYPE html>\n<html>\n<head>\n  <style>\n    /* buttons */\n    .btn { color: white; background: #e07a2f; }\n  </style>\n</head>\n<body>\n  <div class="card" id="c1">\n    <button class="btn" id="buy">Buy</button>\n  </div>\n  <div class="card">\n    <button class="btn">Later</button>\n  </div>\n</body>\n</html>\n');
    await wait(1500);
    await pg.locator('[data-key]', { hasText: 'Buy' }).first().click(); await wait(500);
    const card = pg.locator('.pill', { hasText: 'Element card' }).first();
    await card.getByRole('button', { name: '.btn', exact: true }).click(); await wait(400);
    const shared = (await card.innerText()).includes('Shared by 2 elements');
    await card.getByRole('button', { name: 'Edit' }).first().click(); await wait(200);
    await card.getByRole('textbox', { name: /Value of color/ }).first().fill('black');
    await card.getByRole('button', { name: /Save for all 2/ }).click(); await wait(1200);
    const html1 = await ed.innerText();
    step('class inspector edits a shared rule once, where it is written (comment kept, no copy)',
      shared && html1.includes('    /* buttons */\n    .btn { color: black; background: #e07a2f; }') && (html1.match(/\.btn \{/g) || []).length === 1, html1.slice(0, 160));
    await pg.locator('[data-key]', { hasText: /div#c1/ }).first().click(); await wait(500);
    await card.getByRole('tab', { name: /Component/ }).click(); await wait(200);
    await card.getByRole('button', { name: /Extract as a component/ }).click(); await wait(300);
    await card.getByRole('button', { name: /^Insert$/ }).click(); await wait(1300);
    const html2 = await ed.innerText();
    step('component copy: inserted after the original with its own ids, CSS not repeated',
      /<\/div>\n {2}<div class="card" id="c1-2">\n {4}<button class="btn" id="buy-2">Buy<\/button>/.test(html2) && (html2.match(/\.btn \{/g) || []).length === 1, html2.slice(200, 420));
    await pg.getByRole('button', { name: /^Preview/ }).first().click(); await wait(1500);
    await pg.getByRole('button', { name: /^Pick/ }).click(); await wait(300);
    await pg.frameLocator('iframe').first().locator('button', { hasText: 'Later' }).click(); await wait(800);
    step('pick in the preview selects the element on the map', (await pg.locator('.mm-topic.is-sel').innerText().catch(() => '')).includes('Later'));
  }

  // 13l3. one page, three languages wherever they are written: <style> / <script> as CSS and JavaScript topics,
  // a rename in the script that follows into onclick="", the language and relations views, show-on-map links
  await pg.goto(BASE + '#/projects'); await wait(800);
  await pg.getByRole('button', { name: /Map from code/ }).click(); await wait(300);
  await pg.getByRole('radio', { name: /HTML/ }).click();
  await pg.getByRole('button', { name: /Start with an empty file/ }).click();
  await pg.waitForURL(/workspace/); await wait(1200);
  {
    const ed = pg.locator('.cm-content').first();
    await ed.click(); await pg.keyboard.press('Control+a');
    await pg.keyboard.insertText('<!DOCTYPE html>\n<html>\n<head>\n  <style>\n    .btn { color: white; }\n  </style>\n</head>\n<body>\n  <button class="btn" onclick="bump()">Buy</button>\n  <script>\n    function bump() {\n      document.title = "x";\n    }\n  </script>\n</body>\n</html>\n');
    await wait(1500);
    await pg.locator('[data-key]', { hasText: 'CSS · 1 rule' }).first().click(); await wait(500);
    const items = await pg.locator('[data-embed-topic]').count();
    await pg.locator('[data-embed-topic]').first().click(); await wait(500);
    const selRule = await pg.locator('.mm-topic.is-sel').innerText().catch(() => '');
    step('<style> is read as CSS: its card lists the rule and declaration, a click selects the rule topic', items >= 2 && selRule.includes('.btn'), `${items} | ${selRule}`);
    // rename the function from its topic: the script and the onclick="" follow
    await pg.locator('[data-key]', { hasText: 'JavaScript · 1 function' }).first().click(); await wait(400);
    await pg.locator('[data-embed-topic]').first().click(); await wait(500);
    await pg.keyboard.press('F2'); await wait(200);
    await pg.keyboard.press('Control+a'); await pg.keyboard.type('grow'); await pg.keyboard.press('Enter'); await wait(1600);
    const pending = pg.getByRole('button', { name: /^Apply/ });
    if (await pending.count()) { await pending.first().click(); await wait(1200); }
    const code = await ed.innerText();
    step('renaming a <script> function from the map renames it in the script and in onclick=""', code.includes('function grow()') && code.includes('onclick="grow()"') && !code.includes('bump'), code.slice(120, 300));
    // views
    await pg.getByRole('button', { name: /^Page view/ }).click(); await wait(200);
    await pg.locator('[data-view="language"]').click(); await wait(900);
    const groups = await Promise.all(['html', 'css', 'js'].map((x) => pg.locator(`.mm-topic[data-id$="::view:${x}"]`).count()));
    step('language view groups the page code by language', groups.every((c) => c > 0), groups.join(','));
    await pg.getByRole('button', { name: /^Page view/ }).click(); await wait(200);
    await pg.locator('[data-view="relations"]').click(); await wait(900);
    const rels = await pg.locator('.mm-rel-code').count();
    const sels = await pg.locator('.mm-topic', { hasText: /^\.btn$/ }).count();
    step('relations view draws arrows read from the code (class → rule, onclick → function)', rels >= 2 && sels > 0, `${rels} arrows`);
    await pg.getByRole('button', { name: /^Page view/ }).click(); await wait(200);
    await pg.locator('[data-view="source"]').click(); await wait(900);
    // the element card: Style tab → the rule's pin selects it on the map
    await pg.locator('[data-key]', { hasText: 'Buy' }).first().click(); await wait(500);
    await pg.getByRole('tab', { name: /Style/ }).click(); await wait(300);
    await pg.locator('[data-map-link]').first().click(); await wait(600);
    const sel2 = await pg.locator('.mm-topic.is-sel').innerText().catch(() => '');
    step('a CSS rule in the element card opens its topic on the map', sel2.includes('.btn'), sel2);
  }

  // 13m. an HTML developer's session: page skeleton, list items from plain text, escaped text, a submit handler in the preview
  await pg.goto(BASE + '#/projects'); await wait(800);
  await pg.getByRole('button', { name: /Map from code/ }).click(); await wait(300);
  await pg.getByRole('radio', { name: /HTML/ }).click();
  await pg.getByRole('button', { name: /Start with an empty file/ }).click();
  await pg.waitForURL(/workspace/); await wait(1500);
  {
    const ed6 = pg.locator('.cm-content').first();
    const skeleton = (await ed6.innerText()).includes('<!DOCTYPE html>') && (await ed6.innerText()).includes('<body>');
    await pg.getByRole('button', { name: 'Fit to screen' }).last().click(); await wait(400);
    await pg.locator('[data-key]', { hasText: /^<body>/ }).first().click(); await wait(400);
    await pg.keyboard.press('Tab'); await wait(300);
    await pg.keyboard.type('<form id="f"></form>'); await pg.keyboard.press('Enter'); await wait(1500);
    await pg.locator('[data-key]', { hasText: /<form/ }).first().click(); await wait(400);
    await pg.keyboard.press('Tab'); await wait(300);
    await pg.keyboard.type('<button>Send</button>'); await pg.keyboard.press('Enter'); await wait(1500);
    await pg.locator('[data-key]', { hasText: /<body>/ }).first().click(); await wait(400);
    await pg.keyboard.press('Tab'); await wait(300);
    await pg.keyboard.type('<ul></ul>'); await pg.keyboard.press('Enter'); await wait(1500);
    await pg.locator('[data-key]', { hasText: /<ul>/ }).first().click(); await wait(400);
    await pg.keyboard.press('Tab'); await wait(300);
    await pg.keyboard.type('Tea & cake'); await pg.keyboard.press('Enter'); await wait(1500);
    const html = await ed6.innerText();
    await pg.locator('[data-key]', { hasText: /<form/ }).first().click(); await wait(500);
    await pg.getByRole('tab', { name: /Behaviour/ }).click(); await wait(200);
    await pg.getByRole('textbox', { name: 'Event code' }).fill("document.body.dataset.sent = 'yes';");
    await pg.getByRole('button', { name: /^Add #f/ }).click(); await wait(1500);
    await pg.getByRole('button', { name: /^Preview/ }).first().click(); await wait(1500);
    const fr = pg.frameLocator('main iframe');
    await fr.locator('button').click(); await wait(500);
    const sent = await fr.locator('body').getAttribute('data-sent');
    step('HTML developer: skeleton, elements and list items from the map, escaped text, submit handler runs in the preview',
      skeleton && /<form id="f">\s*<button>Send<\/button>\s*<\/form>/.test(html) && html.includes('<li>Tea &amp; cake</li>') && sent === 'yes', `${skeleton} | ${sent} | ${html.replace(/\n/g, ' ').slice(180, 420)}`);
  }

  // 13n. a Java developer's session, only from the map: pick a kind, type into its card, Enter, go on with the keyboard
  await pg.goto(BASE + '#/projects'); await wait(800);
  await pg.getByRole('button', { name: /Map from code/ }).click(); await wait(300);
  await pg.getByRole('radio', { name: 'Java', exact: true }).click();
  await pg.getByRole('button', { name: /Start with an empty file/ }).click();
  await pg.waitForURL(/workspace/); await wait(1500);
  {
    const kind = async (label, key = 'Tab') => {
      await pg.keyboard.press(key); await wait(350);
      await pg.locator('.mm-toolbar .grid button').filter({ has: pg.locator('span.flex-1', { hasText: new RegExp(`^${label.replace(/[()]/g, '\\$&')}$`) }) }).first().click(); await wait(1400);
    };
    const type = async (...vals) => { for (let i = 0; i < vals.length; i++) { if (i) await pg.keyboard.press('Tab'); await pg.keyboard.press('Control+a'); await pg.keyboard.type(vals[i]); } await pg.keyboard.press('Enter'); await wait(1500); };
    await pg.locator('[data-key]').first().click(); await wait(300);
    await kind('Class');
    const focused = await pg.evaluate(() => document.activeElement?.getAttribute('aria-label'));
    await type('Shop');
    await kind('Main entry point');
    await kind('Variable'); await type('t', '3 + 4');
    await kind('If', 'Enter'); await type('t > 5');
    await kind('Print (output)'); await type('"Big: " + t');
    await kind('Read input', 'Enter'); await pg.keyboard.press('Escape'); await wait(200);
    if (await pg.getByRole('button', { name: 'Split', exact: true }).count()) { await pg.getByRole('button', { name: 'Split', exact: true }).click(); await wait(600); }
    const java = (await pg.locator('.cm-content').first().innerText()).replace(/\n{3,}/g, '\n\n');
    // the program reads input: the question waits in the output for the answer
    await pg.getByRole('button', { name: /^Run/ }).first().click(); await wait(1200);
    await pg.locator('#program-answer').fill('Sara'); await pg.keyboard.press('Enter'); await wait(1500);
    const out = await pg.locator('pre[aria-live]').innerText();
    step('Java from the map: the new topic\'s card is ready to type in, main() in one pick, imports added, it runs',
      focused === 'Class name' && /^import java\.util\.Scanner;\n\nclass Shop \{\n {4}public static void main\(String\[\] args\) \{\n {8}int t = 3 \+ 4;\n {8}if \(t > 5\) \{\n {12}System\.out\.println\("Big: " \+ t\);\n {12}Scanner scanner = new Scanner\(System\.in\);\n {12}System\.out\.print\("Your answer: "\);\n {12}String answer = scanner\.nextLine\(\);/.test(java) && out.includes('Big: 7\nYour answer: Sara'),
      `${focused} | ${out.slice(0, 60)} | ${java.replace(/\n/g, '⏎').slice(0, 400)}`);
  }

  // 13o. topics named like built-in object keys (a Java constructor) open their card instead of crashing the page
  {
    await pg.locator('.cm-content').first().click(); await pg.keyboard.press('Control+a');
    await pg.keyboard.insertText('class Shop {\n    private String name;\n\n    public Shop(String name) {\n        this.name = name;\n    }\n\n    Shop() {\n    }\n}\n'); await wait(1800);
    const ctor = pg.locator('[data-key]').filter({ hasText: 'constructor(name' }).first();
    await ctor.click(); await wait(900);
    const crashed = await pg.getByText('Something went wrong').count();
    const param = crashed ? '' : await pg.getByLabel('Parameter name').first().inputValue().catch(() => '');
    step('Java constructor topic opens its card (no crash)', !crashed && param === 'name', `crashed=${crashed} param=${param}`);
  }

  // 13p. CSS written in several places: the map follows typing, the rule card shows every place and gathers them,
  // the page's CSS is gathered in one file (the page looks the same), and CSS added from the map goes there
  await pg.goto(BASE + '#/projects'); await wait(800);
  await pg.getByRole('button', { name: /Map from code/ }).click(); await wait(300);
  await pg.getByRole('radio', { name: /HTML/ }).click();
  await pg.getByRole('button', { name: /Start with an empty file/ }).click();
  await pg.waitForURL(/workspace/); await wait(1500);
  {
    const ed7 = pg.locator('.cm-content').first();
    await ed7.click(); await pg.keyboard.press('Control+a');
    await pg.keyboard.insertText('<!DOCTYPE html>\n<html>\n<head>\n  <style>\n    .btn { color: white; background: teal; }\n  </style>\n  <style>\n    .btn { padding: 4px; }\n  </style>\n</head>\n<body>\n  <button class="btn" style="margin: 2px">Buy</button>\n</body>\n</html>\n');
    await wait(1600);
    await pg.locator('.cm-line', { hasText: '.btn { padding' }).click(); await pg.keyboard.press('End'); await pg.keyboard.press('ArrowLeft'); await pg.keyboard.press('ArrowLeft');
    await pg.keyboard.insertText(' border: 0;'); await wait(1600);
    const selTyped = await pg.locator('.mm-topic.is-sel').innerText().catch(() => '');
    const stillTyping = await pg.evaluate(() => !!document.activeElement?.closest('.cm-editor'));
    step('the map shows what is typed in the code at once, and selects it (the editor keeps the focus)', selTyped.includes('border: 0') && stillTyping, `${selTyped} | ${stillTyping}`);
    await pg.locator('.mm-topic', { hasText: /^\.btn/ }).first().click(); await wait(700);
    const result = await pg.locator('[data-result-prop]').allInnerTexts();
    step('the rule card shows the properties of the selector from every place it is written', result.length === 4 && result.some((x) => x.includes('padding')) && result.some((x) => x.includes('color')), result.join(' / ').replace(/\s+/g, ' '));
    await pg.locator('[data-gather-rule]').click(); await wait(500);
    await pg.locator('[data-gather-apply]').click(); await wait(1600);
    const code1 = await ed7.innerText();
    step('gathering a selector merges its rules into one (the empty <style> goes)', (code1.match(/\.btn \{/g) || []).length === 1 && (code1.match(/<style>/g) || []).length === 1 && code1.includes('border: 0'), code1.replace(/\n/g, ' ').slice(0, 220));
    await pg.getByRole('button', { name: /^More$/ }).last().click(); await wait(200);
    await pg.locator('[data-gather-open]').click(); await wait(400);
    await pg.locator('[data-gather-dialog] input[type=checkbox]').nth(1).check();
    await pg.locator('[data-gather-check]').click(); await wait(600);
    const rep = await pg.locator('[data-gather-report]').innerText();
    await pg.locator('[data-gather-apply]').click(); await wait(1800);
    const code2 = await ed7.innerText();
    const fileTopic = await pg.locator('.mm-topic', { hasText: /^style\.css/ }).count();
    step('gathering the page\'s CSS: <style> and style="" moved to style.css, linked, shown on the map', !code2.includes('<style>') && !code2.includes('style="') && code2.includes('href="style.css"') && code2.includes('id="buy"') && fileTopic > 0 && /Checked/.test(rep), rep.replace(/\s+/g, ' ').slice(0, 200));
    // a new style from the element card goes into the .btn rule already in style.css
    await pg.locator('.mm-topic', { hasText: 'Buy' }).first().click(); await wait(500);
    const card = pg.locator('.pill', { hasText: 'Element card' }).first();
    await card.getByRole('tab', { name: /Style/ }).click(); await wait(300);
    await card.getByRole('combobox', { name: 'CSS property' }).last().fill('font-weight');
    await card.getByRole('textbox', { name: /Value of font-weight/ }).last().fill('bold');
    await card.getByRole('button', { name: /^Add / }).last().click(); await wait(1600);
    // a rule added to the CSS group of the language view goes to style.css too
    await pg.getByRole('button', { name: /^Page view/ }).click(); await wait(200);
    await pg.locator('[data-view="language"]').click(); await wait(900);
    await pg.locator('.mm-topic[data-id$="::view:css"]').click(); await wait(500);
    await pg.keyboard.press('Tab'); await wait(400);
    await pg.keyboard.type('.note'); await pg.keyboard.press('Enter'); await wait(1800);
    const noteOnMap = await pg.locator('.mm-topic', { hasText: /^\.note/ }).count();
    await pg.getByRole('button', { name: /^Page view/ }).click(); await wait(200);
    await pg.locator('[data-view="source"]').click(); await wait(700);
    await pg.locator('.mm-topic', { hasText: /^\.btn/ }).first().click(); await wait(700);
    const props = await pg.locator('[data-rule-css] .label').first().innerText().catch(() => '');
    step('CSS added from the card and the map goes to the CSS home, into the existing rule — never a second .btn', noteOnMap > 0 && props.includes('(5)'), `${noteOnMap} | ${props}`);
  }

  // 14. dashboard lists the projects
  await pg.goto(BASE + '#/dashboard');
  await wait(900);
  step('dashboard lists the projects', (await pg.locator('article').count()) >= 3);
} catch (e) {
  step('scenario completed without exceptions', false, String(e).slice(0, 300));
}
step('no page errors', !errors.length, errors.join('; ').slice(0, 300));
await b.close();

const passed = results.filter((r) => r.ok).length;
fs.writeFileSync('e2e/acceptance-result.json', JSON.stringify({ results, passed, total: results.length }, null, 1));
console.log(`${passed}/${results.length} passed`);
process.exit(passed === results.length ? 0 : 1);
