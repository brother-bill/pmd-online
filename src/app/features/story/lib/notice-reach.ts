import type { Mission } from '@singularity/pmd-contracts';
import { emptyGateSnapshot, evaluateGate, type GateSnapshot } from '../../../shared/lib/progression-gate/gate';
import { ACT1_FINALE, act1Lead } from '../config/act1-leads.config';
import { ACT2_CAMPAIGN } from './campaigns/act2.campaign';
import { ACT3_CAMPAIGN } from './campaigns/act3.campaign';
import { ACT4_CAMPAIGN } from './campaigns/act4.campaign';
import { routeActOf } from './campaigns/campaign-route';

/**
 * Which of the day's notices a team is shown (owner 2026-12-23): the board
 * only names dungeons within the story so far, never one whose boss belongs
 * to a story step the team has not reached. An open door is not enough: Tiny
 * Woods opens five at once, and a rank opens whole regions.
 *
 * The board itself is one seed for everybody, and api-time checks a claim
 * against it. So this only leaves rows out of what `generateDailyBoard`
 * answered: no notice is rolled again, moved or changed. A job already taken
 * is a mission doc, and nothing here is asked about those.
 */

/** The acts told in movements (`CAMPAIGN_ROUTE` after Act 1). */
const MOVEMENT_ACTS = [ACT2_CAMPAIGN, ACT3_CAMPAIGN, ACT4_CAMPAIGN];

/** Where a save stands, as both boards already read it. */
export interface NoticeProgress {
    /** Service-level beat ids (`storyBeatIds(profile.story)`). */
    readonly beats: ReadonlySet<string>;
    readonly clearedIds: readonly string[];
    readonly unlockedIds: readonly string[];
}

/** Has the story come as far as this dungeon's boss? True for a dungeon no act of the route holds. */
function storyStepReached(dungeonId: string, snapshot: GateSnapshot): boolean {
    const act = routeActOf(dungeonId);
    if (!act || snapshot.beats.has(act.completionBeat)) return true;
    const isCleared = (id: string) => (snapshot.clearedCounts[id] ?? 0) > 0;

    // Act 1 has no movements: its order is the guild's leads. After Lugia the
    // beasts a team skipped are side trips (`act1DeskNews`), so all are in reach.
    const lead = act1Lead(dungeonId);
    if (lead) return lead.follows === null || isCleared(lead.follows) || isCleared(ACT1_FINALE);

    // Later acts: the movement the dungeon is in has opened, and so has its
    // boss's own scene (Rayquaza waits for the Clash inside its movement).
    const campaign = MOVEMENT_ACTS.find(entry => entry.id === act.campaignId);
    const movement = campaign?.movements?.find(
        entry => entry.requiredDungeons.includes(dungeonId) || entry.optionalDungeons.includes(dungeonId),
    );
    if (movement && !evaluateGate(movement.opens, snapshot)) return false;
    return (campaign?.beats ?? [])
        .filter(beat => beat.home.kind === 'boss' && beat.home.dungeonId === dungeonId)
        .every(beat => beat.requires === undefined || evaluateGate(beat.requires, snapshot));
}

/**
 * `board` without the notices this team has not come to yet, in its own
 * order. A cleared dungeon is always in reach: its boss has been met.
 */
export function noticesInReach(board: readonly Mission[], progress: NoticeProgress): Mission[] {
    const cleared = new Set(progress.clearedIds);
    const unlocked = new Set(progress.unlockedIds);
    const snapshot: GateSnapshot = {
        ...emptyGateSnapshot(),
        beats: progress.beats,
        clearedCounts: Object.fromEntries(progress.clearedIds.map(id => [id, 1])),
    };
    return board.filter(
        ({ dungeonId }) => cleared.has(dungeonId) || (unlocked.has(dungeonId) && storyStepReached(dungeonId, snapshot)),
    );
}
