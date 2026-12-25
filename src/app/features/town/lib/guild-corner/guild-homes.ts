import { parseDayKey, raidWeekMonday } from '@singularity/pmd-contracts';
import type { GuildHome } from './guild-homes.route';
import { inGuildOrder } from './guild-corner';

/**
 * Whose home is the Guild's home of the week (doc 102 §4 idea 6). Pure: the
 * week's number picks it from the open homes api-time listed, so nobody votes
 * and nothing is stored.
 */

/** A game week's number: one more every Monday, across years too. Null for a malformed key. */
export function guildWeekNumber(weekKey: string): number | null {
    const monday = raidWeekMonday(weekKey);
    const day = monday === null ? null : parseDayKey(monday);
    return day ? Math.floor(day.getTime() / (7 * 86_400_000)) : null;
}

export interface WeekHomeAsk {
    readonly guildId: number;
    readonly week: number;
    readonly homes: readonly GuildHome[];
    /** A guildmate this player never sees here (blocked or muted). */
    readonly hidden: (home: GuildHome) => boolean;
}

/**
 * The homes open to everyone take turns in the Guild's fixed order, one a
 * week, so every member is shown the same one and it is another home each
 * week while two or more are open. A closed home is not in the list at all,
 * and a friends-only one never takes a turn: it stays its owner's friends' to
 * see. The turn is a remainder, so a door opened or shut in the middle of a
 * week can move it. For a player who hides whoever has the turn, it is the
 * next home's.
 */
export function homeOfTheWeek(ask: WeekHomeAsk): GuildHome | null {
    const turns = inGuildOrder(ask.guildId, ask.homes.filter(home => home.visibility === 'public'), home => home.owner.userId);
    const first = turns.length === 0 ? 0 : ask.week % turns.length;
    return [...turns.slice(first), ...turns.slice(0, first)].find(home => !ask.hidden(home)) ?? null;
}
