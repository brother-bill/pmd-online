import type { KitchenGrid } from '../../lib/kitchen/kitchen-grid';
import { componentKey, cookMenu, griddleDish, griddleTakes, isCooked, vesselStage } from '../../lib/kitchen/kitchen-machine';
import type { KitchenItem, KitchenState } from '../../lib/kitchen/kitchen-machine';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    chopFits,
    dishFor,
    ingredientKey,
    plateFits,
    vesselFits,
    vesselKey,
    vesselsTaking,
} from '../../lib/kitchen/kitchen-recipes';

/**
 * "Where does this go?" (R23) — the stations the local chef's held item
 * would move FORWARD at, so the view can light them up while it is carried.
 * The owner: "just making things more intuitive or small helper UI will go a
 * long way" — a chopped Sitrus in hand lights the pan, a raw steak every bare
 * stove (it cooks on the stove itself, #4264 item 3), a finished plate the
 * table that ordered it, dirty plates the sink. A dish lifted off that stove
 * by hand (#6134) lights the plate rack and any plate set down it would go
 * on; a plate lights such a dish set down.
 *
 * It asks the machine's own questions (`chopFits`, `vesselFits`,
 * `plateFits`, `dishFor` on `cookMenu`, the vessel capacity), so a lit
 * station is one a press would succeed at AND one that gets the dish nearer
 * a table — a counter would take anything and is never lit. Hands free, it
 * lights nothing: the ✓ over a done pot and the waving `!` already say what
 * wants a free hand, and lighting every crate would be a wall of gold.
 *
 * Phaser-free; `where-it-goes.spec.ts` walks it.
 */
export function whereItGoes(state: KitchenState, grid: KitchenGrid, self: number): number[] {
    if (state.phase !== 'service' && state.phase !== 'lastOrders') return [];
    const chef = state.chefs[self];
    const held = chef && chef.held >= 0 ? state.items[chef.held] : undefined;
    if (!held) return [];
    const menu = cookMenu(state);
    const out: number[] = [];
    const light = (test: (kind: string, top: KitchenItem | undefined, at: number) => boolean) =>
        grid.stations.forEach((station, at) => {
            if (test(station.kind, state.items[state.cells[at]?.holds[0] ?? -1], at)) out.push(station.c);
        });
    const keysOf = (item: KitchenItem) => (item.contents ?? []).map(id => componentKey(state, id));

    switch (held.kind) {
        case 'ing': {
            const itemId = held.itemId ?? '';
            const via = held.via ?? [];
            // The first missing step wins: food still to chop goes to a free board, nowhere else.
            if (chopFits(menu, itemId, via)) {
                light((kind, top) => kind === 'board' && !top);
                return out;
            }
            const key = ingredientKey(itemId, via);
            const wants = vesselsTaking(menu, key);
            light((kind, top, at) => {
                if (kind === 'stove') {
                    if (!top) return griddleTakes(state, held);
                    if ((top.kind !== 'pot' && top.kind !== 'pan') || !wants.includes(top.kind)) return false;
                    const stage = vesselStage(state, top);
                    return (stage === 'empty' || stage === 'cooking') && takes(top.kind, keysOf(top), key);
                }
                if (kind === 'press') {
                    const holds = state.cells[at]?.holds ?? [];
                    return wants.includes('press') && takes('press', holds.map(id => componentKey(state, id)), key);
                }
                // A plate waiting on a surface it would finish or fill.
                return top?.kind === 'plate' && plateFits(menu, [...keysOf(top), key]);
            });
            return out;
        }
        case 'plate':
        case 'bottle': {
            const keys = held.kind === 'bottle' ? [componentKey(state, held.id)] : keysOf(held);
            const dish = keys.length > 0 ? dishFor(menu, held.kind, keys) : null;
            if (dish) {
                // Served: the table whose ticket it is, or the hatch that serves itself.
                const tables = new Set(state.orders.filter(o => !o.served && o.dish === dish).map(o => o.table));
                light((kind, top, at) => (kind === 'table' && tables.has(at)) || (kind === 'hatch' && !top));
                return out;
            }
            if (held.kind === 'bottle') return out;
            // Not a dish yet: a done pot, pan or griddle to plate from, or food on a board / counter to scoop up.
            light((kind, top) => {
                if (!top) return false;
                if (top.kind === 'pot' || top.kind === 'pan') {
                    return isCooked(top, state) && plateFits(menu, [...keys, vesselKey(top.kind, keysOf(top))]);
                }
                if (kind === 'stove' && griddleDish(top) !== null) {
                    return isCooked(top, state) && plateFits(menu, [...keys, vesselKey('pan', [componentKey(state, top.id)])]);
                }
                // A dish lifted off the griddle (#6134) sits only on a counter or pass.
                const surface = top.kind === 'ing'
                    ? kind === 'board' || kind === 'counter' || kind === 'pass'
                    : top.kind === 'mix' && (kind === 'counter' || kind === 'pass');
                return surface && plateFits(menu, [...keys, componentKey(state, top.id)]);
            });
            return out;
        }
        case 'mix': {
            // A cooked dish lifted off the griddle (#6134): the rack's fresh
            // plates, or a plate set down on a counter or pass it would go on.
            const key = componentKey(state, held.id);
            light((kind, top, at) => {
                if (kind === 'rack') return (state.cells[at]?.count ?? 0) > 0 && plateFits(menu, [key]);
                return (kind === 'counter' || kind === 'pass') && top?.kind === 'plate' && plateFits(menu, [...keysOf(top), key]);
            });
            return out;
        }
        case 'pot':
        case 'pan':
            // A cooked one wants a plate, not a stove; a raw one wants a free burner.
            if (!isCooked(held, state)) light((kind, top) => kind === 'stove' && !top);
            return out;
        case 'dirty':
            light(kind => kind === 'sink');
            return out;
        default:
            return out;
    }

    function takes(vessel: 'pot' | 'pan' | 'press', contents: string[], key: string): boolean {
        return contents.length < BALANCE.restaurant.vesselCapacity && vesselFits(menu, vessel, [...contents, key]);
    }
}
