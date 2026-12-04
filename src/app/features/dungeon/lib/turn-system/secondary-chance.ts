import { BALANCE } from '../../../../shared/config/balance.config';
import { PMD_MOVE_OVERRIDES } from '../../../../shared/lib/pokemon-data';
import type { StatusType } from '../../../../shared/types/status';

/**
 * The chance, 0 to 1, that a dex secondary of `moveId` lays `status`, before
 * Serene Grace: the move's `pmdEffectChance` row for that status when it has
 * one (every EoS flinch move has a cringe row), otherwise the dex's
 * `dexPercent`, except that a cringe with no row, a flinch move EoS never
 * had, is held to `BALANCE.nonEosCringeChanceCap`. A secondary that lays no
 * status (a stat change) passes `null` and keeps the dex chance.
 */
export function secondaryChance(moveId: string, status: StatusType | null, dexPercent: number): number {
    const own = status ? PMD_MOVE_OVERRIDES[moveId]?.pmdEffectChance?.[status] : undefined;
    if (own !== undefined) return own / 100;
    const dex = dexPercent / 100;
    return status === 'cringe' ? Math.min(dex, BALANCE.nonEosCringeChanceCap) : dex;
}
