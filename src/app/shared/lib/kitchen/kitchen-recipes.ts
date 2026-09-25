import { BALANCE } from '../../config/balance.config';
import type {
    DishDef,
    IngredientProcess,
    IngredientStep,
    VesselKind,
} from '../../config/recipes.config';
import { dishIngredients, getDish, isCookedStep } from '../../config/recipes.config';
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

/** Ticks a vessel takes to finish `count` ingredients. */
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

/** Vessel kinds a dish needs on a stove. */
export function dishVessels(dish: DishDef): ('pot' | 'pan')[] {
    const out = new Set<'pot' | 'pan'>();
    for (const component of dish.components) {
        if (isCookedStep(component) && component.vessel !== 'press') out.add(component.vessel);
    }
    return [...out];
}

/** Minimum work a dish takes, in seconds, with one chef and no walking (star estimates). */
export function dishMinWorkSeconds(dish: DishDef): number {
    const hz = BALANCE.restaurant.tickHz;
    let ticks = 0;
    for (const step of dishIngredients(dish)) {
        if (step.via.includes('chop')) ticks += chopTicks(step.item, []);
    }
    for (const component of dish.components) {
        if (isCookedStep(component)) ticks += cookTicks(component.vessel, component.of.length);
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
