import { enterRoad } from '../helpers/boot';
import { test, expect } from '../helpers/fixtures';
test('probe', async ({ game }) => {
    await game.skipWithoutAssets();
    const { page } = game;
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        await api.arrange(async () => {
            for (const [s, g] of [['Salandit','M'],['Salandit','F'],['Espurr','M'],['Espurr','F'],['Lechonk','M'],['Lechonk','F']]) {
                const e = await api.addToRoster(s, 40);
                await api.updateRosterEntry(e.id, { gender: g });
            }
            const n = await api.addToRoster('Nincada', 40);
            await api.updateRosterEntry(n.id, { gender: 'M' });
            await api.applyEvolution(n.id, 'Shedinja', 292);
        });
    });
    await enterRoad(page, 'south', 'DistrictSouthScene');
    await page.evaluate(() => (window as any).__pmdTestApi.openDistrictStation('spring'));
    await expect(page.locator('ul.rows li.row').first()).toBeVisible({ timeout: 20000 });
    const rows = await page.locator('ul.rows > li.row').allInnerTexts();
    console.log(JSON.stringify(rows));
    await page.getByRole('button', { name: /Meowstic-F/ }).first().click();
    await expect.poll(() => page.evaluate(async () => (await (window as any).__pmdTestApi.getRoster()).map((r: any) => `${r.species} ${r.gender ?? '-'}`)), { timeout: 30000 }).toContain('Meowstic-F F');
    console.log(JSON.stringify(await page.evaluate(async () => (await (window as any).__pmdTestApi.getRoster()).map((r: any) => `${r.species} ${r.gender ?? '-'} ${r.dexNo}`))));
    await page.screenshot({ path: '/tmp/spring.png' });
});
