import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import MANIFEST from '../../../../../../testing/fixtures/zone-manifest.json';
import { decodeRuns, loadPixelFixture, paintingFacts, standInPainting } from '../../../../../../testing/zone-pixels/pixel-fixtures';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { lightingAtMinute } from '../../../../../shared/lib/lighting/lighting-clock';
import type { ZoneAmbienceDependencies, ZoneAmbienceQuality, ZoneAmbienceSpec } from '../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { parseZoneAmbienceSpec } from '../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { DISTRICT_LIGHTING_DEPTHS } from '../../district-plumbing';
import type { PixelBuffer } from '../../district-water-mask';
import { ZoneAmbienceBudget } from '../water/water-renderer';
import { bakeLavaFrame, lavaCycleSeconds, lavaFrameIndex } from './lava-frame';
import { rasterLavaRegions } from './lava-regions';
import { LAVA_SURFACE_DEPTH, LavaRenderer } from './lava-renderer';

// Volcanic Pit at its native size. The regions below are traced on its six
// painted lava falls (a probe of the lava palette's connected components:
// x 65-94 down to y 136 over a foot 57-102 to y 167, mirrored at 385-414,
// and the short falls at 193-206 and 25-38); no shipped sidecar authors lava
// yet, so this spec carries its own. The renderer bakes from a 'pattern'
// stand-in (the painting's size and alpha, a color per pixel hashed from its
// position), so a frame that copies the wrong pixels still fails. What the
// painting's own colors say (which pixels are lava, how much of each region
// the bake moves) the zone pixel generator derived from it
// (`src/testing/zone-pixels/lava-renderer.derive.ts`).
const SLUG = 'volcanic-pit';
const record = MANIFEST.zones.find(row => row.slug === SLUG)!;
const facts = paintingFacts(SLUG);
const painting: PixelBuffer = standInPainting(SLUG, 'pattern');
const LAVA = loadPixelFixture<{
    width: number;
    height: number;
    /** The painting's lava palette (hot orange to yellow), as runs. */
    molten: number[];
    regions: { id: string; bounds: { x: number; y: number; w: number; h: number } | null; px: number }[];
    frameCount: number;
    /** Per region: the share of its pixels the bake recolors between frame 0 and a quarter loop, on the painting's colors. */
    changed: Record<string, number>;
}>('lava-renderer');
const MOLTEN = decodeRuns(LAVA.molten);

const cascade = (x: number) => ({
    id: x < 240 ? 'west-cascade' : 'east-cascade', kind: 'falling' as const, height: 136,
    outline: [{ x, y: 0 }, { x: x + 30, y: 0 }, { x: x + 30, y: 136 }, { x: x + 38, y: 144 },
        { x: x + 38, y: 168 }, { x: x - 8, y: 168 }, { x: x - 8, y: 144 }, { x, y: 136 }],
    footBand: [{ x: x - 8, y: 144 }, { x: x + 38, y: 144 }, { x: x + 38, y: 168 }, { x: x - 8, y: 168 }],
});
const SPEC: ZoneAmbienceSpec = parseZoneAmbienceSpec({
    version: 1, slug: SLUG, painting: { width: 480, height: 312 }, water: [],
    lava: [
        cascade(65), cascade(385),
        { id: 'north-runnel', kind: 'flowing', direction: { x: 0, y: 1 }, speed: 8,
            outline: [{ x: 193, y: 0 }, { x: 207, y: 0 }, { x: 207, y: 40 }, { x: 193, y: 40 }] },
        { id: 'west-basin', kind: 'pool', pulse: 2, glow: 0.6,
            outline: [{ x: 19, y: 97 }, { x: 45, y: 97 }, { x: 45, y: 109 }, { x: 19, y: 109 }] },
    ],
}, SLUG, painting)!;
/** On the painting's lava palette: hot orange to yellow. */
const molten = (p: number) => MOLTEN[p] === 1;

interface FakeTexture { key: string; width: number; height: number; data: Uint8ClampedArray; filter?: number;
    frames: Map<string, { x: number; y: number; w: number; h: number }> }
interface FakeSprite { key: string; frame: string; depth: number; blend: string | number; alpha: number; visible: boolean;
    tint?: number; scale: [number, number]; position: [number, number]; destroyed: boolean; name: string; destroy(): void }

function harness(options: { quality?: ZoneAmbienceQuality; reduced?: boolean; minute?: number; budget?: ZoneAmbienceBudget;
    pixels?: PixelBuffer | (() => Promise<PixelBuffer | null>) } = {}) {
    const listeners = new Map<string, Set<(...args: number[]) => void>>();
    const events = {
        on: (name: string, callback: (...args: number[]) => void) => { const set = listeners.get(name) ?? new Set(); set.add(callback); listeners.set(name, set); },
        once(name: string, callback: (...args: number[]) => void) { this.on(name, callback); },
        off: (name: string, callback: (...args: number[]) => void) => { listeners.get(name)?.delete(callback); },
        emit: (name: string, ...args: number[]) => { for (const callback of [...(listeners.get(name) ?? [])]) callback(...args); },
        count: () => [...listeners.values()].reduce((total, set) => total + set.size, 0),
    };
    const textures = new Map<string, FakeTexture>();
    const removed: string[] = [];
    const sprites: FakeSprite[] = [];
    const scene = {
        events,
        textures: {
            exists: (key: string) => textures.has(key), get: (key: string) => textures.get(key),
            remove: (key: string) => { removed.push(key); textures.delete(key); },
            createCanvas: (key: string, width: number, height: number) => {
                const texture: FakeTexture = { key, width, height, data: new Uint8ClampedArray(width * height * 4), frames: new Map() };
                textures.set(key, texture);
                return {
                    getContext: () => ({ createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
                        putImageData: (image: { data: Uint8ClampedArray }) => { texture.data = new Uint8ClampedArray(image.data); } }),
                    add: (name: string, _source: number, x: number, y: number, w: number, h: number) => { texture.frames.set(name, { x, y, w, h }); },
                    refresh: vi.fn(), setFilter: (mode: number) => { texture.filter = mode; },
                };
            },
        },
        add: {
            sprite: (_x: number, _y: number, key: string, frame?: string) => {
                const destroyers: (() => void)[] = [];
                const sprite: FakeSprite & Record<string, unknown> = {
                    key, frame: frame ?? '__BASE', depth: 0, blend: 0, alpha: 1, visible: true, scale: [1, 1], position: [0, 0],
                    destroyed: false, name: '',
                    setOrigin: () => sprite, setName: (name: string) => { sprite.name = name; return sprite; },
                    setDepth: (depth: number) => { sprite.depth = depth; return sprite; },
                    setBlendMode: (blend: string | number) => { sprite.blend = blend; return sprite; },
                    setTint: (tint: number) => { sprite.tint = tint; return sprite; },
                    setAlpha: (alpha: number) => { sprite.alpha = alpha; return sprite; },
                    setVisible: (visible: boolean) => { sprite.visible = visible; return sprite; },
                    setFrame: (name: string) => { sprite.frame = name; return sprite; },
                    setScale: (x: number, y = x) => { sprite.scale = [x, y]; return sprite; },
                    setPosition: (x: number, y: number) => { sprite.position = [x, y]; return sprite; },
                    setCrop: () => sprite,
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
    let minute = options.minute ?? 0;
    const dependencies: ZoneAmbienceDependencies = {
        isVisitValid: () => true, reducedMotion: () => reduced,
        lightingFrame: () => lightingAtMinute(minute, {}, 0), quality: () => quality,
    };
    const budget = options.budget ?? new ZoneAmbienceBudget();
    const renderer = new LavaRenderer(scene as unknown as Phaser.Scene, SPEC, dependencies, {
        pixels: options.pixels ?? painting, budget,
    });
    const surfaces = () => sprites.filter(sprite => !sprite.destroyed && sprite.name.includes(':lava:'));
    const halos = () => sprites.filter(sprite => !sprite.destroyed && sprite.name.includes(':lava-glow:'));
    return {
        renderer, events, textures, removed, sprites, surfaces, halos, budget,
        setQuality: (value: ZoneAmbienceQuality) => { quality = value; },
        setReduced: (value: boolean) => { reduced = value; },
        setMinute: (value: number) => { minute = value; },
    };
}
/** Frame `name`'s pixels out of the atlas, row-major RGBA. */
function framePixels(texture: FakeTexture, name: string): Uint8ClampedArray {
    const rect = texture.frames.get(name)!;
    const out = new Uint8ClampedArray(rect.w * rect.h * 4);
    for (let row = 0; row < rect.h; row++) {
        out.set(texture.data.subarray(((rect.y + row) * texture.width + rect.x) * 4, ((rect.y + row) * texture.width + rect.x + rect.w) * 4), row * rect.w * 4);
    }
    return out;
}

describe('LavaRenderer on Volcanic Pit', () => {
    it('reads the manifest painting, and every region sits on painted lava', () => {
        expect([facts.width, facts.height]).toEqual([record.width, record.height]);
        expect([LAVA.width, LAVA.height]).toEqual([record.width, record.height]);
        expect(SPEC).not.toBeNull();
        // The generator's regions are this spec's.
        expect(rasterLavaRegions(SPEC).map(raster => ({ id: raster.region.id, bounds: raster.bounds, px: raster.px }))).toEqual(LAVA.regions);
        for (const raster of rasterLavaRegions(SPEC)) {
            let lava = 0;
            raster.mask.forEach((on, p) => { if (on && molten(p)) lava++; });
            expect(lava / raster.px, raster.region.id).toBeGreaterThan(0.85);
        }
    });

    it('mounts one atlas and one glow texture, inside the visit budget, and states its bytes', async () => {
        const h = harness();
        expect(await h.renderer.ready).toBe(true);
        const diagnostics = h.renderer.diagnostics();
        expect(diagnostics).toMatchObject({ state: 'ready', regionCount: 4, particleCount: 0, textureCount: 2, issues: [] });
        const [atlas, glow] = [...h.textures.values()];
        const size = BALANCE.zoneAmbience.lava.glow.sizePx;
        expect([glow.width, glow.height]).toEqual([size, size]);
        // Retained bytes are each texture's area at the budget's per-pixel rate: nothing else is held.
        expect(diagnostics.retainedBytes).toBe((atlas.width * atlas.height + size * size) * BALANCE.zoneAmbience.limits.retainedBytesPerPixel);
        expect(diagnostics.retainedBytes).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.resourceBudgetBytes / 8);
        expect(atlas.width).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.maxAtlasDimension);
        expect(atlas.width * atlas.height).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.maxAtlasPixels);
        // One frame per loop step per region.
        expect(atlas.frames.size).toBe(4 * BALANCE.zoneAmbience.lava.frameCount);
        h.renderer.destroy();
    });

    it('draws frame 0 as the painting exactly, and later frames from its own pixels', async () => {
        const h = harness();
        await h.renderer.ready;
        const atlas = [...h.textures.values()][0];
        for (const [row, raster] of rasterLavaRegions(SPEC).entries()) {
            const { x, y, w, h: height } = raster.bounds!;
            const first = framePixels(atlas, `${row}:0`);
            // A quarter loop: the two cross-faded copies sit a half wavelength apart, and the heat is half up.
            const middle = framePixels(atlas, `${row}:${BALANCE.zoneAmbience.lava.frameCount / 4}`);
            let changed = 0;
            for (let line = 0; line < height; line++) for (let column = 0; column < w; column++) {
                const p = (y + line) * painting.width + x + column, q = (line * w + column) * 4;
                const expected = raster.mask[p] ? [...painting.data.subarray(p * 4, p * 4 + 4)] : [0, 0, 0, 0];
                expect([...first.subarray(q, q + 4)]).toEqual(expected);
                // Every later frame keeps the mask: nothing is drawn outside it, and inside it stays opaque art.
                expect(middle[q + 3]).toBe(expected[3]);
                if (middle[q] !== first[q] || middle[q + 1] !== first[q + 1] || middle[q + 2] !== first[q + 2]) changed++;
            }
            expect(changed / raster.px, raster.region.id).toBeGreaterThan(0.05);
            // …and on the painting's own colors, the same quarter loop moves as much.
            expect(LAVA.frameCount).toBe(BALANCE.zoneAmbience.lava.frameCount);
            expect(LAVA.changed[raster.region.id], raster.region.id).toBeGreaterThan(0.05);
        }
        h.renderer.destroy();
    });

    it('advances the frames on the scene loop and comes round again', async () => {
        const h = harness();
        await h.renderer.ready;
        const runnel = SPEC.lava!.find(region => region.id === 'north-runnel')!;
        const cycleMs = lavaCycleSeconds(runnel) * 1000;
        const sprite = h.surfaces().find(item => item.name.endsWith('north-runnel'))!;
        expect(sprite.frame.endsWith(':0')).toBe(true);
        const seen = new Set<string>();
        // Half a frame in first, so each step lands mid-frame rather than on a rounding edge.
        h.events.emit('update', 0, cycleMs / BALANCE.zoneAmbience.lava.frameCount / 2);
        expect(sprite.frame.endsWith(':0')).toBe(true);
        for (let step = 0; step < BALANCE.zoneAmbience.lava.frameCount; step++) {
            h.events.emit('update', 0, cycleMs / BALANCE.zoneAmbience.lava.frameCount);
            seen.add(sprite.frame);
        }
        expect(seen.size).toBe(BALANCE.zoneAmbience.lava.frameCount);
        expect(sprite.frame.endsWith(':0')).toBe(true);
        expect(lavaFrameIndex(cycleMs * 1.5, runnel, 12)).toBe(6);
        h.renderer.destroy();
    });

    it('freezes on frame 0 with a steady glow under reduced motion', async () => {
        const h = harness({ reduced: true });
        await h.renderer.ready;
        const alphas = () => h.halos().map(halo => halo.alpha);
        const before = alphas();
        expect(before.every(alpha => alpha > 0)).toBe(true);
        for (let i = 0; i < 20; i++) h.events.emit('update', 0, 137);
        expect(h.surfaces().every(sprite => sprite.frame.endsWith(':0'))).toBe(true);
        expect(alphas()).toEqual(before);
        // Released, the loop resumes from where it stood: still frame 0, then onward.
        h.setReduced(false);
        for (let i = 0; i < 5; i++) h.events.emit('update', 0, 137);
        expect(h.surfaces().some(sprite => !sprite.frame.endsWith(':0'))).toBe(true);
        expect(alphas()).not.toEqual(before);
        h.renderer.destroy();
    });

    it('glows by the hour: none by day, an ADD halo over the light map at night that flickers', async () => {
        const h = harness({ minute: 720 });
        await h.renderer.ready;
        expect(h.halos()).toHaveLength(4);
        expect(h.halos().every(halo => !halo.visible && halo.alpha === 0)).toBe(true);
        for (const halo of h.halos()) {
            expect(halo).toMatchObject({ blend: 'ADD', tint: BALANCE.zoneNight.lava.colour, depth: DISTRICT_LIGHTING_DEPTHS.emissive });
        }
        expect(h.surfaces().every(sprite => sprite.depth === LAVA_SURFACE_DEPTH)).toBe(true);
        expect([...h.textures.values()][1].filter).toBe(0);
        h.setMinute(0);
        h.events.emit('update', 0, 16);
        const night = h.halos().map(halo => halo.alpha);
        expect(h.halos().every(halo => halo.visible)).toBe(true);
        const frame = lightingAtMinute(0, {}, 0);
        const basin = h.halos().find(halo => halo.name.endsWith('west-basin'))!;
        const cascade = h.halos().find(halo => halo.name.endsWith('west-cascade'))!;
        // The basin authors glow 0.6; the cascade takes the night's default.
        expect(basin.alpha / cascade.alpha).toBeGreaterThan(0.6 / BALANCE.zoneNight.lava.glow * 0.8);
        expect(basin.alpha / cascade.alpha).toBeLessThan(0.6 / BALANCE.zoneNight.lava.glow * 1.2);
        expect(Math.max(...night)).toBeLessThanOrEqual(BALANCE.zoneAmbience.lava.glow.opacity * frame.emissiveStrength * 1.2);
        // The halo covers the region's box and a pad each side.
        const pad = BALANCE.zoneAmbience.lava.glow.padPx;
        const size = BALANCE.zoneAmbience.lava.glow.sizePx;
        expect(cascade.position).toEqual([57 - pad, -pad]);
        expect(cascade.scale).toEqual([(46 + pad * 2) / size, (168 + pad * 2) / size]);
        h.events.emit('update', 0, 450);
        expect(h.halos().map(halo => halo.alpha)).not.toEqual(night);
        h.renderer.destroy();
    });

    it('costs under half on Light: half the frames, a smaller halo, and a steady glow', async () => {
        const full = harness();
        await full.renderer.ready;
        const light = harness({ quality: 'light' });
        await light.renderer.ready;
        const fullBytes = full.renderer.diagnostics().retainedBytes, lightBytes = light.renderer.diagnostics().retainedBytes;
        expect(lightBytes).toBeLessThanOrEqual(fullBytes / 2);
        expect(light.renderer.diagnostics()).toMatchObject({ regionCount: 4, textureCount: 2 });
        expect([...light.textures.values()][0].frames.size).toBe(4 * BALANCE.zoneAmbience.lava.lightFrameCount);
        expect(BALANCE.zoneAmbience.lava.lightFrameCount * 2).toBe(BALANCE.zoneAmbience.lava.frameCount);
        const steady = light.halos().map(halo => halo.alpha);
        expect(steady.every(alpha => alpha > 0)).toBe(true);
        for (let i = 0; i < 10; i++) light.events.emit('update', 0, 97);
        expect(light.halos().map(halo => halo.alpha)).toEqual(steady);
        expect(light.surfaces().some(sprite => !sprite.frame.endsWith(':0'))).toBe(true);
        full.renderer.destroy(); light.renderer.destroy();
    });

    it('reads the video setting live: a switch rebuilds at the new cost from a fresh read', async () => {
        const reader = vi.fn(async () => painting);
        const h = harness({ pixels: reader });
        await h.renderer.ready;
        const fullBytes = h.renderer.diagnostics().retainedBytes;
        const firstAtlas = [...h.textures.keys()][0];
        h.setQuality('light');
        h.events.emit('update', 0, 16);
        await vi.waitFor(() => expect(h.renderer.diagnostics().regionCount).toBe(4));
        expect(reader).toHaveBeenCalledTimes(2);
        expect(h.removed).toContain(firstAtlas);
        expect(h.renderer.diagnostics().retainedBytes).toBeLessThanOrEqual(fullBytes / 2);
        expect(h.textures.size).toBe(2);
        h.renderer.destroy();
    });

    it('releases every texture, sprite, listener and byte of budget on destroy', async () => {
        const budget = new ZoneAmbienceBudget();
        const h = harness({ budget });
        await h.renderer.ready;
        expect(h.events.count()).toBeGreaterThan(0);
        h.renderer.destroy(); h.renderer.destroy();
        expect(h.textures.size).toBe(0);
        expect(h.sprites.every(sprite => sprite.destroyed)).toBe(true);
        expect(h.events.count()).toBe(0);
        expect(h.renderer.diagnostics()).toMatchObject({ state: 'destroyed', regionCount: 0, textureCount: 0, retainedBytes: 0 });
        // The whole budget is free again.
        const limits = BALANCE.zoneAmbience.limits;
        expect(budget.reserve(limits.resourceBudgetBytes, limits.maxTextures, 0, 'authored')).not.toBeNull();
    });

    it('leaves a region as painted when the visit budget refuses it, and never throws', async () => {
        const budget = new ZoneAmbienceBudget();
        const limits = BALANCE.zoneAmbience.limits;
        budget.reserve(limits.resourceBudgetBytes - 1000, limits.maxTextures - 1, 0, 'authored');
        const h = harness({ budget });
        expect(await h.renderer.ready).toBe(false);
        const diagnostics = h.renderer.diagnostics();
        expect(diagnostics.state).toBe('failed');
        expect(diagnostics.issues.some(issue => issue.startsWith('Visit resource budget'))).toBe(true);
        h.renderer.destroy();
    });

    it('fails without allocating when the pixels do not match the painting', async () => {
        const h = harness({ pixels: { width: 8, height: 8, data: new Uint8ClampedArray(256) } });
        expect(await h.renderer.ready).toBe(false);
        expect(h.textures.size).toBe(0);
        expect(h.sprites).toHaveLength(0);
        h.renderer.destroy();
    });

    it('bakes the same frame for the same inputs (no RNG)', () => {
        const raster = rasterLavaRegions(SPEC)[0];
        expect(bakeLavaFrame(painting, raster, 5, 12)).toEqual(bakeLavaFrame(painting, raster, 5, 12));
    });
});
