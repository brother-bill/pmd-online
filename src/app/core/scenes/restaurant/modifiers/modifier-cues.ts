import { BALANCE } from '../../../../shared/config/balance.config';
import type { KitchenGrid } from '../../../../shared/lib/kitchen/kitchen-grid';
import { dayOf, gridOf, outageAt } from '../../../../shared/lib/kitchen/kitchen-machine';
import type { KitchenState } from '../../../../shared/lib/kitchen/kitchen-machine';
import { modOf } from '../../../../shared/lib/kitchen/kitchen-modifiers';

/**
 * What the world shows of the day's rule (doc 45 §14, R15's `modifiers/`),
 * derived from the machine's state and nothing else — so every client draws
 * the same flicker, the same puddles and the same crowd, and a wrong cue is a
 * wrong derivation, testable without Phaser.
 *
 * The machine already RUNS every modifier (R10); this is only how each one
 * reads in the room:
 *
 * - **Power cut** — the stoves flicker in the warning, then go dark.
 * - **Rainy day** — the puddles, how wet each still is, and any mopping.
 * - **The mop** — on its stand, or in a chef's hands.
 * - **Short supply** — the rationed crate's count, and "sold out" at 0.
 * - **Pelipper** — flying in with the restock, then the crate's pop.
 * - **Lunch rush** — a crowd gathering at the door, then pouring in.
 */

const R = BALANCE.restaurant;
const secs = (seconds: number) => Math.round(seconds * R.tickHz);

/** How long before the restock tick Pelipper is on its way, and how long the pop lingers. */
export const RESTOCK_FLIGHT_TICKS = secs(3);
export const RESTOCK_POP_TICKS = secs(2);
/** How long the crowd gathers at the door before a rush pours in. */
export const RUSH_WARN_TICKS = secs(5);

export interface PuddleCue {
    c: number;
    /** 1 = just tracked in, → 0 as it dries. */
    wet: number;
    /** Mop work done, 0…1. */
    mop: number;
}

export interface CrateCue {
    c: number;
    count: number;
    soldOut: boolean;
}

export interface RestockCue {
    /** The rationed crate's cell. */
    c: number;
    /** Flying in (`t` 0 → 1 along the way), or landed (`t` 0 → 1 of the pop). */
    phase: 'incoming' | 'landed';
    t: number;
}

export interface RushCue {
    /** Gathering at the door, or pouring in. */
    phase: 'soon' | 'on';
    /** 0 → 1 through that phase. */
    t: number;
}

export interface ModifierCues {
    outage: 'out' | 'warn' | null;
    /** Every stove's cell — the cut takes them all. */
    stoves: number[];
    puddles: PuddleCue[];
    /** Every mop stand: its cell, and whether the mop is home. */
    mops: { c: number; home: boolean }[];
    /** Roster indices of chefs holding the mop. */
    mopHeldBy: number[];
    crate: CrateCue | null;
    restock: RestockCue | null;
    rush: RushCue | null;
}

export const NO_CUES: ModifierCues = {
    outage: null,
    stoves: [],
    puddles: [],
    mops: [],
    mopHeldBy: [],
    crate: null,
    restock: null,
    rush: null,
};

/** A day is being served — outside it (planning, a closed door) the world is quiet. */
function inService(state: KitchenState): boolean {
    return state.phase === 'countdown' || state.phase === 'service' || state.phase === 'lastOrders';
}

export function modifierCues(state: KitchenState, grid: KitchenGrid = gridOf(state)): ModifierCues {
    const mops: ModifierCues['mops'] = [];
    const stoves: number[] = [];
    let crate: CrateCue | null = null;
    const short = state.run?.today?.short ?? '';
    for (let at = 0; at < grid.stations.length; at++) {
        const station = grid.stations[at];
        if (station.kind === 'stove') stoves.push(station.c);
        if (station.kind === 'mop') mops.push({ c: station.c, home: (state.cells[at]?.count ?? 0) > 0 });
        if (short && station.kind === 'crate' && station.crate === short && !crate) {
            const count = state.cells[at]?.count ?? 0;
            crate = { c: station.c, count, soldOut: count <= 0 };
        }
    }
    const mopHeldBy = state.chefs.flatMap((chef, i) => (state.items[chef.held]?.kind === 'mop' ? [i] : []));

    const def = dayOf(state);
    if (!def || !state.run || !inService(state)) {
        return { ...NO_CUES, mops, mopHeldBy };
    }
    const today = state.run.today;
    const tick = state.tick;

    const spills = modOf(def, 'spills');
    const dry = Math.max(1, secs(spills?.drySeconds ?? 1));
    const mopWork = Math.max(1, secs(spills?.mopSeconds ?? 1));
    const puddles = (state.puddles ?? []).map(p => ({
        c: p.c,
        wet: Math.max(0, Math.min(1, (p.dry - tick) / dry)),
        mop: Math.max(0, Math.min(1, p.mop / mopWork)),
    }));

    let restock: RestockCue | null = null;
    if (today?.short && today.restockAt > 0 && crate) {
        const at = today.restockAt;
        const { c } = crate;
        if (tick >= at - RESTOCK_FLIGHT_TICKS && tick < at) {
            restock = { c, phase: 'incoming', t: 1 - (at - tick) / RESTOCK_FLIGHT_TICKS };
        } else if (tick >= at && tick < at + RESTOCK_POP_TICKS) {
            restock = { c, phase: 'landed', t: (tick - at) / RESTOCK_POP_TICKS };
        }
    }

    let rush: RushCue | null = null;
    const rushMod = modOf(def, 'rush');
    if (rushMod) {
        const at = state.clock.start + secs(rushMod.atSeconds);
        const window = Math.max(1, secs(rushMod.windowSeconds));
        if (tick >= at - RUSH_WARN_TICKS && tick < at) {
            rush = { phase: 'soon', t: 1 - (at - tick) / RUSH_WARN_TICKS };
        } else if (tick >= at && tick < at + window) {
            rush = { phase: 'on', t: (tick - at) / window };
        }
    }

    return {
        outage: modOf(def, 'outage') ? outageAt(state) : null,
        stoves,
        puddles,
        mops,
        mopHeldBy,
        crate,
        restock,
        rush,
    };
}
