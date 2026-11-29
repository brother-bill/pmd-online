import { test } from '../helpers/fixtures';
import { openGateMap, HUB_ENTRY_BEATS } from '../helpers/boot';

const BEATS = [...HUB_ENTRY_BEATS, 'act1.bidoof', 'act1.alakazam-sighting', 'act1.guild-induction', 'square.charter', 'square.plot', 'home.arrival'];
test.use({ resetOptions: { beats: BEATS } });

test('why-probe', async ({ game }) => {
    await game.skipWithoutAssets();
    const page = game.page;
    const out = process.env['PROBE_OUT']!;
    const cleared = (process.env['PROBE_CLEARED'] ?? 'tiny-woods').split(',');
    await page.evaluate(ids => (window as any).__pmdTestApi.arrange(async () => {
        await (window as any).__pmdTestApi.recruitPartner('Pikachu');
        for (const id of ids) await (window as any).__pmdTestApi.markCleared(id);
    }), cleared);
    await page.waitForFunction(() => (window as any).__pmdTestApi.hubStations()?.promptReady === true);
    console.log('STATIONS', JSON.stringify(await page.evaluate(() => (window as any).__pmdTestApi.hubStations())).slice(0, 600));
    await page.evaluate(() => { (window as any).__deskDone = 'pending'; (window as any).__pmdTestApi.openDistrictStation('guild').then((r: unknown) => { (window as any).__deskDone = String(r); }, (e: unknown) => { (window as any).__deskDone = 'ERR ' + String(e); }); });
    await page.waitForTimeout(3000);
    console.log('DESK STATE', await page.evaluate(() => (window as any).__deskDone), await page.evaluate(() => document.querySelectorAll('.cdk-overlay-pane').length), await page.evaluate(() => [...document.querySelectorAll('.cdk-overlay-pane')].map(p => p.innerHTML.slice(0, 120)).join(' | ')));
    const box = page.locator('app-story-text-dialog');
    for (let i = 0; i < 4; i++) {
        if (!(await box.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false))) break;
        await page.waitForTimeout(1200);
        console.log(`DESK ${i}:`, (await box.innerText()).replace(/\s+/g, ' '));
        if (i === 0 && process.env['PROBE_DESK_SHOT']) await page.screenshot({ path: `${out}/desk.png`, timeout: 15000 });
        await page.keyboard.press('Enter');
        await page.waitForTimeout(600);
        if (await box.isVisible()) { await page.keyboard.press('Enter'); await page.waitForTimeout(600); }
    }
    await openGateMap(page);
    const gate = page.locator('app-set-out-dialog');
    await gate.locator('[data-set-out-view="list"]').click();
    for (const name of (process.env['PROBE_ROWS'] ?? 'Frosty Forest').split(',')) {
        await gate.locator('.place-list button.place', { hasText: name }).first().click();
        await page.waitForTimeout(400);
        console.log(`GATE ${name}:`, (await gate.locator('app-set-out-detail').innerText()).replace(/\s+/g, ' ').slice(0, 700));
    }
    await page.screenshot({ path: `${out}/gate.png`, timeout: 15000 });
});
