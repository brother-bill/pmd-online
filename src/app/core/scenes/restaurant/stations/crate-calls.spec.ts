import { describe, expect, it } from 'vitest';
import { gridOf, initKitchen } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenItem, KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import { CrateCalls } from './crate-calls';

/**
 * The owner's playtest (2026-11-13): "its hard to tell which crate the food
 * we want is in (like steak in the leftmost crate) … maybe just highlight
 * which crate has an ingredient for a requesting customer". A crate is
 * called while the open orders need more of its ingredient than is out of
 * the crates anywhere in the kitchen.
 */

const chefs = [
    { peer: 'aaa', species: '0001' },
    { peer: 'bbb', species: '0004' },
];

function kitchen(menu: string[]): KitchenState {
    const s = initKitchen({ seed: 1, blueprintId: 'diner', menu, chefs });
    s.phase = 'service';
    return s;
}

function tableAt(s: KitchenState): number {
    return gridOf(s).stations.findIndex(station => station.kind === 'table');
}

function order(s: KitchenState, dish: string, opts: { group?: number; phase?: KitchenState['customers'][number]['phase'] } = {}): void {
    const group = opts.group ?? s.customers.length + 1;
    const table = tableAt(s);
    if (!s.customers.some(g => g.id === group)) {
        s.customers.push({ id: group, table, phase: opts.phase ?? 'ordered', patience: 100, patienceMax: 100, members: [], timer: 0, angry: false });
    }
    s.orders.push({ id: s.orders.length + 1, group, table, dish, placed: 0, served: false, pay: 0, tip: 0 });
}

function add(s: KitchenState, item: Omit<KitchenItem, 'id' | 'progress'>): number {
    const id = s.nextId++;
    s.items[id] = { progress: 0, ...item, id } as KitchenItem;
    return id;
}

/** The ingredients of the called crates, in grid order. */
function called(s: KitchenState, calls = new CrateCalls(gridOf(s))): string[] {
    const stations = gridOf(s).stations;
    return calls.update(s).flatMap((on, at) => (on ? [stations[at].crate] : []));
}

describe('CrateCalls', () => {
    it('calls the steak crate while a steak is ordered and none is out — and only that crate', () => {
        const s = kitchen(['steak']);
        const grid = gridOf(s);
        // The Diner has twelve crates and one ingredient: eleven stand empty, which is the playtest's room.
        expect(grid.stations.filter(st => st.kind === 'crate').length).toBe(12);
        expect(called(s)).toEqual([]);
        order(s, 'steak');
        expect(called(s)).toEqual(['steak']);
    });

    it('clears the tick somebody picks the ingredient up — any chef, so every cook sees the same crates', () => {
        const s = kitchen(['steak']);
        order(s, 'steak');
        const steak = add(s, { kind: 'ing', itemId: 'steak', via: [] });
        s.chefs[1].held = steak;
        expect(called(s)).toEqual([]);
    });

    it('counts what is already in a pan or on a plate, and asks again for a second order', () => {
        const s = kitchen(['steak']);
        order(s, 'steak');
        const inPan = add(s, { kind: 'ing', itemId: 'steak', via: [] });
        add(s, { kind: 'pan', contents: [inPan] });
        expect(called(s)).toEqual([]);
        order(s, 'steak');
        expect(called(s)).toEqual(['steak']);
    });

    it('does not count food already served, or food in a burnt pan', () => {
        const s = kitchen(['steak']);
        order(s, 'steak');
        const grid = gridOf(s);
        const served = add(s, { kind: 'ing', itemId: 'steak', via: [] });
        const plate = add(s, { kind: 'plate', contents: [served] });
        s.cells[tableAt(s)].holds.push(plate);
        expect(called(s)).toEqual(['steak']);
        const charred = add(s, { kind: 'ing', itemId: 'steak', via: [] });
        const pan = add(s, { kind: 'pan', contents: [charred], burnt: true });
        const stove = grid.stations.findIndex(st => st.kind === 'stove');
        s.cells[stove].holds = [pan];
        expect(called(s)).toEqual(['steak']);
    });

    it('needs every ingredient of a dish: a stew wants two Oran Berries and an apple', () => {
        const s = kitchen(['oran_stew']);
        order(s, 'oran_stew');
        expect(called(s).sort()).toEqual(['apple_red', 'oran_berry']);
        add(s, { kind: 'ing', itemId: 'oran_berry', via: [] });
        expect(called(s).sort()).toEqual(['apple_red', 'oran_berry']);
        add(s, { kind: 'ing', itemId: 'oran_berry', via: [] });
        add(s, { kind: 'ing', itemId: 'apple_red', via: ['chop'] });
        expect(called(s)).toEqual([]);
    });

    it('ignores served orders, groups that stormed off or are leaving, and every phase but service', () => {
        const s = kitchen(['steak']);
        order(s, 'steak', { phase: 'leaving' });
        expect(called(s)).toEqual([]);
        s.customers[0].phase = 'ordered';
        s.customers[0].angry = true;
        expect(called(s)).toEqual([]);
        s.customers[0].angry = false;
        s.orders[0].served = true;
        expect(called(s)).toEqual([]);
        s.orders[0].served = false;
        s.phase = 'ended';
        expect(called(s)).toEqual([]);
        s.phase = 'lastOrders';
        expect(called(s)).toEqual(['steak']);
    });

    it('works it out once per tick and hands back the same array between ticks', () => {
        const s = kitchen(['steak']);
        const calls = new CrateCalls(gridOf(s));
        const first = calls.update(s);
        order(s, 'steak');
        // Same state, same tick: the cached answer, not a recount.
        expect(calls.update(s)).toBe(first);
        expect(first.some(Boolean)).toBe(false);
        s.tick += 1;
        expect(calls.update(s)).toBe(first);
        expect(first.some(Boolean)).toBe(true);
    });
});
