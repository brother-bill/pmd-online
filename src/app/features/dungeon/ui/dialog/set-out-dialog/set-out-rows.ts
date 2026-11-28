import { getDungeonById } from '../../../../../shared/config/dungeon-registry';
import type { RegionDef } from '../../../../../shared/config/regions/regions.config';
import { REGIONS } from '../../../../../shared/config/regions/regions.config';
import type { ActiveGateEvent } from '../../../config/gate-events';
import {
    isRouteRequired,
    requiredMet,
    type CampaignRouteAct,
    type RouteActState,
} from '../../../../story/lib/campaigns/campaign-route';
import {
    dungeonRow,
    gateReasonLabel,
    regionContents,
    regionRow,
    specialRows,
    type DungeonRow,
    type GateRow,
    type GateRowContext,
    type GateSpecials,
    type GateTranslate,
} from '../dungeon-select-dialog/gate-rows';
import { storyRunDisplayName } from '../../../../story/config/run-display-name';
import { storyRun, type WaitingStoryRun } from '../../../../story/config/story-runs.config';
import { hasNotices, type PlaceRequestCounts } from './detail/place-requests';
import type { EventFilter, EventKind } from './gate-tabs';

/**
 * The Set Out Exploring list, per rail tab (doc 69 §4 [N]/[O]; tickets G4,
 * G5, G6, R2). The old gate's rows (`gate-rows.ts`) are reused as they are;
 * this adds the two row kinds the new rail needs (an act header, a region to
 * visit) and wraps every row in a `SetOutItem` carrying what the new list
 * shows beside it: a kicker word, "required", the story beacon, the story
 * quest and board counts and a note line.
 *
 * Pure, like `gate-rows.ts`: every read of the save comes in through the
 * context, so the tab contents are specified in `set-out-rows.spec.ts`.
 */

/** An act of the story, as a row that folds its dungeons (the Story tab). */
export interface ActRow {
    readonly kind: 'act';
    readonly id: string;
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

/** A region on the Regions tab (R2): Visit when it has a map, and Enter a dungeon. */
export interface RegionVisitRow {
    readonly kind: 'visit';
    readonly id: string;
    readonly regionId: string;
    readonly label: string;
    readonly blurb: string;
    readonly band: string;
    readonly open: boolean;
    /** The map's scene, only while the region is open AND has one. */
    readonly mapSceneKey: string | null;
    /** Why it is shut, in words ('' when open). */
    readonly lockLabel: string;
}

/**
 * A story run waiting to be started (R74: the Back Lanes after "Not
 * tonight"), listed under its act on the Story tab. Story runs are solo:
 * in a party the row says so and does not launch (`blocked`).
 */
export interface StoryRunRow {
    readonly kind: 'story-run';
    readonly id: string;
    readonly runId: string;
    readonly act: number;
    readonly label: string;
    /** The run's waiting line, or why a party cannot set out on it. */
    readonly blurb: string;
    readonly floors: number;
    /** In a party: shown, never launched. */
    readonly blocked: boolean;
}

export type SetOutRow = GateRow | ActRow | RegionVisitRow | StoryRunRow;

/** The kicker over a row's name: the word carries the meaning, the colour only adds. */
export interface RowKicker {
    readonly key: 'event' | 'raid' | 'trials';
    readonly text: string;
}

export interface SetOutItem {
    /** Unique in its list: the cursor list tracks rows by it. */
    readonly id: string;
    readonly row: SetOutRow;
    readonly kicker: RowKicker | null;
    /** Story tab only: is this place one the act needs? Null elsewhere. */
    readonly required: boolean | null;
    /** Story tab only: the act this place is listed under. Null elsewhere. */
    readonly act: number | null;
    /** A story scene waits here (doc 68 §3.6's lamp). */
    readonly beacon: boolean;
    /** Story quests open here and not yet taken (a request with its own marker). */
    readonly story: number;
    /** Untaken notices on today's board for this place. */
    readonly board: number;
    /** A line under the name in place of the level range (an event's day count). */
    readonly note: string | null;
    /**
     * How far the row sits in: 0 for a group header (a region, an act), 1
     * for its places and its routes, 2 for a route's places. The nesting the
     * owner could not see (playtest 2026-11-03: "it's not apparent that
     * Hometown Wilds is the parent of Tiny Woods").
     */
    readonly depth: 0 | 1 | 2;
    /** The Events tab's type (its chips filter on it); null elsewhere. */
    readonly eventKind: EventKind | null;
}

export interface SetOutListContext {
    readonly t: GateTranslate;
    readonly rows: GateRowContext;
    readonly route: readonly CampaignRouteAct[];
    readonly actStates: ReadonlyMap<number, RouteActState>;
    /** Dungeons still holding an unplayed campaign beat. */
    readonly storyDungeons: ReadonlySet<string>;
    /** Story runs whose beat is due (R74), listed under their act; none by default. */
    readonly storyRuns?: readonly WaitingStoryRun[];
    /** In a party: story runs are solo, so their rows do not launch. */
    readonly inParty?: boolean;
    readonly requestCounts: ReadonlyMap<string, PlaceRequestCounts>;
    /** The rail's filter: only places with requests, story quests included (Story and Free Exploration). */
    readonly noticesOnly: boolean;
    readonly events: readonly ActiveGateEvent[];
    readonly specials: GateSpecials;
    /** The regions the Regions tab lists; the config's by default. */
    readonly regions?: readonly RegionDef[];
    /** The map's chosen region: Free Exploration lists only that region. */
    readonly scopeRegion?: string | null;
    /** The Events tab's type chip. */
    readonly eventFilter?: EventFilter;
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
    };
    return { key, text: text[key] };
}

function noticed(ctx: SetOutListContext, row: DungeonRow): boolean {
    return row.unlocked && hasNotices(ctx.requestCounts, row.def.id);
}

// ─── Free Exploration ───

/**
 * Every region as a group: its header, then (while it is open) its places
 * and routes nested beneath it. With the filter on, each region that has a
 * place with requests, then only those places. With a map scope, only that
 * region, opened.
 */
export function freeItems(ctx: SetOutListContext): SetOutItem[] {
    const regions = ctx.scopeRegion ? REGIONS.filter(region => region.id === ctx.scopeRegion) : REGIONS;
    const out: SetOutItem[] = [];
    for (const region of regions) {
        const open = ctx.rows.isRegionArrived(region.id);
        if (ctx.noticesOnly) {
            const matches = dungeonsIn(ctx, region).filter(row => noticed(ctx, row));
            if (matches.length === 0) continue;
            out.push(item(ctx, regionRow(ctx.rows, region, open, true)));
            out.push(...matches.map(row => item(ctx, row)));
            continue;
        }
        const expanded = ctx.scopeRegion ? true : ctx.rows.isExpanded(region.id, open);
        out.push(item(ctx, regionRow(ctx.rows, region, open, expanded)));
        if (expanded) out.push(...regionContents(ctx.rows, region).map(row => item(ctx, row)));
    }
    return out;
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

export function actRow(ctx: SetOutListContext, act: CampaignRouteAct): ActRow {
    const { t } = ctx;
    const state = ctx.actStates.get(act.act) ?? 'locked';
    const met = requiredMet(act, id => ctx.rows.isCleared(id));
    const needed = act.requiredGroups.length;
    const foldable = state === 'current' || state === 'done';
    const id = `act:${act.act}`;
    const blurb =
        state === 'locked'
            ? t('set_out.story.locked_hint', { n: act.act - 1 })
            : state === 'soon'
              ? t('set_out.story.soon_hint')
              : t('set_out.story.progress', { met, needed });
    return {
        kind: 'act',
        id,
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
export function storyRunRow(ctx: Pick<SetOutListContext, 't' | 'inParty'>, run: WaitingStoryRun, act: number): StoryRunRow | null {
    const def = storyRun(run.runId);
    if (!def) return null;
    const blocked = ctx.inParty === true;
    return {
        kind: 'story-run',
        id: `story-run:${run.runId}`,
        runId: run.runId,
        act,
        label: storyRunDisplayName(run.runId, ctx.t) ?? def.def.displayName,
        blurb: ctx.t(blocked ? 'set_out.story_run.party' : def.waitingKey),
        floors: def.def.floors,
        blocked,
    };
}

/** The waiting story runs an act lists first (R74). */
function storyRunItems(ctx: SetOutListContext, act: CampaignRouteAct): SetOutItem[] {
    const out: SetOutItem[] = [];
    for (const run of ctx.storyRuns ?? []) {
        if (run.campaignId !== act.campaignId) continue;
        const row = storyRunRow(ctx, run, act.act);
        if (row) out.push(item(ctx, row, { act: act.act, beacon: true, depth: 1 }));
    }
    return out;
}

/**
 * The approved acts as groups; each act lists its dungeons in route order,
 * required ones marked in words, with the beacon on any holding an unplayed
 * scene. A locked act says why and shows nothing under it. The filter keeps
 * only places with notices (and drops an act left empty by it).
 *
 * A story run waiting to be started (R74) comes first under its act, with
 * the beacon, and the filter keeps it: a scene the player put off is the
 * one thing on this tab that must never be out of sight.
 */
export function storyItems(ctx: SetOutListContext): SetOutItem[] {
    const out: SetOutItem[] = [];
    for (const act of ctx.route) {
        const header = actRow(ctx, act);
        const children: SetOutItem[] = [];
        if (header.expanded || ctx.noticesOnly) {
            children.push(...storyRunItems(ctx, act));
            for (const id of act.dungeonIds) {
                const def = getDungeonById(id);
                if (!def) continue;
                const row = dungeonRow(ctx.rows, def, 1);
                if (ctx.noticesOnly && !noticed(ctx, row)) continue;
                children.push(item(ctx, row, { required: isRouteRequired(act, id), act: act.act, depth: 1 }));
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
 * Is a story scene waiting in a place the player can enter? (The gate then
 * opens on Story.) Any open place of the current act holding an unplayed
 * campaign beat counts, and so does a story run of that act left for later
 * (R74).
 */
export function storyWaiting(
    ctx: Pick<SetOutListContext, 'route' | 'actStates' | 'storyDungeons' | 'rows' | 'storyRuns'>,
): boolean {
    const act = ctx.route.find(entry => ctx.actStates.get(entry.act) === 'current');
    if (!act) return false;
    if ((ctx.storyRuns ?? []).some(run => run.campaignId === act.campaignId && storyRun(run.runId))) return true;
    return act.dungeonIds.some(id => ctx.storyDungeons.has(id) && ctx.rows.isUnlocked(id));
}

// ─── Events ───

/**
 * The Events tab: the weekly raid and the Pit of 104 Trials (once they
 * open), then every event on now as its place's row with an EVENT kicker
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
                note: `${ctx.t(event.def.titleKey)} · ${ctx.t(event.def.blurbKey, event.params)}`,
                depth: 0,
                eventKind: 'event',
            }),
        );
    }
    for (const row of specialRows(ctx.rows, ctx.specials)) {
        const kind: EventKind = row.kind === 'pit' ? 'trials' : 'raid';
        out.push(item(ctx, row, { kicker: kicker(ctx, kind), eventKind: kind }));
    }
    return filter === 'all' ? out : out.filter(entry => entry.eventKind === filter);
}

/** The kinds the Events tab holds right now (its chips). */
export function eventKindsPresent(ctx: SetOutListContext): ReadonlySet<EventKind> {
    return new Set(eventItems({ ...ctx, eventFilter: 'all' }).map(entry => entry.eventKind as EventKind));
}

// ─── Regions (R2) ───

/** Does any region have a map yet? The Regions tab exists only then. */
export function regionsHaveMaps(regions: readonly RegionDef[] = REGIONS): boolean {
    return regions.some(region => !!region.mapSceneKey);
}

export function regionVisitRow(ctx: SetOutListContext, region: RegionDef): RegionVisitRow {
    const { t } = ctx;
    const open = ctx.rows.isRegionArrived(region.id);
    return {
        kind: 'visit',
        id: `visit:${region.id}`,
        regionId: region.id,
        label: t(`${region.keyBase}.name`),
        blurb: open ? t('set_out.regions.blurb_open') : t(`${region.keyBase}.rumour`),
        band: open
            ? region.mapSceneKey
                ? t('set_out.regions.band_map')
                : t('set_out.regions.band_no_map')
            : t('dungeon_select.region_band_shut'),
        open,
        mapSceneKey: open && region.mapSceneKey ? region.mapSceneKey : null,
        lockLabel: open ? '' : gateReasonLabel(t, ctx.rows.whyRegionLocked(region.id)),
    };
}

/** Every region, each with its actions decided by `regionVisitRow`. */
export function regionItems(ctx: SetOutListContext): SetOutItem[] {
    return (ctx.regions ?? REGIONS).map(region => item(ctx, regionVisitRow(ctx, region), { depth: 0 }));
}
