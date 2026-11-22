import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../../../../../shared/config/balance.config';
import type { ZoneAmbienceDependencies, ZoneAmbienceSpec } from '../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { WaterRenderer, ZoneAmbienceBudget, waterAtlasClaim, waterAtlasSize } from './water-renderer';
import { rasterWaterRegions } from './water-regions';
import { waterCycleSeconds } from './water-frame';

const rectangle = (x: number, y: number, w: number, h: number) => [
    { x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h },
];
const pixels = { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4).fill(128) };
const spec: ZoneAmbienceSpec = { version: 1, slug: 'test', painting: { width: 8, height: 8 }, water: [
    { id: 'fall', kind: 'falling', outline: rectangle(1, 1, 6, 6), height: 6, footBand: rectangle(1, 5, 6, 2), spray: true, shoreFoam: true },
] };
function events() {
    const callbacks = new Map<string, Set<(...args: number[]) => void>>();
    return {
        on: vi.fn((name: string, callback: (...args: number[]) => void) => { const set = callbacks.get(name) ?? new Set(); set.add(callback); callbacks.set(name, set); }),
        once(name: string, callback: (...args: number[]) => void) { this.on(name, callback); },
        off: vi.fn((name: string, callback: (...args: number[]) => void) => callbacks.get(name)?.delete(callback)),
        emit(name: string, ...args: number[]) { for (const callback of [...(callbacks.get(name) ?? [])]) callback(...args); },
    };
}
function registry(Texture?: typeof Phaser.Textures.Texture) {
    const atlases = new Map<string, Phaser.Textures.Texture>();
    const textures = new Map<string, object>([['painting', {}]]);
    return {
        exists: (key: string) => textures.has(key), get: (key: string) => textures.get(key),
        remove: vi.fn((key: string) => textures.delete(key)),
        frameName: (key: string, frame: string | number) => atlases.get(key)?.get(frame).name ?? frame,
        atlas: (key: string) => atlases.get(key),
        createCanvas: vi.fn((key: string, width: number, height: number) => {
            // Exercise the installed registry's actual add/get/Frame implementation;
            // canvas/GPU allocation remains the existing boundary fixture.
            const atlas: Phaser.Textures.Texture | undefined = Texture ? Object.assign(Object.create(Texture.prototype), {
                key, frames: {}, firstFrame: '__BASE', frameTotal: 1, source: [{ width, height }],
            }) : undefined;
            if (atlas) atlases.set(key, atlas);
            const texture = { key, width, height, frames: new Map<string | number, { x: number; y: number; w: number; h: number }>(),
                data: new Uint8ClampedArray(),
                getContext: () => ({ createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
                    putImageData: (image: { data: Uint8ClampedArray }) => { texture.data = new Uint8ClampedArray(image.data); } }),
                add: (frame: string | number, _source: number, x: number, y: number, w: number, h: number) => { texture.frames.set(frame, { x, y, w, h }); atlas?.add(frame, 0, x, y, w, h); }, refresh: vi.fn() };
            textures.set(key, texture); return texture;
        }),
    };
}
function makeSprite(x: number, y: number, key: string, frame: string | number) {
        const bus = events();
        const sprite = { x, y, frame, texture: { key }, visible: true, alpha: 1, destroyed: false, scale: 1, crop: [] as number[],
            setScale: (value: number) => { sprite.scale = value; return sprite; },
            setCrop: (...value: number[]) => { sprite.crop = value; return sprite; },
            setOrigin: vi.fn(() => sprite), setDepth: vi.fn(() => sprite), setName: vi.fn(() => sprite),
            setTint: vi.fn(() => sprite), setFrame: vi.fn((value: string | number) => { sprite.frame = value; return sprite; }),
            setVisible: (value: boolean) => { sprite.visible = value; return sprite; },
            setAlpha: (value: number) => { sprite.alpha = value; return sprite; },
            setPosition: (px: number, py: number) => { sprite.x = px; sprite.y = py; return sprite; },
            once: bus.once.bind(bus), destroy: vi.fn(() => { if (!sprite.destroyed) { sprite.destroyed = true; bus.emit('destroy'); } }),
        };
        return sprite;
}
function fakeScene(textures = registry()) {
    const sprites: ReturnType<typeof makeSprite>[] = [];
    const scene = { textures, events: events(), add: { sprite: (x: number, y: number, key: string, frame: string | number) => {
        const sprite = makeSprite(x, y, key, textures.frameName(key, frame));
        sprite.setFrame.mockImplementation(value => { sprite.frame = textures.frameName(key, value); return sprite; });
        sprites.push(sprite); return sprite;
    } } };
    return { scene: scene as unknown as Phaser.Scene, textures, sprites, events: scene.events };
}
function deps() {
    let valid = true, reduced = false, tint = 0xffffff;
    const registrations: { destroy: ReturnType<typeof vi.fn> }[] = [];
    const dependencies: ZoneAmbienceDependencies = {
        isVisitValid: () => valid, reducedMotion: () => reduced,
        lightingFrame: () => ({ tint, duskMix: 0, nightStrength: 0, emissiveStrength: 0, shadow: { x: 0, y: 0 }, lightModulation: 1 }),
        registerLighting: vi.fn(() => { const registration = { destroy: vi.fn(), setBaseTint: vi.fn() }; registrations.push(registration); return registration; }),
    };
    return { dependencies, registrations, invalidate: () => { valid = false; }, reduce: (value: boolean) => { reduced = value; }, tint: (value: number) => { tint = value; } };
}
function mount(fake = fakeScene(), dependency = deps(), budget = new ZoneAmbienceBudget(), art: typeof pixels | (() => Promise<typeof pixels | null>) = pixels) {
    const renderer = new WaterRenderer(fake.scene, spec, dependency.dependencies, { paintingKey: 'painting', pixels: art, budget });
    return { fake, dependency, renderer, budget };
}

describe('service-free water renderer', () => {
    it.each([
        [2, 1, 5, 6, [1, 0, 5, 6]],
        [1, 2, 6, 5, [0, 1, 6, 5]],
        [0, 0, 5, 8, [0, 0, 4, 6]],
        [0, 0, 8, 5, [0, 0, 6, 4]],
    ] as const)('clips native edge crop %s,%s without moving the source origin', async (x, y, width, height, crop) => {
        const fake = fakeScene();
        const renderer = new WaterRenderer(fake.scene, spec, deps().dependencies, { paintingKey: 'painting', pixels,
            budget: new ZoneAmbienceBudget(), presentation: { scale: 2, origin: { x: 30, y: 50 }, crop: { x, y, width, height } } });
        await renderer.ready;
        expect(fake.sprites[0]).toMatchObject({ x: 30 + (1 - x) * 2, y: 50 + (1 - y) * 2, scale: 2, crop: [...crop] });
        renderer.update(200); expect(fake.sprites[0].crop).toEqual(crop);
        renderer.destroy();
    });
    it.each([true, false])('reads reduced motion %s after pending pixels, in both directions', async reduced => {
        let resolve!: (value: typeof pixels) => void;
        const dependency = deps(); dependency.reduce(!reduced);
        const h = mount(fakeScene(), dependency, new ZoneAmbienceBudget(), () => new Promise(done => { resolve = done; }));
        dependency.reduce(reduced); resolve(pixels); await h.renderer.ready;
        expect(h.fake.sprites.slice(1).some(sprite => sprite.visible)).toBe(!reduced);
        dependency.reduce(!reduced); h.renderer.update(0);
        expect(h.fake.sprites.slice(1).some(sprite => sprite.visible)).toBe(reduced);
        h.renderer.destroy();
    });
    it('bakes cropped atlas gutters and registers water/foam/streak surfaces and shadowless spray actors', async () => {
        const { renderer, fake, dependency } = mount();
        expect(await renderer.ready).toBe(true);
        expect(fake.textures.createCanvas).toHaveBeenCalledTimes(1);
        const atlas = fake.textures.createCanvas.mock.results[0].value as ReturnType<ReturnType<typeof registry>['createCanvas']>;
        expect(atlas.height).toBe(7);
        for (let frame = 0; frame < BALANCE.zoneAmbience.water.frameCount - 1; frame++) {
            const rect = atlas.frames.get(String(frame))!;
            for (let y = 0; y < rect.h; y++) for (let gutter = 0; gutter < 2; gutter++) expect(atlas.data[(y * atlas.width + rect.x + rect.w + gutter) * 4 + 3]).toBe(0);
        }
        expect(dependency.dependencies.registerLighting).toHaveBeenCalledWith({ sprite: fake.sprites[0], kind: 'surface' });
        expect(dependency.dependencies.registerLighting).toHaveBeenCalledWith({ sprite: fake.sprites[1], kind: 'actor', projectedShadow: false });
        renderer.destroy(); renderer.destroy();
        expect(dependency.registrations.every(registration => registration.destroy.mock.calls.length === 1)).toBe(true);
        expect(fake.textures.remove).toHaveBeenCalledTimes(1);
        expect(renderer.diagnostics()).toMatchObject({ state: 'destroyed', retainedBytes: 0, particleCount: 0, textureCount: 0 });
    });
    it('shares only within a registry and does not delete a second live visit', async () => {
        const textures = registry();
        const a = mount(fakeScene(textures)), b = mount(fakeScene(textures)), c = mount();
        await Promise.all([a.renderer.ready, b.renderer.ready, c.renderer.ready]);
        expect(textures.createCanvas).toHaveBeenCalledTimes(1);
        expect(c.fake.textures.createCanvas).toHaveBeenCalledTimes(1);
        a.renderer.destroy(); expect(textures.remove).not.toHaveBeenCalled();
        b.renderer.destroy(); expect(textures.remove).toHaveBeenCalledTimes(1);
        c.renderer.destroy();
    });
    it('keys cached resources by specification and painting identity', async () => {
        const fake = fakeScene();
        const a = mount(fake);
        const changed = new WaterRenderer(fake.scene, { ...spec, water: [{ ...spec.water[0], shoreFoam: false }] }, deps().dependencies,
            { paintingKey: 'painting', pixels, budget: new ZoneAmbienceBudget() });
        await Promise.all([a.renderer.ready, changed.ready]);
        expect(fake.textures.createCanvas).toHaveBeenCalledTimes(2);
        a.renderer.destroy(); changed.destroy();
    });
    it.each(['initial', 'reduced', 'loop'] as const)('selects %s water zero with the actual Phaser registry instead of spray', async stage => {
        const require = createRequire(join(process.cwd(), 'package.json'));
        const Texture: typeof Phaser.Textures.Texture = require(join(dirname(require.resolve('phaser/package.json')), 'src/textures/Texture.js'));
        const fake = fakeScene(registry(Texture));
        const dependency = deps();
        const { renderer } = mount(fake, dependency);
        expect(await renderer.ready).toBe(true);
        const surface = fake.sprites[0];
        const atlas = fake.textures.atlas(surface.texture.key)!;
        expect(atlas.firstFrame).toBe('spray');
        expect(atlas.get(0).name).toBe('spray');
        expect(Number(atlas.get('0').name)).toBe(0);
        if (stage === 'initial') expect(Number(surface.frame)).toBe(0);
        renderer.update(60);
        const nonzero = surface.frame;
        expect(Number(nonzero)).toBeGreaterThan(0);
        if (stage === 'loop') {
            renderer.update(waterCycleSeconds(spec.water[0]) * 1000 - 60);
            expect(Number(surface.frame)).toBe(0);
        }
        dependency.reduce(true); renderer.update(5000);
        expect(Number(surface.frame)).toBe(0);
        expect(fake.sprites.slice(1).every(sprite => sprite.frame === 'spray' && !sprite.visible)).toBe(true);
        dependency.reduce(false); renderer.update(0);
        expect(surface.frame).toBe(stage === 'loop' ? '0' : nonzero);
        renderer.destroy();
        expect(fake.textures.remove).toHaveBeenCalledOnce();
    });
    it('freezes reduced motion at zero, hides spray and resumes without advancing frozen time', async () => {
        const { renderer, fake, dependency } = mount(); await renderer.ready;
        renderer.update(60); const movingFrame = fake.sprites[0].frame;
        dependency.reduce(true); renderer.update(5000);
        expect(fake.sprites[0].frame).toBe('0');
        expect(fake.sprites.slice(1).every(sprite => !sprite.visible)).toBe(true);
        const position = { x: fake.sprites[1].x, y: fake.sprites[1].y };
        renderer.update(1000); expect({ x: fake.sprites[1].x, y: fake.sprites[1].y }).toEqual(position);
        dependency.reduce(false); renderer.update(0); expect(fake.sprites[0].frame).toBe(movingFrame);
        renderer.destroy();
    });
    it('suspends sleep/pause updates and emission, then resumes with equivalent elapsed time', async () => {
        const a = mount(), b = mount(); await Promise.all([a.renderer.ready, b.renderer.ready]);
        a.renderer.update(20); a.renderer.update(180); b.renderer.update(200);
        expect(a.fake.sprites.map(sprite => [sprite.x, sprite.y, sprite.frame])).toEqual(b.fake.sprites.map(sprite => [sprite.x, sprite.y, sprite.frame]));
        const calls = a.fake.sprites[0].setFrame.mock.calls.length;
        a.fake.events.emit('sleep'); a.renderer.update(500); expect(a.fake.sprites[0].setFrame).toHaveBeenCalledTimes(calls);
        a.fake.events.emit('wake'); a.renderer.update(30); b.renderer.update(30);
        expect(a.fake.sprites.map(sprite => [sprite.x, sprite.y, sprite.frame])).toEqual(b.fake.sprites.map(sprite => [sprite.x, sprite.y, sprite.frame]));
        a.fake.events.emit('pause'); expect(a.renderer.diagnostics().state).toBe('suspended');
        a.fake.events.emit('resume'); expect(a.renderer.diagnostics().state).toBe('ready');
        a.renderer.destroy(); b.renderer.destroy();
    });
    it('removes owned resources on sprite removal and shutdown', async () => {
        const a = mount(); await a.renderer.ready; a.fake.sprites[0].destroy();
        expect(a.renderer.diagnostics()).toMatchObject({ textureCount: 0, particleCount: 0 });
        expect(a.dependency.registrations.every(registration => registration.destroy.mock.calls.length === 1)).toBe(true);
        a.fake.events.emit('shutdown'); expect(a.renderer.diagnostics().state).toBe('destroyed');
        expect(a.fake.events.off).toHaveBeenCalledWith('update', expect.any(Function));
    });
    it('preserves missing art, allocation failure and exhausted shared visit budgets', async () => {
        const absent = fakeScene(); absent.textures.remove('painting'); const a = mount(absent);
        expect(await a.renderer.ready).toBe(false); expect(absent.sprites).toHaveLength(0);
        const failed = fakeScene(); failed.textures.createCanvas.mockImplementation(() => { throw new Error('allocation'); }); const b = mount(failed);
        expect(await b.renderer.ready).toBe(false); expect(b.renderer.diagnostics().issues).toContain('Atlas allocation: fall');
        const budget = new ZoneAmbienceBudget(); const release = budget.reserve(BALANCE.zoneAmbience.limits.resourceBudgetBytes)!;
        const c = mount(fakeScene(), deps(), budget); expect(await c.renderer.ready).toBe(false); expect(c.fake.sprites).toHaveLength(0);
        release(); a.renderer.destroy(); b.renderer.destroy(); c.renderer.destroy();
    });
    it('rejects unreadable pixels and readers that reject without rejecting ready', async () => {
        const a = mount(fakeScene(), deps(), new ZoneAmbienceBudget(), () => Promise.resolve(null));
        const b = mount(fakeScene(), deps(), new ZoneAmbienceBudget(), () => Promise.reject(new Error('CORS')));
        expect(await a.renderer.ready).toBe(false); expect(await b.renderer.ready).toBe(false);
        expect(a.fake.sprites).toHaveLength(0); expect(b.fake.sprites).toHaveLength(0);
        expect(a.renderer.diagnostics().state).toBe('failed'); expect(b.renderer.diagnostics().state).toBe('failed');
        a.renderer.destroy(); b.renderer.destroy();
    });
    it('bounds atlas allocations before baking and restores shared budget after removal', async () => {
        const fake = fakeScene(), budget = new ZoneAmbienceBudget();
        const large: ZoneAmbienceSpec = { ...spec, painting: { width: 300, height: 2 }, water: [
            { id: 'wide', kind: 'still', outline: rectangle(0, 0, 300, 2) },
        ] };
        const renderer = new WaterRenderer(fake.scene, large, deps().dependencies, {
            paintingKey: 'painting', pixels: { width: 300, height: 2, data: new Uint8ClampedArray(300 * 2 * 4) }, budget,
        });
        expect(await renderer.ready).toBe(false); expect(fake.textures.createCanvas).not.toHaveBeenCalled();
        expect(renderer.diagnostics().issues).toContain('Atlas limit: wide'); renderer.destroy();
        const normal = mount(fake, deps(), budget); await normal.renderer.ready; normal.renderer.destroy();
        const release = budget.reserve(BALANCE.zoneAmbience.limits.resourceBudgetBytes, BALANCE.zoneAmbience.limits.maxTextures, BALANCE.zoneAmbience.limits.maxParticles, 'authored');
        expect(release).not.toBeNull(); release?.();
    });
    it('cannot resurrect after a late read, destruction, or restarted visit', async () => {
        let complete!: (value: typeof pixels) => void;
        const pending = new Promise<typeof pixels>(resolve => { complete = resolve; });
        const a = mount(fakeScene(), deps(), new ZoneAmbienceBudget(), () => pending);
        a.dependency.invalidate(); complete(pixels);
        expect(await a.renderer.ready).toBe(false); expect(a.fake.sprites).toHaveLength(0);
        expect(a.renderer.diagnostics().state).toBe('destroyed');
        const b = mount(fakeScene(), deps(), new ZoneAmbienceBudget(), () => Promise.resolve(pixels));
        b.renderer.destroy(); expect(await b.renderer.ready).toBe(false); expect(b.fake.sprites).toHaveLength(0);
    });
    it('reads lighting live when no registration bridge is supplied and copies diagnostics', async () => {
        const fake = fakeScene(), dependency = deps();
        const renderer = new WaterRenderer(fake.scene, spec, { ...dependency.dependencies, registerLighting: undefined }, { paintingKey: 'painting', pixels, budget: new ZoneAmbienceBudget() });
        await renderer.ready; dependency.tint(0x123456); renderer.update(0);
        expect(fake.sprites[0].setTint).toHaveBeenLastCalledWith(0x123456);
        expect(renderer.diagnostics().issues).not.toBe(renderer.diagnostics().issues);
        renderer.destroy();
    });
});

describe('the visit budget: authored atlases first', () => {
    const limits = BALANCE.zoneAmbience.limits;
    it('keeps the authored and decoration textures in separate pools', () => {
        const budget = new ZoneAmbienceBudget();
        const authored = budget.reserve(0, limits.maxTextures, 0, 'authored');
        expect(authored).not.toBeNull();
        expect(budget.reserve(0, 1, 0, 'authored')).toBeNull();
        // Decoration still has its own, and never more than its own.
        expect(budget.reserve(0, limits.maxDecorationTextures + 1)).toBeNull();
        const decoration = budget.reserve(0, limits.maxDecorationTextures);
        expect(decoration).not.toBeNull();
        authored!(); authored!();
        // Releasing decoration never frees an authored slot twice, and the reverse.
        expect(budget.reserve(0, 1)).toBeNull();
        expect(budget.reserve(0, limits.maxTextures, 0, 'authored')).not.toBeNull();
        decoration!();
        expect(budget.reserve(0, 1)).not.toBeNull();
    });
    it('withholds the authored claim from decoration, whichever reserves first', () => {
        const claim = 20 * 1024 * 1024;
        const budget = new ZoneAmbienceBudget(claim);
        // A mote before the water's pixels arrive: it cannot eat into the claim.
        expect(budget.reserve(limits.resourceBudgetBytes - claim + 1)).toBeNull();
        const decoration = budget.reserve(limits.resourceBudgetBytes - claim);
        expect(decoration).not.toBeNull();
        expect(budget.reserve(1)).toBeNull();
        // The atlases then take exactly their claim.
        const atlases = budget.reserve(claim, limits.maxTextures, 0, 'authored');
        expect(atlases).not.toBeNull();
        expect(budget.reserve(1, 0, 0, 'authored')).toBeNull();
        // The claim stays set aside after an atlas is released (a lava rebuild re-reserves).
        atlases!(); decoration!();
        expect(budget.reserve(limits.resourceBudgetBytes - claim + 1)).toBeNull();
        expect(budget.reserve(limits.resourceBudgetBytes, 0, 0, 'authored')).not.toBeNull();
    });
    it('treats a nonsense claim as none', () => {
        for (const claim of [Number.NaN, -1, Number.POSITIVE_INFINITY]) {
            expect(new ZoneAmbienceBudget(claim).reserve(limits.resourceBudgetBytes), String(claim)).not.toBeNull();
        }
    });
    it('claims at least what each region\'s atlas takes, from the outline alone', () => {
        const odd: ZoneAmbienceSpec = { version: 1, slug: 'odd', painting: { width: 40, height: 30 }, water: [
            { id: 'pond', kind: 'still', outline: [{ x: 2.4, y: 3.6 }, { x: 19.5, y: 2.5 }, { x: 17.2, y: 20.7 }, { x: 0, y: 18 }] },
            { id: 'fall', kind: 'falling', outline: rectangle(24, 0, 9.5, 30), height: 30, footBand: rectangle(24, 26, 9.5, 4), spray: true },
            // Past the painting's edge: clipped to it, as the raster is.
            { id: 'edge', kind: 'flowing', direction: { x: 1, y: 0 }, speed: 4, outline: rectangle(30, 10, 20, 8) },
        ] };
        const taken = rasterWaterRegions(odd).reduce((bytes, raster) => bytes + waterAtlasSize(raster.mask.bounds!, raster.region).bytes, 0);
        expect(waterAtlasClaim(odd)).toBeGreaterThanOrEqual(taken);
        // Close, not a blanket: a pixel of slack a side at most.
        expect(waterAtlasClaim(odd)).toBeLessThan(taken * 1.25);
        expect(waterAtlasClaim({ ...odd, water: [] })).toBe(0);
    });
});
