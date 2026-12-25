import type { MyGuildMember } from './guild-last-online.contract';
import { agoText, lastOnlineByMember, type LastOnline } from './guild-last-online';

/** Noon, so an age in whole days is the same number of calendar days in any time zone. */
const NOW = new Date(2026, 11, 24, 12, 0).getTime();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function member(userId: number, lastOnlineAt?: string): MyGuildMember {
    return {
        player: { userId, teamName: '', alias: `P${userId}`, aliasAvatar: '0025', leaderSpecies: 'Pikachu', rankTier: 1 },
        role: 'member',
        joinedAt: '2026-11-03T00:00:00.000Z',
        ...(lastOnlineAt === undefined ? {} : { lastOnlineAt }),
    };
}

function at(age: number, now = NOW): LastOnline | undefined {
    return lastOnlineByMember([member(1, new Date(now - age).toISOString())], now).get(1);
}

describe('when a Guild member was last online', () => {
    it('says recently while the server\'s time cannot be told from playing now', () => {
        expect(at(0)).toEqual({ kind: 'recent' });
        expect(at(2 * HOUR - 1)).toEqual({ kind: 'recent' });
        // A clock a little behind the server's.
        expect(at(-HOUR)).toEqual({ kind: 'recent' });
        expect(at(2 * HOUR)).toEqual({ kind: 'ago', value: 2, unit: 'hour' });
    });

    it('counts whole hours within a day, then calendar days', () => {
        expect(at(3.9 * HOUR)).toEqual({ kind: 'ago', value: 3, unit: 'hour' });
        expect(at(DAY - 1)).toEqual({ kind: 'ago', value: 23, unit: 'hour' });
        expect(at(DAY)).toEqual({ kind: 'ago', value: 1, unit: 'day' });
        // 37 hours before noon is 23:00 two calendar days back.
        expect(at(37 * HOUR)).toEqual({ kind: 'ago', value: 2, unit: 'day' });
        expect(at(5 * DAY)).toEqual({ kind: 'ago', value: 5, unit: 'day' });
    });

    it('is vague about a member without a time until the server has kept them for 90 days', () => {
        const members = [member(1, '2026-12-24T00:00:00.000Z'), member(2)];
        expect(lastOnlineByMember(members, Date.parse('2027-02-28T23:59:59Z')).get(2)).toEqual({ kind: 'while' });
        expect(lastOnlineByMember(members, Date.parse('2027-03-01T00:00:00Z')).get(2)).toEqual({ kind: 'over-kept' });
    });

    it('says nothing about anyone when no member has a time', () => {
        expect(lastOnlineByMember([member(1), member(2)], NOW).size).toBe(0);
    });

    it('is written in the game\'s language by the browser, and in English when it does not know it', () => {
        expect(agoText(3, 'hour', 'en')).toBe('3 hours ago');
        expect(agoText(1, 'day', 'en')).toBe('yesterday');
        expect(agoText(5, 'day', 'es')).toBe('hace 5 días');
        expect(agoText(1, 'day', 'ja')).toBe('昨日');
        expect(agoText(5, 'day', 'not a locale')).toBe('5 days ago');
    });
});
