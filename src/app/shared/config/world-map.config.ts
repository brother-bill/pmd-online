/**
 * The dungeon gate as a world map (docs/design/41-world-map.md).
 *
 * One row per NODE — ten regions, the Pit and the weekly Raid — in FOCUS
 * order, with its design-space centre on the 1920x1080 stage, which side its
 * label sits on, its emblem and the terrain the backdrop paints under it.
 * Edges are NOT authored: `worldMapEdges()` derives them from each region's
 * `travel` gate (doc 41 §2.1), so re-gating a region in `regions.config.ts`
 * turns `world-map.config.spec.ts` red and the layout gets revisited instead
 * of silently drawing a road the game does not have.
 *
 * Deliberately dependency-free like `regions.config.ts` (type-only imports
 * plus that module): the map is a RENDERING of the progression web, and
 * nothing here could reach the network (doc 21 §6).
 *
 * Every coordinate is a multiple of 3, so each lands on a whole source pixel
 * of the 640x360 painting presented at x3 (doc 41 §4.1). The Pit sits at
 * (138, 897), not the doc's first-draft (141, 900): the draft put it 187 px
 * from the Raid while claiming 189, and the spec that asserts the gap is the
 * one that noticed. The Northern Reach sits at (1425, 735), not (1425, 759),
 * because the info card had to move off the chat pill (see `cardRect`).
 */
import type { RegionIconId } from '../components/region-icon/region-icon.types';
import type { Gate } from '../lib/progression/gate';
import type { RegionDef } from './regions.config';
import { REGIONS, placementFor } from './regions.config';

export type WorldMapNodeKind = 'region' | 'pit' | 'raid';

/** A region's id, or one of the two special nodes. */
export const WORLD_MAP_PIT_NODE = 'pit';
export const WORLD_MAP_RAID_NODE = 'raid';

export interface WorldMapNodeDef {
    /** A `RegionDef.id`, or `pit` / `raid`. */
    readonly id: string;
    readonly kind: WorldMapNodeKind;
    /** Design-space centre on the 1920x1080 stage (source px x 3). */
    readonly x: number;
    readonly y: number;
    /** Which side of the node its label plate sits (doc 41 §3.3). */
    readonly label: 'above' | 'below';
    /**
     * The node's emblem: a `RegionIconId` (doc 69 §8.2), drawn by
     * `app-region-icon` since R4 retired the PNG emblems (owner: animated
     * SVGs on the map). `WORLD_MAP_EMBLEM_KEYS` lists them.
     */
    readonly emblemKey: RegionIconId;
    /**
     * Where the decorative thread spur ends, as an offset from the centre —
     * a stub of road to a pip that says "there is more in here than the
     * road" (doc 41 §2.3). Only a region with a thread draws one; it is
     * never focusable and never a control.
     */
    readonly spur?: readonly [number, number];
    /** What the backdrop paints here — the painter's brief, not UI text. */
    readonly terrain: string;
}

/** The node table, in focus order (doc 41 §3.3): Pit, Raid, then the road. */
export const WORLD_MAP_NODES: readonly WorldMapNodeDef[] = [
    {
        id: WORLD_MAP_PIT_NODE,
        kind: 'pit',
        x: 138,
        y: 897,
        label: 'above',
        emblemKey: 'pit',
        terrain: 'a shaft in the hillside west of town',
    },
    {
        id: WORLD_MAP_RAID_NODE,
        kind: 'raid',
        x: 300,
        y: 999,
        label: 'above',
        emblemKey: 'raid',
        terrain: 'a star over the southern sea',
    },
    {
        id: 'the-hometown-wilds',
        kind: 'region',
        x: 420,
        y: 816,
        label: 'below',
        emblemKey: 'the-hometown-wilds',
        spur: [-60, -66],
        terrain: 'pine woods and low crags',
    },
    {
        id: 'the-sealed-coast',
        kind: 'region',
        x: 639,
        y: 945,
        label: 'above',
        emblemKey: 'the-sealed-coast',
        spur: [60, 66],
        terrain: 'grey shore, a sealed door in the cliff',
    },
    {
        id: 'the-spine-of-the-sky',
        kind: 'region',
        x: 891,
        y: 780,
        label: 'below',
        emblemKey: 'the-spine-of-the-sky',
        spur: [0, -84],
        terrain: 'a ridge with weather beneath it',
    },
    {
        id: 'the-riven-hours',
        kind: 'region',
        x: 1119,
        y: 906,
        label: 'above',
        emblemKey: 'the-riven-hours',
        spur: [0, 84],
        terrain: 'a plateau cracked into offset slabs',
    },
    {
        id: 'the-northern-reach',
        kind: 'region',
        x: 1425,
        y: 735,
        label: 'above',
        emblemKey: 'the-northern-reach',
        spur: [84, 0],
        terrain: 'snowfield past a shifted boulder',
    },
    {
        id: 'the-lantern-marches',
        kind: 'region',
        x: 1665,
        y: 531,
        label: 'below',
        emblemKey: 'the-lantern-marches',
        spur: [81, -45],
        terrain: 'wetland with lit lanterns',
    },
    {
        id: 'the-riftfall-isles',
        kind: 'region',
        x: 1431,
        y: 321,
        label: 'below',
        emblemKey: 'the-riftfall-isles',
        spur: [0, -84],
        terrain: 'islands hanging over open water',
    },
    {
        id: 'the-sunless-span',
        kind: 'region',
        x: 1074,
        y: 405,
        label: 'below',
        emblemKey: 'the-sunless-span',
        spur: [0, -84],
        terrain: 'flat country under permanent cloud',
    },
    {
        id: 'the-hollow-crown',
        kind: 'region',
        x: 729,
        y: 300,
        label: 'below',
        emblemKey: 'the-hollow-crown',
        spur: [0, -84],
        terrain: 'a ring of pillars facing inward',
    },
    {
        id: 'the-worlds-edge',
        kind: 'region',
        x: 399,
        y: 189,
        label: 'below',
        emblemKey: 'the-worlds-edge',
        spur: [-84, 0],
        terrain: 'the painting stops — unpainted void',
    },
];

/** The stage's fixed geometry, in design px (doc 41 §3). */
export const WORLD_MAP = {
    /** The stage every coordinate above is authored on. */
    stageW: 1920,
    stageH: 1080,
    /** The painting's own resolution; the stage is it at x3 (§4.1). */
    artW: 640,
    artH: 360,
    /** Node hit box, square and centred — the emblem's own size (§6.3). */
    hitBox: 120,
    /** No two node centres closer than this (the Pit/Raid pair, §3.3). */
    minNodeGap: 189,
    /**
     * The info card's reserved rect, bottom-right; no node's hit box nor its
     * label box may intersect it (§3.3a). Fixed first, nodes placed around.
     *
     * Not the doc's first-draft {1360, 850, 540, 200}: that ran to 30 design
     * px off the bottom edge, and the chat pill (fixed, real px, above the
     * whole overlay) sits in the bottom-right 56 px of every screen — its
     * hint row was drawn under the pill. The card now ends `pillClearance`
     * above the edge on the design canvas and starts right of every node in
     * the southern half, so the extra lift a smaller screen gives it (see
     * `worldMapCardPlacement`) never reaches one — spec item 7c walks every
     * supported container to prove it.
     */
    cardRect: { x: 1500, y: 810, w: 400, h: 200 },
    /**
     * Real px the card keeps between itself and the bottom of the screen:
     * the chat pill's 44 px floor plus its 12 px margin, plus 8. Real, not
     * design, px — the pill does not scale — so the card converts it through
     * --ui-scale and lifts further on a screen smaller than the canvas.
     */
    pillClearance: 64,
    /**
     * Design px of letterbox below the fitted stage at which the card moves
     * OFF the stage and into it — a portrait phone, where the stage is a
     * strip across the middle of the screen and a card on it would cover
     * half the road.
     */
    cardDockBelowMin: 240,
    /**
     * The widest a label plate is budgeted at, at the default preference,
     * and its gap from the hit box — the box `world-map.config.spec.ts`
     * keeps off the card on the side each node declares.
     */
    labelBox: { w: 330, h: 48, gap: 6 },
    /** Below this `--map-fit` only the focused node shows a label (§3.2). */
    labelFitFloor: 0.75,
    /** Where the road starts — the square the player is standing in. */
    squareAnchor: { x: 225, y: 870 },
    /** The compass rose, in the one corner nothing else claims. */
    compassAnchor: { x: 120, y: 1030 },
} as const;

/** The first node the road starts at; the graph must be rooted here. */
export const WORLD_MAP_ROOT = 'the-hometown-wilds';

// ─── Art (doc 41 §4 / §9) ───

/**
 * The CDN keys of the painting. `feature/` is the hand-managed prefix (no
 * manifest, no ingest category), so the game names every file. The backdrop,
 * the frame and the emblems are live (2026-10-04). The strips and the flag
 * are not made yet, so each of those 404s ONCE per session. Any file that
 * is missing keeps its CSS placeholder, so a blank map is never a possible
 * outcome (§9 W2).
 */
export const WORLD_MAP_ART_BASE = 'feature/world-map';

export const WORLD_MAP_ART = {
    /** 640x360, one painting, <=64 colours (§4.2). */
    backdrop: `${WORLD_MAP_ART_BASE}/backdrop.png`,
    /** 240x40: six 40x40 frames, locked/open/cleared x 2 (§4.3). */
    nodeFrame: `${WORLD_MAP_ART_BASE}/node-frame.png`,
    /** 276x480: 8-frame vertical stack over the southern sea (§4.4). */
    sea: `${WORLD_MAP_ART_BASE}/sea.png`,
    /** 640x336: 4-frame vertical stack over the sky band (§4.4). */
    sky: `${WORLD_MAP_ART_BASE}/sky.png`,
    /** 24x32: two frames of a small waving flag on the current node (§4.3). */
    markerParty: `${WORLD_MAP_ART_BASE}/marker-party.png`,
} as const;

/**
 * The twelve emblems (§4.3), in table order: region icon ids (doc 69 R4).
 * The PNGs once under `feature/world-map/emblem/` are no longer fetched.
 */
export const WORLD_MAP_EMBLEM_KEYS: readonly RegionIconId[] = [
    'the-hometown-wilds',
    'the-sealed-coast',
    'the-spine-of-the-sky',
    'the-riven-hours',
    'the-northern-reach',
    'the-lantern-marches',
    'the-riftfall-isles',
    'the-sunless-span',
    'the-hollow-crown',
    'the-worlds-edge',
    'pit',
    'raid',
];

/**
 * The animated strips, in SOURCE px of the painting (§4.4): the region each
 * one covers, and its frame count and rate. Mounted only once the strip has
 * loaded — the backdrop already paints sea and sky under them.
 */
export const WORLD_MAP_STRIPS = {
    sea: { x: 156, y: 300, w: 276, h: 60, frames: 8, fps: 8 },
    sky: { x: 0, y: 0, w: 640, h: 84, frames: 4, fps: 3 },
} as const;

// ─── The graph (doc 41 §2) ───

export interface WorldMapEdge {
    readonly from: string;
    readonly to: string;
}

/**
 * The regions a gate NAMES, by the §2.1 rule: `{kind:'region'}` directly, or
 * a `{kind:'cleared'}` dungeon placed in that region. `rank` branches are
 * not roads — a rank tier opens a region from anywhere (doc 21 §4.1), so it
 * belongs in the info card's reason line, never as a road from nowhere.
 */
function regionsNamedBy(gate: Gate, into: Set<string>): Set<string> {
    switch (gate.kind) {
        case 'region':
            into.add(gate.regionId);
            break;
        case 'cleared': {
            const regionId = placementFor(gate.dungeonId)?.regionId;
            if (regionId) into.add(regionId);
            break;
        }
        case 'all':
        case 'any':
            for (const part of gate.of) regionsNamedBy(part, into);
            break;
        default:
            break;
    }
    return into;
}

/**
 * Every road on the map: A → B whenever B's `travel` names A (§2.1). A
 * region's own dungeons never make an edge to itself.
 */
export function worldMapEdges(regions: readonly RegionDef[] = REGIONS): WorldMapEdge[] {
    const edges: WorldMapEdge[] = [];
    for (const region of regions) {
        for (const from of regionsNamedBy(region.travel, new Set())) {
            if (from !== region.id) edges.push({ from, to: region.id });
        }
    }
    return edges;
}

export function getWorldMapNode(id: string): WorldMapNodeDef | undefined {
    return WORLD_MAP_NODES.find(node => node.id === id);
}

// ─── Node state (doc 41 §5) ───

/** Shut / open / cleared are silhouettes; CURRENT is a flag on top of one. */
export type WorldMapNodeState = 'shut' | 'open' | 'cleared';

/** The slice of the save the map reads — every state is derived (§10). */
export interface WorldMapProgress {
    isRegionArrived(regionId: string): boolean;
    isCleared(dungeonId: string): boolean;
}

/**
 * A region's silhouette. CLEARED means every dungeon in it is cleared — not
 * merely arrived — which is the one state the list has no equivalent for.
 */
export function worldMapRegionState(
    regionId: string,
    dungeonIds: readonly string[],
    progress: WorldMapProgress,
): WorldMapNodeState {
    if (!progress.isRegionArrived(regionId)) return 'shut';
    return dungeonIds.length > 0 && dungeonIds.every(id => progress.isCleared(id))
        ? 'cleared'
        : 'open';
}

/**
 * "You are here": the furthest region in config order the save has arrived
 * in (§5). Derived rather than stored — so it is wrong while a player is
 * deliberately replaying an early region, and §9 W4 names the honest fix
 * (a `lastRegionId` stamped at run start) as a follow-up.
 */
export function worldMapCurrentRegion(
    progress: Pick<WorldMapProgress, 'isRegionArrived'>,
    regions: readonly RegionDef[] = REGIONS,
): string {
    let current = WORLD_MAP_ROOT;
    for (const region of regions) {
        if (progress.isRegionArrived(region.id)) current = region.id;
    }
    return current;
}

// ─── Fit (doc 41 §3.2 / §6.3) ───

/**
 * `--map-fit`: the one factor that fits the 1920x1080 stage into the design
 * box. Deliberately NOT capped at 1 — above the design canvas the box grows
 * (`UI_OVERSIZE_TRACKING`), and a cap would letterbox the map on every
 * monitor better than the one it was authored on.
 */
export function worldMapFit(boxW: number, boxH: number): number {
    if (boxW <= 0 || boxH <= 0) return 1;
    return Math.min(boxW / WORLD_MAP.stageW, boxH / WORLD_MAP.stageH);
}

/**
 * Where the fitted stage's top-left lands inside the design box: centred,
 * with the leftover filled by the scrim so the letterbox reads as map.
 */
export function worldMapOffset(boxW: number, boxH: number): { x: number; y: number } {
    const fit = worldMapFit(boxW, boxH);
    return {
        x: (boxW - WORLD_MAP.stageW * fit) / 2,
        y: (boxH - WORLD_MAP.stageH * fit) / 2,
    };
}

/** Where the info card goes, in design px of the box (doc 41 §3.3a). */
export type WorldMapCardPlacement =
    | { dock: 'stage'; left: number; width: number; minHeight: number; bottom: number }
    | { dock: 'below'; left: number; width: number; top: number };

/**
 * The info card's placement for a design box and its `--ui-scale`.
 *
 * On the stage (every landscape screen) it sits in its reserved rect,
 * anchored at the rect's bottom edge — lifted further only when the chat
 * pill, which is real px and so a larger share of a smaller screen, would
 * otherwise sit on its hint row. The rect is right of every node, and the
 * spec asserts the largest lift any supported screen asks for still clears
 * every hit box and label.
 *
 * Below the stage when the letterbox there is deep enough to hold it (a
 * portrait phone): the stage is a strip across the middle of the screen,
 * and a card on it would cover half the road it describes.
 */
export function worldMapCardPlacement(
    boxW: number,
    boxH: number,
    uiScale: number,
    /**
     * Real px the pill still needs above the box's bottom edge — the full
     * `pillClearance` when the box reaches the bottom-right of the screen,
     * less (down to 0) when a letterboxed canvas leaves the pill below it.
     */
    pillClearancePx: number = WORLD_MAP.pillClearance,
): WorldMapCardPlacement {
    const fit = worldMapFit(boxW, boxH);
    const offset = worldMapOffset(boxW, boxH);
    const stageBottom = offset.y + WORLD_MAP.stageH * fit;
    if (boxH - stageBottom >= WORLD_MAP.cardDockBelowMin) {
        const width = Math.min(boxW - 48, 900);
        return { dock: 'below', left: (boxW - width) / 2, width, top: stageBottom + 24 };
    }
    const rect = WORLD_MAP.cardRect;
    const rectBottom = boxH - ((rect.y + rect.h) * fit + offset.y);
    return {
        dock: 'stage',
        left: rect.x * fit + offset.x,
        width: rect.w * fit,
        minHeight: rect.h * fit,
        bottom: Math.max(rectBottom, pillClearancePx / (uiScale > 0 ? uiScale : 1)),
    };
}
