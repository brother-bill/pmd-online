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
 * not declared: see `shared/lib/kitchen/kitchen-recipes.ts`.
 */

/** Processes an ingredient goes through ON ITS OWN, before it meets a vessel. */
export type IngredientProcess = 'chop';

/** A single ingredient on the plate, or in a vessel. */
export interface IngredientStep {
    /** An `item-registry.ts` id. */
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
}

export function isCookedStep(component: DishComponent): component is CookedStep {
    return 'vessel' in component;
}

const raw = (item: string): IngredientStep => ({ item, via: [] });
const chopped = (item: string): IngredientStep => ({ item, via: ['chop'] });

/** The eleven launch dishes — every ingredient already in `item-registry.ts`. */
export const RECIPES: readonly DishDef[] = [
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
 * plate of Oran Stew and an Oran Berry were the same square.
 */
export function dishTexture(dish: DishDef): string {
    const pascal = dish.id
        .split('_')
        .map(word => word.charAt(0).toUpperCase() + word.slice(1))
        .join('_');
    return `Dish_${pascal}.None`;
}
