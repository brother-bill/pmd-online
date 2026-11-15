/**
 * Which meal buff each café dish gives (#4189, doc 75 §4.1, §4.3).
 *
 * One row per `RECIPES` id; `cafe-meals.config.spec.ts` fails a dish with no
 * row. The numbers are not here: what a buff does is
 * `BALANCE.cafeMeal.buffs`, and a dish's max-belly bonus comes from its tier
 * (`BALANCE.cafeMeal.maxBellyBonus`, through `cafeMealBellyBonus`).
 *
 * Both buffs are OWNER-LOCAL (doc 55): they touch this player's belly clock
 * and this player's own EXP award, never combat, which is the floor host's
 * and is pinned by `combat-replay.golden.spec.ts`.
 */

/** The one meal buff slot's buffs. `hearty`: a slower belly. `bright`: a little more own EXP. */
export type CafeMealBuff = 'hearty' | 'bright';

export const CAFE_MEAL_BUFFS: readonly CafeMealBuff[] = ['hearty', 'bright'];

/**
 * Each buff's words, as literal keys (no template families): the dungeon
 * log's line at the first floor, the HUD pill's chip with the floors left,
 * and the order board's line for a dish.
 */
export const CAFE_MEAL_KEYS: Readonly<Record<CafeMealBuff, { log: string; chip: string; board: string }>> = {
    hearty: {
        log: 'dungeon.log.cafeMeal.hearty',
        chip: 'dungeon.hud.pill.meal.hearty',
        board: 'story.zosma.cafe.board.meal.hearty',
    },
    bright: {
        log: 'dungeon.log.cafeMeal.bright',
        chip: 'dungeon.hud.pill.meal.bright',
        board: 'story.zosma.cafe.board.meal.bright',
    },
};

/** Dish id → the buff its meal gives (doc 75 §4.1's table). */
export const CAFE_MEALS: Readonly<Record<string, CafeMealBuff>> = {
    steak: 'hearty',
    hotcakes: 'hearty',
    apple_slices: 'bright',
    oran_stew: 'hearty',
    sitrus_sizzle: 'hearty',
    dream_juice: 'bright',
    gummi_salad: 'bright',
    cheri_chili: 'hearty',
    blaze_fritter: 'hearty',
    aspear_sorbet: 'bright',
    leppa_smoothie: 'bright',
    lum_soup: 'hearty',
    wonder_parfait: 'bright',
};

/** The buff `dish`'s meal gives, or `null` for an id with no row (a dish from a newer build). */
export function cafeMealBuff(dish: string): CafeMealBuff | null {
    return Object.prototype.hasOwnProperty.call(CAFE_MEALS, dish) ? CAFE_MEALS[dish] : null;
}
