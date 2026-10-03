import { afterEach, describe, expect, it, vi } from 'vitest';
import FOREST from '../../../../../public/maps/forest.json';
import CLIFF from '../../../../../public/maps/cliff.json';
import CAVESTOP from '../../../../../public/maps/cavestop.json';
import SNOW from '../../../../../public/maps/snow.json';
import CANYON from '../../../../../public/maps/canyon.json';
import SPRING from '../../../../../public/maps/spring.json';
import GARDEN from '../../../../../public/maps/garden.json';
import { HOUSES, houseForTier } from '../../../shared/config/house-registry';
import { TERRAINS, terrainFor } from '../../../shared/config/terrain-registry';
import type { TerrainId } from '../../../shared/config/terrain-registry';
import { lightingCache } from '../../../shared/lib/lighting/lighting-textures';
import { canvasFixture, LightingSpriteFixture, sceneFixture, textureFixture } from '../../../shared/lib/lighting/lighting-test-fixtures';
import type { TownLightingService } from '../../services/town-lighting/town-lighting.service';
import { DistrictLighting, registerDistrictArt } from '../district/district-lighting';
import { readDistrictMap } from '../district/district-map';
import { districtCacheKey } from '../district/district-descriptor';
import type { DistrictDescriptor } from '../district/district-descriptor';
import { PlotScene } from './plot.scene';
import { HOUSE_LIGHTING, PLOT_LIGHTING, litPlotDescriptor, plotStructureTarget } from './plot-lighting';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());
afterEach(() => vi.restoreAllMocks());

const maps = { forest: FOREST, cliff: CLIFF, cavestop: CAVESTOP, snow: SNOW, canyon: CANYON, spring: SPRING, garden: GARDEN };
// Exercise the scene's real lifecycle methods without constructing its Angular services.
const methods = PlotScene.prototype as unknown as {
    resolveDescriptor(): Promise<DistrictDescriptor>;
    viewTerrain(): ReturnType<typeof terrainFor>;
    viewStructure(): ReturnType<typeof houseForTier>;
    createStructure(): Promise<void>;
    mountRoom(): Promise<void>;
    handoffInterior(fade: () => Promise<void>, preserve: () => void, transition: () => Promise<void>): Promise<void>;
    stageRoom(room: object): void;
};

function setup() {
    const fixture = sceneFixture();
    let hour = 21;
    const clock = {
        now: () => new Date(2026, 9, 3, hour), profile: (p: object) => p,
        subscribe: () => () => {},
    } as unknown as TownLightingService;
    const canvas = canvasFixture();
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag, options) =>
        tag === 'canvas' ? canvas.make(8, 8) : create(tag, options));
    const lighting = DistrictLighting.create(fixture.scene, litPlotDescriptor(terrainFor('forest')), clock)!;
    return { ...fixture, lighting, setHour: (next: number) => { hour = next; } };
}

describe('plot lighting profiles', () => {
    it('covers exactly the playable terrains, with bounds and paths matching their maps', () => {
        expect(Object.keys(PLOT_LIGHTING).sort()).toEqual(TERRAINS.map(t => t.id).sort());
        for (const terrain of TERRAINS) {
            const map = readDistrictMap(maps[terrain.id]);
            const profile = PLOT_LIGHTING[terrain.id];
            expect([profile.width, profile.height]).toEqual([map.widthPx, map.heightPx]);
            expect(profile.openings).toEqual([]);
            expect(profile.pools).toEqual([]);
            expect(profile.buildingShadows).toEqual([]);
            expect(profile.alwaysDaytime).not.toBe(true);
            const descriptor = litPlotDescriptor(terrain);
            expect(descriptor.mapJson).toBe(`maps/${terrain.id}.json`);
            expect(descriptor.image).toBe(`feature/district/${terrain.id}.png`);
            expect(descriptor.imageAbove).toBe(map.aboveImage);
            expect(descriptor.lighting).toBe(profile);
        }
        expect(litPlotDescriptor(terrainFor('snow')).imageAbove).toBe('feature/district/snow-above.png');
        expect(PLOT_LIGHTING.snow.aboveOpenings).toEqual([]);
    });

    it('resolves successive visits using the host terrain without changing loader keys', async () => {
        let visiting: { terrain: TerrainId } | undefined;
        const subject = {
            roomScene: false, terrains: { load: vi.fn(), def: () => terrainFor('forest') },
            visits: { snapshot: () => visiting }, viewTerrain: methods.viewTerrain,
        };
        const keys = new Set<string>();
        for (const terrain of TERRAINS) {
            visiting = { terrain: terrain.id };
            const descriptor = await methods.resolveDescriptor.call(subject);
            expect(descriptor.lighting).toBe(PLOT_LIGHTING[terrain.id]);
            expect(descriptor.cacheKey).toBe(terrain.descriptor.cacheKey);
            keys.add(districtCacheKey(descriptor));
        }
        expect(keys.size).toBe(7);
        visiting = undefined;
        expect((await methods.resolveDescriptor.call(subject)).lighting).toBe(PLOT_LIGHTING.forest);
    });

    it('uses the selected tier/host house and bounds every structure-local seed', () => {
        expect(Object.keys(HOUSE_LIGHTING).sort()).toEqual(HOUSES.map(h => h.id).sort());
        for (const house of HOUSES) for (const tier of [0, 1, 2, 3, 4]) {
            const selected = houseForTier(house.id, tier);
            const subject = {
                visits: { snapshot: () => ({ house: house.id, tier }) },
                terrains: { structureFor: () => houseForTier('house', 1) }, editor: { tier: () => 1 },
            };
            expect(methods.viewStructure.call(subject)).toBe(selected);
            const profile = HOUSE_LIGHTING[selected.id];
            const sprite = new LightingSpriteFixture(textureFixture(selected.sheet, profile.width, profile.height));
            const target = plotStructureTarget(selected, sprite.asSprite());
            expect(target.windows).toBe(profile.openings);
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
    });

    it('does not apply source-image seeds to an unexpected atlas', () => {
        const sprite = new LightingSpriteFixture(textureFixture('atlas', 224, 112)).setFrame('house-frame');
        const target = plotStructureTarget(houseForTier('house', 1), sprite.asSprite());
        expect(sprite.frame.name).toBe('house-frame');
        expect(target.windows).toEqual([]); expect(target.emissive).toBe(false);
    });
});

describe('plot lighting lifecycle', () => {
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

    it('suspends before fading and restores the current clock on failed outdoor handoffs', async () => {
        const { lighting, scene, draws, setHour } = setup();
        const sprite = new LightingSpriteFixture(textureFixture('house', 112, 112));
        lighting.register(plotStructureTarget(houseForTier('house', 1), sprite.asSprite()));
        await lighting.ready();
        const subject = {
            suspendOutdoorLighting: () => lighting.suspend(), resumeOutdoorLighting: () => lighting.resume(),
            scene: { isActive: () => true }, roomScene: false, departing: true, restaging: true,
            player: { inputLocked: true }, cameras: { main: { fadeIn: vi.fn() } },
        };
        const fail = new Error('transition failed');
        await expect(methods.handoffInterior.call(subject, async () => {
            expect(sprite.tintTopLeft).toBe(0xffffff);
            expect(draws.every(draw => !draw.visible || draw.alpha === 0)).toBe(true);
            setHour(12);
        }, () => {}, () => Promise.reject(fail))).rejects.toBe(fail);
        expect(subject.player.inputLocked).toBe(false);
        expect(subject.departing).toBe(false); expect(subject.restaging).toBe(false);
        // Noon is sampled on recovery, rather than restoring the stale night frame.
        expect(sprite.tintTopLeft).toBe(0xffffff);
        lighting.destroy(); lightingCache(scene.textures).destroy();
    });

    it('keeps successful entry suspended and never resumes outdoor lighting on a failed room exit', async () => {
        const suspend = vi.fn(), resume = vi.fn();
        const subject = {
            suspendOutdoorLighting: suspend, resumeOutdoorLighting: resume,
            scene: { isActive: () => true }, roomScene: false, player: { inputLocked: true },
            cameras: { main: { fadeIn: vi.fn() } }, editor: { setInsideHouse: vi.fn() },
            visits: { readOnly: () => false }, houseOpen: true,
        };
        await methods.handoffInterior.call(subject, () => Promise.resolve(), () => {}, () => Promise.resolve());
        expect(suspend).toHaveBeenCalledOnce(); expect(resume).not.toHaveBeenCalled();
        subject.roomScene = true;
        await expect(methods.handoffInterior.call(subject, () => Promise.reject(new Error('fade')), () => {}, () => Promise.resolve())).rejects.toThrow('fade');
        expect(resume).not.toHaveBeenCalled();
        expect(subject.editor.setInsideHouse).toHaveBeenCalledWith(true);
    });

    it('suspends before loading or staging a room, including failed mounts', async () => {
        const order: string[] = [];
        const subject = {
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

    it('releases replaced structures and repeated visit draws while reusing bounded derived textures', async () => {
        const { scene, lighting, draws, events } = setup();
        const texture = textureFixture('house', 112, 112);
        let retained = 0;
        for (let i = 0; i < 6; i++) {
            const sprite = new LightingSpriteFixture(texture);
            registerDistrictArt(scene, plotStructureTarget(houseForTier('house', 1), sprite.asSprite()));
            await lighting.ready();
            lighting.suspend(); lighting.resume();
            sprite.destroy();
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
