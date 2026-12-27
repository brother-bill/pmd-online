import type { GuildHome } from '@singularity/pmd-contracts';
import { guildWeekNumber, homeOfTheWeek } from './guild-homes';

/** Whose home is the Guild's home of the week (doc 102 §4 idea 6). */

const home = (userId: number, visibility: GuildHome['visibility'] = 'public'): GuildHome => ({
    owner: { userId, teamName: `Team ${userId}`, alias: `Player ${userId}`, aliasAvatar: 'Eevee', leaderSpecies: 'Pikachu', rankTier: 1 },
    tier: 1, updatedAt: '2026-12-20T00:00:00.000Z', visibility,
});
const nobody = () => false;
const turns = (homes: GuildHome[], weeks: number, hidden: (home: GuildHome) => boolean = nobody) =>
    Array.from({ length: weeks }, (_, i) => homeOfTheWeek({ guildId: 7, week: 2_970 + i, homes, hidden })?.owner.userId ?? null);

describe('guildWeekNumber', () => {
    it('goes up by one a week, across a year of 53 weeks', () => {
        const weeks = ['2026-W52', '2026-W53', '2027-W01', '2027-W02'].map(key => guildWeekNumber(key)!);
        expect(weeks.map(week => week - weeks[0]!)).toEqual([0, 1, 2, 3]);
        expect(guildWeekNumber('soon')).toBeNull();
    });
});

describe('homeOfTheWeek', () => {
    it('gives every home open to everyone one turn before any has a second', () => {
        const five = [1, 2, 3, 4, 5].map(id => home(id));
        const first = turns(five, 5);
        expect([...first].sort()).toEqual([1, 2, 3, 4, 5]);
        expect(turns(five, 10).slice(5)).toEqual(first);
    });

    it('is the same whatever order the homes came in', () => {
        const homes = [home(1), home(2), home(3)];
        expect(turns([...homes].reverse(), 3)).toEqual(turns(homes, 3));
    });

    it('never gives a friends-only home a turn, whether or not this player may visit it', () => {
        const open = [home(1), home(2), home(3)];
        expect(turns([...open, home(4, 'friends')], 6)).toEqual(turns(open, 6));
        expect(turns([home(4, 'friends')], 2)).toEqual([null, null]);
    });

    it('works for a Guild with one open home, and with none', () => {
        expect(turns([home(9)], 3)).toEqual([9, 9, 9]);
        expect(turns([], 1)).toEqual([null]);
    });

    it('passes to the next home for a player who hides whoever has the turn, and moves no other week', () => {
        const homes = [home(1), home(2), home(3)];
        const all = turns(homes, 3);
        const without = turns(homes, 3, row => row.owner.userId === all[0]);
        expect(without).toEqual([all[1], all[1], all[2]]);
    });
});
