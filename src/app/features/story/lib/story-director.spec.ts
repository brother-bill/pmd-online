import { BUILT_IN_STORY_CAMPAIGNS } from './campaigns';
import { emptyGateSnapshot } from '../../../shared/lib/progression-gate/gate';
import type { GateSnapshot } from '../../../shared/lib/progression-gate/gate';
import { defineCampaign } from './campaign';
import type { StoryCampaign, StoryMoment } from './campaign';
import {
    BEAT_REST_MOMENTS,
    MAX_BEAT_DEFERRALS,
    afterBeatDismissed,
    afterBeatPlayed,
    campaignStatuses,
    runStoryMoment,
} from './story-director';
import { emptyCampaignsRecord } from './story-record';
import type { StoryCampaignsRecord } from './story-record';

const HUB: StoryMoment = { kind: 'hub-enter' };
const DESK: StoryMoment = { kind: 'station', where: 'guild' };

function snapshot(beats: string[] = [], cleared: string[] = []): GateSnapshot {
    return {
        ...emptyGateSnapshot(),
        beats: new Set(beats),
        clearedCounts: Object.fromEntries(cleared.map(id => [id, 1])),
    };
}

/** One campaign: an impatient hub beat and a patient station beat. */
const CAMPAIGN: StoryCampaign = defineCampaign({
    id: 'test',
    order: 0,
    nameKey: 'story.campaign.act1.name',
    completionBeat: 'test.complete',
    beats: [
        { id: 'test.opener', home: { kind: 'hub' }, patience: 0, priority: 10 },
        {
            id: 'test.desk',
            requires: { kind: 'beat', beat: 'test.opener' },
            home: { kind: 'station', id: 'guild' },
            patience: 2,
            priority: 5,
            nudgeKey: 'story.campaign.nudge.guild-induction',
            summonsKey: 'story.campaign.summons.guild-induction',
        },
    ],
});

const ONLY = [CAMPAIGN];

/** Run a sequence of moments, threading the state through. */
function walk(
    moments: StoryMoment[],
    beats: string[],
    state: StoryCampaignsRecord = emptyCampaignsRecord(),
) {
    const played: string[] = [];
    let current = state;
    for (const moment of moments) {
        const result = runStoryMoment(moment, snapshot(beats), current, ONLY);
        current = result.state;
        played.push(result.due ? `${result.due.beat.id}:${result.due.delivery}` : '-');
    }
    return { played, state: current };
}

describe('story director — the push model (doc 35 §2)', () => {
    it('a hub-homed beat is delivered at the first hub entry — today behaviour', () => {
        // Its home IS the square, so arriving there is a `home` delivery, not
        // a push: exactly what `maybePlayStoryCutscenes` does today, which is
        // what makes the Act 1 migration a no-op for these beats (doc 35 §4).
        const result = runStoryMoment(HUB, snapshot(), emptyCampaignsRecord(), ONLY);
        expect(result.due?.beat.id).toBe('test.opener');
        expect(result.due?.delivery).toBe('home');
    });

    it('a patience-0 beat whose home is elsewhere pushes at the first hub entry', () => {
        const elsewhere = defineCampaign({
            id: 'elsewhere',
            order: 0,
            nameKey: 'story.campaign.act1.name',
            beats: [
                {
                    id: 'elsewhere.desk',
                    home: { kind: 'station', id: 'guild' },
                    patience: 0,
                    summonsKey: 'story.campaign.summons.guild-induction',
                },
            ],
        });
        const result = runStoryMoment(HUB, snapshot(), emptyCampaignsRecord(), [elsewhere]);
        expect(result.due?.beat.id).toBe('elsewhere.desk');
        expect(result.due?.delivery).toBe('push');
        expect(result.due?.dismissible).toBe(true);
    });

    it('a beat at its HOME always plays, patience or not, rest or not', () => {
        const resting: StoryCampaignsRecord = { ...emptyCampaignsRecord(), rest: 5 };
        const result = runStoryMoment(DESK, snapshot(['test.opener']), resting, ONLY);
        expect(result.due?.beat.id).toBe('test.desk');
        expect(result.due?.delivery).toBe('home');
        // A beat the player walked to needs no summons and is never a
        // dismissible interruption — they asked for it.
        expect(result.due?.summonsKey).toBeNull();
        expect(result.due?.dismissible).toBe(false);
    });

    it('patience N gives the player N qualifying moments to find it first', () => {
        // `test.desk` has patience 2: two hub entries pass, then it pushes.
        const { played } = walk([HUB, HUB, HUB], ['test.opener']);
        expect(played).toEqual(['-', '-', 'test.desk:push']);
    });

    it('a pushed beat carries its summons line and is dismissible', () => {
        const { state } = walk([HUB, HUB], ['test.opener']);
        const result = runStoryMoment(HUB, snapshot(['test.opener']), state, ONLY);
        expect(result.due?.delivery).toBe('push');
        expect(result.due?.summonsKey).toBe('story.campaign.summons.guild-induction');
        expect(result.due?.dismissible).toBe(true);
    });

    it('nudges the town with the waiting beat’s line while it waits', () => {
        const result = runStoryMoment(HUB, snapshot(['test.opener']), emptyCampaignsRecord(), ONLY);
        expect(result.nudgeKeys).toEqual(['story.campaign.nudge.guild-induction']);
    });

    it('never hands over two beats in one moment', () => {
        // Both beats are due and both can push; exactly one comes back, and
        // it is the higher-priority one.
        const ready: StoryCampaignsRecord = {
            rest: 0,
            byId: { test: { waiting: { 'test.desk': 9 } } },
        };
        const result = runStoryMoment(HUB, snapshot(), ready, ONLY);
        expect(result.due?.beat.id).toBe('test.opener');
    });

    it('a beat already played is never due again', () => {
        const result = runStoryMoment(
            HUB,
            snapshot(['test.opener', 'test.desk']),
            emptyCampaignsRecord(),
            ONLY,
        );
        expect(result.due).toBeNull();
    });

    it('a beat whose gate has not passed is not due', () => {
        // `test.desk` requires `test.opener`, which has not played.
        const patient: StoryCampaignsRecord = {
            rest: 0,
            byId: { test: { waiting: { 'test.desk': 9 } } },
        };
        const result = runStoryMoment(DESK, snapshot(), patient, ONLY);
        expect(result.due).toBeNull();
    });

    it('a moment the beat cannot be pushed at does not advance its wait', () => {
        // `test.desk` pushes at hub entries only (the default).
        const { state } = walk(
            [
                { kind: 'dungeon-clear', where: 'tiny-woods' },
                { kind: 'floor-enter', where: 'tiny-woods', floor: 2 },
            ],
            ['test.opener'],
        );
        expect(state.byId['test']?.waiting?.['test.desk'] ?? 0).toBe(0);
    });

    it('does not count a visit to a beat’s own home as waiting', () => {
        const { state } = walk([DESK], ['test.opener']);
        expect(state.byId['test']?.waiting?.['test.desk'] ?? 0).toBe(0);
    });
});

describe('story director — rest (doc 35 §5)', () => {
    it('keeps two pushed beats from landing back to back', () => {
        const ready: StoryCampaignsRecord = {
            rest: 0,
            byId: { test: { waiting: { 'test.desk': 9 } } },
        };
        const first = runStoryMoment(HUB, snapshot(), ready, ONLY);
        expect(first.due?.beat.id).toBe('test.opener');

        // The opener played (pushed) — rest starts, and the desk beat waits
        // even though it is long overdue.
        let state = afterBeatPlayed(first.state, 'push');
        const quiet: string[] = [];
        for (let i = 0; i < BEAT_REST_MOMENTS + 1; i++) {
            const result = runStoryMoment(HUB, snapshot(['test.opener']), state, ONLY);
            state = result.state;
            quiet.push(result.due?.beat.id ?? '-');
        }
        expect(quiet.slice(0, BEAT_REST_MOMENTS)).toEqual(
            Array<string>(BEAT_REST_MOMENTS).fill('-'),
        );
        expect(quiet[BEAT_REST_MOMENTS]).toBe('test.desk');
    });

    it('a HOME delivery neither needs nor starts a rest', () => {
        const state = afterBeatPlayed(emptyCampaignsRecord(), 'home');
        expect(state.rest).toBe(0);
    });
});

describe('story director — skippable (doc 35 §3)', () => {
    it('a dismissal resets the wait, so the beat backs fully off', () => {
        const { state } = walk([HUB, HUB], ['test.opener']);
        const pushed = runStoryMoment(HUB, snapshot(['test.opener']), state, ONLY);
        expect(pushed.due?.delivery).toBe('push');

        const after = afterBeatDismissed(pushed.state, 'test', 'test.desk');
        expect(after.byId['test'].deferred?.['test.desk']).toBe(1);
        expect(after.byId['test'].waiting?.['test.desk']).toBe(0);

        // Another full patience window (plus the rest) before it returns.
        const next = runStoryMoment(HUB, snapshot(['test.opener']), after, ONLY);
        expect(next.due).toBeNull();
    });

    it('stops pushing after MAX_BEAT_DEFERRALS, and stays playable at home', () => {
        let state: StoryCampaignsRecord = {
            rest: 0,
            byId: {
                test: {
                    waiting: { 'test.desk': 9 },
                    deferred: { 'test.desk': MAX_BEAT_DEFERRALS },
                },
            },
        };
        const beats = ['test.opener'];

        const pushed = runStoryMoment(HUB, snapshot(beats), state, ONLY);
        expect(pushed.due).toBeNull();
        // …but it still nudges, and it still plays if the player goes there.
        expect(pushed.nudgeKeys).toContain('story.campaign.nudge.guild-induction');

        state = pushed.state;
        const athome = runStoryMoment(DESK, snapshot(beats), state, ONLY);
        expect(athome.due?.beat.id).toBe('test.desk');
        expect(athome.due?.delivery).toBe('home');
    });

    it('a beat declared undismissible is never handed over as dismissible', () => {
        const forced = defineCampaign({
            ...CAMPAIGN,
            id: 'forced',
            beats: [
                {
                    id: 'forced.boss',
                    home: { kind: 'boss', dungeonId: 'tiny-woods' },
                    pushAt: ['boss-floor'],
                    dismissible: false,
                },
            ],
        });
        const result = runStoryMoment(
            { kind: 'boss-floor', where: 'tiny-woods' },
            snapshot(),
            emptyCampaignsRecord(),
            [forced],
        );
        expect(result.due?.beat.id).toBe('forced.boss');
        expect(result.due?.dismissible).toBe(false);
    });
});

describe('story director — campaigns (doc 35 §6)', () => {
    const SECOND = defineCampaign({
        id: 'second',
        order: 10,
        nameKey: 'story.campaign.square.name',
        gate: { kind: 'beat', beat: 'test.complete' },
        beats: [{ id: 'second.one', home: { kind: 'hub' }, patience: 0 }],
    });

    it('a gated campaign contributes nothing until its gate passes', () => {
        const before = runStoryMoment(HUB, snapshot(['test.opener', 'test.desk']), emptyCampaignsRecord(), [
            CAMPAIGN,
            SECOND,
        ]);
        expect(before.due).toBeNull();

        const after = runStoryMoment(
            HUB,
            snapshot(['test.opener', 'test.desk', 'test.complete']),
            emptyCampaignsRecord(),
            [CAMPAIGN, SECOND],
        );
        expect(after.due?.beat.id).toBe('second.one');
    });

    it('a completed campaign stops being considered at all', () => {
        // Both of `test`'s beats are played, so it is complete; the director
        // walks straight past it rather than re-evaluating its beats.
        const result = runStoryMoment(
            HUB,
            snapshot(['test.opener', 'test.desk']),
            emptyCampaignsRecord(),
            [CAMPAIGN],
        );
        expect(result.due).toBeNull();
        expect(result.nudgeKeys).toEqual([]);
    });

    it('reports per-campaign status for a campaign list', () => {
        const statuses = campaignStatuses(
            [CAMPAIGN, SECOND],
            snapshot(['test.opener']),
            { rest: 0, byId: { test: { startedAt: '2026-09-20T00:00:00.000Z' } } },
        );
        expect(statuses[0]).toMatchObject({
            active: true,
            started: true,
            complete: false,
            played: 1,
            total: 2,
            startedAt: '2026-09-20T00:00:00.000Z',
        });
        expect(statuses[1]).toMatchObject({ active: false, started: false, played: 0 });
    });

    it('is deterministic — the same save answers the same beat twice', () => {
        const a = runStoryMoment(HUB, snapshot(), emptyCampaignsRecord(), [CAMPAIGN, SECOND]);
        const b = runStoryMoment(HUB, snapshot(), emptyCampaignsRecord(), [SECOND, CAMPAIGN]);
        expect(a.due?.beat.id).toBe(b.due?.beat.id);
    });
});

describe('tutorial first-visit seam', () => {
    it('offers the plea directly after awakening without a plot, home welcome or boss clear', () => {
        const before = emptyCampaignsRecord();
        const result = runStoryMoment(HUB, snapshot(['act1.awakening']), before, BUILT_IN_STORY_CAMPAIGNS);
        expect(result.due?.beat.id).toBe('act1.tutorial');
        expect(result.due?.delivery).toBe('home');
        expect(before).toEqual(emptyCampaignsRecord());
    });
});
