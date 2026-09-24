import { describe, expect, it } from 'vitest';
import { initKitchen } from '../../../../lib/kitchen/kitchen-machine';
import type { KitchenState } from '../../../../lib/kitchen/kitchen-machine';
import { hudChefs, hudWatching } from './restaurant-hud.model';
import type { RestaurantHudFeed } from './restaurant-hud.model';

/** The watching banner (doc 45 §3.6): who is only watching, and until when. */

const chefs = [
    { peer: 'aaa', species: '0001' },
    { peer: 'bbb', species: '0004' },
];

function feed(state: KitchenState, self: number, watching?: RestaurantHudFeed['watching']): RestaurantHudFeed {
    return { state, self, tables: [], names: {}, host: 0, watching };
}

const oneDay = () => initKitchen({ seed: 1, blueprintId: 'diner', menu: ['apple_slices'], chefs });
const run = () => initKitchen({ seed: 1, blueprintId: 'diner', menu: ['apple_slices'], chefs, run: {} });

describe('hudWatching', () => {
    it('says nothing for a chef who is cooking', () => {
        expect(hudWatching(feed(run(), 0))).toBeNull();
    });

    it('tells a spectator of a live run that the next Open the doors seats them', () => {
        expect(hudWatching(feed(run(), -1, 'spectator'))).toEqual({ key: 'story.restaurant.hud.watching.spectatorNext' });
    });

    it('tells a parked chef of a live run they are back when the doors next open', () => {
        expect(hudWatching(feed(run(), 1, 'parked'))).toEqual({ key: 'story.restaurant.hud.watching.parkedNext' });
    });

    it('promises no next day where there is none: a one-day service, or a run on its last day', () => {
        expect(hudWatching(feed(oneDay(), -1, 'spectator'))).toEqual({ key: 'story.restaurant.hud.watching.spectator' });
        const last = run();
        last.run!.day = 10;
        expect(hudWatching(feed(last, 1, 'parked'))).toEqual({ key: 'story.restaurant.hud.watching.parked' });
    });

    it('a spectator has no chip marked "you" — nobody in the roster is them', () => {
        expect(hudChefs(feed(run(), -1, 'spectator')).some(chip => chip.self)).toBe(false);
    });
});
