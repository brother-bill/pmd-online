/**
 * A run's move rank points (doc 87 §3.4, §5): what the team had banked when
 * the run started, what the run has earned since, and how much each move
 * has earned on the floor in hand. Pure: the dungeon run service holds one
 * per run (`DungeonRunService.moveRankLedger`), the turn engine earns into
 * it, and the scene banks it into the profile and parks it in the run's
 * quicksave.
 *
 * The rank a body fights at is read from the total, so a rank earned on B3F
 * is the team's on B3F, before it is banked (doc 87 §4: a rank-up takes
 * effect at once).
 */
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    MOVE_RANK_POINTS_CAP,
    addMoveRankPoints,
    moveRankKey,
    moveRankOf,
    moveRankPointsOf,
    moveRankRule,
    moveRanksFromPoints,
    type MoveRank,
    type MoveRankPoints,
} from '../../../../shared/lib/pokemon-data';

/** What one point did: the move's points after it, and its rank before and after. */
export interface MoveRankEarned {
    /** The move's dex id (`moveRankKey`). */
    readonly moveId: string;
    /** The move's total points now, banked and unbanked. */
    readonly points: number;
    readonly fromRank: MoveRank;
    readonly toRank: MoveRank;
}

export class MoveRankLedger {
    /** The profile's points, as of the run's start plus what this run banked since. */
    private banked: Record<string, number>;
    /** Earned this run and not banked yet: what a quicksave carries. */
    private unbanked: Record<string, number>;
    /** Points each move earned on the floor in hand (`startFloor` clears it). */
    private readonly floorEarned = new Map<string, number>();
    /** Whether the profile's points were read in (`loadBanked`). */
    private bankedLoaded = false;

    constructor(banked: unknown = {}, unbanked: unknown = {}) {
        this.banked = moveRankPointsOf(banked);
        this.unbanked = moveRankPointsOf(unbanked);
    }

    /** True once the profile's points were read in for this run. */
    get loaded(): boolean {
        return this.bankedLoaded;
    }

    /**
     * Take the profile's points as the banked total (the run's first floor
     * reads them). What the run earned and has not banked stays on top.
     */
    loadBanked(banked: unknown): void {
        this.banked = moveRankPointsOf(banked);
        this.bankedLoaded = true;
    }

    /** A move's total points, banked and unbanked, held to the cap. */
    points(moveIdOrName: string): number {
        const id = moveRankKey(moveIdOrName);
        return Math.min((this.banked[id] ?? 0) + (this.unbanked[id] ?? 0), MOVE_RANK_POINTS_CAP);
    }

    /** A move's rank now. */
    rank(moveIdOrName: string): MoveRank {
        return moveRankOf(this.points(moveIdOrName));
    }

    /**
     * The team's ranks, for a body's `moveRanks` (`DungeonEntity.moveRanks`):
     * every move at rank 2 or above. A fresh object each call.
     */
    ranks(): Record<string, number> {
        return moveRanksFromPoints(addMoveRankPoints(this.banked, this.unbanked));
    }

    /**
     * One use of `moveIdOrName` that dealt damage to a foe (doc 87 §3.4):
     * `pointsPerDamagingUse`, unless the move does not rank, already earned
     * `maxPointsPerMovePerFloor` on this floor, or stands at the cap. Null
     * when nothing was earned. The caller decides what counts as a use; this
     * only counts.
     */
    earn(moveIdOrName: string): MoveRankEarned | null {
        const rule = moveRankRule(moveIdOrName);
        if (!rule.eligible) return null;
        const id = rule.moveId;
        const { pointsPerDamagingUse, maxPointsPerMovePerFloor } = BALANCE.moveRanks;
        const onFloor = this.floorEarned.get(id) ?? 0;
        const before = this.points(id);
        const gain = Math.min(pointsPerDamagingUse, maxPointsPerMovePerFloor - onFloor, MOVE_RANK_POINTS_CAP - before);
        if (gain <= 0) return null;
        this.floorEarned.set(id, onFloor + gain);
        this.unbanked[id] = (this.unbanked[id] ?? 0) + gain;
        const points = this.points(id);
        return { moveId: id, points, fromRank: moveRankOf(before), toRank: moveRankOf(points) };
    }

    /** A new floor: every move may earn its per-floor share again. */
    startFloor(): void {
        this.floorEarned.clear();
    }

    /** The points earned and not banked, for the run's quicksave. A copy. */
    unbankedPoints(): Record<string, number> {
        return { ...this.unbanked };
    }

    /**
     * Hand over the points to bank, and count them as banked from now on:
     * synchronous, so a quicksave written after this call never carries
     * them a second time. Null when there is nothing to bank. A write that
     * fails gives them back with `returnUnbanked`.
     */
    takeUnbanked(): Record<string, number> | null {
        if (Object.keys(this.unbanked).length === 0) return null;
        const taken = this.unbanked;
        this.banked = addMoveRankPoints(this.banked, taken);
        this.unbanked = {};
        return taken;
    }

    /**
     * Points `takeUnbanked` handed over that never reached the profile (the
     * write failed): unbanked again, so the next bank or quicksave carries
     * them.
     */
    returnUnbanked(points: MoveRankPoints): void {
        for (const [id, count] of Object.entries(moveRankPointsOf(points))) {
            this.banked[id] = Math.max(0, (this.banked[id] ?? 0) - count);
            if (this.banked[id] === 0) delete this.banked[id];
            this.unbanked[id] = Math.min((this.unbanked[id] ?? 0) + count, MOVE_RANK_POINTS_CAP);
        }
    }
}

/**
 * The quicksave's share of a ledger (`PmdRunState.moveRankPoints`): its
 * unbanked points, or nothing at all when there are none (or no ledger),
 * so a run that earned nothing parks the row it always parked.
 */
export function parkedMoveRankPoints(ledger: MoveRankLedger | null): { moveRankPoints?: Record<string, number> } {
    const points = ledger?.unbankedPoints();
    return points && Object.keys(points).length > 0 ? { moveRankPoints: points } : {};
}
