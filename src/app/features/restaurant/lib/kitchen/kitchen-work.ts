import { BALANCE } from '../../../../shared/config/balance.config';
import type { ChefState, KitchenItem, ScoreTally } from './kitchen-machine';
import { chopTicks } from './kitchen-recipes';

/**
 * Hands-on cooking (doc 45 §16.2) — the chop stroke and the stove's done
 * window, as the pure step `kitchen-machine.ts` calls. Integers only, off the
 * RNG, and nothing here reads a clock but the machine's own `tick`.
 *
 * **Chopping is counted in strokes, not seconds.** An ingredient needs
 * `chopStrokes` of them (R1's chop seconds ÷ `strokeSeconds`, rounded up —
 * `apple_red` 6, gummis 4, `big_apple` 10; the Kecleon knife 5, 3 and 7).
 * A board's progress is kept in QUARTER-TICKS so every way of chopping adds
 * whole numbers to the same bar:
 *
 * - **Hold** (the assist, and R1's `wk on: 1`): 4 a tick — one stroke's worth
 *   every `minStrokeTicks`, which is R1's rate exactly (30 ticks for an apple).
 * - **A stroke**: 4 quarters × `minStrokeTicks`, or 5 quarters IN THE GROOVE
 *   (its sender-measured gap within ± `grooveToleranceTicks` of the previous
 *   stroke's gap) — a bonus, never a penalty.
 *
 * **Strokes are rate-capped on the tick they APPLY**, never on the tick they
 * arrive: one applies per `minStrokeTicks`, faster ones queue (at most
 * `strokeQueueMax`) and apply later, and a stroke past a full queue is the
 * only one ever dropped. So a network burst of strokes is smoothed rather
 * than lost, mashing is no faster than a steady chop, and the best case is
 * 1.25× the hold rate. The groove is judged on the sender's `g`, not on host
 * arrival ticks, so jitter on a remote chef's link cannot cost them the bonus;
 * a forged `g` can win at most the 1.25× a real rhythm wins (§16.2 accepts
 * that as owner-authoritative, like pay).
 *
 * **Alternation**: a stroke in the same direction as the last does nothing —
 * the knife has to come back up. The first stroke of an engagement is never
 * in the groove (it has no gap to match).
 *
 * **Gripping.** `wk on: 2` engages a board with the knife in hand: the board
 * moves on strokes only. `wk on: 1` is hold-to-chop. A stroke on a hold
 * engagement converts it to a grip, so holding and stroking at once never
 * stacks past the cap. Everything here is dropped when the chef lets go of
 * the board (`clearStroke`): the queue does not follow a chef to the next one.
 */

const R = BALANCE.restaurant;

/** Quarters in one ordinary stroke — and quarter-ticks a HOLD adds per tick. */
export const STROKE_QUARTERS = 4;

/** Quarter-ticks one ordinary stroke is worth (= one stroke's worth of holding). */
export const STROKE_WORK = STROKE_QUARTERS * R.minStrokeTicks;

/** The largest gap a stroke may report, ticks (10 s) — a sender clamps to it, the parse gate refuses past it. */
export const STROKE_GAP_MAX = 200;

/** A stroke's direction: `KitchenDir`'s up (1) or down (5). */
export type StrokeDir = 1 | 5;

/**
 * The knife in a chef's hand while they grip a board. Absent on a chef who
 * is not chopping by strokes, so a hold-only service hashes without it.
 */
export interface StrokeState {
    /** 1: the board moves on strokes only (hold-to-chop is off for this engagement). */
    grip: 0 | 1;
    /** The last direction stroked, 1 up / 5 down; 0 before the first. */
    d: 0 | StrokeDir;
    /** The last stroke's sender-measured gap, ticks; -1 while it had no predecessor. */
    g: number;
    /** The tick a stroke last applied; -1 before the first. */
    at: number;
    /** Strokes waiting on the rate cap, in quarters (4, or 5 in the groove), oldest first. */
    q: number[];
}

// ─── how much chopping ───

/** Strokes `item` takes on a board (§16.2): R1's chop ticks ÷ one stroke's ticks, rounded up. */
export function chopStrokes(item: string, appliances: readonly string[]): number {
    return Math.max(1, Math.ceil(chopTicks(item, appliances) / R.minStrokeTicks));
}

/** A board's progress, in quarter-ticks, at which `item` is chopped. */
export function chopWork(item: string, appliances: readonly string[]): number {
    return chopStrokes(item, appliances) * STROKE_WORK;
}

/** Whole strokes' worth of progress — the notches the board's ring fills. */
export function chopNotches(progress: number): number {
    return Math.floor(progress / STROKE_WORK);
}

// ─── the knife ───

/** Grip the knife: this engagement moves on strokes only. */
export function gripStroke(chef: ChefState): StrokeState {
    if (!chef.stroke) chef.stroke = { grip: 1, d: 0, g: -1, at: -1, q: [] };
    chef.stroke.grip = 1;
    return chef.stroke;
}

/** Let go of the board: the rhythm, the queue and the grip go with it. */
export function clearStroke(chef: ChefState): void {
    if (chef.stroke) delete chef.stroke;
}

function ready(stroke: StrokeState, tick: number): boolean {
    return stroke.at < 0 || tick - stroke.at >= R.minStrokeTicks;
}

/**
 * One `st` intent from a chef ENGAGED at the board it names (the caller has
 * checked that). Judges alternation and the groove and queues the stroke;
 * `workBoard` applies it on a tick the cap allows. Returns false for a stroke
 * that did nothing (a repeat, or past a full queue).
 */
export function receiveStroke(chef: ChefState, tick: number, d: StrokeDir, g: number): boolean {
    const stroke = gripStroke(chef);
    if (d === stroke.d) return false;
    const first = stroke.d === 0;
    stroke.d = d;
    const groove = !first && stroke.g >= 0 && Math.abs(g - stroke.g) <= R.grooveToleranceTicks;
    stroke.g = first ? -1 : g;
    // One stroke may apply this very tick if the cap allows; up to `strokeQueueMax` wait behind it.
    const room = R.strokeQueueMax + (ready(stroke, tick) ? 1 : 0);
    if (stroke.q.length >= room) return false;
    stroke.q.push(groove ? R.grooveQuarters : STROKE_QUARTERS);
    return true;
}

/**
 * One tick of a chef at a board holding a choppable `item`: hold adds its 4,
 * a grip applies the next queued stroke if the cap allows. Returns true when
 * the ingredient is chopped (the caller adds `chop` and lets go).
 */
export function workBoard(
    chef: ChefState,
    item: KitchenItem,
    tick: number,
    appliances: readonly string[],
    tally: ScoreTally,
): boolean {
    const stroke = chef.stroke;
    if (stroke?.grip) {
        if (stroke.q.length === 0 || !ready(stroke, tick)) return false;
        const quarters = stroke.q.shift()!;
        stroke.at = tick;
        item.progress += quarters * R.minStrokeTicks;
        tally.strokes += 1;
    } else {
        item.progress += STROKE_QUARTERS;
    }
    return item.progress >= chopWork(item.itemId ?? '', appliances);
}

// ─── the stove's done window ───

/**
 * Ticks past done at which a pot or pan WARNS and BURNS (§16.2): the window
 * is `potDoneWindowSeconds` / `panDoneWindowSeconds` × `plate_warmer` × the
 * burn assist, and the warning is its last 40%. Null: the assist is off and
 * nothing burns.
 */
export function doneWindow(
    kind: 'pot' | 'pan',
    appliances: readonly string[],
    burnAssist: number,
): { warn: number; burn: number } | null {
    if (burnAssist === 0) return null;
    const warmer = appliances.includes('plate_warmer') ? R.upgrades.plate_warmer.doneWindowMult : 1;
    const seconds = kind === 'pot' ? R.potDoneWindowSeconds : R.panDoneWindowSeconds;
    const burn = Math.max(1, Math.round(seconds * warmer * burnAssist * R.tickHz));
    return { warn: Math.round(burn * R.doneWarnFraction), burn };
}
