import { describe, expect, it, vi } from 'vitest';

import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import { placedSheets } from './placed-art';
import { PlotScene } from './plot.scene';
import { useFurnitureShapes } from '../../../../testing/furniture-shapes';

useFurnitureShapes();

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

/**
 * A piece that comes to stand in the yard has its picture fetched, and is
 * drawn. The 3D view fetches its own art.
 */
const piece = (furnitureId: string, x = 0, rot: PlacedItem['rot'] = 0): PlacedItem => ({ instanceId: `i-${furnitureId}`, furnitureId, x, y: 0, rot, layer: 'object' });
const layout = (id: string, ...placed: PlacedItem[]): RoomLayout => ({ id, w: 8, h: 8, placed });

type Method = (this: unknown, ...args: unknown[]) => unknown;
const method = (name: string) => Reflect.get(PlotScene.prototype, name) as Method;

/** A scene in which only `had` pieces' pictures are here; `fetched` says what was asked for. */
function setup(room: RoomLayout, had: readonly string[] = []) {
    const here = new Set(had);
    const fetched: string[][] = [];
    const drawn: string[][] = [];
    const set = { refresh: vi.fn((next: RoomLayout) => void drawn.push(next.placed.map(item => `${item.furnitureId}:${here.has(item.furnitureId)}`))), destroy: vi.fn() };
    const subject = {
        room,
        stagingGeneration: 1,
        scene: { isActive: () => true },
        yardRoom: () => subject.room,
        yardSet: set,
        loadPlacedArt: async (placed: readonly PlacedItem[]) => {
            const wanted = placed.map(item => item.furnitureId).filter(id => !here.has(id));
            if (wanted.length) fetched.push(wanted);
            wanted.forEach(id => here.add(id));
            return wanted.length > 0;
        },
        loadYardArt: method('loadYardArt'),
    };
    return { subject, fetched, drawn };
}

describe('a piece that comes to stand while the plot is open', () => {
    it('in the yard is fetched, then drawn', async () => {
        const { subject, fetched, drawn } = setup(layout('exterior', piece('bench')), ['bench']);
        subject.room = layout('exterior', piece('bench'), piece('driftwood_table', 3));
        await method('refreshYard').call(subject);
        expect(fetched).toEqual([['driftwood_table']]);
        expect(drawn).toEqual([['bench:true', 'driftwood_table:true']]);
    });

    it('has its turned views with it, so turning it fetches nothing', () => {
        const keys = (rot: PlacedItem['rot']) => [...placedSheets([piece('driftwood_table', 0, rot)]).keys()];
        expect(keys(0).length).toBeGreaterThan(1);
        expect(keys(1)).toEqual(keys(0));
    });
});
