import { SEEDED_SEALS, SEEDED_TEAM_VERDICTS } from '@singularity/pmd-contracts';
import {
    SEEDED_RECORD_SEALS,
    SEEDED_RECORD_TEAMS,
    beginSeededAttempt,
    betterSeededResult,
    checkpointSeededAttempt,
    finishSeededAttempt,
    seededPendingEnds,
    seededRecordOf,
    seededStatus,
    seededWeeklyBest,
    settleSeededEnd,
    withoutEarlierFloors,
    type PmdSeededRecord,
    type SeededAttempt,
    type SeededCheckpoint,
    type SeededFloorsNow,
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

describe('a day or week that started again on new floors (doc 87 §12)', () => {
    const RESTARTED = '2026-12-14T15:00:00.000Z';
    const floors = (key: string, more: Partial<SeededFloorsNow> = {}): SeededFloorsNow => ({ key, generatorVersion: 23, seed: 500, restartedAt: RESTARTED, ...more });
    const now = (more: Partial<SeededFloorsNow> = {}) => ({ daily: floors(DAY, more), weekly: floors(WEEK, more) });

    it('lets go of an attempt, a result and a best from the earlier floors, whether or not they say which', () => {
        const before: PmdSeededRecord = {
            // Written by a build from before the generator was kept.
            daily: { result: result(DAY) },
            weekly: { attempt: attempt(WEEK, { seed: 1, generatorVersion: 22 }), result: result(WEEK), best: result(WEEK, { seed: 1, generatorVersion: 22 }) },
        };
        const after = withoutEarlierFloors(before, now(), 23);
        expect(after).toEqual({ daily: {}, weekly: {} });
        expect(seededStatus(after, 'daily', DAY)).toEqual({ kind: 'open' });
        expect(beginSeededAttempt(after, 'daily', attempt()).began).toBe(true);
    });

    it('keeps what was played since, an offline attempt on the new floors too, and what is of another day or week', () => {
        const since: PmdSeededRecord = {
            daily: { attempt: attempt(DAY, { generatorVersion: 23 }), result: result('2026-12-13') },
            weekly: { result: result(WEEK, { seed: 500, generatorVersion: 23 }), best: result('2026-W50') },
        };
        expect(withoutEarlierFloors(since, now(), 23)).toBe(since);
    });

    it('tells two rounds of one generator apart by their seed, and only then', () => {
        const record: PmdSeededRecord = { weekly: { attempt: attempt(WEEK, { seed: 400, generatorVersion: 23 }) } };
        expect(withoutEarlierFloors(record, now(), 23)).toEqual({ weekly: {} });
        expect(withoutEarlierFloors(record, now({ restartedAt: undefined }), 23)).toBe(record);
    });

    it('changes nothing for a build that does not play the run, or with nothing released', () => {
        const record: PmdSeededRecord = { daily: { result: result(DAY) } };
        for (const build of [22, 24]) expect(withoutEarlierFloors(record, now(), build)).toBe(record);
        expect(withoutEarlierFloors(record, null, 23)).toBe(record);
    });

    it('reads the floors and marks back from the save, a seed only with its generator', () => {
        const stored: PmdSeededRecord = {
            weekly: {
                attempt: attempt(WEEK, { seed: 5, generatorVersion: 23, recording: { attemptKey: 'k' }, rewarded: true, paidBefore: true }),
                result: result(WEEK, { seed: 5, generatorVersion: 23, recording: { attemptKey: 'k', state: 'pending' }, rewarded: true, paidBefore: true }),
            },
            daily: { attempt: attempt(DAY, { generatorVersion: 23 }) },
        };
        expect(seededRecordOf(JSON.parse(JSON.stringify(stored)))).toEqual(stored);
        const odd = seededRecordOf({ daily: { attempt: { ...attempt(), seed: 5, paidBefore: true } } });
        expect(odd.daily?.attempt).toEqual(attempt());
    });
});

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

    it('keeps a daily cleared on its 50th floor, and a weekly cleared on its 99th, through the save (#6962)', () => {
        const daily = finishSeededAttempt(beginSeededAttempt({}, 'daily', attempt()).record, 'daily', result(DAY, { floor: 50, end: 'cleared' }));
        expect(daily.recorded).toBe(true);
        expect(seededStatus(daily.record, 'daily', DAY)).toEqual({ kind: 'done', result: result(DAY, { floor: 50, end: 'cleared' }) });
        const both = finishSeededAttempt(daily.record, 'weekly', result(WEEK, { floor: 99, end: 'cleared' })).record;
        expect(seededWeeklyBest(both, WEEK)?.floor).toBe(99);
        expect(seededRecordOf(JSON.parse(JSON.stringify(both)))).toEqual(both);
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

    describe('a recorded attempt (doc 87 §5.2, SR-5)', () => {
        const KEY = '7d4c4a7e-9a0b-4c6d-8f7e-1a2b3c4d5e6f'; // gitleaks:allow (a test attemptKey uuid)

        it('keeps the server seed and the recording through a checkpoint and a reload', () => {
            const recorded = attempt(DAY, { seed: 123_456, generatorVersion: 17, recording: { attemptKey: KEY } });
            const began = beginSeededAttempt({}, 'daily', recorded).record;
            const checked = checkpointSeededAttempt(began, 'daily', DAY, CHECKPOINT, 1000);
            const reloaded = seededRecordOf(JSON.parse(JSON.stringify(checked)));
            const back = reloaded.daily?.attempt;
            expect(back?.seed).toBe(123_456);
            expect(back?.generatorVersion).toBe(17);
            expect(back?.recording).toEqual({ attemptKey: KEY });
        });

        it('drops half a server seed, and a recording with no key, as unreadable', () => {
            const record = seededRecordOf({ daily: { attempt: { ...attempt(), seed: 5, recording: { attemptKey: '' } } } });
            expect(record.daily?.attempt?.seed).toBeUndefined();
            expect(record.daily?.attempt?.recording).toBeUndefined();
        });

        it('lists a pending end once, even when the weekly holds it as both its last and its best', () => {
            const pending = result(WEEK, { recording: { attemptKey: KEY, state: 'pending' } });
            const record = finishSeededAttempt({}, 'weekly', pending).record;
            expect(record.weekly?.best?.recording?.state).toBe('pending');
            expect(seededPendingEnds(record)).toEqual([{ mode: 'weekly', result: pending, attemptKey: KEY }]);
            // An unrecorded result (offline, a guest) owes nothing.
            expect(seededPendingEnds(finishSeededAttempt({}, 'daily', result(DAY)).record)).toEqual([]);
        });

        it('settles the end on every result that carries its key, and nothing else', () => {
            const pending = result(WEEK, { recording: { attemptKey: KEY, state: 'pending' } });
            const record = finishSeededAttempt({}, 'weekly', pending).record;
            const settled = settleSeededEnd(record, 'weekly', { attemptKey: KEY, state: 'recorded', timeMs: 2_300_000 });
            expect(settled.weekly?.result?.recording).toEqual({ attemptKey: KEY, state: 'recorded', timeMs: 2_300_000 });
            expect(settled.weekly?.best?.recording).toEqual({ attemptKey: KEY, state: 'recorded', timeMs: 2_300_000 });
            expect(seededPendingEnds(settled)).toEqual([]);
            // Another attempt's answer changes nothing: the same object back.
            expect(settleSeededEnd(record, 'weekly', { attemptKey: 'other', state: 'refused', code: 'seeded.pace' })).toBe(record);
            expect(settleSeededEnd(record, 'daily', { attemptKey: KEY, state: 'refused', code: 'seeded.pace' })).toBe(record);
        });

        it('reads each recording state back from the save, and drops one it cannot read', () => {
            const states = [
                { attemptKey: KEY, state: 'pending' },
                { attemptKey: KEY, state: 'recorded', timeMs: 5 },
                { attemptKey: KEY, state: 'refused', code: 'seeded.attempt-closed' },
            ];
            for (const recording of states) {
                expect(seededRecordOf({ daily: { result: { ...result(DAY), recording } } }).daily?.result?.recording).toEqual(recording);
            }
            for (const recording of [{ attemptKey: KEY, state: 'recorded' }, { attemptKey: KEY, state: 'lost' }, { state: 'pending' }]) {
                expect(seededRecordOf({ daily: { result: { ...result(DAY), recording } } }).daily?.result?.recording).toBeUndefined();
            }
        });

        it('keeps a recorded daily\'s team verdict, and only the verdict when it cannot read one (SR-8)', () => {
            // Spelled out in the file, to keep the contract's schemas out of the boot closure.
            expect(SEEDED_RECORD_TEAMS).toEqual(SEEDED_TEAM_VERDICTS);
            const read = (recording: object) =>
                seededRecordOf({ daily: { result: { ...result(DAY), recording } } }).daily?.result?.recording;
            const recorded = { attemptKey: KEY, state: 'recorded', timeMs: 5 };
            for (const team of SEEDED_TEAM_VERDICTS) expect(read({ ...recorded, team })).toEqual({ ...recorded, team });
            for (const team of ['a-later-word', null, 3]) expect(read({ ...recorded, team })).toEqual(recorded);
        });

        it('keeps the week\'s rewarded mark through a checkpoint and a reload, and never on an attempt the server did not open (doc 87 §10.3)', () => {
            const rewarded = attempt(WEEK, { salt: null, recording: { attemptKey: KEY }, rewarded: true });
            const checked = checkpointSeededAttempt(beginSeededAttempt({}, 'weekly', rewarded).record, 'weekly', WEEK, CHECKPOINT, 1000);
            expect(seededRecordOf(JSON.parse(JSON.stringify(checked))).weekly?.attempt?.rewarded).toBe(true);
            const read = (raw: object) => seededRecordOf({ weekly: { attempt: raw } }).weekly?.attempt;
            expect(read({ ...attempt(WEEK), rewarded: true })).not.toHaveProperty('rewarded');
            expect(read({ ...rewarded, rewarded: 'yes' })).not.toHaveProperty('rewarded');
        });

        it('settles the rewarded attempt with what it paid, and reads the grant back tolerantly (doc 87 §10.2)', () => {
            // Spelled out in the file, as the verdicts are.
            expect(SEEDED_RECORD_SEALS).toEqual(SEEDED_SEALS);
            const reward = { seal: 3 as const, vaultPoke: 1500, items: [{ itemId: 'reviver_seed', qty: 2 }], badges: ['trial-expert'] };
            const owed = result(WEEK, { rewarded: true, recording: { attemptKey: KEY, state: 'pending' } });
            const settled = settleSeededEnd(finishSeededAttempt({}, 'weekly', owed).record, 'weekly', { attemptKey: KEY, state: 'recorded', timeMs: 5, reward });
            const back = seededRecordOf(JSON.parse(JSON.stringify(settled))).weekly?.result;
            expect(back?.rewarded).toBe(true);
            expect(back?.recording).toEqual({ attemptKey: KEY, state: 'recorded', timeMs: 5, reward });

            const read = (grant: unknown) =>
                seededRecordOf({ weekly: { result: { ...owed, recording: { attemptKey: KEY, state: 'recorded', timeMs: 5, reward: grant } } } }).weekly?.result
                    ?.recording;
            // No seal this build knows is no grant; anything else unreadable is left out of it.
            for (const grant of [null, 'x', {}, { seal: 9 }, { seal: '3' }]) expect(read(grant)).toEqual({ attemptKey: KEY, state: 'recorded', timeMs: 5 });
            expect(read({ seal: 1, vaultPoke: -4, items: [{ itemId: 7 }, { itemId: 'joy_seed', qty: 0 }, 3], badges: [1, 'trial-explorer'] })).toMatchObject({
                reward: { seal: 1, vaultPoke: 0, items: [], badges: ['trial-explorer'] },
            });
        });
    });
});
