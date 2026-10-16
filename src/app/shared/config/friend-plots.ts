import { FRIEND_PLOT_CONFIG } from '@singularity/pmd-contracts';
import { MODEL_HOMES } from './model-homes';
import type { ModelHome } from './model-homes';

/**
 * The three friend-plot slots beside every home (design doc 22 §3.1, §6.4,
 * ticket #2018), as the plot scene stands them up.
 *
 * Each slot is one of the three model homes until somebody buys it: slot
 * `n` keeps `MODEL_HOMES[n]` as its **show home** behind a "For sale" sign,
 * and a sold slot is the friend's lot behind a sign with their name on it.
 *
 * A slot's sign stands on the terrain map's own `plot_<n>` station point,
 * the same "Stations" layer the base's `house`, `sign` and `pond` come from
 * (`terrain-registry.ts`), so a slot the map does not carry is simply not
 * drawn rather than parked at a guessed coordinate.
 */

/** Slot numbers, in order — exactly one per server slot. */
export const FRIEND_PLOT_SLOTS: readonly number[] = Array.from(
    { length: FRIEND_PLOT_CONFIG.maxPlotsPerHome },
    (_, slot) => slot,
);

/** A slot's walk-up key on the plot scene. */
export type FriendPlotKey = `plot-${number}`;

export function friendPlotKey(slot: number): FriendPlotKey {
    return `plot-${slot}`;
}

/** The slot a walk-up key names, or null for every other anchor. */
export function friendPlotSlotOf(key: string): number | null {
    const match = /^plot-(\d+)$/.exec(key);
    if (!match) return null;
    const slot = Number(match[1]);
    return FRIEND_PLOT_SLOTS.includes(slot) ? slot : null;
}

/** The terrain map's station point a slot's sign stands on. */
export function friendPlotStation(slot: number): string {
    return `plot_${slot}`;
}

/** The slot a map station names (`plot_<n>`), or null. */
export function friendPlotSlotOfStation(name: string): number | null {
    const match = /^plot_(\d+)$/.exec(name);
    return match ? friendPlotSlotOf(`plot-${match[1]}`) : null;
}

/** What an unsold slot keeps standing: the model home of the same index. */
export function showHomeFor(slot: number): ModelHome {
    return MODEL_HOMES[slot % MODEL_HOMES.length];
}
