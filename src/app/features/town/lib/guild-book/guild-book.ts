import { addRaidWeeks, parseDayKey, raidWeekMonday, type GuildBookPage, type GuildCard, type PlayerCard } from '@singularity/pmd-contracts';

/**
 * The Guild's book (doc 102 §4 idea 8), Angular-free: which weeks it has and
 * what a week's page says. A page says what was done and never what was not,
 * and nothing on it ranks anybody: a member's rescues are added up over the
 * week, and the lines keep api-time's own order, by day and then by account.
 */

/** One sentence of a page, and the members it names. */
export type GuildBookLine =
    | { readonly kind: 'founded' | 'joined'; readonly players: readonly PlayerCard[] }
    | { readonly kind: 'rescues'; readonly players: readonly PlayerCard[]; readonly count: number }
    | { readonly kind: 'raid'; readonly players: readonly PlayerCard[]; readonly boss: string }
    | { readonly kind: 'lamps'; readonly players: readonly []; readonly size: number };

export interface GuildBookAsk {
    readonly page: GuildBookPage;
    readonly guild: Pick<GuildCard, 'foundedAt' | 'members'>;
    /** A member this player never sees (blocked or muted). */
    readonly hidden: (player: PlayerCard) => boolean;
}

/** The founder's own row is written with the guild's; nobody else can be let in this soon after. */
const FOUNDING_MS = 60_000;

/** What `page` says, in the book's order. Whoever is not on the card, or is hidden, is not named. */
export function guildBookLines({ page, guild, hidden }: GuildBookAsk): GuildBookLine[] {
    const shown = new Map(guild.members.map(member => member.player).filter(player => !hidden(player)).map(player => [player.userId, player]));
    const named = (deeds: readonly { readonly userId: number }[]) =>
        [...new Set(deeds.map(deed => deed.userId))].flatMap(userId => shown.get(userId) ?? []);

    const founderId = page.weekKey === page.firstWeekKey ? founderOf(guild) : null;
    const founder = named(page.joined.filter(deed => deed.userId === founderId));
    const joined = named(page.joined.filter(deed => deed.userId !== founderId));
    const cleared = named(page.raid?.cleared ?? []);
    const lines: GuildBookLine[] = [];
    if (founder.length > 0) lines.push({ kind: 'founded', players: founder });
    if (joined.length > 0) lines.push({ kind: 'joined', players: joined });
    for (const player of named(page.rescues)) {
        const count = page.rescues.reduce((sum, rescue) => sum + (rescue.userId === player.userId ? rescue.count : 0), 0);
        lines.push({ kind: 'rescues', players: [player], count });
    }
    if (page.raid && cleared.length > 0) lines.push({ kind: 'raid', players: cleared, boss: page.raid.boss });
    if (page.lamps) lines.push({ kind: 'lamps', players: [], size: page.lamps.size });
    return lines;
}

/** Does the page name an account that is not on the card? The card was read before they joined. */
export function namesUnknownMember(page: GuildBookPage, members: GuildCard['members']): boolean {
    const known = new Set(members.map(member => member.player.userId));
    return [...page.joined, ...page.rescues, ...(page.raid?.cleared ?? [])].some(deed => !known.has(deed.userId));
}

/** The founder's account, when they have been in the guild ever since. */
function founderOf({ foundedAt, members }: GuildBookAsk['guild']): number | null {
    const founded = Date.parse(foundedAt);
    return members.find(member => Date.parse(member.joinedAt) - founded < FOUNDING_MS)?.player.userId ?? null;
}

/** The book's pages, as the last one read says: how many there are, and where `weekKey` is among them. */
export interface GuildBookPlace {
    readonly pages: number;
    /** From 0, the week the guild was founded. */
    readonly index: number;
}

export function guildBookPlace({ firstWeekKey, thisWeekKey }: GuildBookPage, weekKey: string): GuildBookPlace {
    const last = Math.max(0, weeksBetween(firstWeekKey, thisWeekKey));
    return { pages: last + 1, index: Math.min(last, Math.max(0, weeksBetween(firstWeekKey, weekKey))) };
}

/** The week a page `turn` weeks on from `weekKey`; null past either end of the book. */
export function turnGuildBook({ firstWeekKey, thisWeekKey }: GuildBookPage, weekKey: string, turn: 1 | -1): string | null {
    const next = addRaidWeeks(weekKey, turn);
    if (next === null || weeksBetween(firstWeekKey, next) < 0 || weeksBetween(next, thisWeekKey) < 0) return null;
    return next;
}

function weeksBetween(from: string, to: string): number {
    const [start, end] = [mondayOf(from), mondayOf(to)];
    return start && end ? Math.round((end.getTime() - start.getTime()) / (7 * 86_400_000)) : 0;
}

/** UTC midnight of the Monday `weekKey` starts on. */
function mondayOf(weekKey: string): Date | null {
    const monday = raidWeekMonday(weekKey);
    return monday === null ? null : parseDayKey(monday);
}

/** "December 14", in `locale`: the Monday `weekKey` starts on, with its year when that is not the year of `thisWeekKey`. */
export function weekStartText(weekKey: string, thisWeekKey: string, locale: string): string {
    const monday = mondayOf(weekKey);
    if (!monday) return weekKey;
    const sameYear = monday.getUTCFullYear() === mondayOf(thisWeekKey)?.getUTCFullYear();
    return new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric', timeZone: 'UTC', ...(sameYear ? {} : { year: 'numeric' }) }).format(monday);
}
