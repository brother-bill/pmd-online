import { BALANCE } from '../../../../shared/config/balance.config';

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
 * The belly clock's scale for a leader whose slow-downs and speed-ups sum to
 * `steps` (Energy Saver, a held Stamina Band and a hearty café meal one step
 * down each, Gluttony one up): `BALANCE.bellyDrainStepScales` read at
 * `bellyDrainBaseStep + steps`, clamped to the table (Explorers of Sky's
 * index model, #6317, `docs/audit/belly-costs.md`). Whole steps, so two
 * slow-downs are the row two below, never a product of their scales.
 */
export function bellyDrainScale(steps: number): number {
    const table = BALANCE.bellyDrainStepScales;
    const at = Math.round(BALANCE.bellyDrainBaseStep + (Number.isFinite(steps) ? steps : 0));
    return table[Math.max(0, Math.min(table.length - 1, at))] ?? 1;
}

/**
 * The belly the leader pays for a linked chain of which `cast` moves went
 * off this turn (`BALANCE.linkedChainBelly`, capped at its last row): 0 for
 * a single move, then +1, +2 and +4. Whole points on top of the scaled
 * drain, so no slow-down touches it.
 */
export function linkedChainBellyCost(cast: number): number {
    const table = BALANCE.linkedChainBelly;
    if (!Number.isFinite(cast) || cast <= 0) return 0;
    return table[Math.min(table.length - 1, Math.floor(cast))] ?? 0;
}
