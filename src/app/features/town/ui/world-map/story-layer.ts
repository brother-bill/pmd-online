import { getRegion, storyRoadOf } from '../../../../shared/config/regions/regions.config';
import {
    WORLD_MAP,
    WORLD_MAP_PIT_NODE,
    WORLD_MAP_RAID_NODE,
    getWorldMapNode,
} from '../../../../shared/config/town/world-map.config';
import {
    currentRouteAct,
    requiredMet,
    type CampaignRouteAct,
    type RouteActState,
} from '../../../story/lib/campaigns/campaign-route';
import {
    locationLabelFor,
    locationRegionIcon,
    type LocationLabelInput,
    type LocationTranslate,
} from '../../../multiplayer/lib/location-label';

/**
 * The world map's story layer (doc 69 §9, ticket R3): the campaign's road
 * drawn over the painting, a beacon on every region where a story scene
 * waits, and a flag for each party member. No act banners over the nodes:
 * the owner found them in the way (playtest 2026-11-03); the act is said in
 * each node's accessible name and on the gate's Story tab. Act 4's segment,
 * once the act is open, is the road Alakazam drew (doc 71 §15 item 20),
 * in the cutscene map's own ink (`alakazam-hand.styles.ts`).
 *
 * Pure: everything it draws comes from `CAMPAIGN_ROUTE`, the act states, the
 * dungeons holding an unplayed beat and the peers' presence. Every fact the
 * art draws is ALSO said in words: `summary` for the layer as a whole (the
 * chrome's live line) and `nodeFacts` appended to each node's accessible
 * name, because the art layer is `aria-hidden`.
 */

interface Point {
    readonly x: number;
    readonly y: number;
}

export interface StoryLayerSegment {
    readonly act: number;
    readonly state: RouteActState;
    /** An SVG path in stage px: the act's regions, node to node, in route order. */
    readonly d: string;
    /**
     * Drawn in Alakazam's hand (`alakazam-hand.styles.ts`): every dungeon of
     * the act lies on a story road he drew (`STORY_ROADS`; Act 4, the map's
     * road), and the act is open. Locked, it is the plain locked trail: the
     * road is not on the map before Act 3 ends.
     */
    readonly hand: boolean;
}

export interface StoryLayerBeacon {
    readonly regionId: string;
    readonly x: number;
    readonly y: number;
    /** In the current act: drawn bright; a later act's is dim. */
    readonly bright: boolean;
}

export interface StoryLayerFlag {
    readonly id: string;
    readonly name: string;
    readonly x: number;
    readonly y: number;
}

export interface StoryLayerPeer extends LocationLabelInput {
    readonly peerId: string;
    readonly name: string;
}

export interface StoryLayerInput {
    readonly t: LocationTranslate;
    readonly route: readonly CampaignRouteAct[];
    readonly states: ReadonlyMap<number, RouteActState>;
    readonly isCleared: (dungeonId: string) => boolean;
    /** Dungeons still holding an unplayed campaign beat. */
    readonly storyDungeons: ReadonlySet<string>;
    readonly peers: readonly StoryLayerPeer[];
}

export interface StoryLayerView {
    readonly segments: readonly StoryLayerSegment[];
    readonly beacons: readonly StoryLayerBeacon[];
    readonly flags: readonly StoryLayerFlag[];
    /** The layer in words, for the chrome's live line. */
    readonly summary: string;
    /** regionId → the story facts its node's accessible name gains. */
    readonly nodeFacts: ReadonlyMap<string, string>;
}

/** Flags fan out beside a node so two members in one place both show. */
const FLAG_FAN = 28;

function nodePoint(regionId: string): Point | null {
    const node = getWorldMapNode(regionId);
    return node ? { x: node.x, y: node.y } : null;
}

function pathThrough(points: readonly Point[]): string {
    return points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
}

function regionName(t: LocationTranslate, regionId: string): string {
    const region = getRegion(regionId);
    return region ? t(`${region.keyBase}.name`) : regionId;
}

/** Where a member's flag stands: their dungeon's region, the Pit or raid node, a region map, else the square. */
function flagAnchor(peer: StoryLayerPeer): { key: string; point: Point } {
    const icon = locationRegionIcon(peer);
    const nodeId = icon === 'pit' ? WORLD_MAP_PIT_NODE : icon === 'raid' ? WORLD_MAP_RAID_NODE : icon;
    const point = nodeId ? nodePoint(nodeId) : null;
    return point && nodeId ? { key: nodeId, point } : { key: 'square', point: WORLD_MAP.squareAnchor };
}

/** Is every dungeon of the act on a story road (`STORY_ROADS`), the road Alakazam drew? */
function isHandDrawn(act: CampaignRouteAct): boolean {
    return act.dungeonIds.length > 0 && act.dungeonIds.every(id => storyRoadOf(id) !== undefined);
}

export function storyLayer(input: StoryLayerInput): StoryLayerView {
    const { t, route, states } = input;
    const current = currentRouteAct(route, states);
    const segments: StoryLayerSegment[] = [];
    const routeActs = new Map<string, number[]>();

    for (const act of route) {
        const state = states.get(act.act) ?? 'locked';
        // An unwritten act draws nothing: its road is not decided yet.
        if (state === 'soon') continue;
        const regions = act.stops.map(stop => stop.regionId);
        for (const regionId of regions) routeActs.set(regionId, [...(routeActs.get(regionId) ?? []), act.act]);
        const points = regions.map(nodePoint).filter((p): p is Point => !!p);
        const start = act.act === route[0]?.act ? [WORLD_MAP.squareAnchor, ...points] : points;
        const hand = state !== 'locked' && isHandDrawn(act);
        if (start.length >= 2) segments.push({ act: act.act, state, d: pathThrough(start), hand });
    }

    // Beacons: a region of any drawn act holding a dungeon with an unplayed beat.
    const beacons: StoryLayerBeacon[] = [];
    const beaconRegions = new Set<string>();
    for (const act of route) {
        const state = states.get(act.act) ?? 'locked';
        if (state === 'soon' || state === 'locked') continue;
        for (const stop of act.stops) {
            if (beaconRegions.has(stop.regionId)) continue;
            if (!stop.dungeonIds.some(id => input.storyDungeons.has(id))) continue;
            const at = nodePoint(stop.regionId);
            if (!at) continue;
            beaconRegions.add(stop.regionId);
            beacons.push({ regionId: stop.regionId, x: at.x, y: at.y, bright: act.act === current?.act });
        }
    }

    const fanned = new Map<string, number>();
    const flags = input.peers.map(peer => {
        const { key, point } = flagAnchor(peer);
        const n = fanned.get(key) ?? 0;
        fanned.set(key, n + 1);
        return { id: peer.peerId, name: peer.name, x: point.x + 48 + n * FLAG_FAN, y: point.y - 48 };
    });

    const lines: string[] = [];
    if (current) {
        lines.push(
            t('world_map.story.summary_act', {
                act: t('set_out.story.act', { n: current.act, name: t(current.nameKey) }),
                met: requiredMet(current, input.isCleared),
                needed: current.requiredGroups.length,
            }),
        );
    } else {
        lines.push(t('world_map.story.summary_done'));
    }
    if (beacons.length > 0) {
        lines.push(t('world_map.story.summary_beacons', { regions: beacons.map(b => regionName(t, b.regionId)).join(', ') }));
    }
    for (const peer of input.peers) {
        lines.push(t('world_map.story.summary_party', { name: peer.name, place: locationLabelFor(peer, t) }));
    }

    const nodeFacts = new Map<string, string>();
    for (const [regionId, acts] of routeActs) {
        const facts = [t('world_map.story.node_route', { acts: acts.map(n => t('world_map.story.act_short', { n })).join(', ') })];
        if (beaconRegions.has(regionId)) facts.push(t('world_map.story.node_beacon'));
        nodeFacts.set(regionId, facts.join(' '));
    }
    for (const regionId of beaconRegions) {
        if (!nodeFacts.has(regionId)) nodeFacts.set(regionId, t('world_map.story.node_beacon'));
    }

    return { segments, beacons, flags, summary: lines.join(' '), nodeFacts };
}
