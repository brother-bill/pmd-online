import type { GuildBookPage, GuildMember, PlayerCard } from '@singularity/pmd-contracts';
import { guildBookLines, guildBookPlace, namesUnknownMember, turnGuildBook, weekStartText } from './guild-book';

/** What a page of the Guild's book says, and which pages there are (doc 102 §4 idea 8). */

const FOUNDED = '2026-12-01T18:00:00.000Z';
const member = (userId: number, alias: string, joinedAt = '2026-12-10T00:00:00.000Z'): GuildMember => ({
    player: { userId, alias, teamName: '', aliasAvatar: 'Eevee', leaderSpecies: 'Pikachu', rankTier: 1 }, role: 'member', joinedAt,
});
// The founder is not first on the card: a leader can hand over.
const MEMBERS = [member(4, 'Noor'), member(2, 'Ana', FOUNDED), member(3, 'Bo')];
const page = (over: Partial<GuildBookPage> = {}): GuildBookPage => ({
    weekKey: '2026-W51', firstWeekKey: '2026-W49', thisWeekKey: '2026-W52', joined: [], rescues: [], raid: null, lamps: null, ...over,
});
const lines = (over: Partial<GuildBookPage>, hidden: (player: PlayerCard) => boolean = () => false) =>
    guildBookLines({ page: page(over), guild: { foundedAt: FOUNDED, members: MEMBERS }, hidden })
        .map(line => ({ ...line, players: line.players.map(player => player.alias) }));
const deed = (userId: number, day = '2026-12-15') => ({ userId, day });

describe('a page of the Guild\'s book', () => {
    it('says who joined, one or several in one line', () => {
        expect(lines({ joined: [deed(3)] })).toEqual([{ kind: 'joined', players: ['Bo'] }]);
        expect(lines({ joined: [deed(3), deed(4, '2026-12-16')] })).toEqual([{ kind: 'joined', players: ['Bo', 'Noor'] }]);
    });

    it('says who founded the Guild on its first page, apart from who joined that week', () => {
        const joined = [deed(2, '2026-12-01'), deed(3, '2026-12-02')];
        expect(lines({ weekKey: '2026-W49', joined })).toEqual([{ kind: 'founded', players: ['Ana'] }, { kind: 'joined', players: ['Bo'] }]);
        expect(lines({ joined: [deed(2)] })).toEqual([{ kind: 'joined', players: ['Ana'] }]);
    });

    it('adds a member\'s rescues up over the week, and never orders members by them', () => {
        const rescues = [{ ...deed(2, '2026-12-14'), count: 1 }, { ...deed(3), count: 4 }, { ...deed(2, '2026-12-17'), count: 1 }];
        expect(lines({ rescues })).toEqual([{ kind: 'rescues', players: ['Ana'], count: 2 }, { kind: 'rescues', players: ['Bo'], count: 4 }]);
    });

    it('names everyone who cleared the raid in one line, and the lamps once all were lit', () => {
        const raid = { boss: 'Rayquaza', dexNo: 384, cleared: [deed(2), deed(3)] };
        const lamps = { boss: 'Rayquaza', dexNo: 384, day: '2026-12-18', size: 5 };
        expect(lines({ raid, lamps })).toEqual([
            { kind: 'raid', players: ['Ana', 'Bo'], boss: 'Rayquaza' },
            { kind: 'lamps', players: [], size: 5 },
        ]);
    });

    it('leaves out whoever is not on the card or is hidden, and the line with them when nobody else is on it', () => {
        const raid = { boss: 'Rayquaza', dexNo: 384, cleared: [deed(3), deed(99)] };
        expect(lines({ joined: [deed(99)], rescues: [{ ...deed(99), count: 3 }], raid })).toEqual([{ kind: 'raid', players: ['Bo'], boss: 'Rayquaza' }]);
        expect(lines({ raid }, player => player.alias === 'Bo')).toEqual([]);
    });

    it('has no lines on a week with none', () => {
        expect(lines({})).toEqual([]);
    });

    it('knows when it names somebody the card does not have', () => {
        expect(namesUnknownMember(page({ joined: [deed(3)] }), MEMBERS)).toBe(false);
        expect(namesUnknownMember(page({ rescues: [{ ...deed(99), count: 1 }] }), MEMBERS)).toBe(true);
        expect(namesUnknownMember(page({ raid: { boss: 'Mewtwo', dexNo: 150, cleared: [deed(99)] } }), MEMBERS)).toBe(true);
    });
});

describe('the pages of the Guild\'s book', () => {
    it('has one for each week from the founding to now', () => {
        expect(guildBookPlace(page(), '2026-W52')).toEqual({ pages: 4, index: 3 });
        expect(guildBookPlace(page(), '2026-W49')).toEqual({ pages: 4, index: 0 });
        expect(guildBookPlace(page({ firstWeekKey: '2026-W52' }), '2026-W52')).toEqual({ pages: 1, index: 0 });
    });

    it('turns to neither side of the first and last week, and over the end of a year', () => {
        expect(turnGuildBook(page(), '2026-W50', -1)).toBe('2026-W49');
        expect(turnGuildBook(page(), '2026-W49', -1)).toBeNull();
        expect(turnGuildBook(page(), '2026-W52', 1)).toBeNull();
        const newYear = page({ thisWeekKey: '2027-W02' });
        expect(turnGuildBook(newYear, '2026-W53', 1)).toBe('2027-W01');
        expect(guildBookPlace(newYear, '2027-W01')).toEqual({ pages: 7, index: 5 });
    });

    it('names a week by its Monday, with the year only when it is another one', () => {
        expect(weekStartText('2026-W51', '2026-W52', 'en')).toBe('December 14');
        expect(weekStartText('2026-W51', '2027-W02', 'en')).toBe('December 14, 2026');
        expect(weekStartText('2026-W51', '2026-W52', 'es')).toBe('14 de diciembre');
    });
});
