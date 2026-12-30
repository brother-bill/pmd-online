import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { terrainObstacles } from '../../../../testing/home-zone-maps';
import type { DistrictMapData } from '../../../core/scenes/district-kit/district-map';
import { usePacks, useYardPieces } from '../../../shared/config/pack-assets';
import { HOUSES } from '../../../shared/config/home/house-registry';
import { terrainFor, type CampId } from '../../../shared/config/terrain-registry';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { WARES_STALLS } from '../config/wares-stall';
import type { CampSpots } from '../lib/camp-spots';
import type { YardBox, YardMoves, YardNeeds } from '../view-3d/rooms/pack-yard-plot';
import { PlotScene } from './plot.scene';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/** A camp's real map, as the scene reads it. */
function mapOf(id: CampId): DistrictMapData {
    const fixture = terrainObstacles(id);
    const stations = fixture.stations!;
    return {
        widthPx: fixture.mapWidth, heightPx: fixture.mapHeight, stations, colliders: fixture.colliders,
        anchors: new Map(stations.map(({ name, x, y }) => [name, { x, y }])),
        exits: new Map(fixture.exits!.map(({ name, x, y, w, h }) => [name, { x, y, w, h }])),
    } as unknown as DistrictMapData;
}

function plot({ id = 'forest' as CampId, saved = undefined as CampSpots | undefined, visiting = undefined as Omit<CampSpots, 'camp'> | undefined, flat = false } = {}) {
    let spots = saved;
    const map = mapOf(id);
    const keepSpots = vi.fn((next: CampSpots | undefined) => { spots = next; });
    const restartVisit = vi.fn();
    const state = {
        roomScene: false, stagingSettled: true, restaging: false, departing: false, handingOff: false, dialogBusy: false, visitBusy: false, interiorOpen: false,
        terrain: terrainFor(id), map, spawnPoint: map.anchors.get('spawn'), spotsUnchecked: true,
        view2d: { camp: () => flat, room: () => flat },
        visits: { visit: () => (visiting ? { terrain: id } : null), snapshot: () => (visiting ? { terrain: id, tier: 1, rooms: [], spots: visiting } : null), readOnly: () => !!visiting },
        packHomes: { home: () => ({ spots }), read: vi.fn(async () => undefined), keepSpots },
        editor: { rooms: () => [], tier: () => 1 },
        sheetLoader: { exists: () => true },
        crashReports: { reportRejection: () => () => undefined },
        scene: { isActive: () => true },
        dialogService: { hasOpenDialogs: () => false },
        player: { sprite: { x: 200, y: 300 }, inputLocked: false, direction: 'left', heading: 90 },
        camp3dWalk: { framing: () => null, leavePlot: vi.fn(async () => undefined) },
        isUiCaptured: () => false, destroyGhosts: vi.fn(), restartVisit,
        viewTerrain: () => terrainFor(id), viewStructure: () => HOUSES[0], standingStructure: () => HOUSES[0], homeLevel: () => 4,
    };
    const made = Object.create(PlotScene.prototype) as PlotScene;
    for (const [key, value] of Object.entries(state)) Object.defineProperty(made, key, { value, writable: true, configurable: true });
    const call = <T>(name: string, ...args: unknown[]): T => Reflect.get(PlotScene.prototype, name).call(made, ...args) as T;
    call('onMapRead', map);
    const at = () => Reflect.get(made, 'anchors') as Record<'door' | 'wares', { x: number; y: number }>;
    return { made, call, at, map, keepSpots, restartVisit, home: map.anchors.get('house')!, save: (next: CampSpots | undefined) => { spots = next; } };
}

describe('a house and a shop that were moved, on the plot (owner 2026-12-25)', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        usePacks();
        useYardPieces();
    });
    afterEach(() => {
        usePacks(false);
        useYardPieces(false);
    });

    it('stand in their own places while the yard cannot be decorated', async () => {
        useYardPieces(false);
        const scene = plot({ saved: { camp: 'forest', house: { x: 2, y: 2 } } });
        await scene.call('standSpots');
        expect(scene.at().door).toEqual({ x: scene.home.x, y: scene.home.y });
    });

    it('stand where they were moved, the yard round its own middle', async () => {
        const scene = plot({ saved: { camp: 'forest', house: { x: 2, y: 2 } } });
        const middle = { ...(Reflect.get(scene.made, 'yardOrigin') as object) };
        await scene.call('standSpots');
        expect(scene.at().door).toEqual({ x: scene.home.x + 2 * CELL_PX, y: scene.home.y + 2 * CELL_PX });
        expect(scene.at().wares).toEqual(WARES_STALLS.forest);
        scene.call('onMapRead', scene.map);
        expect(Reflect.get(scene.made, 'yardOrigin')).toEqual(middle);
    });

    it('stand in their own places where they would lock the player out, and in the 2D camp', async () => {
        for (const scene of [plot({ saved: { camp: 'forest', house: { x: 30, y: 0 } } }), plot({ saved: { camp: 'forest', house: { x: 2, y: 2 } }, flat: true })]) {
            await scene.call('standSpots');
            expect(scene.at().door).toEqual({ x: scene.home.x, y: scene.home.y });
        }
    });

    it('stand for a visitor where their host has them, and not where the visitor has their own', async () => {
        const scene = plot({ saved: { camp: 'forest', house: { x: 3, y: 3 } }, visiting: { house: { x: 2, y: 2 } } });
        await scene.call('standSpots');
        expect(scene.at().door).toEqual({ x: scene.home.x + 2 * CELL_PX, y: scene.home.y + 2 * CELL_PX });
    });

    it('stand between two cells too, in the same place for their owner and for a visitor', async () => {
        const house = { x: 2.3, y: 1.75 };
        const own = plot({ saved: { camp: 'forest', house } });
        // A host's copy may say more than the hundredth that is kept.
        const visited = plot({ visiting: { house: { x: 2.3004, y: 1.7496 } } });
        for (const scene of [own, visited]) {
            await scene.call('standSpots');
            expect(scene.at().door).toEqual({ x: scene.home.x + 2.3 * CELL_PX, y: scene.home.y + 1.75 * CELL_PX });
            // The walls, and the step in front of the door, are the check's own.
            const { bodies: [body], ways: [step] } = scene.call<YardNeeds>('groundOf', { house, shop: { x: 0, y: 0 } });
            const { bodies: [was], ways: [before] } = scene.call<YardNeeds>('groundOf', { house: { x: 0, y: 0 }, shop: { x: 0, y: 0 } });
            for (const [now, then] of [[body, was], [step, before]]) {
                expect(now.minX - then.minX).toBeCloseTo(2.3);
                expect(now.minZ - then.minZ).toBeCloseTo(1.75);
            }
        }
    });

    it('a save that cannot be read leaves them in their own places', async () => {
        const scene = plot();
        (Reflect.get(scene.made, 'packHomes') as { read: ReturnType<typeof vi.fn> }).read.mockRejectedValue(new Error('closed'));
        await scene.call('standSpots');
        expect(scene.at().door).toEqual({ x: scene.home.x, y: scene.home.y });
    });

    it('stages the camp again once the player is free, with the walker where they were, and only when something moved', async () => {
        const scene = plot();
        await scene.call('standSpots');
        scene.call('followSpots');
        expect(scene.restartVisit).not.toHaveBeenCalled();
        scene.save({ camp: 'forest', house: { x: 2, y: 2 } });
        Object.assign(scene.made, { spotsUnchecked: true, dialogBusy: true });
        scene.call('followSpots');
        expect(scene.restartVisit).not.toHaveBeenCalled();
        expect(Reflect.get(scene.made, 'spotsUnchecked')).toBe(true);
        Object.assign(scene.made, { dialogBusy: false });
        scene.call('followSpots');
        expect(scene.restartVisit).toHaveBeenCalledExactlyOnceWith({ from: 'room', back: { x: 200, y: 300, facing: 'left', heading: 90, camera: null } });
    });

    it('gives the yard editor both, keeps what it sets down, and lets the house overlap a garden bed, never swallow it or stand it before the door', async () => {
        const scene = plot();
        await scene.call('standSpots');
        const moves = scene.call<YardMoves>('yardMoves', () => []);
        const here = { x: 0, y: 0 };
        expect(moves.now()).toEqual({ house: here, shop: here });
        const to = { house: { x: 2, y: 2 }, shop: here };
        expect(moves.trouble(to)).toBeNull();
        moves.keep(to);
        expect(scene.keepSpots).toHaveBeenCalledWith({ camp: 'forest', house: { x: 2, y: 2 } });
        expect(moves.now()).toEqual(to);
        // Its own ground, in meters from the yard's middle: the step in front of the door is below it.
        const step = moves.needs(to).ways.find(box => Math.abs(box.minZ - 2) < 1 && box.maxX - box.minX <= 1.01);
        expect(step).toBeDefined();
        const [body] = moves.needs(to).bodies;
        const bed = (box: YardBox): string | null => scene.call<YardMoves>('yardMoves', () => [box]).trouble(to);
        const deep = { minZ: body.minZ + 0.2, maxZ: body.minZ + 1.2 };
        expect(bed({ ...deep, minX: body.maxX - 0.4, maxX: body.maxX + 0.6 })).toBeNull();
        expect(bed({ ...deep, minX: body.maxX - 0.8, maxX: body.maxX + 0.2 })).toBe('blocked');
        expect(bed(step!)).toBe('blocked');
    });
});
