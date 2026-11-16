import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { waitForPlayerControl, walkIntoExit } from '../helpers/walk';
import PEANUT from '../../public/zone-ambience/peanut-swamp.json';
import TURTLE from '../../public/zone-ambience/turtleshell-pond.json';
import { parseZoneAmbienceSpec } from '../../src/app/features/town/lib/zones/zone-ambience-contract';
import { rasterWaterRegions } from '../../src/app/features/town/scenes/district/ambience/water/water-regions';

/**
 * Peanut Swamp and Turtleshell Pond still-water masks on a real visit to the
 * zone (doc 61-native-home-pond-ambience-proof).
 *
 * These two were native HOMES when this proof was written: a base stood on
 * them, so the spec arrived on the plot. Since 2026-11-05 a base stands only
 * on the seven camps (owner), and these maps are Friend Areas (doc 65) drawn
 * by the zone scene. So the spec walks into them there, through the same
 * `DistrictScene` water renderer, and asserts the same things.
 *
 * The masks against the decoded paintings and the renderer against a fake
 * scene are the unit spec's. Only a browser shows the seam: the served
 * sidecars mounting over the CDN painting in a live ZoneScene, atlas frames
 * advancing on Phaser's real loop, the outdoor lighting repainting the
 * canvas, reduced motion freezing them, and walking out releasing every
 * atlas. A CDN skip proves nothing visual.
 *
 * No wall-clock: every wait polls state, the one key hold is a COMMAND
 * (walk into the east road) released once the scene has changed, and later
 * frames are counted on `phaserLoop().frame`.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

interface Layer {
    region: string; texture: string; textureLive: boolean; frame: string;
    x: number; y: number; width: number; height: number; depth: number; visible: boolean;
}
interface Observation {
    slug: string; loopFrame: number;
    ambience: { state: string; regionCount: number; textureCount: number; issues: string[] } | null;
    painting: { texture: string; x: number; y: number; width: number; height: number; depth: number; visible: boolean } | null;
    water: Layer[];
}

test.describe.configure({ mode: 'serial' });
const ZONES = [PEANUT, TURTLE];

const loopFrame = (page: Page): Promise<number> =>
    page.evaluate(() => (window as any).__pmdTestApi.phaserLoop().frame);
const observe = (page: Page): Promise<Observation | null> =>
    page.evaluate(() => (window as any).__pmdTestApi.zoneAmbience());

/** Mean canvas luminance from a frame rendered after `hour` took hold (base-camp-grounds' method). */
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
 * One zone visit, from the square into the zone and walked out again. Both
 * zones in one test since 2026-10-18: the first visit already ends standing
 * in the square, which is where the second starts, so a second test only
 * bought a second warm reset (~8s on a CI runner).
 */
async function visitPond(page: Page, zone: (typeof ZONES)[number]): Promise<void> {
    const spec = parseZoneAmbienceSpec(zone, zone.slug)!;
    expect(spec, 'the committed sidecar parses').not.toBeNull();
    const regions = rasterWaterRegions(spec);
    const bounds = new Map(regions.map(({ region, mask }) => [region.id, mask.bounds!]));
    try {
        expect(await page.evaluate(slug => (window as any).__pmdTestApi.enterZone(slug), zone.slug)).toBe(true);
        await page.waitForFunction(() => (window as any).__pmdTestApi.currentScene() === 'ZoneScene');
        await waitForPlayerControl(page);
        await expect.poll(() => page.evaluate(() => (window as any).__pmdTestApi.cameraEffects()))
            .toMatchObject({ fading: false, alpha: 1 });

        // Mounted: one visible layer per authored region, every atlas live, over the painting.
        await expect.poll(async () => {
            const seen = await observe(page);
            return seen?.slug === zone.slug && seen.ambience?.state === 'ready' && seen.water.length === regions.length &&
                seen.water.every(layer => layer.textureLive) && !!seen.painting?.visible;
        }, `${zone.slug} water mounted in ZoneScene`).toBe(true);
        const ready = (await observe(page))!;
        // ZoneScene also mounts the zone's biome life (`BiomeRenderer`), which
        // PlotScene did not, and the diagnostics sum both renderers' atlases:
        // the water's own count is pinned exactly below, by its sprites.
        expect(ready.ambience).toMatchObject({ regionCount: regions.length, issues: [] });
        expect(ready.ambience!.textureCount).toBeGreaterThanOrEqual(regions.length);
        // On its own native bounds over the painting.
        for (const layer of ready.water) {
            const mask = bounds.get(layer.region);
            expect(mask, `${layer.region} is an authored region`).toBeDefined();
            expect({ x: layer.x - ready.painting!.x, y: layer.y - ready.painting!.y, w: layer.width, h: layer.height,
                visible: layer.visible }, layer.region)
                .toEqual({ x: mask!.x, y: mask!.y, w: mask!.w, h: mask!.h, visible: true });
            expect(layer.depth, `${layer.region} draws above the painting`).toBeGreaterThan(ready.painting!.depth);
        }
        const atlases = ready.water.map(layer => layer.texture);
        expect(new Set(atlases).size).toBe(regions.length);
        // A key the hook would refuse by prefix reads false, so "released" below only counts after "live" here.
        expect(await page.evaluate(keys => (window as any).__pmdTestApi.zoneWaterTexturesLive(keys), atlases))
            .toEqual(atlases.map(() => true));

        // Live motion on the real loop: every region leaves its first frame.
        const moved = new Set<string>();
        await expect.poll(async () => {
            for (const layer of (await observe(page))?.water ?? [])
                if (layer.frame !== ready.water.find(first => first.region === layer.region)?.frame) moved.add(layer.region);
            return moved.size;
        }, 'every authored region advances its frames').toBe(regions.length);

        // Day, then night: the canvas itself repaints, and the water stays mounted and moving under it.
        let day = 0;
        await expect.poll(async () => day = await luminance(page, 12)).toBeGreaterThan(0);
        await test.info().attach(`${zone.slug}-day`, { body: await page.screenshot(), contentType: 'image/png' });
        await test.info().attach(`${zone.slug}-day-facts`,
            { body: JSON.stringify({ luminance: day, water: (await observe(page))?.water }, null, 2), contentType: 'application/json' });
        let night = 0;
        await expect.poll(async () => night = await luminance(page, 0), 'the zone visibly darkens at night').toBeLessThan(day * 0.8);
        const dark = (await observe(page))!.water;
        expect(dark.every(layer => layer.visible && layer.textureLive)).toBe(true);
        await expect.poll(async () => ((await observe(page))?.water ?? []).some((layer, i) => layer.frame !== dark[i].frame),
            'the shimmer keeps moving at night').toBe(true);
        await test.info().attach(`${zone.slug}-night`, { body: await page.screenshot(), contentType: 'image/png' });
        await test.info().attach(`${zone.slug}-night-facts`,
            { body: JSON.stringify({ luminance: night, water: (await observe(page))?.water }, null, 2), contentType: 'application/json' });

        // Reduced motion: frame zero on every layer, held across genuinely later frames, then resumed.
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await expect.poll(async () => ((await observe(page))?.water ?? []).every(layer => layer.frame === '0' && layer.visible),
            'reduced motion settles every layer on frame zero').toBe(true);
        const frozenAt = await loopFrame(page);
        for (const later of [4, 8, 12]) {
            await expect.poll(() => loopFrame(page)).toBeGreaterThanOrEqual(frozenAt + later);
            expect((await observe(page))!.water.map(layer => [layer.region, layer.frame, layer.x, layer.y]))
                .toEqual(ready.water.map(layer => [layer.region, '0', layer.x, layer.y]));
        }
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await expect.poll(async () => ((await observe(page))?.water ?? []).some(layer => layer.frame !== '0'), 'motion resumes').toBe(true);

        // Walk out by the east road: no water survives and every captured atlas is released.
        await page.evaluate(() => (window as any).__pmdLighting.clear());
        await walkIntoExit(page, 'ArrowRight', 'HubWorldScene');
        await waitForPlayerControl(page);
        expect(await observe(page)).toBeNull();
        await expect.poll(() => page.evaluate(keys => (window as any).__pmdTestApi.zoneWaterTexturesLive(keys), atlases))
            .toEqual(atlases.map(() => false));
    } finally {
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.evaluate(() => (window as any).__pmdLighting?.clear());
    }
}

test('peanut-swamp and turtleshell-pond: pond shimmer animates, lights, freezes and retires on a real zone visit', async ({ game }) => {
    await game.skipWithoutAssets(ZONES.map(zone => `feature/zone/${zone.slug}.png`));
    for (const zone of ZONES) await test.step(zone.slug, () => visitPond(game.page, zone));
});
