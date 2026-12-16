// THROWAWAY PROBE (not committed): A4-7c handed from the square to Evensong and told on its map.
import { test, expect } from '../helpers/fixtures';
import { advanceReadyLine } from '../helpers/tutorial-story';

test('A4-7c plays on the Evensong map and comes back to the square', async ({ game }) => {
    test.slow();
    const { page } = game;
    await game.skipWithoutAssets();
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(String(error)));
    await page.evaluate(() => {
        const url = new URL(window.location.href);
        url.searchParams.set('dev', '');
        history.replaceState(history.state, '', url);
    });
    const refused = await page.evaluate(() => (window as any).__pmdTestApi.storyJump('epilogue.evensong'));
    expect(refused).toBeNull();
    const scenes: string[] = [];
    const actorsSeen = new Set<string>();
    let lines = 0;
    for (let i = 0; i < 80; i++) {
        const scene = await page.evaluate(() => (window as any).__pmdTestApi.currentScene());
        if (scenes.at(-1) !== scene) scenes.push(scene);
        const replay = await page.evaluate(() => (window as any).__pmdTestApi.sceneReplay());
        for (const actor of replay.actors) actorsSeen.add(`${replay.scene}:${actor}`);
        const outcome = await advanceReadyLine(page, { beat: 'epilogue.evensong' });
        if (outcome === 'settled') break;
        lines++;
    }
    await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.currentScene()), { timeout: 30_000 }).toBe('HubWorldScene');
    const played = await page.evaluate(async () => (await (window as any).__pmdTestApi.getStoryRecord())?.beats?.['spine.epilogue.evensong'] === true);
    console.log(JSON.stringify({ scenes, lines, actors: [...actorsSeen], played, errors }, null, 1));
    expect(scenes).toContain('EvensongScene');
    expect(played).toBe(true);
    expect(errors).toEqual([]);
});
