import type { KitchenSoundKey } from '../../../../shared/config/kitchen-sfx.config';
import type { KitchenGrid } from '../../../../shared/lib/kitchen/kitchen-grid';
import { isHeatHolder, vesselStage } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenState, VesselStage } from '../../../../shared/lib/kitchen/kitchen-machine';

/**
 * What the café's juice reacts to (doc 45 R8), diffed out of two states —
 * pure and Phaser-free, so which stove said what is a unit spec.
 *
 * The machine keeps no event list (it is a state, replayed on every client),
 * so every cue here is a DIFF: a vessel whose stage changed, a combo that
 * went up. Like `customerEvents`, `prev` is the last state the caller
 * diffed — possibly several ticks back — and everything compares ids and
 * stages, never "exactly one tick passed".
 */

/**
 * Every state a stove's vessel can be in, and each non-colour signal it
 * carries — the colour-blind audit (§6.3) as a table the code runs on.
 *
 * `glyph` is what `stations-view.ts` draws over the vessel (the flame, ✓,
 * !, smoke), `sfx` is what the FX layer plays on ENTERING the stage (a UI
 * blip or a `KITCHEN_SFX` key — the three to act on stay three distinct UI
 * blips, the audit's signal; the cooking stage's sizzle and boil are
 * `kitchenSoundCues`', per vessel), and
 * `line` is what the announcer says. A stage with a colour and none of the
 * three would be a colour-only signal; `state-signals.spec.ts` fails if one
 * appears. `Record<VesselStage, …>` makes a new stage a type error here.
 */
export const VESSEL_SIGNALS: Readonly<
    Record<VesselStage, { glyph: string; sfx: KitchenSoundKey | null; line: string | null; urgent: boolean }>
> = {
    empty: { glyph: '', sfx: null, line: null, urgent: false },
    cooking: { glyph: 'flame', sfx: null, line: null, urgent: false },
    done: { glyph: '✓', sfx: 'menuConfirm', line: 'story.restaurant.a11y.ready', urgent: false },
    warning: { glyph: '!', sfx: 'menuSelect', line: 'story.restaurant.a11y.warning', urgent: true },
    burnt: { glyph: 'smoke', sfx: 'menuCancel', line: 'story.restaurant.a11y.burnt', urgent: true },
};

/**
 * The customer's patience stages (0 content, 1 impatient, 2 cross): each
 * has a face and a word on the ticket (R7's HUD) and over the table (R5),
 * so none is told by colour alone. Kept beside the vessel table so the audit
 * spec reads one file.
 */
export const PATIENCE_SIGNALS: readonly { face: string; word: string }[] = [
    { face: ':)', word: 'story.restaurant.hud.patience.0' },
    { face: ':|', word: 'story.restaurant.hud.patience.1' },
    { face: '>:(', word: 'story.restaurant.hud.patience.2' },
];

/** One stove's vessel changed stage. */
export interface StoveCue {
    kind: 'stove';
    /** Station index of the stove. */
    station: number;
    /** 1-based stove number in the grid's scan order — what a player is told. */
    stove: number;
    /** What is cooking: a pot, a pan, or `food` straight on the stove (a steak, #4264 item 3). */
    vessel: 'pot' | 'pan' | 'food';
    stage: VesselStage;
}

/** The combo went up: a flourish over where the dish was served. */
export interface ComboCue {
    kind: 'combo';
    /** Combo in tenths (13 = ×1.3). */
    combo: number;
    /** Station index of the table the rising serve went to, or -1. */
    station: number;
}

export type FxCue = StoveCue | ComboCue;

/** The stoves, in the grid's scan order: station index → stove number (1-based). */
export function stoveNumbers(grid: Pick<KitchenGrid, 'stations'>): Map<number, number> {
    const numbers = new Map<number, number>();
    grid.stations.forEach((station, index) => {
        if (station.kind === 'stove') numbers.set(index, numbers.size + 1);
    });
    return numbers;
}

/** What cooks on each stove — a pot, a pan, or food straight on it: station index → item id. */
function vesselsOnStoves(state: KitchenState, stoves: Map<number, number>): Map<number, number> {
    const on = new Map<number, number>();
    for (const station of stoves.keys()) {
        const id = state.cells[station]?.holds[0];
        const item = id === undefined ? undefined : state.items[id];
        if (isHeatHolder(item)) on.set(station, id!);
    }
    return on;
}

/**
 * The stage changes on every stove since `prev`, plus a combo rise.
 *
 * A stage is judged per VESSEL on its stove: a pot lifted off and put back
 * is the same pot, and a pot just set down is compared against what that
 * pot was wherever it was — so moving a done stew between stoves says
 * nothing, and a pot that finishes on the tick it lands says "ready".
 * Only forward stages cue (`done`, `warning`, `burnt`); a pot emptied into
 * a plate going back to `empty` is not news.
 */
export function kitchenFxCues(grid: Pick<KitchenGrid, 'stations'>, prev: KitchenState, state: KitchenState): FxCue[] {
    const cues: FxCue[] = [];
    const stoves = stoveNumbers(grid);
    for (const [station, id] of vesselsOnStoves(state, stoves)) {
        const item = state.items[id];
        const was = prev.items[id];
        const now = vesselStage(state, item);
        const before = was ? vesselStage(prev, was) : 'empty';
        if (now === before || !isForward(before, now)) continue;
        cues.push({
            kind: 'stove',
            station,
            stove: stoves.get(station)!,
            vessel: item.kind === 'pot' || item.kind === 'pan' ? item.kind : 'food',
            stage: now,
        });
    }
    if (state.score.combo > prev.score.combo && state.score.combo > 10) {
        const servedTo = state.orders.filter(order => order.served && !prev.orders.find(o => o.id === order.id)?.served);
        cues.push({ kind: 'combo', combo: state.score.combo, station: servedTo[servedTo.length - 1]?.table ?? -1 });
    }
    return cues;
}

const ORDER: readonly VesselStage[] = ['empty', 'cooking', 'done', 'warning', 'burnt'];

function isForward(before: VesselStage, now: VesselStage): boolean {
    return (now === 'done' || now === 'warning' || now === 'burnt') && ORDER.indexOf(now) > ORDER.indexOf(before);
}
