import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import fixture from '../../../../../../../testing/fixtures/boss-ambience-wet-painting.json';
import { decodePng } from '../../../../../../shared/lib/wardrobe/wardrobe-art';
import type { ZoneAmbienceDependencies } from '../../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { parseZoneAmbienceSpec } from '../../../../../../shared/lib/zone-ambience/zone-ambience-contract';
import { rasterWaterRegions } from '../../../../../../core/scenes/district-kit/ambience/water/water-regions';
import { bakeWaterFrame } from '../../../../../../core/scenes/district-kit/ambience/water/water-frame';
import { WaterRenderer, ZoneAmbienceBudget } from '../../../../../../core/scenes/district-kit/ambience/water/water-renderer';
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

describe('native wet-painting presentation', () => {
    it.each([1, 2])('keeps native atlas pixels, holes and foam at scale %s with real Phaser frames', async scale => {
        const bytes = readFileSync(fixture.source);
        expect(createHash('sha256').update(bytes).digest('hex')).toBe(fixture.sha256);
        const decoded = decodePng(bytes, inflateSync);
        expect({ width: decoded.width, height: decoded.height }).toEqual(fixture.dimensions);
        const sample: number[] = [];
        for (let y = 0; y < fixture.sample.height; y++) {
            const offset = ((fixture.sample.origin.y + y) * decoded.width + fixture.sample.origin.x) * 4;
            sample.push(...decoded.data.slice(offset, offset + fixture.sample.width * 4));
        }
        expect(sample).toEqual(fixture.sample.rgba);
        expect(new Set(sample).size).toBeGreaterThan(8);
        const pixels = { ...decoded, data: new Uint8ClampedArray(decoded.data) };
        const spec = parseZoneAmbienceSpec({ version: 1, slug: 'wet-evidence', painting: fixture.dimensions, water: fixture.water }, 'wet-evidence')!;
        expect(spec).not.toBeNull();
        const require = createRequire(join(process.cwd(), 'package.json'));
        const Texture: typeof Phaser.Textures.Texture = require(join(dirname(require.resolve('phaser/package.json')), 'src/textures/Texture.js'));
        const fake = fakeScene(registry(Texture)), dependency = deps();
        const budget = new ZoneAmbienceBudget();
        const native = new WaterRenderer(fake.scene, spec, dependency.dependencies, { paintingKey: 'painting', pixels, budget });
        await native.ready;
        const count = fake.sprites.length;
        const presentation = { scale, origin: { x: 41, y: -23 }, crop: { x: 200, y: 60, width: 50, height: 130 } };
        const shown = new WaterRenderer(fake.scene, spec, dependency.dependencies, { paintingKey: 'painting', pixels, budget, presentation });
        expect(await shown.ready).toBe(true);
        expect(fake.textures.createCanvas).toHaveBeenCalledTimes(2);
        expect(shown.diagnostics()).toEqual(native.diagnostics());
        const rasters = rasterWaterRegions(spec);
        for (const raster of rasters) {
            const index = rasters.indexOf(raster);
            const surface = fake.sprites.slice(count).filter(sprite => sprite.frame === '0')[index];
            const atlas = fake.textures.get(surface.texture.key) as ReturnType<ReturnType<typeof registry>['createCanvas']>;
            const rect = atlas.frames.get('0')!;
            const baked = bakeWaterFrame(pixels, raster, 0);
            for (let y = 0; y < rect.h; y++) expect(atlas.data.slice((y * atlas.width + rect.x) * 4, (y * atlas.width + rect.x + rect.w) * 4))
                .toEqual(baked.slice(y * rect.w * 4, (y + 1) * rect.w * 4));
            expect(raster.shore.some(Boolean)).toBe(true);
        }
        const lake = rasters[0];
        expect(lake.mask.data[185 * decoded.width + 230]).toBe(0);
        expect(lake.mask.data[155 * decoded.width + 200]).toBe(1);
        const surface = fake.sprites[count];
        expect(surface).toMatchObject({ x: 41 + (184 - 200) * scale, y: -23 + (150 - 60) * scale, scale });
        expect(surface.crop).toEqual([16, 0, 50, 40]);
        const spray = fake.sprites.slice(count).filter(sprite => sprite.frame === 'spray');
        expect(spray.length).toBeGreaterThan(0);
        const initial = spray.map(sprite => [sprite.x, sprite.y, ...sprite.crop, sprite.visible]);
        shown.update(300);
        expect(spray.map(sprite => [sprite.x, sprite.y, ...sprite.crop, sprite.visible])).not.toEqual(initial);
        dependency.reduce(true); shown.update(1000);
        expect(spray.every(sprite => !sprite.visible)).toBe(true);
        dependency.reduce(false); shown.update(0);
        expect(spray.some(sprite => sprite.visible)).toBe(true);
        native.destroy(); shown.destroy(); shown.destroy();
        expect(fake.textures.remove).toHaveBeenCalledTimes(2);
    });
});
