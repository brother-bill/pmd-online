import { BALANCE } from '../../config/balance.config';
import { MOVE_RANK_MAX, MOVE_RANK_POINTS_CAP, moveRankOf, moveRankRule, rankedPower, type MoveRank } from './move-ranks';
import { moveDetails } from './pmd-move-adapter';

/**
 * What a move list shows of a move's rank (doc 87 §7, MR-6): the rank, and
 * how far the points have come from this rank's threshold toward the next.
 * Pure, so the bar's fill and the words a screen reader hears are one
 * computation, held by `move-rank-progress.spec.ts`. The chip and the bar
 * are `MoveRankMeterComponent` (`shared/components/move-rank/`); every move
 * list builds its rows from these.
 */
export interface MoveRankProgress {
    readonly rank: MoveRank;
    /** The move's points, a whole number from 0 to `MOVE_RANK_POINTS_CAP`. */
    readonly points: number;
    /** The points this rank starts at (`BALANCE.moveRanks.thresholds`). */
    readonly floor: number;
    /** The points the next rank starts at, or null at rank 5. */
    readonly next: number | null;
    /** The bar's share, 0 to 1: of the way from `floor` to `next`, and 1 at rank 5. */
    readonly fill: number;
}

/** A translate call, as the move lists' `t` is. */
export type MoveRankTranslate = (key: string, params?: Record<string, string | number>) => string;

/** A key and its params, for a template's `translate` pipe or a component's `t`. */
export interface MoveRankText {
    readonly key: string;
    readonly params: Record<string, string | number>;
}

/**
 * The progress of a move with `points` rank points. Anything that is not a
 * finite number, or below 0, is 0; a fraction is rounded down; anything past
 * the cap is the cap.
 *
 * 32 points: rank 2 (15), 17 of the 35 points to rank 3 (50), so the bar is
 * 17/35 full. 250 or more: rank 5, full.
 */
export function moveRankProgress(points: number): MoveRankProgress {
    const whole = Number.isFinite(points) ? Math.min(Math.max(Math.floor(points), 0), MOVE_RANK_POINTS_CAP) : 0;
    const rank = moveRankOf(whole);
    const thresholds: readonly number[] = BALANCE.moveRanks.thresholds;
    const floor = thresholds[rank - 1];
    const next = thresholds[rank];
    if (rank === MOVE_RANK_MAX || next === undefined) return { rank, points: whole, floor, next: null, fill: 1 };
    return { rank, points: whole, floor, next, fill: (whole - floor) / (next - floor) };
}

/**
 * The progress a move list shows for `moveIdOrName`, or null when the row
 * shows none: the move does not rank (doc 87 §3.5; its detail says so in
 * words, `moveRankDetail`), or the list has no points for it (a story guest's
 * or an escort's moves, which carry no team ranks). Absent points on a move
 * the team never used are passed as 0, which is rank 1 and an empty bar.
 */
export function moveRankProgressFor(moveIdOrName: string, points: number | undefined): MoveRankProgress | null {
    if (points === undefined) return null;
    if (!moveRankRule(moveIdOrName).eligible) return null;
    return moveRankProgress(points);
}

/**
 * The bar's numbers in words, the row's accessible name's share: "Rank 2 of
 * 5, 32 of 50 points", or "Rank 5 of 5, Max". The bar is never the only
 * carrier (doc 87 §7).
 */
export function moveRankAria(progress: MoveRankProgress): MoveRankText {
    if (progress.next === null) {
        return { key: 'story.moveRank.aria_max', params: { rank: progress.rank, max: MOVE_RANK_MAX } };
    }
    return {
        key: 'story.moveRank.aria',
        params: { rank: progress.rank, max: MOVE_RANK_MAX, points: progress.points, next: progress.next },
    };
}

/** One of a move's numbers at its rank, and how much of it the rank added (0 for none). */
export interface MoveRankNumber {
    readonly value: number;
    readonly bonus: number;
}

/** What a move's rank does to its numbers (`moveRankGains`). */
export interface MoveRankGains {
    readonly progress: MoveRankProgress;
    /** Null for a move with no base power of its own; `powerPercent` says what the rank adds there. */
    readonly power: MoveRankNumber | null;
    readonly powerPercent: number;
    /** Null for a move whose accuracy no rank raises (doc 87 §3.2). */
    readonly accuracy: MoveRankNumber | null;
    /** The move's own max PP plus the rank's, before an IQ skill's. */
    readonly pp: MoveRankNumber;
}

/**
 * A move's numbers at the rank `points` stands for, or null when the move
 * does not rank (doc 87 §3.5). The detail line (`moveRankDetail`) and the
 * Info panel's tooltip (`MoveInfoTipComponent`) both read these.
 */
export function moveRankGains(moveIdOrName: string, points: number): MoveRankGains | null {
    const rule = moveRankRule(moveIdOrName);
    if (!rule.eligible) return null;
    const progress = moveRankProgress(points);
    const step = rule.steps[progress.rank - 1];
    const move = moveDetails(moveIdOrName);
    const power = rankedPower(move.basePower, step);
    return {
        progress,
        power: move.basePower > 0 ? { value: power, bonus: power - move.basePower } : null,
        powerPercent: step.powerPercent,
        accuracy: rule.gainsAccuracy ? { value: move.accuracy + step.accuracyBonus, bonus: step.accuracyBonus } : null,
        pp: { value: move.maxPp + step.ppBonus, bonus: step.ppBonus },
    };
}

/**
 * A move's rank in the detail line under a move list (doc 87 §7): the rank,
 * its points in text, and each number the rank raises with its bonus.
 *
 * - "Rank 5 (Max): Power 99 (+9), Accuracy 84 (+4), PP 17 (+2)"
 * - "Rank 2 (32 / 50): Power 92 (+2), PP 15"
 * - "Doesn't rank" for a move that does not (doc 87 §3.5).
 *
 * Power is the move's base power at the rank (a variable-power move says
 * its percent instead), accuracy appears only on a move a rank raises it on
 * (§3.2; every other move's own accuracy is in the line beside this one),
 * and PP is the move's own max PP plus the rank's, before an IQ skill's.
 * A bonus of 0 is not written. Empty when `points` is undefined, which is
 * what `moveRankProgressFor` reads as "no rank on this list".
 */
export function moveRankDetail(moveIdOrName: string, points: number | undefined, t: MoveRankTranslate): string {
    if (points === undefined) return '';
    const gains = moveRankGains(moveIdOrName, points);
    if (!gains) return t('story.moveRank.excluded');
    const { progress, power, powerPercent, accuracy, pp } = gains;
    const parts: string[] = [];
    if (power) parts.push(withBonus(t, 'power', power));
    else if (powerPercent > 0) parts.push(t('story.moveRank.detail.power_percent', { percent: powerPercent }));
    if (accuracy) parts.push(withBonus(t, 'accuracy', accuracy));
    parts.push(withBonus(t, 'pp', pp));

    const standing =
        progress.next === null
            ? t('story.moveRank.max')
            : t('story.moveRank.detail.points', { points: progress.points, next: progress.next });
    return t('story.moveRank.detail.line', {
        rank: progress.rank,
        standing,
        bonuses: parts.join(t('story.moveRank.detail.joiner')),
    });
}

/** The detail line's keys for each number a rank raises: without a bonus, and with one. */
const STAT_KEYS = {
    power: ['story.moveRank.detail.power', 'story.moveRank.detail.power_bonus'],
    accuracy: ['story.moveRank.detail.accuracy', 'story.moveRank.detail.accuracy_bonus'],
    pp: ['story.moveRank.detail.pp', 'story.moveRank.detail.pp_bonus'],
} as const;

/** "Power 97 (+7)", or "Power 90" when the rank adds nothing to it. */
function withBonus(t: MoveRankTranslate, stat: keyof typeof STAT_KEYS, { value, bonus }: MoveRankNumber): string {
    const [plain, raised] = STAT_KEYS[stat];
    return bonus > 0 ? t(raised, { value, bonus }) : t(plain, { value });
}
