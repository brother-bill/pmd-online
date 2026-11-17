import { describe, expect, it, vi } from 'vitest';
import { squareV5ContractJson } from '../../../../../testing/square-v5-contract.fixture';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DISTRICT_DEPTHS, monDepth } from '../../../../core/scenes/district-kit/district-plumbing';
import { SQUARE_TOWNSFOLK } from './square-pois';
import { SQUARE_LAYOUT, pickSquareLayout, squareV4Layout, squareV5Layout } from './square-layout';
import { parseSquareV5Contract } from './square-v5-contract';
import type { SquareV5Contract } from './square-v5-contract';
import {
    SQUARE_V5_CACHE_KEY,
    SQUARE_V5_COUNTER_FRONTS,
    SQUARE_V5_LIGHT_MAP_DEPTH,
    SQUARE_V5_MAP_KEY,
    v5Colliders,
    v5LampLights,
    v5ObjectDepth,
    v5PlantDepth,
    v5WindowDepth,
    v5WindowLights,
    v5WindowOwner,
} from './square-v5-layout';

/**
 * Square v5 from its contract (owner 2026-10-23): depth by foot row instead
 * of v4's flat above layer, the light map's lighting profile, windows on
 * their buildings, and the shipped square's whole cast.
 */

function contract(edit?: (raw: Record<string, unknown>) => void): SquareV5Contract {
    const raw = squareV5ContractJson();
    edit?.(raw);
    const parsed = parseSquareV5Contract(raw).contract;
    if (!parsed) throw new Error('fixture contract did not parse');
    return parsed;
}

const url = (path: string) => `http://art.test/${path}`;

describe('the v5 square', () => {
    const layout = squareV5Layout(contract(), url);

    it('is v5: its own cache and map keys, no above layer, and a light-mapped night', () => {
        expect(layout.id).toBe('v5');
        expect(layout.descriptor.image).toBe('http://art.test/base.png');
        expect(layout.descriptor.imageAbove).toBeUndefined();
        expect(layout.descriptor.cacheKey).toBe(SQUARE_V5_CACHE_KEY);
        expect(layout.descriptor.mapJson).toBe(SQUARE_V5_MAP_KEY);
        expect(layout.descriptor.lighting).toEqual({ lightMap: true });
        expect(layout.v5?.contract).toBe(layout.v4?.contract);
        expect(layout.stations.map(s => s.key)).toEqual(SQUARE_LAYOUT.stations.map(s => s.key));
    });

    it('Kangaskhan at the storage mouth draws IN FRONT of the storage building (owner 2026-10-23)', () => {
        const storage = contract().objects.find(object => object.id === 'storage-body')!;
        const counter = contract().objects.find(object => object.id === 'storage-counter')!;
        const keeper = layout.stations.find(station => station.key === 'storage')!;
        // A keeper's sprite stands at its station; the scene sorts it by feet.
        expect(monDepth({ y: keeper.y })).toBeGreaterThan(v5ObjectDepth(storage));
        // …and the counter in front of the keeper is in front of them (the art's call).
        expect(v5ObjectDepth(counter)).toBeGreaterThan(monDepth({ y: keeper.y }));
        // A walker behind the storage (feet above its foot row) draws behind it.
        expect(monDepth({ y: storage.footY - 40 })).toBeLessThan(v5ObjectDepth(storage));
        // v4 drew one flat layer over everybody: that is what put Kangaskhan behind.
        expect(squareV4Layout(contract(raw => (raw['layers'] = { base: 'base.png', above: 'above.png' })), url).descriptor.imageAbove)
            .toBe('http://art.test/above.png');
        expect(monDepth({ y: keeper.y })).toBeLessThan(DISTRICT_DEPTHS.above);
    });

    it("Sudowoodo stands between his stall's back and its counter: 2 px from the counter's row is enough", () => {
        const back = contract().objects.find(object => object.id === 'stall-back')!;
        const counter = contract().objects.find(object => object.id === 'stall-counter')!;
        const keeper = layout.stations.find(station => station.key === 'wareshop')!;
        expect(keeper).toMatchObject({ x: 856, y: 454 });
        // Feet at 470: over the awning and posts (449), under the counter (472).
        expect(monDepth({ y: keeper.y })).toBeGreaterThan(v5ObjectDepth(back));
        expect(v5ObjectDepth(counter)).toBeGreaterThan(monDepth({ y: keeper.y }));
    });

    it('objects sort against walkers by the pixel: feet on the row or below in front, a pixel above behind', () => {
        const object = { footY: 300 };
        expect(monDepth({ y: 300 - 16 })).toBeGreaterThan(v5ObjectDepth(object));
        expect(monDepth({ y: 301 - 16 })).toBeGreaterThan(v5ObjectDepth(object));
        expect(monDepth({ y: 299 - 16 })).toBeLessThan(v5ObjectDepth(object));
    });

    it('objects sort among the walkers, and the light map covers them all, under the world UI', () => {
        for (const object of contract().objects) {
            expect(v5ObjectDepth(object)).toBeGreaterThan(DISTRICT_DEPTHS.actor);
            expect(v5ObjectDepth(object)).toBeLessThan(SQUARE_V5_LIGHT_MAP_DEPTH);
        }
        expect(SQUARE_V5_LIGHT_MAP_DEPTH).toBeGreaterThan(DISTRICT_DEPTHS.above);
        expect(SQUARE_V5_LIGHT_MAP_DEPTH).toBeLessThan(DISTRICT_DEPTHS.stationLabel);
    });

    it('a window draws a hair over its own building: under whoever stands in front', () => {
        const c = contract();
        const [window] = c.windows;
        const owner = v5WindowOwner(window, c.objects);
        expect(owner?.id).toBe('storage-body');
        expect(v5WindowDepth(window, owner)).toBeGreaterThan(v5ObjectDepth(owner!));
        expect(v5WindowDepth(window, owner)).toBeLessThan(monDepth({ y: 484 }));
        // A window that carries its own row sorts on it.
        const house = c.windows[1];
        expect(v5WindowDepth(house, null)).toBeGreaterThan(v5ObjectDepth({ footY: 256 }));
        expect(v5WindowDepth(house, null)).toBeLessThan(v5ObjectDepth({ footY: 257 }));
        // Unnamed building: the front-most object whose sheet holds it.
        const orphan = { ...window, building: 'somewhere' };
        expect(v5WindowOwner(orphan, c.objects)).toBeNull();
        expect(v5WindowOwner(orphan, c.objects, new Map([['storage-body', { width: 120, height: 110 }]]))?.id).toBe('storage-body');
    });

    it('lamps and windows become lights at their levels, with their own reach and colour', () => {
        const c = contract();
        expect(v5LampLights(c, [1, 0.5])).toEqual([
            { id: 'w-bridge-n', x: 105.5, y: 254, radius: 56, baseRadius: 56, colour: 0xffd27f, level: 1, strength: BALANCE.lightMap.lampStrength },
            { id: 'gate-n', x: 929.5, y: 254, radius: 56, baseRadius: 56, colour: 0xffd27f, level: 0.5, strength: BALANCE.lightMap.lampStrength },
        ]);
        // A lamp's reach breathes its pool around the contract's radius, which the stamp is baked at.
        expect(v5LampLights(c, [1, 1], [1.03, 0.8]).map(light => [light.radius, light.baseRadius])).toEqual([[56 * 1.03, 56], [56 * 0.8, 56]]);
        expect(v5WindowLights(c, [])[0]).toMatchObject({ id: 'storage-body-mouth', x: 328, y: 456, radius: 32, colour: 0xf8b860, level: 0 });
    });

    it('a plant sorts on its footY (else its base), after an object on its row, before a walker on it', () => {
        const [bloom, bush] = contract().plants;
        expect(v5PlantDepth(bloom)).toBeGreaterThan(v5ObjectDepth({ footY: 419 }));
        expect(v5PlantDepth(bloom)).toBeLessThan(monDepth({ y: 419 - 16 }));
        expect(v5PlantDepth(bush)).toBeCloseTo(v5ObjectDepth({ footY: 112 + 24 }), 3);
    });

    it('the whole cast stands on v5, the shiny Psyduck among them', () => {
        const rows = layout.townsfolk(SQUARE_TOWNSFOLK);
        expect(rows).toHaveLength(SQUARE_TOWNSFOLK.length);
        const shiny = rows.find(row => row.id === 'cultivator-student-shiny');
        expect(shiny?.response.kind === 'talk' && shiny.response.sets[0].sprite?.variant).toEqual({ shiny: true, variantId: '0000/0001' });
    });

    it('the art\'s own ambient spot wins over the carried-over one', () => {
        const placed = squareV5Layout(contract(raw => (raw['ambient'] = [{ id: 'lotad', x: 700, y: 600, facing: 'up' }])), url);
        expect(placed.townsfolk(SQUARE_TOWNSFOLK).find(row => row.id === 'lotad')).toMatchObject({ x: 700, y: 600, facing: 'up' });
    });
});

describe('pickSquareLayout and v5', () => {
    it('stands v5 when its contract and art arrive', async () => {
        const markAvailability = vi.fn();
        const picked = await pickSquareLayout({
            wanted: true,
            v5: { contract: async () => contract(), url },
            load: async () => true,
            markAvailability,
        });
        expect(picked.id).toBe('v5');
        expect(markAvailability).toHaveBeenCalledWith(true);
    });

    it('falls back to the shipped square with no contract, and says so', async () => {
        const markAvailability = vi.fn();
        const load = vi.fn(async () => true);
        const picked = await pickSquareLayout({ wanted: true, v5: { contract: async () => null, url }, load, markAvailability });
        expect(picked).toBe(SQUARE_LAYOUT);
        expect(load).not.toHaveBeenCalled();
        expect(markAvailability).toHaveBeenCalledWith(false);
    });
});

describe('v5Colliders: the counter fronts the contract misses', () => {
    const storage = { id: 'storage-counter', sheet: 'objects/storage-counter.png', x: 291, y: 488, footY: 509 };
    const wall = { x: 280, y: 480, w: 112, h: 16 };

    it("adds a counter's front under the contract's own colliders while the counter is where it was measured", () => {
        expect(v5Colliders({ colliders: [wall], objects: [storage] })).toEqual([wall, { x: 292, y: 496, w: 72, h: 13 }]);
    });

    it('drops it when a re-export moves the counter, or leaves it out', () => {
        expect(v5Colliders({ colliders: [wall], objects: [{ ...storage, y: 492, footY: 513 }] })).toEqual([wall]);
        expect(v5Colliders({ colliders: [wall], objects: [] })).toEqual([wall]);
    });

    it("each front runs from the contract's collider bottom to its counter's footY", () => {
        for (const { object, front } of SQUARE_V5_COUNTER_FRONTS) {
            expect(front.y + front.h, object.id).toBe(object.footY);
            expect(front.x, object.id).toBeGreaterThanOrEqual(object.x);
        }
    });
});
