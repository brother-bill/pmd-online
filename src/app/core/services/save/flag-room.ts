import { SAVE_LIMITS } from '@singularity/pmd-contracts';
import { RAID_CLAIM_FLAG_PREFIX } from '../../../shared/config/raid-config';
import { giftMoneyFlag } from '../grant/gift-rules';
import { guildNightRewardFlag } from '../grant/guild-night-rules';
import type { PmdRunState } from '../database/database.service';
import { suspendedRunKey } from './suspended-runs';

/**
 * The story flags of a copy of the save, never more than the server takes
 * (`SAVE_LIMITS.recordEntriesMax`): past it the whole save is refused, and a
 * player's progress stays on one device.
 *
 * Most flags are bounded by what the game defines (beats, dungeons, quests)
 * or by the roster. These are not: one is left behind each time something was
 * paid or settled, and none is ever taken out. Each is only read again while
 * the thing it speaks for could still be asked for, so the oldest go first,
 * and only as many as must. The device's own record keeps them all.
 */
const RECEIPTS = [
    // A run that is over, by its row or its settlement (but for `runs`)
    'parked.items.', 'parked.money.', 'collapse.completed.', 'collapse.penalty.',
    // Collected from the server, which does not offer them again
    RAID_CLAIM_FLAG_PREFIX, guildNightRewardFlag(0).slice(0, -1), giftMoneyFlag(''),
] as const;

const byAge = new Intl.Collator('en', { numeric: true });

export function withinFlagRoom(
    flags: Readonly<Record<string, boolean>>,
    runs: readonly PmdRunState[],
    room: number = SAVE_LIMITS.recordEntriesMax,
): Record<string, boolean> {
    let over = Object.keys(flags).length - room;
    if (over <= 0) return { ...flags };
    const live = runs.flatMap(run => [suspendedRunKey(run), run.collapseSettlementId ?? suspendedRunKey(run)]);
    const kept = { ...flags };
    for (const prefix of RECEIPTS) {
        const spent = Object.keys(flags).filter(flag => flag.startsWith(prefix) && !live.some(name => flag.endsWith(name))).sort(byAge.compare);
        for (const flag of spent.slice(0, Math.max(0, over))) {
            delete kept[flag];
            over--;
        }
    }
    return kept;
}
