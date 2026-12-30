import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { PlotScene } from './plot.scene';
import { DEFAULT_TERRAIN, terrainFor, type TerrainDef } from '../../../shared/config/terrain-registry';
import { EXTERIOR_ID } from '../../../shared/lib/home-layout/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import { usePacks } from '../../../shared/config/pack-assets';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * 2D-only mode on the plot (owner 2026-12-21, `View2dOnlyService`): a device
 * that cannot draw 3D, or whose 3D failed this session, sees ONE default camp
 * and the plain room. What is drawn changes; the save does not.
 */

function piece(instanceId: string, x: number, y: number): PlacedItem {
    return { instanceId, furnitureId: 'pot', x, y, rot: 0, layer: 'object' };
}

const BENCH = piece('bench', 2, 2);
const BED = piece('bed', 1, 1);

function yard(): RoomLayout {
    return { id: EXTERIOR_ID, w: 9, h: 9, placed: [BENCH] };
}

function cabin(): RoomLayout {
    return { id: 'main', w: 12, h: 8, wallpaper: { tileset: 'wall', variant: 'stripes' }, floor: { tileset: 'floor', variant: 'oak' }, placed: [BED] };
}

function scene(opts: { camp?: boolean; snapshot?: { terrain: string; rooms: RoomLayout[] } | null } = {}) {
    const plot = Object.assign(Object.create(PlotScene.prototype) as PlotScene, {
        view2d: { camp: () => opts.camp ?? false },
        visits: { snapshot: () => opts.snapshot ?? null, readOnly: () => !!opts.snapshot },
        editor: { rooms: () => [yard(), cabin()], room: () => cabin() },
        terrains: { def: () => terrainFor('cliff') },
        visitedRoomId: () => 'main',
    });
    const call = <T>(name: string, ...args: unknown[]): T => Reflect.get(PlotScene.prototype, name).call(plot, ...args) as T;
    return { call };
}

describe('PlotScene in 2D-only mode (owner 2026-12-21)', () => {
    it('draws the player\'s own camp and pieces while the camp is not 2D-only', () => {
        const { call } = scene();
        expect(call<TerrainDef>('viewTerrain').id).toBe('cliff');
        expect(call<RoomLayout>('yardRoom').placed).toEqual([BENCH]);
    });

    it('stands every camp on the one default camp, with none of the yard\'s pieces; the save keeps them', () => {
        const { call } = scene({ camp: true });
        expect(call<TerrainDef>('viewTerrain').id).toBe(DEFAULT_TERRAIN);
        const shown = call<RoomLayout>('yardRoom');
        expect(shown.placed).toEqual([]);
        expect({ w: shown.w, h: shown.h }, 'the yard keeps its size').toEqual({ w: 9, h: 9 });
        expect(call<RoomLayout>('savedYardRoom').placed, 'what a write builds on').toEqual([BENCH]);
    });

    it('does the same on a visit: the host\'s camp is the default camp too, with none of its pieces', () => {
        const host = { terrain: 'cavestop', rooms: [yard(), cabin()] };
        expect(scene({ snapshot: host }).call<TerrainDef>('viewTerrain').id, 'out of the mode: the host\'s ground').toBe('cavestop');
        const { call } = scene({ camp: true, snapshot: host });
        expect(call<TerrainDef>('viewTerrain').id).toBe(DEFAULT_TERRAIN);
        expect(call<RoomLayout>('yardRoom').placed).toEqual([]);
        expect(call<RoomLayout>('viewRoom').placed).toEqual([]);
    });

    it('draws the room plain whatever the camp is in: nothing placed, no wallpaper or floor, the same size', () => {
        for (const camp of [false, true]) {
            expect(scene({ camp }).call<RoomLayout>('viewRoom')).toEqual({ id: 'main', w: 12, h: 8, placed: [] });
        }
    });
});

describe('PlotScene in the simple camp a player chose, where the home in 3D is another one (owner 2026-12-29)', () => {
    afterEach(() => usePacks(false));

    function inside(packs = true) {
        usePacks(packs);
        let simple = true;
        let frame = (): void => undefined;
        const plot = Object.assign(Object.create(PlotScene.prototype) as PlotScene, {
            view2d: { camp: () => simple, simple: () => simple, cannotDraw: () => false, choose: vi.fn((to: boolean) => { simple = to; }) },
            visits: { readOnly: () => false },
            roomScene: {},
            camp3dWalk: { to3d: vi.fn() },
            dialogService: { hasOpenDialogs: vi.fn(() => false) },
            crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
            isUiCaptured: () => false,
            onFrame: (_: string, each: () => void) => { frame = each; },
            leaveInterior: vi.fn(async () => undefined),
        });
        const call = <T>(name: string, ...args: unknown[]): T => Reflect.get(PlotScene.prototype, name).call(plot, ...args) as T;
        call('watchSimpleRoom');
        return { plot: plot as unknown as Record<'camp3dWalk' | 'view2d' | 'dialogService', Record<string, Mock<(to?: boolean) => unknown>>> & { leaveInterior: Mock }, call, frame: () => frame() };
    }

    it('lets the player out onto their camp once 3D is chosen again in there, when Settings has closed, and once', () => {
        const { plot, call, frame } = inside();
        frame();
        expect(plot.leaveInterior).not.toHaveBeenCalled();
        call('try3dView');
        expect(plot.view2d['choose']).toHaveBeenCalledWith(false);
        expect(plot.camp3dWalk['to3d']).not.toHaveBeenCalled();
        plot.dialogService['hasOpenDialogs'].mockReturnValue(true);
        frame();
        expect(plot.leaveInterior).not.toHaveBeenCalled();
        plot.dialogService['hasOpenDialogs'].mockReturnValue(false);
        frame();
        frame();
        expect(plot.leaveInterior).toHaveBeenCalledOnce();
    });

    it('stays in the plain room where there are no packs: it is the only room there is', () => {
        const { plot, call, frame } = inside(false);
        call('try3dView');
        expect(plot.view2d['choose']).toHaveBeenCalledWith(false);
        frame();
        expect(plot.leaveInterior).not.toHaveBeenCalled();
    });
});
