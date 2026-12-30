import { dungeonNameById } from '../../config/dungeon-registry';
import { PIT_ID } from '../../config/pit-config';
import { RAID_ID } from '../../config/raid-config';

/** Where a parked run is, in the player's words: the dungeon's name, the Pit, the raid, or "a dungeon". */
export function suspendedRunPlace(dungeonId: string, t: (key: string) => string): string {
    if (dungeonId === PIT_ID) return t('save_recovery.conflict.suspended.pit');
    if (dungeonId === RAID_ID) return t('save_recovery.conflict.suspended.raid');
    return dungeonNameById(key => t(key), dungeonId) ?? t('save_recovery.conflict.suspended.unknown');
}
