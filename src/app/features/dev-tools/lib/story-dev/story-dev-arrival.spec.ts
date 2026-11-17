import { describe, expect, it } from 'vitest';
import { defineCampaign } from '../../../story/lib/campaign';
import { emptyGateSnapshot } from '../../../../shared/lib/progression-gate/gate';
import type { GateSnapshot } from '../../../../shared/lib/progression-gate/gate';
import { buildStoryTimeline, stateBefore, stepId } from './story-timeline';
import type { StoryPointState, TimelineDungeon } from './story-timeline';
import { arrivalExpectation, pointForBeat, pointForFlag } from './story-dev-arrival';

/**
 * The banner's arrival line (owner 2026-11-01: "it teleports me to the hub
 * world rooms and nothing happens"): for every kind of home, what the point
 * waits for; and when the save as written cannot fire it, why — never
 * nothing. Read off the director's own contract (`campaign.ts`).
 */

const D = (id: string, index: number): TimelineDungeon => ({ id, index, displayName: id });
const DUNGEONS = [D('woods', 1), D('cave', 2), D('peak', 3), D('sea', 4)];

function linearUnlocks(snapshot: GateSnapshot): ReadonlySet<string> {
    const open = new Set<string>(['woods']);
    if (snapshot.clearedCounts['woods']) open.add('cave');
    if (snapshot.clearedCounts['cave']) open.add('peak');
    if (snapshot.clearedCounts['peak']) open.add('sea');
    return open;
}

const MAIN = defineCampaign({
    id: 'main',
    order: 0,
    nameKey: 'x',
    completionBeat: 'main.complete',
    beats: [
        { id: 'main.wake', home: { kind: 'district', id: 'Beach' }, pushAt: [], priority: 100 },
        { id: 'main.boss', home: { kind: 'boss', dungeonId: 'woods' }, pushAt: ['boss-floor'] },
        { id: 'main.after', requires: { kind: 'cleared', dungeonId: 'woods' }, home: { kind: 'hub' }, priority: 50 },
        { id: 'main.desk', requires: { kind: 'beat', beat: 'main.after' }, home: { kind: 'station', id: 'guild' }, priority: 40, patience: 2 },
        { id: 'main.post', requires: { kind: 'beat', beat: 'main.desk' }, home: { kind: 'board' }, priority: 35 },
        { id: 'main.room', home: { kind: 'floor', dungeonId: 'peak', floor: 3 }, pushAt: ['floor-enter'] },
        { id: 'main.final', home: { kind: 'boss', dungeonId: 'sea' }, pushAt: ['boss-floor'] },
    ],
});

const SIDE = defineCampaign({
    id: 'side',
    order: 10,
    nameKey: 'y',
    gate: { kind: 'beat', beat: 'main.desk' },
    beats: [{ id: 'side.a', home: { kind: 'hub' }, priority: 60 }],
});

const CAMPAIGNS = [MAIN, SIDE];
const timeline = buildStoryTimeline({
    campaigns: CAMPAIGNS,
    dungeons: DUNGEONS,
    unlocked: linearUnlocks,
    storyBossDungeons: new Set(['cave']),
    effects: { 'main.after': { flags: ['saw-after'] } },
    clearFlags: id => [`met.${id}`],
});
const names = { dungeon: (id: string) => id.toUpperCase() };

function stepOf(id: string) {
    return timeline.steps.find(step => stepId(step) === id)!;
}

function snapshotOf(state: StoryPointState): GateSnapshot {
    return {
        ...emptyGateSnapshot(),
        beats: new Set(state.beats),
        clearedCounts: Object.fromEntries(state.clears.map(id => [id, 1])),
    };
}

/** The save as Play writes it: just before the step. */
function before(id: string): GateSnapshot {
    return snapshotOf(stateBefore(timeline, stepOf(id).index));
}

describe('arrivalExpectation — what the point waits for, per home', () => {
    it('a square entry', () => {
        const got = arrivalExpectation(stepOf('beat:main.after'), CAMPAIGNS, before('beat:main.after'), names);
        expect(got.canFire).toBe(true);
        expect(got.text).toMatch(/^Waiting for: square entry\./);
        expect(got.text).not.toContain('also pushed');
    });

    it('a district entry', () => {
        const got = arrivalExpectation(stepOf('beat:main.wake'), CAMPAIGNS, before('beat:main.wake'), names);
        expect(got).toEqual({ canFire: true, text: 'Waiting for: entering Beach. The trigger arms as that map loads.' });
    });

    it('a station, with its push on square entry and its patience named', () => {
        const got = arrivalExpectation(stepOf('beat:main.desk'), CAMPAIGNS, before('beat:main.desk'), names);
        expect(got.canFire).toBe(true);
        expect(got.text).toContain('Waiting for: the guild station.');
        expect(got.text).toContain('It is also pushed on square entry.');
        expect(got.text).toContain('It waits 2 visit(s) before it is pushed');
    });

    it('the job board', () => {
        const got = arrivalExpectation(stepOf('beat:main.post'), CAMPAIGNS, before('beat:main.post'), names);
        expect(got.text).toMatch(/^Waiting for: the job board\./);
    });

    it('a boss beat, an injected room, a story boss and a plain clear name their dungeon', () => {
        expect(arrivalExpectation(stepOf('beat:main.boss'), CAMPAIGNS, before('beat:main.boss'), names).text).toBe(
            'On the boss floor of WOODS: the scene plays as the boss floor is entered.',
        );
        expect(arrivalExpectation(stepOf('beat:main.room'), CAMPAIGNS, before('beat:main.room'), names).text).toBe(
            'On floor 3 of PEAK: the room is on this floor; explore to find it.',
        );
        expect(arrivalExpectation(stepOf('boss:cave'), CAMPAIGNS, before('boss:cave'), names).text).toBe(
            'On the boss floor of CAVE: its own story scene plays on this first visit.',
        );
        expect(arrivalExpectation(stepOf('clear:peak'), CAMPAIGNS, before('clear:peak'), names).text).toBe(
            'On the boss floor of PEAK: beat the guardian to record the clear.',
        );
    });
});

describe('arrivalExpectation — when nothing will fire, it says why', () => {
    it('the beat is already marked played (a Flags-tab edit after the jump)', () => {
        const snapshot = before('beat:main.after');
        const got = arrivalExpectation(stepOf('beat:main.after'), CAMPAIGNS, { ...snapshot, beats: new Set([...snapshot.beats, 'main.after']) }, names);
        expect(got.canFire).toBe(false);
        expect(got.text).toContain('main.after is already marked played');
    });

    it("the beat's gate does not pass (its clear is missing)", () => {
        const got = arrivalExpectation(stepOf('beat:main.after'), CAMPAIGNS, emptyGateSnapshot(), names);
        expect(got.canFire).toBe(false);
        expect(got.text).toContain('main.after is not due with the save as written');
    });

    it('the campaign is not open', () => {
        const got = arrivalExpectation(stepOf('beat:side.a'), CAMPAIGNS, emptyGateSnapshot(), names);
        expect(got.canFire).toBe(false);
        expect(got.text).toContain('campaign "side" is not open');
    });
});

describe('pointForBeat / pointForFlag — the step of the line that records a beat or a flag', () => {
    it('finds the step that marks a beat, including a completion beat stamped on the way', () => {
        expect(pointForBeat(timeline.steps, 'main.desk')).toBe(stepOf('beat:main.desk').index);
        expect(pointForBeat(timeline.steps, 'main.complete')).toBe(stepOf('beat:main.final').index);
        expect(pointForBeat(timeline.steps, 'act9.nothing')).toBeNull();
    });

    it("finds the step whose scene writes a flag: a beat's effect, or a clear's first-met flag", () => {
        expect(pointForFlag(timeline.steps, 'saw-after')).toBe(stepOf('beat:main.after').index);
        expect(pointForFlag(timeline.steps, 'met.cave')).toBe(stepOf('boss:cave').index);
        expect(pointForFlag(timeline.steps, 'met.woods')).toBe(stepOf('beat:main.boss').index);
        expect(pointForFlag(timeline.steps, 'nobody-writes-this')).toBeNull();
    });
});
