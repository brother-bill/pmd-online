import { RECIPES } from '../../../features/restaurant/config/recipes.config';
import { CAFE_MEALS, CAFE_MEAL_BUFFS, CAFE_MEAL_KEYS, cafeMealBuff } from './cafe-meals.config';
import { cafeMealBellyBonus } from '../../../features/restaurant/lib/economy/cafe-meal';
import { enText } from '../../../../testing/en-pack';

/**
 * The café dish → meal table (#4189, doc 75 §4.1): a row for every dish a
 * menu can list, and nothing else.
 */
describe('CAFE_MEALS (doc 75 §4.1)', () => {
    it('has a row for every RECIPES dish, so no dish on a menu is a meal without a buff', () => {
        const missing = RECIPES.map(dish => dish.id).filter(id => !(id in CAFE_MEALS));
        expect(missing).toEqual([]);
    });

    it('has no row for a dish that does not exist', () => {
        const known = new Set(RECIPES.map(dish => dish.id));
        expect(Object.keys(CAFE_MEALS).filter(id => !known.has(id))).toEqual([]);
    });

    it('gives each dish one of the two buffs', () => {
        for (const buff of Object.values(CAFE_MEALS)) expect(CAFE_MEAL_BUFFS).toContain(buff);
    });

    it('is doc 75 §4.1’s table: buff and belly bonus by dish', () => {
        const table = Object.fromEntries(RECIPES.map(dish => [dish.id, [cafeMealBuff(dish.id), cafeMealBellyBonus(dish.id)]]));
        expect(table).toEqual({
            steak: ['hearty', 10],
            hotcakes: ['hearty', 10],
            apple_slices: ['bright', 10],
            oran_stew: ['hearty', 10],
            sitrus_sizzle: ['hearty', 10],
            dream_juice: ['bright', 10],
            gummi_salad: ['bright', 10],
            cheri_chili: ['hearty', 10],
            blaze_fritter: ['hearty', 10],
            aspear_sorbet: ['bright', 10],
            leppa_smoothie: ['bright', 15],
            lum_soup: ['hearty', 15],
            wonder_parfait: ['bright', 15],
        });
    });

    it('knows no buff for an unknown id, including an inherited property name', () => {
        expect(cafeMealBuff('moon_pie')).toBeNull();
        expect(cafeMealBuff('toString')).toBeNull();
        expect(cafeMealBellyBonus('moon_pie')).toBe(0);
    });

    it('has English for every buff’s log line, chip and board line', () => {
        for (const keys of Object.values(CAFE_MEAL_KEYS)) {
            for (const key of [keys.log, keys.chip, keys.board]) expect(enText(key)).not.toBe(key);
        }
    });
});
