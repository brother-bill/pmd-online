import { getDish } from '../../../../shared/config/cafe/recipes.config';
import type { KitchenGrid } from '../../lib/kitchen/kitchen-grid';
import { ingredientParamText, isIngredientParam } from '../../lib/kitchen/ingredient-text';
import type { IngredientParam } from '../../lib/kitchen/ingredient-text';
import { patienceStage } from '../../lib/kitchen/kitchen-machine';
import type { CustomerState, KitchenState, Order } from '../../lib/kitchen/kitchen-machine';

/**
 * What the customer layer shows, derived from the machine's state (doc 45
 * §1.3, §6.2) — pure, Phaser-free, and the only place that decides it.
 *
 * Everything is read GENERICALLY off `KitchenState`, never off a special
 * case, so the run's day modifiers (§14) need no customer code of their own:
 * a picky eater whose dish changes gets a new bubble because the bubble is
 * keyed by its dish; a group that waves twice (courses) waves twice because
 * a wave is "this group is `waiting`"; a sold-out re-order is a changed dish.
 */

/** A group whose patience is visibly running (the meter and the face). */
const PATIENT_PHASES: ReadonlySet<CustomerState['phase']> = new Set(['queue', 'waiting', 'ordered']);

/**
 * The number a table goes by — on the bubble's live-region line here, and
 * on the ticket rail (R7), so the two always agree. 1-based, in the grid's
 * scan order (`KitchenGrid.tables`), which every client derives the same.
 */
export function tableNumber(grid: Pick<KitchenGrid, 'tables'>, station: number): number {
    return grid.tables.indexOf(station) + 1;
}

/** One bubble over one customer's head. */
export type BubbleCue =
    /** Seated and waving: come and take the order (§1.3 step 3). */
    | { kind: 'wave' }
    /** The order is taken and not yet on the table — a timed dish with its band's word key (`done`). */
    | { kind: 'order'; dish: string; done?: string }
    /** Stormed off (§1.3 step 6), shown all the way to the door. */
    | { kind: 'cross' };

/** A stable identity for a bubble: a new signature is a new bubble (and a new pop). */
export function bubbleSignature(cue: BubbleCue): string {
    return cue.kind === 'order' ? `order:${cue.dish}${cue.done ? `:${cue.done}` : ''}` : cue.kind;
}

/**
 * Each member's bubble, index-parallel to `group.members`; `null` is no
 * bubble.
 *
 * - A group waiting to order waves ONCE, over its first member — a pair is
 *   one table and one `!`.
 * - An ordered group shows each member's own open dish over their own head,
 *   matched as a multiset (a pair who both want Oran Stew has two orders of
 *   it, and serving one clears one bubble).
 * - A group walking out cross shows it on the first member.
 */
export function bubblesFor(group: CustomerState, orders: readonly Order[]): (BubbleCue | null)[] {
    const none = group.members.map((): BubbleCue | null => null);
    switch (group.phase) {
        case 'waiting':
            none[0] = { kind: 'wave' };
            return none;
        case 'ordered': {
            const open = orders.filter(o => o.group === group.id && !o.served);
            return group.members.map(member => {
                const at = open.findIndex(o => o.dish === member.dish);
                if (at < 0) return null;
                const [order] = open.splice(at, 1);
                const done = donenessKey(order);
                return done ? { kind: 'order', dish: member.dish, done } : { kind: 'order', dish: member.dish };
            });
        }
        case 'leaving':
            if (group.angry) none[0] = { kind: 'cross' };
            return none;
        default:
            return none;
    }
}

/** The patience meter over a group, or null when their patience is not running. */
export interface PatienceCue {
    /** 0…1 of the current stage's patience left. */
    fraction: number;
    /** 0 content, 1 impatient, 2 cross — the face (§6.3: never colour alone). */
    stage: 0 | 1 | 2;
}

/** The meter over a group, or null — including under the relaxed assist, where patience never runs out. */
export function patienceFor(group: CustomerState, relaxed: boolean): PatienceCue | null {
    if (relaxed || !PATIENT_PHASES.has(group.phase) || group.patienceMax <= 0) return null;
    return {
        fraction: Math.max(0, Math.min(1, group.patience / group.patienceMax)),
        stage: patienceStage(group),
    };
}

/**
 * A line for the screen reader (§6.2) — the same thing the bubbles show,
 * said in words. `dish` params are i18n KEYS (a nested line, doc 30 §1.7's
 * rule), resolved at render time by `resolveCustomerLine`, so a language
 * switch re-translates rather than freezes them.
 *
 * R5 derives the lines; R8's announcer speaks them (rate limit, queueing).
 */
export interface CustomerLine {
    key: string;
    params: Record<string, string | number | { key: string } | IngredientParam>;
    /** Jump the announcer's queue (only a customer about to walk out). */
    urgent?: boolean;
}

/** What changed between two applied ticks, as the layer and the announcer see it. */
export interface CustomerEvents {
    lines: CustomerLine[];
    /** Orders that went onto a table this tick: where, and what they paid (pay + tip). */
    served: { table: number; order: Order }[];
}

const dishKey = (dish: string): { key: string } => ({ key: getDish(dish)?.nameKey ?? dish });

/** A timed dish's ordered band as its word key (`story.restaurant.doneness.<band>`); undefined for any other order. */
export function donenessKey(order: Pick<Order, 'dish' | 'done'>): string | undefined {
    const words = getDish(order.dish)?.doneness;
    return words && order.done !== undefined && words[order.done] ? `story.restaurant.doneness.${words[order.done]}` : undefined;
}

/**
 * Diff two states into the events the view reacts to.
 *
 * `prev` is the last state the caller diffed, which may be more than one
 * tick back (a runner frame can catch up several): everything here compares
 * ids and flags, never "exactly one tick passed". The caller diffs each
 * state once, so each event is seen once.
 */
export function customerEvents(
    grid: Pick<KitchenGrid, 'tables'>,
    prev: KitchenState,
    state: KitchenState,
): CustomerEvents {
    const lines: CustomerLine[] = [];
    const served: CustomerEvents['served'] = [];
    const before = new Map(prev.customers.map(group => [group.id, group]));
    const table = (station: number) => tableNumber(grid, station);

    for (const group of state.customers) {
        const was = before.get(group.id);
        if (group.phase === 'waiting' && was?.phase !== 'waiting') {
            lines.push({ key: 'story.restaurant.customer.line.wave', params: { table: table(group.table) } });
        }
        if (group.angry && !was?.angry) {
            // `leaveTable` has already cleared `table`: the number is the one they sat at.
            const at = was && was.table >= 0 ? table(was.table) : 0;
            lines.push({
                key: at > 0 ? 'story.restaurant.customer.line.stormed' : 'story.restaurant.customer.line.stormedQueue',
                params: { table: at },
                urgent: true,
            });
        }
        if (was && group.phase === was.phase && PATIENT_PHASES.has(group.phase) && group.table >= 0) {
            const now = patienceStage(group);
            if (now > patienceStage(was)) {
                lines.push({
                    key: now === 2 ? 'story.restaurant.customer.line.cross' : 'story.restaurant.customer.line.impatient',
                    params: { table: table(group.table) },
                    urgent: now === 2,
                });
            }
        }
    }

    const ordersBefore = new Map(prev.orders.map(order => [order.id, order]));
    for (const order of state.orders) {
        const was = ordersBefore.get(order.id);
        const done = donenessKey(order);
        if (!was) {
            lines.push(
                done
                    ? { key: 'story.restaurant.customer.line.orderDone', params: { table: table(order.table), dish: dishKey(order.dish), done: { key: done } } }
                    : { key: 'story.restaurant.customer.line.order', params: { table: table(order.table), dish: dishKey(order.dish) } },
            );
            continue;
        }
        if (was.dish !== order.dish) {
            lines.push(
                done
                    ? { key: 'story.restaurant.customer.line.changedDone', params: { table: table(order.table), dish: dishKey(order.dish), done: { key: done } } }
                    : { key: 'story.restaurant.customer.line.changed', params: { table: table(order.table), dish: dishKey(order.dish) } },
            );
        }
        if (order.served && !was.served) {
            served.push({ table: order.table, order });
            const amount = order.pay + order.tip;
            // A timed dish in the wrong band still feeds them — for less, and they say so.
            lines.push(
                done && (order.miss ?? 0) > 0
                    ? { key: 'story.restaurant.customer.line.servedMiss', params: { table: table(order.table), dish: dishKey(order.dish), done: { key: done }, amount } }
                    : { key: 'story.restaurant.customer.line.served', params: { table: table(order.table), dish: dishKey(order.dish), amount } },
            );
        }
    }

    // Lost customers who never had a group (a full door turned them away).
    const stormed = state.customers
        .filter(group => group.angry && !before.get(group.id)?.angry)
        .reduce((sum, group) => sum + group.members.length, 0);
    const turnedAway = state.score.lost - prev.score.lost - stormed;
    if (turnedAway > 0) {
        lines.push({ key: 'story.restaurant.customer.line.turnedAway', params: { count: turnedAway }, urgent: true });
    }
    return { lines, served };
}

/** Resolve a line (and its nested dish keys and ingredients) through the scene's translator. */
export function resolveCustomerLine(
    line: CustomerLine,
    t: (key: string, params?: Record<string, string>) => string,
): string {
    const params: Record<string, string> = {};
    for (const [name, value] of Object.entries(line.params)) {
        if (isIngredientParam(value)) params[name] = ingredientParamText(value, t);
        else params[name] = typeof value === 'object' ? t(value.key) : String(value);
    }
    return t(line.key, params);
}
