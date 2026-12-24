import { BALANCE } from '../../../../shared/config/balance.config';
import { RECIPES, getDish, isCookedStep, isKitchenIngredient, isTimedDish } from '../../../../shared/config/cafe/recipes.config';
import type { DishDef, IngredientStep, VesselKind } from '../../../../shared/config/cafe/recipes.config';
import { donenessTicks, groupIngredients } from '../../lib/kitchen/kitchen-recipes';
import type { KitchenState } from '../../lib/kitchen/kitchen-machine';
import { cookMenu, donenessMult } from '../../lib/kitchen/kitchen-machine';
import type { PmdRestaurantRecord } from '../../lib/economy/restaurant-records';
import { unlockedDishes } from '../../lib/economy/restaurant-records';
import { DONENESS_BURNT, DONENESS_ICONS, DONENESS_LOOKS, donenessCss, donenessWordKey } from '../../config/restaurant/doneness-look';
import { HUD_STAGE_ICONS, hudDishIcon } from '../hud/restaurant-hud.model';

/**
 * The Recipes page (Discord feedback 2026-12-24: "i can't ever know how to do
 * oran stew"): every dish the café cooks and how it is made, read off the
 * same recipes, step graph and doneness times as the wiki's dish table
 * (`CAFE_DISH_TABLE`), as pictures and in the player's language.
 *
 * The dishes a player needs now come first: today's menu from the pause, the
 * saved run's from the title card.
 */

export interface RestaurantRecipesData {
    /** The dishes to show first, and whose menu they are. Empty: no menu to lead with. */
    menu: readonly string[];
    menuFrom: 'today' | 'savedRun';
    /** The dishes this café has unlocked (`unlockedDishes`). */
    unlocked: readonly string[];
    /** How far this kitchen's assist and plate warmer stretch a timed dish's last band (`donenessMult`). */
    burnMult: number;
}

/** From the title card: the run *Continue* picks up leads, when there is one. */
export function titleRecipesOf(record: PmdRestaurantRecord): RestaurantRecipesData {
    return { menu: record.runs?.[0]?.menu ?? [], menuFrom: 'savedRun', unlocked: unlockedDishes(record), burnMult: 1 };
}

/**
 * From the pause: what the kitchen cooks today (`cookMenu`: day 1 is steak
 * alone, an Off-the-Menu day has its request), on this kitchen's own burn times.
 */
export function pauseRecipesOf(state: KitchenState, record: PmdRestaurantRecord): RestaurantRecipesData {
    return { menu: cookMenu(state), menuFrom: 'today', unlocked: unlockedDishes(record), burnMult: donenessMult(state) };
}

export interface RecipeIngredient {
    item: string;
    count: number;
    chopped: boolean;
    /** The kitchen's own ingredient has no icon file: its raw color, as the kitchen paints it. */
    paint: string | null;
}

/** A timed dish's stage: from this second on it is this. */
export interface RecipeBand {
    wordKey: string;
    seconds: number;
    colour: string;
    /** The ticket's own band shape (`DONENESS_ICONS`); null for burnt. */
    icon: string | null;
}

export type RecipeStage = 'board' | VesselKind | 'stove' | 'plate';

export interface RecipeStep {
    stage: RecipeStage;
    icon: string;
    labelKey: string;
    ingredients: RecipeIngredient[];
    /** A timed dish's stages, earliest first; empty for any other step. */
    bands: RecipeBand[];
}

export interface RecipeCard {
    id: string;
    nameKey: string;
    icon: string;
    pay: number;
    /** The café level that opens it, on a dish not open yet; null once it is. */
    opensAt: number | null;
    steps: RecipeStep[];
}

export interface RecipeSection {
    id: 'menu' | 'unlocked' | 'locked';
    headingKey: string;
    cards: RecipeCard[];
}

const STEP_KEYS: Readonly<Record<RecipeStage, string>> = {
    board: 'story.restaurant.recipes.step.board',
    pot: 'story.restaurant.hud.step.pot',
    pan: 'story.restaurant.hud.step.pan',
    press: 'story.restaurant.hud.step.press',
    stove: 'story.restaurant.recipes.step.stove',
    plate: 'story.restaurant.recipes.step.plate',
};

const css = (colour: number): string => `#${colour.toString(16).padStart(6, '0')}`;

function ingredientsOf(dish: DishDef, steps: readonly IngredientStep[], chopped = true): RecipeIngredient[] {
    return groupIngredients(steps).map(({ step, count }) => {
        const look = isKitchenIngredient(step.item) ? DONENESS_LOOKS[dish.id] : undefined;
        return {
            item: step.item,
            count,
            chopped: chopped && step.via.includes('chop'),
            paint: look ? css(look.raw) : null,
        };
    });
}

function bandsOf(dish: DishDef, burnMult: number): RecipeBand[] {
    const ticks = isTimedDish(dish) ? donenessTicks(dish.id, burnMult) : null;
    if (!ticks) return [];
    const seconds = (n: number) => Math.round(n / BALANCE.restaurant.tickHz);
    const word = (band: number) => donenessWordKey(dish.id, band) ?? '';
    const bands: RecipeBand[] = ticks.bands.map((at, band) => ({
        wordKey: word(band),
        seconds: seconds(at),
        colour: donenessCss(dish.id, band),
        icon: DONENESS_ICONS[band],
    }));
    if (ticks.burn !== null) bands.push({ wordKey: word(3), seconds: seconds(ticks.burn), colour: css(DONENESS_BURNT), icon: null });
    return bands;
}

/**
 * How a dish is made, a step per station in the order a chef visits them:
 * everything to chop, each vessel with what goes in it, then the plate. A
 * pressed drink ends at the press: it comes out bottled.
 */
export function recipeSteps(dish: DishDef, burnMult = 1): RecipeStep[] {
    const step = (stage: RecipeStage, ingredients: RecipeIngredient[], bands: RecipeBand[] = []): RecipeStep => ({
        stage, icon: HUD_STAGE_ICONS[stage], labelKey: STEP_KEYS[stage], ingredients, bands,
    });
    const out: RecipeStep[] = [];
    const chops = dish.components.flatMap(c => (isCookedStep(c) ? c.of : [c])).filter(s => s.via.includes('chop'));
    if (chops.length > 0) out.push(step('board', ingredientsOf(dish, chops, false)));
    for (const component of dish.components) {
        if (!isCookedStep(component)) continue;
        out.push(step(isTimedDish(dish) ? 'stove' : component.vessel, ingredientsOf(dish, component.of), bandsOf(dish, burnMult)));
    }
    if (dish.served === 'plate') {
        out.push(step('plate', ingredientsOf(dish, dish.components.filter((c): c is IngredientStep => !isCookedStep(c)))));
    }
    return out;
}

/** The page: the menu in its own order, then the café's other dishes by level, then the ones still to open. */
export function recipeSections(data: RestaurantRecipesData): RecipeSection[] {
    const byLevel = [...RECIPES].sort((a, b) => a.tier - b.tier);
    const onMenu = data.menu.map(getDish).filter((dish): dish is DishDef => dish !== undefined);
    const rest = byLevel.filter(dish => !data.menu.includes(dish.id));
    const isOpen = (dish: DishDef) => data.unlocked.includes(dish.id);
    const cards = (dishes: readonly DishDef[], locked = false): RecipeCard[] => dishes.map(dish => ({
        id: dish.id,
        nameKey: dish.nameKey,
        icon: hudDishIcon(dish),
        pay: dish.basePay,
        opensAt: locked ? dish.tier : null,
        steps: recipeSteps(dish, data.burnMult),
    }));
    const sections: RecipeSection[] = [
        {
            id: 'menu',
            headingKey: data.menuFrom === 'today' ? 'story.restaurant.recipes.today' : 'story.restaurant.recipes.savedRun',
            cards: cards(onMenu),
        },
        {
            id: 'unlocked',
            headingKey: onMenu.length > 0 ? 'story.restaurant.recipes.others' : 'story.restaurant.recipes.open',
            cards: cards(rest.filter(isOpen)),
        },
        { id: 'locked', headingKey: 'story.restaurant.recipes.locked', cards: cards(rest.filter(dish => !isOpen(dish)), true) },
    ];
    return sections.filter(section => section.cards.length > 0);
}
