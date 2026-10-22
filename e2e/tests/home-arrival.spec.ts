import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { openApp } from '../helpers/boot';
import { playerPos, waitForPlayerControl, walkIntoExit } from '../helpers/walk';

/**
 * A welcomed home owner's Play starts on their plot, and the plot's east road
 * still reaches the square.
 *
 * Which saves start at home is a DECISION, and it is decided in unit specs:
 * `home-arrival.service.spec.ts`'s "cold Play destination for the e2e seeds"
 * replays the four seeds this file used to boot (a legacy save, an imported
 * welcome flag with no home, a welcomed tier-1 owner, a pending plaza beat),
 * and `hub-world/home-start.spec.ts` holds the menu to the answer (Plot, or the square
 * at its plaza spawn). What is left for a browser is the seam: the destination
 * has to survive a real reload, the PlotScene has to come up standing, and its
 * road home has to be walkable into the square's west spawn.
 *
 * On the shared page, with one real reload rather than a cold page: the save
 * is seeded in ONE evaluate on the fixture's fresh save, then the page reloads
 * and the real Play button routes from what IndexedDB kept. The reload is the
 * subject, so it is the only page load this file buys. It leaves the page in
 * the square, where the next test's reset expects it.
 */

/** The square's west-road arrival (`spawn-west`), and its plaza spawn. */
const WEST_SPAWN = { x: 20, y: 306 };
const CENTRE_SPAWN = { x: 300, y: 300 };

async function sceneIs(page: Page, name: string): Promise<void> {
    await page.waitForFunction(expected => (window as any).__pmdTestApi.currentScene() === expected,
        name, { timeout: 90_000 });
}

async function near(page: Page, expected: { x: number; y: number }): Promise<void> {
    await expect(async () => {
        const position = await playerPos(page);
        expect(position).not.toBeNull();
        expect(Math.abs(position!.x - expected.x)).toBeLessThan(48);
        expect(Math.abs(position!.y - expected.y)).toBeLessThan(48);
    }).toPass({ timeout: 30_000 });
}

test('welcomed Play starts at the purchased home and its east road reaches the square', { tag: '@smoke' }, async ({ game }) => {
    await game.skipWithoutAssets();
    const { page } = game;
    // The fixture's reset already stamped the starter and spent the entry beats.
    await page.evaluate(async () => {
        const api = (window as any).__pmdTestApi;
        // With Phaser's loop asleep (`arrange`), not on the standing square.
        await api.arrange(async () => {
            await api.recruitPartner('Pikachu');
            await api.setHomeTier(1);
            await api.markStoryBeat('square.plot');
            await api.markStoryBeat('home.arrival');
        });
    });
    // Reload without restamping anything: destination and ownership must survive.
    // `openApp` is the fixture's own load (same URL, same waits): this test's one page load.
    await openApp(page);
    await page.getByRole('option', { name: /^play$/i }).click();

    await sceneIs(page, 'PlotScene');
    await waitForPlayerControl(page);
    // Player control precedes the async saved-layout and house-art loads.
    // Require the owned house to finish drawing before inspecting this base.
    await expect(async () => {
        const readyBase = await page.evaluate(() => (window as any).__pmdTestApi.plotBase());
        expect(readyBase.house).toBe('house'); // tier 1, not the tutorial's tier-0 tent
        expect(readyBase.houseDrawn).toBe(true);
    }).toPass({ timeout: 30_000 });
    const base = await page.evaluate(() => (window as any).__pmdTestApi.plotBase());
    await near(page, base.spawn);
    expect(base.exits.hub).toBeTruthy();
    const toward = base.exits.hub.x + base.exits.hub.w / 2 > base.spawn.x ? 'ArrowRight' : 'ArrowLeft';
    await walkIntoExit(page, toward, 'HubWorldScene');
    await waitForPlayerControl(page);
    await near(page, WEST_SPAWN);
    const arrived = await playerPos(page);
    expect(Math.hypot(arrived!.x - CENTRE_SPAWN.x, arrived!.y - CENTRE_SPAWN.y)).toBeGreaterThan(100);
});
