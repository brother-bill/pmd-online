import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from '../helpers/fixtures';

/**
 * Square v4 behind the Developer preview (owner 2026-10-22), as a player
 * meets it: the square stood up from its art contract, the gate opening as
 * you walk between its posts, the sleeper under the tree answering "zzZ…",
 * and the lamps lit at night.
 *
 * The art is a committed fixture (`e2e/fixtures/square-v4/`: the r4
 * export's real stations and exits on a flat lawn), served by `page.route`
 * from a host that does not exist, through the same `?square-v4-base`
 * folder rule an admin previews a local export with. The sleeper's sprite
 * is Snorlax from the CDN, so this needs the assets like every square spec.
 *
 * Everything that is a RULE (the contract's parsing, the gate strip, the
 * lamp schedule, the rustle, the frame clock, reduced motion) is a unit spec
 * beside its code; this is the seam: the contract fetched, the layers
 * loaded and drawn, real keys on the real scene.
 */

const ART = 'https://square-v4.e2e.invalid/v4';
const FIXTURE = path.join(__dirname, '../fixtures/square-v4');

interface V4Report {
    layout: string;
    gateTrigger: { x: number; y: number; w: number; h: number } | null;
    duskMix: number;
    lamps: { lamps: { id: string; lit: boolean; level: number; headAlpha: number; poolAlpha: number }[] } | null;
    anims: { anims: { id: string; kind: string; frames: number }[] } | null;
    sleeper: { species: string; asleep: boolean; letters: number; bubble: string | null } | null;
}

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hooks via window inside each callback.
const report = (page: Page): Promise<V4Report | null> =>
    page.evaluate(() => (window as any).__pmdTestApi.squareV4());

async function serveFixture(page: Page): Promise<void> {
    await page.route(`${ART}/**`, async route => {
        const relative = new URL(route.request().url()).pathname.replace(/^\/v4\//, '');
        const file = path.join(FIXTURE, relative);
        if (!file.startsWith(FIXTURE)) return route.fulfill({ status: 403 });
        try {
            const body = readFileSync(file);
            await route.fulfill({
                status: 200,
                body,
                headers: {
                    'access-control-allow-origin': '*',
                    'content-type': file.endsWith('.json') ? 'application/json' : 'image/png',
                },
            });
        } catch {
            await route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' } });
        }
    });
}

async function place(page: Page, x: number, y: number): Promise<void> {
    expect(await page.evaluate(([px, py]) => (window as any).__pmdTestApi.placeWalker(px, py), [x, y])).toBe(true);
}

test.describe('square v4 (developer preview)', () => {
    test.use({ contextOptions: { reducedMotion: 'no-preference' } });

    test('stands up from its contract: gate, sleeper and lamps', async ({ game }) => {
        const { page } = game;
        await game.skipWithoutAssets();
        await serveFixture(page);
        try {
            await page.evaluate(base => (window as any).__pmdTestApi.useSquarePreview('v4', base), ART);
            expect(await page.evaluate(() => (window as any).__pmdTestApi.reenterScene())).toBe(true);
            // One poll for the whole shape: the lamps, the hedge and the
            // sleeper mount after the square stages, the sleeper last.
            await expect(async () => {
                const v4 = await report(page);
                expect(v4?.layout).toBe('v4');
                expect(v4?.lamps?.lamps).toHaveLength(3);
                expect(v4?.anims?.anims.map(anim => anim.id)).toEqual(['hedge-02']);
                expect(v4?.sleeper).toMatchObject({ species: 'Snorlax', asleep: true, letters: 3 });
            }).toPass({ timeout: 30_000 });

            // The gate opens between its posts (x 920), not at the export's
            // strip edge (908): owner 2026-10-22, "move the gate hitbox right".
            expect((await report(page))!.gateTrigger).toEqual({ x: 920, y: 276, w: 24, h: 56 });
            await place(page, 934, 306);
            const map = page.locator('app-world-map section.world-map');
            await expect(map).toBeVisible({ timeout: 30_000 });
            await page.keyboard.press('Escape');
            await expect(map).toBeHidden();

            // The sleeper: walk up, press the real key, "zzZ…", no dialogue.
            await place(page, 428, 500);
            await expect.poll(async () => (await report(page))?.sleeper?.bubble).toBeNull();
            await page.keyboard.press('e');
            await expect.poll(async () => (await report(page))?.sleeper?.bubble).toBe('zzZ…');
            await expect(page.locator('app-story-text-dialog')).toHaveCount(0);

            // Night: every lamp lit, head and pool drawn. Noon: none.
            await page.evaluate(() => (window as any).__pmdLighting.setHour(22));
            await expect.poll(async () => {
                const lamps = (await report(page))?.lamps?.lamps ?? [];
                return lamps.every(lamp => lamp.lit && lamp.headAlpha > 0 && lamp.poolAlpha > 0);
            }).toBe(true);
            await page.evaluate(() => (window as any).__pmdLighting.setHour(12));
            await expect.poll(async () => {
                const lamps = (await report(page))?.lamps?.lamps ?? [];
                return lamps.length === 3 && lamps.every(lamp => !lamp.lit && lamp.headAlpha === 0);
            }).toBe(true);
        } finally {
            await page.evaluate(() => {
                (window as any).__pmdLighting?.clear();
                (window as any).__pmdTestApi.useSquarePreview('off');
            });
            await page.evaluate(() => (window as any).__pmdTestApi.reenterScene());
            await page.unroute(`${ART}/**`);
        }
    });
});
