import { vi } from 'vitest';

import type { StoryMomentAnswer } from '../app/features/story/services/story-director.service';
import { emptyGateSnapshot } from '../app/shared/lib/progression-gate/gate';
import type { StoryMoment } from '../app/features/story/lib/campaign';
import { BUILT_IN_STORY_CAMPAIGNS } from '../app/features/story/lib/campaigns';
import type { DueStoryBeat } from '../app/features/story/lib/story-director';
import { runStoryMoment } from '../app/features/story/lib/story-director';
import type { StoryCampaignsRecord } from '../app/features/story/lib/story-record';
import type { JirachiWeekState } from '../app/features/story/lib/jirachi-week';
import { emptyCampaignsRecord } from '../app/features/story/lib/story-record';

/**
 * `StoryDirectorService`'s two scene-facing calls over the REAL scheduling
 * function and the SHIPPED campaigns (the built-in list, not the registry —
 * a registry another spec cleared would make a call-site spec pass by playing
 * nothing). So "the same beats in the same places" is checked against Act 1
 * and the square as declared, not against a fixture that agrees with the
 * scene by construction.
 *
 * `beats` is the save's truth state: seeded from `held`, grown by `played`,
 * and what a stand-in's `storyState.hasBeat` should read. The scheduling
 * record persists across moments, as the save's does, so patience counts.
 *
 * `clock` is what `jirachiWeek()` and `clockReading()` answer: the Week as
 * it stands (null, no Act 2, unless a spec sets one) and today's game day.
 * Both are plain fields a spec moves between calls.
 */
export function fakeStoryDirector(
    options: { held?: string[]; cleared?: string[]; week?: JirachiWeekState | null; today?: string } = {},
) {
    const clock: { week: JirachiWeekState | null; today: string } = {
        week: options.week ?? null,
        today: options.today ?? '2026-12-06',
    };
    const beats = new Set(options.held ?? []);
    const cleared = new Set(options.cleared ?? []);
    const moments: StoryMoment[] = [];
    let state: StoryCampaignsRecord = emptyCampaignsRecord();
    return {
        moments,
        beats,
        cleared,
        clock,
        jirachiWeek: vi.fn(async (): Promise<JirachiWeekState | null> => clock.week),
        clockReading: vi.fn(() => ({ today: clock.today, source: 'local' as const })),
        moment: vi.fn(async (moment: StoryMoment, owned: () => boolean = () => true): Promise<StoryMomentAnswer> => {
            if (!owned()) return { due: null, nudgeKeys: [] };
            moments.push(moment);
            const result = runStoryMoment(
                moment,
                {
                    ...emptyGateSnapshot(),
                    beats: new Set(beats),
                    clearedCounts: Object.fromEntries([...cleared].map(id => [id, 1])),
                },
                state,
                BUILT_IN_STORY_CAMPAIGNS,
            );
            if (!owned()) return { due: null, nudgeKeys: [] };
            state = result.state;
            return { due: result.due, nudgeKeys: result.nudgeKeys };
        }),
        played: vi.fn(async (due: DueStoryBeat, owned: () => boolean = () => true) => {
            if (owned()) beats.add(due.beat.id);
        }),
        /** Beat ids the director was told played, in order. */
        playedIds(): string[] {
            return this.played.mock.calls.map(([due]) => due.beat.id);
        },
    };
}
