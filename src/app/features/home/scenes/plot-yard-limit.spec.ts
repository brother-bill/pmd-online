import { describe, expect, it, vi } from 'vitest';
import { PlotScene } from './plot.scene';
import { terrainFor } from '../../../shared/config/terrain-registry';
import { EXTERIOR_ID } from '../../../shared/lib/home-layout/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * A yard bigger than its camp holds, on the plot (#6142).
 *
 * The 19×19 yard is built here (Forest, Snow, Cliff, Canyon and Cave Stop sell it),
 * after a Change of Ground onto the Garden, which holds 15×15. What
 * the scene draws, collides and hands the 3D frame is `yardRoom()`; what it
 * writes back is the save's own room, every piece in it.
 */

function pot(instanceId: string, x: number, y: number): PlacedItem {
    return { instanceId, furnitureId: 'pot', x, y, rot: 0, layer: 'object' };
}

const OUTSIDE = pot('pot-out', 0, 0);
const INSIDE = pot('pot-in', 9, 10);

function grandYard(): RoomLayout {
    return { id: EXTERIOR_ID, w: 19, h: 19, placed: [OUTSIDE, INSIDE] };
}

function scene(options: { snapshot?: { terrain: string; rooms: RoomLayout[] } | null; rooms?: RoomLayout[] } = {}) {
    const applyRooms = vi.fn(async (_rooms: RoomLayout[]) => undefined);
    const plot = Object.assign(Object.create(PlotScene.prototype) as PlotScene, {
        view2d: { camp: () => false, room: () => false },
        visits: { snapshot: () => options.snapshot ?? null, readOnly: () => !!options.snapshot },
        editor: { rooms: () => options.rooms ?? [grandYard()], tier: () => 2, blockedGround: () => new Set<string>(), closedGround: () => new Set<string>(), applyRooms },
        terrains: { def: () => terrainFor('spring') },
        scene: { isActive: () => true },
        garden: { today: async () => '2026-12-13' },
        gardenDay: '2026-12-13',
        refreshYard: vi.fn(async () => undefined),
    });
    const call = <T>(name: string, ...args: unknown[]): T => Reflect.get(PlotScene.prototype, name).call(plot, ...args) as T;
    return { plot, applyRooms, call };
}

describe('the plot on a camp that holds a smaller yard (#6142)', () => {
    it('draws and collides only the pieces inside the camp\'s square; the yard keeps its size', () => {
        const { call } = scene();
        const shown = call<RoomLayout>('yardRoom');
        expect(shown.placed).toEqual([INSIDE]);
        expect({ w: shown.w, h: shown.h }).toEqual({ w: 19, h: 19 });
        expect(call<{ w: number; h: number }>('yardSize')).toEqual({ w: 19, h: 19 });
        // The save's own room still holds both.
        expect(call<RoomLayout>('savedYardRoom').placed).toEqual([OUTSIDE, INSIDE]);
    });

    it('hides them from a visitor too, on the OWNER\'s camp from the snapshot', () => {
        const { call } = scene({ snapshot: { terrain: 'spring', rooms: [grandYard()] }, rooms: [] });
        expect(call<RoomLayout>('yardRoom').placed).toEqual([INSIDE]);
    });

    it('a write made on the plot keeps every hidden piece in the save', async () => {
        const { call, applyRooms } = scene();
        await call<Promise<unknown>>('debugPlantGarden', [{ furnitureId: 'flowers_town_3', count: 1 }]);
        expect(applyRooms).toHaveBeenCalledOnce();
        const written = applyRooms.mock.calls[0][0][0];
        expect(written.placed.slice(0, 2)).toEqual([OUTSIDE, INSIDE]);
    });
});
