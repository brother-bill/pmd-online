import { enInstant, enText } from '../../../../testing/en-pack';
import type { SeededAttempt, SeededResult } from '../../../shared/lib/records/seeded-records';
import {
    formatSeededTime,
    seededEndOf,
    seededGeneratorStatus,
    seededKeyFor,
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

    it('says why a build on another generator cannot play the run, in place of open or no attempt (#7345)', () => {
        const run = seededRunForKey('daily', '2026-12-11')!.generatorVersion;
        // A pin table of the spec's own: the next generator from Wednesday 2027-01-06.
        const pins = [
            { fromDay: '2026-12-01', version: run },
            { fromDay: '2027-01-06', version: run + 1 },
        ];
        const base = { t, dayKey: '2026-12-11', weekKey: '2026-W50', record: {}, pins };
        // Newer: the date its floors start, and no reload.
        expect(seededStatusLine({ ...base, generatorVersion: run + 1 }, 'daily')).toBe(
            enInstant('set_out.seeded.status.newer_daily', { date: '2027-01-06' }),
        );
        expect(seededStatusLine({ ...base, generatorVersion: run + 1 }, 'weekly')).toBe(
            enInstant('set_out.seeded.status.newer_weekly', { date: '2027-01-11' }),
        );
        expect(seededStatusLine({ ...base, generatorVersion: run + 1 }, 'daily')).not.toMatch(/reload/i);
        expect(seededStatusLine({ ...base, generatorVersion: run + 9 }, 'daily')).toBe(enText('set_out.seeded.status.newer_undated'));
        // Older: reload for the update.
        expect(seededStatusLine({ ...base, generatorVersion: run - 1 }, 'daily')).toBe(enText('set_out.seeded.status.older'));
        expect(seededStatusLine({ ...base, generatorVersion: run - 1 }, 'weekly')).toBe(enText('set_out.seeded.status.older'));
        // An attempt in play, a spent day and a week's best keep their own words.
        expect(seededStatusLine({ ...base, generatorVersion: run + 1, record: { daily: { result: RESULT } } }, 'daily')).toBe(
            enInstant('set_out.seeded.status.played', { floor: 47, time: '38:12' }),
        );
        expect(
            seededStatusLine({ ...base, generatorVersion: run + 1, record: { weekly: { best: { ...RESULT, key: '2026-W50' } } } }, 'weekly'),
        ).toBe(enInstant('set_out.seeded.status.weekly_best', { floor: 47, time: '38:12' }));
        // The same build, or a key no run has: nothing to say.
        expect(seededGeneratorStatus(t, 'daily', '2026-12-11', run, pins)).toBeNull();
        expect(seededGeneratorStatus(t, 'daily', 'not-a-day', run + 1, pins)).toBeNull();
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

        it('plays the public seed with no answer: phase 1, nothing server-held, never recorded', () => {
            const start = seededStartOf('daily', DAY, { kind: 'public' });
            expect(start?.run).toEqual(seededRunForKey('daily', DAY));
            expect(start?.attempt).toEqual({ key: DAY });
        });

        it('lays a saved attempt\'s floors again from the seed it started on', () => {
            const base = { key: DAY, salt: 1, startedAt: '', floor: 3, turns: 0, elapsedMs: 0, team: [] } satisfies SeededAttempt;
            expect(seededRunOfAttempt('daily', base)).toEqual(seededRunForKey('daily', DAY));
            expect(seededRunOfAttempt('daily', { ...base, seed: 9, generatorVersion: 17 })?.seed).toBe(9);
        });

        it('says where a result stands with the server', () => {
            expect(seededRecordingLine(t, 'daily', RESULT)).toBe(enText('dungeon.seeded.record.unrecorded'));
            expect(seededRecordingLine(t, 'daily', { ...RESULT, recording: { attemptKey: ATTEMPT_KEY, state: 'pending' } })).toBe(
                enText('dungeon.seeded.record.pending'),
            );
            expect(seededRecordingLine(t, 'daily', { ...RESULT, recording: { attemptKey: ATTEMPT_KEY, state: 'refused', code: 'seeded.pace' } })).toBe(
                enText('dungeon.seeded.record.refused'),
            );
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
