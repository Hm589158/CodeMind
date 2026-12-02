"""End-to-end acceptance scenario (section 24 of the brief), executed in real Chrome via Playwright.
Usage: python3 e2e/acceptance.py [base_url]
"""
import asyncio, json, sys, time, os, re
from playwright.async_api import async_playwright, expect

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4173/'
OUT = os.environ.get('SHOTS', '/tmp/shots')
os.makedirs(OUT, exist_ok=True)
results = []

PY = '''TAX = 0.15

def price_with_tax(price: float) -> float:
    return price * (1 + TAX)

def label(total):
    if total > 100:
        return "large"
    elif total > 20:
        return "medium"
    else:
        return "small"

items = [10, 50, 120]
count = 0
for p in items:
    total = price_with_tax(p)
    count += 1
    print(p, label(total))
while count > 0:
    count -= 1
print("done", count)
'''
JS = '''const TAX = 0.15;

function priceWithTax(price) {
  return price * (1 + TAX);
}

function label(total) {
  if (total > 100) {
    return "large";
  } else if (total > 20) {
    return "medium";
  } else {
    return "small";
  }
}

const items = [10, 50, 120];
let count = 0;
for (const p of items) {
  const total = priceWithTax(p);
  count += 1;
  console.log(p, label(total));
}
while (count > 0) {
  count -= 1;
}
console.log("done", count);
'''

def step(name, ok, detail=''):
    results.append({'step': name, 'ok': bool(ok), 'detail': detail})
    print(('PASS ' if ok else 'FAIL ') + name + (f' — {detail}' if detail else ''))

async def editor_text(pg):
    return await pg.evaluate("() => [...document.querySelectorAll('[data-pane=code] .cm-content .cm-line')].map(l => l.textContent).join('\\n')")

async def scenario(b, lang, code, cond_old, cond_new):
    pg = await b.new_page(viewport={'width': 1500, 'height': 940}, accept_downloads=True)
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    # 1. open site
    await pg.goto(BASE + '#/dashboard')
    await pg.evaluate("localStorage.clear()")
    step(f'[{lang}] 1 open site', await pg.title() == 'CodeMind AI')
    # 2. paste code
    await pg.get_by_role('button', name='استيراد').first.click()
    await pg.get_by_label('code').fill(code)
    await pg.get_by_role('button', name='حلّل الكود').click()
    await pg.wait_for_url('**/#/workspace/**')
    await pg.wait_for_selector('.react-flow__node', timeout=20000)
    step(f'[{lang}] 2 paste code with variables/functions/conditions/loops', True)
    # 3. convert
    await pg.get_by_role('button', name='إلى خريطة').click()
    await pg.wait_for_timeout(800)
    # 4. detailed interactive map
    n3 = await pg.locator('.react-flow__node').count()
    await pg.get_by_role('radio', name='5').click(); await pg.wait_for_timeout(600)
    n5 = await pg.locator('.react-flow__node').count()
    await pg.get_by_role('radio', name='3').click(); await pg.wait_for_timeout(600)
    labels = await pg.locator('.react-flow__node').all_inner_texts()
    has = lambda s: any(s in l for l in labels)
    step(f'[{lang}] 4 detailed map', n3 >= 12 and n5 > n3 and has('if ') and has('for ') and has('while ') and has('label('), f'level3={n3} nodes, level5={n5}')
    await pg.screenshot(path=f'{OUT}/{lang}-map.png')
    # 5. click node → explanation + linked code
    node = pg.locator('.react-flow__node', has_text=f'if {cond_old}').first
    await node.click()
    await pg.get_by_role('tab', name='شرح').click()
    expl = await pg.locator('aside').last.inner_text()
    hl = await pg.locator('.cm-node-hl').count()
    step(f'[{lang}] 5 node explanation + code highlight', ('شرط' in expl) and hl > 0, f'highlight marks={hl}')
    # 6. edit node visually (double-click → inline edit)
    _h = await node.element_handle(); await _h.click(); await pg.wait_for_timeout(120); await _h.click()
    inp = pg.locator('.react-flow__node input')
    await inp.fill(f'if {cond_new}')
    await inp.press('Enter')
    # 7. preview change
    dlg = pg.get_by_role('dialog')
    await expect(dlg).to_be_visible(timeout=8000)
    dtext = await dlg.inner_text()
    step(f'[{lang}] 6-7 visual edit shows code diff', cond_new.replace(' ', '') in dtext.replace(' ', ''), '')
    # 8. validate
    step(f'[{lang}] 8 new code validated', 'سليم نحويًا' in dtext)
    await pg.screenshot(path=f'{OUT}/{lang}-diff.png')
    await dlg.get_by_role('button', name='اعتماد التعديل').click()
    await pg.wait_for_timeout(900)
    txt = await editor_text(pg)
    step(f'[{lang}]   code updated in editor, rest preserved', cond_new in txt and cond_old not in txt and txt.count('\n') >= code.count('\n') - 1)
    # run it (python needs Pyodide from CDN; JS runs offline)
    await pg.get_by_role('button', name='تشغيل').first.click()
    out_loc = pg.locator('pre[aria-live=polite]')
    try:
        await expect(out_loc).to_contain_text('done', timeout=90000)
        out = await out_loc.inner_text()
        step(f'[{lang}]   program runs after edit', 'done 0' in out, out.strip().replace('\n', ' | ')[:120])
    except Exception as e:
        out = await out_loc.inner_text()
        step(f'[{lang}]   program runs after edit', False, (out or str(e))[:200])
    # 9. save
    await pg.keyboard.press('Control+s')
    await pg.wait_for_timeout(500)
    await pg.get_by_role('button', name='الشريط الجانبي').click()
    await pg.get_by_role('button', name='الإصدارات').click()
    await pg.wait_for_timeout(400)
    vers = await pg.locator('aside').first.inner_text()
    step(f'[{lang}] 9 project saved (version listed)', 'استعادة' in await pg.locator('aside').first.inner_html() or ':' in vers)
    # 10. export SVG + PDF
    for kind in ['SVG', 'PDF']:
        await pg.get_by_role('button', name='تصدير').first.click()
        async with pg.expect_download(timeout=60000) as d:
            await pg.get_by_role('dialog').get_by_role('button', name=kind).click()
        dl = await d.value
        path = f'{OUT}/{lang}-map.{kind.lower()}'
        await dl.save_as(path)
        size = os.path.getsize(path)
        step(f'[{lang}] 10 export map {kind}', size > 2000, f'{size} bytes')
        await pg.keyboard.press('Escape')
    # 11. download code
    await pg.get_by_role('button', name='تصدير').first.click()
    async with pg.expect_download() as d:
        await pg.get_by_role('dialog').get_by_role('button', name=re.compile('^الكود')).click()
    dl = await d.value
    p = f'{OUT}/{lang}-code-{dl.suggested_filename}'
    await dl.save_as(p)
    step(f'[{lang}] 11 download code', cond_new in open(p).read(), dl.suggested_filename)
    await pg.keyboard.press('Escape')
    step(f'[{lang}]   no uncaught page errors', not errors, '; '.join(errors)[:200])
    await pg.close()

async def from_scratch(b, target, expect_out):
    pg = await b.new_page(viewport={'width': 1500, 'height': 940})
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    await pg.goto(BASE + '#/dashboard')
    await pg.get_by_role('button', name='خريطة فارغة').click()
    await pg.wait_for_url('**/#/workspace/**')
    await pg.wait_for_selector('.react-flow__node')
    # build: function twice(x) -> return x * 2 ; print twice(21)
    root = pg.locator('.react-flow__node').first
    await root.click()
    await pg.get_by_role('button', name='عقدة').click()
    await pg.get_by_role('button', name='دالة', exact=True).click()
    await pg.wait_for_timeout(300)
    fn = pg.locator('.react-flow__node', has_text='myFunction').first
    _h = await fn.element_handle(); await _h.click(); await pg.wait_for_timeout(120); await _h.click()
    await pg.locator('.react-flow__node input').fill('def twice(x: int) -> int')
    await pg.locator('.react-flow__node input').press('Enter')
    await pg.wait_for_timeout(300)
    await pg.locator('.react-flow__node', has_text='twice').first.click()
    await pg.get_by_role('button', name='عقدة').click()
    await pg.get_by_role('button', name='إرجاع').click()
    await pg.wait_for_timeout(300)
    ret = pg.locator('.react-flow__node', has_text='return result').first
    _h = await ret.element_handle(); await _h.click(); await pg.wait_for_timeout(120); await _h.click()
    await pg.locator('.react-flow__node input').fill('return x * 2')
    await pg.locator('.react-flow__node input').press('Enter')
    await root.click()
    await pg.get_by_role('button', name='عقدة').click()
    await pg.get_by_role('button', name='إدخال/إخراج').click()
    await pg.wait_for_timeout(300)
    io = pg.locator('.react-flow__node', has_text='Hello').first
    _h = await io.element_handle(); await _h.click(); await pg.wait_for_timeout(120); await _h.click()
    await pg.locator('.react-flow__node input').fill('print "answer", twice(21)')
    await pg.locator('.react-flow__node input').press('Enter')
    await pg.wait_for_timeout(400)
    await pg.screenshot(path=f'{OUT}/scratch-map.png')
    await pg.get_by_role('button', name='إلى كود').click()
    dlg = pg.get_by_role('dialog')
    await dlg.get_by_role('combobox').first.select_option(target)
    await expect(dlg).to_contain_text('صحيح نحويًا', timeout=15000)
    await pg.screenshot(path=f'{OUT}/scratch-gen-{target}.png')
    await dlg.get_by_role('button', name='اعتماد الكود في المشروع').click()
    await pg.wait_for_timeout(1200)
    code = await editor_text(pg)
    await pg.get_by_role('button', name='تشغيل').first.click()
    out_loc = pg.locator('pre[aria-live=polite]')
    try:
        await expect(out_loc).to_contain_text(expect_out, timeout=90000)
        ok = True
    except Exception:
        ok = False
    step(f'[scratch→{target}] 12 new map from scratch → runnable program', ok, (await out_loc.inner_text()).strip()[:80] + ' | ' + code.split('\n')[0][:60])
    step(f'[scratch→{target}]   no uncaught page errors', not errors, '; '.join(errors)[:200])
    await pg.close()

async def main():
    t0 = time.time()
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        await scenario(b, 'javascript', JS, 'total > 100', 'total > 90')
        await scenario(b, 'python', PY, 'total > 100', 'total > 90')
        await from_scratch(b, 'javascript', 'answer 42')
        await from_scratch(b, 'python', 'answer 42')
        await from_scratch(b, 'typescript', 'answer 42')
        await b.close()
    passed = sum(r['ok'] for r in results)
    print(f'\n{passed}/{len(results)} steps passed in {time.time() - t0:.0f}s')
    json.dump({'base': BASE, 'results': results, 'passed': passed, 'total': len(results), 'date': time.strftime('%Y-%m-%d %H:%M')}, open('e2e/acceptance-result.json', 'w'), ensure_ascii=False, indent=1)
asyncio.run(main())
