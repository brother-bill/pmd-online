/**
 * Which runs may have a shortcut, for which rescue, at whose odds, and the
 * floors one may not pass (doc 105 §3 to §5). Where the shortcuts are and how far they go is
 * the rule shared with the server (`rescueShortcuts`, `rescueShortcutLength`
 * in pmd-contracts); this is what the game tells it about a run.
 *
 * Pure: no scene, no clock and no draw. In co-op every member asks the same
 * questions of the same plan, so every member gets the same answers.
 */
import { RESCUE_SHORTCUTS, rescueShortcutLanding, rescueShortcutLength, rescueShortcuts, type Mission } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { missionFloorFor } from '../../../../shared/config/dungeon-registry';
import type { PmdRunShortcuts } from '../../../../core/services/database/database.service';
import type { RunShortcuts } from '../../../multiplayer/lib/protocol';
import { storyBeat } from '../../../story/lib/campaign-registry';
import type { CapRunKind } from '../progression/first-clear-cap';

/** What decides whether a run may have shortcuts at all. */
export interface ShortcutRun {
    /** `DungeonRunService.capRunKind()`. */
    kind: CapRunKind;
    /** The story made this dungeon shorter (`DungeonRunService.descent()`). */
    storyDescent: boolean;
    /** This save has cleared the dungeon. */
    cleared: boolean;
    /** Some member of the party has not (`DungeonRunService.hostFirstClear()`). */
    hostFirstClear: boolean;
}

/**
 * May this run have shortcuts (doc 105 §3)? Only an expedition at its full
 * depth, in a dungeon every member has cleared. That is also every run with
 * no first-clear cap over it (`firstClearLevelCap` reads the same two
 * records), and it holds in the dungeons too early to have a cap.
 */
export function runMayHaveShortcuts(run: ShortcutRun): boolean {
    return BALANCE.rescueShortcuts.enabled
        && run.kind === 'expedition'
        && !run.storyDescent
        && run.cleared
        && !run.hostFirstClear;
}

/** The two things about the player who set out that decide a run's shortcuts, in a party for everybody. */
export interface ShortcutWord {
    /** The tier the run's odds go by (`shortcutRankTier`): their rank, raised by their clears of the dungeon. */
    rankTier: number;
    /** The story beats due for them on this dungeon's floors (`StoryDirectorService.floorBeatsAt`). */
    storyBeats: readonly string[];
}

/**
 * The rank tier a team's rolls are held to in a dungeon it has cleared
 * `clears` times (doc 105 §4, "By clears"): `BALANCE.rescueShortcuts`'
 * `clearsToOpen` clears count as the first rank that finds shortcuts, and
 * every `clearsPerTier` more as one rank above the team's own. The last rank
 * is the best anybody gets.
 *
 * A tier and not a chance of its own, so one rule decides everything: a team
 * keeps every shortcut it had and may find more (`rescueShortcuts`), a party
 * member on an older build works out the same ones from the tier it is told,
 * and the server's allowance, which holds at every rank, covers it.
 */
export function shortcutRankTier(rankTier: number, clears: number): number {
    const { firstRankTier, lastRankTier } = RESCUE_SHORTCUTS;
    const { clearsToOpen, clearsPerTier } = BALANCE.rescueShortcuts;
    if (clears < clearsToOpen) return rankTier;
    const raised = Math.max(rankTier, firstRankTier) + Math.floor((clears - clearsToOpen) / clearsPerTier);
    return Math.min(raised, lastRankTier);
}

/** What a run records of the shortcuts its party told of (`RunStartPayload.shortcuts`): no record before the first. */
export function partyShortcutRecord({ skipped, landing }: Pick<RunShortcuts, 'skipped' | 'landing'>): PmdRunShortcuts | undefined {
    return skipped > 0 ? { skipped, landing } : undefined;
}

/** One accepted job of the run, anybody's in the party. */
export interface ShortcutJob {
    mission: Pick<Mission, 'id' | 'kind' | 'type' | 'targetFloor'>;
    /** Settled on this run, by whoever's hand (`isRunObjectiveDone`). */
    done: boolean;
}

/** The rescue whose shortcuts a run finds, as `rescueShortcuts` takes it. */
export interface RescueUnderWay {
    /** The mission id, whole: the server works from the same string. */
    rescueId: string;
    targetFloor: number;
}

/**
 * Is this job a rescue that has shortcuts: a player's SOS, from the board or
 * by its code, or a rescue among the day's jobs? A story's own rescue is not.
 */
function isShortcutRescue({ type, kind }: ShortcutJob['mission']): boolean {
    return type === 'rescue' && kind !== 'story';
}

/**
 * The rescue whose shortcuts the team finds on `floor`: the nearest one still
 * to be done, or null. One left behind on a floor above is out of reach and
 * no longer counts. `dungeonFloors` is the dungeon's length: a job is staged
 * on its last floor at the deepest (`missionFloorFor`).
 */
export function rescueUnderWay(jobs: readonly ShortcutJob[], floor: number, dungeonFloors: number): RescueUnderWay | null {
    const ahead = jobs
        .filter(({ mission, done }) => !done && isShortcutRescue(mission))
        .map(({ mission }) => ({ rescueId: mission.id, targetFloor: missionFloorFor(mission.targetFloor, dungeonFloors) }))
        .filter(({ targetFloor }) => targetFloor >= floor);
    // Two on one floor: by id, so that every member picks the same one
    ahead.sort((a, b) => a.targetFloor - b.targetFloor || (a.rescueId < b.rescueId ? -1 : 1));
    return ahead[0] ?? null;
}

/**
 * The floors of `dungeonId` where one of these story beats plays: the beats
 * due for the player who set out (`StoryDirectorService.floorBeatsAt`, or
 * the starter's word in a party, `ShortcutWord.storyBeats`).
 */
export function storySceneFloors(dueBeats: readonly string[], dungeonId: string): number[] {
    return dueBeats.flatMap(id => {
        const home = storyBeat(id)?.home;
        return home?.kind === 'floor' && home.dungeonId === dungeonId ? [home.floor] : [];
    });
}

/**
 * The first floor below the stairs of `stairsFloor` that a shortcut may not
 * pass or land on (doc 105 §5), or null: another accepted job still to be
 * done, anybody's, or a story scene. `rescue` is the one the shortcuts are
 * for; `rescueShortcutLength` keeps its floor clear by itself.
 */
export function firstBlockedFloor(run: {
    stairsFloor: number;
    rescue: RescueUnderWay;
    jobs: readonly ShortcutJob[];
    storyFloors: readonly number[];
    dungeonFloors: number;
}): number | null {
    const jobFloors = run.jobs
        .filter(({ mission, done }) => !done && mission.id !== run.rescue.rescueId)
        .map(({ mission }) => missionFloorFor(mission.targetFloor, run.dungeonFloors));
    const below = [...jobFloors, ...run.storyFloors].filter(floor => floor > run.stairsFloor);
    return below.length > 0 ? Math.min(...below) : null;
}

/** The shortcut a team finds at the stairs of `stairsFloor`. */
export interface ShortcutOffer {
    stairsFloor: number;
    /** The floor it comes out on. */
    landing: number;
    /** The floors it skips. */
    skipped: number;
    /** The floor the rescue waits on. */
    targetFloor: number;
}

/**
 * The shortcut at the stairs of `stairsFloor`, or null (doc 105 §4). Asked of
 * a run that may have them (`runMayHaveShortcuts`). The same run on the same
 * floor always gets the same answer, also after a reload.
 */
export function shortcutAtStairs(run: {
    stairsFloor: number;
    /** The tier the run's odds go by (`ShortcutWord.rankTier`). */
    rankTier: number;
    jobs: readonly ShortcutJob[];
    storyFloors: readonly number[];
    dungeonFloors: number;
    skippedFloors: number;
    lastLandingFloor: number | null;
}): ShortcutOffer | null {
    const { stairsFloor, rankTier, jobs, storyFloors, dungeonFloors, skippedFloors, lastLandingFloor } = run;
    const rescue = rescueUnderWay(jobs, stairsFloor, dungeonFloors);
    const shortcut = rescue && rescueShortcuts({ ...rescue, rankTier }).find(at => at.stairsFloor === stairsFloor);
    if (!shortcut) return null;
    const skipped = rescueShortcutLength(rescue.targetFloor, shortcut, {
        skippedFloors,
        lastLandingFloor,
        firstBlockedFloor: firstBlockedFloor({ stairsFloor, rescue, jobs, storyFloors, dungeonFloors }),
    });
    if (skipped === 0) return null;
    return { stairsFloor, landing: rescueShortcutLanding(stairsFloor, skipped), skipped, targetFloor: rescue.targetFloor };
}
