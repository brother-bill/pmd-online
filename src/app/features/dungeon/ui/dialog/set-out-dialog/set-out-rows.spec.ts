import { describe, expect, it } from 'vitest';
import { enInstant } from '../../../../../../testing/en-pack';
import { DUNGEON_REGISTRY } from '../../../../../shared/config/dungeon-registry';
import { GATE_EVENTS } from '../../../config/gate-events';
import { REGIONS, placementFor } from '../../../../../shared/config/regions/regions.config';
import { CAMPAIGN_ROUTE, routeActStates } from '../../../../story/lib/campaigns/campaign-route';
import type { GateRowContext } from '../dungeon-select-dialog/gate-rows';
import { requestCounts } from './detail/place-requests';
import { actDetail, regionDetail, storyRunDetail } from './detail/route-detail';
import { regionRow } from '../dungeon-select-dialog/gate-rows';
import { RASCAL_CHASE_ID, SKYREACH_BELL_ID, STORY_RUNS } from '../../../../story/config/story-runs.config';
import type { RouteActState } from '../../../../story/lib/campaigns/campaign-route';
import {
    actRow,
    eventItems,
    eventKindsPresent,
    freeItems,
    regionStrip,
    regionVisit,
    storyItems,
    storyWaiting,
    type ActRow,
    type SetOutListContext,
    type StoryRunRow,
} from './set-out-rows';

/**
 * The Set Out Exploring tab contents (doc 69 §4 [N]; G4 filter, G5 Story,
 * G6 Events, R2 Regions; reshaped 2026-11-03: Featured and Raids folded into
 * Events; 2026-12-12: Free Exploration lists one region, picked on a strip,
 * and the Regions tab's Visit moved onto that strip). Every mark is a word.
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

    it('Free Exploration: the picked region alone, no header; its places at 0, a route a fold at 0 with its places at 1', () => {
        const items = freeItems(context({ scopeRegion: 'the-hometown-wilds' }));
        expect(items.length).toBeGreaterThan(0);
        expect(items.some(entry => entry.row.kind === 'region')).toBe(false);
        for (const entry of items) {
            expect(entry.depth).toBe(entry.row.kind === 'dungeon' && entry.row.indent === 1 ? 1 : 0);
            if (entry.row.kind === 'dungeon') expect(placementFor(entry.row.def.id)?.regionId).toBe('the-hometown-wilds');
        }
        // No pick (or an unknown one): the first region.
        expect(freeItems(context()).map(entry => entry.id)).toEqual(items.map(entry => entry.id));
        expect(freeItems(context({ scopeRegion: 'the-renamed-region' })).map(entry => entry.id)).toEqual(items.map(entry => entry.id));
    });

    it('its routes still fold: a folded route lists itself, not its places', () => {
        const ctx = context({}, { isRegionArrived: () => true, isUnlocked: () => true });
        const withRoutes = REGIONS.find(region => freeItems({ ...ctx, scopeRegion: region.id }).some(entry => entry.row.kind === 'route'))!;
        const open = freeItems({ ...ctx, scopeRegion: withRoutes.id });
        const folded = freeItems({ ...ctx, scopeRegion: withRoutes.id, rows: { ...ctx.rows, isExpanded: () => false } });
        expect(open.some(entry => entry.depth === 1)).toBe(true);
        expect(folded.some(entry => entry.depth === 1)).toBe(false);
        expect(folded.filter(entry => entry.row.kind === 'route').map(entry => entry.id)).toEqual(
            open.filter(entry => entry.row.kind === 'route').map(entry => entry.id),
        );
    });

    it('a shut region lists nothing: the gate says why instead', () => {
        expect(freeItems(context({ scopeRegion: 'the-sealed-coast' }))).toEqual([]);
    });

    // Every region's places, routes included, are reachable through the strip:
    // pick the region, open its routes, and every place placed in it is a row.
    describe('every region is reachable through the strip', () => {
        const ctx = context({}, { isRegionArrived: () => true, isUnlocked: () => true, isExpanded: () => true });
        for (const region of REGIONS) {
            it(region.id, () => {
                const strip = regionStrip({ ...ctx, scopeRegion: region.id });
                expect(strip.filter(entry => entry.picked).map(entry => entry.id)).toEqual([region.id]);
                const listed = freeItems({ ...ctx, scopeRegion: region.id })
                    .flatMap(entry => (entry.row.kind === 'dungeon' ? [entry.row.def.id] : []))
                    .sort();
                const placed = DUNGEON_REGISTRY.filter(def => placementFor(def.id)?.regionId === region.id)
                    .map(def => def.id)
                    .sort();
                expect(placed.length).toBeGreaterThan(0);
                expect(listed).toEqual(placed);
            });
        }
    });

    it('the strip: every region in route order, shut ones pickable, requests only in an open one', () => {
        const counts = new Map([[TINY.id, { story: 1, board: 2, taken: 0 }]]);
        const strip = regionStrip(context({ requestCounts: counts, scopeRegion: 'the-sealed-coast' }));
        expect(strip.map(entry => entry.id)).toEqual(REGIONS.map(region => region.id));
        expect(strip[0]).toMatchObject({
            id: 'the-hometown-wilds',
            name: t('dungeon_select.region.the-hometown-wilds.name'),
            open: true,
            picked: false,
            requests: { story: 1, board: 2, taken: 0 },
        });
        expect(strip[1]).toMatchObject({ id: 'the-sealed-coast', open: false, picked: true, requests: null });
        expect(regionStrip(context()).find(entry => entry.picked)?.id).toBe('the-hometown-wilds');
    });

    it('"Has requests" keeps only the picked region\'s places with requests, flat', () => {
        const counts = new Map([[TINY.id, { story: 0, board: 2, taken: 0 }]]);
        const items = freeItems(context({ noticesOnly: true, requestCounts: counts }));
        expect(items.map(entry => [entry.row.kind, entry.depth])).toEqual([['dungeon', 0]]);
        expect(items[0].board).toBe(2);
        expect(freeItems(context({ noticesOnly: true }))).toEqual([]);
        // The filter is within the region: another region's place with requests is not listed.
        expect(freeItems(context({ noticesOnly: true, requestCounts: counts, scopeRegion: 'the-sealed-coast' }, { isRegionArrived: () => true }))).toEqual([]);
        expect(storyItems(context({ noticesOnly: true, requestCounts: counts })).filter(e => e.row.kind === 'dungeon')).toHaveLength(1);
    });

    it('"Has requests" keeps a place whose only request is a story quest, with its own count (both tabs)', () => {
        const counts = requestCounts([], [], [{ mission: { dungeonId: TINY.id } }]);
        const free = freeItems(context({ noticesOnly: true, requestCounts: counts }));
        expect(free.map(entry => [entry.row.kind, entry.depth])).toEqual([['dungeon', 0]]);
        expect(free[0]).toMatchObject({ story: 1, board: 0 });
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

    it('Visit: only for a region that is reached and has a map', () => {
        const mapped = REGIONS.find(region => region.mapSceneKey)!;
        expect(regionVisit(mapped, true)).toEqual({ regionId: mapped.id, sceneKey: mapped.mapSceneKey });
        expect(regionVisit(mapped, false)).toBeNull();
        expect(regionVisit(REGIONS.find(region => !region.mapSceneKey), true)).toBeNull();
        expect(regionVisit(undefined, true)).toBeNull();
    });

    it("a region's detail: a shut one's rumor and why it is shut; an open one's count and tiers, and no fold hint", () => {
        const rows = context().rows;
        const shut = regionDetail(t, regionRow(rows, REGIONS[1], false, false));
        expect(shut.kind).toBe('locked');
        expect(shut.kickers.map(k => k.key)).toEqual(['region', 'locked']);
        expect(shut.lines).toEqual([
            t(`${REGIONS[1].keyBase}.rumour`),
            t('set_out.detail.locked_line', { reason: regionRow(rows, REGIONS[1], false, false).level }),
        ]);
        const open = regionDetail(t, regionRow(rows, REGIONS[0], true, false));
        expect(open.kind).toBe('group');
        expect(open.regionId).toBe(REGIONS[0].id);
        expect(open.lines).toHaveLength(2);
        expect(open.foldHint).toBeFalsy();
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
