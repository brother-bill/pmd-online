/**
 * `CAMPAIGN_ROUTE` (doc 69 §9, D2): the story's road through the regions, act
 * by act, DERIVED from the campaign modules so the gate's Story tab, its
 * Featured "continue the story" row and the world map's story layer can
 * never disagree with the story about which dungeons an act needs.
 *
 * Acts 1 to 4, each approved by the owner (docs 15, 68, 70; Act 4, doc 71,
 * on 2026-11-03). Doc 69 §12 risk 10 still holds for what comes next: no
 * act's route is written here before the owner approves it, and a spec holds
 * this file to exactly these four acts. An epilogue is not an act of the
 * route (`act4-epilogue` has no dungeons).
 *
 * Where each act's dungeons come from:
 * - **Act 1** has no movements. Its place is dungeons 1 to 10 (doc 15's
 *   title, doc 68 §1's "7 / 10"); the required seven are the dungeons its
 *   beats are homed in or gated on (`act1.campaign.ts`), plus the two whose
 *   story scene is a boss-encounter row rather than a beat (Frosty Forest's
 *   Articuno, A1-10; Buried Relic's Mew, A1-7b; doc 15's scene index).
 * - **Acts 2, 3 and 4** declare `movements` with `requiredDungeons` and
 *   `optionalDungeons`, in story order; the route takes them in that order.
 * - When a campaign declares `completionRequires` (Act 3: "Wyvern Hill OR
 *   Far Amp Plains"; Act 4: its six clears), its required GROUPS are read
 *   from that gate, so a choice of two counts as one requirement met by
 *   either.
 *
 * Pure and dependency-light: campaign modules, the registry and the region
 * placements. No Angular.
 */
import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import { placementFor } from '../../../../shared/config/regions/regions.config';
import type { Gate } from '../../../../shared/lib/progression-gate/gate';
import type { StoryCampaign } from '../campaign';
import { storyCampaigns } from '../campaign-registry';
import type { StoryLine } from '../story-lines';
import { MAIN_STORY_LINE_ID, playableStoryLines } from '../story-lines';
import { ACT1_CAMPAIGN } from './act1.campaign';
import { ACT2_CAMPAIGN } from './act2.campaign';
import { ACT3_CAMPAIGN } from './act3.campaign';
import { ACT4_CAMPAIGN } from './act4.campaign';

/** One region the act passes through, with its dungeons in route order. */
export interface CampaignRouteStop {
    readonly act: number;
    readonly regionId: string;
    readonly dungeonIds: readonly string[];
    /** The subset of `dungeonIds` the act needs (a member of any required group). */
    readonly required: readonly string[];
}

export interface CampaignRouteAct {
    /** The story line the act belongs to (`StoryCampaign.line`). */
    readonly lineId: string;
    readonly act: number;
    readonly campaignId: string;
    /** `story.campaign.<id>.name` ("The Toll"). */
    readonly nameKey: string;
    /** The beat that opens the act, or null for the first. */
    readonly opensAfter: string | null;
    /** The beat stamped when the act is done. */
    readonly completionBeat: string;
    /** False while the campaign is still being built (`StoryCampaign.released`). */
    readonly released: boolean;
    /** Every dungeon the act reads, in route order. */
    readonly dungeonIds: readonly string[];
    /**
     * What the act needs cleared: each group is met by clearing ANY of its
     * dungeons (a group of one is a plain requirement).
     */
    readonly requiredGroups: readonly (readonly string[])[];
    /** The regions in the order the act first reaches them. */
    readonly stops: readonly CampaignRouteStop[];
}

/** Act 1's two boss-encounter story scenes (doc 15 A1-7b, A1-10): no beat names their dungeon. */
const ACT1_SCENE_DUNGEONS = ['frosty-forest', 'buried-relic'] as const;

/** Act 1's place: dungeons 1 to 10 (doc 15). */
const ACT1_LAST_INDEX = 10;

/** Dungeon ids a campaign's beats are homed in or gated on, in beat order. */
export function beatDungeons(campaign: StoryCampaign): string[] {
    const out: string[] = [];
    const add = (id: string | undefined): void => {
        if (id && !out.includes(id)) out.push(id);
    };
    const walk = (gate: Gate | undefined): void => {
        if (!gate) return;
        if (gate.kind === 'cleared') add(gate.dungeonId);
        else if (gate.kind === 'all' || gate.kind === 'any') gate.of.forEach(walk);
    };
    for (const beat of campaign.beats) {
        walk(beat.requires);
        if (beat.home.kind === 'boss' || beat.home.kind === 'floor') add(beat.home.dungeonId);
    }
    return out;
}

/**
 * The required groups a `completionRequires` gate names: each `cleared` is
 * a group of one, each `any` of `cleared`s one group. Anything else in the
 * gate (beats, ranks) is not a dungeon and is skipped.
 */
export function requiredGroupsOf(gate: Gate): string[][] {
    const groups: string[][] = [];
    const walk = (part: Gate): void => {
        if (part.kind === 'cleared') groups.push([part.dungeonId]);
        else if (part.kind === 'all') part.of.forEach(walk);
        else if (part.kind === 'any') {
            const ids = part.of.flatMap(option => (option.kind === 'cleared' ? [option.dungeonId] : []));
            if (ids.length > 0) groups.push(ids);
        }
    };
    walk(gate);
    return groups;
}

/** Group dungeons by region, in the order the route first reaches each region. */
export function routeStops(act: number, dungeonIds: readonly string[], required: ReadonlySet<string>): CampaignRouteStop[] {
    const stops: { regionId: string; dungeonIds: string[]; required: string[] }[] = [];
    for (const id of dungeonIds) {
        const regionId = placementFor(id)?.regionId;
        if (!regionId) continue;
        let stop = stops.find(entry => entry.regionId === regionId);
        if (!stop) {
            stop = { regionId, dungeonIds: [], required: [] };
            stops.push(stop);
        }
        stop.dungeonIds.push(id);
        if (required.has(id)) stop.required.push(id);
    }
    return stops.map(stop => ({ act, ...stop }));
}

function beatGate(gate: Gate | undefined): string | null {
    return gate?.kind === 'beat' ? gate.beat : null;
}

/** One act's route from its campaign (exported for the spec's fixtures). */
export function routeForCampaign(
    act: number,
    campaign: StoryCampaign,
    dungeonIds: readonly string[],
    requiredGroups: readonly (readonly string[])[],
): CampaignRouteAct {
    const required = new Set(requiredGroups.flat());
    return {
        // Every act routed in the game is tagged; an untagged fixture reads as the main line's.
        lineId: campaign.line?.id ?? MAIN_STORY_LINE_ID,
        act,
        campaignId: campaign.id,
        nameKey: campaign.nameKey,
        opensAfter: beatGate(campaign.gate),
        completionBeat: campaign.completionBeat ?? `${campaign.id}.complete`,
        released: campaign.released !== false,
        dungeonIds,
        requiredGroups,
        stops: routeStops(act, dungeonIds, required),
    };
}

function act1Route(): CampaignRouteAct {
    const dungeonIds = DUNGEON_REGISTRY.filter(def => def.index <= ACT1_LAST_INDEX).map(def => def.id);
    const named = new Set([...beatDungeons(ACT1_CAMPAIGN), ...ACT1_SCENE_DUNGEONS]);
    const required = dungeonIds.filter(id => named.has(id)).map(id => [id]);
    return routeForCampaign(1, ACT1_CAMPAIGN, dungeonIds, required);
}

/** An act with movements: their dungeons in order; required from the gate when declared. */
export function movementRoute(act: number, campaign: StoryCampaign): CampaignRouteAct {
    const dungeonIds: string[] = [];
    for (const movement of campaign.movements ?? []) {
        for (const id of [...movement.requiredDungeons, ...movement.optionalDungeons]) {
            if (!dungeonIds.includes(id)) dungeonIds.push(id);
        }
    }
    const groups = campaign.completionRequires
        ? requiredGroupsOf(campaign.completionRequires)
        : (campaign.movements ?? []).flatMap(movement => movement.requiredDungeons.map(id => [id]));
    // A group may name a dungeon no movement lists; the route still reads it.
    for (const id of groups.flat()) if (!dungeonIds.includes(id)) dungeonIds.push(id);
    return routeForCampaign(act, campaign, dungeonIds, groups);
}

/** The approved acts, in order. */
export const CAMPAIGN_ROUTE: readonly CampaignRouteAct[] = [
    act1Route(),
    movementRoute(2, ACT2_CAMPAIGN),
    movementRoute(3, ACT3_CAMPAIGN),
    movementRoute(4, ACT4_CAMPAIGN),
];

/** A story line and its acts' routes, in act order. */
export interface StoryLineRoute {
    readonly line: StoryLine;
    readonly acts: readonly CampaignRouteAct[];
}

/**
 * Every playable story line (`playableStoryLines`) with its acts' routes:
 * the contract the Set Out Story picker (#6365) reads.
 *
 * The main line's acts ARE `CAMPAIGN_ROUTE` (the same objects, so Act 1's
 * hand-built route stays). Any other line's acts are `movementRoute` over
 * every campaign registered on it, released or not (an unreleased act is
 * `released: false`, which `routeActStates` reads as 'soon'), in act order.
 */
export function storyLineRoutes(opts: { preview: boolean }): readonly StoryLineRoute[] {
    return playableStoryLines(opts).map(line => {
        if (line.id === MAIN_STORY_LINE_ID) return { line, acts: CAMPAIGN_ROUTE };
        const acts = storyCampaigns()
            .flatMap(campaign => (campaign.line?.id === line.id ? [{ act: campaign.line.act, campaign }] : []))
            .sort((a, b) => a.act - b.act)
            .map(({ act, campaign }) => movementRoute(act, campaign));
        return { line, acts };
    });
}

/** The act whose route holds this dungeon (the first, should two ever share one), or undefined. */
export function routeActOf(dungeonId: string): CampaignRouteAct | undefined {
    return CAMPAIGN_ROUTE.find(act => act.dungeonIds.includes(dungeonId));
}

/** Is this dungeon a requirement (or one side of a required choice) of its act? */
export function isRouteRequired(act: CampaignRouteAct, dungeonId: string): boolean {
    return act.requiredGroups.some(group => group.includes(dungeonId));
}

/**
 * Is this dungeon still something its act needs, given what is cleared? A
 * sole requirement always is. One side of an either/or group (Act 3's
 * Wyvern Hill or Far Amp Plains, where the first dragon door taken is the
 * story's) stops being one once ANOTHER side of that group is cleared: the
 * act can then finish without it, and the gate calls it a side trip
 * (player report 2026-12-19). Both sides cleared: neither is needed alone.
 */
export function isRouteStillRequired(
    act: CampaignRouteAct,
    dungeonId: string,
    isCleared: (id: string) => boolean,
): boolean {
    return act.requiredGroups.some(
        group => group.includes(dungeonId) && !group.some(other => other !== dungeonId && isCleared(other)),
    );
}

/** How many of the act's requirements are met: each group counts once. */
export function requiredMet(act: CampaignRouteAct, isCleared: (id: string) => boolean): number {
    return act.requiredGroups.filter(group => group.some(isCleared)).length;
}

/** Where the player stands in the story, act by act. */
export type RouteActState = 'done' | 'current' | 'locked' | 'soon';

/**
 * Each act's state from the beats played: done once its completion beat is,
 * locked until the beat that opens it is, current otherwise. "The current
 * act" (the doc's pinned campaign) is the first `current` one; with every
 * act done there is none.
 */
export function routeActStates(
    route: readonly CampaignRouteAct[],
    played: (beat: string) => boolean,
): ReadonlyMap<number, RouteActState> {
    return new Map(route.map(act => [act.act, routeActState(act, played)]));
}

/** One act's state from the beats played: the rule `routeActStates` applies to each. */
export function routeActState(act: CampaignRouteAct, played: (beat: string) => boolean): RouteActState {
    if (!act.released) return 'soon';
    if (played(act.completionBeat)) return 'done';
    if (act.opensAfter && !played(act.opensAfter)) return 'locked';
    return 'current';
}

/**
 * Each act's state keyed by its CAMPAIGN id, for acts of more than one story
 * line at once (the Set Out Story picker, #6365): an act number repeats
 * across lines ("Act 1" of every story), a campaign id never does.
 */
export function storyActStates(
    acts: readonly CampaignRouteAct[],
    played: (beat: string) => boolean,
): ReadonlyMap<string, RouteActState> {
    return new Map(acts.map(act => [act.campaignId, routeActState(act, played)]));
}

/** The first act still in progress, or null when the approved story is done. */
export function currentRouteAct(
    route: readonly CampaignRouteAct[],
    states: ReadonlyMap<number, RouteActState>,
): CampaignRouteAct | null {
    return route.find(act => states.get(act.act) === 'current') ?? null;
}

/** Every beat id the route's state reads: what the dialog asks `hasBeat` for. */
export function routeBeats(route: readonly CampaignRouteAct[] = CAMPAIGN_ROUTE): string[] {
    const out = new Set<string>();
    for (const act of route) {
        out.add(act.completionBeat);
        if (act.opensAfter) out.add(act.opensAfter);
    }
    return [...out];
}
