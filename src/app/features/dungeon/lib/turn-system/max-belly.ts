import { BALANCE } from '../../../../shared/config/balance.config';
import { heldBellyDrainScale } from '../../../../shared/config/item-registry';

/**
 * The run's max belly on a floor: `base` (100, Survivalist's tenth, Well
 * rested's and a café meal's bonus) plus what apples eaten with the belly
 * full have raised it by this run (`raise`, the store's `maxBellyRaise`,
 * owner 2026-12-06). The raise only fills the room up to
 * `BALANCE.maxBellyCeiling`, and never lowers a `base` already above it.
 * Recomputed on every floor build, so a leader switch that changes `base`
 * keeps the total under the ceiling.
 */
export function floorMaxBelly(base: number, raise: number): number {
    const room = Math.max(0, BALANCE.maxBellyCeiling - base);
    return base + Math.min(Math.max(0, raise), room);
}

/**
 * The belly clock's scale for the leader: the smallest of Energy Saver's
 * (`iqScale`, already folded with a hearty café meal by
 * `cafeMealBellyDrainScale`) and the held Stamina Band's. The larger
 * slow-down wins, never their product, so no pair halves the halved rate.
 */
export function leaderBellyDrainScale(iqScale: number, heldItemId: string | null | undefined): number {
    return Math.min(iqScale, heldBellyDrainScale(heldItemId));
}
