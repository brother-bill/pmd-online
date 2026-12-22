/**
 * The dungeon gate as a world map (docs/design/41-world-map.md).
 *
 * One row per NODE — ten regions, the Pit, the weekly Raid and the two
 * seeded runs (doc 87 §4.4) — in FOCUS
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
 * because the old info card had to move off the chat pill.
 */
import type { RegionIconId } from '../../components/region-icon/region-icon.types';
import type { Gate } from '../../lib/progression-gate/gate';
import type { RegionDef } from '../regions/regions.config';
import { REGIONS, placementFor } from '../regions/regions.config';

export type WorldMapNodeKind = 'region' | 'pit' | 'raid' | 'daily' | 'weekly';

/** A region's id, or one of the four special nodes. */
export const WORLD_MAP_PIT_NODE = 'pit';
export const WORLD_MAP_RAID_NODE = 'raid';
/** The seeded runs' nodes (doc 87 §4.4, SR-3): the Daily Descent and the Weekly Trial. */
export const WORLD_MAP_DAILY_NODE = 'daily';
export const WORLD_MAP_WEEKLY_NODE = 'weekly';

export interface WorldMapNodeDef {
    /** A `RegionDef.id`, or `pit` / `raid` / `daily` / `weekly`. */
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

/**
 * The node table, in focus order (doc 41 §3.3): Pit, Raid, the Daily
 * Descent and the Weekly Trial (doc 87 §4.4), then the road. The two seeded
 * nodes stand on the open hillside north-west of town, up the shaft from
 * the Pit, clear of the road's first region and its spur.
 */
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
        id: WORLD_MAP_DAILY_NODE,
        kind: 'daily',
        x: 138,
        y: 705,
        label: 'above',
        emblemKey: 'daily',
        terrain: 'a signpost on the hillside above the Pit',
    },
    {
        id: WORLD_MAP_WEEKLY_NODE,
        kind: 'weekly',
        x: 276,
        y: 573,
        label: 'above',
        emblemKey: 'weekly',
        terrain: 'a cairn on the ridge north-west of town',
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
        terrain: 'gray shore, a sealed door in the cliff',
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
 * manifest, no ingest category), so the game names every file. The backdrop
 * and the frame are live (2026-10-04), and the status waits on both. A file
 * that is missing keeps its CSS placeholder, so a blank map is never a
 * possible outcome (§9 W2).
 *
 * The party marker (§4.3, `marker-party.png`) has its row below
 * (`WORLD_MAP_MARKER`), beside the strips and under their rule: it is asked
 * for only once its file is on the CDN, and until then the map draws the
 * same arrow in CSS.
 */
export const WORLD_MAP_ART_BASE = 'feature/world-map';

export const WORLD_MAP_ART = {
    /** 640x360, one painting, <=64 colours (§4.2). */
    backdrop: `${WORLD_MAP_ART_BASE}/backdrop.png`,
    /** 240x40: six 40x40 frames, locked/open/cleared x 2 (§4.3). */
    nodeFrame: `${WORLD_MAP_ART_BASE}/node-frame.png`,
} as const;

/**
 * The fourteen emblems (§4.3), in table order: region icon ids (doc 69 R4).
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
    'daily',
    'weekly',
];

/** One moving picture over the painting (§4.4): its file, and the region it covers. */
interface WorldMapOverlay {
    /** CDN-relative path. */
    readonly file: string;
    /**
     * On the CDN: asked for once the backdrop has loaded, and drawn. Not yet:
     * never asked for. Flip it only once the file answers 200 at `file`;
     * the asset check (`pnpm run audit:asset-refs`) fails a shipped row whose
     * file the CDN key list does not hold.
     */
    readonly shipped: boolean;
    /** The region it covers, in SOURCE px of the painting. */
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

/** An animated strip: a vertical stack of full-region frames, and their rate. */
export interface WorldMapStrip extends WorldMapOverlay {
    readonly frames: number;
    readonly fps: number;
}

/**
 * Still pictures that drift sideways: a vertical stack of full-region rows.
 * Row 0 is the sky without its clouds, clear wherever the painting is not
 * sky, and it is the mask the rows after it are seen through. Those are the
 * cloud layers, back to front.
 */
export interface WorldMapDrift extends WorldMapOverlay {
    /** Every layer is back where it started after this long. */
    readonly loopSeconds: number;
    /**
     * How far each layer moves right in one loop, in SOURCE px. It is drawn
     * twice, that far apart, so it must be wider than the open sky plus a
     * cloud. Different distances are what give the layers different speeds.
     */
    readonly periods: readonly number[];
}

/**
 * The moving pictures (§4.4). Mounted only once the file has loaded — the
 * backdrop already paints sea and sky under them. Both have been on the CDN
 * since 2026-12-22, when the owner approved them.
 */
export const WORLD_MAP_STRIPS: { readonly sea: WorldMapStrip; readonly sky: WorldMapDrift } = {
    /** 276x480: 8-frame vertical stack over the southern sea. */
    sea: { file: `${WORLD_MAP_ART_BASE}/sea.png`, shipped: true, x: 156, y: 300, w: 276, h: 60, frames: 8, fps: 8 },
    /**
     * 640x336: the sky band, then its far, middle and near clouds. The owner
     * wants them slow and never changing shape (2026-12-22). The art's own
     * check holds the same numbers (`world-map-art/motion/sky/sky.mjs`).
     */
    sky: { file: `${WORLD_MAP_ART_BASE}/sky.png`, shipped: true, x: 0, y: 0, w: 640, h: 84, loopSeconds: 240, periods: [560, 640, 720] },
};

/** The "you are here" arrow's sheet (§4.3): frames side by side, drawn pointing down. */
export interface WorldMapMarker {
    /** CDN-relative path. */
    readonly file: string;
    /** As a strip's (`WorldMapStrip.shipped`): false is never asked for. */
    readonly shipped: boolean;
    /** One frame, in SOURCE px of the painting. */
    readonly w: number;
    readonly h: number;
    /** Where the arrow's tip ends in frame 1, in its own px. The map turns the arrow about it. */
    readonly tip: { readonly x: number; readonly y: number };
    /** From the tip to the end of the tail, and half the tail's width, in its own px. */
    readonly length: number;
    readonly tailHalf: number;
    /** Frames in its horizontal row, and their rate. */
    readonly frames: number;
    readonly fps: number;
}

/**
 * The party marker on the current node (§4.3): a 48x32 sheet, two 24x32
 * frames of a straight red arrow, the second one px nearer its tip, so it
 * nods at the region. The owner's pick of 2026-12-22 (#7476). The word at its
 * tail is `world_map.you`, text the map draws. On the CDN since 2026-12-22;
 * without the file the map draws the same arrow in CSS instead.
 */
export const WORLD_MAP_MARKER: WorldMapMarker = {
    file: `${WORLD_MAP_ART_BASE}/marker-party.png`,
    shipped: true,
    w: 24,
    h: 32,
    tip: { x: 12, y: 30 },
    length: 29,
    tailHalf: 6,
    frames: 2,
    fps: 2,
};

/** Which way the arrow points; it stands on the other side of the ring. */
export type WorldMapMarkerAngle = 'down' | 'down-left' | 'up';

/** Each angle: the arrow's turn in CSS degrees, and the way from the ring to it. */
const MARKER_ANGLES: Readonly<Record<WorldMapMarkerAngle, { readonly turn: number; readonly from: readonly [number, number] }>> = {
    down: { turn: 0, from: [0, -1] },
    'down-left': { turn: 45, from: [Math.SQRT1_2, -Math.SQRT1_2] },
    up: { turn: 180, from: [0, 1] },
};

/**
 * The regions where an arrow pointing down has no room for its word, measured
 * in the running game on three screens in all three languages
 * (`docs/reference/world-map-art/motion/marker-party/fit-report.txt`). The
 * World's Edge is at the painting's top; the Northern Reach has its plate above
 * the ring and the Riftfall Isles above that. Everywhere else it points down.
 */
const MARKER_ANGLE_AT: Readonly<Record<string, WorldMapMarkerAngle>> = {
    'the-worlds-edge': 'down-left',
    'the-northern-reach': 'up',
};

/** The tip's distance from the node's centre, in stage px: past the scope ring (78) and the story halo (91). */
const MARKER_TIP_AT = 96;
/** A label plate, from the hit box out: its 2px gap, its 16px of height and 2px to spare, in real px. */
const MARKER_PLATE_PX = 20;
/** Between the arrow's tail and the word, in stage px. */
const MARKER_WORD_GAP = 3;

/** Where the marker stands on a node, from the node's centre, in stage px. */
export interface WorldMapMarkerPlace {
    readonly angle: WorldMapMarkerAngle;
    /** CSS degrees, about the tip. The word is never turned. */
    readonly turn: number;
    readonly tip: { readonly x: number; readonly y: number };
    /** The point at the tail the word is set against, and its translate there. */
    readonly word: { readonly x: number; readonly y: number; readonly shift: string };
}

/**
 * The marker's place on a node, at a fit. A label plate is real px on a scaled
 * stage, so an arrow on the plate's side stands farther out the smaller the
 * map is drawn (`hit` is the node button's size, in real px).
 */
export function worldMapMarkerPlace(node: Pick<WorldMapNodeDef, 'id' | 'label'>, fit: number, hit: number): WorldMapMarkerPlace {
    const angle = MARKER_ANGLE_AT[node.id] ?? 'down';
    const { turn, from } = MARKER_ANGLES[angle];
    const behindPlate = angle === (node.label === 'above' ? 'down' : 'up');
    const at = behindPlate && fit > 0 ? Math.max(MARKER_TIP_AT, (hit / 2 + MARKER_PLATE_PX) / fit) : MARKER_TIP_AT;
    const scale = WORLD_MAP.stageW / WORLD_MAP.artW;
    const tail = at + WORLD_MAP_MARKER.length * scale;
    const word =
        angle === 'down-left'
            ? {
                  x: from[0] * (tail + WORLD_MAP_MARKER.tailHalf * scale) + MARKER_WORD_GAP,
                  y: from[1] * tail,
                  shift: 'translate(0, -50%)',
              }
            : { x: 0, y: from[1] * (tail + MARKER_WORD_GAP), shift: angle === 'up' ? 'translate(-50%, 0)' : 'translate(-50%, -100%)' };
    return { angle, turn, tip: { x: from[0] * at, y: from[1] * at }, word };
}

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

/**
 * One road on the stage, as an SVG path: a gentle quadratic bow off the
 * straight line, so the dotted roads read as roads and not a wiring
 * diagram. The gate's map and a cutscene's map (`StoryMapOverlayComponent`)
 * draw every road with it.
 */
export function worldMapRoadCurve(from: { x: number; y: number }, to: { x: number; y: number }): string {
    const mx = (from.x + to.x) / 2;
    const my = (from.y + to.y) / 2;
    const cx = Math.round(mx - (to.y - from.y) * 0.15);
    const cy = Math.round(my + (to.x - from.x) * 0.15);
    return `M ${from.x} ${from.y} Q ${cx} ${cy} ${to.x} ${to.y}`;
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
 * The furthest region in config order the save has arrived in: the head of
 * the road, where the NEXT road starts from (§4's next-road row). It is also
 * "you are here" when nothing better is known (`worldMapCurrentRegion`).
 */
export function worldMapFurthestRegion(
    progress: Pick<WorldMapProgress, 'isRegionArrived'>,
    regions: readonly RegionDef[] = REGIONS,
): string {
    let current = WORLD_MAP_ROOT;
    for (const region of regions) {
        if (progress.isRegionArrived(region.id)) current = region.id;
    }
    return current;
}

/**
 * "You are here" (§5): `here`, the region the player is in or last set out
 * to, when it names a region the save has arrived in. A player replaying an
 * early region is marked there, not at the furthest one. When `here` is
 * unknown (null: nothing set out yet on this device) or names no arrived
 * region, it falls back to `worldMapFurthestRegion`.
 */
export function worldMapCurrentRegion(
    progress: Pick<WorldMapProgress, 'isRegionArrived'>,
    here: string | null = null,
    regions: readonly RegionDef[] = REGIONS,
): string {
    if (here !== null && regions.some(region => region.id === here) && progress.isRegionArrived(here)) return here;
    return worldMapFurthestRegion(progress, regions);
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
