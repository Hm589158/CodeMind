// Touch and phone acceptance scenario (iPhone 13 emulation with real touch events via CDP).
// Usage:  npm run build && npm run preview &   then   node e2e/touch.mjs [base_url]
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
const OUT = process.env.SHOTS || '/tmp/codemind-shots';
fs.mkdirSync(OUT, { recursive: true });
{
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'] });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  const cdp = await ctx.newCDPSession(p);
  const w = (ms) => p.waitForTimeout(ms);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) });
  const center = async (loc) => { const bb = await loc.boundingBox(); return [bb.x + bb.width / 2, bb.y + bb.height / 2]; };
  const visibleTopic = async (skip = 0, notText) => {
    const n = await p.locator('.mm-topic').count(); let seen = 0;
    for (let i = 1; i < n; i++) {
      const l = p.locator('.mm-topic').nth(i); const bb = await l.boundingBox();
      if (!bb) continue;
      const cx = bb.x + bb.width / 2, cy = bb.y + bb.height / 2;
      if (cx < 30 || cx > 360 || cy < 120 || cy > 560) continue;
      if (notText && (await l.innerText()).includes(notText)) continue;
      if (await p.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.mm-topic'), [cx, cy])) { if (seen++ === skip) return l; }
    }
    throw new Error('no visible topic');
  };
  const view = () => p.evaluate(() => document.querySelector('.mm-world').style.transform);
  const res = [];
  const ok = (n, v, d = '') => { res.push(v); console.log((v ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };

  await p.goto(BASE + '#/templates'); await w(1500);
  await p.locator('button.card').first().tap(); await w(2500);
  ok('tip shown for touch', (await p.locator('[role=note]').innerText()).includes('Double-tap'));
  ok('bottom nav present, side rail hidden', await p.locator('nav[aria-label="Panels"] button').count() >= 5);
  await p.screenshot({ path: OUT + '/touch-t1-map.png' });
  const topic = await visibleTopic(0);
  // tap selects
  let [x, y] = await center(topic);
  await touch('touchStart', [[x, y]]); await touch('touchEnd', []); await w(500);
  ok('tap selects a topic', await p.locator('.mm-topic.is-sel').count() === 1);
  ok('compact toolbar on phone', await p.locator('.mm-toolbar button[aria-label="More"]').count() === 1);
  await p.screenshot({ path: OUT + '/touch-t2-sel.png' });
  // double tap edits
  [x, y] = await center(topic);
  await touch('touchStart', [[x, y]]); await touch('touchEnd', []); await w(120);
  await touch('touchStart', [[x, y]]); await touch('touchEnd', []); await w(500);
  ok('double-tap edits', await p.locator('textarea.mm-edit').count() === 1);
  const fs = await p.locator('textarea.mm-edit').evaluate(e => parseFloat(getComputedStyle(e).fontSize));
  ok('editor font ≥ 16px (no iOS zoom)', fs >= 16, fs + 'px');
  await p.keyboard.press('Escape'); await w(400);
  // swipe on a topic pans the canvas (does not move the topic)
  const v0 = await view();
  [x, y] = await center(await visibleTopic(1));
  await touch('touchStart', [[x, y]]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [[x + i * 10, y + i * 6]]);
  await touch('touchEnd', []); await w(500);
  ok('swipe on a topic pans the map', (await view()) !== v0 && await p.locator('.mm-topic.is-drop').count() === 0);
  // long press opens the actions sheet
  [x, y] = await center(await visibleTopic(0));
  await touch('touchStart', [[x, y]]); await w(650); await touch('touchEnd', []); await w(500);
  ok('long-press opens the actions sheet', await p.locator('.sheet[role=menu]').count() === 1);
  await p.screenshot({ path: OUT + '/touch-t3-sheet.png' });
  await p.locator('.sheet').getByText('Add subtopic').tap(); await w(700);
  ok('sheet action adds a subtopic and starts editing', await p.locator('textarea.mm-edit').count() === 1);
  await p.keyboard.type('From the phone'); await p.keyboard.press('Enter'); await w(600);
  ok('typed topic appears', await p.locator('.mm-topic', { hasText: 'From the phone' }).count() === 1);
  {
    // the view pans just enough to show the new topic: its parent stays on screen
    const vw = p.viewportSize().width;
    const nb = await p.locator('.mm-topic', { hasText: 'From the phone' }).boundingBox();
    ok('a new topic is shown without throwing its parent off screen', nb && nb.x >= 0 && nb.x + nb.width <= vw && (await p.locator('.mm-topic').evaluateAll((els, w) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.right > 0 && r.left < w; }).length, vw)) >= 2);
  }
  // long press + drag moves a topic
  const src = p.locator('.mm-topic', { hasText: 'From the phone' });
  [x, y] = await center(src);
  const [tx, ty] = await center(p.locator('.mm-topic').nth(0));
  await touch('touchStart', [[x, y]]); await w(600);
  for (let i = 1; i <= 12; i++) {
    await touch('touchMove', [[x + (tx - x) * i / 12, y + (ty - y) * i / 12]]);
    // Android fires its own context menu during a long-press: it must not open the actions sheet mid-drag
    if (i === 3) await src.evaluate((el) => { const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 })); });
  }
  const sheetMidDrag = await p.locator('.sheet[role=menu]').count();
  await touch('touchEnd', []); await w(800);
  const nb = await src.boundingBox();
  ok('long-press + drag moves the topic, and the phone\'s own long-press menu does not open the actions sheet', sheetMidDrag === 0 && await p.locator('.sheet[role=menu]').count() === 0 && (Math.abs(nb.x + nb.width / 2 - x) > 5 || Math.abs(nb.y + nb.height / 2 - y) > 5), `sheet=${sheetMidDrag}`);
  // pinch zoom
  const z0 = await p.locator('.mm-bar').innerText();
  await touch('touchStart', [[150, 400], [240, 400]]);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [[150 - i * 10, 400], [240 + i * 10, 400]]);
  await touch('touchEnd', []); await w(500);
  const z1 = await p.locator('.mm-bar').innerText();
  ok('pinch zooms', z0 !== z1, `${z0.match(/\d+%/)} → ${z1.match(/\d+%/)}`);
  // double-tap background zooms in
  const z2 = await p.locator('.mm-bar').innerText();
  await touch('touchStart', [[60, 250]]); await touch('touchEnd', []); await w(100);
  await touch('touchStart', [[60, 250]]); await touch('touchEnd', []); await w(500);
  ok('double-tap background zooms', (await p.locator('.mm-bar').innerText()) !== z2);
  // panels open as bottom sheets
  await p.locator('nav[aria-label="Panels"] button').first().tap(); await w(600);
  ok('outline opens as a bottom sheet', await p.locator('aside.sheet-panel').count() === 1);
  await p.screenshot({ path: OUT + '/touch-t4-outline.png' });
  await p.mouse.click(180, 100); await w(400);
  ok('tapping the backdrop closes the sheet', await p.locator('aside.sheet-panel').count() === 0);
  // bottom bar fits the screen
  const bar = await p.locator('.mm-bar').boundingBox();
  ok('map bar fits the screen width', bar.x >= 0 && bar.x + bar.width <= 390, `${Math.round(bar.width)}px`);
  // code map on a phone: the add panel is on screen with every choice reachable, and adding works
  await p.goto(BASE + '#/projects'); await w(900);
  await p.getByRole('button', { name: /Map from code/ }).tap(); await w(300);
  await p.getByRole('radio', { name: /Python/ }).tap();
  await p.getByRole('button', { name: /Start with an example/ }).tap();
  await p.waitForURL(/workspace/); await w(1800);
  await p.locator('.mm-topic', { hasText: 'import math' }).tap(); await w(400);
  await p.getByRole('button', { name: /Add code/ }).first().tap(); await w(500);
  const panel = await p.getByRole('textbox', { name: 'New element' }).boundingBox();
  const vh = p.viewportSize().height;
  ok('code map: the add panel is fully on screen', !!panel && panel.y >= 0 && panel.y + panel.height <= vh);
  await p.getByRole('textbox', { name: 'New element' }).fill('print("added")'); await p.keyboard.press('Enter'); await w(1500);
  ok('code map: adding under a topic that cannot hold code works on a phone', await p.locator('.mm-topic', { hasText: 'print("added")' }).count() === 1);
  // a + handle adds once: selecting the parent again later must not add the same topic again
  {
    const parent = p.locator('.mm-topic', { hasText: /^class Student/ }).first();
    const pb0 = await parent.boundingBox(); await p.touchscreen.tap(pb0.x + 20, pb0.y + pb0.height / 2); await w(600);
    await p.locator('.mm-handle-child').first().tap(); await w(1500);
    for (let k = 0; k < 2; k++) { await p.keyboard.press('Escape'); await w(300); }
    const n0 = await p.locator('.mm-topic').count();
    for (let i = 0; i < 3; i++) {
      const cb = await p.locator('.mm-canvas').boundingBox();
      await p.touchscreen.tap(cb.x + cb.width - 15, cb.y + 90); await w(500);
      const pb = await parent.boundingBox(); await p.touchscreen.tap(pb.x + 20, pb.y + pb.height / 2); await w(1000);
      if (await p.locator('textarea.mm-edit').count()) { await p.keyboard.press('Escape'); await w(300); }
    }
    const n1 = await p.locator('.mm-topic').count();
    ok('selecting a topic again does not repeat the last add', n1 === n0, `${n0} → ${n1}`);
    await p.touchscreen.tap((await p.locator('.mm-canvas').boundingBox()).x + 375, 200); await w(400);
  }
  // tree layout: picked from the view menu, children are indented below; + right adds a subtopic, + below a sibling
  await p.locator('.mm-picker button').first().tap(); await w(300);
  await p.getByRole('menuitemradio', { name: 'Tree', exact: true }).tap(); await w(1000);
  const rootB = await p.locator('.mm-topic').first().boundingBox(), kidB = await p.locator('.mm-topic', { hasText: 'import math' }).boundingBox();
  ok('tree: topics are indented below the root', !!rootB && !!kidB && kidB.y > rootB.y + rootB.height - 2 && kidB.x > rootB.x);
  await p.locator('.mm-topic', { hasText: 'import math' }).tap(); await w(500);
  const at = await p.locator('.mm-handle').evaluateAll((els) => els.map((e) => e.className.match(/mm-handle-(child|sibling) mm-handle-at-(\w+)/)?.slice(1).join('@')));
  ok('tree: subtopic + on the right, sibling + below', at.includes('child@right') && at.some((x) => x?.startsWith('sibling@')), at.join(', '));
  const nTopics = await p.locator('.mm-topic').count();
  await p.locator('.mm-handle-sibling').tap(); await w(600);
  const box = p.getByRole('textbox', { name: 'New element' });
  if (await box.count()) { await box.fill('import os'); await p.keyboard.press('Enter'); } else { await p.keyboard.type('import os'); await p.keyboard.press('Enter'); }
  await w(1500);
  ok('tree: the sibling + adds a topic', (await p.locator('.mm-topic').count()) > nTopics);
  // top-down tree: children centred under their parent; a tap then a late click (some phones send it ~300 ms later,
  // after the map slid to show the topic) must not add anything
  await p.locator('.mm-picker button').first().tap(); await w(300);
  await p.getByRole('menuitemradio', { name: 'Top-down tree', exact: true }).tap(); await w(1000);
  {
    const boxes = await p.locator('.mm-topic').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
    ok('top-down tree: every topic is below the root', boxes.slice(1).every((b) => b.y > boxes[0].y + boxes[0].height - 2));
    let added = 0;
    for (let i = 0; i < 6; i++) {
      const tops = await p.locator('.mm-topic').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }).filter(([x, y]) => x > 20 && x < 370 && y > 130 && y < 520));
      const [x, y] = tops[(i * 5) % tops.length];
      const n0 = await p.locator('.mm-topic').count();
      await p.touchscreen.tap(x, y); await w(350);
      await p.evaluate(([x, y]) => document.elementFromPoint(x, y)?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y })), [x, y]);
      await w(600);
      if ((await p.locator('.mm-topic').count()) > n0 || (await p.locator('textarea.mm-edit, [aria-label="New element"]').count())) { added++; await p.keyboard.press('Escape'); await w(300); }
    }
    ok('a tap on a topic never adds one (late click after the map moved)', added === 0, `${added} added`);
  }
  // dashboard header
  await p.goto(BASE + '#/dashboard'); await w(1200);
  const hdr = await p.evaluate(() => document.querySelector('header').scrollWidth <= window.innerWidth);
  ok('page header fits on a phone', hdr);
  await p.locator('button[aria-label="Menu"]').tap(); await w(400);
  await p.screenshot({ path: OUT + '/touch-t5-menu.png' });
  // smallest phones: nothing may be wider than the screen
  const se = await b.newContext({ ...devices['iPhone SE'] });
  const sp = await se.newPage();
  for (const r of ['', 'dashboard', 'templates', 'learn', 'settings']) {
    await sp.goto(BASE + '#/' + r); await sp.waitForTimeout(1200);
    const wide = await sp.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1 && !e.closest('.mm-world, .cm-editor, .react-flow, [class*="overflow-x-auto"], .mm-scroll, pre, table'); }).length);
    ok(`iPhone SE: #/${r} fits the screen`, wide === 0, wide ? `${wide} elements too wide` : '');
  }
  // smallest phones inside the workspace: the topic toolbar, the language menu and the cards stay on screen
  {
    const inside = async (loc) => { const b = await loc.boundingBox(); return !!b && b.x >= -1 && b.x + b.width <= 321; };
    await sp.goto(BASE + '#/projects'); await sp.waitForTimeout(1000);
    await sp.getByRole('button', { name: /New idea map/ }).tap(); await sp.waitForURL(/workspace/); await sp.waitForTimeout(1200);
    await sp.locator('.mm-topic').first().tap(); await sp.waitForTimeout(300);
    await sp.getByRole('button', { name: /Subtopic/ }).first().tap(); await sp.waitForTimeout(300);
    await sp.keyboard.type('Plan'); await sp.keyboard.press('Enter'); await sp.waitForTimeout(500);
    await sp.locator('.mm-topic', { hasText: 'Plan' }).tap(); await sp.waitForTimeout(400);
    ok('iPhone SE: the topic toolbar fits the screen', await inside(sp.locator('.mm-toolbar .pill').first()));
    await sp.getByRole('button', { name: /^Generate code in/ }).tap(); await sp.waitForTimeout(400);
    ok('iPhone SE: the language menu fits the screen', await inside(sp.getByRole('menu').first()));
    await sp.keyboard.press('Escape'); await sp.mouse.click(5, 300);
    await sp.goto(BASE + '#/projects'); await sp.waitForTimeout(1000);
    await sp.getByRole('button', { name: /Map from code/ }).tap(); await sp.waitForTimeout(300);
    await sp.getByRole('radio', { name: /HTML/ }).tap(); await sp.getByRole('button', { name: /Start with an empty file/ }).tap();
    await sp.waitForURL(/workspace/); await sp.waitForTimeout(1800);
    await sp.getByRole('button', { name: 'Fit to screen' }).last().tap(); await sp.waitForTimeout(600);
    await sp.locator('.mm-topic', { hasText: /^<body>/ }).first().tap(); await sp.waitForTimeout(400);
    await sp.getByRole('button', { name: 'Element card' }).tap(); await sp.waitForTimeout(400);
    ok('iPhone SE: every tab of the element card is reachable', await inside(sp.getByRole('tab', { name: /Behaviour/ })));
  }
  await se.close();
  ok('no page errors', !errs.length, errs.join('; ').slice(0, 300));
  await b.close();
  const passed = res.filter(Boolean).length;
  console.log(`${passed}/${res.length} passed`);
  process.exit(passed === res.length ? 0 : 1);
}
