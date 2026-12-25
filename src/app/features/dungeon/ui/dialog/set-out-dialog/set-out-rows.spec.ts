import { afterEach, describe, expect, it } from 'vitest';
import { enInstant } from '../../../../../../testing/en-pack';
import { DUNGEON_REGISTRY } from '../../../../../shared/config/dungeon-registry';
import { GATE_EVENTS } from '../../../config/gate-events';
import { REGIONS, placementFor } from '../../../../../shared/config/regions/regions.config';
import { EVENSONG_PLACE_ID, STORY_PLACE_IDS } from '../../../../../shared/config/regions/story-places';
import { Scenes } from '../../../../../shared/enums/scenes';
import { CAMPAIGN_ROUTE, storyActStates, storyLineRoutes } from '../../../../story/lib/campaigns/campaign-route';
import { defineCampaign } from '../../../../story/lib/campaign';
import { clearStoryCampaigns, registerStoryCampaign } from '../../../../story/lib/campaign-registry';
import { installBuiltInStoryCampaigns } from '../../../../story/lib/campaigns';
import { clearStoryLines, MAIN_STORY_LINE_ID, registerStoryLine } from '../../../../story/lib/story-lines';
import type { GateRowContext } from '../dungeon-select-dialog/gate-rows';
import { requestCounts } from './detail/place-requests';
import { actDetail, regionDetail, storyRunDetail } from './detail/route-detail';
import { regionRow } from '../dungeon-select-dialog/gate-rows';
import { RASCAL_CHASE_ID, SKYREACH_BELL_ID, STORY_RUNS } from '../../../../story/config/story-runs.config';
import type { RouteActState } from '../../../../story/lib/campaigns/campaign-route';
import {
    actItemId,
    actRow,
    defaultStoryLine,
    eventItems,
    eventKindsPresent,
    favoriteItems,
    freeItems,
    regionStrip,
    regionVisit,
    pickedCurrentAct,
    storyItems,
    storyLineStrip,
    storyPlaceVisit,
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
        lines: storyLineRoutes({ preview: false }),
        actStates: storyActStates(CAMPAIGN_ROUTE, () => false),
        storyDungeons: new Set(),
        requestCounts: new Map(),
        noticesOnly: false,
        events: [],
        specials: { pit: true, raid: { name: 'Kyogre Raid', claimed: false } },
        ...overrides,
    };
}

describe('favorites (owner 2026-12-24)', () => {
    it('nothing starred lists nothing', () => {
        expect(favoriteItems(context())).toEqual([]);
        expect(favoriteItems(context({ favorites: new Set() }))).toEqual([]);
    });

    it('the starred places of every region, flat, in the registry’s order whatever order they were starred in', () => {
        const far = DUNGEON_REGISTRY.find(def => placementFor(def.id)?.regionId !== placementFor(TINY.id)?.regionId)!;
        const items = favoriteItems(context({ favorites: new Set([far.id, TINY.id, 'moon-cellar']) }));
        expect(items.map(entry => entry.id)).toEqual([TINY.id, far.id]);
        expect(items.every(entry => entry.depth === 0 && entry.required === null)).toBe(true);
    });

    it('the region picked on the strip and "Has requests" leave it alone', () => {
        const ctx = context({ favorites: new Set([TINY.id]), scopeRegion: REGIONS[1].id, noticesOnly: true });
        expect(favoriteItems(ctx).map(entry => entry.id)).toEqual([TINY.id]);
    });
});

describe('set out rows', () => {
    it('Story: four acts; the current one is open with its places, required ones marked', () => {
        const items = storyItems(context());
        const acts = items.filter(entry => entry.row.kind === 'act');
        expect(acts).toHaveLength(4);
        const act1 = acts[0].row as ActRow;
        expect(act1.state).toBe('current');
        expect(act1.expanded).toBe(true);
        expect(act1.band).toBe(t('set_out.story.state.current'));
        expect(act1.blurb).toBe(t('set_out.story.progress', { met: 0, needed: 7 }));
        const places = items.filter(entry => entry.row.kind === 'dungeon');
        expect(places).toHaveLength(10);
        expect(places.filter(entry => entry.required)).toHaveLength(7);
        expect(places.every(entry => entry.act === 1 && entry.campaignId === 'act1')).toBe(true);
        // Keyed by line: the act's fold, and each place under it.
        expect(acts.map(entry => entry.id)).toEqual(['act:main:1', 'act:main:2', 'act:main:3', 'act:main:4']);
        expect(places[0].id).toBe(`act:main:1/${places[0].row.id}`);
        // Deep Dark Crater (the Growlithe quest's place, doc 05 §3) is one of
        // Act 1's three side trips, so its row reads "Side trip", never a word
        // that seems to grade the quest taken there (owner 2026-11-10).
        const sideTrips = places.filter(entry => entry.required === false).map(entry => entry.row.id);
        expect(sideTrips).toEqual(['lightning-field', 'deep-dark-crater', 'northwind-field']);
        // A locked act says why and folds nothing.
        const act2 = acts[1].row as ActRow;
        if (act2.state === 'locked') {
            expect(act2.expanded).toBe(false);
            expect(act2.blurb).toBe(t('set_out.story.locked_hint', { n: 1 }));
        }
    });

    it('Story, Act 3: a dragon door reads as a side trip once the other is cleared, and the beacon follows storyDungeons', () => {
        const played = new Set(['act1.complete', 'act2.complete']);
        const act3Places = (cleared: readonly string[], storyDungeons: ReadonlySet<string>) =>
            storyItems(
                context(
                    { actStates: storyActStates(CAMPAIGN_ROUTE, beat => played.has(beat)), storyDungeons },
                    { isCleared: id => cleared.includes(id) },
                ),
            ).filter(entry => entry.row.kind === 'dungeon' && entry.act === 3);
        const byId = (places: ReturnType<typeof act3Places>, id: string) => places.find(entry => entry.row.id === id)!;

        // Neither door cleared, both still hold story: both required, both lit.
        const before = act3Places([], new Set(['wyvern-hill', 'far-amp-plains']));
        expect(byId(before, 'wyvern-hill')).toMatchObject({ required: true, beacon: true });
        expect(byId(before, 'far-amp-plains')).toMatchObject({ required: true, beacon: true });

        // Wyvern Hill cleared (Reshiram played, so the director lights neither door).
        const after = act3Places(['wyvern-hill'], new Set());
        expect(byId(after, 'wyvern-hill')).toMatchObject({ required: true, beacon: false });
        expect(byId(after, 'far-amp-plains')).toMatchObject({ required: false, beacon: false });

        // The mirror.
        const mirror = act3Places(['far-amp-plains'], new Set());
        expect(byId(mirror, 'wyvern-hill').required).toBe(false);
        expect(byId(mirror, 'far-amp-plains').required).toBe(true);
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
        expect(strip.map(entry => entry.id)).toEqual([...REGIONS.map(region => region.id), ...STORY_PLACE_IDS]);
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

    describe('a story place on the strip (Evensong, #6491)', () => {
        it('comes after every region, shut and request-free until its gate opens', () => {
            const shut = regionStrip(context()).find(entry => entry.id === EVENSONG_PLACE_ID)!;
            expect(shut).toEqual({
                id: EVENSONG_PLACE_ID,
                name: t('story.region.evensong.name'),
                open: false,
                picked: false,
                requests: null,
            });
            const open = regionStrip(context({ openStoryPlaces: new Set([EVENSONG_PLACE_ID]) })).find(entry => entry.id === EVENSONG_PLACE_ID)!;
            expect(open.open).toBe(true);
        });

        it('picked, it alone is pressed and Free Exploration lists nothing', () => {
            const ctx = context({ scopeRegion: EVENSONG_PLACE_ID, openStoryPlaces: new Set([EVENSONG_PLACE_ID]) }, { isRegionArrived: () => true });
            expect(regionStrip(ctx).filter(entry => entry.picked).map(entry => entry.id)).toEqual([EVENSONG_PLACE_ID]);
            expect(freeItems(ctx)).toEqual([]);
            expect(freeItems({ ...ctx, noticesOnly: true })).toEqual([]);
        });

        it('visits EvensongScene only once open, and never for a region or an unknown id', () => {
            expect(storyPlaceVisit(EVENSONG_PLACE_ID, true)).toEqual({ regionId: EVENSONG_PLACE_ID, sceneKey: Scenes.RegionEvensong });
            expect(storyPlaceVisit(EVENSONG_PLACE_ID, false)).toBeNull();
            expect(storyPlaceVisit('the-sealed-coast', true)).toBeNull();
            expect(storyPlaceVisit(null, true)).toBeNull();
        });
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
        const act2Now = new Map<string, RouteActState>([
            ['act1', 'done'],
            ['act2', 'current'],
            ['act3', 'locked'],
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
                campaignId: 'act2',
                act: 2,
                label: 'The Back Lanes',
                blurb: t(STORY_RUNS[RASCAL_CHASE_ID].waitingKey),
                floors: 3,
            });
            expect(first).toMatchObject({ id: `act:main:2/story-run:${RASCAL_CHASE_ID}`, beacon: true, act: 2, campaignId: 'act2', depth: 1 });
            expect(t(STORY_RUNS[RASCAL_CHASE_ID].waitingKey)).toBe("Team Rascal's trail is still warm.");
            // Only once, and under no other act.
            expect(items.filter(entry => entry.row.kind === 'story-run')).toHaveLength(1);
        });

        it('a run of a later act is listed under that act, never under the current one', () => {
            const states = new Map<string, RouteActState>([
                ['act1', 'done'],
                ['act2', 'done'],
                ['act3', 'current'],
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

        it('makes Story the default tab, as a waiting place does', () => {
            expect(storyWaiting(context({ actStates: act2Now, storyRuns: [chase] }))).toBe(true);
            expect(storyWaiting(context({ actStates: act2Now }))).toBe(false);
            // An id that is no story run's lists nothing and waits for nothing.
            const ghost = { runId: 'no-such-run', campaignId: 'act2' };
            expect(storyWaiting(context({ actStates: act2Now, storyRuns: [ghost] }))).toBe(false);
            expect(storyItems(context({ actStates: act2Now, storyRuns: [ghost] })).some(e => e.row.kind === 'story-run')).toBe(false);
        });

        it('its detail: the waiting line, the floors and that it takes no rescue requests, under its act', () => {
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
        });
    });
    describe('the story lines (#6365 item 4)', () => {
        /**
         * A second line, registered for these tests only: the story registries
         * are module singletons shared across spec files (app CLAUDE.md), so
         * every test puts back exactly the built-in lines and campaigns.
         */
        // Names borrowed from real keys: the en pack's stand-in throws on a missing one.
        const SIDE = { id: 'fixture-side', nameKey: 'story.campaign.square.name', order: 5 };
        const SIDE_ACT_NAMES = ['story.campaign.act4.name', 'story.campaign.act4-epilogue.name'];
        function registerSideLine(): void {
            registerStoryLine(SIDE);
            for (const act of [1, 2]) {
                registerStoryCampaign(
                    defineCampaign({
                        id: `fixture-side-act${act}`,
                        order: 200 + act,
                        nameKey: SIDE_ACT_NAMES[act - 1],
                        line: { id: SIDE.id, act },
                        movements: [
                            {
                                id: `fixture-side-act${act}.m1`,
                                title: 'Fixture',
                                opens: { kind: 'beat', beat: 'act1.complete' },
                                done: { kind: 'beat', beat: `fixture-side-act${act}.done` },
                                // Tiny Woods is Act 1 of the main line too: one place, two lines.
                                requiredDungeons: ['tiny-woods'],
                                optionalDungeons: [],
                                beats: [`fixture-side-act${act}.beat`],
                            },
                        ],
                        beats: [{ id: `fixture-side-act${act}.beat`, home: { kind: 'hub' } }],
                        ...(act === 2 ? { gate: { kind: 'beat' as const, beat: 'fixture-side-act1.complete' } } : {}),
                    }),
                );
            }
        }
        afterEach(() => {
            clearStoryLines();
            clearStoryCampaigns();
            installBuiltInStoryCampaigns();
        });

        /** Both lines: the main line's Act 1 done and Act 2 under way, the side line's Act 1 under way. */
        function twoLines(overrides: Partial<SetOutListContext> = {}): SetOutListContext {
            registerSideLine();
            const lines = storyLineRoutes({ preview: false });
            const acts = lines.flatMap(line => line.acts);
            const played = new Set(['act1.complete']);
            return context({ lines, actStates: storyActStates(acts, beat => played.has(beat)), ...overrides });
        }

        it('one line: the strip is that line alone, picked, with its act as "Act N of M"', () => {
            const strip = storyLineStrip(context());
            expect(strip).toEqual([
                {
                    id: MAIN_STORY_LINE_ID,
                    name: t('story.line.main.name'),
                    picked: true,
                    progress: t('set_out.story.line_act', { n: 1, total: 4 }),
                },
            ]);
            expect(pickedCurrentAct(context())?.campaignId).toBe('act1');
            const done = context({ actStates: storyActStates(CAMPAIGN_ROUTE, () => true) });
            expect(storyLineStrip(done)[0].progress).toBe(t('set_out.story.line_done', { total: 4 }));
            expect(pickedCurrentAct(done)).toBeNull();
        });

        it('two lines: each listed in order, the first picked by default, the pick lists only its own acts', () => {
            const ctx = twoLines();
            expect(storyLineStrip(ctx).map(entry => [entry.id, entry.picked])).toEqual([
                [MAIN_STORY_LINE_ID, true],
                [SIDE.id, false],
            ]);
            const side = storyItems({ ...ctx, storyLine: SIDE.id });
            expect(side.filter(entry => entry.row.kind === 'act').map(entry => entry.id)).toEqual([
                `act:${SIDE.id}:1`,
                `act:${SIDE.id}:2`,
            ]);
            expect(storyLineStrip({ ...ctx, storyLine: SIDE.id }).map(entry => entry.picked)).toEqual([false, true]);
            // The rail names the picked line's act; an unknown pick falls back to the default.
            expect(pickedCurrentAct({ ...ctx, storyLine: SIDE.id })?.campaignId).toBe('fixture-side-act1');
            expect(storyItems({ ...ctx, storyLine: 'no-such-line' })[0].id).toBe('act:main:1');
        });

        it('the default is the line whose current act has a scene waiting, and Story is the default tab for any line', () => {
            const quiet = twoLines();
            expect(defaultStoryLine(quiet)?.line.id).toBe(MAIN_STORY_LINE_ID);
            expect(storyWaiting(quiet)).toBe(false);
            // A side-line scene waiting (and the main line's act done, so only the side line waits).
            const states = new Map(quiet.actStates);
            states.set('act1', 'done');
            states.set('act2', 'locked');
            const waiting = {
                ...quiet,
                actStates: states,
                storyRuns: [],
                storyDungeons: new Set(['tiny-woods']),
            };
            expect(defaultStoryLine(waiting)?.line.id).toBe(SIDE.id);
            expect(storyItems(waiting)[0].id).toBe(`act:${SIDE.id}:1`);
            expect(storyWaiting(waiting)).toBe(true);
        });

        it('ids are unique across lines: folds, places and their fold state are per line', () => {
            const ctx = twoLines({ rows: { ...context().rows, isExpanded: () => true } });
            const all = ctx.lines.flatMap(line => storyItems({ ...ctx, storyLine: line.line.id }));
            const ids = all.map(entry => entry.id);
            expect(new Set(ids).size).toBe(ids.length);
            // Tiny Woods is listed under both lines' Act 1, as two items.
            expect(ids).toContain('act:main:1/tiny-woods');
            expect(ids).toContain(`act:${SIDE.id}:1/tiny-woods`);
            expect(actItemId({ lineId: SIDE.id, act: 1 })).toBe(`act:${SIDE.id}:1`);
            // Folding one line's Act 1 leaves the other's open.
            const folded = { ...ctx, rows: { ...ctx.rows, isExpanded: (id: string, open: boolean) => (id === 'act:main:1' ? false : open) } };
            expect((storyItems(folded)[0].row as ActRow).expanded).toBe(false);
            expect((storyItems({ ...folded, storyLine: SIDE.id })[0].row as ActRow).expanded).toBe(true);
        });
    });
});
