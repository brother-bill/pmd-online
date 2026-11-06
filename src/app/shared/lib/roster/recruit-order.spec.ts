import { newestRecruitFirst, nextRecruitedAt } from './recruit-order';

const NOW = Date.parse('2026-11-06T12:00:00.000Z');

describe('nextRecruitedAt', () => {
    it('is now for an empty roster or one stamped in the past', () => {
        expect(nextRecruitedAt([], NOW)).toBe('2026-11-06T12:00:00.000Z');
        expect(nextRecruitedAt([{ recruitedAt: '2026-11-01T00:00:00.000Z' }], NOW)).toBe('2026-11-06T12:00:00.000Z');
    });

    it('is 1ms after the newest stamp when that stamp is now', () => {
        expect(nextRecruitedAt([{ recruitedAt: '2026-11-06T12:00:00.000Z' }], NOW)).toBe('2026-11-06T12:00:00.001Z');
    });

    it('stays after the newest stamp when the clock stepped back', () => {
        const roster = [{ recruitedAt: '2026-11-01T00:00:00.000Z' }, { recruitedAt: '2026-11-06T12:00:05.000Z' }];
        expect(nextRecruitedAt(roster, NOW)).toBe('2026-11-06T12:00:05.001Z');
    });

    it('skips a missing or unreadable stamp', () => {
        expect(nextRecruitedAt([{}, { recruitedAt: 'not a date' }], NOW)).toBe('2026-11-06T12:00:00.000Z');
    });
});

describe('newestRecruitFirst', () => {
    it('puts the newest stamp first and breaks a tie on id, whatever the input order', () => {
        const rows = [
            { id: 'b', recruitedAt: '2026-11-01T00:00:00.000Z' },
            { id: 'old', recruitedAt: '2026-10-01T00:00:00.000Z' },
            { id: 'a', recruitedAt: '2026-11-01T00:00:00.000Z' },
            { id: 'new', recruitedAt: '2026-11-02T00:00:00.000Z' },
        ];
        const expected = ['new', 'a', 'b', 'old'];
        expect([...rows].sort(newestRecruitFirst).map(r => r.id)).toEqual(expected);
        expect([...rows].reverse().sort(newestRecruitFirst).map(r => r.id)).toEqual(expected);
    });
});
