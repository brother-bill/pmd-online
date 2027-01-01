import { describe, expect, it, vi } from 'vitest';
import { HUB_AMBIENT_PROPS } from '../../../../core/scenes/hub-props/hub-ambient-props';
import { SQUARE_POIS, SQUARE_TOWNSFOLK } from './square-pois';
import {
    HUB_DESCRIPTOR,
    ROAD_REARM_DISTANCE,
    SQUARE_RIVER,
    SQUARE_ROADS,
    SQUARE_STATIONS,
    VISITOR_POINT,
} from './square-stations';
import {
    SQUARE_HILL_POINT,
    SQUARE_LAYOUT,
    gateTriggerHolds,
    pickSquareLayout,
} from './square-layout';
import { IDENTITY_PRESENCE } from './square-presence';
import { parseSquareV5Contract } from './square-v5-contract';
import { v5Colliders, v5Stations } from './square-v5-layout';
import { squareV5ContractJson } from '../../../../../testing/square-v5-contract.fixture';
/**
 * Which square a visit stands in (owner 2026-10-20; v5 for every player
 * 2026-10-23).
 *
 * Square v5 is built from its contract (`square-v5-layout.spec.ts` and
 * `square-v4-layout.spec.ts` hold its geometry and presence). The shipped
 * square is its authored tables, untouched: the fallback an entry lands on
 * when v5 does not arrive, and the wire's coordinate space. This file holds
 * the shipped square, the gate's touch test and the choice between the two.
 */

const CONTRACT = parseSquareV5Contract(squareV5ContractJson()).contract!;
const url = (path: string) => `https://cdn.test/feature/hub-world/square-v5/${path}`;

describe('the shipped square is the authored tables, untouched', () => {
    it('every field is the table itself', () => {
        expect(SQUARE_LAYOUT.id).toBe('shipped');
        expect(SQUARE_LAYOUT.descriptor).toBe(HUB_DESCRIPTOR);
        expect(SQUARE_LAYOUT.stations).toBe(SQUARE_STATIONS);
        expect(SQUARE_LAYOUT.roads).toBe(SQUARE_ROADS);
        expect(SQUARE_LAYOUT.river).toBe(SQUARE_RIVER);
        expect(SQUARE_LAYOUT.pois).toBe(SQUARE_POIS);
        expect(SQUARE_LAYOUT.ambientProps).toBe(HUB_AMBIENT_PROPS);
        expect(SQUARE_LAYOUT.visitorPoint).toBe(VISITOR_POINT);
        expect(SQUARE_LAYOUT.hillPoint).toBe(SQUARE_HILL_POINT);
        expect(SQUARE_LAYOUT.roadRearmDistance).toBe(ROAD_REARM_DISTANCE);
        expect(SQUARE_LAYOUT.townsfolk(SQUARE_TOWNSFOLK)).toBe(SQUARE_TOWNSFOLK);
        expect(SQUARE_LAYOUT.presence).toBe(IDENTITY_PRESENCE);
    });

    it('keeps its gate a station and its board a prop', () => {
        expect(SQUARE_LAYOUT.gateTrigger).toBeUndefined();
        expect(SQUARE_LAYOUT.stageGate).toBeUndefined();
        expect(SQUARE_LAYOUT.boardPainted).toBe(false);
        // Its signposts keep the dark board's gold-and-white text.
        for (const road of SQUARE_ROADS) expect(road.signpost?.face).toBeUndefined();
    });
});

describe('gateTriggerHolds: a body against the strip, the way an exit overlaps', () => {
    const rect = { x: 944, y: 320, w: 16, h: 48 };
    const body = (left: number, top: number) => ({ left, top, right: left + 16, bottom: top + 16 });

    it('holds when the body overlaps or touches, not when it is a pixel short', () => {
        expect(gateTriggerHolds(rect, body(930, 330))).toBe(true);
        expect(gateTriggerHolds(rect, body(928, 330))).toBe(true);
        expect(gateTriggerHolds(rect, body(927, 330))).toBe(false);
        expect(gateTriggerHolds(rect, body(940, 300))).toBe(false);
        expect(gateTriggerHolds(rect, body(940, 368))).toBe(true);
        expect(gateTriggerHolds(rect, body(940, 369))).toBe(false);
    });
});

describe('the shipped square on the wire', () => {
    it('sends and draws the wire as it is', () => {
        const point = { x: 506, y: 268 };
        expect(SQUARE_LAYOUT.presence.toWire(point)).toEqual(point);
        expect(SQUARE_LAYOUT.presence.fromWire(point)).toEqual(point);
    });
});

describe('pickSquareLayout: v5 for everyone, the shipped square as the fallback', () => {
    const v5 = (contract: typeof CONTRACT | null = CONTRACT) => ({ contract: vi.fn(async () => contract), url });

    it('not wanted (v5 known missing this session): the shipped square, and nothing is fetched', async () => {
        const load = vi.fn(async () => 'arrived' as const);
        const markAvailability = vi.fn();
        const source = v5();
        await expect(pickSquareLayout({ wanted: false, v5: source, load, markAvailability, reportUnanswered: vi.fn() })).resolves.toBe(SQUARE_LAYOUT);
        expect(source.contract).not.toHaveBeenCalled();
        expect(load).not.toHaveBeenCalled();
        expect(markAvailability).not.toHaveBeenCalled();
    });

    it('wanted, the contract read and its painting arrived: v5, on the contract\'s points', async () => {
        const load = vi.fn(async () => 'arrived' as const);
        const markAvailability = vi.fn();
        const layout = await pickSquareLayout({ wanted: true, v5: v5(), load, markAvailability, reportUnanswered: vi.fn() });
        expect(layout.id).toBe('v5');
        // The contract's own, with the counter fronts it misses (`v5Colliders`)
        // and the Kecleon brothers' pixel (`v5Stations`).
        expect(layout.v5?.contract).toEqual({ ...CONTRACT, colliders: v5Colliders(CONTRACT), stations: v5Stations(CONTRACT) });
        expect(layout.descriptor.image).toBe(url('base.png'));
        // The contract still carries Sudowoodo's point; his stall moved to the base (`SQUARE_V5_RETIRED`).
        expect(layout.stations.map(station => station.key)).not.toContain('wareshop');
        expect(load).toHaveBeenCalledWith(layout);
        expect(markAvailability).toHaveBeenCalledWith(true);
    });

    it('its atlas, when the service has one, rides on the layout before anything loads', async () => {
        const atlas = { image: 'atlas/square-v5-atlas-0123abcd.png', frames: { 'objects/storage-body.png': { frame: { x: 2, y: 2, w: 4, h: 4 } } } };
        const load = vi.fn(async (layout: { v5?: { atlas: unknown } }) => (layout.v5?.atlas === atlas ? 'arrived' as const : 'missing' as const));
        const layout = await pickSquareLayout({ wanted: true, v5: { ...v5(), atlas: async () => atlas }, load, markAvailability: vi.fn(), reportUnanswered: vi.fn() });
        expect(layout.v5?.atlas).toBe(atlas);
        expect(await pickSquareLayout({ wanted: true, v5: v5(), load: async () => 'arrived' as const, markAvailability: vi.fn(), reportUnanswered: vi.fn() })).toMatchObject({ v5: { atlas: null } });
    });

    it('wanted, but no contract: the shipped square, nothing loaded, and the session learns it', async () => {
        const load = vi.fn(async () => 'arrived' as const);
        const markAvailability = vi.fn();
        await expect(pickSquareLayout({ wanted: true, v5: v5(null), load, markAvailability, reportUnanswered: vi.fn() })).resolves.toBe(SQUARE_LAYOUT);
        expect(load).not.toHaveBeenCalled();
        expect(markAvailability).toHaveBeenCalledWith(false);
    });

    it('wanted, but its painting 404ed: the shipped square, and the session learns it', async () => {
        const markAvailability = vi.fn();
        const layout = await pickSquareLayout({ wanted: true, v5: v5(), load: async () => 'missing' as const, markAvailability, reportUnanswered: vi.fn() });
        expect(layout).toBe(SQUARE_LAYOUT);
        expect(markAvailability).toHaveBeenCalledWith(false);
    });

    it('wanted, but nobody answered for its painting: the shipped square, and nothing is learned about v5', async () => {
        const markAvailability = vi.fn();
        const reportUnanswered = vi.fn();
        const layout = await pickSquareLayout({ wanted: true, v5: v5(), load: async () => 'unanswered' as const, markAvailability, reportUnanswered });
        expect(layout).toBe(SQUARE_LAYOUT);
        expect(markAvailability).not.toHaveBeenCalled();
        expect(reportUnanswered).toHaveBeenCalledOnce();
    });
});
