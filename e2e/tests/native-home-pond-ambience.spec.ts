import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { waitForPlayerControl, walkIntoExit } from '../helpers/walk';
import PEANUT from '../../public/zone-ambience/peanut-swamp.json';
import TURTLE from '../../public/zone-ambience/turtleshell-pond.json';
import { parseZoneAmbienceSpec } from '../../src/app/shared/lib/zones/zone-ambience-contract';
import { rasterWaterRegions } from '../../src/app/core/scenes/district/ambience/water/water-regions';

/**
 * Peanut Swamp and Turtleshell Pond still-water masks on a real native-home
 * visit (doc 61-native-home-pond-ambience-proof).
 *
 * Geometry, picker and arrival are `native-home-zones.spec.ts`'s; the masks
 * against the decoded paintings and the renderer against a fake scene are the
 * unit spec's. Only a browser shows the seam: the served sidecars mounting
 * over the CDN painting in a live PlotScene, atlas frames advancing on
 * Phaser's real loop, the outdoor lighting repainting the canvas, reduced
 * motion freezing them, and walking home releasing every atlas. A CDN skip
 * proves nothing visual.
 *
 * No wall-clock: every wait polls state, the one key hold is a COMMAND
 * (walk into the east road) released once the scene has changed, and later
 * frames are counted on `phaserLoop().frame`.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

interface Sprite {
    texture: string; frame: string; name?: string; x: number; y: number; originX: number; originY: number;
    visible: boolean; alpha: number; scaleX: number; scaleY: number; w: number; h: number;
}

test.describe.configure({ mode: 'serial' });
const ZONES = [PEANUT, TURTLE];

const loopFrame = (page: Page): Promise<number> =>
    page.evaluate(() => (window as any).__pmdTestApi.phaserLoop().frame);
const sprites = (page: Page, key: string): Promise<Sprite[]> =>
    page.evaluate(k => (window as any).__pmdTestApi.sceneSprites(k), key);

/** Mean canvas luminance from a frame rendered after `hour` took hold (native-home-zones' method). */
async function luminance(page: Page, hour: number): Promise<number> {
    const before = await page.evaluate(h => {
        (window as any).__pmdLighting.setHour(h);
        return (window as any).__pmdTestApi.phaserLoop().frame;
    }, hour);
    await expect.poll(() => loopFrame(page)).toBeGreaterThan(before + 1);
    const png = await page.locator('canvas').screenshot();
    return page.evaluate(async data => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width; canvas.height = image.height;
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0);
        const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let sum = 0;
        for (let offset = 0; offset < rgba.length; offset += 4) {
            sum += rgba[offset] * 0.2126 + rgba[offset + 1] * 0.7152 + rgba[offset + 2] * 0.0722;
        }
        return sum / (canvas.width * canvas.height);
    }, png.toString('base64'));
}

/**
 * One home visit, from the square to the plot and walked home again. Both
 * zones in one test since 2026-10-18: the first visit already ends standing
 * in the square, which is where the second starts, so a second test only
 * bought a second warm reset (~8s on a CI runner).
 */
async function visitPond(page: Page, zone: (typeof ZONES)[number]): Promise<void> {
    const spec = parseZoneAmbienceSpec(zone, zone.slug)!;
    expect(spec, 'the committed sidecar parses').not.toBeNull();
    const regions = rasterWaterRegions(spec);
    const prefix = `${zone.slug}:water:`;
    try {
        await page.evaluate(async slug => {
            const api = (window as any).__pmdTestApi;
            // The writes with Phaser's loop asleep (`arrange`); the walk to the plot after.
            await api.arrange(async () => {
                await api.setHomeTier(1);
                await api.markStoryBeat('square.plot');
                await api.markStoryBeat('home.arrival');
                await api.pickTerrain(slug);
            });
            await api.openPlot();
        }, zone.slug);
        await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'PlotScene');
        await waitForPlayerControl(page);
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.plotBase()))
            .toMatchObject({ terrain: zone.slug, house: 'house', houseDrawn: true });
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.cameraEffects()))
            .toMatchObject({ fading: false, alpha: 1 });

        // Mounted: one visible, unscaled sprite per authored region, on its own native bounds over the painting.
        await expect.poll(async () => (await sprites(page, prefix)).length, `${zone.slug} water mounted in PlotScene`)
            .toBe(regions.length);
        // The letterbox backdrop mirrors slices of the same texture; the painting is the whole frame.
        const painting = (await sprites(page, `plot-${zone.slug}-below`)).find(sprite => !sprite.frame.startsWith('letterbox:'))!;
        expect(painting, 'the native painting is on the display list').toBeDefined();
        const left = painting.x - painting.originX * painting.w, top = painting.y - painting.originY * painting.h;
        const mounted = await sprites(page, prefix);
        for (const { region, mask } of regions) {
            const layer = mounted.find(sprite => sprite.name === `${prefix}${region.id}`);
            expect(layer, region.id).toBeDefined();
            expect({ x: layer!.x - left, y: layer!.y - top, w: layer!.w, h: layer!.h, scaleX: layer!.scaleX, scaleY: layer!.scaleY,
                visible: layer!.visible }, region.id)
                .toEqual({ x: mask.bounds!.x, y: mask.bounds!.y, w: mask.bounds!.w, h: mask.bounds!.h, scaleX: 1, scaleY: 1, visible: true });
        }
        const atlases = mounted.map(sprite => sprite.texture);
        expect(new Set(atlases).size).toBe(regions.length);
        // A key the hook would refuse by prefix reads false, so "released" below only counts after "live" here.
        expect(await page.evaluate(keys => (window as any).__pmdTestApi.zoneWaterTexturesLive(keys), atlases))
            .toEqual(atlases.map(() => true));

        // Live motion on the real loop: every region leaves its first frame.
        const moved = new Set<string>();
        await expect.poll(async () => {
            for (const sprite of await sprites(page, prefix))
                if (sprite.frame !== mounted.find(first => first.name === sprite.name)?.frame) moved.add(sprite.name!);
            return moved.size;
        }, 'every authored region advances its frames').toBe(regions.length);

        // Day, then night: the canvas itself repaints, and the water stays mounted and moving under it.
        let day = 0;
        await expect.poll(async () => day = await luminance(page, 12)).toBeGreaterThan(0);
        await test.info().attach(`${zone.slug}-day`, { body: await page.screenshot(), contentType: 'image/png' });
        await test.info().attach(`${zone.slug}-day-facts`,
            { body: JSON.stringify({ luminance: day, water: await sprites(page, prefix) }, null, 2), contentType: 'application/json' });
        let night = 0;
        await expect.poll(async () => night = await luminance(page, 0), 'the home visibly darkens at night').toBeLessThan(day * 0.8);
        const dark = await sprites(page, prefix);
        expect(dark.every(sprite => sprite.visible)).toBe(true);
        await expect.poll(async () => (await sprites(page, prefix)).some((sprite, i) => sprite.frame !== dark[i].frame),
            'the shimmer keeps moving at night').toBe(true);
        await test.info().attach(`${zone.slug}-night`, { body: await page.screenshot(), contentType: 'image/png' });
        await test.info().attach(`${zone.slug}-night-facts`,
            { body: JSON.stringify({ luminance: night, water: await sprites(page, prefix) }, null, 2), contentType: 'application/json' });

        // Reduced motion: frame zero on every layer, held across genuinely later frames, then resumed.
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await expect.poll(async () => (await sprites(page, prefix)).every(sprite => sprite.frame === '0' && sprite.visible),
            'reduced motion settles every layer on frame zero').toBe(true);
        const frozenAt = await loopFrame(page);
        for (const later of [4, 8, 12]) {
            await expect.poll(() => loopFrame(page)).toBeGreaterThanOrEqual(frozenAt + later);
            expect((await sprites(page, prefix)).map(sprite => [sprite.name, sprite.frame, sprite.x, sprite.y]))
                .toEqual(mounted.map(sprite => [sprite.name, '0', sprite.x, sprite.y]));
        }
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await expect.poll(async () => (await sprites(page, prefix)).some(sprite => sprite.frame !== '0'), 'motion resumes').toBe(true);

        // Walk home: no water sprite survives and every captured atlas is released.
        await page.evaluate(() => (window as any).__pmdLighting.clear());
        await walkIntoExit(page, 'ArrowRight', 'HubWorldScene');
        await waitForPlayerControl(page);
        expect(await sprites(page, prefix)).toEqual([]);
        await expect.poll(() => page.evaluate(keys => (window as any).__pmdTestApi.zoneWaterTexturesLive(keys), atlases))
            .toEqual(atlases.map(() => false));
    } finally {
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.evaluate(() => (window as any).__pmdLighting?.clear());
    }
}

test('peanut-swamp and turtleshell-pond: native pond shimmer animates, lights, freezes and retires on a real home visit', async ({ game }) => {
    await game.skipWithoutAssets([...ZONES.map(zone => `feature/zone/${zone.slug}.png`), 'objects/House_Normal.None.png']);
    for (const zone of ZONES) await test.step(zone.slug, () => visitPond(game.page, zone));
});
