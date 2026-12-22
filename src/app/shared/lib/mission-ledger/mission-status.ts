import { gameDayKey, isUnfinishableEscort, missionVariantOf, type Mission } from '@singularity/pmd-contracts';
import { previousDayKey } from './board-claim-window';

/**
 * The accepted-mission ledger's rules (doc 05 §1), pure so they can be held
 * to account without RxDB or a Phaser scene.
 *
 * Owner bug, 2026-09-23: two jobs to Mt. Thunder, ONE finished, BOTH paid —
 * and afterwards the daily board still called the second one "Accepted",
 * although it could not be run (claimed) or abandoned (not on the Accepted
 * tab). Three things were wrong, and each has its rule here:
 *
 * - One find-item pickup marked EVERY same-item job in the dungeon found
 *   (`missionForPickup` — one pickup, one job, oldest first).
 * - Nothing stopped a status going backwards, so a late `completed` write
 *   could re-open a claimed job for a second payout (`canTransitionMission`).
 * - The daily tab's "Accepted" came from every mission id in the save,
 *   claimed ones included (`missionBoardView` — status is the only source).
 */

/** Mirrors `PmdMissionStatus`; kept structural so this module needs no DB import. */
export type MissionStatus = 'accepted' | 'completed' | 'claimed';

/**
 * `open` is a posting with no doc at all. It is the state `acceptMission`
 * leaves by INSERTING, so no stored doc ever transitions into `accepted`.
 */
const NEXT: Record<'open' | MissionStatus, readonly MissionStatus[]> = {
    open: ['accepted'],
    accepted: ['completed'],
    completed: ['claimed'],
    claimed: [],
};

/**
 * May a mission move `from` → `to`? `claimed` is terminal, `completed` comes
 * only from `accepted`, `accepted` only from `open`. A same-state write is not
 * a transition — callers treat it as a no-op rather than a refusal.
 */
export function canTransitionMission(from: string, to: MissionStatus): boolean {
    // A stored status outside the table (the local schema only says
    // "string") can move nowhere until the normaliser has repaired it.
    return (NEXT[from as keyof typeof NEXT] ?? []).includes(to);
}

export function isMissionStatus(value: unknown): value is MissionStatus {
    return value === 'accepted' || value === 'completed' || value === 'claimed';
}

/** The fields of a mission doc these rules read. */
export interface MissionDocLike {
    id: string;
    status: string;
    progress: Record<string, boolean>;
    acceptedAt: string;
}

/** Deterministic "oldest first": accept time, then id to break a tie. */
export function compareMissionAge(a: MissionDocLike, b: MissionDocLike): number {
    if (a.acceptedAt !== b.acceptedAt) return a.acceptedAt < b.acceptedAt ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Is this the job of carrying a client's box off its floor (#7152)? */
export function isTreasureHunt(mission: Mission): boolean {
    return missionVariantOf(mission) === 'treasure-hunt';
}

/**
 * The clients' boxes a frozen run's bag holds, one item id per open treasure
 * hunt in its dungeon marked found: only a freeze writes that mark
 * (`treasure-hunts.ts`). What `staysInBag` counts for a bag read from town.
 */
export function frozenClientBoxes(
    docs: readonly { status: string; progress: Record<string, boolean>; missionJson: Record<string, unknown> }[],
    dungeonId: string,
): string[] {
    return docs.flatMap(({ status, progress, missionJson }) => {
        const mission = missionJson as unknown as Mission;
        const held = status === 'accepted' && progress['found'] && mission.dungeonId === dungeonId;
        return held && isTreasureHunt(mission) && mission.target ? [mission.target] : [];
    });
}

/**
 * Which ONE of this run's jobs a picked-up `itemKey` satisfies: the oldest
 * accepted find-item job of ours that wants it and has not been satisfied yet,
 * or null. A second identical item then satisfies the next one.
 *
 * Only our own jobs (`doc` set) are candidates — a teammate's shared job is
 * theirs to be paid for (doc 10 §2), and their own client counts their pickup.
 *
 * Never a treasure hunt: only the client's own box, tagged with the job,
 * answers one (`treasure-hunts.ts`), not a box of the same kind out of a
 * sealed chamber.
 */
export function missionForPickup<D extends MissionDocLike>(
    entries: readonly { doc: D | null; mission: Mission }[],
    itemKey: string,
): { doc: D; mission: Mission } | null {
    const candidates = entries.filter(
        (entry): entry is { doc: D; mission: Mission } =>
            entry.doc !== null &&
            entry.doc.status === 'accepted' &&
            !entry.doc.progress['found'] &&
            entry.mission.type === 'find-item' &&
            !isTreasureHunt(entry.mission) &&
            entry.mission.target === itemKey,
    );
    return candidates.sort((a, b) => compareMissionAge(a.doc, b.doc))[0] ?? null;
}

/**
 * The fields the board's "Turned in" section reads (doc 82 §9): a daily
 * job's board day, and the claim record's time. Both optional, so a doc of
 * any age is one.
 */
export interface TurnedInDocLike extends MissionDocLike {
    boardDate?: string;
    claim?: { at: string };
}

/**
 * The game day a claimed doc was turned in on: its claim record's, or, for
 * a doc claimed before the record existed (or one a server on the old
 * contract stripped), its board's, since a daily job is turned in on its
 * board's day or the next. Null when neither says: a story quest or a
 * rescue claimed with no record has no day to show it under.
 */
export function turnedInDay(doc: Pick<TurnedInDocLike, 'boardDate' | 'claim'>): string | null {
    const ms = doc.claim ? Date.parse(doc.claim.at) : NaN;
    if (Number.isFinite(ms)) return gameDayKey(new Date(ms));
    return doc.boardDate ? doc.boardDate : null;
}

/** When a claimed doc was turned in, for "newest first": the record's time, else its acceptance. */
function turnedInAt(doc: TurnedInDocLike): string {
    return doc.claim?.at ?? doc.acceptedAt;
}

/**
 * What the bulletin board shows, derived from each doc's status and nothing
 * else — there is no second "accepted" list to fall out of step with it.
 *
 * - `active`: the Accepted tab — accepted jobs (Abandon) and completed ones
 *   (Claim). A claimed job is finished and off the tab.
 * - `taken` / `claimed`: how the daily tab labels a posting that already has
 *   a doc. It cannot be accepted again either way (the id is the doc's key);
 *   the label just has to say which.
 * - `turnedIn`: the Accepted tab's "Turned in" section (doc 82 §9), the
 *   claimed docs turned in on game day `today` or the day before
 *   (`turnedInDay`), newest first. A day AFTER `today` counts too: an
 *   unsynced device clock a day behind reads today's claim as tomorrow's
 *   (`isBoardClaimOpen` makes the same allowance). Empty without `today`
 *   or with one that is not a day key.
 */
export function missionBoardView<D extends TurnedInDocLike>(
    docs: readonly D[],
    today?: string,
): { active: D[]; taken: ReadonlySet<string>; claimed: ReadonlySet<string>; turnedIn: D[] } {
    const active = docs.filter(doc => doc.status !== 'claimed');
    const claimedDocs = docs.filter(doc => doc.status === 'claimed');
    const yesterday = today === undefined ? null : previousDayKey(today);
    const turnedIn = yesterday === null
        ? []
        : claimedDocs
            .filter(doc => {
                const day = turnedInDay(doc);
                // `YYYY-MM-DD` labels order as strings do.
                return day !== null && day >= yesterday;
            })
            .sort((a, b) => {
                const [at, bt] = [turnedInAt(a), turnedInAt(b)];
                if (at !== bt) return at < bt ? 1 : -1;
                return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
            });
    return {
        active,
        taken: new Set(active.map(doc => doc.id)),
        claimed: new Set(claimedDocs.map(doc => doc.id)),
        turnedIn,
    };
}

export interface MissionHeal {
    id: string;
    from: string;
    to: MissionStatus;
    reason: string;
}

/**
 * The load-time normaliser: every repair a set of stored mission docs needs,
 * as data, so the save service can apply and log them and a spec can read
 * them. Empty for a healthy save.
 *
 * What it can and cannot repair, honestly:
 *
 * - A status outside the three (the local schema types it as a bare string,
 *   so nothing but this stops one) goes back to `accepted` — the one state
 *   that pays nothing and that the player can still run or abandon.
 * - The owner's 2026-09-23 save needs no rewrite: both docs are `claimed`,
 *   which is correct. What was wrong was the board's reading of them, and
 *   `missionBoardView` is the repair — it applies to every existing save the
 *   moment the board opens.
 * - A `completed` doc stays `completed` (brief: claimable and harmless). A
 *   save that was paid twice by the old fan-out keeps the payout; nothing
 *   local proves which of two claims was the undeserved one.
 */
export function normaliseMissionDocs(docs: readonly MissionDocLike[]): MissionHeal[] {
    const heals: MissionHeal[] = [];
    for (const doc of docs) {
        if (!isMissionStatus(doc.status)) {
            heals.push({
                id: doc.id,
                from: String(doc.status),
                to: 'accepted',
                reason: 'unknown status',
            });
        }
    }
    return heals;
}

/**
 * The stored jobs the load-time pass deletes outright: escorts to a floor
 * the board no longer posts (`isUnfinishableEscort`, owner ruling
 * 2026-12-04: an escort to floor 1 can never be completed, so it should not
 * exist). Only a job still waiting to be run goes, which is every such job
 * there is: it cannot have reached `completed`, and nothing was paid for
 * it, so nothing is refunded. A `completed` or `claimed` doc stays, however
 * it got there, because it is either claimable or history.
 *
 * An unknown status counts as `accepted` here, the state the normaliser
 * would heal it to. A `missionJson` that does not look like a mission is
 * left alone.
 */
export function unfinishableEscortJobs<D extends MissionDocLike & { missionJson: Record<string, unknown> }>(
    docs: readonly D[],
): D[] {
    return docs.filter(doc => {
        if (doc.status === 'completed' || doc.status === 'claimed') return false;
        const { type, targetFloor } = doc.missionJson;
        return (
            typeof targetFloor === 'number' &&
            isUnfinishableEscort({ type: type as Mission['type'], targetFloor })
        );
    });
}

/**
 * The turn-in's pay-once receipt (doc 82 §6): a profile flag written in the
 * same commit as a mission's money and rank points
 * (`SaveService.claimMissionReward`), so a turn-in that dies before the
 * status flip pays nothing the second time. Cleared once the doc is
 * `claimed`, and swept at load (`staleMissionClaimReceipts`) when a tab died
 * between the flip and that clear.
 */
export const MISSION_CLAIM_RECEIPT_PREFIX = 'claim:';

export function missionClaimReceipt(missionId: string): string {
    return `${MISSION_CLAIM_RECEIPT_PREFIX}${missionId}`;
}

/** One per rank tier the claim crossed, so a replay shows the ceremony it owes. */
export function missionClaimRankReceipt(missionId: string, tier: number): string {
    return `${missionClaimReceipt(missionId)}:rank:${tier}`;
}

/** Is `flag` the receipt of `missionId`, or one of its rank receipts? */
export function isMissionClaimReceiptOf(flag: string, missionId: string): boolean {
    const receipt = missionClaimReceipt(missionId);
    return flag === receipt || flag.startsWith(`${receipt}:rank:`);
}

/**
 * The receipts the load-time sweep clears: every `claim:` flag that no
 * unclaimed mission doc owns, so its job is claimed (the tab died between
 * the flip and the clear) or gone. A receipt of a `completed` (or
 * `accepted`) doc stays: it is the record that the doc's money was paid,
 * and the next turn-in reads it.
 */
export function staleMissionClaimReceipts(
    flags: Readonly<Record<string, boolean>>,
    docs: readonly Pick<MissionDocLike, 'id' | 'status'>[],
): string[] {
    const live = docs.filter(doc => doc.status !== 'claimed');
    return Object.keys(flags).filter(
        flag => flag.startsWith(MISSION_CLAIM_RECEIPT_PREFIX) && !live.some(doc => isMissionClaimReceiptOf(flag, doc.id)),
    );
}
