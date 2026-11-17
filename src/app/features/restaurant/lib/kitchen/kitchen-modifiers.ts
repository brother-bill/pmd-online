import { BALANCE } from '../../../../shared/config/balance.config';
import { getDish } from '../../../../shared/config/cafe/recipes.config';
import type { DayDef, DayModifier, DayModifierKind } from '../../config/restaurant/days.config';
import { hashSerializable } from '../../../../shared/lib/minigames/minigame-def';
import { chance, randInt } from '../../../../shared/lib/util/rng';
import type { KitchenLayout } from './kitchen-layout';
import type { KitchenGrid } from './kitchen-grid';
import { compileKitchenGrid, isChefFloor, menuIngredients } from './kitchen-grid';
import type { Arrival } from './kitchen-machine';
import { dishCookableOn } from './kitchen-recipes';
import type { DayToday } from './kitchen-run';

/**
 * The day's modifiers (doc 45 §14), each KIND implemented once.
 *
 * All of it is generated at the doors' opening from the state's RNG, exactly
 * like the schedule — every client derives the same day, so nothing here
 * travels. The rules split three ways:
 *
 * - `picky`, `courses`, `critic` and `offMenu` are fields on `Arrival`;
 *   `rush` inserts arrivals into the schedule. The customer loop reads them.
 * - `outage` is a list of tick windows `advanceStations` checks before it
 *   touches a stove; `spills` is a list of (tick, cell) puddles to come.
 * - `shortage` gives the rationed crate a `count`; which ingredient is a
 *   pure function of the run seed, the day and the menu (`shortageItem`), so
 *   the Tomorrow card names it before the day — and it follows a menu change.
 *
 * Counts, stock and intervals are scaled by the chef scale the arrival curve
 * uses (§2.6: 0.7 solo, 1.15 at four), so a solo rush is smaller, not
 * impossible. Shares are of groups, which already scale.
 *
 * Kinds apply in a FIXED order (`APPLY_ORDER`), not the row's, so re-mixing a
 * row never re-orders the draws of the rest.
 */

const R = BALANCE.restaurant;
const secs = (seconds: number) => Math.round(seconds * R.tickHz);

/** Inserts first (so the rush and the critic can be decorated), then decorations, then the room. */
const APPLY_ORDER: readonly DayModifierKind[] = [
    'rush', 'critic', 'picky', 'courses', 'offMenu', 'outage', 'spills', 'shortage',
];

/** The arrival curve's chef scale: `base + perChef × chefs` (§2.6). */
export function chefScale(chefs: number): number {
    return R.arrivalChefBase + R.arrivalChefPer * Math.max(1, chefs);
}

/** A modifier of `kind` in the day, if the day has one. */
export function modOf<K extends DayModifierKind>(
    def: DayDef,
    kind: K,
): Extract<DayModifier, { kind: K }> | undefined {
    return def.mods.find(mod => mod.kind === kind) as Extract<DayModifier, { kind: K }> | undefined;
}

/**
 * The ingredient a Short Supply day rations: seeded by the run and the day,
 * chosen from the menu's ingredients — so the Tomorrow card can name it, and
 * re-picks if the menu changes in planning. '' for an empty menu.
 */
export function shortageItem(runSeed: number, day: number, menu: readonly string[]): string {
    const ingredients = menuIngredients(menu);
    if (ingredients.length === 0) return '';
    return ingredients[hashSerializable(['short', runSeed | 0, day]) % ingredients.length];
}

/**
 * Off-the-Menu candidates (§14 day 9): the café's unlocked dishes not on the
 * menu that this room can cook ALONGSIDE the menu — a crate for every
 * ingredient, the stations and the pots.
 */
export function offMenuCandidates(
    blueprintId: string,
    appliances: readonly string[],
    menu: readonly string[],
    dishes: readonly string[],
    layout?: KitchenLayout,
): string[] {
    return dishes.filter(id => {
        const dish = getDish(id);
        if (!dish || menu.includes(id)) return false;
        const grid = compileKitchenGrid(blueprintId, appliances, [...menu, id], layout);
        return grid.missingCrates.length === 0 && dishCookableOn(dish, grid, Object.values(grid.vessels));
    });
}

export interface DayPlan {
    def: DayDef;
    chefs: number;
    start: number;
    lastOrders: number;
    end: number;
    menu: readonly string[];
    runSeed: number;
    day: number;
    blueprintId: string;
    appliances: readonly string[];
    layout?: KitchenLayout;
    /** The café's unlocked dishes. */
    dishes: readonly string[];
    grid: KitchenGrid;
    /** One group arriving at `tick` — the machine's own builder, so a rush group is an ordinary group. */
    groupAt(tick: number): Arrival;
    /** A menu dish by the schedule's weights (one draw). */
    pickDish(): string;
}

/**
 * Apply the day's modifiers to its schedule and generate the rest of its
 * state. `schedule` is edited in place and stays in tick order.
 */
export function applyDay(rng: () => number, plan: DayPlan, schedule: Arrival[]): DayToday {
    const today: DayToday = {
        outages: [],
        spills: [],
        nextSpill: 0,
        short: '',
        restockAt: 0,
        restock: 0,
        request: '',
    };
    const scale = chefScale(plan.chefs);
    for (const kind of APPLY_ORDER) {
        const mod = modOf(plan.def, kind);
        if (!mod) continue;
        switch (mod.kind) {
            case 'rush':
                rush(plan, schedule, mod, scale);
                break;
            case 'critic':
                critic(rng, plan, schedule, mod);
                break;
            case 'picky':
                picky(rng, plan, schedule, mod);
                break;
            case 'courses':
                for (const arrival of schedule) {
                    if (arrival.critic || !chance(mod.share, rng)) continue;
                    arrival.courses = arrival.order.map(() => plan.pickDish());
                }
                break;
            case 'offMenu':
                offMenu(rng, plan, schedule, mod, today);
                break;
            case 'outage':
                outage(rng, plan, mod, today);
                break;
            case 'spills':
                spills(rng, plan, mod, scale, today);
                break;
            case 'shortage': {
                today.short = shortageItem(plan.runSeed, plan.day, plan.menu);
                const stock = Math.max(1, Math.round(mod.stock * scale));
                today.restock = Math.max(1, Math.round(stock * mod.restockShare));
                today.restockAt = plan.start + secs(mod.restockAtSeconds);
                break;
            }
        }
    }
    return today;
}

/** The crate's opening stock on a Short Supply day, for this many chefs. */
export function shortageStock(def: DayDef, chefs: number): number {
    const mod = modOf(def, 'shortage');
    return mod ? Math.max(1, Math.round(mod.stock * chefScale(chefs))) : 0;
}

function sortByTick(schedule: Arrival[]): void {
    // Array.prototype.sort is stable: ties keep their generated order.
    schedule.sort((a, b) => a.tick - b.tick);
}

/** A burst of groups, then a quiet spell with nobody else walking in. */
function rush(
    plan: DayPlan,
    schedule: Arrival[],
    mod: Extract<DayModifier, { kind: 'rush' }>,
    scale: number,
): void {
    const at = plan.start + secs(mod.atSeconds);
    const window = secs(mod.windowSeconds);
    const quietUntil = at + window + secs(mod.quietSeconds);
    for (let i = schedule.length - 1; i >= 0; i--) {
        if (schedule[i].tick >= at && schedule[i].tick < quietUntil) schedule.splice(i, 1);
    }
    const groups = Math.max(1, Math.round(mod.groups * scale));
    for (let i = 0; i < groups; i++) {
        const tick = at + Math.floor((i * window) / groups);
        if (tick >= plan.lastOrders) break;
        schedule.push({ ...plan.groupAt(tick), rush: true });
    }
    sortByTick(schedule);
}

/**
 * Chatot, in beret and monocle, somewhere in the middle third of the
 * service. The critic takes the SLOT of the ordinary group nearest the drawn
 * tick (owner playtest 2026-11-15), so the schedule's gaps stay inside
 * `arrivalMinGapSeconds`…`arrivalMaxGapSeconds` and Chatot never walks in
 * stacked on another group at the door. Only a middle third with no ordinary
 * group in it inserts the critic at the drawn tick instead.
 */
function critic(
    rng: () => number,
    plan: DayPlan,
    schedule: Arrival[],
    mod: Extract<DayModifier, { kind: 'critic' }>,
): void {
    const third = Math.floor((plan.lastOrders - plan.start) / 3);
    const from = plan.start + third;
    for (let i = 0; i < mod.count; i++) {
        const tick = from + randInt(Math.max(1, third), rng);
        const arrival: Arrival = { tick, size: 1, species: ['Chatot'], order: [plan.pickDish()], critic: true };
        let slot = -1;
        schedule.forEach((other, at) => {
            if (other.rush || other.critic || other.tick < from || other.tick >= from + third) return;
            if (slot < 0 || Math.abs(other.tick - tick) < Math.abs(schedule[slot].tick - tick)) slot = at;
        });
        if (slot < 0) schedule.push(arrival);
        else schedule[slot] = { ...arrival, tick: schedule[slot].tick };
    }
    sortByTick(schedule);
}

/** A share of groups change one member's order once, while waiting for food. */
function picky(
    rng: () => number,
    plan: DayPlan,
    schedule: Arrival[],
    mod: Extract<DayModifier, { kind: 'picky' }>,
): void {
    if (plan.menu.length < 2) return;
    let left = mod.max ?? Infinity;
    for (const arrival of schedule) {
        if (left <= 0) break;
        if (arrival.critic || !chance(mod.share, rng)) continue;
        const m = randInt(arrival.size, rng);
        const others = plan.menu.filter(id => id !== arrival.order[m]);
        const dish = others[randInt(others.length, rng)];
        const after = secs(5) + randInt(secs(15), rng);
        arrival.change = { m, dish, after };
        left -= 1;
    }
}

/** A share of groups ask for today's off-menu dish; ignored, they order from the menu. */
function offMenu(
    rng: () => number,
    plan: DayPlan,
    schedule: Arrival[],
    mod: Extract<DayModifier, { kind: 'offMenu' }>,
    today: DayToday,
): void {
    const candidates = offMenuCandidates(
        plan.blueprintId,
        plan.appliances,
        plan.menu,
        plan.dishes,
        plan.layout,
    );
    if (candidates.length === 0) return;
    today.request = candidates[randInt(candidates.length, rng)];
    let left = mod.max ?? Infinity;
    for (const arrival of schedule) {
        if (left <= 0) break;
        if (arrival.critic || !chance(mod.share, rng)) continue;
        arrival.request = today.request;
        left -= 1;
    }
}

/** `count` stove outages of `seconds`, one in each equal stretch of the service. */
function outage(
    rng: () => number,
    plan: DayPlan,
    mod: Extract<DayModifier, { kind: 'outage' }>,
    today: DayToday,
): void {
    const lead = secs(mod.warnSeconds) + secs(15);
    const from = plan.start + lead;
    const span = Math.max(1, plan.lastOrders - from);
    const length = secs(mod.seconds);
    const stretch = Math.floor(span / Math.max(1, mod.count));
    for (let i = 0; i < mod.count; i++) {
        const at = from + i * stretch + randInt(Math.max(1, stretch - length), rng);
        today.outages.push(at, at + length);
    }
}

/** Puddles by the door and the aisles, one every `everySeconds` ÷ the chef scale. */
function spills(
    rng: () => number,
    plan: DayPlan,
    mod: Extract<DayModifier, { kind: 'spills' }>,
    scale: number,
    today: DayToday,
): void {
    const grid = plan.grid;
    const floor: number[] = [];
    const aisle: number[] = [];
    grid.kinds.forEach((kind, c) => {
        if (!isChefFloor(kind)) return;
        floor.push(c);
        const x = c % grid.w;
        const y = Math.floor(c / grid.w);
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                const nx = x + dx;
                const ny = y + dy;
                if (nx < 0 || ny < 0 || nx >= grid.w || ny >= grid.h) continue;
                const other = grid.kinds[ny * grid.w + nx];
                if ((other === 'path' || other === 'door') && !aisle.includes(c)) aisle.push(c);
            }
        }
    });
    const cells = aisle.length > 0 ? aisle : floor;
    if (cells.length === 0) return;
    const every = Math.max(1, Math.round(secs(mod.everySeconds) / scale));
    for (let t = plan.start + every; t < plan.end; t += every) {
        today.spills.push(t, cells[randInt(cells.length, rng)]);
    }
}
