import { hashString } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { isRecord } from '../../../shared/lib/util/is-record';
import { mixSeed } from '../../../shared/lib/util/rng';
import type { BoutOutcome } from './colosseum-army-run';
import { ARMY_END_REASONS, type ArmyEndReason } from './colosseum-types';

/**
 * The Daily Card (doc 64 §16.3): one army run a game day, the same for
 * every player. Pure: the day's seeds, and the record of the days played.
 *
 * - The run seed comes from the day key, so the card and every offer are the
 *   day's (`colosseum-army-receipt.ts` derives them from it). The bout seeds
 *   come from the run seed, where a normal run's are drawn at Start.
 * - The record, `colosseum.daily.v1`, is a JSON string in `profile.settings`
 *   beside the receipt, so it commits in the same `mutateProfile`. `day` is
 *   the latest attempt, opened at the start: a row for today is what says
 *   the attempt is spent, because the next normal run overwrites the
 *   receipt. `best` is the best finished day.
 * - `day` also keeps what the friends ranking answered its result (`sent`,
 *   §16.7.7). `ColosseumDailyBoardService` reads it from boot on, so this file
 *   takes no value from the reducer, whose items and banks boot does not need.
 */

export const COLOSSEUM_DAILY_KEY = 'colosseum.daily.v1'; // gitleaks:allow (a settings key's name)

/** The bout seeds' own stream: no other salt in the Colosseum has this value. */
const DAILY_BOUT_SALT = 0xda17;

/** The day's run seed: an int32, as every run seed is. */
export function dailyRunSeed(dayKey: string): number {
    return hashString(`colosseum-daily:${dayKey}`) | 0;
}

/** The seed bout `bout` (0-based) of the daily run is fought on. */
export function dailyBoutSeed(runSeed: number, bout: number): number {
    return mixSeed(mixSeed(runSeed, DAILY_BOUT_SALT), bout);
}

/**
 * The card code: two builds can deal different cards on one day, because a
 * bank ships with each combat change. The same day and code is the same card.
 */
export function dailyCardCode(simVersion: string): string {
    return simVersion.slice(0, 4).toUpperCase();
}

// ─── The record ────────────────────────────────────────────────────────────

/** A bout's outcome as the receipt's marker and the record store it. */
export type DailyOutcome = 'W' | 'L' | 'D';

const OUTCOME_LETTER: Record<BoutOutcome, DailyOutcome> = { win: 'W', lose: 'L', draw: 'D' };

export function dailyOutcome(outcome: BoutOutcome): DailyOutcome {
    return OUTCOME_LETTER[outcome];
}

/** A day's attempt: in play while it has no `end`. */
export interface DailyAttempt {
    dayKey: string;
    /** `dailyCardCode` of the bank the card was dealt from. */
    code: string;
    /** One per bout played, in order. */
    outcomes: readonly DailyOutcome[];
    end?: ArmyEndReason;
    /** The Poké the run paid out, set with `end`. */
    paid?: number;
}

/** A finished attempt. */
export interface DailyResult extends DailyAttempt {
    end: ArmyEndReason;
    paid: number;
}

/**
 * What api-time answered the day's result, sent for the friends ranking (doc
 * 64 §16.7.7): it is the one friends see, another result of the account's was
 * there first (another save slot or device), or its day had closed.
 */
export const DAILY_SENT = ['counted', 'other', 'late'] as const;
export type DailySent = (typeof DAILY_SENT)[number];

/** The latest attempt. A finished one with no `sent` is still to be sent. */
export interface DailyDay extends DailyAttempt {
    sent?: DailySent;
}

/** The latest attempt, finished. */
export interface DailyDayResult extends DailyResult {
    sent?: DailySent;
}

export interface DailyRecord {
    /** The latest day played, in play or finished. */
    day: DailyDay | null;
    best: DailyResult | null;
}

export const EMPTY_DAILY_RECORD: DailyRecord = { day: null, best: null };

export type DailyStatus = 'open' | 'playing' | 'done';

export function isDailyDayKey(v: unknown): v is string {
    return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
}

export function isDailyOutcomes(v: unknown): v is DailyOutcome[] {
    return Array.isArray(v) && v.length <= BALANCE.colosseum.bouts && v.every(o => o === 'W' || o === 'L' || o === 'D');
}

export function isDailyResult<T extends DailyAttempt>(a: T | null): a is T & DailyResult {
    return a?.end !== undefined && a.paid !== undefined;
}

function readAttempt(v: unknown): DailyAttempt | null {
    if (!isRecord(v)) return null;
    const { dayKey, code, outcomes, end, paid } = v;
    if (!isDailyDayKey(dayKey) || typeof code !== 'string' || !/^[0-9A-Z]{1,4}$/.test(code) || !isDailyOutcomes(outcomes)) return null;
    const attempt = { dayKey, code, outcomes };
    if (end === undefined && paid === undefined) return attempt;
    // A called-off card is given back, never recorded.
    if (!ARMY_END_REASONS.includes(end as ArmyEndReason) || end === 'calledOff') return null;
    if (!Number.isSafeInteger(paid) || (paid as number) < 0) return null;
    return { ...attempt, end: end as ArmyEndReason, paid: paid as number };
}

/**
 * The latest attempt with its `sent`. One this build cannot read is left out,
 * so the result is sent again, which the server answers as it did the first time.
 */
function readDay(v: unknown): DailyDay | null {
    const day = readAttempt(v);
    const sent = isRecord(v) ? DAILY_SENT.find(s => s === v['sent']) : undefined;
    return isDailyResult(day) && sent ? { ...day, sent } : day;
}

/**
 * The record in the save. It never throws: what cannot be read is no record
 * (doc 64 §16.3). It holds no Poké, and a second attempt costs a second fee.
 */
export function readDailyRecord(settings: Record<string, unknown> | undefined): DailyRecord {
    const value = settings?.[COLOSSEUM_DAILY_KEY];
    if (typeof value !== 'string') return EMPTY_DAILY_RECORD;
    let parsed: unknown;
    try {
        parsed = JSON.parse(value);
    } catch {
        return EMPTY_DAILY_RECORD;
    }
    if (!isRecord(parsed)) return EMPTY_DAILY_RECORD;
    const best = readAttempt(parsed['best']);
    return { day: readDay(parsed['day']), best: isDailyResult(best) ? best : null };
}

/** The record as `profile.settings[COLOSSEUM_DAILY_KEY]` stores it. */
export function writeDailyRecord(record: DailyRecord): string {
    return JSON.stringify(record);
}

/**
 * Is `dayKey`'s attempt still to be taken? It says nothing about another
 * run being open: the start refuses that itself (`liveRun`).
 */
export function dailyStatus(record: DailyRecord, dayKey: string): DailyStatus {
    if (record.day?.dayKey !== dayKey) return 'open';
    return isDailyResult(record.day) ? 'done' : 'playing';
}

/** The attempt as it stands, in play: opened at the start, rewritten as each bout settles. */
export function playDaily(record: DailyRecord, attempt: DailyAttempt): DailyRecord {
    return { ...record, day: attempt };
}

/** The attempt is over: the day's result, and the best day's if it beats it. */
export function finishDaily(record: DailyRecord, result: DailyResult): DailyRecord {
    return { day: result, best: !record.best || betterDaily(result, record.best) ? result : record.best };
}

/** The card was called off: the day can be played again, and the best day stands. */
export function giveBackDaily(record: DailyRecord, dayKey: string): DailyRecord {
    return record.day?.dayKey === dayKey ? { ...record, day: null } : record;
}

/** The day's result while the friends ranking has had no answer for it, else null. */
export function unsentDaily(record: DailyRecord): DailyResult | null {
    return isDailyResult(record.day) && record.day.sent === undefined ? record.day : null;
}

/**
 * Keep the ranking's answer to `result` on the day. Null when the day is no
 * longer that result (the next card was started while it was on its way).
 */
export function markDailySent(record: DailyRecord, result: DailyResult, sent: DailySent): DailyRecord | null {
    const { day } = record;
    const same = isDailyResult(day) && day.dayKey === result.dayKey && day.code === result.code && day.end === result.end
        && day.paid === result.paid && day.outcomes.join('') === result.outcomes.join('');
    return same ? { ...record, day: { ...day, sent } } : null;
}

const wins = (a: DailyAttempt): number => a.outcomes.filter(o => o === 'W').length;

/** More bouts won, then more Poké. A tie is not better, so the earlier day stays the best. */
export function betterDaily(a: DailyResult, b: DailyResult): boolean {
    return wins(a) === wins(b) ? a.paid > b.paid : wins(a) > wins(b);
}
