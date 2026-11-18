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

function at(today: string | null, beats: readonly string[], playedOn: Record<string, string> = {}): StorySnapshot {
    return {
        ...emptyGateSnapshot(),
        beats: new Set(['act1.complete', ...beats]),
        ...(today ? { clock: { today, source: 'local' as const, playedOn } } : {}),
    };
}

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

    it('counts game days across month and year ends', () => {
        expect(gameDaysBetween('2026-12-30', '2027-01-02')).toBe(3);
        expect(gameDaysBetween('2026-11-05', '2026-11-03')).toBe(0);
        expect(previousGameDay('2027-01-01')).toBe('2026-12-31');
        expect(previousGameDay('2026-03-01')).toBe('2026-02-28');
    });
});
