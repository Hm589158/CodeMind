// Phone control smoothness: does the map follow the finger exactly and keep up, on a slow phone?
// iPhone 13 emulation, real touch events through CDP, CPU 4× slower than this machine.
// Usage:  npm run build && npm run preview &   then   node e2e/smooth.mjs [base_url]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:4173/';
const THROTTLE = Number(process.env.CPU_THROTTLE || 4);

const b = await chromium.launch();
const ctx = await b.newContext({ ...devices['iPhone 13'] });
const p = await ctx.newPage();
const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
const cdp = await ctx.newCDPSession(p);
const w = (ms) => p.waitForTimeout(ms);
const res = [];
const ok = (n, v, d = '') => { res.push(v); console.log((v ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };
const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i, radiusX: 4, radiusY: 4, force: 1 })) });
const view = async () => {
  const t = await p.evaluate(() => document.querySelector('.mm-world').style.transform);
  const m = t.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\)\s*scale\(([-\d.]+)\)/);
  return m ? { x: +m[1], y: +m[2], k: +m[3] } : null;
};
const center = async (loc) => { const bb = await loc.boundingBox(); return [bb.x + bb.width / 2, bb.y + bb.height / 2]; };
/** a spot on the map background (no topic, no control) */
const emptySpot = (x0 = 40, x1 = 350) => p.evaluate(([x0, x1]) => {
  for (let y = 300; y < 560; y += 20) for (let x = x0; x < x1; x += 20) {
    const el = document.elementFromPoint(x, y);
    if (el && el.closest('.mm-canvas') && !el.closest('.mm-topic, .mm-ui, button')) return [x, y];
  }
  return null;
}, [x0, x1]);
/** frame timing and long tasks while a gesture runs */
const startMeter = () => p.evaluate(() => {
  const m = { frames: [], long: [] };
  const tick = (ts) => { m.frames.push(ts); if (!m.stop) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  m.obs = new PerformanceObserver((l) => { for (const e of l.getEntries()) m.long.push(e.duration); });
  try { m.obs.observe({ type: 'longtask' }); } catch { /* not supported */ }
  window.__meter = m;
});
const stopMeter = () => p.evaluate(() => {
  const m = window.__meter; m.stop = true; m.obs.disconnect();
  const gaps = m.frames.slice(1).map((t, i) => t - m.frames[i]).sort((a, b) => a - b);
  const p95 = gaps[Math.floor(gaps.length * 0.95)] || 0;
  return { frames: m.frames.length, p95: Math.round(p95), worst: Math.round(gaps[gaps.length - 1] || 0), longest: Math.round(Math.max(0, ...m.long)) };
});
/** a finger moving in 60 Hz steps */
async function swipe(from, to, steps = 24, fingers = 1) {
  const pts = (t) => fingers === 1 ? [[from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]] : null;
  await touch('touchStart', pts(0));
  for (let i = 1; i <= steps; i++) { await touch('touchMove', pts(i / steps)); await w(16); }
  await touch('touchEnd', []);
}

// ---- a big map (40 functions, about 300 topics) on a slow phone
await p.goto(BASE + '#/projects'); await w(800);
await p.getByRole('button', { name: /Map from code/ }).tap(); await w(300);
await p.getByRole('radio', { name: 'Python', exact: true }).tap();
await p.getByRole('button', { name: /Start with an empty file/ }).tap();
await p.waitForURL(/workspace/); await w(1200);
await p.getByRole('tab', { name: 'Code' }).tap(); await w(800);
await p.locator('.cm-content').first().tap(); await p.keyboard.press('Control+a');
await p.keyboard.insertText(Array.from({ length: 40 }, (_, i) => `def step${i}(items):\n    total = 0\n    for x in items:\n        if x > ${i}:\n            total += x\n    print(total)\n    return total\n`).join('\n'));
await w(2500);
await p.getByRole('tab', { name: 'Map' }).tap(); await w(2000);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
const topics = await p.locator('.mm-topic').count();
console.log(`map with ${topics} topics, CPU ${THROTTLE}× slower`);

// 1. pan: the map moves exactly with the finger and keeps the frame rate
{
  const s = await emptySpot();
  const v0 = await view();
  await startMeter();
  await swipe(s, [s[0] - 120, s[1] - 90], 30);
  const m = await stopMeter(); await w(300);
  const v1 = await view();
  const dx = v1.x - v0.x, dy = v1.y - v0.y;
  ok('pan follows the finger (±3 px)', Math.abs(dx + 120) <= 3 && Math.abs(dy + 90) <= 3, `moved ${Math.round(dx)}, ${Math.round(dy)} for −120, −90`);
  ok('pan keeps up: 95% of frames within 50 ms', m.p95 <= 50, `p95 ${m.p95} ms, worst ${m.worst} ms, ${m.frames} frames`);
  ok('pan: no task blocks the screen for 200 ms', m.longest < 200, `longest task ${m.longest} ms`);
  ok('panning does not scroll or zoom the page itself', await p.evaluate(() => window.scrollY === 0 && window.scrollX === 0 && (visualViewport?.scale ?? 1) === 1));
}

// 1b. a swipe that starts on a topic's text pans too
{
  const spot = await p.evaluate(() => {
    for (const el of document.querySelectorAll('.mm-topic span, .mm-topic div')) {
      const r = el.getBoundingClientRect();
      if (r.width < 30 || r.left < 60 || r.right > 330 || r.top < 200 || r.bottom > 560) continue;
      const x = r.left + Math.min(20, r.width / 2), y = r.top + r.height / 2;
      if (document.elementFromPoint(x, y) === el) return [x, y];
    }
    return null;
  });
  const v0 = await view();
  await swipe(spot, [spot[0] - 100, spot[1] - 40], 14);
  await w(300);
  const v1 = await view();
  ok('a swipe that starts on a topic\'s text pans the map', Math.abs(v1.x - v0.x + 100) <= 3 && Math.abs(v1.y - v0.y + 40) <= 3, `moved ${Math.round(v1.x - v0.x)}, ${Math.round(v1.y - v0.y)}`);
}

// 2. tiny finger jitter during a tap still selects (no accidental pan)
{
  const t = p.locator('.mm-topic').nth(2);
  const [x, y] = await center(t);
  const v0 = await view();
  const t0 = Date.now();
  await touch('touchStart', [[x, y]]); await touch('touchMove', [[x + 3, y + 2]]); await touch('touchMove', [[x + 4, y + 3]]); await touch('touchEnd', []);
  await p.locator('.mm-topic.is-sel').waitFor({ timeout: 2000 }).catch(() => {});
  const ms = Date.now() - t0;
  const v1 = await view();
  ok('a slightly shaky tap selects the topic', await p.locator('.mm-topic.is-sel').count() === 1);
  ok('a shaky tap does not move the map', Math.abs(v1.x - v0.x) < 1 && Math.abs(v1.y - v0.y) < 1);
  ok('selection shows quickly (< 300 ms on a slow phone)', ms < 300, `${ms} ms`);
}

// 3. pinch: zooms around the point between the fingers
{
  const s = await emptySpot(130, 260);
  const mid = [s[0], s[1]];
  const v0 = await view();
  const box = await p.locator('.mm-canvas').boundingBox(); // the map's transform is relative to its own box
  const worldMid = [(mid[0] - box.x - v0.x) / v0.k, (mid[1] - box.y - v0.y) / v0.k];
  await startMeter();
  const pair = (d) => [[mid[0] - d, mid[1]], [mid[0] + d, mid[1]]];
  await touch('touchStart', pair(30));
  for (let i = 1; i <= 20; i++) { await touch('touchMove', pair(30 + i * 1.5)); await w(16); }
  await touch('touchEnd', []);
  const m = await stopMeter(); await w(300);
  const v1 = await view();
  const after = [worldMid[0] * v1.k + v1.x + box.x, worldMid[1] * v1.k + v1.y + box.y];
  ok('pinch zooms by exactly the finger spread (×2)', Math.abs(v1.k / v0.k - 2) < 0.05, `×${(v1.k / v0.k).toFixed(2)}`);
  ok('pinch keeps the spot between the fingers under them (±12 px)', Math.hypot(after[0] - mid[0], after[1] - mid[1]) <= 12, `${Math.round(Math.hypot(after[0] - mid[0], after[1] - mid[1]))} px off`);
  ok('pinch keeps up: 95% of frames within 50 ms', m.p95 <= 50, `p95 ${m.p95} ms, worst ${m.worst} ms`);
  // pinch back out
  await touch('touchStart', pair(60));
  for (let i = 1; i <= 20; i++) { await touch('touchMove', pair(60 - i * 1.5)); await w(16); }
  await touch('touchEnd', []); await w(300);
  const v2 = await view();
  ok('pinch out zooms back', v2.k < v1.k * 0.75, `${v1.k.toFixed(2)} → ${v2.k.toFixed(2)}`);
}

// 4. long-press + drag: the topic follows the finger, the map stays still
{
  await p.getByRole('button', { name: 'Fit to screen' }).last().tap().catch(() => {}); await w(600);
  const n = await p.locator('.mm-topic').count();
  let t = null;
  for (let i = n - 1; i > 0 && !t; i--) {
    const l = p.locator('.mm-topic').nth(i); const bb = await l.boundingBox();
    if (bb && bb.x > 40 && bb.x + bb.width < 350 && bb.y > 200 && bb.y < 520) t = l;
  }
  const [x, y] = await center(t);
  const v0 = await view();
  await touch('touchStart', [[x, y]]); await w(650);
  const lifted = await p.locator('.mm-topic.is-lifted').count();
  await startMeter();
  for (let i = 1; i <= 20; i++) { await touch('touchMove', [[x + i * 2, y - i * 5]]); await w(16); }
  const ghost = await p.locator('.mm-drag').boundingBox().catch(() => null);
  const m = await stopMeter();
  await touch('touchEnd', []); await w(800);
  const v1 = await view();
  ok('long-press lifts the topic', lifted === 1);
  ok('the dragged topic follows the finger (±40 px)', !!ghost && Math.abs(ghost.x - (x + 40)) < 40 && Math.abs(ghost.y - (y - 100)) < 40, ghost ? `${Math.round(ghost.x - x - 40)}, ${Math.round(ghost.y - y + 100)} px off` : 'no ghost');
  ok('dragging a topic does not pan the map', Math.abs(v1.x - v0.x) < 1 && Math.abs(v1.y - v0.y) < 1);
  ok('drag keeps up: 95% of frames within 50 ms', m.p95 <= 50, `p95 ${m.p95} ms, worst ${m.worst} ms`);
  ok('long-press does not select page text', await p.evaluate(() => (getSelection()?.toString() || '') === ''));
}

// 5. editing by touch: double-tap edits, handles add topics, all without the page jumping
{
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await p.goto(BASE + '#/projects'); await w(800);
  await p.getByRole('button', { name: /New idea map/ }).tap(); await p.waitForURL(/workspace/); await w(1200);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  const root = p.locator('.mm-topic').first();
  const [x, y] = await center(root);
  await touch('touchStart', [[x, y]]); await touch('touchEnd', []); await w(400);
  const below = p.getByRole('button', { name: 'Add a subtopic' });
  ok('a selected topic shows a + handle', await below.count() === 1);
  await below.tap(); await w(500);
  ok('tapping + starts typing a new subtopic', await p.locator('textarea.mm-edit').count() === 1);
  await p.keyboard.type('Trip'); await p.keyboard.press('Enter'); await w(600);
  const trip = p.locator('.mm-topic', { hasText: 'Trip' });
  await trip.tap(); await w(400);
  const sib = p.getByRole('button', { name: 'Add a sibling topic' });
  ok('a subtopic shows + handles on both sides and below', await sib.count() === 2 && await below.count() === 1);
  await sib.first().tap(); await w(500);
  await p.keyboard.type('Budget'); await p.keyboard.press('Enter'); await w(600);
  const fit = async () => { await p.getByRole('button', { name: 'Fit to screen' }).last().tap(); await w(600); };
  await fit();
  await trip.tap(); await w(400);
  await below.tap(); await w(500);
  await p.keyboard.type('Train'); await p.keyboard.press('Enter'); await w(600);
  const map = await p.evaluate(() => [...document.querySelectorAll('.mm-topic')].map((e) => e.textContent.trim()));
  ok('+ beside adds a sibling, + below a subtopic', map.includes('Budget') && map.includes('Train') && map.length === 4, map.join(' · '));
  // double-tap beside a topic adds a sibling
  await fit();
  { const e = await emptySpot(); await touch('touchStart', [e]); await touch('touchEnd', []); await w(500); } // deselect: no handles in the way
  const [, ty] = await center(trip);
  const tb = await trip.boundingBox();
  const sx = tb.x + tb.width + 26;
  await touch('touchStart', [[sx, ty]]); await touch('touchEnd', []); await w(90);
  await touch('touchStart', [[sx, ty]]); await touch('touchEnd', []); await w(600);
  const editing = await p.locator('textarea.mm-edit').count();
  if (editing) { await p.keyboard.type('Hotel'); await p.keyboard.press('Enter'); await w(600); }
  ok('double-tap beside a topic adds a sibling', editing === 1 && await p.locator('.mm-topic', { hasText: 'Hotel' }).count() === 1);
  ok('the page never scrolled or zoomed while editing', await p.evaluate(() => window.scrollY === 0 && (visualViewport?.scale ?? 1) === 1));
}

// 6. code map: + adds the chosen kind straight away, the list only offers what fits
{
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await p.goto(BASE + '#/projects'); await w(800);
  await p.getByRole('button', { name: /Map from code/ }).tap(); await w(300);
  await p.getByRole('radio', { name: 'Python', exact: true }).tap();
  await p.getByRole('button', { name: /Start with an example/ }).tap();
  await p.waitForURL(/workspace/); await w(2000);
  await p.getByRole('button', { name: 'Fit to screen' }).last().tap(); await w(600);
  const stmt = p.locator('.mm-topic').filter({ hasText: /=/ }).first();
  await stmt.tap(); await w(400);
  await p.getByRole('button', { name: /^Add code/ }).tap(); await w(400);
  const panel = p.locator('.fixed.z-\\[60\\]');
  const offered = (await panel.locator('.mm-scroll button').allInnerTexts()).map((s) => s.trim()).filter(Boolean);
  ok('Python: the add list has no Switch, Class member or HTML choices', !offered.some((s) => /Switch|Method|Field|HTML|CSS|Constructor/.test(s)), offered.join(', '));
  ok('opening the list does not raise the on-screen keyboard', await p.evaluate(() => document.activeElement?.tagName !== 'INPUT'));
  await panel.locator('.mm-scroll button', { hasText: /^If$/ }).tap(); await w(1500);
  const plus = p.getByRole('button', { name: /^Add If$/ });
  ok('the picked kind becomes what + adds', await plus.count() === 1);
  const before = await p.locator('.mm-topic').count();
  await plus.tap(); await w(1500);
  ok('+ adds it at once, without the list', await p.locator('.mm-topic').count() > before && await panel.count() === 0);
  await p.getByRole('button', { name: /Choose what to add/ }).tap(); await w(400);
  ok('the arrow next to + opens the list to change it', await panel.count() === 1 && await panel.locator('[aria-current="true"]').innerText().then((s) => s.trim() === 'If'));
}

ok('no page errors', !errs.length, errs.join('; ').slice(0, 300));
await b.close();
const passed = res.filter(Boolean).length;
console.log(`${passed}/${res.length} passed`);
process.exit(passed === res.length ? 0 : 1);
