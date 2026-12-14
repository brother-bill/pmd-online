import { test, expect } from '../helpers/fixtures';
import { openGateMap } from '../helpers/boot';

// Temporary verification probe (not committed).
test('the gate map draws Act 4 in Alakazam hand once open', async ({ game }) => {
    const { page } = game;
    await game.skipWithoutAssets();
    await page.evaluate(async () => {
        const api = (window as unknown as { __pmdTestApi: { arrange(fn: () => Promise<void>): Promise<void>; markStoryBeat(b: string): Promise<void> } }).__pmdTestApi;
        await api.arrange(async () => {
            for (const b of ['act1.complete', 'act2.complete', 'act3.map', 'act3.complete']) await api.markStoryBeat(b);
        });
    });
    const map = await openGateMap(page);
    const layer = map.locator('app-story-route-layer');
    await expect(layer.locator('path.hand-road')).toHaveCount(1);
    await expect(layer.locator('path.hand-road-under')).toHaveCount(1);
    const style = await layer.locator('path.hand-road').evaluate(el => {
        const s = getComputedStyle(el);
        return { stroke: s.stroke, dash: s.strokeDasharray, width: s.strokeWidth, hand: el.getAttribute('data-hand') };
    });
    const trail = await layer.locator('path.segment').first().evaluate(el => {
        const s = getComputedStyle(el);
        return { stroke: s.stroke, dash: s.strokeDasharray, width: s.strokeWidth };
    });
    console.log('HAND', JSON.stringify(style), 'TRAIL', JSON.stringify(trail));
    expect(style.dash).not.toBe(trail.dash);
    await page.screenshot({ path: '/tmp/verify-9727/gate-map-act4.png' });
});
