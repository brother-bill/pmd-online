import type { RaidWeek } from '@singularity/pmd-contracts';
import { getDungeonById } from '../../features/dungeon/config/dungeon-registry';
import { PIT_ID, PIT_NAME } from '../../features/dungeon/config/pit-config';
import { RAID_ID } from '../../features/dungeon/config/raid-config';
import { TUTORIAL_DUNGEON_ID, tutorialDungeonDef } from '../../features/story/config/tutorial.config';

/**
 * Display name for any id a run-state doc or SOS can carry. The pit and the
 * weekly raid live outside DUNGEON_REGISTRY (their ids are run-mode markers,
 * not registry entries), so resolving through getDungeonById alone leaks raw
 * ids like 'weekly-raid' into player-facing messages. Same "<boss> Raid"
 * shape as raidDungeonDef's displayName.
 */
export function runDisplayName(dungeonId: string, week: RaidWeek): string {
    if (dungeonId === TUTORIAL_DUNGEON_ID) return tutorialDungeonDef().displayName;
    if (dungeonId === PIT_ID) return PIT_NAME;
    if (dungeonId === RAID_ID) return `${week.boss} Raid`;
    return getDungeonById(dungeonId)?.displayName ?? dungeonId;
}
