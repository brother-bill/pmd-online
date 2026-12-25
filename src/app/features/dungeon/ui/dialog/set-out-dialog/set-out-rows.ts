import { DUNGEON_REGISTRY, getDungeonById } from '../../../../../shared/config/dungeon-registry';
import type { RegionDef } from '../../../../../shared/config/regions/regions.config';
import { REGIONS, dungeonIdsInRegion, getRegion } from '../../../../../shared/config/regions/regions.config';
import {
    STORY_PLACE_IDS,
    STORY_PLACE_NAME_KEYS,
    STORY_PLACE_SCENE_KEYS,
    isStoryPlace,
} from '../../../../../shared/config/regions/story-places';
import type { ActiveGateEvent } from '../../../config/gate-events';
import {
    isRouteStillRequired,
    requiredMet,
    type CampaignRouteAct,
    type RouteActState,
    type StoryLineRoute,
} from '../../../../story/lib/campaigns/campaign-route';
import {
    dungeonRow,
    regionContents,
    specialRows,
    type DungeonRow,
    type GateRow,
    type GateRowContext,
    type GateSpecials,
    type GateTranslate,
} from '../dungeon-select-dialog/gate-rows';
import { storyRunDisplayName } from '../../../../story/config/run-display-name';
import { storyRun, type WaitingStoryRun } from '../../../../story/config/story-runs.config';
import { hasNotices, regionRequestCounts, type PlaceRequestCounts } from './detail/place-requests';
import type { EventFilter, EventKind } from './gate-tabs';

/**
 * The Set Out Exploring list, per rail tab (doc 69 §4 [N]/[O]; tickets G4,
 * G5, G6, R2). The old gate's rows (`gate-rows.ts`) are reused as they are;
 * this adds the row kinds the new rail needs (an act header, a story run),
 * Free Exploration's region strip, and wraps every row in a `SetOutItem`
 * carrying what the new list
 * shows beside it: a kicker word, "required", the story beacon, the story
 * quest and board counts and a note line.
 *
 * Pure, like `gate-rows.ts`: every read of the save comes in through the
 * context, so the tab contents are specified in `set-out-rows.spec.ts`.
 */

/** An act of the story, as a row that folds its dungeons (the Story tab). */
export interface ActRow {
    readonly kind: 'act';
    /** `act:<lineId>:<n>`: unique across story lines, and the fold's key. */
    readonly id: string;
    readonly lineId: string;
    readonly campaignId: string;
    readonly act: number;
    readonly label: string;
    readonly blurb: string;
    readonly band: string;
    readonly state: RouteActState;
    /** The first region the act reaches: the row's icon and the detail's. */
    readonly regionId: string | null;
    readonly expanded: boolean;
    readonly met: number;
    readonly needed: number;
}

/**
 * A story run waiting to be started (R74: the Back Lanes after "Not
 * tonight"), listed under its act on the Story tab. In a party it starts
 * for the whole party, as from the square (doc 68 §3.8).
 */
export interface StoryRunRow {
    readonly kind: 'story-run';
    readonly id: string;
    readonly runId: string;
    /** The act's campaign: the act this run is listed under, whatever its line. */
    readonly campaignId: string;
    readonly act: number;
    readonly label: string;
    /** The run's waiting line. */
    readonly blurb: string;
    readonly floors: number;
}

export type SetOutRow = GateRow | ActRow | StoryRunRow;

/** The kicker over a row's name: the word carries the meaning, the colour only adds. */
export interface RowKicker {
    readonly key: 'event' | 'raid' | 'trials' | 'seeded';
    readonly text: string;
}

export interface SetOutItem {
    /** Unique in its list: the cursor list tracks rows by it. */
    readonly id: string;
    readonly row: SetOutRow;
    readonly kicker: RowKicker | null;
    /** Story tab only: is this place one the act needs? Null elsewhere. */
    readonly required: boolean | null;
    /** Story tab only: the act this place is listed under (its number in its line). Null elsewhere. */
    readonly act: number | null;
    /** Story tab only: that act's campaign id, unique across story lines. Null elsewhere. */
    readonly campaignId: string | null;
    /** A story scene waits here (doc 68 §3.6's lamp). */
    readonly beacon: boolean;
    /** Story quests open here and not yet taken (a request with its own marker). */
    readonly story: number;
    /** Untaken notices on today's board for this place. */
    readonly board: number;
    /** A line under the name in place of the level range (an event's day count). */
    readonly note: string | null;
    /**
     * How far the row sits in: 0 for a group header (an act, a route in
     * Free Exploration) and for Free Exploration's places, 1 for an act's
     * places and a route's, 2 for a route's places under an act. The nesting
     * the owner could not see (playtest 2026-11-03: "it's not apparent that
     * Hometown Wilds is the parent of Tiny Woods"); since the region strip
     * (2026-12-12) the region is the strip's pick, not a header.
     */
    readonly depth: 0 | 1 | 2;
    /** The Events tab's type (its chips filter on it); null elsewhere. */
    readonly eventKind: EventKind | null;
}

export interface SetOutListContext {
    readonly t: GateTranslate;
    readonly rows: GateRowContext;
    /** Every playable story line with its acts (`storyLineRoutes`), in the picker's order. */
    readonly lines: readonly StoryLineRoute[];
    /** The story line picked on the Story tab; the default (`defaultStoryLine`) when unset or unknown. */
    readonly storyLine?: string | null;
    /** Every act's state, keyed by campaign id (`storyActStates`): act numbers repeat across lines. */
    readonly actStates: ReadonlyMap<string, RouteActState>;
    /** Dungeons still holding an unplayed campaign beat. */
    readonly storyDungeons: ReadonlySet<string>;
    /** Story runs whose beat is due (R74), listed under their act; none by default. */
    readonly storyRuns?: readonly WaitingStoryRun[];
    readonly requestCounts: ReadonlyMap<string, PlaceRequestCounts>;
    /** The rail's filter: only places with requests, story quests included (Story and Free Exploration). */
    readonly noticesOnly: boolean;
    readonly events: readonly ActiveGateEvent[];
    readonly specials: GateSpecials;
    /**
     * The region picked on the strip (or the map): Free Exploration lists it
     * alone; the first region when unset. A story place's id (Evensong) is
     * picked on the strip too, and lists nothing.
     */
    readonly scopeRegion?: string | null;
    /** The story places this save has opened (`storyPlaceOpen`); none when unset. */
    readonly openStoryPlaces?: ReadonlySet<string>;
    /** The Events tab's type chip. */
    readonly eventFilter?: EventFilter;
    /** The dungeons the player starred, by id; none when unset. */
    readonly favorites?: ReadonlySet<string>;
}

function item(ctx: SetOutListContext, row: SetOutRow, extra: Partial<SetOutItem> = {}): SetOutItem {
    const dungeonId = row.kind === 'dungeon' ? row.def.id : null;
    const counts = dungeonId !== null ? ctx.requestCounts.get(dungeonId) : undefined;
    return {
        id: row.id,
        row,
        kicker: null,
        required: null,
        act: null,
        campaignId: null,
        beacon: dungeonId !== null && ctx.storyDungeons.has(dungeonId),
        story: counts?.story ?? 0,
        board: counts?.board ?? 0,
        note: null,
        depth: depthOf(row),
        eventKind: null,
        ...extra,
    };
}

/** The default nesting: headers at 0, a route and its parent's places at 1, a route's places at 2. */
function depthOf(row: SetOutRow): 0 | 1 | 2 {
    switch (row.kind) {
        case 'region':
        case 'act':
            return 0;
        case 'story-run':
            return 1;
        case 'dungeon':
            return row.indent === 1 ? 2 : 1;
        case 'route':
            return 1;
        default:
            return 0;
    }
}

function kicker(ctx: SetOutListContext, key: RowKicker['key']): RowKicker {
    const text: Record<RowKicker['key'], string> = {
        event: ctx.t('set_out.kicker.event'),
        raid: ctx.t('set_out.kicker.raid'),
        trials: ctx.t('set_out.kicker.trials'),
        seeded: ctx.t('set_out.kicker.seeded'),
    };
    return { key, text: text[key] };
}

function noticed(ctx: SetOutListContext, row: DungeonRow): boolean {
    return row.unlocked && hasNotices(ctx.requestCounts, row.def.id);
}

// ─── Free Exploration ───

/** The picked region, or the first when none (or an unknown one) is given. */
function pickedRegion(ctx: Pick<SetOutListContext, 'scopeRegion'>): RegionDef | undefined {
    return (ctx.scopeRegion ? getRegion(ctx.scopeRegion) : undefined) ?? REGIONS[0];
}

/**
 * The picked region's places and routes, one level out from where they sat
 * under a region header: its own places at 0, each route a fold at 0 with
 * its places at 1. A shut region lists nothing (its sentence says why). With
 * the filter on, only the places with requests, flat.
 */
export function freeItems(ctx: SetOutListContext): SetOutItem[] {
    if (isStoryPlace(ctx.scopeRegion)) return [];
    const region = pickedRegion(ctx);
    if (!region || !ctx.rows.isRegionArrived(region.id)) return [];
    if (ctx.noticesOnly) {
        return dungeonsIn(ctx, region)
            .filter(row => noticed(ctx, row))
            .map(row => item(ctx, row, { depth: 0 }));
    }
    return regionContents(ctx.rows, region).map(row =>
        item(ctx, row, { depth: row.kind === 'dungeon' && row.indent === 1 ? 1 : 0 }),
    );
}

/** One button of Free Exploration's region strip. */
export interface RegionStripEntry {
    readonly id: string;
    readonly name: string;
    /** Reached: its places list; shut, the button shows a lock and stays pickable. */
    readonly open: boolean;
    readonly picked: boolean;
    /** Requests in its open places (a shut region has none), or null. */
    readonly requests: PlaceRequestCounts | null;
}

/**
 * Every region, in route order, as the strip's buttons, then each story
 * place (Evensong): shut until its gate opens, and holding no places and no
 * requests, only its Visit.
 */
export function regionStrip(
    ctx: Pick<SetOutListContext, 't' | 'rows' | 'requestCounts' | 'scopeRegion' | 'openStoryPlaces'>,
): RegionStripEntry[] {
    const placePicked = isStoryPlace(ctx.scopeRegion) ? ctx.scopeRegion : null;
    const picked = placePicked ?? pickedRegion(ctx)?.id;
    const regions = REGIONS.map(region => {
        const open = ctx.rows.isRegionArrived(region.id);
        return {
            id: region.id,
            name: ctx.t(`${region.keyBase}.name`),
            open,
            picked: region.id === picked,
            requests: open ? regionRequestCounts(ctx.requestCounts, dungeonIdsInRegion(region.id), ctx.rows.isUnlocked) : null,
        };
    });
    const places = STORY_PLACE_IDS.map(id => ({
        id,
        name: ctx.t(STORY_PLACE_NAME_KEYS[id]),
        open: ctx.openStoryPlaces?.has(id) ?? false,
        picked: id === picked,
        requests: null,
    }));
    return [...regions, ...places];
}

/** Visit [region] (doc 68 §5, R2): the region's map, while it is reached and has one; else null. */
export function regionVisit(region: RegionDef | undefined, open: boolean): { regionId: string; sceneKey: string } | null {
    return region?.mapSceneKey && open ? { regionId: region.id, sceneKey: region.mapSceneKey } : null;
}

/** Visit [story place]: its map's scene, once its gate is open; else null (and null for any other id). */
export function storyPlaceVisit(id: string | null | undefined, open: boolean): { regionId: string; sceneKey: string } | null {
    return isStoryPlace(id) && open ? { regionId: id, sceneKey: STORY_PLACE_SCENE_KEYS[id] } : null;
}

/** A region's places, its routes' included, flat (the filter shows no route folds). */
function dungeonsIn(ctx: SetOutListContext, region: RegionDef): DungeonRow[] {
    return regionContents({ ...ctx.rows, isExpanded: () => true }, region)
        .filter((row): row is DungeonRow => row.kind === 'dungeon')
        .map(row => ({ ...row, indent: 0 as const }));
}

// ─── Story ───

const ACT_STATE_KEY: Readonly<Record<RouteActState, string>> = {
    current: 'set_out.story.state.current',
    done: 'set_out.story.state.done',
    locked: 'set_out.story.state.locked',
    soon: 'set_out.story.state.soon',
};

/** "Act 2 · The Toll" (the rail's second line, the act row's label). */
export function actLabel(t: GateTranslate, act: CampaignRouteAct): string {
    return t('set_out.story.act', { n: act.act, name: t(act.nameKey) });
}

/** The fold id of an act: unique across story lines, so each line's folds are its own. */
export function actItemId(act: Pick<CampaignRouteAct, 'lineId' | 'act'>): string {
    return `act:${act.lineId}:${act.act}`;
}

function actState(ctx: Pick<SetOutListContext, 'actStates'>, act: CampaignRouteAct): RouteActState {
    return ctx.actStates.get(act.campaignId) ?? 'locked';
}

export function actRow(ctx: SetOutListContext, act: CampaignRouteAct): ActRow {
    const { t } = ctx;
    const state = actState(ctx, act);
    const met = requiredMet(act, id => ctx.rows.isCleared(id));
    const needed = act.requiredGroups.length;
    const foldable = state === 'current' || state === 'done';
    const id = actItemId(act);
    const blurb =
        state === 'locked'
            ? t('set_out.story.locked_hint', { n: act.act - 1 })
            : state === 'soon'
              ? t('set_out.story.soon_hint')
              : t('set_out.story.progress', { met, needed });
    return {
        kind: 'act',
        id,
        lineId: act.lineId,
        campaignId: act.campaignId,
        act: act.act,
        label: actLabel(t, act),
        blurb,
        band: t(ACT_STATE_KEY[state]),
        state,
        regionId: act.stops[0]?.regionId ?? null,
        expanded: foldable && ctx.rows.isExpanded(id, state === 'current'),
        met,
        needed,
    };
}

/** A waiting story run as its row, or null for an id that is no story run's. */
export function storyRunRow(
    ctx: Pick<SetOutListContext, 't'>,
    run: WaitingStoryRun,
    act: Pick<CampaignRouteAct, 'act' | 'campaignId'>,
): StoryRunRow | null {
    const def = storyRun(run.runId);
    if (!def) return null;
    return {
        kind: 'story-run',
        id: `story-run:${run.runId}`,
        runId: run.runId,
        campaignId: act.campaignId,
        act: act.act,
        label: storyRunDisplayName(run.runId, ctx.t) ?? def.def.displayName,
        blurb: ctx.t(def.waitingKey),
        floors: def.def.floors,
    };
}

/**
 * An item under an act: its id is the act's fold id and the row's, so a
 * place two acts (or two story lines) share is two items, never one id twice.
 */
function actChild(ctx: SetOutListContext, act: CampaignRouteAct, row: SetOutRow, extra: Partial<SetOutItem>): SetOutItem {
    return item(ctx, row, { id: `${actItemId(act)}/${row.id}`, act: act.act, campaignId: act.campaignId, depth: 1, ...extra });
}

/** The waiting story runs an act lists first (R74). */
function storyRunItems(ctx: SetOutListContext, act: CampaignRouteAct): SetOutItem[] {
    const out: SetOutItem[] = [];
    for (const run of ctx.storyRuns ?? []) {
        if (run.campaignId !== act.campaignId) continue;
        const row = storyRunRow(ctx, run, act);
        if (row) out.push(actChild(ctx, act, row, { beacon: true }));
    }
    return out;
}

/** The act of a line in progress: the first `current` one, or null. */
function currentActOf(ctx: Pick<SetOutListContext, 'actStates'>, acts: readonly CampaignRouteAct[]): CampaignRouteAct | null {
    return acts.find(act => actState(ctx, act) === 'current') ?? null;
}

/**
 * Is a story scene waiting in a place the player can enter, in this line?
 * Any open place of its current act holding an unplayed campaign beat
 * counts, and so does a story run of that act left for later (R74).
 */
function lineStoryWaiting(
    ctx: Pick<SetOutListContext, 'actStates' | 'storyDungeons' | 'rows' | 'storyRuns'>,
    acts: readonly CampaignRouteAct[],
): boolean {
    const act = currentActOf(ctx, acts);
    if (!act) return false;
    if ((ctx.storyRuns ?? []).some(run => run.campaignId === act.campaignId && storyRun(run.runId))) return true;
    return act.dungeonIds.some(id => ctx.storyDungeons.has(id) && ctx.rows.isUnlocked(id));
}

type StoryLineContext = Pick<SetOutListContext, 'lines' | 'storyLine' | 'actStates' | 'storyDungeons' | 'rows' | 'storyRuns'>;

/** The line the Story tab opens on: the first whose current act has a scene waiting, else the first. */
export function defaultStoryLine(ctx: StoryLineContext): StoryLineRoute | null {
    return ctx.lines.find(line => lineStoryWaiting(ctx, line.acts)) ?? ctx.lines[0] ?? null;
}

/** The line the Story tab lists: the player's pick while it is playable, else the default. */
export function pickedStoryLine(ctx: StoryLineContext): StoryLineRoute | null {
    return ctx.lines.find(line => line.line.id === ctx.storyLine) ?? defaultStoryLine(ctx);
}

/** The current act of the picked line (the rail's second line), or null when that line has none. */
export function pickedCurrentAct(ctx: StoryLineContext): CampaignRouteAct | null {
    const line = pickedStoryLine(ctx);
    return line ? currentActOf(ctx, line.acts) : null;
}

/** One story line, as the Story tab's heading (one line) or a button of its picker (two or more). */
export interface StoryLineEntry {
    readonly id: string;
    readonly name: string;
    readonly picked: boolean;
    /** "Act 2 of 4": the first act not done; "All 4 acts done" once every one is. */
    readonly progress: string;
}

/** Every playable line, in order, as the Story tab's picker reads them. */
export function storyLineStrip(ctx: StoryLineContext & Pick<SetOutListContext, 't'>): StoryLineEntry[] {
    const picked = pickedStoryLine(ctx)?.line.id;
    return ctx.lines.map(({ line, acts }) => {
        const next = acts.find(act => actState(ctx, act) !== 'done');
        const total = acts.length;
        return {
            id: line.id,
            name: ctx.t(line.nameKey),
            picked: line.id === picked,
            progress: next
                ? ctx.t('set_out.story.line_act', { n: next.act, total })
                : ctx.t('set_out.story.line_done', { total }),
        };
    });
}

/**
 * The picked story line's acts as groups; each act lists its dungeons in
 * route order, required ones marked in words (one side of an either/or reads
 * as a side trip once another side is cleared), with the beacon on any where
 * the story can still move on (`storyDungeons`). A locked act says why and shows nothing under it. The
 * filter keeps only places with notices (and drops an act left empty by it).
 *
 * A story run waiting to be started (R74) comes first under its act, with
 * the beacon, and the filter keeps it: a scene the player put off is the
 * one thing on this tab that must never be out of sight.
 */
export function storyItems(ctx: SetOutListContext): SetOutItem[] {
    const out: SetOutItem[] = [];
    for (const act of pickedStoryLine(ctx)?.acts ?? []) {
        const header = actRow(ctx, act);
        const children: SetOutItem[] = [];
        if (header.expanded || ctx.noticesOnly) {
            children.push(...storyRunItems(ctx, act));
            for (const id of act.dungeonIds) {
                const def = getDungeonById(id);
                if (!def) continue;
                const row = dungeonRow(ctx.rows, def, 1);
                if (ctx.noticesOnly && !noticed(ctx, row)) continue;
                children.push(actChild(ctx, act, row, { required: isRouteStillRequired(act, id, other => ctx.rows.isCleared(other)) }));
            }
        }
        if (ctx.noticesOnly && (children.length === 0 || !(header.state === 'current' || header.state === 'done'))) {
            continue;
        }
        out.push(item(ctx, ctx.noticesOnly ? { ...header, expanded: true } : header));
        if (header.expanded || ctx.noticesOnly) out.push(...children);
    }
    return out;
}

/**
 * Is a story scene waiting in a place the player can enter, in ANY story
 * line? (The gate then opens on Story.)
 */
export function storyWaiting(ctx: Pick<SetOutListContext, 'lines' | 'actStates' | 'storyDungeons' | 'rows' | 'storyRuns'>): boolean {
    return ctx.lines.some(line => lineStoryWaiting(ctx, line.acts));
}

// ─── Events ───

/**
 * The Events tab: the weekly raid, the Pit of 104 Trials, the Daily
 * Descent and the Weekly Trial (once they open), then every event on now as its place's row with an EVENT kicker
 * and its own line. The type chip narrows it to one kind.
 */
export function eventItems(ctx: SetOutListContext): SetOutItem[] {
    const filter = ctx.eventFilter ?? 'all';
    const out: SetOutItem[] = [];
    for (const event of ctx.events) {
        const def = event.def.dungeonId ? getDungeonById(event.def.dungeonId) : undefined;
        if (!def) continue;
        const row = dungeonRow(ctx.rows, def, 0);
        out.push(
            item(ctx, row, {
                id: `event:${event.def.id}`,
                kicker: kicker(ctx, 'event'),
                note: `${ctx.t(event.def.titleKey)} · ${ctx.t(event.blurbKey, event.params)}`,
                depth: 0,
                eventKind: 'event',
            }),
        );
    }
    for (const row of specialRows(ctx.rows, ctx.specials)) {
        const kind: EventKind = row.kind === 'pit' ? 'trials' : row.kind === 'raid' ? 'raid' : 'seeded';
        out.push(item(ctx, row, { kicker: kicker(ctx, kind), eventKind: kind }));
    }
    return filter === 'all' ? out : out.filter(entry => entry.eventKind === filter);
}

/** The kinds the Events tab holds right now (its chips). */
export function eventKindsPresent(ctx: SetOutListContext): ReadonlySet<EventKind> {
    return new Set(eventItems({ ...ctx, eventFilter: 'all' }).map(entry => entry.eventKind as EventKind));
}

// ─── Favorites ───

/**
 * The starred dungeons (owner 2026-12-24), flat and in the registry's order,
 * the easiest first. An id this build does not know lists nothing.
 */
export function favoriteItems(ctx: SetOutListContext): SetOutItem[] {
    return DUNGEON_REGISTRY.filter(def => ctx.favorites?.has(def.id)).map(def =>
        item(ctx, dungeonRow(ctx.rows, def, 0), { depth: 0 }),
    );
}
