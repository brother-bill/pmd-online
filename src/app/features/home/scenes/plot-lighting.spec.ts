import { afterEach, describe, expect, it, vi } from 'vitest';
import HOUSE_ACCEPTANCE from '../../../../../docs/art/house-redraw-2015/accepted/acceptance.json';
import HERO_HOUSE_ENTRIES from '../../../../../docs/art/themed-house-2474/staging/objects/manifest-entries.json';
import { HOUSES, getHouse, houseForTier } from '../../../shared/config/home/house-registry';
import type { HouseDef } from '../../../shared/config/home/house-registry';
import { sheetFrameName } from '../../../shared/lib/rendering/sheet-manifest';
import type { SheetEntry } from '../../../shared/lib/rendering/sheet-manifest';
import type { ResolvedHouseVisual } from '../lib/house-visual';
import { CAMPS, HOME_ZONE_IDS, TERRAINS, isHomeZone, nearestCamp, terrainFor } from '../../../shared/config/terrain-registry';
import { BALANCE } from '../../../shared/config/balance.config';
import type { TerrainId } from '../../../shared/config/terrain-registry';
import { ZONE_REGISTRY } from '../../../shared/config/zones/zone-registry';
import { lightingCache } from '../../../shared/lib/lighting/lighting-textures';
import { lightingAtTime } from '../../../shared/lib/lighting/lighting-clock';
import { canvasFixture, LightingSpriteFixture, sceneFixture, textureFixture } from '../../../shared/lib/lighting/lighting-test-fixtures';
import type { TownLightingService } from '../../../core/services/scene-lighting/town-lighting.service';
import { DistrictLighting, registerDistrictArt } from '../../../core/scenes/district-kit/district-lighting';
import { DistrictScene } from '../../town/scenes/district/district.scene';
import { readDistrictMap } from '../../../core/scenes/district-kit/district-map';
import { districtCacheKey } from '../../../core/scenes/district-kit/district-descriptor';
import type { DistrictDescriptor } from '../../../core/scenes/district-kit/district-descriptor';
import { PlotScene } from './plot.scene';
import { HouseVisualController } from './house-visual-controller';
import { HOUSE_LIGHTING, PLOT_LIGHTING, litPlotDescriptor, plotStructureTarget } from './plot-lighting';
import { newYorkTime } from '../../../../testing/civil-time';
import { terrainMapJson } from '../../../../testing/home-zone-maps';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
afterEach(() => vi.restoreAllMocks());

/** The walk helpers the door's 3D hand-off calls (owner 2026-11-04), and the structure resolver, off the real prototype for the plain subjects below. */
const WALK_HELPERS = {
    ...Object.fromEntries(['walkRoom', 'enterWalk', 'hold3dReveal', 'coverBefore3dLeaves', 'standingStructure', 'leaveYardCamp', 'roomDoor']
        .map(name => [name, Reflect.get(PlotScene.prototype, name) as unknown])),
    // The Decorate door's rule reads it (`roomDoor`): no dev preview here.
    mapPreview: { active: () => false },
};

// Exercise the scene's real lifecycle methods without constructing its Angular services.
const methods = PlotScene.prototype as unknown as {
    resolveDescriptor(): Promise<DistrictDescriptor>;
    viewTerrain(): ReturnType<typeof terrainFor>;
    restageForTerrain(caller: 'visit' | 'watcher'): boolean;
    viewStructure(): ReturnType<typeof houseForTier>;
    createStructure(): Promise<void>;
    loadHouseVisual(house: HouseDef): Promise<ResolvedHouseVisual | null>;
    loadedHouseVisual(house: HouseDef): ResolvedHouseVisual | null;
    createSignpost(): void;
    watchYard(): void;
    mountRoom(): Promise<void>;
    handoffInterior(fade: () => Promise<void>, preserve: () => void, transition: () => Promise<void>): Promise<void>;
    stageRoom(room: object): void;
    onShutdown(): void;
    adoptOutdoorLighting(profile: object | undefined): void;
    outdoorLightingReady(): Promise<void>;
};

/**
 * The committed owner-accepted entries, the plain V2 pair's and the hero
 * houses' staged ones (#2474); any other key is a bare held-frame entry.
 */
const ACCEPTED_ENTRIES = [...HOUSE_ACCEPTANCE.manifestEntries, ...HERO_HOUSE_ENTRIES] as SheetEntry[];
const manifestEntry = (key: string): SheetEntry =>
    ACCEPTED_ENTRIES.find(entry => entry.key === key) ?? ({ key } as SheetEntry);
const V2 = getHouse('house')!;
const LEGACY = V2.visual!.legacy;
const V2_VISUAL: ResolvedHouseVisual = {
    day: 'House_Normal_V2.None', night: 'House_Normal_V2.Night', doorRows: ['closed', 'ajar', 'open'],
    flickerColumns: 4, frame: { w: 112, h: 112 },
};

function setup(terrain: TerrainId = 'forest') {
    const fixture = sceneFixture();
    let hour = 21;
    const clock = {
        now: () => newYorkTime(2026, 9, 3, hour), profile: (p: object) => p,
        subscribe: () => () => {},
    } as unknown as TownLightingService;
    const canvas = canvasFixture();
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag, options) =>
        tag === 'canvas' ? canvas.make(8, 8) : create(tag, options));
    const lighting = DistrictLighting.create(fixture.scene, litPlotDescriptor(terrainFor(terrain)), clock)!;
    return { ...fixture, lighting, clock, setHour: (next: number) => { hour = next; } };
}

function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>(yes => { resolve = yes; });
    return { promise, resolve };
}

describe('plot lighting profiles', () => {
    it('covers exactly the playable terrains, with bounds and paths matching their maps', () => {
        expect(Object.keys(PLOT_LIGHTING).sort()).toEqual(TERRAINS.map(t => t.id).sort());
        for (const terrain of TERRAINS) {
            const map = readDistrictMap(terrainMapJson(terrain.id));
            const profile = PLOT_LIGHTING[terrain.id];
            expect([profile.width, profile.height]).toEqual([map.widthPx, map.heightPx]);
            expect(profile.openings).toEqual([]);
            expect(profile.pools).toEqual([]);
            expect(profile.buildingShadows).toEqual([]);
            expect(profile.alwaysDaytime).not.toBe(true);
            const descriptor = litPlotDescriptor(terrain);
            expect(descriptor.mapJson).toBe(`maps/${isHomeZone(terrain.id) ? 'zone-' : ''}${terrain.id}.json`);
            expect(descriptor.image).toBe(`feature/${isHomeZone(terrain.id) ? 'zone' : 'district'}/${terrain.id}.png`);
            expect(descriptor.imageAbove).toBe(map.aboveImage);
            expect(descriptor.lighting).toBe(profile);
        }
        expect(litPlotDescriptor(terrainFor('snow')).imageAbove).toBe('feature/district/snow-above.png');
        expect(PLOT_LIGHTING.snow.aboveOpenings).toEqual([]);
    });

    it('connects native home descriptors to the shared ambience mount without changing legacy camps', () => {
        for (const terrain of TERRAINS) {
            const descriptor = litPlotDescriptor(terrain);
            if (isHomeZone(terrain.id)) {
                expect(descriptor.ambience, `${terrain.id} must request its home water sidecar`).toEqual({
                    slug: terrain.id,
                    sidecarUrl: `zone-ambience/${terrain.id}.json`,
                    biome: ZONE_REGISTRY.find(zone => zone.slug === terrain.id),
                });
            } else {
                expect(descriptor.ambience).toBe(terrain.descriptor.ambience);
            }
            expect(descriptor.cacheKey).toBe(terrain.descriptor.cacheKey);
            expect(descriptor.mapJson).toBe(terrain.descriptor.mapJson);
            expect(descriptor.lighting).toBe(PLOT_LIGHTING[terrain.id]);
        }
    });

    it('resolves successive visits using the host terrain without changing loader keys', async () => {
        let visiting: { terrain: TerrainId } | undefined;
        const subject = Object.assign(Object.create(PlotScene.prototype) as object, {
            roomScene: false, terrains: { load: vi.fn(), def: () => terrainFor('forest') },
            visits: { snapshot: () => visiting, operation: () => 0 },
            stagingGeneration: 0, stagingOwner: 0, scene: { isActive: () => true },
        });
        const keys = new Set<string>();
        for (const terrain of CAMPS) {
            visiting = { terrain: terrain.id };
            const descriptor = await methods.resolveDescriptor.call(subject);
            expect(descriptor.lighting).toBe(PLOT_LIGHTING[terrain.id]);
            expect(descriptor.cacheKey).toBe(terrain.descriptor.cacheKey);
            keys.add(districtCacheKey(descriptor));
        }
        expect(keys.size).toBe(CAMPS.length);
        // A host whose save still says a home zone stands on the camp nearest
        // it (owner 2026-11-05), with that camp's lighting and loader key.
        for (const id of HOME_ZONE_IDS) {
            visiting = { terrain: id };
            const descriptor = await methods.resolveDescriptor.call(subject);
            const camp = terrainFor(nearestCamp(id));
            expect(descriptor.lighting).toBe(PLOT_LIGHTING[camp.id]);
            expect(descriptor.cacheKey).toBe(camp.descriptor.cacheKey);
        }
        visiting = undefined;
        expect((await methods.resolveDescriptor.call(subject)).lighting).toBe(PLOT_LIGHTING.forest);
    });

    it('restarts a visitor onto the host home zone exactly once', () => {
        const restart = vi.fn();
        const subject = {
            ...WALK_HELPERS,
            terrain: terrainFor('forest'), viewTerrain: () => terrainFor('safari'),
            restaging: false, visitBusy: false, arrivedFrom: 'hub',
            destroyGhosts: vi.fn(), restartVisit: restart, stageRetired: () => false,
            camp3dWalk: { pilots: () => false, attachSource: vi.fn(() => vi.fn()), leavePlot: vi.fn(async () => undefined), holdsOther: () => false, toggle: vi.fn(), isOpen: () => false, willShow: () => false, whenDrawn: async () => undefined },
        };
        expect(methods.restageForTerrain.call(subject, 'visit')).toBe(true);
        expect(restart).toHaveBeenCalledExactlyOnceWith({ from: 'hub' });
        expect(methods.restageForTerrain.call(subject, 'watcher')).toBe(true);
        expect(restart).toHaveBeenCalledOnce();
    });

    it('uses the selected tier/host house and bounds every structure-local seed', () => {
        expect(Object.keys(HOUSE_LIGHTING).sort()).toEqual(HOUSES.map(h => h.id).sort());
        for (const house of HOUSES) for (const tier of [0, 1, 2, 3, 4]) {
            const selected = houseForTier(house.id, tier);
            const subject = {
                ...WALK_HELPERS,
                visits: { snapshot: () => ({ house: house.id, tier }) },
                terrains: { structureFor: () => houseForTier('house', 1) }, editor: { tier: () => 1 },
                sheetLoader: { exists: () => true, get: (_category: string, key: string) => manifestEntry(key) },
            };
            expect(methods.viewStructure.call(subject)).toBe(selected);
            const profile = HOUSE_LIGHTING[selected.id];
            const sprite = new LightingSpriteFixture(textureFixture(selected.sheet, profile.width, profile.height));
            const target = plotStructureTarget(selected, sprite.asSprite());
            // Generated openings address the legacy painting's pixels, never an authored
            // sheet. The door pool follows the anchor, and with no night pair it stays.
            expect(target.windows).toEqual(selected.visual ? [] : profile.openings);
            expect(target.emissive).toBe(profile.doorPool);
            for (const { x, y, opening: r } of profile.openings) {
                expect(r.x).toBeGreaterThanOrEqual(0); expect(r.y).toBeGreaterThanOrEqual(0);
                expect(r.x + r.width).toBeLessThanOrEqual(profile.width);
                expect(r.y + r.height).toBeLessThanOrEqual(profile.height);
                expect(x).toBeGreaterThanOrEqual(r.x); expect(x).toBeLessThan(r.x + r.width);
                expect(y).toBeGreaterThanOrEqual(r.y); expect(y).toBeLessThan(r.y + r.height);
            }
        }
        expect(HOUSE_LIGHTING.tent.openings).toEqual([]);
        expect(HOUSE_LIGHTING.house.openings).toHaveLength(3);
        // The legacy painting keeps exactly the openings and door pool it had.
        const painting = new LightingSpriteFixture(textureFixture(LEGACY.sheet, 112, 112)).setFrame('House_Normal.None_000_000.png');
        const legacy = plotStructureTarget(LEGACY, painting.asSprite());
        expect(painting.frame.name).toBe('__BASE');
        expect(legacy).toMatchObject({ windows: HOUSE_LIGHTING.house.openings, emissive: true });
        expect(legacy.authoredNight).toBeUndefined();
    });

    it('never forces an authored house to __BASE, and pairs it with its night sheet by row and column', () => {
        for (const [w, h] of [[448, 336], [112, 112]]) {
            const sprite = new LightingSpriteFixture(textureFixture('sheet:objects:House_Normal_V2.None', w, h))
                .setFrame('House_Normal_V2.None_001_002.png');
            const target = plotStructureTarget(V2, sprite.asSprite(), { visual: V2_VISUAL, texture: 'night-key' });
            expect(sprite.frame.name).toBe('House_Normal_V2.None_001_002.png');
            expect(target).toMatchObject({ kind: 'surface', windows: [], emissive: false, projectedShadow: true });
            expect(target.authoredNight?.texture).toBe('night-key');
            expect(target.authoredNight?.frameFor('House_Normal_V2.None_001_002.png')).toBe('House_Normal_V2.Night_001_002.png');
            expect(target.authoredNight?.frameFor('__BASE')).toBeUndefined();
        }
        const sprite = () => new LightingSpriteFixture(textureFixture('day', 448, 336)).asSprite();
        // Day-only, no visual, a visual for another sheet, or the legacy row: no authored night.
        expect(plotStructureTarget(V2, sprite(), { visual: { ...V2_VISUAL, night: null }, texture: 'n' }).authoredNight).toBeUndefined();
        expect(plotStructureTarget(V2, sprite()).authoredNight).toBeUndefined();
        expect(plotStructureTarget(V2, sprite(), { visual: { ...V2_VISUAL, day: 'Other.None' }, texture: 'n' }).authoredNight).toBeUndefined();
        expect(plotStructureTarget(LEGACY, sprite(), { visual: V2_VISUAL, texture: 'n' }).authoredNight).toBeUndefined();
    });

    it('does not apply source-image seeds to an unexpected atlas', () => {
        const sprite = new LightingSpriteFixture(textureFixture('atlas', 224, 112)).setFrame('house-frame');
        const target = plotStructureTarget(LEGACY, sprite.asSprite());
        expect(sprite.frame.name).toBe('house-frame');
        expect(target.windows).toEqual([]); expect(target.emissive).toBe(false);
    });
});

describe('a native home-zone plot after dark', () => {
    // The browser proves the grade once, on a real canvas, on the camps
    // (`base-camp-grounds.spec.ts`). It does not vary by terrain, and the home
    // zones are no longer base grounds (the map preview still stands a plot on
    // them), so every zone is proved here: its own descriptor, its painting
    // mounted the way `DistrictScene` mounts it, and midnight against noon.
    const luma = (tint: number): number => BALANCE.lighting.grade.luma.reduce(
        (sum, weight, channel) => sum + ((tint >> (16 - 8 * channel)) & 0xff) * weight, 0);

    it.each(HOME_ZONE_IDS.map(id => [id] as const))('%s: the mounted painting darkens at midnight', async id => {
        const { scene, lighting, events, draws, setHour } = setup(id);
        const profile = PLOT_LIGHTING[id];
        const below = new LightingSpriteFixture(textureFixture(`plot-${id}-below`, profile.width, profile.height));
        setHour(12);
        lighting.mount({ below: below.asSprite(), tileLayers: [] });
        await lighting.ready();
        const noon = below.tintTopLeft;
        setHour(0); events.emit('postupdate');
        expect(luma(below.tintTopLeft), `${id} at midnight`).toBeLessThan(luma(noon) * 0.8);
        expect(draws.some(draw => draw.visible && draw.alpha > 0), `${id} dusk twin`).toBe(true);
        lighting.destroy(); lightingCache(scene.textures).destroy();
    });
});

describe('plot lighting lifecycle', () => {
    it('replaces the actual house sprite and discards a superseded house load', async () => {
        let selected: HouseDef = LEGACY;
        const sprites: LightingSpriteFixture[] = [];
        const registrations = vi.fn();
        let finishFirst!: (loaded: boolean) => void;
        const subject = {
            ...WALK_HELPERS,
            structureLoad: 0, structureSprite: undefined as LightingSpriteFixture | undefined,
            anchors: { door: { x: 200, y: 300 } }, viewStructure: () => selected,
            scene: { isActive: () => true }, yardSize: () => ({ w: 8, h: 4 }),
            time: { now: 0 }, loadHouseVisual: vi.fn().mockResolvedValue(null),
            sheetLoader: {
                exists: () => true, textureKey: (_category: string, sheet: string) => sheet,
                ensureLoaded: vi.fn().mockImplementationOnce(() => new Promise<boolean>(resolve => { finishFirst = resolve; }))
                    .mockResolvedValue(true),
            },
            textures: { exists: () => true },
            add: { sprite: (x: number, y: number, key: string) => {
                const profile = HOUSE_LIGHTING[selected.id];
                const sprite = new LightingSpriteFixture(textureFixture(key, profile.width, profile.height)).setPosition(x, y);
                sprites.push(sprite); return sprite;
            } },
            registerLightingArt: registrations,
        };
        const stale = methods.createStructure.call(subject);
        selected = houseForTier('house', 0);
        await methods.createStructure.call(subject);
        finishFirst(true); await stale;
        expect(sprites).toHaveLength(1);
        expect(registrations.mock.calls[0][0]).toMatchObject({ windows: [], emissive: false });
        selected = LEGACY;
        await methods.createStructure.call(subject);
        expect(sprites[0].destroy).toHaveBeenCalledOnce();
        expect(sprites[1].frame.name).toBe('__BASE');
        expect(registrations.mock.calls[1][0]).toMatchObject({
            sprite: sprites[1], windows: HOUSE_LIGHTING.house.openings, emissive: true,
        });
    });

    it('grades the road sign as a surface, unscaled, standing on its posts', () => {
        // Owner 2026-10-13: the base's sign stayed in daylight at night.
        const registrations = vi.fn();
        let sign!: LightingSpriteFixture;
        const subject = {
            ...WALK_HELPERS,
            anchors: { sign: { x: 340, y: 344 } }, textures: { exists: () => true },
            add: { image: (x: number, y: number, key: string) => {
                sign = new LightingSpriteFixture(textureFixture(key, 40, 40)).setPosition(x, y);
                sign.width = 40; sign.height = 40;
                return sign;
            } },
            registerLightingArt: registrations,
        };
        methods.createSignpost.call(subject);
        expect(registrations).toHaveBeenCalledExactlyOnceWith({ sprite: sign, kind: 'surface' });
        // NEAREST at 0.6 dropped rows; the frame draws 1:1 with row 28 on the anchor.
        expect([sign.width, sign.height, sign.scaleX, sign.scaleY]).toEqual([40, 40, 1, 1]);
        expect([sign.x, sign.y, sign.originX, sign.originY]).toEqual([340, 344, 0.5, 0.7]);
    });

    it('watches host layout/house changes and redraws the yard in its new geometry', () => {
        let refresh!: () => void;
        const destroy = vi.fn(), redraw = vi.fn().mockResolvedValue(undefined);
        const subject = {
            ...WALK_HELPERS,
            visits: { snapshot: vi.fn() }, editor: { rooms: vi.fn(), tier: vi.fn() },
            terrains: { house: vi.fn(), heroTheme: vi.fn(), def: vi.fn() },
            sceneEffect: (callback: () => void) => { refresh = callback; return { destroy: vi.fn() }; },
            restageForTerrain: () => false,
            structure: houseForTier('house', 0), viewStructure: () => houseForTier('house', 1),
            yardOrigin: { x: 0, y: 0 }, yardSet: { destroy },
            refreshYardGeometry: () => { subject.yardOrigin = { x: 24, y: 48 }; subject.structure = subject.viewStructure(); },
            createStructure: vi.fn().mockResolvedValue(undefined), refreshYard: redraw,
            refreshPropColliders: vi.fn(), followLivePlots: vi.fn(),
            syncPickups: vi.fn(),
            yardSize: () => ({ w: 8, h: 4 }),
            crashReports: { reportRejection: () => vi.fn() },
        };
        methods.watchYard.call(subject); refresh();
        expect(destroy).toHaveBeenCalledOnce();
        expect(subject.createStructure).toHaveBeenCalledOnce(); expect(redraw).toHaveBeenCalledOnce();
        refresh();
        expect(subject.createStructure).toHaveBeenCalledOnce(); expect(redraw).toHaveBeenCalledTimes(2);
        expect(subject.visits.snapshot).toHaveBeenCalledTimes(2);
        // A visit begun or ended on the same ground re-syncs the ground pickups too.
        expect(subject.syncPickups).toHaveBeenCalledTimes(2);
        // The pilot camp's solid props follow the yard on every change (#3303 step 3).
        expect(subject.refreshPropColliders).toHaveBeenCalledTimes(2);
    });

    it('grades both snow layers and animated frame changes without touching labels or room effects', async () => {
        const { scene, lighting, events } = setup();
        const below = new LightingSpriteFixture(), above = new LightingSpriteFixture();
        const water = new LightingSpriteFixture(textureFixture('water'));
        water.texture.add('next', 0, 0, 0, 8, 8);
        const label = new LightingSpriteFixture().setTint(0xaabbcc).setAlpha(0.6);
        const roomEffect = new LightingSpriteFixture().setTint(0x334466).setAlpha(0.3);
        lighting.mount({ below: below.asSprite(), above: above.asSprite(), tileLayers: [] });
        registerDistrictArt(scene, { sprite: water.asSprite(), kind: 'surface' });
        await lighting.ready();
        for (const sprite of [below, above, water]) expect(sprite.tintTopLeft).not.toBe(0xffffff);
        water.setFrame('next'); events.emit('postupdate');
        expect(water.frame.name).toBe('next');
        lighting.suspend();
        for (const sprite of [below, above, water]) expect(sprite.tintTopLeft).toBe(0xffffff);
        expect([label.tintTopLeft, label.alpha, label.visible]).toEqual([0xaabbcc, 0.6, true]);
        expect([roomEffect.tintTopLeft, roomEffect.alpha, roomEffect.visible]).toEqual([0x334466, 0.3, true]);
        lighting.destroy(); lightingCache(scene.textures).destroy();
    });

    it('keeps the night on screen through the fade, suspends once black, and restores the current clock on failed handoffs', async () => {
        // Owner 2026-10-13: entering the house at night flashed daylight for
        // the 300 ms fade, because the suspend (which restores every tint to
        // white) ran BEFORE the camera went black.
        const { lighting, scene, draws, setHour } = setup();
        const sprite = new LightingSpriteFixture(textureFixture('house', 112, 112));
        lighting.register(plotStructureTarget(houseForTier('house', 1), sprite.asSprite()));
        await lighting.ready();
        const night = sprite.tintTopLeft;
        expect(night).not.toBe(0xffffff);
        const subject = {
            ...WALK_HELPERS,
            suspendOutdoorLighting: () => lighting.suspend(), resumeOutdoorLighting: () => lighting.resume(),
            scene: { isActive: () => true }, roomScene: false, departing: true, restaging: true,
            player: { inputLocked: true }, cameras: { main: { fadeIn: vi.fn() } },
            attachCamp3d: vi.fn(),
        };
        const fail = new Error('transition failed');
        await expect(methods.handoffInterior.call(subject, async () => {
            // Mid-fade: still the night frame, its dusk twins still drawn.
            expect(sprite.tintTopLeft).toBe(night);
            expect(draws.some(draw => draw.visible && draw.alpha > 0)).toBe(true);
        }, () => {
            // Black: only now is the camp let go of.
            expect(sprite.tintTopLeft).toBe(0xffffff);
            expect(draws.every(draw => !draw.visible || draw.alpha === 0)).toBe(true);
            setHour(12);
        }, () => Promise.reject(fail))).rejects.toBe(fail);
        expect(subject.player.inputLocked).toBe(false);
        expect(subject.departing).toBe(false); expect(subject.restaging).toBe(false);
        // Noon is sampled on recovery, rather than restoring the stale night frame.
        expect(sprite.tintTopLeft).toBe(lightingAtTime(newYorkTime(2026, 9, 3, 12), PLOT_LIGHTING.forest).tint);
        lighting.destroy(); lightingCache(scene.textures).destroy();
    });

    it('suspends only after the fade resolves, and not at all when the fade fails', async () => {
        const order: string[] = [];
        const fade = deferred();
        const subject = {
            ...WALK_HELPERS,
            suspendOutdoorLighting: () => order.push('suspend'), resumeOutdoorLighting: () => order.push('resume'),
            scene: { isActive: () => true }, roomScene: false, player: { inputLocked: true },
            cameras: { main: { fadeIn: vi.fn() } },
            attachCamp3d: vi.fn(),
        };
        const pending = methods.handoffInterior.call(subject, () => { order.push('fade'); return fade.promise; },
            () => order.push('preserve'), async () => { order.push('transition'); });
        await Promise.resolve(); await Promise.resolve();
        expect(order).toEqual(['fade']);
        fade.resolve();
        await pending;
        expect(order).toEqual(['fade', 'suspend', 'preserve', 'transition']);
        order.length = 0;
        await expect(methods.handoffInterior.call(subject, async () => { order.push('fade'); throw new Error('fade'); },
            () => order.push('preserve'), async () => { order.push('transition'); })).rejects.toThrow('fade');
        expect(order).toEqual(['fade', 'resume']);
    });

    it('keeps successful entry suspended and never resumes outdoor lighting on a failed room exit', async () => {
        const suspend = vi.fn(), resume = vi.fn();
        const subject = {
            ...WALK_HELPERS,
            suspendOutdoorLighting: suspend, resumeOutdoorLighting: resume,
            scene: { isActive: () => true }, roomScene: false, player: { inputLocked: true },
            cameras: { main: { fadeIn: vi.fn() } }, editor: { setHouseDoor: vi.fn() },
            visits: { readOnly: () => false }, houseOpen: true, interiorOpen: true, lotView: () => null,
            viewRoom: () => undefined, home3dWalk: { enterRoom: vi.fn(), willShow: () => false, whenDrawn: async () => undefined },
            attachCamp3d: vi.fn(),
        };
        await methods.handoffInterior.call(subject, () => Promise.resolve(), () => {}, () => Promise.resolve());
        expect(suspend).toHaveBeenCalledOnce(); expect(resume).not.toHaveBeenCalled();
        subject.roomScene = true;
        await expect(methods.handoffInterior.call(subject, () => Promise.reject(new Error('fade')), () => {}, () => Promise.resolve())).rejects.toThrow('fade');
        expect(resume).not.toHaveBeenCalled();
        // The door `mountRoom` opened, again: a tent's here (no saved room), blocked with its reason.
        expect(subject.editor.setHouseDoor).toHaveBeenCalledWith({ place: 'room', access: 'tent' }, subject);
    });

    it('suspends before loading or staging a room, including failed mounts', async () => {
        const order: string[] = [];
        const subject = {
            ...WALK_HELPERS,
            suspendOutdoorLighting: () => order.push('suspend'), player: { inputLocked: false },
            viewRoom: () => undefined, loadShadowArt: () => Promise.reject(new Error('load')),
            teardownInterior: () => order.push('teardown'), scene: { isActive: () => true },
            interiorOpen: true,
        };
        await expect(methods.mountRoom.call(subject)).rejects.toThrow('load');
        expect(order).toEqual(['suspend', 'teardown']);
        expect(subject.player.inputLocked).toBe(false); expect(subject.interiorOpen).toBe(false);
        order.length = 0;
        expect(() => methods.stageRoom.call({
            suspendOutdoorLighting: () => order.push('suspend'),
            clearRoomEffects: () => { order.push('effects'); throw new Error('stop'); },
        }, {})).toThrow('stop');
        expect(order).toEqual(['suspend', 'effects']);
    });

    it('reveals the yard pane only once the lighting it adopted has baked its dusk', async () => {
        // The room's own descriptor has no lighting; the yard's arrives from
        // `stageRoom` during staging, and the reveal used to await only the
        // former, so the yard faded in at daylight and popped to dusk.
        const { scene, draws, lighting, clock } = setup();
        lighting.destroy();
        const room = Object.assign(scene, { lightingClock: clock });
        await expect(methods.outdoorLightingReady.call(room)).resolves.toBeUndefined();
        methods.adoptOutdoorLighting.call(room, PLOT_LIGHTING.forest);
        const ground = new LightingSpriteFixture(textureFixture('yard', 32, 32));
        registerDistrictArt(scene, { sprite: ground.asSprite(), kind: 'surface' });
        expect(draws.some(draw => draw.visible && draw.alpha > 0)).toBe(false);
        await methods.outdoorLightingReady.call(room);
        expect(draws.some(draw => draw.visible && draw.alpha > 0)).toBe(true);
        methods.adoptOutdoorLighting.call(room, undefined); lightingCache(scene.textures).destroy();
    });

    it('runs the base lighting cleanup even when room teardown throws', () => {
        const base = vi.spyOn(DistrictScene.prototype as unknown as { onShutdown(): void }, 'onShutdown').mockImplementation(() => {});
        const suspend = vi.fn();
        const subject = {
            ...WALK_HELPERS,
            suspendOutdoorLighting: suspend, structureLoad: 0, restaging: true,
            editor: { leaveHouse: vi.fn() },
            camp3dWalk: { pilots: () => false, attachSource: vi.fn(() => vi.fn()), leavePlot: vi.fn(async () => undefined), holdsOther: () => false, toggle: vi.fn(), isOpen: () => false, willShow: () => false, whenDrawn: async () => undefined },
            teardownInterior: () => { throw new Error('destroyed room'); },
        };
        expect(() => methods.onShutdown.call(subject)).toThrow('destroyed room');
        expect(suspend).toHaveBeenCalledOnce(); expect(base).toHaveBeenCalledOnce();
        expect(subject.structureLoad).toBe(1);
    });

    it('releases replaced structures and repeated visits while reusing bounded derived textures', async () => {
        const { scene, lighting, clock, draws, events } = setup();
        const texture = textureFixture('house', 112, 112);
        let retained = 0;
        for (let i = 0; i < 6; i++) {
            const visit = i === 0 ? lighting : DistrictLighting.create(scene, litPlotDescriptor(terrainFor('forest')), clock)!;
            const sprite = new LightingSpriteFixture(texture);
            registerDistrictArt(scene, plotStructureTarget(houseForTier('house', 1), sprite.asSprite()));
            await visit.ready();
            visit.suspend(); visit.resume();
            sprite.destroy();
            events.emit('shutdown'); visit.destroy();
            expect(draws.every(draw => draw.destroy.mock.calls.length > 0)).toBe(true);
            if (i === 0) retained = lightingCache(scene.textures).bytes;
            else expect(lightingCache(scene.textures).bytes).toBe(retained);
        }
        events.emit('shutdown'); lighting.destroy();
        // The shared cache deliberately retains reusable bakes until game teardown.
        scene.game.events.emit('destroy');
        expect(lightingCache(scene.textures).bytes).toBe(0);
    });
});

describe('the authored V2 house on the plot', () => {
    const DAY = V2_VISUAL.day, NIGHT = V2_VISUAL.night!;
    /** A texture registry holding `loaded` sheets, each with every accepted cell unless `holes` says not. */
    function registry(loaded: readonly string[], holes: readonly string[] = []) {
        return {
            exists: (key: string) => loaded.includes(key),
            get: (key: string) => ({
                has: (name: string) => name.startsWith(`${key}_`) && !holes.includes(name),
                get: () => ({ width: 112, height: 112 }),
            }),
        };
    }
    function loaderSubject(opts: { live?: readonly SheetEntry[]; nightLoads?: boolean; holes?: string[] } = {}) {
        const live = opts.live ?? ACCEPTED_ENTRIES;
        const loaded = [DAY];
        const subject = {
            ...WALK_HELPERS,
            sheetLoader: {
                get: (_category: string, key: string) => live.find(entry => entry.key === key),
                textureKey: (_category: string, key: string) => key,
                ensureLoaded: vi.fn(async (_scene: unknown, _category: string, key: string) => {
                    if (key === NIGHT && opts.nightLoads === false) return false;
                    loaded.push(key);
                    return true;
                }),
            },
            textures: registry(loaded, opts.holes),
            loadedHouseVisual: (house: HouseDef) => methods.loadedHouseVisual.call(subject, house),
        };
        return subject;
    }

    it('loads and confirms the night sheet, and stays a day house when it fails', async () => {
        const full = loaderSubject();
        expect(await methods.loadHouseVisual.call(full, V2)).toEqual(V2_VISUAL);
        expect(full.sheetLoader.ensureLoaded).toHaveBeenCalledExactlyOnceWith(full, 'objects', NIGHT, 1, 0);
        // A failed night load never enters the authored path.
        expect((await methods.loadHouseVisual.call(loaderSubject({ nightLoads: false }), V2))?.night).toBeNull();
        // A loaded night atlas with a missing cell is day-only too.
        const holed = loaderSubject({ holes: [sheetFrameName(NIGHT, 2, 3)] });
        expect((await methods.loadHouseVisual.call(holed, V2))?.night).toBeNull();
        // No night entry in the manifest: nothing is requested at all.
        const dayOnly = loaderSubject({ live: ACCEPTED_ENTRIES.filter(entry => entry.key === DAY) });
        expect((await methods.loadHouseVisual.call(dayOnly, V2))?.night).toBeNull();
        expect(dayOnly.sheetLoader.ensureLoaded).not.toHaveBeenCalled();
        // The legacy painting has no authored sheets.
        expect(await methods.loadHouseVisual.call(loaderSubject(), LEGACY)).toBeNull();
    });

    it('stands the V2 house on its first cell and registers its authored night pair', async () => {
        for (const visual of [V2_VISUAL, { ...V2_VISUAL, night: null }, null]) {
            const frames: (string | undefined)[] = [];
            const registrations = vi.fn();
            const houseVisuals = new HouseVisualController({ now: () => 0, reducedMotion: () => false });
            const attach = vi.spyOn(houseVisuals, 'attach');
            const subject = {
                ...WALK_HELPERS,
                structureLoad: 0, structureSprite: undefined as LightingSpriteFixture | undefined,
                houseVisuals,
                anchors: { door: { x: 200, y: 300 } }, viewStructure: () => V2,
                scene: { isActive: () => true }, yardSize: () => ({ w: 8, h: 4 }), time: { now: 0 },
                loadHouseVisual: vi.fn().mockResolvedValue(visual),
                sheetLoader: {
                    exists: () => true, textureKey: (_category: string, sheet: string) => `sheet:objects:${sheet}`,
                    ensureLoaded: vi.fn().mockResolvedValue(true),
                },
                textures: { exists: () => true },
                add: { sprite: (x: number, y: number, key: string, frame?: string) => {
                    frames.push(frame);
                    const texture = textureFixture(key, 448, 336);
                    for (let row = 0; row < 3; row++) for (let col = 0; col < 4; col++) {
                        texture.add(sheetFrameName(DAY, row, col), 0, col * 112, row * 112, 112, 112);
                    }
                    return new LightingSpriteFixture(texture).setFrame(frame ?? '__BASE').setPosition(x, y);
                } },
                registerLightingArt: registrations,
            };
            await methods.createStructure.call(subject);
            expect(frames).toEqual([sheetFrameName(DAY, 0, 0)]);
            expect(subject.structureSprite?.frame.name).toBe(sheetFrameName(DAY, 0, 0));
            const target = registrations.mock.calls[0][0];
            expect(target).toMatchObject({ kind: 'surface', windows: [], projectedShadow: true });
            if (visual?.night) {
                // The night pair: no pool, and the painted night in place of the bake.
                expect(target.emissive).toBe(false);
                expect(target.authoredNight.texture).toBe(`sheet:objects:${NIGHT}`);
                expect(target.authoredNight.frameFor(sheetFrameName(DAY, 0, 0))).toBe(sheetFrameName(NIGHT, 0, 0));
            } else {
                // Day only: the ordinary grade and the anchor's pool, no legacy openings.
                expect(target.emissive).toBe(true);
                expect(target.authoredNight).toBeUndefined();
            }
            // Only a confirmed sheet is handed to the controller.
            expect(attach).toHaveBeenCalledTimes(visual ? 1 : 0);
            houseVisuals.dispose();
        }
    });
});
