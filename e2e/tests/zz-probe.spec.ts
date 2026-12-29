import { test } from '../helpers/fixtures';
import { routeWaresStock } from '../helpers/wares-stock';
const OUT = '/tmp/w/shots';
const log = (...a: unknown[]) => console.log('[probe]', new Date().toISOString().slice(14, 19), ...a);
test('probe', async ({ game }) => {
    test.setTimeout(200_000);
    const { page } = game;
    page.on('console', m => m.type() === 'error' && log('console', m.text().slice(0, 300)));
    page.on('pageerror', e => log('pageerror', e.message.slice(0, 300)));
    await routeWaresStock(page);
    await page.evaluate(() => { const api = (window as any).__pmdTestApi; return api.arrange(() => api.earnMoney(50_000)); });
    const asked: string[] = [];
    page.on('request', r => /piece\/|three|\.glb/.test(r.url()) && asked.push(r.url().slice(-50)));
    const shot = (name: string) => page.screenshot({ path: `${OUT}/${name}.png` });
    const quick = page.locator('app-wares-quick-dialog');
    const menu = page.locator('app-wares-menu-dialog');
    await page.evaluate(() => (window as any).__pmdTestApi.openHubStation('waresmenu'));
    await menu.waitFor();
    await shot('menu');
    await menu.locator('[data-choice="quick"]').click();
    await quick.locator('[data-ware]').first().waitFor();
    await page.waitForTimeout(3500);
    await shot('furniture');
    await quick.locator('[data-testid="quick-room"]').click();
    await page.waitForTimeout(400);
    await shot('room');
    log('total', await quick.locator('[data-testid="quick-total"]').textContent());
    await quick.locator('[data-testid="quick-untick"]').click();
    for (const tab of ['Outfits', 'Emotes', 'Ground', 'Seeds', 'Sell', 'Buy back']) {
        await quick.locator('.tab', { hasText: tab }).first().click();
        await page.waitForTimeout(900);
        await shot(`tab-${tab.replace(' ', '')}`);
        const look = quick.locator('.look').first();
        if (await look.count()) {
            await look.click();
            await page.waitForTimeout(1200);
            await shot(`preview-${tab.replace(' ', '')}`);
            await page.keyboard.press('Escape');
            await page.locator('app-wares-preview-dialog').waitFor({ state: 'detached' });
        }
    }
    log('3d asked before furniture preview', asked.length, asked.slice(0, 4));
    await quick.locator('.tab', { hasText: 'Furniture' }).click();
    await quick.locator('.look').nth(1).click();
    await page.locator('[data-preview="stands"]').waitFor({ timeout: 40_000 }).catch(async () => log('state', await page.locator('[data-preview]').getAttribute('data-preview')));
    await page.waitForTimeout(800);
    await shot('preview-Furniture');
    for (const [name, width, height] of [['upright', 390, 844], ['sideways', 844, 390]] as const) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(1200);
        await shot(`preview-${name}`);
        await page.keyboard.press('Escape');
        await quick.locator('input[type=checkbox]').nth(1).click();
        await page.waitForTimeout(700);
        await shot(`quick-${name}`);
        await quick.locator('.look').nth(1).click();
        await page.waitForTimeout(500);
    }
    log('done');
});
