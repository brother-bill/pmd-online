import type { KitchenGrid } from '../../lib/kitchen/kitchen-grid';
import { griddleDish, isHeatHolder, vesselStage, vesselTimer } from '../../lib/kitchen/kitchen-machine';
import type { KitchenItem, KitchenState } from '../../lib/kitchen/kitchen-machine';
import { chopFits, dishFor, ingredientKey, plateFits, vesselFits, vesselKey } from '../../lib/kitchen/kitchen-recipes';

/**
 * Spinda's coach (R20) — the tutorial shift's instructions, one step at a
 * time, Phaser-free so `tutorial-coach.spec.ts` can walk it.
 *
 * It replaced a HUD banner that explained the whole shift in one sentence
 * and was drawn for as long as the shift ran: nothing ever took it down, and
 * at the HUD's font scale it wrapped into a block over the top counters —
 * the pan's included (playtest 2026-09-24: "the instructions card on the
 * tutorial day did not go away").
 *
 * Now the card is ONE step, read off the machine's state: what the local
 * chef is holding and what the kitchen holds decide what the next thing to
 * do is (`coachStep`). The card closes on its own the moment that step is
 * done — the state stops asking for it — and on A / E / a tap
 * (`TutorialCoach.dismiss`). Each step is shown ONCE a shift: the second
 * order does not re-explain the first, and the fry steps (`pan`, `frying`,
 * `panDone`) are the one walk through the pan the shift gives. A TIMED
 * dish (the shift's steak, 2026-11-06) cooks straight on the stove (#4264
 * item 3): `stove` instead of `pan` to put it there, and `band` instead of
 * `frying` — the ring's three bands, and taking it off in the one the
 * ticket asks for. Taken off by hand it is a cooked dish in hand (#6134),
 * and `plateCooked` says where it is plated: the rack, or a plate set down.
 */

export type CoachStep =
    | 'order'
    | 'crate'
    | 'board'
    | 'chop'
    | 'plate'
    | 'stove'
    | 'pan'
    | 'band'
    | 'frying'
    | 'panDone'
    | 'plateCooked'
    | 'serve'
    | 'bus'
    | 'wash';

/** Every step, in the order a first shift usually meets them (the i18n packs carry one line each). */
export const COACH_STEPS: readonly CoachStep[] = [
    'order',
    'crate',
    'board',
    'chop',
    'plate',
    'stove',
    'pan',
    'band',
    'frying',
    'panDone',
    'plateCooked',
    'serve',
    'bus',
    'wash',
];

/** The step's line: `story.restaurant.tutorial.coach.<step>`, with `{{interact}}` / `{{work}}` glyphs. */
export function coachKey(step: CoachStep): string {
    return `story.restaurant.tutorial.coach.${step}`;
}

/** What the local chef should do next, or null when nothing needs saying (or play has not started). */
export function coachStep(state: KitchenState, grid: KitchenGrid, self: number): CoachStep | null {
    if (state.phase !== 'service' && state.phase !== 'lastOrders') return null;
    const chef = state.chefs[self];
    if (!chef) return null;
    const menu = state.menu;
    const held = chef.held >= 0 ? state.items[chef.held] : undefined;
    const vessels = stoveVessels(state, grid);
    const readyVessel = vessels.some(v => {
        const stage = vesselStage(state, v);
        return stage === 'done' || stage === 'warning';
    });

    if (held) {
        switch (held.kind) {
            case 'ing': {
                const itemId = held.itemId ?? '';
                const via = held.via ?? [];
                if (chopFits(menu, itemId, via)) return 'board';
                const key = ingredientKey(itemId, via);
                if (griddleDish(held) !== null && vesselFits(menu, 'pan', [key])) return 'stove';
                if (vesselFits(menu, 'pan', [key]) || vesselFits(menu, 'pot', [key])) return 'pan';
                return plateFits(menu, [key]) ? 'plate' : null;
            }
            case 'plate': {
                const keys = (held.contents ?? []).map(id => componentKey(state, id));
                if (keys.length > 0 && dishFor(menu, 'plate', keys)) return 'serve';
                if (keys.length > 0) return null;
                if (readyVessel) return 'panDone';
                return boardFood(state, grid, menu) === 'plate' ? 'plate' : null;
            }
            case 'mix':
                // Lifted off the stove by hand (#6134): now it wants a plate.
                return plateFits(menu, [componentKey(state, held.id)]) ? 'plateCooked' : null;
            case 'dirty':
                return 'wash';
            default:
                return null;
        }
    }

    // Hands free: what is waiting in the kitchen, most urgent first. A timed
    // dish is plated in the band the ticket wants, not the moment it is done.
    const timed = vessels.find(v => vesselTimer(state, v) !== null && vesselStage(state, v) !== 'burnt');
    if (timed) return 'band';
    if (readyVessel) return 'panDone';
    if (vessels.some(v => vesselStage(state, v) === 'cooking')) return 'frying';
    const onBoard = boardFood(state, grid, menu);
    if (onBoard) return onBoard;
    if (grid.stations.some((station, at) => station.kind === 'sink' && (state.cells[at]?.count ?? 0) > 0)) {
        return 'wash';
    }
    if (grid.tables.some(at => (state.cells[at]?.count ?? 0) > 0)) return 'bus';
    if (state.orders.length === 0) return 'order';
    if (state.orders.some(order => !order.served)) return 'crate';
    if (state.customers.some(group => group.phase === 'waiting')) return 'order';
    return null;
}

/**
 * The card's memory across ticks: which step is up, and which are done.
 * A step is done when the state stops asking for it while it is shown, or
 * when the player dismisses it — either way it does not come back this shift.
 */
export class TutorialCoach {
    private readonly done = new Set<CoachStep>();
    private shown: CoachStep | null = null;

    /** The step on the card now, or null. */
    get current(): CoachStep | null {
        return this.shown;
    }

    /** Once per applied state. Returns the step to show. */
    update(state: KitchenState, grid: KitchenGrid, self: number): CoachStep | null {
        const step = coachStep(state, grid, self);
        if (this.shown && this.shown !== step) {
            this.done.add(this.shown);
            this.shown = null;
        }
        if (step && !this.done.has(step)) this.shown = step;
        return this.shown;
    }

    /** A / E / a tap: this card is read. */
    dismiss(): void {
        if (!this.shown) return;
        this.done.add(this.shown);
        this.shown = null;
    }
}

/** What cooks on the stoves: the pots and pans standing on them, and food straight on them. */
function stoveVessels(state: KitchenState, grid: KitchenGrid): KitchenItem[] {
    const out: KitchenItem[] = [];
    grid.stations.forEach((station, at) => {
        if (station.kind !== 'stove') return;
        const item = state.items[state.cells[at]?.holds[0] ?? -1];
        if (isHeatHolder(item)) out.push(item);
    });
    return out;
}

/** What a board's food asks for next: more chopping, the stove, a pan, or a plate. */
function boardFood(state: KitchenState, grid: KitchenGrid, menu: readonly string[]): CoachStep | null {
    let next: CoachStep | null = null;
    grid.stations.forEach((station, at) => {
        if (next || station.kind !== 'board') return;
        const item = state.items[state.cells[at]?.holds[0] ?? -1];
        if (item?.kind !== 'ing') return;
        const itemId = item.itemId ?? '';
        const via = item.via ?? [];
        if (chopFits(menu, itemId, via)) {
            next = 'chop';
            return;
        }
        const key = ingredientKey(itemId, via);
        if (griddleDish(item) !== null && vesselFits(menu, 'pan', [key])) next = 'stove';
        else if (vesselFits(menu, 'pan', [key]) || vesselFits(menu, 'pot', [key])) next = 'pan';
        else if (plateFits(menu, [key])) next = 'plate';
    });
    return next;
}

/** A plate's component as the recipe graph names it: an ingredient, or a vessel's mix. */
function componentKey(state: KitchenState, id: number): string {
    const item = state.items[id];
    if (!item) return '';
    if ((item.kind === 'mix' || item.kind === 'bottle') && item.vessel) {
        return vesselKey(item.vessel, (item.contents ?? []).map(inner => componentKey(state, inner)));
    }
    return ingredientKey(item.itemId ?? '', item.via ?? []);
}
