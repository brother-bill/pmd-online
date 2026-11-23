import { readFileSync } from 'node:fs';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import PEANUT from '../../../../../../public/zone-ambience/peanut-swamp.json';
import TURTLE from '../../../../../../public/zone-ambience/turtleshell-pond.json';
import { TestEventEmitter } from '../../../../../testing/phaser.mock';
import { decodeRuns, loadPixelFixture, paintingFacts, standInPainting } from '../../../../../testing/zone-pixels/pixel-fixtures';
import { BALANCE } from '../../../../shared/config/balance.config';
import { parseZoneAmbienceSpec, type ZoneAmbienceDependencies } from '../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { rasterWaterRegions } from '../../../../core/scenes/district-kit/ambience/water/water-regions';
import { bakeWaterFrame } from '../../../../core/scenes/district-kit/ambience/water/water-frame';
import { WaterRenderer, ZoneAmbienceBudget } from '../../../../core/scenes/district-kit/ambience/water/water-renderer';

// Each painting's reviewed water rule (`isWaterPixel`), its painted
// reflection colors and the shipped bake over its real pixels are the zone
// pixel generator's (`src/testing/zone-pixels/native-home-pond-ambience.derive.ts`);
// this spec reads their verdicts. The renderer itself bakes and mounts over
// the painting's stand-in: its size and real alpha, each pixel its own
// hashed color, so a frame that copies or lifts the wrong pixel still fails.
interface DerivedPond {
    width: number; height: number;
    /** Opaque native water by the zone's reviewed rule, as runs. */
    water: number[];
    /** Turtleshell Pond's four painted reflection colors, as runs. */
    reflection?: number[];
    /** `bakeWaterFrame` over the real painting: frames 0 and 4 differ per region; the lift bound over every frame. */
    shimmer: { regions: { id: string; changes: boolean }[]; outside: number; worst: number };
}
const DERIVED = loadPixelFixture<Record<string, DerivedPond>>('native-home-pond-ambience');
const MANIFEST = JSON.parse(readFileSync('src/testing/fixtures/zone-manifest.json', 'utf8')) as { zones: { slug: string; sha256?: string }[] };

const ZONES = [
    { slug: 'peanut-swamp', sidecar: PEANUT, width: 528, height: 336, regions: 7,
        hash: '93cf8932dad8aad28f7a5231cc3ebec8a0a4f64beee3ee171fddf23f4812e0c6',
        protected: [[0, 0, 100, 46], [30, 72, 75, 62], [428, 66, 80, 62], [472, 196, 56, 68], [0, 286, 82, 50],
            [170, 8, 105, 105], [237, 110, 80, 53], [320, 87, 73, 60], [172, 293, 112, 43], [404, 278, 88, 58], [0, 154, 41, 75]],
    },
    { slug: 'turtleshell-pond', sidecar: TURTLE, width: 480, height: 336, regions: 4,
        hash: '86ced91b86f4b46f0a7fdfd7aa22d08b12496c9884c40cd95e8f710a726b07c2',
        protected: [[0, 0, 480, 48], [174, 8, 106, 80], [208, 56, 132, 160], [112, 100, 52, 56],
            [336, 184, 60, 62], [78, 190, 98, 54], [172, 148, 72, 70]],
    },
];

/** Native allocation and sprite seams used by the actual service-free renderer.
 * This proves its atlas/frame/ownership contracts, not WebGL appearance. */
function rendererScene() {
    const textures = new Map<string, object>([['painting', {}]]);
    const events = new TestEventEmitter();
    function sprite(x: number, y: number, key: string, frame: string | number) {
        const events = new TestEventEmitter();
        const item = { x, y, texture: { key }, frame, name: '', destroyed: false, scale: 1, visible: true, crop: [] as number[],
            setOrigin: () => item, setDepth: () => item,
            setPosition: (px: number, py: number) => { item.x = px; item.y = py; return item; },
            setScale: (value: number) => { item.scale = value; return item; },
            setCrop: (...value: number[]) => { item.crop = value; return item; },
            setVisible: (value: boolean) => { item.visible = value; return item; },
            setName: (name: string) => { item.name = name; return item; },
            setFrame: (frame: string | number) => { item.frame = frame; return item; },
            setTint: vi.fn(() => item), once: events.once.bind(events),
            destroy: vi.fn(() => { if (!item.destroyed) { item.destroyed = true; events.emit('destroy'); } }),
        };
        return item;
    }
    const sprites: ReturnType<typeof sprite>[] = [];
    const createCanvas = vi.fn((key: string, width: number, height: number) => {
        const frames = new Map<string | number, { x: number; y: number; w: number; h: number }>();
        const texture = { width, height, frames,
            getContext: () => ({ createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData: vi.fn() }),
            add: (name: string | number, _source: number, x: number, y: number, w: number, h: number) => frames.set(name, { x, y, w, h }),
            refresh: vi.fn(),
        };
        textures.set(key, texture); return texture;
    });
    const manager = { exists: (key: string) => textures.has(key), get: (key: string) => textures.get(key),
        createCanvas, remove: vi.fn((key: string) => textures.delete(key)) };
    const scene = { events, textures: manager, add: { sprite: (x: number, y: number, key: string, frame: string | number) => {
        const item = sprite(x, y, key, frame); sprites.push(item); return item;
    } } };
    return { scene: scene as unknown as Phaser.Scene, events, sprites, manager, textures };
}

for (const zone of ZONES) describe(`${zone.slug} genuine native pond masks`, () => {
    const image = standInPainting(zone.slug, 'pattern');
    const derived = DERIVED[zone.slug]!;
    const water = decodeRuns(derived.water);
    const spec = parseZoneAmbienceSpec(zone.sidecar, zone.slug, image)!;
    const regions = rasterWaterRegions(spec);

    it('matches the immutable native painting and strict dimensions without disabling the existing biome', () => {
        // The generator reads the painting held to this pin, the zone manifest's.
        expect(MANIFEST.zones.find(row => row.slug === zone.slug)?.sha256).toBe(zone.hash);
        const facts = paintingFacts(zone.slug);
        expect([facts.width, facts.height]).toEqual([zone.width, zone.height]);
        expect([image.width, image.height]).toEqual([zone.width, zone.height]);
        expect([derived.width, derived.height]).toEqual([zone.width, zone.height]);
        expect(water).toHaveLength(zone.width * zone.height);
        expect(spec).not.toBeNull();
        expect(spec.biome).toBeUndefined();
        expect(regions).toHaveLength(zone.regions);
        expect(spec.water.every(region => region.kind === 'still' && region.shoreFoam === false)).toBe(true);
        expect(spec.water.every(region => region.kind === 'still' && region.opacity ===
            (zone.slug === 'turtleshell-pond' ? 0.22 : 0.14))).toBe(true);
        expect(parseZoneAmbienceSpec(zone.sidecar, zone.slug, { width: zone.width + 1, height: zone.height })).toBeNull();
        expect(parseZoneAmbienceSpec(zone.sidecar, 'wrong-zone', image)).toBeNull();
    });

    it('selects only reviewed native water colours with one owner, excluding the entire protected artwork', () => {
        const selected = new Uint8Array(image.width * image.height);
        let wrong = 0, overlap = 0;
        for (const { mask } of regions) {
            expect(mask.px).toBeGreaterThan(250);
            for (let i = 0; i < mask.data.length; i++) if (mask.data[i]) {
                if (selected[i]) overlap++;
                selected[i] = 1;
                // Opaque and native water by the zone's reviewed rule, as the generator classed it.
                if (!water[i]) wrong++;
            }
        }
        expect(wrong, 'a destination pixel must be actual native water, not a blue shrub or land').toBe(0);
        expect(overlap).toBe(0);
        for (const [x, y, w, h] of zone.protected) {
            let covered = 0;
            for (let py = y; py < y + h; py++) for (let px = x; px < x + w; px++) covered += selected[py * image.width + px];
            expect(covered, `protected (${x},${y},${w},${h})`).toBe(0);
        }
    });

    if (zone.slug === 'turtleshell-pond') it('keeps the entire native northeast reflection inside one animated owner', () => {
        const reflection = regions.find(({ region }) => region.id === 'north-east-pond')!;
        // The native ring spans (348,170)..(363,181). The old y=181
        // closing edge sliced its final bright row into static water.
        for (let y = 170; y <= 181; y++) for (let x = 348; x <= 363; x++)
            expect(reflection.mask.data[y * image.width + x], `reflection (${x},${y})`).toBe(1);
        expect(reflection.mask.data[184 * image.width + 352], 'the protected shell exclusion remains outside').toBe(0);
    });

    if (zone.slug === 'turtleshell-pond') it('never splits a painted reflection component across animated and static water', () => {
        // The painted reflection colors (208,232,240 184,232,240 176,248,224 224,248,224), as the generator classed each pixel.
        const reflection = decodeRuns(derived.reflection!);
        expect(reflection).toHaveLength(image.width * image.height);
        const visited = new Uint8Array(image.width * image.height);
        const colourAt = (i: number) => reflection[i] === 1;
        let checked = 0;
        for (let i = 0; i < visited.length; i++) {
            if (visited[i] || !colourAt(i)) continue;
            visited[i] = 1;
            const component = [i];
            for (let n = 0; n < component.length; n++) {
                const p = component[n], x = p % image.width, y = Math.floor(p / image.width);
                for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                    const nx = x + dx, ny = y + dy, next = ny * image.width + nx;
                    if (nx < 0 || ny < 0 || nx >= image.width || ny >= image.height || visited[next] || !colourAt(next)) continue;
                    visited[next] = 1; component.push(next);
                }
            }
            if (component.length < 4) continue;
            checked++;
            const owners = new Set(component.map(p => regions.findIndex(region => region.mask.data[p] !== 0)));
            expect(owners.size, `reflection component at (${i % image.width},${Math.floor(i / image.width)})`).toBe(1);
        }
        expect(checked).toBe(42);
    });

    it('bakes changing native shimmer while preserving transparent holes and leaving room for biome textures', () => {
        let retained = 0;
        for (const raster of regions) {
            const bounds = raster.mask.bounds!;
            const first = bakeWaterFrame(image, raster, 0), next = bakeWaterFrame(image, raster, 4);
            expect(next).not.toEqual(first);
            for (let y = 0; y < bounds.h; y++) for (let x = 0; x < bounds.w; x++) {
                if (!raster.mask.data[(y + bounds.y) * image.width + x + bounds.x])
                    expect(first[(y * bounds.w + x) * 4 + 3]).toBe(0);
            }
            const width = BALANCE.zoneAmbience.water.frameCount * (bounds.w + 2) - 2;
            expect(width).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.maxAtlasDimension);
            expect(width * bounds.h).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.maxAtlasPixels);
            retained += width * bounds.h * BALANCE.zoneAmbience.limits.retainedBytesPerPixel;
        }
        expect(regions.length + 1).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.maxTextures);
        expect(retained + 4096).toBeLessThanOrEqual(BALANCE.zoneAmbience.limits.resourceBudgetBytes);
        // The same bake over the real painting's colors changes too, region for region.
        expect(derived.shimmer.regions).toEqual(regions.map(({ region }) => ({ id: region.id, changes: true })));
    });

    it('only lifts native water colour within the shared translucent shimmer, so a mask edge cannot recolour it', () => {
        // The visible seam is static painting beside composited overlay. An
        // opaque regional-mean recolour (the first Turtle browser run) darkens
        // or shifts pixels past this bound; a translucent native lift cannot.
        let worst = 0, outside = 0;
        for (const raster of regions) {
            const { x, y, w, h } = raster.mask.bounds!;
            const alpha = BALANCE.zoneAmbience.water.opacity * (raster.region.kind === 'still' ? raster.region.opacity ?? 1 : 1);
            for (let frame = 0; frame < BALANCE.zoneAmbience.water.frameCount; frame++) {
                const out = bakeWaterFrame(image, raster, frame);
                for (let row = 0; row < h; row++) for (let column = 0; column < w; column++) {
                    const source = ((y + row) * image.width + x + column) * 4, target = (row * w + column) * 4;
                    if (!out[target + 3]) continue;
                    if (Math.abs(out[target + 3] - image.data[source + 3] * alpha) > 1) outside++;
                    for (let c = 0; c < 3; c++) {
                        // What the overlay adds to the painting beneath it once composited.
                        const native = image.data[source + c];
                        const lift = (out[target + c] - native) * out[target + 3] / 255;
                        if (lift < 0 || lift > (255 - native) * alpha + 0.5) outside++;
                        worst = Math.max(worst, lift);
                    }
                }
            }
        }
        expect(outside, 'composited pixels that darken, recolour or exceed the translucent lift').toBe(0);
        expect(worst, 'the shimmer is visible at all').toBeGreaterThan(1);
        // The same bound and the size of the lift over the real painting's colors.
        expect(derived.shimmer.outside, 'native composited pixels that darken, recolour or exceed the translucent lift').toBe(0);
        expect(derived.shimmer.worst, 'the shimmer is visible at all on the native water').toBeGreaterThan(1);
        expect(derived.shimmer.worst, 'quiet native pond shimmer stays within eight RGB levels').toBeLessThanOrEqual(8);
    });

    it('mounts all actual atlases, freezes live motion, suspends and releases owned resources', async () => {
        const f = rendererScene(), budget = new ZoneAmbienceBudget();
        const biome = budget.reserve(4096, 1, 24)!;
        expect(biome).not.toBeNull();
        let reduced = false;
        const dependencies: ZoneAmbienceDependencies = { isVisitValid: () => true, reducedMotion: () => reduced,
            lightingFrame: () => ({ tint: 0xffffff, duskMix: 0, nightStrength: 0, emissiveStrength: 0, shadow: { x: 0, y: 0 }, lightModulation: 1 }) };
        const renderer = new WaterRenderer(f.scene, spec, dependencies, { paintingKey: 'painting', pixels: image, budget });
        expect(await renderer.ready).toBe(true);
        expect(renderer.diagnostics()).toMatchObject({ state: 'ready', regionCount: zone.regions, textureCount: zone.regions, issues: [] });
        expect(f.sprites.every(sprite => sprite.frame === '0')).toBe(true);
        renderer.update(250);
        // Identity presentation: every layer sits on its own region's native bounds, uncropped.
        expect(f.sprites.map(sprite => [sprite.name, sprite.x, sprite.y, sprite.scale, sprite.visible, ...sprite.crop]))
            .toEqual(regions.map(({ region, mask: { bounds } }) =>
                [`${zone.slug}:water:${region.id}`, bounds!.x, bounds!.y, 1, true, 0, 0, bounds!.w, bounds!.h]));
        expect(f.sprites.some(sprite => sprite.frame !== '0')).toBe(true);
        reduced = true; renderer.update(250);
        expect(f.sprites.every(sprite => sprite.frame === '0')).toBe(true);
        reduced = false; renderer.update(250);
        const frames = f.sprites.map(sprite => sprite.frame);
        renderer.suspend(); renderer.update(5000);
        expect(f.sprites.map(sprite => sprite.frame)).toEqual(frames);
        renderer.resume();
        f.events.emit('shutdown'); renderer.destroy();
        expect(f.sprites.every(sprite => sprite.destroy.mock.calls.length === 1)).toBe(true);
        expect([...f.textures.keys()]).toEqual(['painting']);
        expect(f.events.listenerCount('update')).toBe(0);
        biome();
        expect(budget.reserve(BALANCE.zoneAmbience.limits.resourceBudgetBytes, BALANCE.zoneAmbience.limits.maxTextures, 0, 'authored')).not.toBeNull();
    });

    it('cannot allocate an old visit atlas after a held native readback finishes', async () => {
        const f = rendererScene();
        let finish!: (value: typeof image) => void;
        const pending = new Promise<typeof image>(resolve => { finish = resolve; });
        const dependencies: ZoneAmbienceDependencies = { isVisitValid: () => true, reducedMotion: () => false,
            lightingFrame: () => ({ tint: 0xffffff, duskMix: 0, nightStrength: 0, emissiveStrength: 0, shadow: { x: 0, y: 0 }, lightModulation: 1 }) };
        const renderer = new WaterRenderer(f.scene, spec, dependencies, { paintingKey: 'painting', pixels: () => pending, budget: new ZoneAmbienceBudget() });
        f.events.emit('shutdown'); finish(image);
        expect(await renderer.ready).toBe(false);
        expect(f.manager.createCanvas).not.toHaveBeenCalled();
        expect(f.sprites).toHaveLength(0);
        expect([...f.textures.keys()]).toEqual(['painting']);
    });
});
