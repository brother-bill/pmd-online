import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SQUARE from '../../../../../public/maps/square.json';
import { BALANCE } from '../../../shared/config/balance.config';
import type { CutsceneStage } from '../../../shared/lib/dungeon/cutscene/cutscene-stage';
import { lightingAtMinute } from '../../../shared/lib/lighting/lighting-clock';
import { LightingSpriteFixture, canvasFixture, sceneFixture, textureFixture } from '../../../shared/lib/lighting/lighting-test-fixtures';
import { lightingCache } from '../../../shared/lib/lighting/lighting-textures';
import { windowMask } from '../../../shared/lib/lighting/window-mask';
import type { TownLightingService } from '../../services/town-lighting/town-lighting.service';
import { DistrictLighting } from '../district/district-lighting';
import { DISTRICT_DEPTHS, DISTRICT_LIGHTING_DEPTHS, addPaintingFrame } from '../district/district-plumbing';
import { SQUARE_LIGHTING, SQUARE_WINDOW_SEEDS, SquareGuildLight, squareLightingLayers } from './square-lighting';
import { HUB_DESCRIPTOR, SQUARE_RIVER } from './square-stations';
import { HubWorldScene } from './hub-world.scene';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
afterEach(() => vi.restoreAllMocks());

/** Aperture fixtures read from the actual composed source PNG on 2026-10-03.
 * One hex bit row per source row: 1 = opaque dark pixel (<=85), 0 = wall/rim.
 * Retains the source silhouettes without depending on a CDN request in tests. */
const APERTURES = [
    { x: 353, y: 212, width: 15, height: 17, rows: '700,7c0,ff0,1fe8,3fe0,3fe2,4fe2,43e2,40e2,1012,3c08,3f80,3f60,3e00,1000,20,7c0' },
    { x: 410, y: 212, width: 15, height: 17, rows: '70,1f0,7f8,bfc,3fe,23fe,23f9,23e1,2381,2404,81e,fe,37e,3e,4,200,1f0' },
    { x: 380, y: 233, width: 16, height: 9, rows: '2,1,780,1fe0,3ff0,7ff8,7ff8,3ff8,0' },
    { x: 618, y: 196, width: 15, height: 17, rows: '4380,3e0,7f8,ff4,1ff0,1ff1,27f1,21f1,2071,809,1e04,1fc0,1fb0,1f00,800,10,3e0' },
    { x: 674, y: 195, width: 15, height: 17, rows: '1,70,1f0,7f8,bfc,3fe,23fe,23f9,23e1,2381,2404,81e,fe,37e,3e,4,200' },
    { x: 644, y: 218, width: 16, height: 9, rows: '1,780,1fe0,3ff0,7ff8,7ff8,3ff8,0,0' },
    { x: 798, y: 232, width: 16, height: 9, rows: '0,4000,8000,1e0,7f8,ffc,1ffe,1ffe,ffe' },
    { x: 313, y: 389, width: 24, height: 18, rows: '0,1ffff8,202404,406402,4fe7f2,4fe7f2,4fe7f2,5fe7fa,dfe7fb,c00403,c00003,5fe7fa,5fe7fa,9fe7f9,1fe7f8,5fe7fa,203c04,0' },
    { x: 299, y: 455, width: 51, height: 33, rows: '1ff07fffe0ff8,1f01fffff80f8,100fffffff008,10fffffffff08,1fffffffffff8,1fffffffffff8,1fffffffffff8,1fffffffffff8,1fffffffffff8,1fffffffffff8,1fffffffffff9,1fffffffffff9,1fffffffffff9,1fffffffffff9,1fffffffffff9,7ffffffffffff,7ffffffffffff,7ffffffffffff,7ffffffffffff,7ffffffffffff,7ffffffffffff,7ffffffffffff,7ffffffffffff,7ffffffffffff,7ff8000001fff,7fc00000003ff,7f800000001ff,7f800000001ff,7f000000000ff,7f000000000ff,7f000000000ff,7e0000000007f,7e0000000007e' },
    { x: 741, y: 450, width: 16, height: 9, rows: '0,3c0,ff0,1ff8,3ffc,3ffc,1ffc,0,0' },
] as const;

function harness(minute = 1260) {
    const fixture = sceneFixture();
    const canvas = canvasFixture();
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag, options) =>
        tag === 'canvas' ? canvas.make(8, 8) : create(tag, options));
    const listeners = new Set<() => void>();
    const time = {
        now: () => new Date(2026, 9, 3, 0, minute),
        profile: (profile: object) => ({ ...profile, reducedMotion: true }),
        subscribe: (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); },
    };
    const lighting = DistrictLighting.create(fixture.scene, HUB_DESCRIPTOR, time as unknown as TownLightingService)!;
    return {
        ...fixture, lighting, listeners, time,
        at: (next: number) => { minute = next; fixture.events.emit('postupdate'); },
        close: () => { fixture.events.emit('shutdown'); lightingCache(fixture.scene.textures).destroy(); },
    };
}

const call = (scene: object, method: string, ...args: unknown[]): unknown =>
    (HubWorldScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>)[method].apply(scene, args);

describe('square lighting art fixtures', () => {
    it('opts into the shared clock and bounds every authored opening, pool and footprint to the composed map', () => {
        expect(HUB_DESCRIPTOR.lighting).toBe(SQUARE_LIGHTING);
        expect([SQUARE.width * SQUARE.tilewidth, SQUARE.height * SQUARE.tileheight]).toEqual([944, 704]);
        expect(HUB_DESCRIPTOR.tileset?.imageUrl).toBe('feature/hub-world/5327.png');
        expect(SQUARE_LIGHTING.alwaysDaytime).not.toBe(true);
        const inMap = (x: number, y: number) => {
            expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(944);
            expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(704);
        };
        for (const seed of SQUARE_WINDOW_SEEDS) {
            const r = seed.opening;
            inMap(r.x, r.y); inMap(r.x + r.width, r.y + r.height);
            expect(seed.x).toBeGreaterThanOrEqual(r.x); expect(seed.x).toBeLessThan(r.x + r.width);
            expect(seed.y).toBeGreaterThanOrEqual(r.y); expect(seed.y).toBeLessThan(r.y + r.height);
        }
        for (const pool of SQUARE_LIGHTING.pools!) {
            inMap(pool.x - pool.width! / 2, pool.y - pool.height! / 2);
            inMap(pool.x + pool.width! / 2, pool.y + pool.height! / 2);
            expect(pool.depth).toBeLessThan(DISTRICT_DEPTHS.actor);
        }
        for (const shadow of SQUARE_LIGHTING.buildingShadows!) {
            for (const p of shadow.points) inMap(p.x, p.y);
            expect(shadow.depth).toBeLessThan(DISTRICT_DEPTHS.actor);
        }
    });

    it('floods actual dark opening pixels and never escapes their authored wall boundaries', () => {
        expect(SQUARE_WINDOW_SEEDS).toHaveLength(APERTURES.length);
        APERTURES.forEach((fixture, index) => {
            const seed = SQUARE_WINDOW_SEEDS[index];
            expect(seed.opening).toEqual({ x: fixture.x, y: fixture.y, width: fixture.width, height: fixture.height });
            const pixels = new Uint8ClampedArray(fixture.width * fixture.height * 4);
            fixture.rows.split(',').forEach((row, y) => {
                for (let x = 0; x < fixture.width; x++) {
                    const dark = (BigInt(`0x${row}`) & (1n << BigInt(x))) !== 0n;
                    pixels.set(dark ? [32, 32, 32, 255] : [248, 248, 232, 255], (y * fixture.width + x) * 4);
                }
            });
            const x = seed.x - fixture.x, y = seed.y - fixture.y;
            expect(pixels[(y * fixture.width + x) * 4]).toBe(32);
            const mask = windowMask(pixels, fixture.width, fixture.height,
                [{ ...seed, x, y, opening: { x: 0, y: 0, width: fixture.width, height: fixture.height } }]);
            expect(mask).not.toBeNull();
            expect(mask!.x).toBeGreaterThanOrEqual(0); expect(mask!.y).toBeGreaterThanOrEqual(0);
            expect(mask!.x + mask!.width).toBeLessThanOrEqual(fixture.width);
            expect(mask!.y + mask!.height).toBeLessThanOrEqual(fixture.height);
        });
    });

    it('keeps foreground tiles above actors and pre-cuts bridge frames before baking, without changing firstFrame', () => {
        const layers = ['Below Player', 'World (Collide)', 'Above Player'].map(name =>
            Object.assign(new LightingSpriteFixture(), { layer: { name } }) as unknown as Phaser.Tilemaps.TilemapLayer);
        expect(squareLightingLayers(layers)).toEqual(layers.slice(0, 2));
        const painting = textureFixture('tiles', 944, 704);
        const registerTileWindows = vi.fn();
        const scene = {
            worldArt: { tileLayers: layers }, registerTileWindows,
            descriptor: HUB_DESCRIPTOR,
            textures: { exists: () => true, get: () => painting },
        };
        call(scene, 'onMapRead', { anchors: new Map() });
        expect(registerTileWindows).toHaveBeenCalledWith(layers.slice(0, 2), SQUARE_WINDOW_SEEDS);
        expect(layers[2].depth).toBe(DISTRICT_DEPTHS.above);
        expect(layers[2].depth).toBeGreaterThan(DISTRICT_DEPTHS.actor);
        expect(DISTRICT_LIGHTING_DEPTHS.windows).toBeLessThan(layers[2].depth);
        expect(layers[1].depth).toBeLessThan(DISTRICT_LIGHTING_DEPTHS.groundShadow);
        expect(painting.has(`district:${HUB_DESCRIPTOR.key}:water-shimmer-above-0`)).toBe(true);
        expect(painting.firstFrame).toBe('__BASE');
        call(scene, 'onMapRead', { anchors: new Map() });
        expect(painting.firstFrame).toBe('__BASE');
    });
});

describe('square local-day integration', () => {
    it('grades morning, afternoon, partial dusk and night; no lamps before the shared dusk threshold', async () => {
        const h = harness(600);
        const actor = new LightingSpriteFixture().setDepth(23);
        const overheads = Array.from({ length: 4 }, () => new LightingSpriteFixture().setDepth(60));
        h.lighting.register({ sprite: actor.asSprite(), kind: 'actor' });
        await h.lighting.ready();
        const pools = h.draws.slice();
        expect(pools).toHaveLength(SQUARE_LIGHTING.pools!.length);
        expect(actor.tintTopLeft).toBe(0xffffff);
        expect(pools.every(pool => pool.alpha === 0)).toBe(true);
        h.polygons.mockClear();
        h.at(960);
        expect(actor.tintTopLeft).toBe(lightingAtMinute(960).tint);
        expect(h.polygons).toHaveBeenCalled();
        const shadow = SQUARE_LIGHTING.buildingShadows![0];
        expect(h.polygons.mock.calls[0][0]).toEqual(shadow.points.map(p => ({ x: p.x + 32, y: p.y + 12 })));
        for (let minute = 600; minute <= 1140; minute++) {
            const frame = lightingAtMinute(minute);
            if (frame.duskMix > BALANCE.lighting.emissionThreshold) break;
            h.at(minute);
            expect(pools.every(pool => pool.alpha === 0)).toBe(true);
        }
        h.at(1050);
        expect(lightingAtMinute(1050).duskMix).toBe(0.5);
        expect(pools.every(pool => pool.alpha > 0 && pool.alpha < 1)).toBe(true);
        h.at(1260);
        expect(pools.every(pool => pool.alpha === 1)).toBe(true);
        expect(actor.depth).toBe(23);
        expect(overheads.every(text => text.tintTopLeft === 0xffffff && text.depth === 60)).toBe(true);
        h.close();
        expect(actor.tintTopLeft).toBe(0xffffff);
        expect(h.listeners.size).toBe(0);
    });

    it('registers the mounted river and named bridge art, excludes overheads, and rejects an old visit', async () => {
        const h = harness(1050);
        const painting = textureFixture('tiles', 944, 704);
        const water = textureFixture(`district:${HUB_DESCRIPTOR.key}:water-shimmer`, 32, 8);
        water.customData = { waterBounds: { x: 128, y: 208, w: 8, h: 8 } };
        water.add('0', 0, 0, 0, 8, 8);
        const overhead = new LightingSpriteFixture();
        const names = new Map<string, LightingSpriteFixture>();
        const originals: LightingSpriteFixture[] = [];
        const make = (texture: Phaser.Textures.Texture, frame: string) => {
            const sprite = Object.assign(new LightingSpriteFixture(texture).setFrame(frame), {
                play: vi.fn(),
                setName: (name: string) => { names.set(name, sprite); return sprite; },
            });
            originals.push(sprite);
            return sprite;
        };
        const getByName = vi.fn((name: string) => names.get(name) ?? overhead);
        // Real mountPaintedWater, with a warm cached atlas: no CDN or module spy.
        const scene = {
            hubVisitId: 1, descriptor: HUB_DESCRIPTOR, assetService: {},
            scene: { isActive: () => true }, children: { getByName },
            textures: { exists: () => true, get: (key: string) => key === 'tiles' ? painting : water },
            anims: { exists: () => true },
            add: {
                sprite: () => make(water, '0'),
                image: (_x: number, _y: number, _key: string, frame: string) => make(painting, frame),
            },
            registerLightingArt: h.lighting.register.bind(h.lighting),
        };
        await call(scene, 'createRiver');
        await h.lighting.ready();
        expect(originals[0].tintTopLeft).not.toBe(0xffffff);
        expect(originals[1].tintTopLeft).not.toBe(0xffffff);
        expect(overhead.tintTopLeft).toBe(0xffffff);
        expect(painting.firstFrame).toBe('__BASE');
        expect(getByName).toHaveBeenCalledExactlyOnceWith(`${HUB_DESCRIPTOR.key}:water-above-0`);
        const pending = call(scene, 'createRiver');
        scene.hubVisitId++;
        await pending;
        expect(originals[2].destroy).toHaveBeenCalledOnce();
        expect(originals[3].destroy).toHaveBeenCalledOnce();
        expect(getByName).toHaveBeenCalledTimes(1);
        h.close();
    });

    it('pairs river animation frames, bridge crops and transforms without changing the source texture selection', async () => {
        const h = harness(1050);
        const texture = textureFixture('river', 32, 8);
        for (let i = 0; i < 4; i++) texture.add(String(i), 0, i * 8, 0, 8, 8);
        texture.firstFrame = '0';
        const river = new LightingSpriteFixture(texture).setFrame('0').setPosition(128, 208).setDepth(DISTRICT_DEPTHS.animLayer);
        const painting = textureFixture('tiles', 944, 704);
        addPaintingFrame(painting, 'bridge', SQUARE_RIVER.above[0]);
        const bridge = new LightingSpriteFixture(painting).setFrame('bridge').setDepth(DISTRICT_DEPTHS.patch);
        h.lighting.register({ sprite: river.asSprite(), kind: 'surface' });
        h.lighting.register({ sprite: bridge.asSprite(), kind: 'surface' });
        await h.lighting.ready();
        const dusk = h.draws.find(draw => draw.depth === river.depth)!;
        const bridgeDusk = h.draws.find(draw => draw.depth === bridge.depth)!;
        for (let i = 0; i < 4; i++) {
            river.setFrame(String(i)); h.at(1050);
            expect(dusk.frame.name).toBe(river.frame.name);
            expect([dusk.x, dusk.y, dusk.alpha]).toEqual([128, 208, 0.5]);
            expect(h.scene.children.moveAbove).toHaveBeenCalledWith(dusk, river);
        }
        expect(bridgeDusk.frame.name).toBe('bridge');
        expect(painting.firstFrame).toBe('__BASE'); expect(texture.firstFrame).toBe('0');
        h.close();
    });

    it('follows keeper movement/swaps and visible staged replacements with exactly one threshold-gated pool', async () => {
        const h = harness(600);
        let keeper = new LightingSpriteFixture().setPosition(300, 340).setDepth(23);
        h.lighting.register({ sprite: keeper.asSprite(), kind: 'actor' });
        const light = new SquareGuildLight(h.scene, () => keeper.asSprite(), sprite => h.lighting.lightAnchor(sprite));
        await h.lighting.ready();
        const bloom = h.draws.find(draw => draw.width === BALANCE.lighting.glow.bloomWidth)!;
        const poolCount = h.draws.length;
        for (let minute = 600; minute <= 1140; minute++) {
            if (lightingAtMinute(minute).duskMix > BALANCE.lighting.emissionThreshold) break;
            h.at(minute); expect(bloom.alpha).toBe(0);
        }
        h.at(1050); expect(bloom.alpha).toBeGreaterThan(0); expect(bloom.alpha).toBeLessThan(1);
        h.at(1260); expect([bloom.x, bloom.y, bloom.alpha]).toEqual([300, 340, 1]);
        keeper.setPosition(322, 356); h.at(1260);
        expect([bloom.x, bloom.y]).toEqual([322, 356]); expect(keeper.depth).toBe(23);
        keeper.setVisible(false); h.at(1260); expect(bloom.visible).toBe(false);
        keeper.setVisible(true).setAlpha(0); h.at(1260); expect(bloom.visible).toBe(false);
        keeper.setAlpha(0.5); h.at(1260); expect(bloom.alpha).toBe(0.5);
        const replacement = new LightingSpriteFixture().setPosition(340, 360);
        const stage = { spawn: vi.fn().mockResolvedValue({ sprite: replacement.asSprite() }) } as unknown as CutsceneStage;
        const original = stage.spawn;
        const release = light.followStage(stage);
        await stage.spawn('Ampharos', { x: 340, y: 360 }, { variant: {} });
        expect([bloom.x, bloom.y]).toEqual([322, 356]);
        await stage.spawn('Ampharos', { x: 340, y: 360 });
        expect([bloom.x, bloom.y, bloom.alpha]).toEqual([340, 360, 1]);
        expect(h.draws).toHaveLength(poolCount);
        keeper.setVisible(false); replacement.setPosition(380, 400); h.at(1260);
        expect([bloom.x, bloom.y]).toEqual([380, 400]);
        replacement.setVisible(false); h.at(1260); expect(bloom.visible).toBe(false);
        replacement.setVisible(true); replacement.destroy(); expect(bloom.visible).toBe(false);
        release(); expect(stage.spawn).toBe(original);
        keeper.setVisible(true); h.at(1260); expect(bloom.visible).toBe(true);
        keeper.destroy(); expect(bloom.visible).toBe(false);
        keeper = new LightingSpriteFixture().setPosition(420, 420); h.at(1260);
        expect([bloom.x, bloom.y, bloom.visible]).toEqual([420, 420, true]);
        h.close(); light.destroy();
        expect(bloom.destroy).toHaveBeenCalledOnce();
        expect(h.events.listenerCount('postupdate')).toBe(0);
    });

    it('does not install a second guild light when station loading resumes in a later visit', async () => {
        let finishStations!: () => void;
        const registerLightAnchor = vi.fn();
        const scene = {
            hubVisitId: 1, featureGates: { refresh: () => Promise.resolve({}) },
            scene: { isActive: () => true },
            particleLoader: { initFromCache: vi.fn() }, sheetLoader: { initFromCache: vi.fn() },
            createStations: () => new Promise<void>(resolve => { finishStations = resolve; }),
            registerLightAnchor,
        };
        const pending = call(scene, 'onDistrictCreate');
        await Promise.resolve();
        scene.hubVisitId++;
        finishStations(); await pending;
        expect(registerLightAnchor).not.toHaveBeenCalled();
    });

    it('discards late staged actors and re-enters with a fresh light and current clock', async () => {
        const h = harness();
        const keeper = new LightingSpriteFixture();
        const first = new SquareGuildLight(h.scene, () => keeper.asSprite(), sprite => h.lighting.lightAnchor(sprite));
        let resolve!: (actor: unknown) => void;
        const stage = { spawn: () => new Promise(done => { resolve = done; }) } as unknown as CutsceneStage;
        const release = first.followStage(stage);
        const pending = stage.spawn('Ampharos', { x: 0, y: 0 });
        release(); h.events.emit('shutdown'); first.destroy();
        resolve({ sprite: new LightingSpriteFixture().setPosition(999, 999).asSprite() });
        await pending;
        h.at(600);
        const next = DistrictLighting.create(h.scene, HUB_DESCRIPTOR, h.time as unknown as TownLightingService)!;
        const second = new SquareGuildLight(h.scene, () => keeper.asSprite(), sprite => next.lightAnchor(sprite));
        await next.ready();
        const bloom = h.draws.at(-1)!;
        expect(bloom.alpha).toBe(0);
        h.at(1260); expect([bloom.x, bloom.y]).toEqual([keeper.x, keeper.y]);
        expect(bloom.alpha).toBe(1);
        h.close(); second.destroy();
    });
});
