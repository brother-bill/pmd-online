import { enInstant, enText } from '../../../../testing/en-pack';
import type { SeededAttempt, SeededResult } from '../../../shared/lib/records/seeded-records';
import {
    formatSeededTime,
    seededEndOf,
    seededKeyFor,
    seededPresetName,
    seededResumeOf,
    seededRunForKey,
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
        const base = { t, dayKey: '2026-12-11', weekKey: '2026-W50' };
        expect(seededStatusLine({ ...base, record: {} }, 'daily')).toBe(enText('set_out.seeded.status.open'));
        expect(seededStatusLine({ ...base, record: {} }, 'weekly')).toBe(enText('set_out.seeded.status.weekly_none'));
        expect(seededStatusLine({ ...base, record: { daily: { result: RESULT } } }, 'daily')).toBe(
            enInstant('set_out.seeded.status.played', { floor: 47, time: '38:12' }),
        );
        expect(seededStatusLine({ ...base, record: { weekly: { best: { ...RESULT, key: '2026-W50' } } } }, 'weekly')).toBe(
            enInstant('set_out.seeded.status.weekly_best', { floor: 47, time: '38:12' }),
        );
    });
});
