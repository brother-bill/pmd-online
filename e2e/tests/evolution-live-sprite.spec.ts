import { test, expect } from '../helpers/fixtures';

// Exercise the real save event and mounted Phaser walker without reloading or
// closing a dialog. Unit tests cover stat formulas and remote peer delivery.
test.use({ resetOptions: { starter: { nature: 'Docile', species: 'Squirtle' } } });

test('evolution replaces the current walker in the same session', async ({ game }) => {
    await game.skipWithoutAssets();
    const { page } = game;
    await expect.poll(() => page.evaluate(() =>
        (window as any).__pmdTestApi.walkerBody()?.pokemonId,
    )).toBe('0007');
    const original = await page.evaluate(() => (window as any).__pmdTestApi.walkerBody());
    const before = await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        const leader = (await api.getRoster()).find((row: any) => row.partySlot === 0);
        await api.updateRosterEntry(leader.id, { level: 16 });
        await api.applyEvolution(leader.id, 'Wartortle', 8);
        return { id: leader.id };
    });

    await expect.poll(() => page.evaluate(() =>
        (window as any).__pmdTestApi.walkerBody()?.pokemonId,
    ), { message: 'the mounted walker never adopted Wartortle', timeout: 30_000 }).toBe('0008');
    const evolved = await page.evaluate(() => (window as any).__pmdTestApi.walkerBody());
    expect(evolved.textureKey).not.toBe(original.textureKey);
    expect(evolved.textureKey).not.toBe('__MISSING');
    expect(evolved.sprite).toEqual(original.sprite);
    expect(await page.evaluate(() => (window as any).__pmdTestApi.currentScene())).toBe('HubWorldScene');
    const roster = await page.evaluate(() => (window as any).__pmdTestApi.getRoster());
    expect(roster.find((row: any) => row.id === before.id)).toMatchObject({
        species: 'Wartortle', dexNo: 8, level: 16, partySlot: 0,
    });
});
