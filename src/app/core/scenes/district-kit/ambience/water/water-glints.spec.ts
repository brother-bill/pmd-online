import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import LAKE from '../../../../../../../public/zone-ambience/waterfall-lake.json';
import POND from '../../../../../../../public/zone-ambience/turtleshell-pond.json';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { lightingAtMinute } from '../../../../../shared/lib/lighting/lighting-clock';
import { decodePng } from '../../../../../shared/lib/wardrobe/wardrobe-art';
import type { ZoneAmbienceDependencies, ZoneAmbienceQuality, ZoneAmbienceSpec } from '../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { parseZoneAmbienceSpec } from '../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import type { ZoneAmbiencePresentation } from '../../../../../shared/lib/zone-ambience/zone-ambience-presentation';
import { DISTRICT_LIGHTING_DEPTHS } from '../../district-plumbing';
import type { PixelBuffer } from '../../district-water-mask';
import { glintsForQuality, placeRegionGlints, thinWaterGlints, waterGlintLevel, type WaterGlintSpot } from './water-glints';
import { rasterWaterRegions, type RasterWaterRegion } from './water-regions';
import { WATER_GLINT_TEXTURE, WaterRenderer, ZoneAmbienceBudget } from './water-renderer';

// Waterfall Lake's native painting, held to the manifest's hash as
// zone-water-real-zones.spec.ts holds it, with its shipped sidecar: every
// placement claim below reads the decoded painting and the masks the
// renderer itself rasters, never a copy of the authored numbers.
const ART = 'docs/reference/zone-paintings/staging/feature/zone';
const manifest = JSON.parse(readFileSync(`${ART}/manifest.json`, 'utf8')) as { zones: { slug: string; sha256: string }[] };
function art(slug: string, sidecar: unknown): { painting: PixelBuffer; spec: ZoneAmbienceSpec; rasters: RasterWaterRegion[] } {
    const bytes = readFileSync(`${ART}/${slug}.png`);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(manifest.zones.find(row => row.slug === slug)!.sha256);
    const decoded = decodePng(bytes, inflateSync);
    const painting = { width: decoded.width, height: decoded.height, data: new Uint8ClampedArray(decoded.data) };
    const spec = parseZoneAmbienceSpec(sidecar, slug, painting)!;
    expect(spec).not.toBeNull();
    return { painting, spec, rasters: rasterWaterRegions(spec) };
}
const lake = art('waterfall-lake', LAKE);
const tuning = BALANCE.zoneAmbience.water.glint;
const NOON = 720, MIDNIGHT = 0;
/** An evening minute whose emissive strength is part way up. */
const DUSK = Array.from({ length: 180 }, (_, i) => 960 + i).find(minute => {
    const strength = lightingAtMinute(minute).emissiveStrength;
    return strength > 0.2 && strength < 0.8;
})!;

function allSpots(source: typeof lake): WaterGlintSpot[] {
    return thinWaterGlints(source.rasters.flatMap(raster => placeRegionGlints(source.painting, raster, source.spec.slug)), tuning.maxGlints);
}
/** The plus at its longest arm, every pixel of it. */
function plus(spot: WaterGlintSpot, arm = tuning.armPx): [number, number][] {
    return Array.from({ length: arm * 2 + 1 }, (_, i) => i - arm).flatMap(d => [[spot.x + d, spot.y], [spot.x, spot.y + d]] as [number, number][]);
}

interface FakeSprite { key: string; name: string; depth: number; blend: string | number; alpha: number; visible: boolean; tint?: number;
    scale: [number, number]; position: [number, number]; destroyed: boolean; destroy(): void }
function harness(options: { quality?: ZoneAmbienceQuality; reduced?: boolean; minute?: number; budget?: ZoneAmbienceBudget;
    presentation?: ZoneAmbiencePresentation; source?: typeof lake; white?: boolean } = {}) {
    const listeners = new Map<string, Set<(...args: number[]) => void>>();
    const events = {
        on: (name: string, callback: (...args: number[]) => void) => { const set = listeners.get(name) ?? new Set(); set.add(callback); listeners.set(name, set); },
        once(name: string, callback: (...args: number[]) => void) { this.on(name, callback); },
        off: (name: string, callback: (...args: number[]) => void) => { listeners.get(name)?.delete(callback); },
        emit: (name: string, ...args: number[]) => { for (const callback of [...(listeners.get(name) ?? [])]) callback(...args); },
    };
    const textures = new Map<string, object>([['painting', {}], ...(options.white === false ? [] : [[WATER_GLINT_TEXTURE, {}] as [string, object]])]);
    const sprites: FakeSprite[] = [];
    const createCanvas = vi.fn((key: string) => {
        const texture = { getContext: () => ({ createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: vi.fn() }),
            add: vi.fn(), refresh: vi.fn() };
        textures.set(key, texture);
        return texture;
    });
    const scene = {
        events,
        textures: { exists: (key: string) => textures.has(key), get: (key: string) => textures.get(key),
            remove: (key: string) => textures.delete(key), createCanvas },
        add: {
            sprite: (_x: number, _y: number, key: string) => {
                const destroyers: (() => void)[] = [];
                const sprite: FakeSprite & Record<string, unknown> = {
                    key, texture: { key }, name: '', depth: 0, blend: 0, alpha: 1, visible: true, scale: [1, 1], position: [0, 0], destroyed: false,
                    setOrigin: () => sprite, setName: (name: string) => { sprite.name = name; return sprite; },
                    setDepth: (depth: number) => { sprite.depth = depth; return sprite; },
                    setBlendMode: (blend: string | number) => { sprite.blend = blend; return sprite; },
                    setTint: (tint: number) => { sprite.tint = tint; return sprite; },
                    setAlpha: (alpha: number) => { sprite.alpha = alpha; return sprite; },
                    setVisible: (visible: boolean) => { sprite.visible = visible; return sprite; },
                    setFrame: () => sprite, setCrop: () => sprite,
                    setScale: (x: number, y = x) => { sprite.scale = [x, y]; return sprite; },
                    setPosition: (x: number, y: number) => { sprite.position = [x, y]; return sprite; },
                    once: (_event: string, callback: () => void) => { destroyers.push(callback); },
                    destroy: () => { if (sprite.destroyed) return; sprite.destroyed = true; for (const callback of destroyers) callback(); },
                };
                sprites.push(sprite);
                return sprite;
            },
        },
    };
    let quality: ZoneAmbienceQuality = options.quality ?? 'full';
    let reduced = options.reduced ?? false;
    let minute = options.minute ?? MIDNIGHT;
    const dependencies: ZoneAmbienceDependencies = {
        isVisitValid: () => true, reducedMotion: () => reduced,
        lightingFrame: () => lightingAtMinute(minute, {}, 0), quality: () => quality,
    };
    const source = options.source ?? lake;
    const budget = options.budget ?? new ZoneAmbienceBudget();
    const renderer = new WaterRenderer(scene as unknown as Phaser.Scene, source.spec, dependencies, {
        paintingKey: 'painting', pixels: source.painting, budget, presentation: options.presentation,
    });
    const live = () => sprites.filter(sprite => !sprite.destroyed);
    const glints = () => live().filter(sprite => sprite.name.includes(':water-glint:'));
    const across = () => glints().filter(sprite => sprite.name.endsWith(':across'));
    const surfaces = () => live().filter(sprite => sprite.name.includes(':water:'));
    return {
        renderer, events, budget, sprites, glints, across, surfaces, createCanvas,
        setQuality: (value: ZoneAmbienceQuality) => { quality = value; },
        setReduced: (value: boolean) => { reduced = value; },
        setMinute: (value: number) => { minute = value; },
    };
}
/** A plus's state through time: the across bar's alpha and width, sampled every `stepMs`. */
function sample(h: ReturnType<typeof harness>, steps: number, stepMs: number): [number, number][][] {
    const out: [number, number][][] = [];
    for (let i = 0; i < steps; i++) {
        h.renderer.update(stepMs);
        out.push(h.across().map(sprite => [sprite.alpha, sprite.scale[0]]));
    }
    return out;
}

describe('water glints: placement on the decoded Waterfall Lake painting', () => {
    const spots = allSpots(lake);
    const owner = (spot: WaterGlintSpot) => lake.rasters.find(raster => raster.region.id === spot.region)!;

    it('puts every glint, its whole plus, inside its own region\'s mask on painted pixels', () => {
        expect(spots.length).toBe(tuning.maxGlints);
        for (const spot of spots) {
            const { mask } = owner(spot);
            for (const [x, y] of plus(spot)) {
                expect(mask.data[y * mask.width + x], `${spot.region} glint (${spot.x},${spot.y}) at (${x},${y})`).toBe(1);
                expect(lake.painting.data[(y * mask.width + x) * 4 + 3]).toBeGreaterThan(0);
            }
            // No other region (a seam's other owner) holds any of its pixels.
            for (const other of lake.rasters) if (other !== owner(spot)) {
                expect(plus(spot).some(([x, y]) => other.mask.data[y * other.mask.width + x])).toBe(false);
            }
        }
    });

    it('never on the fall, spread over the lake, spaced apart and identical on every read', () => {
        expect(spots.some(spot => spot.region === 'main-fall')).toBe(false);
        expect(placeRegionGlints(lake.painting, lake.rasters.find(raster => raster.region.kind === 'falling')!, lake.spec.slug)).toEqual([]);
        expect(new Set(spots.map(spot => spot.region)).size).toBeGreaterThanOrEqual(5);
        for (const [i, a] of spots.entries()) for (const b of spots.slice(i + 1)) {
            if (a.region === b.region) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(tuning.spacingPx);
        }
        expect(allSpots(lake)).toEqual(spots);
        // The island in the lake's center stays dry.
        expect(spots.some(spot => Math.abs(spot.x - 226) < 6 && Math.abs(spot.y - 186) < 6)).toBe(false);
    });

    it('lands on the painting\'s water colors, never on its banks', () => {
        const wet = (p: number) => { const [r, g, b] = lake.painting.data.subarray(p * 4, p * 4 + 3); return (b >= 150 && b - r >= 100) || (r >= 144 && g >= 200 && b >= 240); };
        let dry = 0;
        for (const spot of spots) for (const [x, y] of plus(spot)) if (!wet(y * lake.painting.width + x)) dry++;
        expect(dry, 'plus pixels on a non-water color').toBe(0);
    });

    it('Light keeps a third of the same spots, unmoved', () => {
        const light = glintsForQuality(spots, 'light');
        expect(light.length).toBe(Math.ceil(spots.length / tuning.lightEvery));
        for (const spot of light) expect(spots).toContainEqual(spot);
    });

    it('the home pond\'s glints sit inside its masks too', () => {
        const pond = art('turtleshell-pond', POND);
        const pondSpots = allSpots(pond);
        expect(pondSpots.length).toBeGreaterThan(0);
        for (const spot of pondSpots) {
            const { mask } = pond.rasters.find(raster => raster.region.id === spot.region)!;
            for (const [x, y] of plus(spot)) expect(mask.data[y * mask.width + x]).toBe(1);
        }
    });
});

describe('water glints: the renderer', () => {
    it('makes nothing by day: the same sprites, textures, particles and bytes as before glints', async () => {
        const h = harness({ minute: NOON });
        expect(await h.renderer.ready).toBe(true);
        h.renderer.update(1000);
        expect(h.glints()).toHaveLength(0);
        expect(h.createCanvas).toHaveBeenCalledTimes(lake.spec.water.length);
        const day = h.renderer.diagnostics();
        expect(day).toMatchObject({ state: 'ready', textureCount: lake.spec.water.length, issues: [] });
        // Spray only: the one fall's particles, none of the glints'.
        expect(day.particleCount).toBe(h.sprites.filter(sprite => !sprite.name).length);
        h.renderer.destroy();
    });

    it('rises with the emissive strength from dusk, over the light map, without a texture of its own', async () => {
        const h = harness({ minute: NOON });
        await h.renderer.ready;
        const before = h.renderer.diagnostics();
        h.setMinute(DUSK); h.renderer.update(16);
        expect(h.glints()).toHaveLength(tuning.maxGlints * 2);
        expect(h.createCanvas).toHaveBeenCalledTimes(lake.spec.water.length);
        const night = h.renderer.diagnostics();
        expect(night).toMatchObject({ textureCount: before.textureCount, retainedBytes: before.retainedBytes, issues: [] });
        expect(night.particleCount).toBe(before.particleCount + tuning.maxGlints * 2);
        for (const sprite of h.glints()) {
            expect(sprite).toMatchObject({ key: WATER_GLINT_TEXTURE, depth: DISTRICT_LIGHTING_DEPTHS.emissive, blend: 'ADD', tint: tuning.colour });
        }
        const dusk = lightingAtMinute(DUSK).emissiveStrength;
        const peak = (rows: [number, number][][]) => Math.max(...rows.flat().map(([alpha]) => alpha));
        const atDusk = peak(sample(h, 120, 50));
        expect(atDusk).toBeGreaterThan(0);
        expect(atDusk).toBeLessThanOrEqual(tuning.opacity * dusk + 1e-9);
        h.setMinute(MIDNIGHT);
        const atMidnight = peak(sample(h, 120, 50));
        expect(atMidnight).toBeCloseTo(tuning.opacity, 5);
        expect(atMidnight).toBeGreaterThan(atDusk);
        // Morning: every glint dark and hidden again, its sprites kept for the next dusk.
        h.setMinute(NOON); h.renderer.update(16);
        expect(h.glints().every(sprite => !sprite.visible && sprite.alpha === 0)).toBe(true);
        h.renderer.destroy();
        expect(h.glints()).toHaveLength(0);
    });

    it('sits on its spots and twinkles: each plus lit for part of its period, in stepped frames', async () => {
        const h = harness();
        await h.renderer.ready;
        const spots = allSpots(lake);
        expect(h.across().map(sprite => sprite.position)).toEqual(spots.map(spot => [spot.x + 0.5, spot.y + 0.5]));
        const rows = sample(h, 200, 50);
        for (let glint = 0; glint < spots.length; glint++) {
            const alphas = rows.map(row => row[glint][0]);
            expect(alphas.some(alpha => alpha > 0), `glint ${glint} lights`).toBe(true);
            expect(alphas.some(alpha => alpha === 0), `glint ${glint} goes dark`).toBe(true);
        }
        const levels = new Set(rows.flat().map(([alpha]) => Math.round(alpha / tuning.opacity * tuning.frames)));
        expect([...levels].sort()).toEqual([0, 1, 2, 3, 4]);
        // Arms grow to `armPx` a side at the peak: a five-pixel bar on a 4px texture.
        expect(Math.max(...rows.flat().map(([, width]) => width))).toBeCloseTo((1 + tuning.armPx * 2) / 4);
        h.renderer.destroy();
    });

    it('under reduced motion still glints, each held steady at its own level', async () => {
        const h = harness({ reduced: true });
        await h.renderer.ready;
        const rows = sample(h, 40, 250);
        expect(rows.every(row => JSON.stringify(row) === JSON.stringify(rows[0]))).toBe(true);
        expect(rows[0].every(([alpha]) => alpha >= tuning.opacity * tuning.restMin - 1e-9)).toBe(true);
        expect(h.across().every(sprite => sprite.visible)).toBe(true);
        for (const spot of allSpots(lake)) expect(waterGlintLevel(spot, 0, tuning.frames, true)).toBe(waterGlintLevel(spot, 99_999, tuning.frames, true));
        // And twinkles again the moment it is lifted.
        h.setReduced(false);
        const moving = sample(h, 40, 250);
        expect(moving.some(row => JSON.stringify(row) !== JSON.stringify(moving[0]))).toBe(true);
        h.renderer.destroy();
    });

    it('on Light: a third of the glints, shorter arms and fewer frames; a live change remakes only the glints', async () => {
        const h = harness({ quality: 'light' });
        await h.renderer.ready;
        const light = glintsForQuality(allSpots(lake), 'light');
        expect(h.across()).toHaveLength(light.length);
        const rows = sample(h, 200, 50);
        const levels = new Set(rows.flat().map(([alpha]) => Math.round(alpha / tuning.opacity * tuning.lightFrames)));
        expect([...levels].sort()).toEqual([0, 1, 2]);
        expect(Math.max(...rows.flat().map(([, width]) => width))).toBeCloseTo((1 + tuning.lightArmPx * 2) / 4);
        const surfaces = h.surfaces();
        h.setQuality('full'); h.renderer.update(16);
        expect(h.across()).toHaveLength(tuning.maxGlints);
        expect(h.surfaces()).toEqual(surfaces);
        expect(h.createCanvas).toHaveBeenCalledTimes(lake.spec.water.length);
        h.setQuality('light'); h.renderer.update(16);
        expect(h.across()).toHaveLength(light.length);
        expect(h.renderer.diagnostics().particleCount).toBe(h.sprites.filter(sprite => !sprite.destroyed && !sprite.name).length + light.length * 2);
        h.renderer.destroy();
    });

    it('counts its sprites against the visit\'s particles: refused, the water still runs and says why', async () => {
        const budget = new ZoneAmbienceBudget();
        const held = budget.reserve(0, 0, BALANCE.zoneAmbience.limits.maxParticles - 8 - 3)!;
        const h = harness({ budget });
        expect(await h.renderer.ready).toBe(true);
        // The fall's eight spray particles, then one glint's two; the next is refused.
        expect(h.across()).toHaveLength(1);
        expect(h.renderer.diagnostics()).toMatchObject({ state: 'ready', issues: ['Visit resource budget: water glints'] });
        h.renderer.update(16);
        expect(h.renderer.diagnostics().issues).toEqual(['Visit resource budget: water glints']);
        h.renderer.destroy(); held();
        const limits = BALANCE.zoneAmbience.limits;
        expect(budget.reserve(limits.resourceBudgetBytes, limits.maxTextures, limits.maxParticles, 'authored')).not.toBeNull();
    });

    it('leaves a glint out where the presentation crops its plus, and scales the rest with the painting', async () => {
        const crop = { x: 0, y: 0, width: 228, height: 312 };
        const h = harness({ presentation: { scale: 2, origin: { x: 100, y: 50 }, crop } });
        await h.renderer.ready;
        sample(h, 200, 50);
        const spots = allSpots(lake);
        for (const [index, sprite] of h.across().entries()) {
            const spot = spots[index];
            expect(sprite.position).toEqual([100 + (spot.x + 0.5) * 2, 50 + (spot.y + 0.5) * 2]);
            if (spot.x + tuning.armPx + 1 > crop.width) expect(sprite.visible).toBe(false);
        }
        expect(h.across().some(sprite => sprite.visible)).toBe(true);
        expect(Math.min(...h.across().map(sprite => sprite.scale[1]))).toBeCloseTo(2 / 4);
        h.renderer.destroy();
    });

    it('goes with the region it sits on, and makes nothing without the white texture', async () => {
        const h = harness();
        await h.renderer.ready;
        const target = h.surfaces().find(sprite => sprite.name.endsWith(':lake-centre'))!;
        const centre = h.glints().filter(sprite => sprite.name.includes(':lake-centre:'));
        expect(centre.length).toBeGreaterThan(0);
        target.destroy();
        expect(centre.every(sprite => sprite.destroyed)).toBe(true);
        expect(h.glints().length).toBeGreaterThan(0);
        h.renderer.destroy();

        const bare = harness({ white: false });
        expect(await bare.renderer.ready).toBe(true);
        expect(bare.glints()).toHaveLength(0);
        expect(bare.renderer.diagnostics().issues).toEqual(['Water glints: no white texture']);
        bare.renderer.destroy();
    });
});

describe('water glints: the visit budget', () => {
    it('fits every shipped sidecar\'s night: Full glints, every fall\'s spray and a biome\'s particles under the cap', () => {
        const spray = BALANCE.zoneAmbience.water.spray;
        const perFall = Math.min(spray.count, Math.ceil(spray.ratePerSecond * spray.lifetimeMs / 1000));
        const files = readdirSync('public/zone-ambience').filter(file => file.endsWith('.json'));
        expect(files.length).toBeGreaterThan(0);
        for (const file of files) {
            const sidecar = JSON.parse(readFileSync(`public/zone-ambience/${file}`, 'utf8')) as { water?: { kind: string; spray?: boolean }[] };
            const falls = (sidecar.water ?? []).filter(region => region.kind === 'falling' && region.spray).length;
            expect(tuning.maxGlints * 2 + falls * perFall + BALANCE.zoneAmbience.biome.particleCount, file)
                .toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.maxParticles);
        }
    });
});
