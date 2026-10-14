import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { assetsReachable, HUB_ENTRY_BEATS, openApp } from '../helpers/boot';
import { playerPos, waitForPlayerControl, walkIntoExit } from '../helpers/walk';

/**
 * COLD BOOT: these cases assert the save-driven destination of the real Play
 * button after a reload. The shared square fixture and playFromMenu would
 * preselect the destination being tested. No boot or TestAPI changes needed.
 */
async function prepare(page: Page, opts: { welcomed?: boolean; tier?: number; plazaBeat?: boolean } = {}): Promise<void> {
    await openApp(page);
    test.skip(!(await assetsReachable(page)), 'game asset CDN unreachable here');
    await page.evaluate(async options => {
        const api = (window as any).__pmdTestApi;
        await api.completeQuiz('Docile', 'Charmander');
        await api.recruitPartner('Pikachu');
        for (const beat of options.beats) await api.markStoryBeat(beat);
        if (options.tier !== undefined) await api.setHomeTier(options.tier);
        if (options.welcomed) {
            await api.markStoryBeat('square.plot');
            await api.markStoryBeat('home.arrival');
        }
        if (options.plazaBeat) await api.markCleared('tiny-woods');
    }, { ...opts, beats: [...HUB_ENTRY_BEATS] });
    // Reload without restamping anything: destination and ownership must survive.
    await openApp(page);
    await page.getByRole('option', { name: /^play$/i }).click();
}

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

test('legacy Play stays in the square until the home welcome is recorded', async ({ page }) => {
    await prepare(page);
    await sceneIs(page, 'HubWorldScene');
    await waitForPlayerControl(page);
    await near(page, { x: 300, y: 300 });
});

test('an imported welcome flag without a home cannot send Play onto a plot', async ({ page }) => {
    await prepare(page, { welcomed: true });
    await sceneIs(page, 'HubWorldScene');
    await waitForPlayerControl(page);
    await near(page, { x: 300, y: 300 });
});

test('welcomed Play starts at the purchased home and its east road reaches the square', async ({ page }) => {
    await prepare(page, { welcomed: true, tier: 1 });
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
    await near(page, { x: 20, y: 306 });
    const arrived = await playerPos(page);
    expect(Math.hypot(arrived!.x - 300, arrived!.y - 300)).toBeGreaterThan(100);
});

test('a pending plaza story beat overrides a welcomed home without completing the beat', async ({ page }) => {
    await prepare(page, { welcomed: true, tier: 1, plazaBeat: true });
    await sceneIs(page, 'HubWorldScene');
    await expect(page.locator('app-story-text-dialog')).toBeVisible({ timeout: 90_000 });
    await near(page, { x: 300, y: 300 });
    const record = await page.evaluate(() => (window as any).__pmdTestApi.getStoryRecord());
    expect(record.beats['spine.act1.alakazam-sighting']).not.toBe(true);
    expect(record.beats['spine.home.arrival']).toBe(true);
});
