import { test, expect } from '../helpers/fixtures';
import { enterDungeon, waitForHub } from '../helpers/boot';

test('run 1 Charizard, town, run 2 Gengar', async ({ game }) => {
    await game.skipWithoutAssets();
    const { page } = game;
    const lead = (species: string) => page.evaluate(async s => {
        const api = (window as any).__pmdTestApi;
        await api.arrange(async () => {
            let roster = await api.getRoster();
            if (!roster.some((r: any) => r.species === s)) await api.addToRoster(s, 30);
            roster = await api.getRoster();
            for (const r of roster) await api.updateRosterEntry(r.id, { partySlot: r.species === s ? 0 : -1 });
        });
    }, species);
    const drawn = () => page.evaluate(() => {
        const api = (window as any).__pmdTestApi;
        const keys = (dex: string) => api.sceneSprites(`_Anim_${dex}_`).length;
        return { charizard: keys('0006'), gengar: keys('0094') };
    });
    await lead('Charizard');
    await enterDungeon(page, 'tiny-woods', { seed: 7 });
    const first = await drawn();
    console.log('run 1', JSON.stringify(first));
    await page.evaluate(() => (window as any).__pmdTestApi.leaveDungeon());
    await waitForHub(page);
    await lead('Gengar');
    await enterDungeon(page, 'tiny-woods', { seed: 7 });
    const second = await drawn();
    console.log('run 2', JSON.stringify(second));
    await page.screenshot({ path: '/tmp/run2.png' });
    expect(first.charizard).toBeGreaterThan(0);
    expect(second.charizard).toBe(0);
    expect(second.gengar).toBeGreaterThan(0);
});
