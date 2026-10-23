import { describe, expect, it, vi } from 'vitest';
import { squareV4ContractJson } from '../../../../testing/square-v4-contract.fixture';
import { SQUARE_POIS, SQUARE_TOWNSFOLK } from './square-pois';
import { SQUARE_LAYOUT, gateTriggerHolds, pickSquareLayout, squareV4Layout } from './square-layout';
import { parseSquareV4Contract } from './square-v4-contract';
import type { SquareV4Contract } from './square-v4-contract';
import {
    SQUARE_V4_CACHE_KEY,
    SQUARE_V4_MAP_KEY,
    V4_GATE_MIN_W,
    v4GateTrigger,
    v4ReturnSpawn,
    v4Spawn,
    v4StageGate,
    v4TiledMap,
} from './square-v4-layout';

/**
 * Square v4 stood up from its art contract (owner 2026-10-22): nothing about
 * its geometry is hand-copied into the app, so these pin the RULES that turn
 * a contract into a square, on the r4 export's own numbers.
 */

function contract(edit?: (raw: Record<string, unknown>) => void): SquareV4Contract {
    const raw = squareV4ContractJson();
    edit?.(raw);
    const parsed = parseSquareV4Contract(raw).contract;
    if (!parsed) throw new Error('fixture contract did not parse');
    return parsed;
}

const url = (path: string) => `http://art.test/${path}`;

describe('the square a contract builds', () => {
    const layout = squareV4Layout(contract(), url);

    it('is v4, paints from the contract\'s folder, and reads its map from the contract', () => {
        expect(layout.id).toBe('v4');
        expect(layout.descriptor.image).toBe('http://art.test/base.png');
        expect(layout.descriptor.imageAbove).toBe('http://art.test/above.png');
        expect(layout.descriptor.mapJson).toBe(SQUARE_V4_MAP_KEY);
        expect(layout.descriptor.cacheKey).toBe(SQUARE_V4_CACHE_KEY);
        expect(layout.paintedRiver).toBe(false);
        expect(layout.decor).toBe(false);
        expect(layout.v4?.contract).toEqual(contract());
    });

    it('every station stands where the contract says — the TM keepers on their desk (owner 2026-10-22)', () => {
        const at = Object.fromEntries(layout.stations.map(station => [station.key, { x: station.x, y: station.y }]));
        expect(at['tmshop']).toEqual({ x: 299, y: 237 });
        expect(at['shop']).toEqual({ x: 283, y: 237 });
        expect(layout.stations.map(station => station.key)).toEqual(SQUARE_LAYOUT.stations.map(station => station.key));
        expect(layout.visitorPoint).toEqual({ x: 504, y: 268 });
    });

    it('the roads take the contract\'s mouths, and coming back lands inside them', () => {
        const plot = layout.roads.find(road => road.name === 'plot')!;
        expect(plot.exit.rect).toEqual({ x: 0, y: 292, w: 12, h: 44 });
        expect(plot.returnSpawn).toEqual({ x: 36, y: 314 });
        expect(layout.roads.every(road => !('signpost' in road))).toBe(true);
        expect(v4ReturnSpawn({ x: 484, y: 0, w: 40, h: 16 }, { width: 944, height: 704 })).toEqual({ x: 504, y: 40 });
        expect(v4ReturnSpawn({ x: 484, y: 688, w: 40, h: 16 }, { width: 944, height: 704 })).toEqual({ x: 504, y: 664 });
        expect(v4ReturnSpawn({ x: 920, y: 300, w: 24, h: 40 }, { width: 944, height: 704 })).toEqual({ x: 896, y: 320 });
    });

    it('a fresh entry lands on the crossroads, or on the contract\'s own spawn', () => {
        expect(v4Spawn(contract())).toEqual({ x: 504, y: 309 });
        expect(v4Spawn(contract(raw => (raw['spawn'] = [500, 320])))).toEqual({ x: 500, y: 320 });
    });

    it('points of interest come only if the contract places them; the whole cast always comes (owner 2026-10-23)', () => {
        expect(layout.pois).toEqual([]);
        // Every townsfolk row stands on v4 (square-roster.spec.ts pins where).
        expect(layout.townsfolk(SQUARE_TOWNSFOLK).map(row => row.id)).toEqual(SQUARE_TOWNSFOLK.map(row => row.id));
        const [poi] = SQUARE_POIS;
        const placed = squareV4Layout(contract(raw => ((raw['stations'] as Record<string, unknown>)[poi.id] = { x: 100, y: 100 })), url);
        expect(placed.pois).toEqual([{ ...poi, x: 100, y: 100 }]);
    });

    it('the presence field maps every station exactly, both ways', () => {
        const shippedAt = Object.fromEntries(SQUARE_LAYOUT.stations.map(station => [station.key, station]));
        for (const station of layout.stations) {
            const wire = shippedAt[station.key];
            const here = layout.presence.fromWire({ x: wire.x, y: wire.y });
            expect(here.x, station.key).toBeCloseTo(station.x, 6);
            expect(here.y, station.key).toBeCloseTo(station.y, 6);
            const back = layout.presence.toWire({ x: station.x, y: station.y });
            expect(back.x, station.key).toBeCloseTo(wire.x, 6);
            expect(back.y, station.key).toBeCloseTo(wire.y, 6);
        }
    });

    it('the act-1 stage stands inside the gate', () => {
        expect(v4StageGate(contract())).toEqual({ x: 872, y: 196 });
    });
});

describe('the gate opens between its posts (owner 2026-10-22: "move the gate hitbox right")', () => {
    it('the r4 strip starts 12 px short of the posts; the trigger starts at them and runs to the edge', () => {
        const trigger = v4GateTrigger(contract());
        expect(trigger).toEqual({ x: 920, y: 276, w: 24, h: 56 });
        expect(squareV4Layout(contract(), url).gateTrigger).toEqual(trigger);
        // A walker a step short of the posts no longer opens it; between them does.
        expect(gateTriggerHolds(trigger, { left: 900, right: 916, top: 300, bottom: 312 })).toBe(false);
        expect(gateTriggerHolds(trigger, { left: 906, right: 922, top: 300, bottom: 312 })).toBe(true);
    });

    it('a strip already east of the posts is left as drawn', () => {
        const strip = [930, 296, 14, 48];
        expect(v4GateTrigger(contract(raw => ((raw['exits'] as Record<string, unknown>)['gate'] = strip)))).toEqual({ x: 930, y: 296, w: 14, h: 48 });
    });

    it('a strip drawn wholly west of the posts still opens, never narrower than the minimum', () => {
        const trigger = v4GateTrigger(contract(raw => ((raw['exits'] as Record<string, unknown>)['gate'] = [880, 296, 20, 48])));
        expect(trigger).toEqual({ x: 900 - V4_GATE_MIN_W, y: 296, w: V4_GATE_MIN_W, h: 48 });
    });
});

describe('the map a district reads', () => {
    it('one image layer and the colliders as obstacles', () => {
        const map = v4TiledMap(contract(), 'http://art.test/base.png') as unknown as {
            width: number; height: number; layers: { type: string; image?: string; objects?: { x: number; y: number; width: number; height: number }[] }[];
        };
        expect({ width: map.width, height: map.height }).toEqual({ width: 59, height: 44 });
        expect(map.layers[0]).toMatchObject({ type: 'imagelayer', image: 'http://art.test/base.png' });
        expect(map.layers[1].objects?.map(o => [o.x, o.y, o.width, o.height])).toEqual([[32, 0, 56, 160], [104, 0, 376, 56], [223, 337, 51, 23]]);
    });
});

describe('pickSquareLayout — v4', () => {
    it('a contract that arrived and loaded: v4', async () => {
        const markAvailability = vi.fn();
        const load = vi.fn(async () => true);
        const layout = await pickSquareLayout({ wanted: 'v4', v4: { contract: async () => contract(), url }, load, markAvailability });
        expect(layout.id).toBe('v4');
        expect(load).toHaveBeenCalledWith(layout);
        expect(markAvailability).toHaveBeenCalledWith(true);
    });

    it('no contract: the shipped square, nothing loaded, and the row learns v4 is missing', async () => {
        const markAvailability = vi.fn();
        const load = vi.fn(async () => true);
        await expect(pickSquareLayout({ wanted: 'v4', v4: { contract: async () => null, url }, load, markAvailability })).resolves.toBe(SQUARE_LAYOUT);
        expect(load).not.toHaveBeenCalled();
        expect(markAvailability).toHaveBeenCalledWith(false);
    });

    it('a contract whose paintings 404: the shipped square', async () => {
        const markAvailability = vi.fn();
        const layout = await pickSquareLayout({ wanted: 'v4', v4: { contract: async () => contract(), url }, load: async () => false, markAvailability });
        expect(layout).toBe(SQUARE_LAYOUT);
        expect(markAvailability).toHaveBeenCalledWith(false);
    });
});
