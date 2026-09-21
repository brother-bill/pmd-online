/**
 * Judgement, score, accuracy, grade and payout — the part of the rhythm game
 * that has to be RIGHT, kept entirely free of time, audio and rendering so a
 * spec can pin every boundary (doc 26 §10.3).
 *
 * Everything here is a pure function of a tally. `RhythmMachine` produces the
 * tally; this file decides what it is worth. The split exists because the two
 * fail differently: a timing bug shows up as "it felt off", a payout bug shows
 * up as free money, and only one of them can be caught by reading numbers.
 */
import { RHYTHM, type RhythmGrade } from '../../../config/rhythm.config';

/** What a press earned. `miss` is also what an un-pressed note decays into. */
export type RhythmJudgement = 'perfect' | 'great' | 'good' | 'miss';

/** The judgements that count as a hit — the ones with a score and a weight. */
export type RhythmHit = Exclude<RhythmJudgement, 'miss'>;

/** Running tally of one player's run. Plain JSON: it rides the wire as-is. */
export interface RhythmTally {
    perfect: number;
    great: number;
    good: number;
    miss: number;
    /** Presses that landed on no note at all. Never break the combo. */
    stray: number;
    /**
     * Notes that fell before this player joined (doc 26 §10.6, mid-song join).
     * Excluded from accuracy — you are not judged on music you were not in
     * the room for — but NOT from the score, which is why a late joiner
     * honestly loses to someone who played the whole song.
     */
    skipped: number;
}

export function emptyTally(): RhythmTally {
    return { perfect: 0, great: 0, good: 0, miss: 0, stray: 0, skipped: 0 };
}

/**
 * The judgement for a press that landed `deltaMs` from a note (signed: early
 * is negative, late positive — the sign is for the "EARLY"/"LATE" readout,
 * never for scoring, which is symmetric).
 *
 * Returns null when the press is outside even the miss window: that is not a
 * miss, it is a stray, and calling it a miss would punish a player for
 * drumming between notes.
 */
export function judge(deltaMs: number, windows = RHYTHM.windows): RhythmJudgement | null {
    const error = Math.abs(deltaMs);
    if (error <= windows.perfect) return 'perfect';
    if (error <= windows.great) return 'great';
    if (error <= windows.good) return 'good';
    if (error <= windows.miss) return 'miss';
    return null;
}

/**
 * The multiplier at this combo length. Walks the ladder top-down so a combo
 * past the last rung keeps the last rung's multiplier rather than falling off.
 */
export function comboMultiplier(combo: number, config = RHYTHM): number {
    let multiplier = 1;
    for (const rung of config.comboLadder) {
        if (combo >= rung.at) multiplier = rung.multiplier;
    }
    return multiplier;
}

/**
 * Score for one hit. `combo` is the combo AFTER this hit — the note that
 * takes you to 10 is the first one paid at 1.25x, which is what the counter
 * on screen says at the moment the number flies up.
 */
export function hitScore(judgement: RhythmHit, combo: number, config = RHYTHM): number {
    return Math.round(config.hitScore[judgement] * comboMultiplier(combo, config));
}

/**
 * Weighted accuracy, 0..1, over the notes this player was actually present
 * for. A run with nothing judged is 0, not NaN — the results panel divides by
 * it and a lobby that shows NaN% is worse than one that shows a zero.
 */
export function accuracy(tally: RhythmTally, config = RHYTHM): number {
    const judged = tally.perfect + tally.great + tally.good + tally.miss;
    if (judged === 0) return 0;
    const weight = config.accuracyWeight;
    const earned =
        tally.perfect * weight.perfect + tally.great * weight.great + tally.good * weight.good;
    return earned / judged;
}

/** The grade for an accuracy. Thresholds are best-first in the config. */
export function gradeFor(value: number, config = RHYTHM): RhythmGrade {
    for (const row of config.grades) {
        if (value >= row.minAccuracy) return row.grade;
    }
    return config.grades[config.grades.length - 1]!.grade;
}

/**
 * A full combo is "dropped nothing you were there for": no misses, and at
 * least one note judged. A player who joins on the last bar and hits both
 * notes has a full combo and is welcome to it — the payout that rides on it
 * is a flat bonus, not a multiplier, so it cannot be farmed by joining late.
 */
export function isFullCombo(tally: RhythmTally): boolean {
    return tally.miss === 0 && tally.perfect + tally.great + tally.good > 0;
}

/**
 * Poké earned. Per-judgement and capped, deliberately NOT a function of the
 * score: the score has a combo multiplier in it, and a multiplier on money is
 * how a rhythm station out-earns a dungeon floor.
 */
export function payout(tally: RhythmTally, config = RHYTHM): number {
    const pay = config.payout;
    const earned =
        tally.perfect * pay.perfect +
        tally.great * pay.great +
        tally.good * pay.good +
        (isFullCombo(tally) ? pay.fullComboBonus : 0);
    return Math.min(pay.max, Math.max(0, Math.floor(earned)));
}

/** Everything the results panel shows. Derived; never stored. */
export interface RhythmResult {
    chartId: string;
    tally: RhythmTally;
    score: number;
    maxCombo: number;
    accuracy: number;
    grade: RhythmGrade;
    fullCombo: boolean;
    money: number;
    /** Notes in the chart, including the ones skipped by a late join. */
    noteCount: number;
}

export function summarize(
    chartId: string,
    tally: RhythmTally,
    score: number,
    maxCombo: number,
    noteCount: number,
    config = RHYTHM,
): RhythmResult {
    const acc = accuracy(tally, config);
    return {
        chartId,
        tally,
        score,
        maxCombo,
        accuracy: acc,
        grade: gradeFor(acc, config),
        fullCombo: isFullCombo(tally),
        money: payout(tally, config),
        noteCount,
    };
}
