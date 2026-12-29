import { SEEDED_ATTEMPT_ERRORS, type SeededTodayResponse } from '@singularity/pmd-contracts';
import { enInstant, enText } from '../../../../testing/en-pack';
import type { SeededAttempt, SeededResult } from '../../../shared/lib/records/seeded-records';
import {
    SEEDED_RESTARTED_CODE,
    formatSeededTime,
    seededEndOf,
    seededGeneratorStatus,
    seededKeyFor,
    seededNewFloors,
    seededNewFloorsKey,
    seededPresetName,
    seededRecordingLine,
    seededResumeOf,
    seededRunForKey,
    seededRunOfAttempt,
    seededStartOf,
    seededShareLine,
    seededStatusLine,
    seededTimeLeftLabel,
    seededTimeLeftMs,
} from './seeded-entry';

/** The seeded runs' entry and result (doc 87 §4.4, SR-3), against the real en.json. */

const t = (key: string, params?: Record<string, string | number>) => enInstant(key, params);

const RESULT: SeededResult = {
    key: '2026-12-11',
    floor: 47,
    turns: 2210,
    elapsedMs: (38 * 60 + 12) * 1000,
    end: 'fainted',
    team: ['Pikachu', 'Togepi', 'Mudkip'],
    at: '',
};

describe('seeded-entry (doc 87 §4.4, SR-3)', () => {
    it('copies the line the doc gives, plain text for Discord', () => {
        expect(seededShareLine(t, 'daily', RESULT)).toBe('Daily Descent 2026-12-11 · B47F · 38:12 · Pikachu, Togepi, Mudkip');
        expect(seededShareLine(t, 'weekly', { ...RESULT, key: '2026-W50' })).toBe(
            'Weekly Trial 2026-W50 · B47F · 38:12 · Pikachu, Togepi, Mudkip',
        );
    });

    it('names the week\'s omen after the week, in words (doc 95 §1.4, RM-2)', () => {
        // 2027-W02 is the first omen week (Trawl), 2027-W03 the second.
        expect(seededShareLine(t, 'weekly', { ...RESULT, key: '2027-W02' })).toBe(
            'Weekly Trial 2027-W02 · Trawl · B47F · 38:12 · Pikachu, Togepi, Mudkip',
        );
        expect(seededShareLine(t, 'weekly', { ...RESULT, key: '2027-W03' })).toContain(' · Hallucination · ');
        // The daily never carries one.
        expect(seededShareLine(t, 'daily', { ...RESULT, key: '2027-01-12' })).not.toContain('Trawl');
    });

    it('writes a time as m:ss, and h:mm:ss past the hour', () => {
        expect(formatSeededTime(0)).toBe('0:00');
        expect(formatSeededTime(65_900)).toBe('1:05');
        expect(formatSeededTime((3600 + 2 * 60 + 3) * 1000)).toBe('1:02:03');
        expect(formatSeededTime(-5)).toBe('0:00');
    });

    it('keys the daily on the game day and the weekly on the game week', () => {
        const clock = { gameDay: () => '2026-12-14', gameWeek: () => '2026-W51' };
        expect(seededKeyFor('daily', clock)).toBe('2026-12-14');
        expect(seededKeyFor('weekly', clock)).toBe('2026-W51');
        expect(seededRunForKey('daily', '2026-12-14')?.mode).toBe('daily');
        expect(seededRunForKey('weekly', '2026-W51')?.mode).toBe('weekly');
        expect(seededRunForKey('daily', 'nonsense')).toBeNull();
    });

    it('runs the daily to 02:00 New York and the weekly to the next week\'s first game day', () => {
        // Thursday 2026-11-05 10:30 EST.
        const now = new Date('2026-11-05T15:30:00Z');
        expect(seededTimeLeftMs('daily', now)).toBe((15 * 60 + 30) * 60_000);
        // Monday 2026-11-09 02:00 EST.
        expect(now.getTime() + seededTimeLeftMs('weekly', now)).toBe(Date.parse('2026-11-09T07:00:00Z'));
        expect(seededTimeLeftLabel(t, (15 * 60 + 30) * 60_000)).toBe(enInstant('set_out.seeded.time_left_hours', { hours: 15, minutes: 30 }));
        expect(seededTimeLeftLabel(t, (3 * 24 + 4) * 3_600_000)).toBe(enInstant('set_out.seeded.time_left_days', { days: 3, hours: 4 }));
    });

    it('reads an end reason as the attempt\'s end', () => {
        expect(seededEndOf('clear')).toBe('cleared');
        expect(seededEndOf('defeat')).toBe('fainted');
        expect(seededEndOf('escape')).toBe('gave-up');
        expect(seededEndOf(null)).toBe('gave-up');
    });

    it('turns a checkpoint into the run\'s resume, its copies in the Pit\'s slot; none before the first floor', () => {
        const bare: SeededAttempt = { key: 'd', salt: 1, startedAt: '', floor: 1, turns: 0, elapsedMs: 0, team: [] };
        expect(seededResumeOf(bare)).toBeNull();
        const team = [{ rosterId: 'a', species: 'Pikachu', dexNo: 25, level: 8, xp: 9, moves: ['Growl'] }];
        const resume = seededResumeOf({
            ...bare,
            checkpoint: { floor: 9, belly: 50, inventory: [{ itemKey: 'oran_berry', count: 1 }], turnCount: 77, money: 30, team },
        });
        expect(resume).toEqual({
            floor: 9,
            belly: 50,
            inventory: [{ itemKey: 'oran_berry', count: 1 }],
            turnCount: 77,
            turnsOnFloor: 0,
            money: 30,
            pitParty: team,
        });
        expect(resume?.pitParty?.[0]).not.toBe(team[0]);
    });

    it('names a preset, and falls back to its id for one this build has no row for', () => {
        expect(seededPresetName(t, 'kanto-starters')).toBe(enText('dungeon.seeded.preset.kanto-starters'));
        // ngx-utils hands an unknown key back as itself.
        const lenient = (key: string) => (key.endsWith('not-a-preset') ? key : enText(key));
        expect(seededPresetName(lenient, 'not-a-preset')).toBe('not-a-preset');
    });

    it('says where each mode stands in words', () => {
        // The build plays each key's own generator, whatever today's pins say.
        const daily = seededRunForKey('daily', '2026-12-11')!.generatorVersion;
        expect(seededRunForKey('weekly', '2026-W50')!.generatorVersion).toBe(daily);
        const base = { t, dayKey: '2026-12-11', weekKey: '2026-W50', generatorVersion: daily };
        expect(seededStatusLine({ ...base, record: {} }, 'daily')).toBe(enText('set_out.seeded.status.open'));
        expect(seededStatusLine({ ...base, record: {} }, 'weekly')).toBe(enText('set_out.seeded.status.weekly_none'));
        expect(seededStatusLine({ ...base, record: { daily: { result: RESULT } } }, 'daily')).toBe(
            enInstant('set_out.seeded.status.played', { floor: 47, time: '38:12' }),
        );
        expect(seededStatusLine({ ...base, record: { weekly: { best: { ...RESULT, key: '2026-W50' } } } }, 'weekly')).toBe(
            enInstant('set_out.seeded.status.weekly_best', { floor: 47, time: '38:12' }),
        );
    });

    /** Both runs of 2026-12-11 as api-time releases them on `generatorVersion`. */
    const released = (generatorVersion: number, restartedAt?: string): SeededTodayResponse => {
        const of = (mode: 'daily' | 'weekly', key: string) => ({
            mode, key, generatorVersion, seed: 9, releasedAt: '2026-12-11T07:00:00.000Z', ...(restartedAt ? { restartedAt } : {}),
        });
        return { daily: of('daily', '2026-12-11'), weekly: of('weekly', '2026-W50'), nextDayAt: '2026-12-12T07:00:00.000Z' };
    };

    it('says why a build on another generator cannot play the run, in place of open or no attempt (#7345)', () => {
        const run = 30;
        const base = { t, dayKey: '2026-12-11', weekKey: '2026-W50', record: {}, released: released(run) };
        for (const mode of ['daily', 'weekly'] as const) {
            // Newer: its floors open soon, and no reload. Older: reload for the update.
            expect(seededStatusLine({ ...base, generatorVersion: run + 1 }, mode)).toBe(enText('set_out.seeded.status.newer'));
            expect(seededStatusLine({ ...base, generatorVersion: run - 1 }, mode)).toBe(enText('set_out.seeded.status.older'));
        }
        expect(enText('set_out.seeded.status.newer')).not.toMatch(/reload/i);
        // An attempt in play, a spent day and a week's best keep their own words.
        expect(seededStatusLine({ ...base, generatorVersion: run + 1, record: { daily: { result: RESULT } } }, 'daily')).toBe(
            enInstant('set_out.seeded.status.played', { floor: 47, time: '38:12' }),
        );
        expect(
            seededStatusLine({ ...base, generatorVersion: run + 1, record: { weekly: { best: { ...RESULT, key: '2026-W50' } } } }, 'weekly'),
        ).toBe(enInstant('set_out.seeded.status.weekly_best', { floor: 47, time: '38:12' }));
        // The same build, no release read, another day's release, or a key no run has: nothing to say.
        expect(seededGeneratorStatus(t, 'daily', '2026-12-11', released(run), run)).toBeNull();
        expect(seededGeneratorStatus(t, 'daily', '2026-12-11', null, run)).toBeNull();
        expect(seededGeneratorStatus(t, 'daily', '2026-12-12', released(run), run + 1)).toBeNull();
        expect(seededGeneratorStatus(t, 'daily', 'not-a-day', released(run), run + 1)).toBeNull();
    });

    it('says of a day or week on new floors only what it always says, and marks it for the icon (doc 87 §12)', () => {
        const again = released(30, '2026-12-11T15:00:00.000Z');
        const base = { t, dayKey: '2026-12-11', weekKey: '2026-W50', record: {}, generatorVersion: 30, released: again };
        expect(seededStatusLine(base, 'daily')).toBe(enText('set_out.seeded.status.open'));
        expect(seededStatusLine(base, 'weekly')).toBe(enText('set_out.seeded.status.weekly_none'));
        expect(seededStatusLine({ ...base, generatorVersion: 29 }, 'daily')).toBe(enText('set_out.seeded.status.older'));
        expect(seededNewFloors(again, 'daily', '2026-12-11')).toBe(true);
        expect(seededNewFloors(again, 'weekly', '2026-W50')).toBe(true);
        // The next week, a run that never changed, and nothing read yet have none.
        expect(seededNewFloors(again, 'weekly', '2026-W51')).toBe(false);
        expect(seededNewFloors(released(30), 'daily', '2026-12-11')).toBe(false);
        expect(seededNewFloors(null, 'daily', '2026-12-11')).toBe(false);
        expect(enText(seededNewFloorsKey('weekly'))).toBe('New floors since this week began, after an update. It still resets on Monday.');
        expect(enText(seededNewFloorsKey('daily'))).toBe('New floors since today began, after an update.');
    });

    describe('phase 2: where an attempt takes its seed (doc 87 §5.2, SR-5)', () => {
        const DAY = '2026-12-15';
        const ATTEMPT_KEY = '7d4c4a7e-9a0b-4c6d-8f7e-1a2b3c4d5e6f'; // gitleaks:allow (a test attemptKey uuid)

        it('plays a recorded attempt on the ticket\'s day, seed and generator, and keeps its key', () => {
            const start = seededStartOf('daily', DAY, {
                kind: 'recorded',
                ticket: { attemptKey: ATTEMPT_KEY, key: DAY, seed: 4_000_000_000, generatorVersion: 17 },
            });
            const pub = seededRunForKey('daily', DAY)!;
            expect(start?.run).toEqual({ ...pub, seed: 4_000_000_000, generatorVersion: 17 });
            expect(start?.attempt).toEqual({
                key: DAY,
                seed: 4_000_000_000,
                generatorVersion: 17,
                recording: { attemptKey: ATTEMPT_KEY },
            });
        });

        it('plays a guest\'s released seed unrecorded, and the weekly keeps its preset', () => {
            const week = seededKeyFor('weekly', { gameDay: () => DAY, gameWeek: () => '2026-W51' });
            const start = seededStartOf('weekly', week, { kind: 'released', release: { key: week, seed: 77, generatorVersion: 17 } });
            expect(start?.run.seed).toBe(77);
            expect(start?.run).toMatchObject({ mode: 'weekly', preset: expect.any(Object) });
            expect(start?.attempt.recording).toBeUndefined();
        });

        it('plays the public seed with no answer, on this build\'s own floors: phase 1, never recorded', () => {
            const start = seededStartOf('daily', DAY, { kind: 'public' }, 30);
            expect(start?.run).toEqual({ ...seededRunForKey('daily', DAY), generatorVersion: 30 });
            expect(start?.attempt).toEqual({ key: DAY, generatorVersion: 30 });
        });

        it('keeps the server\'s marks: a rewarded attempt, and one the week had paid before (doc 87 §12)', () => {
            const ticket = { attemptKey: ATTEMPT_KEY, key: '2026-W51', seed: 5, generatorVersion: 30, rewarded: true };
            const marks = (more: object) => seededStartOf('weekly', '2026-W51', { kind: 'recorded', ticket: { ...ticket, ...more } })?.attempt;
            expect(marks({})).toMatchObject({ rewarded: true });
            expect(marks({})).not.toHaveProperty('paidBefore');
            expect(marks({ paidBefore: true })).toMatchObject({ rewarded: true, paidBefore: true });
            expect(marks({ rewarded: false, paidBefore: true })).not.toHaveProperty('paidBefore');
        });

        it('lays a saved attempt\'s floors again from the seed it started on', () => {
            const base = { key: DAY, salt: 1, startedAt: '', floor: 3, turns: 0, elapsedMs: 0, team: [] } satisfies SeededAttempt;
            expect(seededRunOfAttempt('daily', base)).toEqual(seededRunForKey('daily', DAY));
            expect(seededRunOfAttempt('daily', { ...base, seed: 9, generatorVersion: 17 })?.seed).toBe(9);
            // An offline attempt: the public seed, on the build it began on.
            expect(seededRunOfAttempt('daily', { ...base, generatorVersion: 30 })).toEqual({ ...seededRunForKey('daily', DAY), generatorVersion: 30 });
        });

        it('says where a result stands with the server', () => {
            expect(seededRecordingLine(t, 'daily', RESULT)).toBe(enText('dungeon.seeded.record.unrecorded'));
            expect(seededRecordingLine(t, 'daily', { ...RESULT, recording: { attemptKey: ATTEMPT_KEY, state: 'pending' } })).toBe(
                enText('dungeon.seeded.record.pending'),
            );
            expect(seededRecordingLine(t, 'daily', { ...RESULT, recording: { attemptKey: ATTEMPT_KEY, state: 'refused', code: 'seeded.pace' } })).toBe(
                enText('dungeon.seeded.record.refused'),
            );
            // Its day or week started again while it was played (doc 87 §12): one line, whatever the attempt was.
            expect(SEEDED_RESTARTED_CODE).toBe(SEEDED_ATTEMPT_ERRORS.attemptRestarted);
            const restarted = { ...RESULT, recording: { attemptKey: ATTEMPT_KEY, state: 'refused' as const, code: SEEDED_RESTARTED_CODE } };
            expect(seededRecordingLine(t, 'daily', restarted)).toBe(enText('dungeon.seeded.record.restarted'));
            expect(seededRecordingLine(t, 'weekly', { ...restarted, rewarded: true })).toBe(enText('dungeon.seeded.record.restarted'));
            expect(
                seededRecordingLine(t, 'daily', { ...RESULT, recording: { attemptKey: ATTEMPT_KEY, state: 'recorded', timeMs: (38 * 60 + 40) * 1000 } }),
            ).toBe('Recorded: B47F in 38:40 by the server\'s clock. Your friends see it on the friends board.');
        });

        it('a recorded weekly is on the friends board only when it was the rewarded attempt (doc 87 §10.5)', () => {
            const recorded: SeededResult = { ...RESULT, recording: { attemptKey: ATTEMPT_KEY, state: 'recorded', timeMs: 1000 } };
            const params = { floor: RESULT.floor, time: '0:01' };
            expect(seededRecordingLine(t, 'weekly', recorded)).toBe(enInstant('dungeon.seeded.record.recorded_practice', params));
            expect(seededRecordingLine(t, 'weekly', { ...recorded, rewarded: true })).toBe(enInstant('dungeon.seeded.record.recorded', params));
        });

        it('marks an attempt rewarded from the server\'s ticket alone (doc 87 §10.3)', () => {
            const ticket = { attemptKey: ATTEMPT_KEY, key: '2026-W51', seed: 5, generatorVersion: 17 };
            const attemptOf = (rewarded?: boolean) =>
                seededStartOf('weekly', '2026-W51', { kind: 'recorded', ticket: { ...ticket, ...(rewarded === undefined ? {} : { rewarded }) } })?.attempt;
            expect(attemptOf(true)).toMatchObject({ rewarded: true, recording: { attemptKey: ATTEMPT_KEY } });
            expect(attemptOf(false)).not.toHaveProperty('rewarded');
            expect(attemptOf()).not.toHaveProperty('rewarded');
        });
    });
});
