import { BALANCE } from '../../../../config/balance.config';
import { ingredientName } from '../../../../config/recipes.config';
import { customerEvents } from '../../../../../core/scenes/restaurant/customers/customer-cues';
import type { CustomerLine } from '../../../../../core/scenes/restaurant/customers/customer-cues';
import { VESSEL_SIGNALS, kitchenFxCues, stoveNumbers } from '../../../../../core/scenes/restaurant/fx/fx-cues';
import { dayOf, gridOf, outageAt, vesselBand, vesselTimer } from '../../../../lib/kitchen/kitchen-machine';
import { getDish } from '../../../../config/recipes.config';
import type { KitchenState } from '../../../../lib/kitchen/kitchen-machine';
import { CAFE_NAME_DEFAULT_KEY } from '../../../../lib/kitchen/cafe-sign';

/**
 * What the café's live region says (doc 45 §6.2), diffed out of two states —
 * pure, DOM-free, and the one place that decides which change is news.
 *
 * Lines are KEYS with params, R5's `CustomerLine` shape (a param that is
 * itself translated is a nested `{ key }`), so the announcer resolves them
 * when it speaks and a language switch re-translates what is queued.
 *
 * Sources, in the order they are pushed:
 * - **customers** — R5's `customerEvents`: waves, orders, changed orders,
 *   served, impatient / about to walk out, stormed off, turned away;
 * - **stoves** — the FX layer's own cues (`kitchenFxCues`), so the sound and
 *   the sentence can never disagree about which stove: ready, about to
 *   burn (urgent), burnt (urgent); and a timed dish's band as it crosses
 *   into each ("Stove 2: the Steak is medium now"), which is its "ready";
 * - **the clock** — the day's rule as the countdown starts, doors open,
 *   one minute left, last orders, the doors closing on a room still
 *   serving, the day closed;
 * - **the day's events** (§14): a power cut coming / on / over, the rush,
 *   the critic's arrival, a spill, a crate sold out, the restock;
 * - **the sign** (R18): the host hung a new name in planning — said to every
 *   chef off the frame that carried it, so a guest hears it too.
 */

export type AnnouncerLine = CustomerLine;

/** Patience lines — the ones the *announce patience* assist silences (§6.2). */
export const PATIENCE_LINE_KEYS: ReadonlySet<string> = new Set([
    'story.restaurant.customer.line.impatient',
    'story.restaurant.customer.line.cross',
]);

const HZ = BALANCE.restaurant.tickHz;
const secondsLeft = (state: KitchenState) => Math.ceil((state.clock.end - state.tick) / HZ);
const inService = (state: KitchenState) => state.phase === 'service' || state.phase === 'lastOrders';

/**
 * The lines for everything that changed between `prev` and `state`. `prev`
 * undefined is the first state the announcer has seen (joining mid-service
 * or the scene just published): only the day's rule is news then, if the
 * countdown is on.
 */
export function kitchenAnnouncements(prev: KitchenState | undefined, state: KitchenState): AnnouncerLine[] {
    const lines: AnnouncerLine[] = [];
    if (!prev) {
        if (state.phase === 'countdown') lines.push(...dayRule(state));
        return lines;
    }
    const grid = gridOf(state);

    if (state.run && prev.run?.id === state.run.id && state.run.sign !== prev.run.sign) {
        lines.push({
            key: 'story.restaurant.sign.hung',
            params: { name: state.run.sign ?? { key: CAFE_NAME_DEFAULT_KEY } },
        });
    }

    // The clock first: "the doors are open" should lead the first order.
    if (state.phase === 'countdown' && prev.phase !== 'countdown') lines.push(...dayRule(state));
    if (state.phase === 'service' && prev.phase === 'countdown') {
        lines.push({ key: 'story.restaurant.a11y.open', params: {} });
    }
    if (inService(state) && inService(prev) && secondsLeft(prev) > 60 && secondsLeft(state) <= 60) {
        lines.push({ key: 'story.restaurant.hud.oneMinute', params: {} });
    }
    if (state.phase === 'lastOrders' && prev.phase !== 'lastOrders') {
        lines.push({ key: 'story.restaurant.hud.lastOrders', params: {} });
    }
    // The clock ran out with customers still in: the room empties before the day closes.
    if (state.phase === 'lastOrders' && prev.tick < prev.clock.end && state.tick >= state.clock.end) {
        lines.push({ key: 'story.restaurant.hud.closing', params: {} });
    }
    if (state.phase === 'ended' && prev.phase !== 'ended') {
        lines.push({ key: 'story.restaurant.a11y.closed', params: {} });
    }

    const bands = bandLines(grid, prev, state);
    for (const cue of kitchenFxCues(grid, prev, state)) {
        if (cue.kind !== 'stove') continue;
        const signal = VESSEL_SIGNALS[cue.stage];
        if (!signal.line) continue;
        // A timed dish's first band says it more precisely than "ready".
        if (cue.stage === 'done' && bands.stoves.has(cue.station)) continue;
        lines.push({
            key: signal.line,
            params: { stove: cue.stove, vessel: { key: `story.restaurant.a11y.vessel.${cue.vessel}` } },
            urgent: signal.urgent || undefined,
        });
    }

    lines.push(...bands.lines);
    lines.push(...dayEvents(grid, prev, state));
    lines.push(...customerEvents(grid, prev, state).lines);
    return lines;
}

/** A timed dish crossing into a band on its stove: rare, medium, well done (burnt is the stove's own line). */
function bandLines(
    grid: ReturnType<typeof gridOf>,
    prev: KitchenState,
    state: KitchenState,
): { lines: AnnouncerLine[]; stoves: Set<number> } {
    const lines: AnnouncerLine[] = [];
    const stoves = new Set<number>();
    for (const [station, stove] of stoveNumbers(grid)) {
        const item = state.items[state.cells[station]?.holds[0] ?? -1];
        const was = item ? prev.items[item.id] : undefined;
        if (!item || !was || prev.cells[station]?.holds[0] !== item.id) continue;
        const band = vesselBand(state, item);
        const before = vesselBand(prev, was);
        if (band === null || before === null || band <= before || band < 0 || band > 2) continue;
        const timer = vesselTimer(state, item)!;
        const dish = getDish(timer.dish);
        const word = (dish?.doneness as readonly string[] | undefined)?.[band];
        if (!dish || !word) continue;
        stoves.add(station);
        lines.push({
            key: 'story.restaurant.a11y.doneness',
            params: { stove, dish: { key: dish.nameKey }, done: { key: `story.restaurant.doneness.${word}` } },
        });
    }
    return { lines, stoves };
}

/** "Day 3 — Power Cut: the stoves go out twice…" — a run's rule, as its countdown starts. */
function dayRule(state: KitchenState): AnnouncerLine[] {
    const def = dayOf(state);
    if (!def || !state.run) return [];
    return [
        {
            key: 'story.restaurant.a11y.dayRule',
            params: { day: state.run.day, title: { key: def.titleKey }, rule: { key: def.ruleKey } },
        },
    ];
}

/** The day's modifiers as they happen (§14, doc 45 §17's amendment to R8). */
function dayEvents(grid: ReturnType<typeof gridOf>, prev: KitchenState, state: KitchenState): AnnouncerLine[] {
    const def = dayOf(state);
    if (!def || !inService(state)) return [];
    const lines: AnnouncerLine[] = [];
    const has = (kind: string) => def.mods.some(mod => mod.kind === kind);

    if (has('outage')) {
        const was = outageAt(prev);
        const now = outageAt(state);
        if (now !== was) {
            if (now === 'warn') lines.push({ key: 'story.restaurant.a11y.outageWarn', params: {}, urgent: true });
            else if (now === 'out') lines.push({ key: 'story.restaurant.a11y.outage', params: {}, urgent: true });
            else if (was === 'out') lines.push({ key: 'story.restaurant.a11y.outageOver', params: {} });
        }
    }

    const before = new Set(prev.customers.map(group => group.id));
    const arrived = state.customers.filter(group => !before.has(group.id));
    if (arrived.some(group => group.rush) && !prev.customers.some(group => group.rush)) {
        lines.push({ key: 'story.restaurant.a11y.rush', params: {} });
    }
    if (arrived.some(group => group.critic)) {
        lines.push({ key: 'story.restaurant.a11y.critic', params: {} });
    }

    if ((state.puddles?.length ?? 0) > (prev.puddles?.length ?? 0)) {
        lines.push({ key: 'story.restaurant.a11y.spill', params: {} });
    }

    if (has('shortage')) {
        let restocked = false;
        grid.stations.forEach((station, index) => {
            if (station.kind !== 'crate') return;
            const was = prev.cells[index]?.count ?? 0;
            const now = state.cells[index]?.count ?? 0;
            if (was > 0 && now === 0) {
                const item = ingredientName(station.crate);
                lines.push({ key: 'story.restaurant.a11y.soldOut', params: { item } });
            }
            if (now > was) restocked = true;
        });
        if (restocked) lines.push({ key: 'story.restaurant.a11y.restock', params: {} });
    }
    return lines;
}
