import { BALANCE } from '../../config/balance.config';
import { getPMDMove } from './pmd-move-adapter';
import { getMoveMechanics } from './pmd-move-mechanics';
import { moveDamageRule, type MoveDamageRule } from './pmd-move-power';
import { pmdGenerations } from './pmd-generations';
import { isRecord } from '../util/is-record';

/**
 * Move ranks (doc 87 §3): the pure rules. A move's rank follows from the
 * team's rank points for it, and each rank is a small total bonus to the
 * move's power, accuracy and max PP. Every number is `BALANCE.moveRanks`.
 *
 * Combat reads them (MR-3: `pmd-damage.ts` for power, turn-system's
 * `body-move-ranks.ts` for accuracy and max PP). The save holds points
 * (MR-4: the profile's `moveRanks`, read with `moveRankPointsOf` and added
 * to with `addMoveRankPoints`). The party sheet carries a body's ranks to
 * the floor host (MR-5, `CombatSheet.moveRanks`); the move lists (MR-6)
 * read them next.
 */

/** A move's rank, 1 (today's move, unchanged) to 5. */
export type MoveRank = 1 | 2 | 3 | 4 | 5;

/** The highest rank. */
export const MOVE_RANK_MAX: MoveRank = 5;

/** Points stop at the last rank's threshold (doc 87 §3.4), so a stored count never exceeds this. */
export const MOVE_RANK_POINTS_CAP: number = BALANCE.moveRanks.thresholds[MOVE_RANK_MAX - 1];

/**
 * The rank a move stands at with `points` rank points: the highest rank
 * whose threshold the points reach. Anything below the first threshold, or
 * not a number at all, is rank 1; anything past the cap is rank 5.
 */
export function moveRankOf(points: number): MoveRank {
    const { thresholds } = BALANCE.moveRanks;
    let rank: MoveRank = 1;
    for (let r = 2; r <= MOVE_RANK_MAX; r++) {
        if (points >= thresholds[r - 1]) rank = r as MoveRank;
    }
    return rank;
}

/**
 * Any number as a rank: a whole number from 1 to 5, rounded down. Absent,
 * not a number, or below 1 is rank 1. For a rank that came off a body or
 * the wire, never trusted to be one already.
 */
export function clampMoveRank(rank: number | undefined): MoveRank {
    if (rank === undefined || !Number.isFinite(rank) || rank < 1) return 1;
    return Math.min(Math.floor(rank), MOVE_RANK_MAX) as MoveRank;
}

/**
 * The key a move's rank is held under (a body's `moveRanks`, the profile's
 * points): its dex id, from an id or a display name alike.
 */
export function moveRankKey(moveIdOrName: string): string {
    return toMoveId(moveIdOrName);
}

/** Rank points by move dex id (`moveRankKey`), as the profile and a run's quicksave hold them. */
export type MoveRankPoints = Readonly<Record<string, number>>;

/**
 * Any stored value as rank points (doc 87 §5): a plain object's entries
 * keyed by `moveRankKey`, each a whole number held to 1..`MOVE_RANK_POINTS_CAP`.
 * Anything else (absent, an array, a non-number, 0 or less) holds no
 * points, so a damaged record reads as fewer points, never as a throw. Two
 * keys that name one move (an id and its display name) add up, still capped.
 */
export function moveRankPointsOf(value: unknown): Record<string, number> {
    const points: Record<string, number> = {};
    if (!isRecord(value)) return points;
    for (const [key, raw] of Object.entries(value)) {
        if (typeof raw !== 'number' || !Number.isFinite(raw)) continue;
        const whole = Math.floor(raw);
        if (whole <= 0) continue;
        const id = moveRankKey(key);
        if (!id) continue;
        points[id] = Math.min((points[id] ?? 0) + whole, MOVE_RANK_POINTS_CAP);
    }
    return points;
}

/**
 * `banked` plus `earned`, move by move, each held to `MOVE_RANK_POINTS_CAP`
 * (points stop at rank 5's threshold, doc 87 §3.4). Both are read through
 * `moveRankPointsOf`, and neither is changed.
 */
export function addMoveRankPoints(banked: unknown, earned: unknown): Record<string, number> {
    const sum = moveRankPointsOf(banked);
    for (const [id, points] of Object.entries(moveRankPointsOf(earned))) {
        sum[id] = Math.min((sum[id] ?? 0) + points, MOVE_RANK_POINTS_CAP);
    }
    return sum;
}

/**
 * The rank each move stands at with `points`, for a body's `moveRanks`:
 * only the moves at rank 2 or above, since an absent move is rank 1.
 */
export function moveRanksFromPoints(points: MoveRankPoints): Record<string, number> {
    const ranks: Record<string, number> = {};
    for (const [id, count] of Object.entries(points)) {
        const rank = moveRankOf(count);
        if (rank > 1) ranks[id] = rank;
    }
    return ranks;
}

/** What one rank does to one move. Rank 1 is always all zeros (a scale of 1). */
export interface MoveRankStep {
    readonly rank: MoveRank;
    /** Percent over the resolved power: `rankedPower` applies it. */
    readonly powerPercent: number;
    /** The same as a multiplier, `1 + powerPercent / 100`. */
    readonly powerScale: number;
    /** Added to the move's own accuracy, already held under the ceiling. 0 for a move that gains none. */
    readonly accuracyBonus: number;
    /** Added to the move's max PP. */
    readonly ppBonus: number;
}

/** Why a move does not rank (doc 87 §3.5), or `null` when it does. */
export type MoveRankExclusion =
    /** Category Status after overrides (Beat Up and Fling, EoS's "Other", among them). */
    | 'status'
    /**
     * A damage rule that never reads a power: fixed damage, one-hit KO, the
     * counter family, and the two rules that deal a number of their own
     * (Magnitude's level table, Return and Frustration's IQ tiers).
     */
    | PowerlessRule
    /** Struggle, or an id no generation's dex knows: not a move a team ranks. */
    | 'not-a-move';

export interface MoveRankRule {
    /** The dex id the rule is for. */
    readonly moveId: string;
    /** Whether the move ranks at all. An ineligible move shows no rank and earns nothing. */
    readonly eligible: boolean;
    readonly exclusion: MoveRankExclusion | null;
    /** Whether a rank raises its accuracy (§3.2). False for every ineligible move. */
    readonly gainsAccuracy: boolean;
    /** One step per rank, `steps[rank - 1]`. Every step is rank 1's for an ineligible move. */
    readonly steps: readonly MoveRankStep[];
}

/** The damage rules whose damage never reads a power (doc 87 §3.5). */
type PowerlessRule = Extract<MoveDamageRule, 'fixed' | 'ohko' | 'resolver' | 'magnitude' | 'iq'>;

/**
 * The damage rules whose damage never reads a power (doc 87 §3.5). Magnitude
 * and Return / Frustration resolve to a damage number (`fixedDamage`), not a
 * power, so a rank's power would do nothing for them and its PP would be the
 * whole buff on a move that ignores the defender's bulk: the doc's reason
 * for leaving out the fixed family, so they are left out with it (MR-3).
 */
const POWERLESS_RULES: ReadonlySet<MoveDamageRule> = new Set<PowerlessRule>(['fixed', 'ohko', 'resolver', 'magnitude', 'iq']);

/**
 * Struggle is the dungeon's fallback when every move is out of PP, never a
 * move in a list (doc 87 §3.5, "Not moves"). The regular attack, a thrown
 * item and an orb never reach these rules by a move id.
 */
const NOT_MOVES: ReadonlySet<string> = new Set(['struggle']);

/** A secondary at this dungeon chance always lands, which is its own balance (§3.2). */
const ALWAYS_LANDS = 1;

const cache = new Map<string, MoveRankRule>();

/**
 * The rank rule for a move, by dex id or display name: whether it ranks,
 * and what each rank adds to its power, accuracy and max PP. Derived from
 * data the game already has (doc 87 §3.5), never a hand list of moves.
 * Memoized: the tables it reads are fixed at load.
 */
export function moveRankRule(moveIdOrName: string): MoveRankRule {
    const moveId = toMoveId(moveIdOrName);
    const cached = cache.get(moveId);
    if (cached) return cached;
    const built = buildRule(moveId);
    cache.set(moveId, built);
    return built;
}

/** The step for `rank` of `moveId`'s rule. */
export function moveRankStep(moveIdOrName: string, rank: MoveRank): MoveRankStep {
    return moveRankRule(moveIdOrName).steps[rank - 1];
}

/**
 * A power at a rank: the resolved power for this use (a variable move's
 * own, each hit of a multi-hit) scaled and rounded to the nearest whole
 * number (doc 87 §3.1). Integer arithmetic until the one division, so a
 * half (Thunderbolt 90 at rank 3, 94.5) always rounds up.
 */
export function rankedPower(power: number, step: MoveRankStep): number {
    return Math.round((power * (100 + step.powerPercent)) / 100);
}

function buildRule(moveId: string): MoveRankRule {
    const exclusion = exclusionOf(moveId);
    if (exclusion) {
        const neutral = Object.freeze(stepAt(1, false, 0));
        return Object.freeze({
            moveId,
            eligible: false,
            exclusion,
            gainsAccuracy: false,
            steps: Object.freeze(Array.from({ length: MOVE_RANK_MAX }, () => neutral)),
        });
    }
    const accuracy = getPMDMove(moveId).accuracy;
    const gainsAccuracy = accuracyCanRise(moveId, accuracy);
    return Object.freeze({
        moveId,
        eligible: true,
        exclusion: null,
        gainsAccuracy,
        steps: Object.freeze(
            Array.from({ length: MOVE_RANK_MAX }, (_, i) => Object.freeze(stepAt((i + 1) as MoveRank, gainsAccuracy, accuracy))),
        ),
    });
}

function stepAt(rank: MoveRank, gainsAccuracy: boolean, accuracy: number): MoveRankStep {
    const { powerPercent, accuracyBonus, accuracyCeiling, ppBonus } = BALANCE.moveRanks;
    const percent = powerPercent[rank - 1];
    return {
        rank,
        powerPercent: percent,
        powerScale: (100 + percent) / 100,
        accuracyBonus: gainsAccuracy ? Math.max(0, Math.min(accuracy + accuracyBonus[rank - 1], accuracyCeiling) - accuracy) : 0,
        ppBonus: ppBonus[rank - 1],
    };
}

function exclusionOf(moveId: string): MoveRankExclusion | null {
    if (NOT_MOVES.has(moveId) || !dexKnows(moveId)) return 'not-a-move';
    const rule = moveDamageRule(moveId);
    let category: string;
    try {
        category = getPMDMove(moveId).category;
    } catch {
        // A damaging move with neither power nor rule, which the adapter
        // refuses: combat cannot resolve it, so it has nothing to rank.
        return 'not-a-move';
    }
    if (category === 'Status') return 'status';
    if (rule && POWERLESS_RULES.has(rule)) return rule as PowerlessRule;
    return null;
}

/**
 * Doc 87 §3.2: a base accuracy of 70 to 95 (a sure hit is 0, a 100 already
 * lands at neutral stages), and no secondary that always lands (Zap Cannon,
 * Dynamic Punch and Inferno's riders are their balance; Icy Wind's and Rock
 * Tomb's Speed drop too). The secondary's chance is the dungeon's, the one
 * a player feels.
 */
function accuracyCanRise(moveId: string, accuracy: number): boolean {
    const { min, max } = BALANCE.moveRanks.accuracyBase;
    if (accuracy < min || accuracy > max) return false;
    return !getMoveMechanics(moveId).effects.some(effect => effect.chance >= ALWAYS_LANDS);
}

/** The adapter's own walk: a move gen 9 calls Unobtainable (Cut) is still a move. */
function dexKnows(moveId: string): boolean {
    for (let g = 9; g >= 3; g--) {
        if (pmdGenerations.get(g as 3 | 4 | 5 | 6 | 7 | 8 | 9).moves.get(moveId)) return true;
    }
    return false;
}

function toMoveId(moveIdOrName: string): string {
    return moveIdOrName.toLowerCase().replace(/[^a-z0-9]/g, '');
}
