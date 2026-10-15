import { describe, expect, it, vi } from 'vitest';
import { PlotScene } from './plot.scene';
import { readDistrictMap } from '../district/district-map';
import { GROUND_TIMBER } from '../district/district-ground-surfaces';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

describe('PlotScene consumes only this visit mounted supports', () => {
    it('ignores planned metadata and cached texture success, including retired and other terrain visits', () => {
        const data = readDistrictMap({ width: 4, height: 4, tilewidth: 24, tileheight: 24, layers: [
            { name: 'Ground Surfaces', type: 'objectgroup', objects: [{ x: 0, y: 0, width: 24, height: 24, properties: { style: 'wood-deck', sheet: GROUND_TIMBER.sheet } }] },
        ] });
        const scene = Object.create(PlotScene.prototype) as PlotScene;
        Object.assign(scene, { map: data, descriptor: { key: 'river' }, textures: { exists: () => true }, cache: { tilemap: { get: () => ({ data }) } } });
        const supports = (key: string) => Reflect.get(PlotScene.prototype, 'yardSupports').call(scene, { key });
        expect(supports('river')).toEqual([]);
        data.activeGroundSurfaces = data.groundSurfaces;
        expect(supports('river')).toBe(data.activeGroundSurfaces);
        expect(supports('other-terrain')).toEqual([]);
        data.activeGroundSurfaces = [];
        expect(supports('river')).toEqual([]);
    });
});

// ─── native home admission (Safari today) ───
import { Subject } from 'rxjs';
import SAFARI from '../../../../../public/maps/zone-safari.json';
import { mountDistrictMap, type MountedDistrictMap } from '../district/district-descriptor';
import type { TiledMapJson } from '../district/district-map';
import { terrainFor, type TerrainId } from '../../../shared/config/terrain-registry';
import { Scenes } from '../../../shared/enums/scenes';

/** Just enough of a scene for `mountDistrictMap` to draw and collide a painting. */
function mountScene(painting?: { w: number; h: number }) {
    const shape = () => {
        const object = { setOrigin: () => object, setDepth: () => object, body: { setCircle: () => {} } };
        return object;
    };
    return {
        add: { image: shape, rectangle: shape, circle: shape },
        physics: {
            add: { staticGroup: () => ({ add: () => {} }), existing: () => {} },
            world: { setBounds: () => {} },
        },
        textures: {
            exists: () => painting !== undefined,
            get: () => ({ get: () => ({ realWidth: painting?.w ?? 32, realHeight: painting?.h ?? 32 }) }),
        },
    };
}

function admission(opts: { terrain?: TerrainId; from?: string; painting?: { w: number; h: number } | null } = {}) {
    const terrain = terrainFor(opts.terrain ?? 'safari');
    const painting = opts.painting === null ? undefined : (opts.painting ?? { w: 480, h: 336 });
    const fixture = mountScene(painting);
    const mounted = mountDistrictMap(fixture as never, terrain.descriptor, SAFARI as unknown as TiledMapJson, { from: opts.from ?? 'hub' });
    const scene = Object.create(PlotScene.prototype) as PlotScene;
    Object.assign(scene, { terrain, descriptor: terrain.descriptor, roomScene: false, arrivedFrom: opts.from ?? 'hub', textures: fixture.textures });
    const allowed = (map: MountedDistrictMap = mounted): boolean =>
        Reflect.get(PlotScene.prototype, 'districtMapReady').call(scene, map);
    return { scene, mounted, data: mounted.data, allowed };
}

describe('a native home is admitted only when it can be stood on as painted', () => {
    it('admits Safari’s real map, from the square and back from the room', () => {
        const f = admission();
        expect(f.mounted.spawn).toEqual({ x: 440, y: 260 });
        expect(f.allowed()).toBe(true);
        expect(admission({ from: 'room' }).allowed()).toBe(true);
    });

    it('refuses a missing painting', () => {
        expect(admission({ painting: null }).allowed()).toBe(false);
    });

    it('refuses a painting that is not the map’s exact size', () => {
        expect(admission({ painting: { w: 479, h: 336 } }).allowed()).toBe(false);
        expect(admission({ painting: { w: 480, h: 337 } }).allowed()).toBe(false);
        expect(admission({ painting: { w: 960, h: 672 } }).allowed()).toBe(false);
    });

    it('refuses partially mounted supports, and admits every one of them mounted', () => {
        const f = admission();
        const surfaces = [
            { x: 24, y: 24, w: 24, h: 24, style: 'wood-deck' as const, sheet: GROUND_TIMBER.sheet },
            { x: 48, y: 24, w: 24, h: 24, style: 'wood-deck' as const, sheet: GROUND_TIMBER.sheet },
        ];
        f.data.groundSurfaces = surfaces;
        f.data.activeGroundSurfaces = surfaces.slice(0, 1);
        expect(f.allowed()).toBe(false);
        f.data.activeGroundSurfaces = [surfaces[0], { ...surfaces[1], x: 72 }];
        expect(f.allowed()).toBe(false);
        f.data.activeGroundSurfaces = [];
        expect(f.allowed()).toBe(false);
        f.data.activeGroundSurfaces = [...surfaces].reverse();
        expect(f.allowed()).toBe(true);
    });

    it('refuses a spawn whose real feet box a collider overlaps', () => {
        const f = admission();
        const clear = f.data.colliders;
        // The 16px feet box hangs BELOW the sprite's point: (432..448, 260..276).
        f.data.colliders = [...clear, { kind: 'circle', cx: 440, cy: 274, r: 1 }];
        expect(f.allowed()).toBe(false);
        f.data.colliders = [...clear, { kind: 'rect', x: 446, y: 250, w: 8, h: 12 }];
        expect(f.allowed()).toBe(false);
        // Above the feet is the sprite's head, which nothing collides with.
        f.data.colliders = [...clear, { kind: 'circle', cx: 440, cy: 257, r: 2 }];
        expect(f.allowed()).toBe(true);
    });

    it('refuses an arrival whose feet leave the map', () => {
        const f = admission();
        expect(f.allowed({ ...f.mounted, spawn: { x: 4, y: 100 } })).toBe(false);
        expect(f.allowed({ ...f.mounted, spawn: { x: 100, y: 330 } })).toBe(false);
    });

    it('checks the porch below the door on a return from the room, not the spawn', () => {
        const f = admission({ from: 'room' });
        const door = f.data.anchors.get('house')!;
        f.data.colliders = [{ kind: 'rect', x: door.x - 2, y: door.y + 16 + 4, w: 4, h: 4 }];
        expect(f.allowed()).toBe(false);
        Object.assign(f.scene, { arrivedFrom: 'hub' });
        expect(f.allowed()).toBe(true);
    });

    it('keeps camps and the room on the base policy, however broken the mount', () => {
        const camp = admission({ terrain: 'forest', painting: null });
        camp.data.colliders = [{ kind: 'rect', x: 0, y: 0, w: 480, h: 336 }];
        expect(camp.allowed()).toBe(true);
        const room = admission({ painting: null });
        Object.assign(room.scene, { roomScene: true });
        expect(room.allowed()).toBe(true);
    });
});

describe('the unavailable notice belongs to the visit that opened it', () => {
    function notice(opts: { terrain?: TerrainId; roomScene?: boolean; stale?: boolean } = {}) {
        const closed = new Subject<undefined>();
        const ref = { closed, close: vi.fn(() => { closed.next(undefined); closed.complete(); }) };
        const open = vi.fn(() => ref);
        const transitionToKey = vi.fn();
        const scene = Object.create(PlotScene.prototype) as PlotScene;
        Object.assign(scene, {
            terrain: terrainFor(opts.terrain ?? 'safari'),
            roomScene: opts.roomScene ?? false,
            dialogService: { open },
            trans: { instant: (key: string) => key },
            transitionToKey,
            stagingGeneration: 0,
            visits: { operation: () => 0 },
            sheetLoader: { initFromCache: vi.fn() },
            cache: { json: { get: () => undefined } },
        });
        let current = !opts.stale;
        const pending: Promise<void> = Reflect.get(PlotScene.prototype, 'onDistrictUnavailable').call(scene, () => current);
        return { scene, ref, open, transitionToKey, pending, retire: () => { current = false; } };
    }

    it('says so, and sends a still-current visit back to the square', async () => {
        const f = notice();
        expect(f.open).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
            data: { lines: ['story.home.terrain.unavailable'] },
            disableClose: true,
        }));
        expect(f.transitionToKey).not.toHaveBeenCalled();
        f.ref.close();
        await f.pending;
        expect(f.transitionToKey).toHaveBeenCalledExactlyOnceWith(Scenes.HubWorld, { from: 'plot' });
    });

    it('is closed by the next visit’s reset, which it cannot then move', async () => {
        const f = notice();
        f.retire();
        Reflect.get(PlotScene.prototype, 'resetVisitState').call(f.scene);
        await f.pending;
        expect(f.ref.close).toHaveBeenCalledOnce();
        expect(f.transitionToKey).not.toHaveBeenCalled();
        expect(Reflect.get(f.scene, 'unavailableNotice')).toBeUndefined();
    });

    it('is closed by shutdown, which cannot then send anything to the square', async () => {
        const f = notice();
        f.retire();
        // Only the notice matters here; the rest of the plot's teardown has
        // nothing to tear down on this bare scene and is allowed to throw.
        try {
            Reflect.get(PlotScene.prototype, 'onShutdown').call(f.scene);
        } catch { /* see above */ }
        await f.pending;
        expect(f.ref.close).toHaveBeenCalledOnce();
        expect(f.transitionToKey).not.toHaveBeenCalled();
    });

    it('a late close from a retired visit moves nobody', async () => {
        const f = notice();
        f.retire();
        f.ref.close();
        await f.pending;
        expect(f.transitionToKey).not.toHaveBeenCalled();
    });

    it('opens nothing for a camp, the room, or a visit already gone', async () => {
        for (const opts of [{ terrain: 'forest' as const }, { roomScene: true }, { stale: true }]) {
            const f = notice(opts);
            await f.pending;
            expect(f.open).not.toHaveBeenCalled();
            expect(f.transitionToKey).not.toHaveBeenCalled();
        }
    });
});
