import type { GuildCard, PlayerCard } from '@singularity/pmd-contracts';
import { DEFAULT_TEAM_NAME } from '../../../../shared/lib/team/team-name';
import { GUILD_CORNER_SIZE, cornerGuildmates, isCornerGuildmateHere } from './guild-corner';

/** Who stands in the player's Guild's corner of the hall (doc 102 §4 idea 1). */

const player = (userId: number, extra: Partial<PlayerCard> = {}): PlayerCard =>
    ({ userId, teamName: `Team ${userId}`, alias: `Player ${userId}`, aliasAvatar: 'Eevee', leaderSpecies: 'Pikachu', rankTier: 1, ...extra });

const guild = (players: PlayerCard[]): Pick<GuildCard, 'id' | 'members'> =>
    ({ id: 7, members: players.map(card => ({ player: card, role: 'member', joinedAt: '2026-12-01T00:00:00.000Z' })) });

const SELF = 1;
const others = (count: number) => Array.from({ length: count }, (_, i) => player(i + 2));
const ids = (players: PlayerCard[], day: string, hidden: (card: PlayerCard) => boolean = () => false) =>
    cornerGuildmates({ guild: guild([player(SELF), ...players]), day, selfId: SELF, hidden }).map(mate => mate.player.userId);
const day = (n: number) => new Date(Date.UTC(2026, 11, 1 + n)).toISOString().slice(0, 10);

describe('cornerGuildmates', () => {
    it('stands up to four guildmates on four different spots, never the player', () => {
        for (const count of [0, 1, 3, 4, 5, 29]) {
            const mates = cornerGuildmates({ guild: guild([player(SELF), ...others(count)]), day: day(0), selfId: SELF, hidden: () => false });
            expect(mates).toHaveLength(Math.min(count, GUILD_CORNER_SIZE));
            expect(new Set(mates.map(mate => mate.player.userId)).size).toBe(mates.length);
            expect(new Set(mates.map(mate => mate.spot)).size).toBe(mates.length);
            for (const mate of mates) {
                expect(mate.player.userId).not.toBe(SELF);
                expect(mate.spot).toBeGreaterThanOrEqual(0);
                expect(mate.spot).toBeLessThan(GUILD_CORNER_SIZE);
            }
        }
    });

    it('keeps the same four all day, and shows four others the next when the Guild has them', () => {
        const players = others(8);
        expect(ids(players, day(0))).toEqual(ids(players, day(0)));
        const today = ids(players, day(0));
        for (const id of ids(players, day(1))) expect(today).not.toContain(id);
    });

    it('gives every guildmate the same share of days, whatever the size', () => {
        for (const count of [5, 6, 9, 29]) {
            const shown = new Map<number, number>();
            // `count` days of four is every guildmate exactly four times round.
            for (let n = 0; n < count; n++) for (const id of ids(others(count), day(n))) shown.set(id, (shown.get(id) ?? 0) + 1);
            expect([...shown.values()], `${count} guildmates`).toEqual(Array.from({ length: count }, () => GUILD_CORNER_SIZE));
        }
    });

    it('moves a small Guild round the spots, since its faces cannot change', () => {
        const spots = (n: number) => cornerGuildmates({ guild: guild(others(2)), day: day(n), selfId: SELF, hidden: () => false }).map(mate => mate.spot);
        expect(spots(0)).not.toEqual(spots(1));
    });

    it('never draws a hidden player or one with no lead Pokémon, and fills their place', () => {
        const players = [...others(5), player(50, { leaderSpecies: null })];
        for (let n = 0; n < 6; n++) {
            const shown = ids(players, day(n), card => card.userId === 3);
            expect(shown).toHaveLength(GUILD_CORNER_SIZE);
            expect(shown).not.toContain(3);
            expect(shown).not.toContain(50);
        }
    });

    it('draws nobody for a day it cannot read', () => {
        expect(ids(others(5), 'today')).toEqual([]);
    });
});

describe('isCornerGuildmateHere', () => {
    const mate = player(2, { teamName: 'Team Ember', leaderSpecies: 'Vulpix' });

    it('knows a party-mate by their team name, whatever they lead now', () => {
        expect(isCornerGuildmateHere(mate, [{ name: 'Team Ember', species: 'Ninetales' }])).toBe(true);
        expect(isCornerGuildmateHere(mate, [{ name: 'Team Tide', species: 'Vulpix' }])).toBe(false);
        expect(isCornerGuildmateHere(mate, [])).toBe(false);
    });

    it('asks for the Pokémon too when the name is every new team\'s, and never matches no name', () => {
        const unnamed = { ...mate, teamName: DEFAULT_TEAM_NAME };
        expect(isCornerGuildmateHere(unnamed, [{ name: DEFAULT_TEAM_NAME, species: 'Eevee' }])).toBe(false);
        expect(isCornerGuildmateHere(unnamed, [{ name: DEFAULT_TEAM_NAME, species: 'Vulpix' }])).toBe(true);
        expect(isCornerGuildmateHere({ ...mate, teamName: '' }, [{ name: '', species: 'Vulpix' }])).toBe(false);
    });
});
