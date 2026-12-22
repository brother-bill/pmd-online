/**
 * Spinda's Café — the dish catalogue (doc 45 §2.4, §2.5).
 *
 * A dish is the multiset of COMPONENTS that must be on its plate (or in its
 * bottle). A component is either one ingredient and the processes it went
 * through, in order, or a vessel's cooked contents (a pot of stew is ONE
 * component made of three ingredients). Every `item` names an
 * `item-registry.ts` row, for its art and identity only — a service never
 * reads or writes anyone's bag (§7.1). A dish itself is not an item: its
 * art is its own `Dish_*` texture (`dishTexture`).
 *
 * The step graph a dish implies (crate → board → vessel → plate) is derived,
 * not declared: see `features/restaurant/lib/kitchen/kitchen-recipes.ts`.
 *
 * **Timed dishes** (owner 2026-11-06) are the café's simplest: ONE
 * ingredient, straight from its crate onto the heat, and nothing else — what
 * it becomes is only how long it stays there. Their recipe says `pan`, but
 * since #4264 item 3 (owner: "just let people cook using the stove
 * immediately") they cook straight on a bare stove (`griddleDish` in
 * `kitchen-machine.ts`), or in an empty pan on a day that has pans. Each has three doneness
 * bands (`doneness`: a steak's rare, medium and well done) and burns past the
 * last; a customer orders one band, and the ticket says which. The band
 * times are `BALANCE.restaurant.doneness[id]`. Steak is the first (day 1
 * cooks nothing else), Hotcakes the second, and a new simple dish is one more
 * row of this shape: a pan step, one ingredient, three band names and a row
 * of seconds.
 */

import { getItemDef } from '../item-registry';

/** Processes an ingredient goes through ON ITS OWN, before it meets a vessel. */
export type IngredientProcess = 'chop';

/** A single ingredient on the plate, or in a vessel. */
export interface IngredientStep {
    /** An `item-registry.ts` id, or a kitchen-only ingredient (`KITCHEN_INGREDIENTS`). */
    item: string;
    /** What happened to it, in order: `[]` raw, `['chop']` chopped. */
    via: readonly IngredientProcess[];
}

export type VesselKind = 'pot' | 'pan' | 'press';

/** A vessel's contents, cooked together — one component of the dish. */
export interface CookedStep {
    vessel: VesselKind;
    /** The contents, as a multiset. */
    of: readonly IngredientStep[];
}

export type DishComponent = IngredientStep | CookedStep;

export interface DishDef {
    id: string;
    nameKey: string;
    /** A `press` dish comes out as a bottle and never touches a plate. */
    served: 'plate' | 'bottle';
    components: readonly DishComponent[];
    /** Poké, before tips, combo and the special (§7.2). */
    basePay: number;
    /** Café level that unlocks it (§1.5). */
    tier: 0 | 1 | 2 | 3;
    /**
     * A TIMED dish's three doneness bands, earliest first (the steak's
     * `rare`, `medium`, `well`): each is a word, `story.restaurant.doneness.<band>`.
     * Absent on a dish that is simply done or not.
     */
    doneness?: readonly [string, string, string];
    /**
     * No `Dish_*` icon exists on the CDN yet: the kitchen draws the dish
     * itself and nothing asks for the file (a 404 per service otherwise).
     * The steak and the hotcakes wait for the café art redo.
     */
    drawn?: true;
}

/**
 * Ingredients that exist only in the kitchen — never a bag item, so they have
 * no `item-registry.ts` row and no CDN texture: the kitchen draws them. The
 * name is English, as a registry row's `name` is; the kitchen shows its
 * `item_names.kitchen.*` row (`ingredientNameText`, `item-name.ts`).
 */
export const KITCHEN_INGREDIENTS: Readonly<Record<string, { name: string }>> = {
    steak: { name: 'Steak' },
    batter: { name: 'Hotcake Batter' },
};

/** Is `item` one of the kitchen's own ingredients (no registry row)? */
export function isKitchenIngredient(item: string): boolean {
    return Object.prototype.hasOwnProperty.call(KITCHEN_INGREDIENTS, item);
}

/**
 * An ingredient's ENGLISH name: its registry row's, the kitchen's own, else the
 * id. The wiki reads it; the game shows `ingredientNameText` (`item-name.ts`).
 */
export function ingredientName(item: string): string {
    return getItemDef(item)?.name ?? (isKitchenIngredient(item) ? KITCHEN_INGREDIENTS[item].name : item);
}

export function isCookedStep(component: DishComponent): component is CookedStep {
    return 'vessel' in component;
}

const raw = (item: string): IngredientStep => ({ item, via: [] });
const chopped = (item: string): IngredientStep => ({ item, via: ['chop'] });

/**
 * The launch dishes — every ingredient already in `item-registry.ts` — and the
 * timed pan dishes, whose ingredients are the kitchen's own.
 */
export const RECIPES: readonly DishDef[] = [
    {
        id: 'steak',
        nameKey: 'story.restaurant.dish.steak',
        served: 'plate',
        components: [{ vessel: 'pan', of: [raw('steak')] }],
        basePay: 40,
        tier: 0,
        doneness: ['rare', 'medium', 'well'],
        drawn: true,
    },
    {
        id: 'hotcakes',
        nameKey: 'story.restaurant.dish.hotcakes',
        served: 'plate',
        components: [{ vessel: 'pan', of: [raw('batter')] }],
        basePay: 35,
        tier: 0,
        doneness: ['fluffy', 'golden', 'crispy'],
        drawn: true,
    },
    {
        id: 'apple_slices',
        nameKey: 'story.restaurant.dish.apple_slices',
        served: 'plate',
        components: [chopped('apple_red')],
        basePay: 20,
        tier: 0,
    },
    {
        id: 'oran_stew',
        nameKey: 'story.restaurant.dish.oran_stew',
        served: 'plate',
        components: [
            { vessel: 'pot', of: [raw('oran_berry'), raw('oran_berry'), chopped('apple_red')] },
        ],
        basePay: 45,
        tier: 0,
    },
    {
        id: 'sitrus_sizzle',
        nameKey: 'story.restaurant.dish.sitrus_sizzle',
        served: 'plate',
        components: [{ vessel: 'pan', of: [chopped('sitrus_berry')] }],
        basePay: 35,
        tier: 0,
    },
    {
        id: 'dream_juice',
        nameKey: 'story.restaurant.dish.dream_juice',
        served: 'bottle',
        components: [
            { vessel: 'press', of: [raw('pecha_berry'), raw('oran_berry'), raw('nectar')] },
        ],
        basePay: 30,
        tier: 0,
    },
    {
        id: 'gummi_salad',
        nameKey: 'story.restaurant.dish.gummi_salad',
        served: 'plate',
        components: [chopped('grass_gummi'), chopped('water_gummi')],
        basePay: 35,
        tier: 1,
    },
    {
        id: 'cheri_chili',
        nameKey: 'story.restaurant.dish.cheri_chili',
        served: 'plate',
        components: [
            { vessel: 'pot', of: [raw('cheri_berry'), raw('cheri_berry'), chopped('big_apple')] },
        ],
        basePay: 55,
        tier: 1,
    },
    {
        id: 'blaze_fritter',
        nameKey: 'story.restaurant.dish.blaze_fritter',
        served: 'plate',
        components: [{ vessel: 'pan', of: [chopped('big_apple'), chopped('fire_gummi')] }],
        basePay: 55,
        tier: 1,
    },
    {
        id: 'aspear_sorbet',
        nameKey: 'story.restaurant.dish.aspear_sorbet',
        served: 'plate',
        components: [chopped('aspear_berry'), chopped('ice_gummi')],
        basePay: 40,
        tier: 1,
    },
    {
        id: 'leppa_smoothie',
        nameKey: 'story.restaurant.dish.leppa_smoothie',
        served: 'bottle',
        components: [
            { vessel: 'press', of: [raw('leppa_berry'), raw('leppa_berry'), raw('apple_red')] },
        ],
        basePay: 40,
        tier: 2,
    },
    {
        id: 'lum_soup',
        nameKey: 'story.restaurant.dish.lum_soup',
        served: 'plate',
        components: [
            { vessel: 'pot', of: [raw('lum_berry'), raw('chesto_berry'), raw('rawst_berry')] },
        ],
        basePay: 60,
        tier: 2,
    },
    {
        id: 'wonder_parfait',
        nameKey: 'story.restaurant.dish.wonder_parfait',
        served: 'plate',
        components: [chopped('pecha_berry'), chopped('rainbow_gummi'), raw('wonder_gummi')],
        basePay: 80,
        tier: 3,
    },
];

const BY_ID = new Map(RECIPES.map(dish => [dish.id, dish]));

export function getDish(id: string): DishDef | undefined {
    return BY_ID.get(id);
}

/** Is this a timed dish (three doneness bands, `doneness`)? */
export function isTimedDish(dish: DishDef | undefined): dish is DishDef & { doneness: readonly [string, string, string] } {
    return dish?.doneness !== undefined;
}

/** Every ingredient a dish needs, flattened, in declaration order (repeats kept). */
export function dishIngredients(dish: DishDef): IngredientStep[] {
    return dish.components.flatMap(component =>
        isCookedStep(component) ? [...component.of] : [component],
    );
}

/**
 * How many things a chef does to make the dish: one per ingredient fetched,
 * one per process it goes through, one per vessel it cooks in. Apple Slices
 * is 2, Sitrus Sizzle 3, Dream Juice 4, Oran Stew 5. The early days of a run
 * order the simplest dishes on the menu first by it (`dayDishes`).
 */
export function dishSteps(dish: DishDef): number {
    const vessels = dish.components.filter(isCookedStep).length;
    return vessels + dishIngredients(dish).reduce((n, step) => n + 1 + step.via.length, 0);
}

/**
 * The dish's own icon as an `item/` texture key: `oran_stew` →
 * `Dish_Oran_Stew.None` (2026-10-04). It is a texture, not an item id —
 * before every dish had art, the ticket borrowed an ingredient's icon, so a
 * plate of Oran Stew and an Oran Berry were the same square. Null for a
 * dish the kitchen draws itself (`drawn`).
 */
export function dishTexture(dish: DishDef): string | null {
    if (dish.drawn) return null;
    const pascal = dish.id
        .split('_')
        .map(word => word.charAt(0).toUpperCase() + word.slice(1))
        .join('_');
    return `Dish_${pascal}.None`;
}
