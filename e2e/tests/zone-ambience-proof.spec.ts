import { execFileSync } from 'node:child_process';
import { test, expect } from '../helpers/fixtures';
import type { Page } from '@playwright/test';
import { rasterWaterRegions } from '@pmd-app/core/scenes/district-kit/ambience/water/water-regions';
import { parseZoneAmbienceSpec } from '@pmd-app/shared/lib/zone-ambience/zone-ambience-contract';
import { BALANCE } from '@pmd-app/shared/config/balance.config';

/**
 * Zone water ambience on an authored real zone, day and night
 * (doc 61-zone-ambience-proof).
 *
 * The unit specs hold the sidecars against the decoded paintings and the
 * renderer against a fake scene. Only a browser shows the seam: the served
 * sidecar mounting over the CDN painting in a live ZoneScene, atlas frames
 * advancing on Phaser's real loop, the town lighting grading both, reduced
 * motion freezing them, and leaving through the authored exit releasing
 * every atlas. The four captures are the release evidence; a skipped run
 * (no CDN) proves nothing visual and says so.
 *
 * No wall-clock: every wait polls state, the one key hold is a COMMAND
 * ("walk into the exit") released once the scene has changed, and frame
 * progression is measured against Phaser's own loop counter.
 */

// NOTE: page.evaluate callbacks serialize into the browser — reference the
// hook via window inside each callback, never via Node-scope helpers.

interface Layer {
    region: string; texture: string; textureLive: boolean; frame: string;
    x: number; y: number; width: number; height: number; depth: number; visible: boolean; tint: number;
}
interface Observation {
    scene: string; slug: string; loopFrame: number;
    ambience: { state: string; regionCount: number; particleCount: number; textureCount: number; issues: string[] } | null;
    painting: { texture: string; x: number; y: number; width: number; height: number; depth: number; visible: boolean; tint: number } | null;
    lighting: { tint: number; duskMix: number; nightStrength: number } | null;
    water: Layer[];
    spray: { total: number; visible: number };
}
interface Rect { x: number; y: number; width: number; height: number }
/** `__pmdTestApi.timeOfDayLayer()` (`shell/test-api/time-of-day-observation.ts`). */
interface TimeOfDay {
    zoom: number; view: Rect; bounds: Rect | null; paintingRect: Rect | null;
    draws: { kind: 'day' | 'night'; painting: boolean; rect: Rect; visible: boolean }[];
    viewInsideBounds: boolean; coversView: boolean;
}
interface ProofApi {
    enterZone(slug: string): Promise<boolean>;
    zoneAmbience(): Observation | null;
    timeOfDayLayer(): TimeOfDay | null;
    zoneWaterTexturesLive(keys: readonly string[]): boolean[] | null;
    currentScene(): string | null;
}
interface LightingHook { setHour(hour: number): void; clear(): void }

/*
 * One zone's journey (2026-10-22). Waterfall Lake ran the same journey as its
 * own test until then (~15s on two pinned CPUs): the renderer, the lighting,
 * reduced motion and the release on leaving are one code path for every
 * zone, and what is Waterfall Lake's own is unit-pinned in
 * `zone-water-real-zones.spec.ts` — its sidecar against the decoded painting
 * (regions, the island cut-out, owning painted water only), every region
 * mounted inside the shared visit budget, and the meadow walking west into
 * its square exit.
 */
const ZONES = [
    { slug: 'rub-a-dub-river', name: 'Rub-a-Dub River', width: 480, height: 336, exitKey: 'ArrowRight', spray: true },
] as const;

test.describe.configure({ mode: 'serial' });

/**
 * Which source the captures were taken from. The e2e build's version.json is
 * unstamped ("dev"), so this asks git directly: the app's commit and tree,
 * whether the worktree carried uncommitted edits, and the CI run's commit.
 * A capture with `dirty: true` is not evidence for any commit.
 */
function provenance() {
    const git = (...args: string[]) => {
        try { return execFileSync('git', args, { encoding: 'utf8' }).trim(); } catch (error) { return `unavailable: ${(error as Error).message.split('\n')[0]}`; }
    };
    return {
        commit: git('rev-parse', 'HEAD'), tree: git('rev-parse', 'HEAD^{tree}'),
        dirty: git('status', '--porcelain', '--untracked-files=no') !== '',
        ciCommit: process.env['GITHUB_SHA'] ?? null, ciRun: process.env['GITHUB_RUN_ID'] ?? null,
    };
}

async function observe(page: Page): Promise<Observation | null> {
    return page.evaluate(() => (window as unknown as { __pmdTestApi: ProofApi }).__pmdTestApi.zoneAmbience());
}

/** Ready means the renderer reports it AND every authored region is on the display list. */
async function enterReady(page: Page, slug: string, regions: number): Promise<Observation> {
    expect(await page.evaluate(s => (window as unknown as { __pmdTestApi: ProofApi }).__pmdTestApi.enterZone(s), slug)).toBe(true);
    await expect.poll(async () => {
        const seen = await observe(page);
        return seen?.slug === slug && seen.ambience?.state === 'ready' && seen.water.length === regions &&
            seen.water.every(layer => layer.textureLive) && !!seen.painting?.visible;
    }, `${slug} water mounted over its painting`).toBe(true);
    return (await observe(page))!;
}

/** Observations from strictly later rendered frames than `after`. */
async function laterObservation(page: Page, after: number, frames: number): Promise<Observation> {
    await expect.poll(async () => (await observe(page))?.loopFrame ?? -1).toBeGreaterThanOrEqual(after + frames);
    return (await observe(page))!;
}

async function setHour(page: Page, hour: number | null): Promise<void> {
    await page.evaluate(h => {
        const hook = (window as unknown as { __pmdLighting?: LightingHook }).__pmdLighting;
        if (!hook) throw new Error('lighting debug hook missing from the e2e build');
        if (h === null) hook.clear(); else hook.setHour(h);
    }, hour);
}

for (const zone of ZONES) {
    test(`${zone.name}: authored water animates over its native painting by day and night`, async ({ game }, testInfo) => {
        await game.skipWithoutAssets([`feature/zone/${zone.slug}.png`]);
        const page = game.page;
        // The served sidecar, rasterised by the renderer's own region code, is what the layers must match.
        const served: unknown = await page.evaluate(async slug => (await fetch(`zone-ambience/${slug}.json`)).json(), zone.slug);
        const spec = parseZoneAmbienceSpec(served, zone.slug, { width: zone.width, height: zone.height });
        expect(spec, 'served sidecar parses against the native painting').not.toBeNull();
        const expected = new Map(rasterWaterRegions(spec!).map(raster => [raster.region.id, raster.mask.bounds!]));

        await testInfo.attach(`${zone.name} provenance`, { body: JSON.stringify(provenance(), null, 2), contentType: 'application/json' });
        try {
            const ready = await enterReady(page, zone.slug, spec!.water.length);
            // Every authored region mounts and nothing is dropped. The texture total
            // also carries the biome's decoration (the river's firefly mote), from
            // its own pool: a mote once took the east waterfall's atlas (2026-11-22).
            expect(ready.ambience).toMatchObject({ regionCount: spec!.water.length, issues: [] });
            expect(ready.ambience!.textureCount).toBeGreaterThanOrEqual(spec!.water.length);
            expect(ready.ambience!.textureCount).toBeLessThanOrEqual(spec!.water.length + BALANCE.zoneAmbience.limits.maxDecorationTextures);
            expect(ready.painting).toMatchObject({ width: zone.width, height: zone.height });

            // Mask alignment: each layer sits on its own region's native pixels over the painting.
            for (const layer of ready.water) {
                const bounds = expected.get(layer.region);
                expect(bounds, `${layer.region} is an authored region`).toBeDefined();
                expect({ x: layer.x - ready.painting!.x, y: layer.y - ready.painting!.y, w: layer.width, h: layer.height }, layer.region)
                    .toEqual({ x: bounds!.x, y: bounds!.y, w: bounds!.w, h: bounds!.h });
                expect(layer.visible, layer.region).toBe(true);
                expect(layer.depth, `${layer.region} draws above the painting`).toBeGreaterThan(ready.painting!.depth);
            }
            expect(new Set(ready.water.map(layer => layer.texture)).size).toBe(ready.water.length);

            // Live progression on the real loop: every layer leaves frame zero within later frames.
            const moved = new Set<string>();
            await expect.poll(async () => {
                const now = await observe(page);
                for (const layer of now?.water ?? []) if (layer.frame !== ready.water.find(l => l.region === layer.region)?.frame) moved.add(layer.region);
                return moved.size;
            }, 'every authored region advances its frames').toBe(ready.water.length);
            if (zone.spray) await expect.poll(async () => (await observe(page))?.spray.visible ?? 0).toBeGreaterThan(0);

            // Day, then night, through the town clock's own debug override.
            await setHour(page, 12);
            await expect.poll(async () => (await observe(page))?.lighting?.nightStrength).toBe(0);
            const day = await laterObservation(page, (await observe(page))!.loopFrame, 2);
            await testInfo.attach(`${zone.name} day`, { body: await page.screenshot(), contentType: 'image/png' });
            await testInfo.attach(`${zone.name} day facts`, { body: JSON.stringify(day, null, 2), contentType: 'application/json' });

            await setHour(page, 0);
            await expect.poll(async () => (await observe(page))?.lighting?.nightStrength).toBe(1);
            await expect.poll(async () => (await observe(page))?.painting?.tint, 'the painting itself is graded for night')
                .not.toBe(day.painting!.tint);
            const night = await laterObservation(page, (await observe(page))!.loopFrame, 2);
            expect(night.water.every(layer => layer.textureLive && layer.visible)).toBe(true);
            expect(night.water.map(layer => layer.tint)).not.toEqual(day.water.map(layer => layer.tint));
            // The night is one layer over the whole view (operator 2026-11-22,
            // Volcanic Pit at 2560×1440): the camera stays on the painting, and
            // the painting's day draw and its night twin share one rect.
            const layer = await page.evaluate(() =>
                (window as unknown as { __pmdTestApi: ProofApi }).__pmdTestApi.timeOfDayLayer());
            await testInfo.attach(`${zone.name} night layer`, { body: JSON.stringify(layer, null, 2), contentType: 'application/json' });
            expect(layer?.viewInsideBounds, 'the camera shows nothing past the painting').toBe(true);
            expect(layer?.coversView, 'the night covers the whole view').toBe(true);
            const painting = { x: 0, y: 0, width: zone.width, height: zone.height };
            // The night twin exists where the renderer took the crossfade blend (WebGL); either way every draw is the painting's rect.
            expect(layer?.draws.filter(draw => draw.painting).map(draw => draw.kind)[0]).toBe('day');
            for (const draw of layer?.draws.filter(d => d.painting) ?? []) expect(draw.rect, draw.kind).toEqual(painting);
            expect(layer?.paintingRect).toEqual(painting);
            await testInfo.attach(`${zone.name} night`, { body: await page.screenshot(), contentType: 'image/png' });
            await testInfo.attach(`${zone.name} night facts`, { body: JSON.stringify(night, null, 2), contentType: 'application/json' });

            // Reduced motion: frame zero and no spray, held across genuinely later frames.
            await page.emulateMedia({ reducedMotion: 'reduce' });
            await expect.poll(async () => {
                const now = await observe(page);
                return !!now && now.water.every(layer => layer.frame === '0' && layer.visible) && now.spray.visible === 0;
            }, 'reduced motion settles every layer on frame zero').toBe(true);
            const frozen = (await observe(page))!;
            for (const later of [4, 8, 12]) {
                const sample = await laterObservation(page, frozen.loopFrame, later);
                expect(sample.water.map(layer => [layer.region, layer.frame, layer.x, layer.y]))
                    .toEqual(frozen.water.map(layer => [layer.region, '0', layer.x, layer.y]));
                expect(sample.spray.visible).toBe(0);
            }
            await page.emulateMedia({ reducedMotion: 'no-preference' });
            await expect.poll(async () => (await observe(page))?.water.some(layer => layer.frame !== '0')).toBe(true);

            // Leave through the authored exit, then come back: the old atlases are gone and new ones mount.
            const before = ready.water.map(layer => layer.texture);
            await page.keyboard.down(zone.exitKey);
            try {
                await expect.poll(() => page.evaluate(() =>
                    (window as unknown as { __pmdTestApi: ProofApi }).__pmdTestApi.currentScene()), `walk into ${zone.slug}'s exit`).toBe('HubWorldScene');
            } finally { await page.keyboard.up(zone.exitKey); }
            expect(await observe(page)).toBeNull();
            await expect.poll(() => page.evaluate(keys =>
                (window as unknown as { __pmdTestApi: ProofApi }).__pmdTestApi.zoneWaterTexturesLive(keys), before))
                .toEqual(before.map(() => false));
            const again = await enterReady(page, zone.slug, spec!.water.length);
            expect(again.water.map(layer => layer.texture).some(key => before.includes(key))).toBe(false);
            expect(again.water.map(layer => [layer.region, layer.x, layer.y, layer.width, layer.height]))
                .toEqual(ready.water.map(layer => [layer.region, layer.x, layer.y, layer.width, layer.height]));
        } finally {
            await page.emulateMedia({ reducedMotion: 'no-preference' });
            await setHour(page, null);
        }
    });
}
