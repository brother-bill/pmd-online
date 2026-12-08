/**
 * Jirachi's Week (doc 68 §2.6), the act's first real-time wait.
 *
 * Seven day-scenes, one beat each (`act2.jirachi-day-N`). Day 1 is A2-0c,
 * "A star that yawned". After it, each day's beat carries a `next-game-day`
 * clock on the day before it (`StoryClockGate`), so the server's game day
 * decides when it is due, and the device's own game day does offline (doc
 * 68 §3.7). Days 2, 3, 5, 6 and 7 also carry `orAfterClear` (owner
 * 2026-12-06, #5705): a full dungeon clear that finished after the day
 * before played brings the next day forward, whichever comes first. Day 4,
 * the Lantern Festival, keeps the pure game-day clock. Days never skip,
 * because each day also `requires` the one before it, and the director
 * records a clear only against the day already played at the time, so one
 * clear moves the week at most one day. Day 7 also needs Sky Tower (A2-3e);
 * until then it waits, and nothing is missed.
 *
 * Where the week lives in the save: the beats themselves, the game day
 * each one played on, in the story record's `choices` map under
 * `clock.act2.jirachi-day-N` (`storyClockChoiceId`), and the game day of a
 * qualifying clear after it under `clock-clear.act2.jirachi-day-N`
 * (`storyClockClearChoiceId`). All are existing maps of the freeform
 * `profile.story` object, so the week needs no RxDB schema version, no
 * contracts change and no api-time deploy.
 *
 * This module only READS a snapshot: what day the week is on, why the next
 * one is not here yet, whether a clear would bring it forward, and whether
 * Jirachi is asleep on the crossroads stone. Pure: no Angular, no Phaser.
 */
import type { StoryCampaign, StorySnapshot } from './campaign';
import { evaluateGate } from '../../../shared/lib/progression-gate/gate';
import { clockAllows, isCampaignActive } from './campaign';

export const JIRACHI_WEEK_LENGTH = 7;

/**
 * Day 4, the Lantern Festival at the Landing pond: the one day a full
 * clear never brings forward, and the one found only at the Landing.
 */
export const JIRACHI_FESTIVAL_DAY = 4;

/** The beat for Jirachi day `day` (1–7). */
export function jirachiDayBeat(day: number): string {
    return `act2.jirachi-day-${day}`;
}

/** Every day's beat, day 1 first. */
export const JIRACHI_DAY_BEATS: readonly string[] = Array.from({ length: JIRACHI_WEEK_LENGTH }, (_, i) => jirachiDayBeat(i + 1));

/** The day a beat is (1–7), or null when it is not a Jirachi day. */
export function jirachiDayOf(beatId: string): number | null {
    const index = JIRACHI_DAY_BEATS.indexOf(beatId);
    return index < 0 ? null : index + 1;
}

/** Why the next day is not playing today. */
export type JirachiWait =
    /** Act 2 has not begun (Act 1 is not finished). */
    | 'act-not-started'
    /** Tomorrow's game day: the day before played today. */
    | 'tomorrow'
    /** Day 7: Sky Tower first (doc 68 §2.6). */
    | 'sky-tower';

export interface JirachiWeekState {
    /** Days played in a row from day 1 (0–7). */
    played: number;
    /** The next day, or null once day 7 has played. */
    next: number | null;
    /** Null when the next day is due right now. */
    waiting: JirachiWait | null;
    /**
     * The next day is held only by its clock, and a full dungeon clear would
     * release it (`StoryClockGate.orAfterClear`). False when the day is due,
     * for day 4 (the Lantern Festival keeps the calendar), and while day 7
     * still waits for Sky Tower.
     */
    clearBringsForward: boolean;
    /** The week ended (day 7 played): Jirachi has gone home. */
    finished: boolean;
    /** Jirachi sleeps on the crossroads stone between scenes. */
    asleepOnStone: boolean;
    /**
     * Whole game days between the last day's scene and today, when both are
     * known: the "you took your time" line reads it. Null otherwise.
     */
    daysAway: number | null;
}

/**
 * The Lantern Festival is due right now: day 4 is the Week's next day, and
 * nothing holds it. The square's push (`festival-push.ts`) and the gate's
 * banner and Events row read it.
 */
export function jirachiFestivalDue(week: { readonly next: number | null; readonly waiting: string | null } | null): boolean {
    return week !== null && week.next === JIRACHI_FESTIVAL_DAY && week.waiting === null;
}

/**
 * The week, read off a snapshot. `campaign` is Act 2 (passed in rather than
 * looked up so a spec can hand it a fixture).
 */
export function jirachiWeekState(campaign: StoryCampaign, snapshot: StorySnapshot): JirachiWeekState {
    let played = 0;
    while (played < JIRACHI_WEEK_LENGTH && snapshot.beats.has(jirachiDayBeat(played + 1))) played += 1;
    const finished = played === JIRACHI_WEEK_LENGTH;
    const next = finished ? null : played + 1;
    const lastBeat = played > 0 ? jirachiDayBeat(played) : null;
    const lastDay = lastBeat ? snapshot.clock?.playedOn[lastBeat] : undefined;
    const daysAway = lastDay && snapshot.clock ? gameDaysBetween(lastDay, snapshot.clock.today) : null;
    const waiting = next === null ? null : waitFor(campaign, snapshot, next);
    return {
        played,
        next,
        waiting,
        clearBringsForward: waiting === 'tomorrow' && next !== null && heldOnlyByClear(campaign, snapshot, next),
        finished,
        asleepOnStone: played > 0 && !finished,
        daysAway,
    };
}

function waitFor(campaign: StoryCampaign, snapshot: StorySnapshot, day: number): JirachiWait | null {
    if (!isCampaignActive(campaign, snapshot)) return 'act-not-started';
    // All seven days are declared and built (`jirachi-week.spec.ts` pins it),
    // so the day's beat is always there; a campaign without it waits on nothing.
    const beat = campaign.beats.find(candidate => candidate.id === jirachiDayBeat(day));
    if (!beat) return null;
    if (!clockAllows(beat, snapshot)) return 'tomorrow';
    if (beat.requires && !evaluateGate(beat.requires, snapshot)) {
        // Every day requires the one before it, which `played` already
        // guarantees here, so a failing gate on day 7 is Sky Tower.
        return day === JIRACHI_WEEK_LENGTH ? 'sky-tower' : 'act-not-started';
    }
    return null;
}

/**
 * Would a full clear release this day? Its clock takes clears, and its gate
 * already passes (day 7's Sky Tower included), so the clock is the one
 * thing holding it.
 */
function heldOnlyByClear(campaign: StoryCampaign, snapshot: StorySnapshot, day: number): boolean {
    const beat = campaign.beats.find(candidate => candidate.id === jirachiDayBeat(day));
    if (!beat?.clock?.orAfterClear) return false;
    return beat.requires === undefined || evaluateGate(beat.requires, snapshot);
}

/** Whole days from game day `from` to game day `to` (`YYYY-MM-DD`), never negative. */
export function gameDaysBetween(from: string, to: string): number {
    const parse = (key: string) => {
        const [y, m, d] = key.split('-').map(Number);
        return Date.UTC(y, (m ?? 1) - 1, d ?? 1);
    };
    const days = Math.round((parse(to) - parse(from)) / 86_400_000);
    return Number.isFinite(days) && days > 0 ? days : 0;
}

/** The game day before `dayKey` (`YYYY-MM-DD`), for the story browser's "unlock the next day now". */
export function previousGameDay(dayKey: string): string {
    const [y, m, d] = dayKey.split('-').map(Number);
    const date = new Date(Date.UTC(y, (m ?? 1) - 1, (d ?? 1) - 1));
    return date.toISOString().slice(0, 10);
}
