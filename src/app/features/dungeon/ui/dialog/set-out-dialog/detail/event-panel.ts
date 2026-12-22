import { RAID_FLOORS, gameWeekKey, nextGameDayRollover, raidForWeekKey, type RaidWeek } from '@singularity/pmd-contracts';
import { nextGameWeekRollover } from '../../../../../../shared/lib/time/game-week';
import type { GateTranslate } from '../../dungeon-select-dialog/gate-rows';
import { JIRACHI_FESTIVAL_DAY, type JirachiWait } from '../../../../../story/lib/jirachi-week';

/**
 * The selected event, explained (owner playtest 2026-11-21: "as a new
 * player, I have no idea why Jirachi has appeared/why its 7 days long", and
 * "I can't tell when a raid will end"). The Set Out Exploring detail shows
 * it under the banner while Wish Cave is Jirachi's Week's place, or while
 * the weekly raid is selected.
 *
 * Pure: the dialog hands in the clock's `now()` (the server's, offline the
 * device's: the same clock that schedules both), and every time comes back
 * as words in the player's own zone. The countdowns tick because the dialog
 * calls this again with a new `now`.
 */

/** The wiki section both events are written up in (`wiki.content.ts`). */
export const EVENTS_WIKI_SECTION = 'events';

/** One countdown: what it counts to, how long, and when that is on the player's clock. */
export interface EventPanelTimer {
    readonly key: 'next-day' | 'raid-rotates' | 'seeded-ends';
    readonly label: string;
    /** "2d 5h 12m". */
    readonly value: string;
    /** "Mon 2:00 AM", in the player's zone. */
    readonly at: string;
    /** The same instant for `<time datetime>`. */
    readonly iso: string;
    /** A line under the countdown when something else can beat it (a full clear), or null. */
    readonly note: string | null;
}

export interface EventPanel {
    readonly key: 'jirachi-week' | 'raid' | 'seeded-daily' | 'seeded-weekly';
    /** "About Jirachi's Week". */
    readonly heading: string;
    /** "Day 3 of 7" or "This week: Rayquaza Raid". */
    readonly status: string;
    readonly timers: readonly EventPanelTimer[];
    /** The raid after this one, when the schedule says ("Next week: Mewtwo Raid"). */
    readonly next: string | null;
    /** What it is, why, what you get, what happens when it ends. */
    readonly paragraphs: readonly string[];
    /** Short state lines: claimed, offline, Sky Tower first. */
    readonly notes: readonly string[];
    /** "Read more" in the handbook; absent where the handbook has no page yet (the seeded runs). */
    readonly wiki?: { readonly label: string; readonly aria: string; readonly section: string };
    /** The seeded runs' Friends board (doc 87 §5.2, SR-5): the button's words and which board it opens. */
    readonly board?: { readonly label: string; readonly mode: 'daily' | 'weekly' };
}

/** How the panel writes a time: the active language, the device's own zone unless a spec pins one. */
export interface EventPanelClock {
    readonly now: Date;
    readonly lang: string;
    readonly timeZone?: string;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * "2d 5h 12m", "5h 12m", "12m 30s": whole units, never a negative. Seconds
 * show only inside the last hour, where they are the part that moves.
 */
export function formatCountdown(t: GateTranslate, ms: number): string {
    const left = Math.max(0, Math.floor(ms / 1000) * 1000);
    if (left <= 0) return t('set_out.event_panel.time.now');
    const d = Math.floor(left / DAY);
    const h = Math.floor((left % DAY) / HOUR);
    const m = Math.floor((left % HOUR) / MINUTE);
    const s = Math.floor((left % MINUTE) / 1000);
    if (d > 0) return t('set_out.event_panel.time.days', { d, h, m });
    if (h > 0) return t('set_out.event_panel.time.hours', { h, m });
    return t('set_out.event_panel.time.minutes', { m, s });
}

/** "Mon 2:00 AM" on the player's clock (their zone, their language's order). */
export function formatLocalTime(clock: EventPanelClock, at: Date): string {
    const options: Intl.DateTimeFormatOptions = { weekday: 'short', hour: 'numeric', minute: '2-digit' };
    if (clock.timeZone) options.timeZone = clock.timeZone;
    try {
        return new Intl.DateTimeFormat(clock.lang || undefined, options).format(at);
    } catch {
        return new Intl.DateTimeFormat(undefined, options).format(at);
    }
}

/** One countdown of a panel: the time left to `at`, and `at` on the player's clock. */
export function eventPanelTimer(
    t: GateTranslate,
    clock: EventPanelClock,
    key: EventPanelTimer['key'],
    label: string,
    at: Date,
): EventPanelTimer {
    return {
        key,
        label,
        value: formatCountdown(t, at.getTime() - clock.now.getTime()),
        at: formatLocalTime(clock, at),
        iso: at.toISOString(),
        note: null,
    };
}

function wikiLink(t: GateTranslate, name: string): EventPanel['wiki'] {
    return {
        label: t('set_out.event_panel.wiki'),
        aria: t('set_out.event_panel.wiki_aria', { name }),
        section: EVENTS_WIKI_SECTION,
    };
}

// ─── The weekly raid ───

export interface RaidPanelInput {
    readonly t: GateTranslate;
    readonly clock: EventPanelClock;
    readonly weekKey: string;
    readonly raid: RaidWeek;
    /**
     * 'local' while the server has not answered (offline): the device's
     * clock is the one in use. 'build' in a build with no server at all (the
     * community build), where it never will.
     */
    readonly source: 'server' | 'local' | 'build';
    readonly claimed: boolean;
    /**
     * Next week's raid as api-time serves it (`RaidScheduleService.nextWeek`,
     * an override when one is stored), or null when it has not been read.
     * Used only while its `weekKey` is the week after `clock.now`'s; otherwise
     * the rotation's (`raidForWeekKey`) is named.
     */
    readonly nextWeek: { readonly weekKey: string; readonly raid: RaidWeek } | null;
    /** The source dungeon's name in the player's language. */
    readonly lookOf: (dungeonId: string) => string;
}

/** The raid's name the way the gate's row writes it. */
export function raidTitle(t: GateTranslate, raid: RaidWeek): string {
    return t('set_out.event_panel.raid.name', { boss: raid.boss });
}

/**
 * The raid week: whose it is, a countdown to Monday 02:00 New York (when
 * `gameWeekKey` turns over and with it the boss), and the boss after it.
 * The next boss is api-time's answer for the next week key (`nextWeek`,
 * which carries a stored override, #4967), and the built-in rotation's
 * (`raidForWeekKey`) while there is none for that week: offline, refused,
 * not read yet, or read before the week turned over with the gate open.
 */
export function raidEventPanel(input: RaidPanelInput): EventPanel {
    const { t, clock, raid } = input;
    const rotates = nextGameWeekRollover(clock.now);
    const nextKey = gameWeekKey(rotates);
    const nextRaid = input.nextWeek?.weekKey === nextKey ? input.nextWeek.raid : raidForWeekKey(nextKey);
    const name = raidTitle(t, raid);
    const notes: string[] = [];
    if (input.claimed) notes.push(t('set_out.event_panel.raid.claimed', { boss: raid.boss }));
    if (input.source === 'local') notes.push(t('set_out.event_panel.raid.offline'));
    if (input.source === 'build') notes.push(t('online_unavailable.title'));
    return {
        key: 'raid',
        heading: t('set_out.event_panel.raid.heading'),
        status: t('set_out.event_panel.raid.status', { name }),
        timers: [eventPanelTimer(t, clock, 'raid-rotates', t('set_out.event_panel.raid.rotates'), rotates)],
        next: nextRaid && nextRaid.boss !== raid.boss ? t('set_out.event_panel.raid.next', { name: raidTitle(t, nextRaid) }) : null,
        paragraphs: [
            t('set_out.event_panel.raid.what', { boss: raid.boss, dungeon: input.lookOf(raid.sourceDungeonId), floors: RAID_FLOORS }),
            t('set_out.event_panel.raid.week'),
            t('set_out.event_panel.raid.reward_each', { boss: raid.boss }),
        ],
        notes,
        wiki: wikiLink(t, t('set_out.event_panel.raid.heading')),
    };
}

// ─── Jirachi's Week ───

export interface JirachiPanelInput {
    readonly t: GateTranslate;
    readonly clock: EventPanelClock;
    /** Days played in a row from day 1 (1 to 6 while the week is on). */
    readonly played: number;
    readonly length: number;
    /** Why the next day is not playing now (`jirachiWeekState`), null when it is due. */
    readonly waiting: JirachiWait | null;
    /**
     * A full dungeon clear would bring the next day forward
     * (`JirachiWeekState.clearBringsForward`): never for the Lantern
     * Festival, which keeps the game day.
     */
    readonly clearBringsForward: boolean;
    /** Sky Tower's story is done (day 7 needs it). */
    readonly skyTowerDone: boolean;
}

/** Where each day's scene is found (doc 68 §2.6): the square, day 4 the Landing, day 7 Wish Cave. */
function dayPlace(t: GateTranslate, day: number, length: number): string {
    if (day === length) return t('set_out.event_panel.jirachi.place_cave');
    if (day === JIRACHI_FESTIVAL_DAY) return t('set_out.event_panel.jirachi.place_landing');
    return t('set_out.event_panel.jirachi.place_square');
}

/**
 * Jirachi's Week: which day it is, and when the next day's scene comes:
 * the next 02:00 New York (the game day every daily system uses), or
 * sooner after a full dungeon clear on every day but the Lantern Festival
 * (#5705). No countdown to the last day: with clears able to bring days
 * forward, the calendar's "at the earliest" overstated the wait, and days
 * never skip or expire, so a player who is away simply finds the next day
 * waiting.
 */
export function jirachiEventPanel(input: JirachiPanelInput): EventPanel {
    const { t, clock, length } = input;
    const played = Math.max(0, Math.min(length, input.played));
    const next = Math.min(length, played + 1);
    const remaining = length - played;
    const timers: EventPanelTimer[] = [];
    const notes: string[] = [];
    // Only a day due tomorrow has a time; Sky Tower (or a week not read yet)
    // has none that would come true.
    if (input.waiting === 'tomorrow') {
        const nextDay = eventPanelTimer(t, clock, 'next-day', t('set_out.event_panel.jirachi.next_day', { day: next }), nextGameDayRollover(clock.now));
        timers.push(input.clearBringsForward ? { ...nextDay, note: t('set_out.event_panel.jirachi.next_day_clear') } : nextDay);
    } else if (input.waiting === null) {
        notes.push(t('set_out.event_panel.jirachi.ready', { day: next, place: dayPlace(t, next, length) }));
    }
    if (!input.skyTowerDone) notes.push(t('set_out.event_panel.jirachi.sky_tower', { day: length }));
    const name = t('set_out.event.jirachi-week.title');
    return {
        key: 'jirachi-week',
        heading: t('set_out.event_panel.jirachi.heading'),
        status: t('set_out.event_panel.jirachi.status', { day: played, total: length, left: remaining }),
        timers,
        next: null,
        paragraphs: [
            t('set_out.event_panel.jirachi.what'),
            t('set_out.event_panel.jirachi.why', { total: length, festival: JIRACHI_FESTIVAL_DAY }),
            t('set_out.event_panel.jirachi.reward'),
            t('set_out.event_panel.jirachi.end'),
        ],
        notes,
        wiki: wikiLink(t, name),
    };
}
