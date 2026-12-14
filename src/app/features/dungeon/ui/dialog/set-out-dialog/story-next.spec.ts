import { describe, expect, it } from 'vitest';
import { enInstant } from '../../../../../../testing/en-pack';
import { DUNGEON_REGISTRY, dungeonNameById } from '../../../../../shared/config/dungeon-registry';
import { placementFor } from '../../../../../shared/config/regions/regions.config';
import { emptyGateSnapshot } from '../../../../../shared/lib/progression-gate/gate';
import type { StorySnapshot } from '../../../../story/lib/campaign';
import { ACT1_CAMPAIGN } from '../../../../story/lib/campaigns/act1.campaign';
import { ACT2_CAMPAIGN } from '../../../../story/lib/campaigns/act2.campaign';
import { ACT3_CAMPAIGN } from '../../../../story/lib/campaigns/act3.campaign';
import { CAMPAIGN_ROUTE, storyActStates, storyLineRoutes } from '../../../../story/lib/campaigns/campaign-route';
import { MAIN_STORY_LINE } from '../../../../story/lib/story-lines';
import { jirachiDayBeat } from '../../../../story/lib/jirachi-week';
import { storyJournalRows, type StoryJournalRow } from '../../../../story/lib/story-journal';
import { RASCAL_CHASE_ID, STORY_RUNS } from '../../../../story/config/story-runs.config';
import type { GateRowContext } from '../dungeon-select-dialog/gate-rows';
import { freeItems, storyItems, type SetOutListContext } from './set-out-rows';
import { storyNextItemId, storyNextLineId, storyNextReason, storyNextTarget, type StoryNextTarget } from './story-next';

/**
 * The gate's gold "next for the story" marker (owner 2026-12-09: players
 * got lost in the Dungeon Gate). The picker reads the Team Log's journal,
 * so a story step goes to a gate entry by the log's own rule; the list then
 * puts the marker on exactly one row.
 */

const t = (key: string, params?: Record<string, string | number>) => enInstant(key, params);
const CAMPAIGNS = [ACT1_CAMPAIGN, ACT2_CAMPAIGN, ACT3_CAMPAIGN];
const open = () => true;

function snapshot(beats: readonly string[], cleared: readonly string[] = []): StorySnapshot {
    return {
        ...emptyGateSnapshot(),
        beats: new Set(beats),
        clearedCounts: Object.fromEntries(cleared.map(id => [id, 1])),
    };
}

/** The Team Log's Story page for a save, by the log's own builder. */
function journal(snap: StorySnapshot): StoryJournalRow[] {
    return storyJournalRows(CAMPAIGNS, snap, { preview: false });
}

/** Act 2 up to and including Sky Tower, the week through day 6: day 7 waits in Wish Cave. */
const ACT2_TO_DAY_SIX = [
    'act1.complete',
    'act2.team-alakazam',
    'act2.ho-oh',
    'act2.latias',
    'act2.rascal-heist',
    'act2.latios',
    'act2.kyogre',
    'act2.groudon',
    'act2.clash',
    'act2.rayquaza',
    ...Array.from({ length: 6 }, (_, i) => jirachiDayBeat(i + 1)),
];

function row(overrides: Partial<StoryJournalRow>): StoryJournalRow {
    return { id: 'act2', nameKey: ACT2_CAMPAIGN.nameKey, status: 'in-progress', done: 0, total: 1, ...overrides };
}

describe('storyNextTarget: a story step to a gate entry', () => {
    it('a fresh save: the awakening is in town, so the gate marks nothing yet', () => {
        const log = journal(snapshot([]));
        expect(log.find(entry => entry.id === 'act1')!.status).toBe('in-progress');
        expect(storyNextTarget(log, [], open)).toBeNull();
    });

    it("after the tutorial: Act 1's next scene, in the dungeon the Team Log names", () => {
        const log = journal(snapshot(['act1.awakening', 'act1.tutorial']));
        const act1 = log.find(entry => entry.id === 'act1')!;
        expect(act1.next?.dungeonId).toBe('tiny-woods');
        expect(storyNextTarget(log, [], open)).toEqual({
            kind: 'dungeon',
            dungeonId: 'tiny-woods',
            campaignId: 'act1',
            reason: act1.next,
        });
    });

    it('a scene waiting in a dungeon already cleared still marks it, with the "go back" reason', () => {
        const log = journal(snapshot(ACT2_TO_DAY_SIX, ['wish-cave']));
        const target = storyNextTarget(log, [], open);
        expect(target).toMatchObject({ kind: 'dungeon', dungeonId: 'wish-cave', campaignId: 'act2' });
        expect(target?.kind === 'dungeon' && target.reason.key).toBe('story.square.log.story.next.boss-again');
    });

    it('a step outside the gate (the square, the next day) marks nothing', () => {
        const square = [row({ next: { key: 'story.square.log.story.next.square' } })];
        expect(storyNextTarget(square, [], open)).toBeNull();
        const tomorrow = [row({ next: { key: 'story.square.log.story.next.tomorrow' } })];
        expect(storyNextTarget(tomorrow, [], open)).toBeNull();
        // No act in progress at all.
        expect(storyNextTarget([row({ status: 'complete' }), row({ id: 'act3', status: 'locked' })], [], open)).toBeNull();
        expect(storyNextTarget([], [], open)).toBeNull();
    });

    it('a story run left for later (R74) is the entry when the act points at nothing in the gate', () => {
        const log = [row({ next: { key: 'story.square.log.story.next.square' } })];
        const runs = [{ runId: RASCAL_CHASE_ID, campaignId: 'act2' }];
        expect(storyNextTarget(log, runs, open)).toEqual({
            kind: 'story-run',
            runId: RASCAL_CHASE_ID,
            campaignId: 'act2',
            reasonKey: STORY_RUNS[RASCAL_CHASE_ID].waitingKey,
        });
        // Another act's run is not this act's step; an unknown run id is nothing.
        expect(storyNextTarget(log, [{ runId: RASCAL_CHASE_ID, campaignId: 'act3' }], open)).toBeNull();
        expect(storyNextTarget(log, [{ runId: 'gone', campaignId: 'act2' }], open)).toBeNull();
    });

    it("the journal's dungeon wins over a waiting run of the same act: the log is the one authority", () => {
        const log = [row({ next: { key: 'story.square.log.story.next.boss', dungeonId: 'wish-cave' } })];
        const runs = [{ runId: RASCAL_CHASE_ID, campaignId: 'act2' }];
        expect(storyNextTarget(log, runs, open)).toMatchObject({ kind: 'dungeon', dungeonId: 'wish-cave' });
    });

    it('a dungeon still shut is skipped, and the next act in progress is asked', () => {
        const log = [
            row({ next: { key: 'story.square.log.story.next.boss', dungeonId: 'wish-cave' } }),
            row({ id: 'act3', next: { key: 'story.square.log.story.next.boss', dungeonId: 'tiny-woods' } }),
        ];
        expect(storyNextTarget(log, [], id => id !== 'wish-cave')).toMatchObject({
            dungeonId: 'tiny-woods',
            campaignId: 'act3',
        });
        expect(storyNextTarget(log, [], () => false)).toBeNull();
    });

    it('only one marker: the first act in campaign order', () => {
        const log = [
            row({ id: 'act1', next: { key: 'story.square.log.story.next.boss', dungeonId: 'tiny-woods' } }),
            row({ next: { key: 'story.square.log.story.next.boss', dungeonId: 'wish-cave' } }),
        ];
        expect(storyNextTarget(log, [], open)).toMatchObject({ dungeonId: 'tiny-woods' });
    });
});

describe('storyNextReason: the words beside the gold', () => {
    it("is the Team Log's own line, the dungeon named", () => {
        const target: StoryNextTarget = {
            kind: 'dungeon',
            dungeonId: 'wish-cave',
            campaignId: 'act2',
            reason: { key: 'story.square.log.story.next.boss-again', dungeonId: 'wish-cave' },
        };
        const name = dungeonNameById(t, 'wish-cave')!;
        expect(storyNextReason(t, target)).toBe(enInstant('story.square.log.story.next.boss-again', { dungeon: name }));
        expect(storyNextReason(t, target)).toContain(name);
    });

    it("is the run's waiting line for a story run", () => {
        const target: StoryNextTarget = {
            kind: 'story-run',
            runId: RASCAL_CHASE_ID,
            campaignId: 'act2',
            reasonKey: STORY_RUNS[RASCAL_CHASE_ID].waitingKey,
        };
        expect(storyNextReason(t, target)).toBe(enInstant(STORY_RUNS[RASCAL_CHASE_ID].waitingKey));
    });
});

describe('storyNextItemId: one row of the list carries it', () => {
    const LINES = storyLineRoutes({ preview: false });
    function context(expanded: (id: string, open: boolean) => boolean = (_, open) => open): SetOutListContext {
        const rows: GateRowContext = {
            t,
            isUnlocked: id => DUNGEON_REGISTRY.find(def => def.id === id)!.index <= 10,
            isCleared: () => false,
            isRegionArrived: id => id === 'the-hometown-wilds',
            whyDungeonLocked: () => null,
            whyRegionLocked: () => null,
            whyThreadLocked: () => null,
            missionCount: () => 0,
            isExpanded: expanded,
        };
        return {
            t,
            rows,
            lines: LINES,
            actStates: storyActStates(CAMPAIGN_ROUTE, () => false),
            storyDungeons: new Set(),
            requestCounts: new Map(),
            noticesOnly: false,
            events: [],
            specials: { pit: false, raid: null },
        };
    }
    const tiny: StoryNextTarget = {
        kind: 'dungeon',
        dungeonId: 'tiny-woods',
        campaignId: 'act1',
        reason: { key: 'story.square.log.story.next.boss', dungeonId: 'tiny-woods' },
    };

    it("Story: the place's own row, under its act", () => {
        const items = storyItems(context());
        const id = storyNextItemId(items, tiny, LINES);
        const marked = items.find(entry => entry.id === id)!;
        expect(marked.row.kind).toBe('dungeon');
        expect(marked.id).toBe('act:main:1/tiny-woods');
        expect(marked.act).toBe(1);
        expect(marked.campaignId).toBe('act1');
    });

    it('Free Exploration: the same place, in its region', () => {
        expect(storyNextItemId(freeItems(context()), tiny, LINES)).toBe('tiny-woods');
    });

    it('folded away: the closed header that opens onto it, so the player still sees where to press', () => {
        const folded = context(() => false);
        expect(storyNextItemId(storyItems(folded), tiny, LINES)).toBe('act:main:1');
        // A region is no fold any more: its places are listed whatever the folds say.
        expect(storyNextItemId(freeItems(folded), tiny, LINES)).toBe('tiny-woods');
    });

    it('another region picked: no row of the list carries it (the strip button does)', () => {
        const elsewhere = { ...context(), scopeRegion: 'the-sealed-coast', rows: { ...context().rows, isRegionArrived: () => true } };
        expect(storyNextItemId(freeItems(elsewhere), tiny, LINES)).toBeNull();
        expect(placementFor('tiny-woods')!.regionId).not.toBe('the-sealed-coast');
    });

    it('an open header never takes it (a filter left the place out), and no target is no marker', () => {
        const items = freeItems(context()).filter(entry => entry.id !== 'tiny-woods');
        expect(storyNextItemId(items, tiny, LINES)).toBeNull();
        expect(storyNextItemId(freeItems(context()), null, LINES)).toBeNull();
    });

    it('a place listed twice is marked once, on the first', () => {
        const items = freeItems(context());
        const twice = [...items, { ...items.find(entry => entry.id === 'tiny-woods')!, id: 'event:tiny' }];
        expect(storyNextItemId(twice, tiny, LINES)).toBe('tiny-woods');
    });
    it("the target's story line: the one whose acts hold its campaign; none for no target or an unknown campaign", () => {
        expect(storyNextLineId(tiny, LINES)).toBe('main');
        const elsewhere = [...LINES, { line: { ...MAIN_STORY_LINE, id: 'other' }, acts: [{ ...CAMPAIGN_ROUTE[0], lineId: 'other', campaignId: 'other-act1' }] }];
        expect(storyNextLineId({ ...tiny, campaignId: 'other-act1' }, elsewhere)).toBe('other');
        // Not on the main line's list: the other line holds that act.
        expect(storyNextItemId(storyItems(context()), { ...tiny, campaignId: 'other-act1' }, elsewhere)).toBeNull();
        expect(storyNextLineId(null, LINES)).toBeNull();
        expect(storyNextLineId({ ...tiny, campaignId: 'no-such-act' }, LINES)).toBeNull();
    });
});
