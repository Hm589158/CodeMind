"""Full-stack test: frontend served by the Node backend (with production CSP), PostgreSQL, mock AI provider."""
import asyncio, json, time, re, sys
from playwright.async_api import async_playwright, expect
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8787/'
res = []
def step(n, ok, d=''):
    res.append({'step': n, 'ok': bool(ok), 'detail': d}); print(('PASS ' if ok else 'FAIL ') + n + (f' — {d}' if d else ''))
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1500, 'height': 940})
        pg = await ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'Content Security Policy' in m.text else None)
        email = f'user{int(time.time())}@example.com'
        await pg.goto(BASE + '#/signup')
        await pg.get_by_label('البريد الإلكتروني').fill(email)
        await pg.get_by_label('كلمة المرور (8 أحرف على الأقل)').fill('a strong password')
        await pg.get_by_role('button', name='إنشاء الحساب').click()
        await pg.wait_for_url('**/#/dashboard')
        step('sign up and session', email in await pg.locator('header').inner_text())
        await pg.get_by_role('button', name='من كود').click()
        await pg.wait_for_url('**/#/workspace/**')
        await pg.locator('.cm-content').first.click()
        await pg.keyboard.type('let x = 2;\nconsole.log("x is", x * 21);\n')
        await pg.wait_for_timeout(800)
        await pg.get_by_role('combobox', name='لغة البرمجة').select_option('javascript')
        await pg.wait_for_timeout(800)
        await pg.get_by_role('button', name='تشغيل').first.click()
        out = pg.locator('pre[aria-live=polite]')
        try:
            await expect(out).to_contain_text('x is 42', timeout=15000); step('sandboxed run works under the production CSP', True)
        except Exception: step('sandboxed run works under the production CSP', False, await out.inner_text())
        # share (creates cloud project + view link)
        await pg.get_by_role('button', name='مشاركة').click()
        await pg.get_by_role('button', name='رابط للعرض فقط').click()
        link = pg.locator('input[readonly]').first
        await expect(link).to_have_value(re.compile('#/shared/'), timeout=10000)
        url = await link.input_value()
        step('cloud save + view-only share link', '#/shared/' in url, url[-30:])
        await pg.keyboard.press('Escape')
        # AI assistant through the server proxy (consent required for code)
        await pg.get_by_role('tab', name='المساعد الذكي').click()
        await pg.get_by_label('أوافق على إرسال الكود').check() if await pg.get_by_label('أوافق على إرسال الكود').count() else None
        await pg.locator('aside').last.locator('input[type=checkbox]').check()
        await pg.get_by_role('button', name='إرسال').click()
        try:
            await expect(pg.locator('aside').last).to_contain_text('يحسب السعر', timeout=15000)
            step('AI assistant reply via backend proxy', True)
        except Exception: step('AI assistant reply via backend proxy', False, (await pg.locator('aside').last.inner_text())[-200:])
        await pg.get_by_role('button', name='Apply').first.click()
        dlg = pg.get_by_role('dialog')
        await expect(dlg).to_be_visible()
        step('AI code suggestion opens a diff preview before applying', 'improved' in await dlg.inner_text())
        await dlg.get_by_role('button', name='إلغاء').click()
        # open the shared link in a fresh (anonymous) browser
        ctx2 = await b.new_context(viewport={'width': 1300, 'height': 900})
        pg2 = await ctx2.new_page()
        await pg2.goto(url)
        await pg2.wait_for_url('**/#/workspace/**', timeout=15000)
        await pg2.wait_for_timeout(1200)
        txt = await pg2.locator('.cm-content').first.inner_text()
        step('anonymous visitor opens the shared project', 'x is' in txt)
        await pg.goto(BASE + '#/api-keys'); await pg.wait_for_timeout(800)
        step('API key page lists server-configured providers', 'مضبوط على الخادم' in await pg.locator('main, body').first.inner_text())
        step('no CSP violations or page errors', not errs, '; '.join(errs)[:200])
        await b.close()
    json.dump({'results': res, 'passed': sum(r['ok'] for r in res), 'total': len(res)}, open('e2e/fullstack-result.json', 'w'), ensure_ascii=False, indent=1)
    print(f"{sum(r['ok'] for r in res)}/{len(res)} passed")
asyncio.run(main())
