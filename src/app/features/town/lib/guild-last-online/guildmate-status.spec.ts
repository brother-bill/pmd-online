import type { MyGuildMember, WorldGuildPlace } from '@singularity/pmd-contracts';
import { statusByMember } from './guildmate-status';

const NOW = Date.parse('2026-12-24T12:30:00Z');
const NOBODY: ReadonlyMap<number, WorldGuildPlace> = new Map();

function member(userId: number, extra: Partial<MyGuildMember> = {}): MyGuildMember {
    return {
        player: { userId, teamName: '', alias: `P${userId}`, aliasAvatar: '0025', leaderSpecies: 'Pikachu', rankTier: 1 },
        role: 'member',
        joinedAt: '2026-11-03T00:00:00.000Z',
        ...extra,
    };
}

describe('the one line about a guildmate', () => {
    it('is where they are, else that they played this week, else when they were last online', () => {
        const lastOnlineAt = '2026-12-24T09:00:00.000Z';
        const members = [1, 2, 3].map(id => member(id, { lastOnlineAt, ...(id === 3 ? {} : { playedThisWeek: true }) }));
        const status = statusByMember(members, new Map<number, WorldGuildPlace>([[1, 'out']]), NOW);
        expect([...status.values()]).toEqual([
            { kind: 'here', place: 'out' },
            { kind: 'week' },
            { kind: 'ago', value: 3, unit: 'hour' },
        ]);
    });

    it('says nothing of a member nothing is known about, never that they have not played', () => {
        const status = statusByMember([member(1, { playedThisWeek: true }), member(2)], NOBODY, NOW);
        expect(status.get(1)).toEqual({ kind: 'week' });
        expect(status.has(2)).toBe(false);
    });

    it('leaves out somebody the relay still names who is not on the roster', () => {
        expect(statusByMember([member(1)], new Map<number, WorldGuildPlace>([[9, 'square']]), NOW).size).toBe(0);
    });
});
