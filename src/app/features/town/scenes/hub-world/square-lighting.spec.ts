import type Phaser from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SQUARE from '../../../../../../public/maps/square.json';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { CutsceneStage } from '../../../../shared/lib/cutscene-stage/cutscene-stage';
import { lightingAtMinute } from '../../../../shared/lib/lighting/lighting-clock';
import { LightingSpriteFixture, canvasFixture, sceneFixture, textureFixture } from '../../../../shared/lib/lighting/lighting-test-fixtures';
import { lightingCache } from '../../../../shared/lib/lighting/lighting-textures';
import type { TownLightingService } from '../../../../core/services/scene-lighting/town-lighting.service';
import { belowTextureKey } from '../../../../core/scenes/district-kit/district-descriptor';
import { DistrictLighting } from '../../../../core/scenes/district-kit/district-lighting';
import { DISTRICT_DEPTHS, DISTRICT_LIGHTING_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { addPaintingFrame } from '../../../../core/scenes/district-kit/district-painting-frame';
import {
    OPEN_AIR_SQUARE_STATIONS, SQUARE_BUILDINGS, SQUARE_LIGHTING, SQUARE_WINDOW_SEEDS, SquareGuildLight,
} from './square-lighting';
import { HUB_DESCRIPTOR, SQUARE_RIVER, SQUARE_STATIONS } from './square-stations';
import { SQUARE_LAYOUT } from './square-layout';
import { castShadowVector, softShadowPixels } from '../../../../shared/lib/lighting/soft-shadow';
import { HubWorldScene } from './hub-world.scene';
import { newYorkTime } from '../../../../../testing/civil-time';

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());
afterEach(() => vi.restoreAllMocks());

function harness(minute = 1260) {
    const fixture = sceneFixture();
    const canvas = canvasFixture();
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag, options) =>
        tag === 'canvas' ? canvas.make(8, 8) : create(tag, options));
    const listeners = new Set<() => void>();
    const time = {
        now: () => newYorkTime(2026, 9, 3, 0, minute),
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
        expect(HUB_DESCRIPTOR.image).toBe('feature/hub-world/5327.png');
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

    // The per-opening flood checks (every pane lit, both dim rings, nothing on
    // a bright wall pixel) live in shared/lib/lighting/square-night.spec.ts,
    // against the title film's 23 openings measured from 5327.png; the ten
    // hand-measured apertures this file used to pin were replaced by them.

    it('pre-cuts bridge frames off the painting before baking, without changing firstFrame', () => {
        const painting = textureFixture(belowTextureKey(HUB_DESCRIPTOR), 944, 704);
        const scene = {
            descriptor: HUB_DESCRIPTOR,
            layout: SQUARE_LAYOUT,
            textures: { exists: (key: string) => key === SQUARE_RIVER.textureKey, get: () => painting },
        };
        expect(SQUARE_RIVER.textureKey).toBe(belowTextureKey(HUB_DESCRIPTOR));
        call(scene, 'onMapRead', { anchors: new Map() });
        expect(painting.has(`district:${HUB_DESCRIPTOR.key}:water-shimmer-above-0`)).toBe(true);
        expect(painting.firstFrame).toBe('__BASE');
        call(scene, 'onMapRead', { anchors: new Map() });
        expect(painting.firstFrame).toBe('__BASE');
    });

    it('lays the 23 openings on the painting the map draws, under the actors, lit only after dusk', async () => {
        // #1887: the openings used to be rasterised off the tile layers by
        // `registerTileWindows`. The square is one painting now, so they are
        // the painting's own surface windows, declared on the profile.
        expect(SQUARE_LIGHTING.windows).toBe(SQUARE_WINDOW_SEEDS);
        expect(SQUARE_WINDOW_SEEDS).toHaveLength(23);
        const h = harness(600);
        const register = vi.spyOn(h.lighting, 'register');
        const painting = new LightingSpriteFixture(textureFixture(belowTextureKey(HUB_DESCRIPTOR), 944, 704))
            .setOrigin(0).setPosition(0, 0).setDepth(DISTRICT_DEPTHS.below);
        h.lighting.mount({ below: painting.asSprite(), tileLayers: [] });
        expect(register).toHaveBeenCalledExactlyOnceWith({ sprite: painting, kind: 'surface',
            windows: SQUARE_WINDOW_SEEDS, emissionDepth: DISTRICT_LIGHTING_DEPTHS.windows });
        expect(DISTRICT_LIGHTING_DEPTHS.windows).toBeGreaterThan(DISTRICT_DEPTHS.below);
        expect(DISTRICT_LIGHTING_DEPTHS.windows).toBeLessThan(DISTRICT_DEPTHS.actor);
        await h.lighting.ready();
        const glass = h.draws.filter(draw => draw.depth === DISTRICT_LIGHTING_DEPTHS.windows);
        expect(glass).toHaveLength(1);
        expect(glass[0].alpha).toBe(0);
        h.at(1260);
        expect(glass[0].alpha).toBe(1);
        expect(glass[0].visible).toBe(true);
        h.close();
    });
});

/** Every building on the square lights at night: a new one cannot ship dark. */
describe('square buildings at night', () => {
    it('gives every counter keeper a building or an explicit open-air place', () => {
        const claimed = new Map<string, string>();
        for (const building of SQUARE_BUILDINGS) for (const station of building.stations) {
            expect(claimed.has(station), `${station} claimed twice`).toBe(false);
            claimed.set(station, building.id);
        }
        for (const station of OPEN_AIR_SQUARE_STATIONS) {
            expect(claimed.has(station), `${station} is open-air AND in a building`).toBe(false);
        }
        for (const station of SQUARE_STATIONS) {
            expect(claimed.has(station.key) || OPEN_AIR_SQUARE_STATIONS.includes(station.key),
                `square station '${station.key}' has no building in SQUARE_BUILDINGS and is not listed as open-air`).toBe(true);
        }
    });

    it('lights every door with a pool on its step, and its openings unless it has none painted', () => {
        expect(new Set(SQUARE_BUILDINGS.map(b => b.id)).size).toBe(SQUARE_BUILDINGS.length);
        for (const building of SQUARE_BUILDINGS) {
            const { door, pool } = building;
            expect(Math.hypot(pool.x - door.x, pool.y - door.y), `${building.id}: pool off its door`).toBeLessThanOrEqual(32);
            expect(pool.depth).toBe(DISTRICT_LIGHTING_DEPTHS.groundLight);
            expect(SQUARE_LIGHTING.pools).toContain(pool);
            if (building.windows.length === 0) {
                expect(building.noOpenings, `${building.id} has no lit openings and does not say why`).toBeTruthy();
            }
            for (const seed of building.windows) expect(SQUARE_WINDOW_SEEDS).toContain(seed);
            if (building.footprint) {
                expect(SQUARE_LIGHTING.buildingShadows).toContain(building.footprint);
                // The door is at the foot of the building the footprint traces.
                const ys = building.footprint.points.map(p => p.y), xs = building.footprint.points.map(p => p.x);
                expect(door.x).toBeGreaterThan(Math.min(...xs)); expect(door.x).toBeLessThan(Math.max(...xs));
                expect(Math.abs(Math.max(...ys) - door.y), `${building.id}: footprint does not reach its door`).toBeLessThanOrEqual(16);
            }
        }
        expect(SQUARE_LIGHTING.pools).toHaveLength(SQUARE_BUILDINGS.length);
    });

    it('casts every sun shadow beside its building, never over it', () => {
        // The bug: a trapezoid authored ON the lower wall, filled and swept, so
        // every house wore a flat grey octagon. A footprint is now the house's
        // own silhouette, and the bake leaves it clear.
        for (const building of SQUARE_BUILDINGS.filter(b => b.footprint)) {
            const points = building.footprint!.points;
            expect(points.length, building.id).toBeGreaterThanOrEqual(8);
            const left = Math.min(...points.map(p => p.x)), top = Math.min(...points.map(p => p.y));
            const width = Math.max(...points.map(p => p.x)) - left + 30, height = Math.max(...points.map(p => p.y)) - top + 30;
            const local = points.map(p => ({ x: p.x - left + 10, y: p.y - top + 10 }));
            const pixels = softShadowPixels(width, height, local, castShadowVector({ x: 32, y: 12 }, 1), { cutFootprint: true });
            const centre = { x: Math.round(local.reduce((sum, p) => sum + p.x, 0) / local.length),
                y: Math.round(local.reduce((sum, p) => sum + p.y, 0) / local.length) };
            expect(pixels[(centre.y * width + centre.x) * 4 + 3], building.id).toBe(0);
            expect(pixels.some((value, i) => i % 4 === 3 && value > 0), building.id).toBe(true);
        }
    });
});

describe('square local-day integration', () => {
    it('grades morning, afternoon, partial dusk and night; no lamps before the shared dusk threshold', async () => {
        const h = harness(600);
        const actor = new LightingSpriteFixture().setDepth(23);
        const overheads = Array.from({ length: 4 }, () => new LightingSpriteFixture().setDepth(60));
        h.lighting.register({ sprite: actor.asSprite(), kind: 'actor' });
        await h.lighting.ready();
        const pools = h.draws.filter(draw => draw.depth === DISTRICT_LIGHTING_DEPTHS.groundLight);
        const shadows = h.draws.filter(draw => draw.depth === DISTRICT_LIGHTING_DEPTHS.groundShadow);
        expect(pools).toHaveLength(SQUARE_LIGHTING.pools!.length);
        expect(shadows).toHaveLength(SQUARE_LIGHTING.buildingShadows!.length);
        expect(shadows.every(shadow => !shadow.visible)).toBe(true);
        expect(actor.tintTopLeft).toBe(0xffffff);
        expect(pools.every(pool => pool.alpha === 0)).toBe(true);
        h.at(960);
        expect(actor.tintTopLeft).toBe(lightingAtMinute(960).tint);
        expect(h.polygons).not.toHaveBeenCalled();
        expect(shadows.every(shadow => shadow.visible && shadow.alpha === 1)).toBe(true);
        for (let minute = 600; minute <= 1140; minute++) {
            const frame = lightingAtMinute(minute);
            if (frame.duskMix > BALANCE.lighting.emissionThreshold) break;
            h.at(minute);
            expect(pools.every(pool => pool.alpha === 0)).toBe(true);
        }
        h.at(1050);
        expect(lightingAtMinute(1050).duskMix).toBe(0.5);
        expect(pools.every(pool => pool.alpha > 0 && pool.alpha < 1)).toBe(true);
        expect(shadows.every(shadow => shadow.visible && Math.abs(shadow.alpha - Math.SQRT1_2) < 1e-9)).toBe(true);
        h.at(1260);
        expect(pools.every(pool => pool.alpha === 1)).toBe(true);
        expect(shadows.every(shadow => !shadow.visible)).toBe(true);
        expect(actor.depth).toBe(23);
        expect(overheads.every(text => text.tintTopLeft === 0xffffff && text.depth === 60)).toBe(true);
        h.close();
        expect(actor.tintTopLeft).toBe(0xffffff);
        expect(h.listeners.size).toBe(0);
    });

    it('registers the mounted river and named bridge art, excludes overheads, and rejects an old visit', async () => {
        const h = harness(1050);
        const painting = textureFixture(SQUARE_RIVER.textureKey, 944, 704);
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
            hubVisitId: 1, descriptor: HUB_DESCRIPTOR, layout: SQUARE_LAYOUT, assetService: {},
            scene: { isActive: () => true }, children: { getByName },
            textures: { exists: () => true, get: (key: string) => key === SQUARE_RIVER.textureKey ? painting : water },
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
        const painting = textureFixture(SQUARE_RIVER.textureKey, 944, 704);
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
        let finishStations: (() => void) | undefined;
        const registerLightAnchor = vi.fn();
        const scene = {
            hubVisitId: 1, featureGates: { refresh: () => Promise.resolve({}) },
            scene: { isActive: () => true },
            particleLoader: { initFromCache: vi.fn() }, sheetLoader: { initFromCache: vi.fn() },
            // The party post's keeper by beat (doc 70 A3-3a), read before the stations.
            applyPartyPostKeeper: () => Promise.resolve(false),
            createStations: () => new Promise<void>(resolve => { finishStations = resolve; }),
            registerLightAnchor,
            // The guild desk's walk-up `!` (owner 2026-12-02), read beside the gates.
            refreshGuildWaiting: () => Promise.resolve(),
            // Whether the guild's stairs are lit (doc 87 §3.3), read before the stations.
            readGuildStairsLit: () => Promise.resolve(false),
            crashReports: { reportRejection: () => () => undefined },
        };
        const pending = call(scene, 'onDistrictCreate');
        // Wait until the stations are actually loading (the post keeper is read first).
        while (!finishStations) await Promise.resolve();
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
