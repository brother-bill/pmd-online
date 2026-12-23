import { RAID_FLOORS } from '@singularity/pmd-contracts';
import type { RaidWeek } from '@singularity/pmd-contracts';
export type { RaidWeek } from '@singularity/pmd-contracts';
import { MAX_LEVEL } from '../types/pokemon';
import { BALANCE } from './balance.config';
import { DUNGEON_REGISTRY, enemyLevelForFloor } from './dungeon-registry';
import type { DungeonDef } from './dungeon-registry';

// `raidForWeek` / `raidWeekKey` read the UTC week and are deprecated in the
// lib; they stay re-exported because specs import them. Live code reads the
// game week (`gameWeekKey` + `raidForWeekKey`) through RaidScheduleService.
export {
    RAID_FLOORS,
    RAID_SCHEDULE,
    gameWeekKey,
    raidForWeek,
    raidForWeekKey,
    raidWeekKey,
} from '@singularity/pmd-contracts';

/**
 * Weekly shiny-legendary raids — the app-side half.
 *
 * The schedule itself and the ISO-week math live in
 * `@singularity/pmd-contracts/raid-gen`, shared verbatim with api-time, and
 * are re-exported above so app code has one import site. WHICH week is live
 * comes from `RaidScheduleService` (api-time's clock, local clock as the
 * offline fallback, both on the game week) — never from calling
 * `raidForWeekKey(gameWeekKey(new Date()))` directly
 * in gameplay code, because that is precisely the client-clock trust the
 * server endpoint exists to remove.
 *
 * What stays here is everything that needs the dex or the dungeon registry
 * and therefore cannot live in the lib: the run's DungeonDef and the level
 * curve.
 *
 * A raid is a RAID_FLOORS-deep expedition wearing another dungeon's tileset
 * and spawn table, ending in a boss arena holding the week's legendary in
 * its shiny coat. It is far tougher than a story boss: much more HP, scaling
 * with how many bodies are on the floor, plus a damage bump and a wider move
 * pool (see the raid* knobs in balance.config).
 *
 * Reward rule (#7153, doc 100 §4.4): everyone who clears the raid takes
 * their own copy of the legendary home, once per week each. Nobody is
 * picked and nothing is compared between players: each entrant's own game
 * claims for its own player (`BossFloor.maybeClaimRaidReward`), and
 * api-time files one claim a week an account. A player who already has this
 * week's is told so and gets nothing more, so running it again to help a
 * friend costs nobody a prize. A full roster holds the prize at the Guild
 * Register, and a member who stayed in town did not clear it.
 */

/** Stable run id for raid runs (quicksave keys, run-state clearing). */
export const RAID_ID = 'weekly-raid';
/**
 * Dungeon level a raid fights at — endgame regardless of week, so the mode
 * stays a wall rather than tracking the player's story progress.
 */
export const RAID_DUNGEON_LEVEL = 60;
/** The raid boss sits this far above the floor ramp's top. */
export const RAID_BOSS_LEVEL_BONUS = 10;

/** Profile storyFlag prefix recording a claimed weekly reward. */
export const RAID_CLAIM_FLAG_PREFIX = 'raid.claimed.';

/** The storyFlag recording that this profile claimed a given week's reward. */
export function raidClaimFlag(weekKey: string): string {
    return `${RAID_CLAIM_FLAG_PREFIX}${weekKey}`;
}

// ─── Run shape ───

/**
 * The DungeonDef a raid run uses: the source dungeon's tileset, themes and
 * weather, re-boss'd with the week's legendary and re-depthed to
 * RAID_FLOORS. The id stays the SOURCE dungeon's so DUNGEON_SPAWN_TABLES
 * resolves; raid-ness is tracked on DungeonRunService, not in the id.
 */
export function raidDungeonDef(week: RaidWeek): DungeonDef | undefined {
    const source = DUNGEON_REGISTRY.find(d => d.id === week.sourceDungeonId);
    if (!source) return undefined;
    return {
        ...source,
        displayName: `${week.boss} Raid`,
        // Its own name, not the source dungeon's (`dungeonName` reads `displayName`).
        nameKey: undefined,
        floors: RAID_FLOORS,
        boss: { species: week.boss, dexNo: week.dexNo },
    };
}

/**
 * Enemy level on a raid floor: the main quest's floor ramp, climbing
 * `raidLevelSpan` levels across the RAID_FLOORS floors.
 */
export function raidEnemyLevel(floor: number): number {
    return enemyLevelForFloor(
        RAID_DUNGEON_LEVEL,
        Math.min(RAID_FLOORS, floor),
        RAID_FLOORS,
        BALANCE.raidLevelSpan,
    );
}

/** The raid boss's level — above everything the expedition threw at you. */
export function raidBossLevel(): number {
    return Math.min(MAX_LEVEL, RAID_DUNGEON_LEVEL + BALANCE.raidLevelSpan + RAID_BOSS_LEVEL_BONUS);
}
