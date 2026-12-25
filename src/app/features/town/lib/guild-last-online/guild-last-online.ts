import { GUILD_LAST_ONLINE, type MyGuildMember } from './guild-last-online.contract';

/**
 * What the Guild's card says beside a member's team name about when they were
 * last online (doc 102 §4; owner, 2026-12-24). Angular-free; the words are
 * `story.guild_roll.card.*`.
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/**
 * How old the server's time may be for a member who is playing: it is rounded
 * down to the hour, and a game reports again only after a while, so a member
 * playing now can show one nearly two hours old.
 */
const RECENT_MS = 2 * GUILD_LAST_ONLINE.stepMinutes * MINUTE_MS;

/** The server has kept these times since this day, so no absence is known to be longer. */
const KEPT_SINCE = Date.parse('2026-12-01T00:00:00Z');

/**
 * - `recent`: the time is too fresh to tell from playing now.
 * - `ago`: whole hours within a day, then calendar days.
 * - `over-kept`: no time, and the server has kept them for `keptDays`.
 * - `while`: no time, but the server has not kept them for that long yet.
 */
export type LastOnline =
    | { readonly kind: 'recent' }
    | { readonly kind: 'ago'; readonly value: number; readonly unit: 'hour' | 'day' }
    | { readonly kind: 'over-kept' }
    | { readonly kind: 'while' };

/** Each member's, by account id, at `now` (ms). Empty when no member has a time: an api-time that sends none. */
export function lastOnlineByMember(members: readonly MyGuildMember[], now: number): ReadonlyMap<number, LastOnline> {
    if (members.every(member => member.lastOnlineAt === undefined)) return new Map();
    return new Map(members.map(member => [member.player.userId, lastOnlineOf(member.lastOnlineAt, now)]));
}

function lastOnlineOf(iso: string | undefined, now: number): LastOnline {
    if (iso === undefined) return { kind: now - KEPT_SINCE >= GUILD_LAST_ONLINE.keptDays * DAY_MS ? 'over-kept' : 'while' };
    const at = Date.parse(iso);
    const age = now - at;
    if (age < RECENT_MS) return { kind: 'recent' };
    if (age < DAY_MS) return { kind: 'ago', value: Math.floor(age / HOUR_MS), unit: 'hour' };
    // Calendar days, so "yesterday" is the player's own yesterday; a day of 25 hours is still one.
    const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / DAY_MS);
    return { kind: 'ago', value: Math.max(1, days), unit: 'day' };
}

/** "3 hours ago", "yesterday", in `lang`; in English when the browser does not know `lang`. */
export function agoText(value: number, unit: 'hour' | 'day', lang: string): string {
    const format = (locale: string) => new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-value, unit);
    try {
        return format(lang);
    } catch {
        return format('en');
    }
}
