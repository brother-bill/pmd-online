import {
    GUILD_NIGHT_ACTIVITIES,
    GUILD_NIGHT_REWARD,
    guildNightRewardWindow,
    type GuildNightActivity,
    type MyGuildResponse,
} from '@singularity/pmd-contracts';
import { isRecord } from '../../../../shared/lib/util/is-record';

/**
 * A player's own part in one guild night (doc 107 §2 to §4), Angular-free:
 * which night a thing done now belongs to, and what the server has still to
 * hear about it. The server decides who is paid; this only keeps count.
 */
export interface NightPart {
    readonly guildId: number;
    /** The night, by its `GuildNight.startsAt`. */
    readonly startsAt: string;
    /** What was done of each activity towards its next report. */
    readonly counts: Readonly<Partial<Record<GuildNightActivity, number>>>;
    /** Finished and not reported yet, with the time it was finished. */
    readonly owed: Readonly<Partial<Record<GuildNightActivity, number>>>;
    /** The server has these. */
    readonly done: readonly GuildNightActivity[];
    /** Whom the server knows this player met, by world id. */
    readonly met: readonly string[];
    /** The server took a report, so this stays the player's night if the leader moves it (§4). */
    readonly begun: boolean;
    /** The server refused this night for good: nothing more is sent about it. */
    readonly over: boolean;
}

/** Can a part in the night that starts at `startsAt` be earned at `at`? */
export function nightCounts(startsAt: string, at: number): boolean {
    const { opensAt, closesAt } = guildNightRewardWindow(new Date(startsAt));
    return opensAt.getTime() <= at && at < closesAt.getTime();
}

export function sameNight(a: string, b: string): boolean {
    return Date.parse(a) === Date.parse(b);
}

/**
 * The player's part in the night that counts at `at`, `kept` being the last
 * one noted; null with no Guild, no reward or no such night.
 *
 * - A night the player has begun stays theirs until it closes, wherever the
 *   leader moves it.
 * - Else the Guild's `next` night is, once its hours have come. What was
 *   finished inside those hours and never reached the server comes along.
 * - Else the one noted before: `next` is the following week's as soon as the
 *   night's own hours are over, an hour before the reward closes. It is also
 *   how a player can still join a guildmate who began a night that was moved.
 */
export function partAt(mine: MyGuildResponse | null, kept: NightPart | null, at: number): NightPart | null {
    const membership = mine?.membership;
    if (!membership || !mine.nightReward) return null;
    const guildId = membership.guild.id;
    const noted = kept?.guildId === guildId && nightCounts(kept.startsAt, at) ? kept : null;
    if (noted?.begun && !noted.over) return noted;
    const next = membership.night?.next;
    if (!next || !nightCounts(next.startsAt, at) || (noted && sameNight(noted.startsAt, next.startsAt))) return noted;
    const owed = Object.fromEntries(Object.entries(noted?.owed ?? {}).filter(([, doneAt]) => nightCounts(next.startsAt, doneAt)));
    return { guildId, startsAt: next.startsAt, counts: {}, owed, done: [], met: [], begun: false, over: false };
}

/** `part` with `amount` more of `activity`, owed to the server once there is enough of it. */
export function withAmount(part: NightPart, activity: GuildNightActivity, amount: number, at: number): NightPart {
    // A raid is told every time: the server looks at who was on that one.
    if (activity !== 'raid' && part.done.includes(activity)) return part;
    const count = (part.counts[activity] ?? 0) + amount;
    if (count < GUILD_NIGHT_REWARD.needs[activity]) return { ...part, counts: { ...part.counts, [activity]: count } };
    return { ...part, counts: without(part.counts, activity), owed: { ...part.owed, [activity]: at } };
}

/** `part` once the server took a report of `activity` and of having met `met`. */
export function withAccepted(part: NightPart, activity: GuildNightActivity | undefined, met: readonly string[]): NightPart {
    const told = activity ? withoutOwed(part, activity) : part;
    return {
        ...told,
        begun: true,
        done: activity ? [...new Set([...told.done, activity])] : told.done,
        met: [...new Set([...told.met, ...met])],
    };
}

/** `part` with nothing left to say about `activity`. */
export function withoutOwed(part: NightPart, activity: GuildNightActivity): NightPart {
    return { ...part, owed: without(part.owed, activity) };
}

/** The activity to report next, or undefined. */
export function nextOwed(part: NightPart): GuildNightActivity | undefined {
    return GUILD_NIGHT_ACTIVITIES.find(activity => part.owed[activity] !== undefined);
}

function without(
    record: NightPart['owed'],
    activity: GuildNightActivity,
): NightPart['owed'] {
    const { [activity]: _gone, ...rest } = record;
    return rest;
}

/** A stored part, or null when it is not one this build can read. */
export function parseNightPart(stored: unknown): NightPart | null {
    if (!isRecord(stored)) return null;
    const { guildId, startsAt, counts, owed, done, met, begun, over } = stored;
    if (typeof guildId !== 'number' || typeof startsAt !== 'string' || !Number.isFinite(Date.parse(startsAt))) return null;
    return {
        guildId,
        startsAt,
        counts: numbersIn(counts),
        owed: numbersIn(owed),
        done: Array.isArray(done) ? GUILD_NIGHT_ACTIVITIES.filter(activity => done.includes(activity)) : [],
        met: Array.isArray(met) ? met.filter((id): id is string => typeof id === 'string') : [],
        begun: begun === true,
        over: over === true,
    };
}

function numbersIn(stored: unknown): NightPart['counts'] {
    if (!isRecord(stored)) return {};
    return Object.fromEntries(GUILD_NIGHT_ACTIVITIES.flatMap(activity => {
        const value = stored[activity];
        return typeof value === 'number' && Number.isFinite(value) ? [[activity, value]] : [];
    }));
}
