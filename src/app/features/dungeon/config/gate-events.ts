/**
 * `GATE_EVENTS` (doc 69 §10.2 D4, ticket G6): the time-boxed places the
 * gate's Events tab lists, and Featured shows while they are on.
 *
 * Two kinds:
 * - **dated**: on from `startsAt` to `endsAt`, both GAME days
 *   (`YYYY-MM-DD`, the day that rolls at 02:00 New York), inclusive, read on
 *   the server's game day (`ServerClock.gameDay()`, the device's own day
 *   offline). None is scheduled yet; the shape is here so the first one is
 *   a row, not a ticket.
 * - **jirachi-week**: doc 68 §2.6's countdown. It is per save, not on the
 *   calendar: on while the save is between Jirachi day 1 and day 7, and it
 *   says which day it is. Its place is Wish Cave, where day 7 waits. While
 *   day 4 is due its line names the Landing instead, where the Lantern
 *   Festival plays (#5705).
 *
 * Text is keyed (`set_out.event.<id>.*`). Pure: the dialog resolves which
 * are on with `activeGateEvents` from the day and the save's Jirachi day.
 */

export interface GateEventBase {
    readonly id: string;
    /** The place it sends you to, or null for an event with no dungeon of its own. */
    readonly dungeonId: string | null;
    /** `set_out.event.<id>.title`; `.blurb` is the line under it. */
    readonly titleKey: string;
    readonly blurbKey: string;
}

export interface DatedGateEvent extends GateEventBase {
    readonly kind: 'dated';
    /** First game day it is on, `YYYY-MM-DD`. */
    readonly startsAt: string;
    /** Last game day it is on, `YYYY-MM-DD`, inclusive. */
    readonly endsAt: string;
}

export interface JirachiWeekGateEvent extends GateEventBase {
    readonly kind: 'jirachi-week';
}

export type GateEventDef = DatedGateEvent | JirachiWeekGateEvent;

export const GATE_EVENTS: readonly GateEventDef[] = [
    {
        id: 'jirachi-week',
        kind: 'jirachi-week',
        dungeonId: 'wish-cave',
        titleKey: 'set_out.event.jirachi-week.title',
        blurbKey: 'set_out.event.jirachi-week.blurb',
    },
];

/** What the resolver reads: today's game day, and the save's Jirachi day (0 before day 1). */
export interface GateEventClock {
    readonly gameDay: string;
    /** The last Jirachi day played (0 to 7). */
    readonly jirachiDay: number;
    /**
     * Day 4, the Lantern Festival, is due right now (`jirachiFestivalDue`):
     * the week's line names the Landing, where it plays (#5705).
     */
    readonly jirachiFestivalDue?: boolean;
    /** The week's length (7), passed in so this file needs no story import. */
    readonly jirachiWeekLength: number;
}

/** An event that is on now, with its line's key and parameters. */
export interface ActiveGateEvent {
    readonly def: GateEventDef;
    /** The line under the title: the def's `blurbKey`, or a state's own (the festival due). */
    readonly blurbKey: string;
    readonly params: Readonly<Record<string, string | number>>;
}

/** Jirachi's Week's line while the Lantern Festival is due: it names the Landing. */
export const JIRACHI_FESTIVAL_BLURB_KEY = 'set_out.event.jirachi-week.blurb_festival';

/** Is a `YYYY-MM-DD` day inside [start, end]? String order is day order for that shape. */
export function isDayWithin(day: string, start: string, end: string): boolean {
    return day >= start && day <= end;
}

export function activeGateEvents(
    clock: GateEventClock,
    events: readonly GateEventDef[] = GATE_EVENTS,
): ActiveGateEvent[] {
    const out: ActiveGateEvent[] = [];
    for (const def of events) {
        if (def.kind === 'dated') {
            if (isDayWithin(clock.gameDay, def.startsAt, def.endsAt)) out.push({ def, blurbKey: def.blurbKey, params: { ends: def.endsAt } });
        } else if (clock.jirachiDay >= 1 && clock.jirachiDay < clock.jirachiWeekLength) {
            out.push({
                def,
                blurbKey: clock.jirachiFestivalDue ? JIRACHI_FESTIVAL_BLURB_KEY : def.blurbKey,
                params: { day: clock.jirachiDay, total: clock.jirachiWeekLength },
            });
        }
    }
    return out;
}
