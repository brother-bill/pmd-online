import { describe, expect, it } from 'vitest';
import { DAYS } from '../../../../config/restaurant/days.config';
import { initKitchen } from '../../../../lib/kitchen/kitchen-machine';
import type { KitchenState } from '../../../../lib/kitchen/kitchen-machine';
import { DAY_ICON_GLYPHS, dayCardOf } from './restaurant-day-card.model';

const SOLO = [{ peer: 'aaa', species: 'Pikachu' }];
const MENU = ['apple_slices', 'oran_stew', 'sitrus_sizzle'];

function dayOne(): KitchenState {
    return initKitchen({ seed: 3, blueprintId: 'diner', menu: MENU, chefs: SOLO, run: { dishes: MENU } });
}

describe('dayCardOf (doc 45 §13.2)', () => {
    it('has no card outside a run', () => {
        expect(dayCardOf(initKitchen({ seed: 3, blueprintId: 'diner', menu: MENU, chefs: SOLO }))).toBeNull();
    });

    it('names day 1 with its rule and no tip', () => {
        const card = dayCardOf(dayOne())!;
        expect(card.day).toBe(1);
        expect(card.titleKey).toBe('story.restaurant.day.1.title');
        expect(card.ruleKey).toBe('story.restaurant.day.1.rule');
        expect(card.tip).toBeNull();
    });

    it('says which dishes an early day orders when that is not the menu', () => {
        // Day 1: the steak and nothing else.
        expect(dayCardOf(dayOne())!.notes).toContainEqual({
            key: 'story.restaurant.daycard.orders1',
            params: { dish: 'story.restaurant.dish.steak' },
        });
        // Day 4: both timed dishes beside the menu's two simplest — more dishes than the menu, still a note.
        const four = dayOne();
        four.run!.day = 4;
        expect(dayCardOf(four)!.notes).toContainEqual({
            key: 'story.restaurant.daycard.orders4',
            params: {
                dish: 'story.restaurant.dish.steak',
                dish2: 'story.restaurant.dish.hotcakes',
                dish3: 'story.restaurant.dish.apple_slices',
                dish4: 'story.restaurant.dish.sitrus_sizzle',
            },
        });
        // Day 5 orders the whole menu: no note.
        const s = dayOne();
        s.run!.day = 5;
        expect(dayCardOf(s)!.notes.some(note => note.key.startsWith('story.restaurant.daycard.orders'))).toBe(false);
    });

    it('tips the upgrade that answers the day until the team owns one', () => {
        const s = dayOne();
        s.run!.day = 7;
        expect(dayCardOf(s)!.tip?.params?.['upgrade']).toBe('story.restaurant.upgrade.mop.name');
        s.appliances = ['mop'];
        expect(dayCardOf(s)!.tip).toBeNull();
    });

    it('draws every day of the table as a glyph', () => {
        for (const def of DAYS) expect(DAY_ICON_GLYPHS[def.icon], def.icon).toBeTruthy();
    });
});
