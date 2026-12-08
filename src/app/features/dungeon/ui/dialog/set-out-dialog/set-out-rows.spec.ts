import { describe, expect, it } from 'vitest';
import { enInstant } from '../../../../../../testing/en-pack';
import { DUNGEON_REGISTRY } from '../../../../../shared/config/dungeon-registry';
import { GATE_EVENTS } from '../../../config/gate-events';
import { REGIONS, type RegionDef } from '../../../../../shared/config/regions/regions.config';
import { CAMPAIGN_ROUTE, routeActStates } from '../../../../story/lib/campaigns/campaign-route';
import type { GateRowContext } from '../dungeon-select-dialog/gate-rows';
import { requestCounts } from './detail/place-requests';
import { actDetail, storyRunDetail, visitDetail } from './detail/route-detail';
import { RASCAL_CHASE_ID, SKYREACH_BELL_ID, STORY_RUNS } from '../../../../story/config/story-runs.config';
import type { RouteActState } from '../../../../story/lib/campaigns/campaign-route';
import {
    actRow,
    eventItems,
    eventKindsPresent,
    freeItems,
    regionItems,
    regionsHaveMaps,
    storyItems,
    storyWaiting,
    type ActRow,
    type RegionVisitRow,
    type SetOutListContext,
    type StoryRunRow,
} from './set-out-rows';

/**
 * The Set Out Exploring tab contents (doc 69 §4 [N]; G4 filter, G5 Story,
 * G6 Events, R2 Regions; reshaped 2026-11-03: Featured and Raids folded into
 * Events, regions nest their places). Every mark is a word.
 */

const t = (key: string, params?: Record<string, string | number>) => enInstant(key, params);
const TINY = DUNGEON_REGISTRY[0];

function context(overrides: Partial<SetOutListContext> = {}, rows: Partial<GateRowContext> = {}): SetOutListContext {
    const rowContext: GateRowContext = {
        t,
        isUnlocked: id => DUNGEON_REGISTRY.find(def => def.id === id)!.index <= 10,
        isCleared: () => false,
        isRegionArrived: id => id === 'the-hometown-wilds',
        whyDungeonLocked: () => ({ kind: 'rank', tier: 2 }) as never,
        whyRegionLocked: () => ({ kind: 'rank', tier: 2 }) as never,
        whyThreadLocked: () => null,
        missionCount: () => 0,
        isExpanded: (_, open) => open,
        ...rows,
    };
    return {
        t,
        rows: rowContext,
        route: CAMPAIGN_ROUTE,
        actStates: routeActStates(CAMPAIGN_ROUTE, () => false),
        storyDungeons: new Set(),
        requestCounts: new Map(),
        noticesOnly: false,
        events: [],
        specials: { pit: true, raid: { name: 'Kyogre Raid', claimed: false } },
        ...overrides,
    };
}

describe('set out rows', () => {
    it('Story: three acts; the current one is open with its places, required ones marked', () => {
        const items = storyItems(context());
        const acts = items.filter(entry => entry.row.kind === 'act');
        expect(acts).toHaveLength(3);
        const act1 = acts[0].row as ActRow;
        expect(act1.state).toBe('current');
        expect(act1.expanded).toBe(true);
        expect(act1.band).toBe(t('set_out.story.state.current'));
        expect(act1.blurb).toBe(t('set_out.story.progress', { met: 0, needed: 7 }));
        const places = items.filter(entry => entry.row.kind === 'dungeon');
        expect(places).toHaveLength(10);
        expect(places.filter(entry => entry.required)).toHaveLength(7);
        expect(places.every(entry => entry.act === 1)).toBe(true);
        // Deep Dark Crater (the Growlithe quest's place, doc 05 §3) is one of
        // Act 1's three side trips, so its row reads "Side trip", never a word
        // that seems to grade the quest taken there (owner 2026-11-10).
        const sideTrips = places.filter(entry => entry.required === false).map(entry => entry.id);
        expect(sideTrips).toEqual(['lightning-field', 'deep-dark-crater', 'northwind-field']);
        // A locked act says why and folds nothing.
        const act2 = acts[1].row as ActRow;
        if (act2.state === 'locked') {
            expect(act2.expanded).toBe(false);
            expect(act2.blurb).toBe(t('set_out.story.locked_hint', { n: 1 }));
        }
    });

    it('Free Exploration: every region a group, its places nested one level in, sub-routes two', () => {
        const items = freeItems(context());
        expect(items[0].row.kind).toBe('region');
        expect(items[0].depth).toBe(0);
        const home = items.findIndex(entry => entry.row.kind === 'region' && entry.row.groupId === 'the-hometown-wilds');
        const next = items.findIndex((entry, i) => i > home && entry.row.kind === 'region');
        const inside = items.slice(home + 1, next);
        expect(inside.length).toBeGreaterThan(0);
        for (const entry of inside) {
            expect(entry.depth).toBe(entry.row.kind === 'route' ? 1 : entry.row.kind === 'dungeon' && entry.row.indent === 1 ? 2 : 1);
        }
        // A shut region is a header alone: nothing nested under it.
        const shut = items.filter(entry => entry.row.kind === 'region' && !entry.row.open);
        for (const header of shut) {
            const at = items.indexOf(header);
            expect(items[at + 1]?.depth ?? 0).toBe(0);
        }
    });

    it('a map scope lists one region, open, and nothing else', () => {
        const items = freeItems(context({ scopeRegion: 'the-hometown-wilds' }, { isExpanded: () => false }));
        expect(items.filter(entry => entry.depth === 0)).toHaveLength(1);
        expect(items[0].row.kind === 'region' && items[0].row.expanded).toBe(true);
        expect(items.length).toBeGreaterThan(1);
    });

    it('"Has requests" keeps only places with requests, under their region header', () => {
        const counts = new Map([[TINY.id, { story: 0, board: 2, taken: 0 }]]);
        const items = freeItems(context({ noticesOnly: true, requestCounts: counts }));
        expect(items.map(entry => [entry.row.kind, entry.depth])).toEqual([
            ['region', 0],
            ['dungeon', 1],
        ]);
        expect(items[1].board).toBe(2);
        expect(freeItems(context({ noticesOnly: true }))).toEqual([]);
        expect(storyItems(context({ noticesOnly: true, requestCounts: counts })).filter(e => e.row.kind === 'dungeon')).toHaveLength(1);
    });

    it('"Has requests" keeps a place whose only request is a story quest, with its own count (both tabs)', () => {
        const counts = requestCounts([], [], [{ mission: { dungeonId: TINY.id } }]);
        const free = freeItems(context({ noticesOnly: true, requestCounts: counts }));
        expect(free.map(entry => [entry.row.kind, entry.depth])).toEqual([
            ['region', 0],
            ['dungeon', 1],
        ]);
        expect(free[1]).toMatchObject({ story: 1, board: 0 });
        const story = storyItems(context({ noticesOnly: true, requestCounts: counts })).filter(e => e.row.kind === 'dungeon');
        expect(story.map(entry => entry.row.kind === 'dungeon' && entry.row.def.id)).toEqual([TINY.id]);
        expect(story[0].story).toBe(1);
    });

    it('the filter never keeps a shut place, story quest or not', () => {
        const shut = DUNGEON_REGISTRY.find(def => def.index > 10)!;
        const counts = requestCounts([], [], [{ mission: { dungeonId: shut.id } }]);
        expect(freeItems(context({ noticesOnly: true, requestCounts: counts }))).toEqual([]);
    });

    it('Events: dated events, then Trials and the raid, each with its type; the chips narrow it', () => {
        const event = { def: GATE_EVENTS[0], blurbKey: GATE_EVENTS[0].blurbKey, params: { day: 2, total: 7 } };
        const ctx = context({ events: [event], rows: { ...context().rows, isUnlocked: () => true } });
        const items = eventItems(ctx);
        expect(items.map(entry => entry.eventKind)).toEqual(['event', 'trials', 'raid']);
        expect(items[0].note).toBe(`${t(GATE_EVENTS[0].titleKey)} · ${t(GATE_EVENTS[0].blurbKey, { day: 2, total: 7 })}`);
        expect(items.map(entry => entry.kicker?.text)).toEqual([
            t('set_out.kicker.event'),
            t('set_out.kicker.trials'),
            t('set_out.kicker.raid'),
        ]);
        expect([...eventKindsPresent(ctx)].sort()).toEqual(['event', 'raid', 'trials']);
        expect(eventItems({ ...ctx, eventFilter: 'raid' }).map(entry => entry.row.kind)).toEqual(['raid']);
        // Before the specials open, and with no event on, Events is empty (its tab hides).
        expect(eventItems(context({ specials: { pit: false, raid: null } }))).toEqual([]);
    });

    it('a story scene waiting in an open place is what makes Story the default', () => {
        const act1 = CAMPAIGN_ROUTE[0];
        const open = act1.dungeonIds.find(id => DUNGEON_REGISTRY.find(def => def.id === id)!.index <= 10)!;
        expect(storyWaiting(context({ storyDungeons: new Set([open]) }))).toBe(true);
        expect(storyWaiting(context())).toBe(false);
        // A scene behind a locked place is not "waiting" yet.
        expect(storyWaiting(context({ storyDungeons: new Set([open]) }, { isUnlocked: () => false }))).toBe(false);
    });

    it('Regions: Visit exists only for an open region with a map', () => {
        expect(regionsHaveMaps(REGIONS.map(region => ({ ...region, mapSceneKey: undefined })))).toBe(false);
        const withMap: RegionDef[] = REGIONS.map(region =>
            region.id === 'the-hometown-wilds' ? { ...region, mapSceneKey: 'HometownMap' } : region,
        );
        expect(regionsHaveMaps(withMap)).toBe(true);
        const items = regionItems(context({ regions: withMap }));
        const home = items.find(entry => entry.id === 'visit:the-hometown-wilds')!.row as RegionVisitRow;
        expect(home.mapSceneKey).toBe('HometownMap');
        const detail = visitDetail(t, home);
        const name = t('dungeon_select.region.the-hometown-wilds.name');
        expect(detail.actions?.visit?.label).toBe(t('set_out.regions.visit', { region: name }));
        expect(detail.actions?.browse.aria).toBe(t('set_out.regions.browse_aria', { region: name }));
        // A region without a map has Enter a dungeon only: Visit is absent, not disabled.
        const plain = visitDetail(t, regionItems(context())[0].row as RegionVisitRow);
        expect(plain.actions?.visit).toBeNull();
        // A shut region has no actions at all.
        const shut = items.find(entry => !(entry.row as RegionVisitRow).open)!.row as RegionVisitRow;
        expect(visitDetail(t, shut).actions).toBeUndefined();
        expect(shut.mapSceneKey).toBeNull();
    });

    it("an act's detail names its regions and how much is done", () => {
        const ctx = context();
        const act = CAMPAIGN_ROUTE[0];
        const detail = actDetail(t, actRow(ctx, act), act);
        expect(detail.subtitle).toBe(t('set_out.story.required_line', { met: 0, needed: 7, total: 10 }));
        expect(detail.lines.some(line => line.startsWith(t('set_out.story.regions_line', { regions: '' }).trim()))).toBe(true);
    });

    describe('a story run left for later (R74)', () => {
        /** Act 1 done, Act 2 under way: the night of the heist. */
        const act2Now = new Map<number, RouteActState>([
            [1, 'done'],
            [2, 'current'],
            [3, 'locked'],
        ]);
        const chase = { runId: RASCAL_CHASE_ID, campaignId: 'act2' };

        it("is the first row under its act, with the beacon and its waiting line", () => {
            const items = storyItems(context({ actStates: act2Now, storyRuns: [chase] }));
            const act2 = items.findIndex(entry => entry.row.kind === 'act' && entry.row.act === 2);
            const first = items[act2 + 1];
            expect(first.row.kind).toBe('story-run');
            const row = first.row as StoryRunRow;
            expect(row).toMatchObject({
                id: `story-run:${RASCAL_CHASE_ID}`,
                runId: RASCAL_CHASE_ID,
                act: 2,
                label: 'The Back Lanes',
                blurb: t(STORY_RUNS[RASCAL_CHASE_ID].waitingKey),
                floors: 3,
                blocked: false,
            });
            expect(first).toMatchObject({ beacon: true, act: 2, depth: 1 });
            expect(t(STORY_RUNS[RASCAL_CHASE_ID].waitingKey)).toBe("Team Rascal's trail is still warm.");
            // Only once, and under no other act.
            expect(items.filter(entry => entry.row.kind === 'story-run')).toHaveLength(1);
        });

        it('a run of a later act is listed under that act, never under the current one', () => {
            const states = new Map<number, RouteActState>([
                [1, 'done'],
                [2, 'done'],
                [3, 'current'],
            ]);
            const items = storyItems(context({ actStates: states, storyRuns: [{ runId: SKYREACH_BELL_ID, campaignId: 'act3' }] }));
            const run = items.find(entry => entry.row.kind === 'story-run')!;
            expect(run.act).toBe(3);
            expect((run.row as StoryRunRow).label).toBe('Skyreach Steps, at Night');
        });

        it('"Has requests" keeps it: a scene put off is never filtered out of sight', () => {
            const items = storyItems(context({ actStates: act2Now, storyRuns: [chase], noticesOnly: true }));
            expect(items.map(entry => entry.row.kind)).toEqual(['act', 'story-run']);
        });

        it('in a party it says story runs are solo, and is marked blocked', () => {
            const items = storyItems(context({ actStates: act2Now, storyRuns: [chase], inParty: true }));
            const row = items.find(entry => entry.row.kind === 'story-run')!.row as StoryRunRow;
            expect(row.blocked).toBe(true);
            expect(row.blurb).toBe(t('set_out.story_run.party'));
        });

        it('makes Story the default tab, as a waiting place does', () => {
            expect(storyWaiting(context({ actStates: act2Now, storyRuns: [chase] }))).toBe(true);
            expect(storyWaiting(context({ actStates: act2Now }))).toBe(false);
            // An id that is no story run's lists nothing and waits for nothing.
            const ghost = { runId: 'no-such-run', campaignId: 'act2' };
            expect(storyWaiting(context({ actStates: act2Now, storyRuns: [ghost] }))).toBe(false);
            expect(storyItems(context({ actStates: act2Now, storyRuns: [ghost] })).some(e => e.row.kind === 'story-run')).toBe(false);
        });

        it('its detail: the waiting line, the floors and that it is solo, under its act', () => {
            const items = storyItems(context({ actStates: act2Now, storyRuns: [chase] }));
            const row = items.find(entry => entry.row.kind === 'story-run')!.row as StoryRunRow;
            const detail = storyRunDetail(t, row, 'Act 2 · The Toll');
            expect(detail.title).toBe('The Back Lanes');
            expect(detail.subtitle).toBe('Act 2 · The Toll');
            expect(detail.kickers.map(kicker => kicker.key)).toEqual(['story']);
            expect(detail.lines).toEqual([
                "Team Rascal's trail is still warm.",
                t('set_out.story_run.floors', { floors: 3 }),
                t('set_out.story_run.solo'),
            ]);
            expect(storyRunDetail(t, { ...row, blocked: true }, '').lines[0]).toBe(t('set_out.story_run.party'));
        });
    });
});
