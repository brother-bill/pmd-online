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
 * and therefore cannot live in the lib: the run's DungeonDef, the level
 * curve, and the reward arbitration.
 *
 * A raid is a RAID_FLOORS-deep expedition wearing another dungeon's tileset
 * and spawn table, ending in a boss arena holding the week's legendary in
 * its shiny coat. It is far tougher than a story boss: much more HP, scaling
 * with how many bodies are on the floor, plus a damage bump and a wider move
 * pool (see the raid* knobs in balance.config).
 *
 * Reward rule (the point of the mode): beating it lets ONE member of the
 * team take the legendary home, and the offer goes to whoever has not yet
 * claimed THIS week's raid — so a veteran can re-run it purely to carry
 * newer players to their own copy. Once you have claimed a week, further
 * clears that week give you nothing (see pickRaidRecruit).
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

// ─── Reward arbitration ───

export interface RaidRecruitCandidate {
    /** Peer id, or the local player's own id. Must be identical on every client. */
    id: string;
    /** Whether this player already claimed THIS week's legendary. */
    claimed: boolean;
}

/**
 * Who takes the legendary home.
 *
 * Every client runs this over the same candidate list with the same seed and
 * must reach the same answer — there is no server to arbitrate, so the
 * selection has to be a pure function of replicated state (doc 10 §2).
 *
 * Rules, in order:
 * 1. Players who have NOT claimed this week outrank those who have. This is
 *    the whole social design: a veteran re-running the raid cannot take the
 *    prize off the newcomer they came to help.
 * 2. Among equals, the seed picks — NOT the id ordering, which would hand
 *    the same player every prize in a stable group.
 * 3. If everybody already claimed, nobody is offered anything. A repeat
 *    clear is help, not loot.
 *
 * Candidates are sorted by id first so the seeded pick is order-independent:
 * clients discover peers in different orders, and an unsorted list would
 * index into different people.
 */
export function pickRaidRecruit(
    candidates: readonly RaidRecruitCandidate[],
    seed: number,
): string | null {
    const eligible = candidates.filter(c => !c.claimed);
    if (eligible.length === 0) return null;
    const ordered = [...eligible].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    // >>> 0 keeps a negative seed from indexing off the front of the array.
    const index = (seed >>> 0) % ordered.length;
    return ordered[index].id;
}
