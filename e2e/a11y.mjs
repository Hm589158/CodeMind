// Accessibility audit of every screen with axe-core (light and dark themes), in a real browser.
// Usage: npm run build && npm run preview &   then   node e2e/a11y.mjs [base_url]
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const BASE = process.argv[2] || 'http://localhost:4173/';
const STRICT = process.argv.includes('--strict');

const b = await chromium.launch();
const results = [];
async function audit(pg, name) {
  await pg.addScriptTag({ content: AXE });
  const r = await pg.evaluate(async () => {
    // the map canvas and the code editor draw their own content; their colours are checked separately
    const res = await window.axe.run(document, { exclude: [['.cm-content'], ['.mm-world']], resultTypes: ['violations'] });
    return res.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, n: v.nodes.length, sample: v.nodes.slice(0, 3).map((x) => x.target.join(' ') + ' — ' + (x.failureSummary || '').split('\n').slice(1, 2).join('').trim()) }));
  });
  results.push({ name, violations: r });
  console.log(`${r.length ? 'ISSUES' : 'OK    '} ${name}${r.length ? ': ' + r.map((v) => `${v.id}(${v.impact}, ${v.n})`).join(', ') : ''}`);
}
for (const theme of ['light', 'dark']) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 820 }, colorScheme: theme });
  const pg = await ctx.newPage();
  // a fresh browser follows the system theme
  for (const r of ['', 'projects', 'templates', 'learn', 'assistant', 'docs', 'help', 'settings', 'signin', 'signup']) {
    await pg.goto(BASE + '#/' + r); await pg.waitForTimeout(1200);
    await audit(pg, `${theme} #/${r}`);
  }
  await pg.goto(BASE + '#/projects'); await pg.waitForTimeout(800);
  await pg.getByRole('button', { name: /Map from code/ }).click(); await pg.waitForTimeout(400);
  await audit(pg, `${theme} new code dialog`);
  await pg.getByRole('radio', { name: /^Python/ }).click();
  await pg.getByRole('button', { name: /Start with an example/ }).click();
  await pg.waitForURL(/workspace/); await pg.waitForTimeout(2000);
  await audit(pg, `${theme} workspace (code map)`);
  await pg.locator('[data-key]', { hasText: 'classify(' }).first().click(); await pg.waitForTimeout(500);
  await audit(pg, `${theme} function card`);
  await pg.getByRole('button', { name: /^Translate/ }).first().click(); await pg.waitForTimeout(1200);
  await audit(pg, `${theme} generate dialog`);
  await ctx.close();
}
await b.close();
fs.writeFileSync('e2e/a11y-result.json', JSON.stringify(results, null, 1));
const bad = results.filter((r) => r.violations.some((v) => STRICT || v.impact === 'critical' || v.impact === 'serious'));
console.log(`${results.length - bad.length}/${results.length} screens without serious issues`);
process.exit(bad.length ? 1 : 0);
