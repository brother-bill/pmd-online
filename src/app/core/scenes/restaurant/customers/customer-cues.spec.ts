import { describe, expect, it } from 'vitest';
import type { CustomerState, Order } from '../../../../shared/lib/kitchen/kitchen-machine';
import { bubbleSignature, bubblesFor, donenessKey } from './customer-cues';

/**
 * A customer's order bubble names the doneness a steak is wanted at, as the
 * ticket does (owner 2026-11-06): each member's open order, matched by dish,
 * carries its band's word key, and a different band is a different bubble.
 */

const member = (dish: string) => ({ species: 'Bidoof', dish, x: 0, y: 0, path: [], seat: -1 });
const group: CustomerState = {
    id: 1,
    phase: 'ordered',
    members: [member('steak'), member('apple_slices')],
    table: 0,
    patience: 100,
    patienceMax: 100,
    timer: 0,
    angry: false,
};
const order = (id: number, dish: string, done?: number): Order => ({
    id, group: 1, table: 0, dish, placed: 0, served: false, pay: 0, tip: 0, ...(done === undefined ? {} : { done }),
});

describe('order bubbles', () => {
    it('carry a steak\'s band, and nothing for any other dish', () => {
        expect(bubblesFor(group, [order(1, 'steak', 2), order(2, 'apple_slices')])).toEqual([
            { kind: 'order', dish: 'steak', done: 'story.restaurant.doneness.well' },
            { kind: 'order', dish: 'apple_slices' },
        ]);
        expect(donenessKey(order(3, 'hotcakes', 0))).toBe('story.restaurant.doneness.fluffy');
        expect(donenessKey(order(4, 'apple_slices'))).toBeUndefined();
    });

    it('pop again when the band changes: the band is part of the bubble\'s identity', () => {
        const rare = bubbleSignature({ kind: 'order', dish: 'steak', done: 'story.restaurant.doneness.rare' });
        const well = bubbleSignature({ kind: 'order', dish: 'steak', done: 'story.restaurant.doneness.well' });
        expect(rare).not.toBe(well);
        expect(bubbleSignature({ kind: 'order', dish: 'apple_slices' })).toBe('order:apple_slices');
    });
});
