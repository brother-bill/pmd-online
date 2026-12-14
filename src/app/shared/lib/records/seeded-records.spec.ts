import {
    beginSeededAttempt,
    betterSeededResult,
    checkpointSeededAttempt,
    finishSeededAttempt,
    seededRecordOf,
    seededStatus,
    seededWeeklyBest,
    type PmdSeededRecord,
    type SeededAttempt,
    type SeededCheckpoint,
    type SeededResult,
} from './seeded-records';

/** The seeded runs' record (doc 87 §4.4, §7 Q4; SR-3): one daily attempt, the weekly's best. */

const DAY = '2026-12-14';
const WEEK = '2026-W51';

function attempt(key = DAY, extra: Partial<SeededAttempt> = {}): SeededAttempt {
    return { key, salt: 99, startedAt: '2026-12-14T08:00:00.000Z', floor: 1, turns: 0, elapsedMs: 0, team: [], ...extra };
}

function result(key: string, extra: Partial<SeededResult> = {}): SeededResult {
    return { key, floor: 10, turns: 300, elapsedMs: 600_000, end: 'fainted', team: ['Pikachu'], at: 'x', ...extra };
}

const CHECKPOINT: SeededCheckpoint = {
    floor: 7,
    belly: 64,
    inventory: [{ itemKey: 'oran_berry', count: 2 }, { itemKey: 'big_apple', count: 1, sticky: true }],
    party: [{ rosterId: 'a', hp: 20, maxHp: 30, pp: [10, 5] }],
    team: [{ rosterId: 'a', species: 'Pikachu', dexNo: 25, level: 8, xp: 90, moves: ['Thunder Shock'], heldItem: null }],
    turnCount: 210,
    maxBellyRaise: 5,
    money: 120,
};

describe('seeded-records (doc 87 §4.4, SR-3)', () => {
    it('an empty record is open for the day and the week', () => {
        expect(seededStatus({}, 'daily', DAY)).toEqual({ kind: 'open' });
        expect(seededStatus({}, 'weekly', WEEK)).toEqual({ kind: 'open' });
        expect(seededStatus({}, 'daily', '')).toEqual({ kind: 'open' });
    });

    it('allows one daily attempt: begun, it is in play; finished, the day is done; neither begins again', () => {
        const began = beginSeededAttempt({}, 'daily', attempt());
        expect(began.began).toBe(true);
        expect(seededStatus(began.record, 'daily', DAY)).toEqual({ kind: 'in-progress', attempt: attempt() });
        // In play: refused (the square resumes it instead), the same object back.
        const again = beginSeededAttempt(began.record, 'daily', attempt(DAY, { salt: 5 }));
        expect(again).toEqual({ record: began.record, began: false });
        expect(again.record).toBe(began.record);

        const done = finishSeededAttempt(began.record, 'daily', result(DAY));
        expect(done.recorded).toBe(true);
        expect(done.record.daily?.attempt).toBeUndefined();
        expect(seededStatus(done.record, 'daily', DAY)).toEqual({ kind: 'done', result: result(DAY) });
        expect(beginSeededAttempt(done.record, 'daily', attempt()).began).toBe(false);
        // A second ending (another tab) replaces nothing.
        const twice = finishSeededAttempt(done.record, 'daily', result(DAY, { floor: 99 }));
        expect(twice.recorded).toBe(false);
        expect(twice.record).toBe(done.record);
        // Tomorrow is a new day.
        expect(seededStatus(done.record, 'daily', '2026-12-15')).toEqual({ kind: 'open' });
        expect(beginSeededAttempt(done.record, 'daily', attempt('2026-12-15')).began).toBe(true);
    });

    it('spends the day even when the begin never reached the save', () => {
        const done = finishSeededAttempt({}, 'daily', result(DAY));
        expect(done.recorded).toBe(true);
        expect(seededStatus(done.record, 'daily', DAY).kind).toBe('done');
    });

    it('a day-old attempt left unfinished is not today\'s, and today\'s begins over it', () => {
        const old = beginSeededAttempt({}, 'daily', attempt('2026-12-13')).record;
        expect(seededStatus(old, 'daily', DAY)).toEqual({ kind: 'open' });
        const today = beginSeededAttempt(old, 'daily', attempt());
        expect(today.began).toBe(true);
        expect(today.record.daily?.attempt?.key).toBe(DAY);
    });

    it('folds a floor\'s checkpoint into the attempt in play, deepest floor only going down', () => {
        const record = beginSeededAttempt({}, 'daily', attempt()).record;
        const at7 = checkpointSeededAttempt(record, 'daily', DAY, CHECKPOINT, 1_234.6);
        expect(at7.daily?.attempt).toMatchObject({ floor: 7, turns: 210, elapsedMs: 1_234, team: ['Pikachu'], checkpoint: CHECKPOINT });
        const back = checkpointSeededAttempt(at7, 'daily', DAY, { ...CHECKPOINT, floor: 3 }, 2_000);
        expect(back.daily?.attempt?.floor).toBe(7);
        // No attempt of that key: ignored, the same object back.
        expect(checkpointSeededAttempt(at7, 'daily', '2026-12-15', CHECKPOINT, 1)).toBe(at7);
        const finished = finishSeededAttempt(at7, 'daily', result(DAY)).record;
        expect(checkpointSeededAttempt(finished, 'daily', DAY, CHECKPOINT, 1)).toBe(finished);
    });

    it('keeps the weekly\'s best of its week: deeper wins, then a clear, then the faster time', () => {
        let record: PmdSeededRecord = beginSeededAttempt({}, 'weekly', attempt(WEEK)).record;
        record = finishSeededAttempt(record, 'weekly', result(WEEK, { floor: 20 })).record;
        expect(seededWeeklyBest(record, WEEK)?.floor).toBe(20);
        // The weekly is never "done": another attempt begins.
        expect(seededStatus(record, 'weekly', WEEK)).toEqual({ kind: 'open' });
        expect(beginSeededAttempt(record, 'weekly', attempt(WEEK)).began).toBe(true);
        record = finishSeededAttempt(record, 'weekly', result(WEEK, { floor: 12 })).record;
        expect(record.weekly?.result?.floor).toBe(12);
        expect(seededWeeklyBest(record, WEEK)?.floor).toBe(20);
        record = finishSeededAttempt(record, 'weekly', result(WEEK, { floor: 20, elapsedMs: 1 })).record;
        expect(seededWeeklyBest(record, WEEK)?.elapsedMs).toBe(1);
        // A new week starts its own best.
        record = finishSeededAttempt(record, 'weekly', result('2026-W52', { floor: 2 })).record;
        expect(seededWeeklyBest(record, '2026-W52')?.floor).toBe(2);
        expect(seededWeeklyBest(record, WEEK)).toBeNull();
    });

    it('refuses a weekly begin only while this week\'s attempt is in play', () => {
        const record = beginSeededAttempt({}, 'weekly', attempt(WEEK)).record;
        expect(beginSeededAttempt(record, 'weekly', attempt(WEEK)).began).toBe(false);
        expect(beginSeededAttempt(record, 'weekly', attempt('2026-W52')).began).toBe(true);
    });

    it('orders results by depth, a clear, time, then turns', () => {
        expect(betterSeededResult(result(DAY, { floor: 11 }), result(DAY))).toBe(true);
        expect(betterSeededResult(result(DAY, { end: 'cleared' }), result(DAY))).toBe(true);
        expect(betterSeededResult(result(DAY, { elapsedMs: 5 }), result(DAY))).toBe(true);
        expect(betterSeededResult(result(DAY, { turns: 1 }), result(DAY))).toBe(true);
        expect(betterSeededResult(result(DAY), result(DAY))).toBe(false);
        expect(betterSeededResult(result(DAY), null)).toBe(true);
    });

    it('reads what a save holds tolerantly: a field it cannot read is dropped, never thrown on', () => {
        expect(seededRecordOf(undefined)).toEqual({});
        expect(seededRecordOf('junk')).toEqual({});
        expect(seededRecordOf({ daily: { attempt: { key: 7 }, result: { key: DAY, floor: 3, end: 'won' } } })).toEqual({ daily: {} });
        const stored = finishSeededAttempt(
            checkpointSeededAttempt(beginSeededAttempt({}, 'weekly', attempt(WEEK)).record, 'weekly', WEEK, CHECKPOINT, 10),
            'daily',
            result(DAY),
        ).record;
        // A record round-trips through JSON (the save blob) unchanged.
        expect(seededRecordOf(JSON.parse(JSON.stringify(stored)))).toEqual(stored);
        const hostile = seededRecordOf({
            weekly: { attempt: { key: WEEK, salt: 1.5, floor: -3, checkpoint: { floor: 2, belly: 10, inventory: [{ itemKey: 'x', count: 0 }, 5] } } },
        });
        expect(hostile.weekly?.attempt).toMatchObject({ salt: null, floor: 1, checkpoint: { floor: 2, inventory: [] } });
    });
});
