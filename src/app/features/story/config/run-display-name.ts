import type { RaidWeek } from '@singularity/pmd-contracts';
import { dungeonName, dungeonNameById, type DungeonNameTranslate } from '../../../shared/config/dungeon-registry';
import { PIT_ID, PIT_NAME } from '../../../shared/config/pit-config';
import { RAID_ID } from '../../../shared/config/raid-config';
import { TUTORIAL_DUNGEON_ID, tutorialDungeonDef } from './tutorial.config';

/**
 * Display name for any id a run-state doc or SOS can carry. The pit and the
 * weekly raid live outside DUNGEON_REGISTRY (their ids are run-mode markers,
 * not registry entries), so resolving through getDungeonById alone leaks raw
 * ids like 'weekly-raid' into player-facing messages. Same "<boss> Raid"
 * shape as raidDungeonDef's displayName. A registry dungeon's name goes
 * through `translate` (`dungeonName`); without one it is the English.
 */
export function runDisplayName(dungeonId: string, week: RaidWeek, translate: DungeonNameTranslate = key => key): string {
    if (dungeonId === TUTORIAL_DUNGEON_ID) return dungeonName(translate, tutorialDungeonDef());
    if (dungeonId === PIT_ID) return PIT_NAME;
    if (dungeonId === RAID_ID) return `${week.boss} Raid`;
    return dungeonNameById(translate, dungeonId) ?? dungeonId;
}
