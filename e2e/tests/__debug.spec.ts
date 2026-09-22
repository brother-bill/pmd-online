import { test, expect } from '@playwright/test';
import { APP_URL } from '../helpers/app-url';

test('debug dialog', async ({ page }) => {
    test.setTimeout(90_000);
    const errs: string[] = [];
    page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    page.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
    await page.goto(APP_URL);
    await page.waitForSelector('app-root');
    await page.waitForFunction(() => !!(window as any).__pmdTestApi, { timeout: 15000 });
    await page.evaluate(() => (window as any).__pmdTestApi.completeQuiz('Docile', 'Charmander'));
    await page.getByRole('option', { name: /^play$/i }).click();
    await page.waitForTimeout(3000);
    for (let i = 0; i < 6; i++) { await page.keyboard.press('Enter'); await page.waitForTimeout(700); }
    const dialogs = await page.getByRole('dialog').count();
    const tw = await page.getByRole('button', { name: /tiny woods/i }).count();
    console.log('DEBUG dialogs=', dialogs, 'tinyWoods=', tw);
    console.log('DEBUG ERRORS:', JSON.stringify(errs.slice(0, 8), null, 1));
    expect(true).toBe(true);
});
