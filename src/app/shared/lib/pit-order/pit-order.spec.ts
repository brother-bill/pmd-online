import { describe, expect, it } from 'vitest';
import { PIT_ORDER_VECTORS, type PitRunOrder } from '@singularity/pmd-contracts';
import { parkedPitOrder, pitOrderKnown, pitOrderToPark, pitRunOrderOf, withPitOrder } from './pit-order';

/** The order a Pit run keeps to its end, as a save row and a party's message name it (doc 106 §5.3). */
const DAY = { pitDay: '2027-01-04', pitRule: 1 };

describe("a Pit run's order", () => {
    it('reads the order of the day, and the main quest\'s as no order at all', () => {
        expect(pitRunOrderOf({ ...DAY, other: 1 } as object)).toEqual(DAY);
        for (const old of [{}, { pitRule: 0 }, { pitDay: DAY.pitDay }, { ...DAY, pitRule: 0 }]) expect(pitRunOrderOf(old)).toEqual({});
    });

    it('refuses an order no run can have', () => {
        for (const bad of [
            { pitRule: 1 }, { pitRule: 1, pitDay: '2027-02-29' }, { pitRule: 1, pitDay: 'today' }, { pitRule: 1, pitDay: 20270104 }, { pitRule: 1, pitDay: null },
            { ...DAY, pitRule: -1 }, { ...DAY, pitRule: 1.5 }, { ...DAY, pitRule: '1' }, { ...DAY, pitRule: null }, { ...DAY, pitRule: 1001 }, { pitDay: 'x' },
        ]) expect(pitRunOrderOf(bad), JSON.stringify(bad)).toBeNull();
    });

    it('keeps a rule newer than this build, which it knows it cannot lay', () => {
        const newer = pitRunOrderOf({ ...DAY, pitRule: 2 })!;
        expect(newer).toEqual({ ...DAY, pitRule: 2 });
        expect(pitOrderKnown(newer)).toBe(false);
        for (const known of [{}, DAY]) expect(pitOrderKnown(known)).toBe(true);
        // The contracts' own examples: whatever names a dungeon can be laid
        for (const { floor, dungeon, ...order } of PIT_ORDER_VECTORS.floors) {
            if (dungeon !== null) expect(pitOrderKnown(order), `${JSON.stringify(order)} floor ${floor}`).toBe(true);
        }
    });

    it('a parked run goes on in its own, and one parked before there was another in the main quest\'s', () => {
        const row = (floorNumber: number, ...pitParty: object[]) => ({ floorNumber, pitParty });
        expect(parkedPitOrder(row(37, DAY, {}))).toEqual(DAY);
        for (const floor of [1, 37]) expect(parkedPitOrder(row(floor, {}, {}))).toEqual({});
        expect(parkedPitOrder(row(37, { pitRule: 1 }))).toEqual({});
        expect(parkedPitOrder({ floorNumber: 37 })).toEqual({});
        // Saved on its way in, before a floor stood: it has no order yet
        expect(parkedPitOrder({ floorNumber: 1 })).toBeNull();
        expect(parkedPitOrder(row(1))).toBeNull();
    });

    it('a parked run\'s own word goes first, with no team to say it on too, and one that does not read is none', () => {
        for (const order of [DAY, {}, { ...DAY, pitRule: 2 }]) {
            const pitOrder = pitOrderToPark(order);
            expect(parkedPitOrder({ floorNumber: 1, pitOrder })).toEqual(order);
            expect(parkedPitOrder({ floorNumber: 37, pitOrder, pitParty: [{ pitDay: '2027-01-01', pitRule: 1 }] })).toEqual(order);
        }
        expect(pitOrderToPark({})).toEqual({ pitRule: 0 });
        expect(parkedPitOrder({ floorNumber: 1, pitOrder: { pitRule: 1 } })).toBeNull();
        expect(parkedPitOrder({ floorNumber: 37, pitOrder: { pitRule: 1 }, pitParty: [DAY] })).toEqual(DAY);
    });

    it('is on the leader\'s row alone, and the run\'s word replaces the row\'s', () => {
        const [a, b]: (PitRunOrder & { id: string })[] = [{ id: 'a' }, { id: 'b' }];
        expect(withPitOrder([a, b], DAY)).toEqual([{ ...a, ...DAY }, b]);
        const back = withPitOrder([{ ...a, ...DAY }, b], {});
        expect(back).toEqual([a, b]);
        expect(back[0]).not.toHaveProperty('pitDay');
        expect(withPitOrder([], DAY)).toEqual([]);
    });
});
