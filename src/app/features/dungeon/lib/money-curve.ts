import { BALANCE } from '../../../shared/config/balance.config';

/**
 * The center of one floor Poké pile's roll, before the ±`moneyPileVariance`
 * spread (`DungeonStateManager.rollMoneyAmount`): proportional to the dungeon
 * level, with a small climb per floor below B1F. The numbers and the PMD
 * reference they follow are `BALANCE.moneyPilePerDL` and
 * `BALANCE.moneyPileDepthBonus`.
 *
 * Both inputs are held to at least 1, so a free-roam floor (DL 1) and a
 * caller that names no floor read the same as B1F of a DL 1 dungeon.
 */
export function moneyPileCenter(dungeonLevel: number, floor = 1): number {
    const dl = Math.max(1, dungeonLevel);
    const depth = Math.max(1, Math.floor(floor) || 1) - 1;
    return BALANCE.moneyPilePerDL * dl * (1 + BALANCE.moneyPileDepthBonus * depth);
}
