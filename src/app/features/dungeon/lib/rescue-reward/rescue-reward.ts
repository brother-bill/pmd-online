import { hashString } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';

/**
 * What a rescuer is paid besides the rescue's RP, kept apart from
 * `RescueService` so the wiki (and its static pages, which load it with no
 * Angular) reads the same ladder the board and a code rescue pay.
 */

/** The difficulty of a rescue in a dungeon (1–5): a fifth of the 104-dungeon chain each, deeper is harder. */
export function rescueDifficulty(dungeonIndex: number): number {
    return Math.min(5, Math.max(1, Math.ceil(dungeonIndex / 21)));
}

/**
 * Rescuer reward item by mission difficulty (doc 05 §4 "30 RP + a reward
 * item"). A CODE rescue (rescue-code.service.ts) pays the same ladder: an
 * offline rescue is worth what a board one is worth.
 */
export const RESCUE_REWARD_ITEMS = [
    'reviver_seed',
    'max_elixir',
    'protein',
    'joy_seed',
    'joy_seed',
] as const;

/**
 * The rescuer's reward item for a mission (doc 05 §4), by difficulty off
 * `RESCUE_REWARD_ITEMS`. The difficulty-1 rung's Reviver Seed is paid on one
 * mission in `BALANCE.reviverSeedSupply.rescueSeedOneIn`, picked by a hash of
 * the mission id, and `rescueStandInItem` otherwise (owner 2026-11-04). The
 * id is the job's or the code's own, so the board, a party peer and a
 * re-claim name the same item and nothing can be re-rolled.
 */
export function rescueRewardItem(difficulty: number, missionId: string): string {
    const item = RESCUE_REWARD_ITEMS[Math.min(RESCUE_REWARD_ITEMS.length, Math.max(1, difficulty)) - 1];
    if (item !== 'reviver_seed') return item;
    const supply = BALANCE.reviverSeedSupply;
    return hashString(missionId) % supply.rescueSeedOneIn === 0 ? item : supply.rescueStandInItem;
}
