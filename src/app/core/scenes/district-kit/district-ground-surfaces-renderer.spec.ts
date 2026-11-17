import type Phaser from 'phaser';
import { buildInteriorSet } from '../../../features/home/scenes/interior-set';
import { HOME_STYLES } from '../../../features/home/config/home-style.config';
import { EXTERIOR_ID } from '../../../shared/lib/home-layout/placement';
import { yardGroundSupportTiles } from '../../../shared/lib/home-draw/yard-ground';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestEventEmitter } from '../../../../testing/phaser.mock';
import { DistrictLighting } from './district-lighting';
import { DISTRICT_DEPTHS } from './district-plumbing';
import { readDistrictMap, type TiledMapJson } from './district-map';
import { GROUND_TIMBER, groundSurfaceTiles, supportedGroundColliders } from './district-ground-surfaces';
import { readGroundSurfaces } from './district-map';
import { DistrictGroundSurfaces, GROUND_TIMBER_TEXTURE, groundTimberReady } from './district-ground-surfaces-renderer';
import { mountDistrictMap } from './district-descriptor';
import { Scenes } from '../../../shared/enums/scenes';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
const lightingOwners: DistrictLighting[] = [];
afterEach(() => {
    for (const owner of lightingOwners.splice(0)) owner.destroy();
    vi.restoreAllMocks();
});
const json: TiledMapJson = {
    width: 60, height: 42, tilewidth: 8, tileheight: 8,
    layers: [
        { name: 'obstacles', type: 'objectgroup', objects: [{ x: 0, y: 0, width: 480, height: 336, properties: { ground: 'supportable-water' } }] },
        { name: 'Ground Surfaces', type: 'objectgroup', objects: [
            { x: 152, y: 184, width: 128, height: 144, properties: { style: 'wood-deck', sheet: GROUND_TIMBER.sheet } },
        ] },
    ],
};
function fixture(options: { missing?: boolean; alpha?: number; size?: number; failAt?: number; tainted?: boolean } = {}) {
    const events = new TestEventEmitter();
    const pixels = new Uint8ClampedArray(24 * 24 * 4).fill(255);
    pixels[3] = options.alpha ?? 255;
    const context = { drawImage: vi.fn(), getImageData: () => { if (options.tainted) throw new Error('tainted'); return { data: pixels }; } };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    const frames = new Map<string, object>();
    const source = {};
    const texture = { get: () => ({ realWidth: options.size ?? 24, realHeight: 24 }), getSourceImage: () => source,
        has: (name: string) => frames.has(name), add: (name: string, index: number, x: number, y: number, w: number, h: number) => frames.set(name, { index, x, y, w, h }) };
    const images: { x: number; y: number; frame: string; key: string; depth: number; destroy: ReturnType<typeof vi.fn> }[] = [];
    const lights: { destroy: ReturnType<typeof vi.fn>; setBaseTint: ReturnType<typeof vi.fn> }[] = [];
    const world = { setBounds: vi.fn() };
    const group = { add: vi.fn() };
    const shape = () => ({ setOrigin() { return this; }, setDepth() { return this; }, setStrokeStyle() { return this; }, setVisible() { return this; }, setFillStyle() { return this; }, body: {}, destroy: vi.fn() });
    const scene = { events, game: { events: new TestEventEmitter() }, textures: { exists: () => !options.missing, get: () => texture },
        add: {
            image: (x: number, y: number, key: string, frame: string) => {
                if (images.length === options.failAt) throw new Error('display allocation failed');
                const image = { x, y, key, frame, depth: 0, destroy: vi.fn(),
                    setOrigin() { return this; }, setDepth(depth: number) { this.depth = depth; return this; } };
                images.push(image); return image;
            },
            rectangle: shape, circle: shape,
        }, physics: { world, add: { staticGroup: () => group, existing: vi.fn() } },
    } as unknown as Phaser.Scene;
    // Keep the real per-scene lighting bridge; bundled ESM exports are immutable.
    const owner = DistrictLighting.create(scene, { lighting: {} }, {
        now: () => new Date('2026-10-14T16:00:00Z'), profile: profile => profile, subscribe: () => () => {},
    })!;
    lightingOwners.push(owner);
    vi.spyOn(owner, 'register').mockImplementation(() => {
        const light = { destroy: vi.fn(), setBaseTint: vi.fn() };
        lights.push(light); return light;
    });
    return { scene, events, images, frames, lights, world };
}

describe('native support display and collision agreement', () => {
    it('draws the exact native repeats at patch depth, lights surfaces, and owns idempotent cleanup', () => {
        const f = fixture(), surfaces = readGroundSurfaces(json);
        const renderer = new DistrictGroundSurfaces(f.scene, surfaces);
        const tiles = groundSurfaceTiles(surfaces[0]);
        expect(renderer.rendered).toEqual(surfaces);
        expect(f.images).toHaveLength(tiles.length);
        for (const [i, tile] of tiles.entries()) {
            expect(f.images[i]).toMatchObject({ x: tile.at.x, y: tile.at.y, depth: DISTRICT_DEPTHS.patch });
            expect(f.frames.get(f.images[i].frame)).toEqual({ index: 0, ...tile.source });
        }
        expect(DISTRICT_DEPTHS.patch).toBeGreaterThan(DISTRICT_DEPTHS.animLayer);
        expect(f.lights).toHaveLength(tiles.length);
        f.events.emit('shutdown'); f.events.emit('destroy'); renderer.destroy();
        expect(f.images.every(image => image.destroy.mock.calls.length === 1)).toBe(true);
        expect(f.lights.every(light => light.destroy.mock.calls.length === 1)).toBe(true);
    });
    it.each([{ missing: true }, { alpha: 0 }, { alpha: 254 }, { size: 48 }, { tainted: true }, { failAt: 2 }])('keeps water blocked and removes partial patches on %j', options => {
        const f = fixture(options), data = readDistrictMap(json);
        const renderer = new DistrictGroundSurfaces(f.scene, data.groundSurfaces);
        expect(renderer.rendered).toEqual([]);
        expect(supportedGroundColliders(data.rawColliders, renderer.rendered)).toEqual(data.rawColliders);
        expect(f.images.every(image => image.destroy.mock.calls.length === 1)).toBe(true);
        renderer.destroy();
    });
    it('mounts the actual district with effective traversal only after display succeeds', () => {
        for (const options of [{}, { missing: true }, { failAt: 2 }]) {
            const missing = 'missing' in options || 'failAt' in options;
            const f = fixture(options);
            const mounted = mountDistrictMap(f.scene, { key: 'support-test', mapJson: 'unused.json', zoom: 3, bgm: '',
                presence: 'plot', spawnDefault: { x: 264, y: 296 }, exits: { hub: { to: Scenes.HubWorld, spawnOnArrival: 'plot', rect: { x: 288, y: 280, w: 8, h: 32 } } } }, json);
            expect(mounted.data.colliders).toEqual(supportedGroundColliders(mounted.data.rawColliders, missing ? [] : mounted.data.groundSurfaces, mounted.data.supportableWater));
            expect(f.world.setBounds).toHaveBeenCalledWith(0, 0, 480, 336);
            expect(mounted.data.rawColliders).toEqual([{ kind: 'rect', x: 0, y: 0, w: 480, h: 336 }]);
            expect(mounted.data.activeGroundSurfaces).toEqual(missing ? [] : mounted.data.groundSurfaces);
            f.events.emit('shutdown');
            expect(mounted.data.activeGroundSurfaces).toEqual([]);
            expect(mounted.data.colliders).toEqual(mounted.data.rawColliders);
        }
    });
    it('never touches a legacy map texture when there are no supports', () => {
        const f = fixture({ missing: true });
        expect(groundTimberReady(f.scene)).toBe(false);
        expect(new DistrictGroundSurfaces(f.scene, []).rendered).toEqual([]);
        expect(f.images).toHaveLength(0);
    });
});

describe('support asset loading belongs to the visit', () => {
    it('queues the allowlisted native sheet, waits for completion and retries after a failed load', async () => {
        const { loadGroundSurfaceTimber } = await import('./district-ground-surfaces-renderer');
        const events = new TestEventEmitter(), load = Object.assign(new TestEventEmitter(), { state: 0, image: vi.fn(), start: vi.fn() });
        const scene = { events, load, textures: { exists: () => false } } as unknown as Phaser.Scene;
        const pending = loadGroundSurfaceTimber(scene, readGroundSurfaces(json), () => GROUND_TIMBER.image);
        expect(load.image).toHaveBeenCalledWith(GROUND_TIMBER_TEXTURE, GROUND_TIMBER.image);
        load.emit('complete'); await pending;
        const retry = loadGroundSurfaceTimber(scene, readGroundSurfaces(json), () => GROUND_TIMBER.image);
        expect(load.start).toHaveBeenCalledTimes(2); load.emit('complete'); await retry;
        expect(events.listenerCount('shutdown')).toBe(0);
    });
    it.each(['shutdown', 'destroy'])('settles a cancelled visit on %s, without waiting for a dead loader', async event => {
        const { loadGroundSurfaceTimber } = await import('./district-ground-surfaces-renderer');
        const events = new TestEventEmitter(), load = Object.assign(new TestEventEmitter(), { state: 0, image: vi.fn(), start: vi.fn() });
        const scene = { events, load, textures: { exists: () => false } } as unknown as Phaser.Scene;
        const pending = loadGroundSurfaceTimber(scene, readGroundSurfaces(json), () => GROUND_TIMBER.image);
        const rejected = expect(pending).rejects.toThrow('Scene load visit cancelled');
        events.emit(event); await rejected;
        expect(load.listenerCount('complete')).toBe(0); expect(events.listenerCount('shutdown')).toBe(0);
        load.emit('complete');
    });
});


describe('actual Phaser yard support rendering', () => {
    it('draws the camp cut then identical native support tiles, and frees them on editor redraw/close', () => {
        const f = fixture();
        const cut = { region: { x: 159, y: 191, w: 114, h: 130 }, at: { x: -9, y: -11 } };
        const supports = yardGroundSupportTiles(readGroundSurfaces(json), cut);
        const set = buildInteriorSet({ scene: f.scene, room: { id: EXTERIOR_ID, w: 9, h: 9, placed: [] },
            style: HOME_STYLES.house, originX: 100, originY: 200, debug: false,
            text: () => { throw new Error('No text in the empty yard'); }, nameOf: def => def.label, atlasKey: key => key,
            yardGround: () => ({ ground: { texture: 'original-painting', cut }, house: null, supports }),
        });
        const painting = f.images.find(image => image.key === 'original-painting')!;
        expect(painting).toMatchObject({ x: 91, y: 189 });
        const patches = f.images.filter(image => image.key === GROUND_TIMBER_TEXTURE);
        expect(patches).toHaveLength(supports.length);
        for (const [i, patch] of patches.entries()) {
            const tile = supports[i];
            expect(patch.x).toBe(100 + tile.at.x); expect(patch.y).toBe(200 + tile.at.y);
            expect(f.frames.get(patch.frame)).toEqual({ index: 0, ...tile.source });
            expect(patch.depth).toBeGreaterThan(painting.depth);
        }
        set.destroy();
        expect(patches.every(patch => patch.destroy.mock.calls.length === 1)).toBe(true);
        // The pre-existing painting registration is owned by its sprite; these are the new support leases.
        expect(f.lights.slice(1)).toHaveLength(patches.length);
        expect(f.lights.slice(1).every(light => light.destroy.mock.calls.length === 1)).toBe(true);
    });
});
