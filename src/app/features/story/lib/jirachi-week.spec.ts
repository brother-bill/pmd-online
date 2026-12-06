import { ACT2_CAMPAIGN } from './campaigns/act2.campaign';
import { emptyGateSnapshot } from '../../../shared/lib/progression-gate/gate';
import type { StorySnapshot } from './campaign';
import { isBeatBuilt, playableBeats } from './campaign';
import {
    JIRACHI_DAY_BEATS,
    gameDaysBetween,
    jirachiDayBeat,
    jirachiDayOf,
    jirachiWeekState,
    previousGameDay,
} from './jirachi-week';

const days = (...n: number[]) => n.map(jirachiDayBeat);

function at(
    today: string | null,
    beats: readonly string[],
    playedOn: Record<string, string> = {},
    clearedAfter: readonly string[] = [],
    source: 'server' | 'local' = 'local',
): StorySnapshot {
    return {
        ...emptyGateSnapshot(),
        beats: new Set(['act1.complete', ...beats]),
        ...(today ? { clock: { today, source, playedOn, clearedAfter: new Set(clearedAfter) } } : {}),
    };
}

const weekDays = (snap: StorySnapshot) => playableBeats(ACT2_CAMPAIGN, snap).map(b => b.id).filter(id => id.startsWith('act2.jirachi-day-'));

describe("Jirachi's Week (doc 68 §2.6)", () => {
    it('names seven days', () => {
        expect(JIRACHI_DAY_BEATS).toHaveLength(7);
        expect(jirachiDayOf('act2.jirachi-day-5')).toBe(5);
        expect(jirachiDayOf('act2.ho-oh')).toBeNull();
    });

    it('declares and builds every day in Act 2, so no day waits on a missing scene', () => {
        for (const id of JIRACHI_DAY_BEATS) {
            const beat = ACT2_CAMPAIGN.beats.find(candidate => candidate.id === id);
            expect(beat, id).toBeDefined();
            expect(beat && isBeatBuilt(beat), id).toBe(true);
        }
    });

    it('does not start before Act 1 is complete', () => {
        const state = jirachiWeekState(ACT2_CAMPAIGN, { ...emptyGateSnapshot(), beats: new Set() });
        expect(state).toMatchObject({ played: 0, next: 1, waiting: 'act-not-started', asleepOnStone: false });
    });

    it('plays day 1 on the first entry after Act 1', () => {
        const state = jirachiWeekState(ACT2_CAMPAIGN, at('2026-11-03', []));
        expect(state).toMatchObject({ played: 0, next: 1, waiting: null });
    });

    it('waits for the next game day, never the same day', () => {
        const snap = at('2026-11-03', days(1), { [jirachiDayBeat(1)]: '2026-11-03' });
        expect(jirachiWeekState(ACT2_CAMPAIGN, snap)).toMatchObject({ played: 1, next: 2, waiting: 'tomorrow', asleepOnStone: true });
        expect(playableBeats(ACT2_CAMPAIGN, snap).map(b => b.id)).not.toContain(jirachiDayBeat(2));

        const tomorrow = at('2026-11-04', days(1), { [jirachiDayBeat(1)]: '2026-11-03' });
        expect(jirachiWeekState(ACT2_CAMPAIGN, tomorrow)).toMatchObject({ next: 2, waiting: null, daysAway: 1 });
        expect(playableBeats(ACT2_CAMPAIGN, tomorrow).map(b => b.id)).toContain(jirachiDayBeat(2));
    });

    it('never skips: a fortnight away is the NEXT day, not day 7', () => {
        const snap = at('2026-11-20', days(1, 2), { [jirachiDayBeat(2)]: '2026-11-04' });
        const state = jirachiWeekState(ACT2_CAMPAIGN, snap);
        expect(state).toMatchObject({ played: 2, next: 3, waiting: null, daysAway: 16 });
        // Of the Week, only day 3 is playable (Movements 0 to 2 are built too).
        const playable = playableBeats(ACT2_CAMPAIGN, snap).map(b => b.id).filter(id => id.startsWith('act2.jirachi-day-'));
        expect(playable).toEqual([jirachiDayBeat(3)]);
    });

    it('day 4 (the lantern festival) is due the game day after day 3', () => {
        const snap = at('2026-11-10', days(1, 2, 3), { [jirachiDayBeat(3)]: '2026-11-05' });
        expect(jirachiWeekState(ACT2_CAMPAIGN, snap)).toMatchObject({ next: 4, waiting: null });
    });

    it('day 7 waits for Sky Tower', () => {
        const snap = at('2026-11-10', days(1, 2, 3, 4, 5, 6), { [jirachiDayBeat(6)]: '2026-11-08' });
        expect(jirachiWeekState(ACT2_CAMPAIGN, snap)).toMatchObject({ next: 7, waiting: 'sky-tower' });
        const climbed = at('2026-11-10', [...days(1, 2, 3, 4, 5, 6), 'act2.rayquaza'], { [jirachiDayBeat(6)]: '2026-11-08' });
        // Sky Tower done: day 7 (Wish Cave) is due.
        expect(jirachiWeekState(ACT2_CAMPAIGN, climbed)).toMatchObject({ next: 7, waiting: null });
    });

    it('finishes after day 7, and Jirachi leaves the stone', () => {
        const snap = at('2026-11-10', days(1, 2, 3, 4, 5, 6, 7));
        expect(jirachiWeekState(ACT2_CAMPAIGN, snap)).toMatchObject({ played: 7, next: null, finished: true, asleepOnStone: false, waiting: null });
    });

    it('with no clock (a simulation), time simply passes', () => {
        const snap: StorySnapshot = { ...emptyGateSnapshot(), beats: new Set(['act1.complete', ...days(1)]) };
        expect(jirachiWeekState(ACT2_CAMPAIGN, snap)).toMatchObject({ next: 2, waiting: null, daysAway: null });
    });

    it('a day stamp missing (written by the story browser) counts as long ago', () => {
        const snap = at('2026-11-03', days(1));
        expect(jirachiWeekState(ACT2_CAMPAIGN, snap)).toMatchObject({ next: 2, waiting: null });
    });

    describe('a full clear brings the next day forward (owner 2026-12-06, #5705)', () => {
        const TODAY = '2026-11-03';

        it('day N+1 is due after a clear on the same game day day N played', () => {
            const held = at(TODAY, days(1, 2), { [jirachiDayBeat(2)]: TODAY });
            expect(jirachiWeekState(ACT2_CAMPAIGN, held)).toMatchObject({ next: 3, waiting: 'tomorrow', clearBringsForward: true });

            const cleared = at(TODAY, days(1, 2), { [jirachiDayBeat(2)]: TODAY }, [jirachiDayBeat(2)]);
            expect(jirachiWeekState(ACT2_CAMPAIGN, cleared)).toMatchObject({ next: 3, waiting: null, clearBringsForward: false });
            expect(weekDays(cleared)).toEqual([jirachiDayBeat(3)]);
        });

        it('day 2 comes forward from day 1, the first day the rule covers', () => {
            const cleared = at(TODAY, days(1), { [jirachiDayBeat(1)]: TODAY }, [jirachiDayBeat(1)]);
            expect(weekDays(cleared)).toEqual([jirachiDayBeat(2)]);
        });

        it('with no clear recorded (an escape, a faint), the day still waits for tomorrow', () => {
            const snap = at(TODAY, days(1, 2), { [jirachiDayBeat(2)]: TODAY });
            expect(weekDays(snap)).toEqual([]);
        });

        it('a clear recorded before day N played does not bring day N+1 forward', () => {
            // The clear was stamped against day 1 (the day played then); day
            // 2 has since played today, so day 3 waits for tomorrow.
            const snap = at(TODAY, days(1, 2), { [jirachiDayBeat(1)]: TODAY, [jirachiDayBeat(2)]: TODAY }, [jirachiDayBeat(1)]);
            expect(jirachiWeekState(ACT2_CAMPAIGN, snap)).toMatchObject({ next: 3, waiting: 'tomorrow', clearBringsForward: true });
            expect(weekDays(snap)).toEqual([]);
        });

        it('day 4, the Lantern Festival, keeps the game day: a clear never brings it forward', () => {
            const snap = at(TODAY, days(1, 2, 3), { [jirachiDayBeat(3)]: TODAY }, [jirachiDayBeat(3)]);
            expect(jirachiWeekState(ACT2_CAMPAIGN, snap)).toMatchObject({ next: 4, waiting: 'tomorrow', clearBringsForward: false });
            expect(weekDays(snap)).toEqual([]);
            // …and the next game day it is due as before.
            const tomorrow = at('2026-11-04', days(1, 2, 3), { [jirachiDayBeat(3)]: TODAY }, [jirachiDayBeat(3)]);
            expect(weekDays(tomorrow)).toEqual([jirachiDayBeat(4)]);
        });

        it('day 5 comes forward from the festival like any other day', () => {
            const snap = at(TODAY, days(1, 2, 3, 4), { [jirachiDayBeat(4)]: TODAY }, [jirachiDayBeat(4)]);
            expect(weekDays(snap)).toEqual([jirachiDayBeat(5)]);
        });

        it('one clear never advances two days', () => {
            // A clear after day 4 released day 5, which played today. Day 6
            // waits for its own day or its own clear: the stamp names day 4.
            const snap = at(TODAY, days(1, 2, 3, 4, 5), { [jirachiDayBeat(4)]: TODAY, [jirachiDayBeat(5)]: TODAY }, [jirachiDayBeat(4)]);
            expect(jirachiWeekState(ACT2_CAMPAIGN, snap)).toMatchObject({ played: 5, next: 6, waiting: 'tomorrow', clearBringsForward: true });
            expect(weekDays(snap)).toEqual([]);
            // Two stamps from earlier days say nothing about day 3 either.
            const early = at(TODAY, days(1, 2), { [jirachiDayBeat(2)]: TODAY }, [jirachiDayBeat(1)]);
            expect(weekDays(early)).toEqual([]);
        });

        it('the offline local source still drives the day, and the server one too', () => {
            for (const source of ['local', 'server'] as const) {
                const held = at(TODAY, days(1, 2), { [jirachiDayBeat(2)]: TODAY }, [], source);
                expect(weekDays(held), source).toEqual([]);
                const nextDay = at('2026-11-04', days(1, 2), { [jirachiDayBeat(2)]: TODAY }, [], source);
                expect(weekDays(nextDay), source).toEqual([jirachiDayBeat(3)]);
            }
        });

        it('day 7 after a clear still needs Sky Tower', () => {
            const snap = at(TODAY, days(1, 2, 3, 4, 5, 6), { [jirachiDayBeat(6)]: TODAY }, [jirachiDayBeat(6)]);
            expect(jirachiWeekState(ACT2_CAMPAIGN, snap)).toMatchObject({ next: 7, waiting: 'sky-tower', clearBringsForward: false });
            expect(weekDays(snap)).toEqual([]);
            // Held by its clock while Sky Tower waits: a clear alone is not enough, so no promise.
            const notYet = at(TODAY, days(1, 2, 3, 4, 5, 6), { [jirachiDayBeat(6)]: TODAY });
            expect(jirachiWeekState(ACT2_CAMPAIGN, notYet)).toMatchObject({ next: 7, waiting: 'tomorrow', clearBringsForward: false });

            const climbed = at(TODAY, [...days(1, 2, 3, 4, 5, 6), 'act2.rayquaza'], { [jirachiDayBeat(6)]: TODAY }, [jirachiDayBeat(6)]);
            expect(weekDays(climbed)).toEqual([jirachiDayBeat(7)]);
            const climbedHeld = at(TODAY, [...days(1, 2, 3, 4, 5, 6), 'act2.rayquaza'], { [jirachiDayBeat(6)]: TODAY });
            expect(jirachiWeekState(ACT2_CAMPAIGN, climbedHeld)).toMatchObject({ next: 7, waiting: 'tomorrow', clearBringsForward: true });
        });

        it('is never promised for a due day or a finished week', () => {
            expect(jirachiWeekState(ACT2_CAMPAIGN, at('2026-11-04', days(1), { [jirachiDayBeat(1)]: TODAY })).clearBringsForward).toBe(false);
            expect(jirachiWeekState(ACT2_CAMPAIGN, at(TODAY, days(1, 2, 3, 4, 5, 6, 7))).clearBringsForward).toBe(false);
            expect(jirachiWeekState(ACT2_CAMPAIGN, { ...emptyGateSnapshot(), beats: new Set() }).clearBringsForward).toBe(false);
        });
    });

    it('counts game days across month and year ends', () => {
        expect(gameDaysBetween('2026-12-30', '2027-01-02')).toBe(3);
        expect(gameDaysBetween('2026-11-05', '2026-11-03')).toBe(0);
        expect(previousGameDay('2027-01-01')).toBe('2026-12-31');
        expect(previousGameDay('2026-03-01')).toBe('2026-02-28');
    });
});
