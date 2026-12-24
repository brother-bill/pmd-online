import { BALANCE } from '../../../../shared/config/balance.config';
import type {
    DishDef,
    IngredientProcess,
    IngredientStep,
    VesselKind,
} from '../../../../shared/config/cafe/recipes.config';
import { RECIPES, dishIngredients, getDish, isCookedStep, isTimedDish } from '../../../../shared/config/cafe/recipes.config';
import type { KitchenGrid, StationKind } from './kitchen-grid';

/**
 * Recipes as the machine sees them (doc 45 §2.3, §2.4): every component has
 * a canonical string KEY, a plate or vessel is a multiset of keys, and the
 * "could this still become a dish on the menu?" question is sub-multiset
 * containment over those keys. Pure, Phaser-free, and cheap — a menu is at
 * most five dishes of at most three components.
 */

/** `apple_red`, `apple_red>chop`. */
export function ingredientKey(item: string, via: readonly IngredientProcess[]): string {
    return via.length === 0 ? item : `${item}>${via.join('>')}`;
}

/** `pot(apple_red>chop+oran_berry+oran_berry)` — contents sorted, so order never matters. */
export function vesselKey(vessel: VesselKind, contents: readonly string[]): string {
    return `${vessel}(${[...contents].sort().join('+')})`;
}

function stepKey(step: IngredientStep): string {
    return ingredientKey(step.item, step.via);
}

/** A dish's components as keys. A bottle dish is its single press component. */
export function dishKeys(dish: DishDef): string[] {
    return dish.components.map(component =>
        isCookedStep(component)
            ? vesselKey(component.vessel, component.of.map(stepKey))
            : stepKey(component),
    );
}

/** One line of an ingredient list: the ingredient as the dish wants it, and how many. */
export interface IngredientCount {
    step: IngredientStep;
    count: number;
}

/**
 * An ingredient list as a player reads it, repeats counted and in the
 * recipe's order: two Oran Berries are one row of 2. The order ticket, the
 * Recipes page and the wiki's dish table all list a dish this way.
 */
export function groupIngredients(steps: readonly IngredientStep[]): IngredientCount[] {
    const groups = new Map<string, IngredientCount>();
    for (const step of steps) {
        const key = stepKey(step);
        const group = groups.get(key);
        if (group) group.count += 1;
        else groups.set(key, { step, count: 1 });
    }
    return [...groups.values()];
}

/** `small ⊆ big` as multisets. */
export function isSubMultiset(small: readonly string[], big: readonly string[]): boolean {
    if (small.length > big.length) return false;
    const pool = [...big];
    for (const key of small) {
        const at = pool.indexOf(key);
        if (at < 0) return false;
        pool.splice(at, 1);
    }
    return true;
}

export function sameMultiset(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && isSubMultiset(a, b);
}

function menuDishes(menu: readonly string[]): DishDef[] {
    return menu.map(getDish).filter((dish): dish is DishDef => dish !== undefined);
}

/** A plate holding `keys` could still become a plated dish on this menu. */
export function plateFits(menu: readonly string[], keys: readonly string[]): boolean {
    return menuDishes(menu).some(
        dish => dish.served === 'plate' && isSubMultiset(keys, dishKeys(dish)),
    );
}

/** A vessel holding ingredient `keys` could still become a component of a menu dish. */
export function vesselFits(
    menu: readonly string[],
    vessel: VesselKind,
    keys: readonly string[],
): boolean {
    return menuDishes(menu).some(dish =>
        dish.components.some(
            component =>
                isCookedStep(component) &&
                component.vessel === vessel &&
                isSubMultiset(keys, component.of.map(stepKey)),
        ),
    );
}

/**
 * The vessels some menu dish cooks the ingredient `key` in, as it is now —
 * what a stove's prompt names when the one in front of the chef is the wrong
 * one (R23: "needs a pan"). Menu order, no repeats.
 */
export function vesselsTaking(menu: readonly string[], key: string): VesselKind[] {
    const out: VesselKind[] = [];
    for (const dish of menuDishes(menu)) {
        for (const component of dish.components) {
            if (!isCookedStep(component) || out.includes(component.vessel)) continue;
            if (component.of.some(step => stepKey(step) === key)) out.push(component.vessel);
        }
    }
    return out;
}

/** Some menu dish wants `item` chopped further than `via` already is. */
export function chopFits(
    menu: readonly string[],
    item: string,
    via: readonly IngredientProcess[],
): boolean {
    const next = [...via, 'chop'];
    return menuDishes(menu).some(dish =>
        dishIngredients(dish).some(
            step =>
                step.item === item &&
                step.via.length >= next.length &&
                next.every((process, i) => step.via[i] === process),
        ),
    );
}

/** The menu dish a finished plate or bottle IS, if any. */
export function dishFor(
    menu: readonly string[],
    served: 'plate' | 'bottle',
    keys: readonly string[],
): string | null {
    const dish = menuDishes(menu).find(
        candidate => candidate.served === served && sameMultiset(keys, dishKeys(candidate)),
    );
    return dish ? dish.id : null;
}

// ─── the step graph (§2.4) ───

/** Ticks one ingredient takes on a chopping board. */
export function chopTicks(item: string, appliances: readonly string[]): number {
    const r = BALANCE.restaurant;
    const seconds =
        r.chopSecondsByItem[item] ?? (item.endsWith('_gummi') ? r.chopSecondsGummi : r.chopSeconds);
    const mult = appliances.includes('kecleon_knife') ? r.upgrades.kecleon_knife.chopMult : 1;
    return Math.max(1, Math.round(seconds * mult * r.tickHz));
}

/** Ticks a vessel takes to finish `count` ingredients (a timed dish: `donenessTicks`). */
export function cookTicks(vessel: VesselKind, count: number): number {
    const r = BALANCE.restaurant;
    const seconds =
        vessel === 'pot'
            ? r.boilSeconds + r.boilPerExtraSeconds * Math.max(0, count - 1)
            : vessel === 'pan'
              ? r.frySeconds
              : r.pressSeconds;
    return Math.round(seconds * r.tickHz);
}

/** The station kinds a dish needs, beyond crates, counters and a rack. */
export function dishStations(dish: DishDef): StationKind[] {
    const out = new Set<StationKind>();
    for (const step of dishIngredients(dish)) if (step.via.includes('chop')) out.add('board');
    for (const component of dish.components) {
        if (isCookedStep(component)) out.add(component.vessel === 'press' ? 'press' : 'stove');
    }
    return [...out];
}

/**
 * Vessel kinds a dish needs on a stove. None for a TIMED dish: it cooks
 * straight on the stove's own griddle (#4264 item 3), so it needs a stove
 * (`dishStations`) and no pan.
 */
export function dishVessels(dish: DishDef): ('pot' | 'pan')[] {
    const out = new Set<'pot' | 'pan'>();
    if (isTimedDish(dish)) return [];
    for (const component of dish.components) {
        if (isCookedStep(component) && component.vessel !== 'press') out.add(component.vessel);
    }
    return [...out];
}

// ─── timed dishes: doneness by time on the heat ───

/** A timed dish's bands as ticks on the stove: when each starts, and when it burns (`null`: never). */
export interface DonenessTicks {
    /** Ticks at which rare / medium / well done (or the dish's own three) start. */
    bands: readonly [number, number, number];
    burn: number | null;
}

/**
 * The timed dish a vessel holding `keys` is cooking, if any — the one dish
 * whose single cooked component is exactly this. Searched over every
 * recipe, not a menu: a steak in a pan is a steak whatever is on the menu.
 */
export function timedDishIn(vessel: VesselKind, keys: readonly string[]): DishDef | null {
    if (keys.length === 0) return null;
    for (const dish of RECIPES) {
        if (!isTimedDish(dish) || dish.components.length !== 1) continue;
        const component = dish.components[0];
        if (!isCookedStep(component) || component.vessel !== vessel) continue;
        if (sameMultiset(component.of.map(stepKey), keys)) return dish;
    }
    return null;
}

/**
 * A timed dish's bands in ticks (`BALANCE.restaurant.doneness`). The burn
 * assist and the plate warmer stretch the LAST band — the window a cook is
 * aiming for when the ticket says well done is the one that burns — and a
 * `burnMult` of 0 (the assist off) never burns.
 */
export function donenessTicks(dishId: string, burnMult: number): DonenessTicks | null {
    const row = BALANCE.restaurant.doneness[dishId];
    if (!row) return null;
    const hz = BALANCE.restaurant.tickHz;
    const bands = row.bandSeconds.map(seconds => Math.round(seconds * hz)) as unknown as [number, number, number];
    if (burnMult === 0) return { bands, burn: null };
    const last = Math.max(1, Math.round((row.burnSeconds - row.bandSeconds[2]) * burnMult * hz));
    return { bands, burn: bands[2] + last };
}

/** The band `progress` ticks on the heat is in: -1 still raw, 0–2 a band, 3 burnt. */
export function donenessBand(ticks: DonenessTicks, progress: number): -1 | 0 | 1 | 2 | 3 {
    if (ticks.burn !== null && progress >= ticks.burn) return 3;
    if (progress >= ticks.bands[2]) return 2;
    if (progress >= ticks.bands[1]) return 1;
    if (progress >= ticks.bands[0]) return 0;
    return -1;
}

/** How far a served band is from the ordered one: 0 exact, 1 a band off, 2 the far end. */
export function donenessMiss(ordered: number, served: number): 0 | 1 | 2 {
    return Math.min(2, Math.abs(ordered - served)) as 0 | 1 | 2;
}

/** Minimum work a dish takes, in seconds, with one chef and no walking (star estimates). */
export function dishMinWorkSeconds(dish: DishDef): number {
    const hz = BALANCE.restaurant.tickHz;
    let ticks = 0;
    for (const step of dishIngredients(dish)) {
        if (step.via.includes('chop')) ticks += chopTicks(step.item, []);
    }
    const timed = isTimedDish(dish) ? donenessTicks(dish.id, 1) : null;
    for (const component of dish.components) {
        if (!isCookedStep(component)) continue;
        // A timed dish is plateable from its first band on.
        ticks += timed ? timed.bands[0] : cookTicks(component.vessel, component.of.length);
    }
    return ticks / hz;
}

/**
 * Can this compiled grid cook `dish`? The stations exist, every stove vessel
 * it needs starts somewhere, and every ingredient has a crate.
 */
export function dishCookableOn(
    dish: DishDef,
    grid: KitchenGrid,
    vessels: readonly string[],
): boolean {
    const kinds = new Set(grid.stations.map(s => s.kind));
    if (!kinds.has('crate') || !kinds.has('table')) return false;
    if (dish.served === 'plate' && grid.startRack < 0) return false;
    if (!dishStations(dish).every(kind => kinds.has(kind))) return false;
    if (!dishVessels(dish).every(vessel => vessels.includes(vessel))) return false;
    const crates = new Set(grid.stations.map(s => s.crate));
    return dishIngredients(dish).every(step => crates.has(step.item));
}
