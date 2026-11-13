import type { KitchenGrid } from '../../../../shared/lib/kitchen/kitchen-grid';
import type { KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import { dishIngredients, getDish } from '../../../../shared/config/recipes.config';

/**
 * "Which crate is the steak in?" (owner playtest 2026-11-13: "its hard to
 * tell which crate the food we want is in … maybe just highlight which crate
 * has an ingredient for a requesting customer").
 *
 * A crate is CALLED while the open orders need more of its ingredient than
 * the kitchen has out of the crates: every token of it anywhere — in a
 * chef's hands, on a board or a counter, in a pan, on a plate at the pass —
 * counts as already fetched, which is the order card's own "somewhere in the
 * kitchen" rule (`restaurant-hud.model.ts`'s crate step). Two things do not
 * count, because no open order can use them: what is on a table (already
 * served), and what is in a burnt pot or pan (only the bin takes it).
 *
 * It reads the machine's state and nothing local, so every cook in a party
 * sees the same crates called, and it clears for everyone the tick somebody
 * picks the ingredient up.
 *
 * It costs nothing a frame: the answer is worked out once per applied tick
 * (the view asks every frame and gets the cached array back), into a map and
 * an array it reuses, from a per-dish ingredient table built once.
 */

/** Open orders' ingredient counts per dish, built once per dish id. */
const DISH_NEEDS = new Map<string, readonly (readonly [string, number])[]>();

function needsOf(dishId: string): readonly (readonly [string, number])[] {
    let needs = DISH_NEEDS.get(dishId);
    if (!needs) {
        const dish = getDish(dishId);
        const counts = new Map<string, number>();
        for (const step of dish ? dishIngredients(dish) : []) counts.set(step.item, (counts.get(step.item) ?? 0) + 1);
        needs = [...counts];
        DISH_NEEDS.set(dishId, needs);
    }
    return needs;
}

export class CrateCalls {
    /** Ingredient id → how many more the open orders need out of the crates. */
    private readonly short = new Map<string, number>();
    /** Index-parallel to `grid.stations`: is this crate called? */
    private readonly called: boolean[];
    private lastState: KitchenState | null = null;
    private lastTick = -1;

    constructor(private readonly grid: KitchenGrid) {
        this.called = grid.stations.map(() => false);
    }

    /** Index-parallel to `grid.stations`. Recomputed only when the applied tick moves. */
    update(state: KitchenState): readonly boolean[] {
        if (state === this.lastState && state.tick === this.lastTick) return this.called;
        this.lastState = state;
        this.lastTick = state.tick;
        this.compute(state);
        return this.called;
    }

    private compute(state: KitchenState): void {
        const { short, called } = this;
        const stations = this.grid.stations;
        short.clear();
        if (state.phase === 'service' || state.phase === 'lastOrders') {
            this.addDemand(state);
            if (short.size > 0) this.subtractSupply(state);
        }
        for (let at = 0; at < stations.length; at++) {
            const station = stations[at];
            called[at] = station.kind === 'crate' && station.crate !== '' && (short.get(station.crate) ?? 0) > 0;
        }
    }

    /** Every open order's ingredients: an order taken, its group still at the table waiting for it. */
    private addDemand(state: KitchenState): void {
        for (const order of state.orders) {
            if (order.served) continue;
            const group = state.customers.find(g => g.id === order.group);
            if (!group || group.angry || group.phase === 'leaving' || group.phase === 'eating') continue;
            for (const [item, n] of needsOf(order.dish)) this.short.set(item, (this.short.get(item) ?? 0) + n);
        }
    }

    /** Take off every token already out of the crates, then put back what no open order can use. */
    private subtractSupply(state: KitchenState): void {
        const short = this.short;
        for (const key in state.items) {
            const item = state.items[key];
            if (item.kind !== 'ing' || item.itemId === undefined) continue;
            const left = short.get(item.itemId);
            if (left !== undefined) short.set(item.itemId, left - 1);
        }
        const stations = this.grid.stations;
        for (let at = 0; at < stations.length; at++) {
            const cell = state.cells[at];
            if (!cell) continue;
            if (stations[at].kind === 'table') {
                for (const id of cell.holds) this.giveBack(state, id);
            } else {
                for (const id of cell.holds) if (state.items[id]?.burnt) this.giveBack(state, id);
            }
        }
        for (const chef of state.chefs) {
            if (chef.held >= 0 && state.items[chef.held]?.burnt) this.giveBack(state, chef.held);
        }
    }

    /** Every ingredient token inside `id` (itself included) counts as not fetched after all. */
    private giveBack(state: KitchenState, id: number): void {
        const item = state.items[id];
        if (!item) return;
        if (item.kind === 'ing' && item.itemId !== undefined) {
            const left = this.short.get(item.itemId);
            if (left !== undefined) this.short.set(item.itemId, left + 1);
            return;
        }
        for (const inner of item.contents ?? []) this.giveBack(state, inner);
    }
}
