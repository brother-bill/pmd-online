import { SAVE_LIMITS } from '@singularity/pmd-contracts';
import type { BoardJobLike } from './board-claim-window';
import { RESCUE_CODE_MISSION_PREFIX, RESCUE_MISSION_PREFIX } from './rescue-mission-ids';

/**
 * Claimed missions are history, and the ledger that keeps them is capped:
 * a save holds at most `SAVE_LIMITS.missionsMax` (256) mission docs, and
 * one over it is refused by the cloud and by the client's own parse before
 * the push (`save.tooLarge`, Sentry PMD-ONLINE-CV). The ledger reached it
 * twice: first on claimed daily board jobs (#2665, `staleClaimedBoardJobs`),
 * then on claimed board RESCUES, which have no `boardDate` and so outlived
 * that prune (2026-12-16: a heavy rescuer's 256 docs were 212 claimed
 * rescues, 21 claimed story quests and 23 claimed daily jobs, and every
 * load said the save had grown too big to back up).
 *
 * What a claimed doc still guards, by kind:
 *
 * - **Story quest**: the quest's place in the story (`claimedQuestIds` gates
 *   what is offered next). Never dropped.
 * - **Daily board job**: nothing once its window is past; the board id
 *   carries its date (`board-claim-window.ts`).
 * - **Board rescue** (`player-rescue-<job id>`): nothing the server does not
 *   guard already. api-time keeps a row per rescuer: the board never lists an
 *   SOS the caller holds a claim on or has rescued, a claim is only made from
 *   that board (or re-made for a job the ledger still holds unclaimed), and a
 *   repeated completion of a job this account rescued answers with the same
 *   job, so it is credited once. The local doc is history, and goes after
 *   `CLAIMED_RESCUE_KEEP_DAYS`.
 * - **Code rescue** (`player-rescue-code-<code>`): the code IS the job, with
 *   no server behind it, so this doc is the only thing that refuses the same
 *   code a second time (`acceptMission`'s duplicate). It is kept, and only
 *   the size safety net (`claimedHistoryOverflow`) may drop one, after every
 *   doc whose server guards it.
 */
export const CLAIMED_RESCUE_KEEP_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The fields of a mission doc the pruning reads. */
export interface LedgerDocLike extends BoardJobLike {
    acceptedAt: string;
    missionJson: Record<string, unknown>;
}

/** A story quest's doc (`story-<quest id>`, `kind: 'story'`): never pruned. */
export function isStoryMissionDoc(doc: Pick<LedgerDocLike, 'id' | 'missionJson'>): boolean {
    return doc.id.startsWith('story-') || doc.missionJson?.['kind'] === 'story';
}

/** A rescue claimed off the Rescue Post, not off a code. */
function isBoardRescueDoc(doc: Pick<LedgerDocLike, 'id'>): boolean {
    return doc.id.startsWith(RESCUE_MISSION_PREFIX) && !doc.id.startsWith(RESCUE_CODE_MISSION_PREFIX);
}

/** A claimed doc whose server already refuses a second take: a daily board job or a board rescue. */
function serverGuarded(doc: LedgerDocLike): boolean {
    return doc.boardDate !== '' || isBoardRescueDoc(doc);
}

/** Milliseconds of `acceptedAt`, or null when it cannot be read. */
function acceptedMs(doc: Pick<LedgerDocLike, 'acceptedAt'>): number | null {
    const ms = Date.parse(doc.acceptedAt);
    return Number.isFinite(ms) ? ms : null;
}

/**
 * The claimed board rescues accepted more than `keepDays` before `nowMs`.
 * By acceptance, the one time a rescue doc carries: a claim lives at most
 * six hours, so a week-old acceptance was claimed long ago. A doc whose
 * `acceptedAt` cannot be read is not one of them (the safety net still
 * counts it), and neither is a code rescue, a story quest, or anything not
 * yet claimed.
 */
export function staleClaimedRescueJobs<D extends LedgerDocLike>(
    docs: readonly D[],
    nowMs: number,
    keepDays: number = CLAIMED_RESCUE_KEEP_DAYS,
): D[] {
    if (!Number.isFinite(nowMs)) return [];
    const oldest = nowMs - keepDays * DAY_MS;
    return docs.filter(doc => {
        if (doc.status !== 'claimed' || !isBoardRescueDoc(doc) || isStoryMissionDoc(doc)) return false;
        const at = acceptedMs(doc);
        return at !== null && at < oldest;
    });
}

/**
 * The safety net: when the ledger still holds more than `max` docs, the
 * claimed docs to drop until it fits, so a size refusal can never keep a
 * save on one device again. Only claimed history goes, never a story quest
 * and never a job still accepted or completed. The docs the server guards
 * (daily jobs, board rescues) go first, then the rest (a code rescue, whose
 * doc is its only guard); within each, the oldest acceptance first, an
 * unreadable one before any dated one, and the id breaking a tie.
 *
 * Returns fewer than the overflow when there is not that much claimed
 * history to drop: what is left over is not history, and is not ours to
 * take.
 */
export function claimedHistoryOverflow<D extends LedgerDocLike>(
    docs: readonly D[],
    max: number = SAVE_LIMITS.missionsMax,
): D[] {
    const over = docs.length - max;
    if (over <= 0) return [];
    const droppable = docs
        .filter(doc => doc.status === 'claimed' && !isStoryMissionDoc(doc))
        .map(doc => ({ doc, tier: serverGuarded(doc) ? 0 : 1, at: acceptedMs(doc) ?? -Infinity }));
    droppable.sort((a, b) =>
        a.tier - b.tier || a.at - b.at || (a.doc.id < b.doc.id ? -1 : a.doc.id > b.doc.id ? 1 : 0),
    );
    return droppable.slice(0, over).map(entry => entry.doc);
}
