import { HUB_AMBIENT_PROPS } from './hub-ambient-props';
import type { HubAmbientProp } from './hub-ambient-props';
import { SQUARE_POIS } from './square-pois';
import type { SquarePoi, SquareTownsfolk } from './square-pois';
import {
    HUB_DESCRIPTOR,
    ROAD_REARM_DISTANCE,
    SQUARE_RIVER,
    SQUARE_ROADS,
    SQUARE_STATIONS,
    VISITOR_POINT,
} from './square-stations';
import type { SquareRoad, SquareStationKey } from './square-stations';
import { IDENTITY_PRESENCE } from './square-presence';
import type { SquarePresenceMap } from './square-presence';
import {
    V3_AMBIENT_PROPS,
    V3_GATE_TRIGGER,
    V3_HILL_POINT,
    V3_STAGE_GATE,
    V3_VISITOR_POINT,
    v3Descriptor,
    v3Pois,
    v3Presence,
    v3PresenceAnchors,
    v3River,
    v3Roads,
    v3Stations,
    v3Townsfolk,
} from './square-v3-layout';
import {
    v4AmbientProps,
    v4Descriptor,
    v4GateTrigger,
    v4Pois,
    v4Presence,
    v4PresenceAnchors,
    v4Roads,
    v4StageGate,
    v4Stations,
} from './square-v4-layout';
import type { SquareV4Contract } from './square-v4-contract';
import { contractTownsfolk, v5Descriptor } from './square-v5-layout';
import type { SquareV5Contract } from './square-v5-contract';
import type { DistrictDescriptor } from '../district/district-descriptor';
import type { MapPoint, MapRect } from '../district/district-map';
import type { DistrictStationDef } from '../district/district-stations';
import type { PaintedWaterSpec } from '../district/district-painted-water';

/**
 * Which Pokémon Square a visit stands in, as data (doc 42 §13; v3 owner
 * 2026-10-21).
 *
 * Two of them. `SQUARE_LAYOUT` is the shipped square (`5327.png`), built
 * straight from the tables every spec measures (`SQUARE_STATIONS`,
 * `SQUARE_ROADS`, `SQUARE_RIVER`, `SQUARE_POIS`, `SQUARE_LIGHTING`,
 * `HUB_AMBIENT_PROPS`). `SQUARE_V3_LAYOUT` is the preview behind Settings →
 * Developer: a different square with its own streets, whose tables are in
 * `square-v3-layout.ts` and keep the shipped ones' keepers, lines and
 * destinations while moving where they stand.
 *
 * Both draw 1:1 at the same zoom, so nothing here scales: what differs is
 * where things are, how presence crosses between the two
 * (`square-presence.ts`), and three things only v3 has — a gate opened by
 * walking into it, a notice board painted into the art, and the animated
 * decor pass.
 *
 * Phaser-free, like the tables it reads, so a spec imports it whole.
 */
export interface SquareLayout {
    readonly id: 'shipped' | 'v3' | 'v4' | 'v5';
    readonly descriptor: DistrictDescriptor;
    readonly stations: readonly DistrictStationDef<SquareStationKey>[];
    readonly roads: readonly SquareRoad[];
    readonly river: PaintedWaterSpec;
    /**
     * Shimmer `river` off the painting (W6). False on v4, whose water is the
     * contract's own animation (`v4`), not derived from the art.
     */
    readonly paintedRiver: boolean;
    readonly pois: readonly SquarePoi[];
    readonly ambientProps: readonly HubAmbientProp[];
    /** Where the day's visitor stands (`VISITOR_POINT`). */
    readonly visitorPoint: MapPoint;
    /** The evening hill (doc 15 A1-6) when the map names no `hill` point. */
    readonly hillPoint: MapPoint;
    /** How far off a shut road's mouth its closed line re-arms. */
    readonly roadRearmDistance: number;
    /** The townsfolk rows, stood on this square. */
    townsfolk(rows: readonly SquareTownsfolk[]): readonly SquareTownsfolk[];
    /** This square's px ↔ the wire's (always the shipped square's). */
    readonly presence: SquarePresenceMap;
    /**
     * Walking into this rect opens the Dungeon Gate (once per step in), and
     * the gate has no walk-up prompt. Absent: the gate is a station like any.
     */
    readonly gateTrigger?: MapRect;
    /** Where the act-1 cutscene stages "the gate"; absent: the gate station. */
    readonly stageGate?: MapPoint;
    /** The notice board is painted into the art: no `Mission_Board` prop. */
    readonly boardPainted: boolean;
    /** Mount the animated decor manifest and cloud shadow (v3 only). */
    readonly decor: boolean;
    /**
     * v4's art contract and where its files resolve: the scene stands up its
     * lamps, ambient animations and sleeper from it. Absent on the others.
     */
    readonly v4?: { readonly contract: SquareV4Contract; url(path: string): string };
    /**
     * v5's contract (the same object as `v4.contract`, which v5 extends): the
     * scene stands its objects, windows, plants and light map up from it.
     */
    readonly v5?: { readonly contract: SquareV5Contract; url(path: string): string };
}

/** The evening hill's first-pass point, near the spring's rise (A1-6). */
export const SQUARE_HILL_POINT: MapPoint = { x: 140, y: 150 };

/** The shipped square: `5327.png`, 944×704, the tables as authored. */
export const SQUARE_LAYOUT: SquareLayout = {
    id: 'shipped',
    descriptor: HUB_DESCRIPTOR,
    stations: SQUARE_STATIONS,
    roads: SQUARE_ROADS,
    river: SQUARE_RIVER,
    pois: SQUARE_POIS,
    ambientProps: HUB_AMBIENT_PROPS,
    visitorPoint: VISITOR_POINT,
    hillPoint: SQUARE_HILL_POINT,
    roadRearmDistance: ROAD_REARM_DISTANCE,
    townsfolk: rows => rows,
    presence: IDENTITY_PRESENCE,
    paintedRiver: true,
    boardPainted: false,
    decor: false,
};

/** A walker's physics body, as Arcade reports its edges. */
export interface BodyEdges {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}

/**
 * Does a walker's body touch a gate trigger? The same test an exit strip's
 * overlap makes (body against rect, edges touching count), so the gate opens
 * exactly where a road would be taken.
 */
export function gateTriggerHolds(rect: MapRect, body: BodyEdges): boolean {
    return body.right >= rect.x && body.left <= rect.x + rect.w && body.bottom >= rect.y && body.top <= rect.y + rect.h;
}

/** The shipped square's size: the wire's coordinate space. */
export const SQUARE_WIRE_SIZE = { width: 944, height: 704 } as const;

function v3Layout(): SquareLayout {
    const roads = v3Roads(SQUARE_ROADS);
    const descriptor = v3Descriptor(roads);
    return {
        id: 'v3',
        descriptor,
        stations: v3Stations(SQUARE_STATIONS),
        roads,
        river: v3River(descriptor, SQUARE_RIVER),
        pois: v3Pois(SQUARE_POIS),
        ambientProps: V3_AMBIENT_PROPS,
        visitorPoint: V3_VISITOR_POINT,
        hillPoint: V3_HILL_POINT,
        roadRearmDistance: ROAD_REARM_DISTANCE,
        townsfolk: v3Townsfolk,
        presence: v3Presence(
            v3PresenceAnchors({
                stations: SQUARE_STATIONS,
                visitor: VISITOR_POINT,
                roads: SQUARE_ROADS,
                wireSize: SQUARE_WIRE_SIZE,
            }),
            SQUARE_WIRE_SIZE,
        ),
        gateTrigger: V3_GATE_TRIGGER,
        stageGate: V3_STAGE_GATE,
        paintedRiver: true,
        boardPainted: true,
        decor: true,
    };
}

/** The preview square: `square-v3.png` + `square-v3-above.png`, 960×704. */
export const SQUARE_V3_LAYOUT: SquareLayout = v3Layout();

/**
 * Square v4, from its contract (`square-v4-layout.ts`). `url` resolves the
 * contract's relative paths: the CDN prefix, or a local base.
 */
export function squareV4Layout(contract: SquareV4Contract, url: (path: string) => string): SquareLayout {
    const roads = v4Roads(contract, SQUARE_ROADS);
    const descriptor = v4Descriptor(contract, roads, url);
    const presence = v4Presence(
        contract,
        v4PresenceAnchors(contract, {
            stations: SQUARE_STATIONS,
            visitor: VISITOR_POINT,
            roads: SQUARE_ROADS,
            wireSize: SQUARE_WIRE_SIZE,
        }),
        SQUARE_WIRE_SIZE,
    );
    return {
        id: 'v4',
        descriptor,
        stations: v4Stations(contract, SQUARE_STATIONS),
        roads,
        river: SQUARE_RIVER,
        paintedRiver: false,
        pois: v4Pois(contract, SQUARE_POIS),
        ambientProps: v4AmbientProps(contract),
        visitorPoint: contract.stations['visitor'],
        hillPoint: contract.stations['hill'] ?? descriptor.spawnDefault,
        roadRearmDistance: ROAD_REARM_DISTANCE,
        // The shipped square's whole cast (owner 2026-10-23), the contract's
        // spots where it names them (`contractTownsfolk`).
        townsfolk: rows => contractTownsfolk(contract, rows, presence),
        presence,
        gateTrigger: v4GateTrigger(contract),
        stageGate: v4StageGate(contract),
        boardPainted: true,
        decor: false,
        v4: { contract, url },
    };
}

/**
 * Square v5, from its contract (`square-v5-layout.ts`): v4's square on v5's
 * points, with no above layer, the light map's lighting profile and v5's
 * own extras (`v5`).
 */
export function squareV5Layout(contract: SquareV5Contract, url: (path: string) => string): SquareLayout {
    const v4 = squareV4Layout(contract, url);
    const descriptor = v5Descriptor(contract, v4.roads, url);
    return {
        ...v4,
        id: 'v5',
        descriptor,
        hillPoint: contract.stations['hill'] ?? descriptor.spawnDefault,
        v5: { contract, url },
    };
}

/** Which preview square an admin asked for (`SquarePaintingService.wanted`). */
export type SquarePreview = 'v3' | 'v4' | 'v5';

/**
 * Which square this entry stands in.
 *
 * `wanted` is `SquarePaintingService.wanted()`: the gate is open, the toggle
 * is on, and the pair is not already known to be missing. `load` puts a
 * layout's art in the texture cache and says whether ALL of it arrived — the
 * scene's `ensureDistrictAssets` plus a `textures.exists` per layer. A
 * preview that did not arrive (not on the CDN, or the local base is down) is
 * reported through `markAvailability` and the shipped square loads instead,
 * so the worst a missing pair costs is one failed request a session.
 */
export async function pickSquareLayout(opts: {
    wanted: SquarePreview | null;
    /** Resolve the v3 preview's art paths elsewhere (`SquarePaintingService.url`'s local base). */
    art?: (path: string) => string;
    /** v4: its contract (null when it is not there) and its paths' resolver. */
    v4?: { contract(): Promise<SquareV4Contract | null>; url(path: string): string };
    /** v5: the same, for v5's contract. */
    v5?: { contract(): Promise<SquareV5Contract | null>; url(path: string): string };
    load(layout: SquareLayout): Promise<boolean>;
    markAvailability(available: boolean): void;
}): Promise<SquareLayout> {
    if (!opts.wanted) return SQUARE_LAYOUT;
    let candidate: SquareLayout;
    if (opts.wanted === 'v4') {
        const contract = opts.v4 ? await opts.v4.contract() : null;
        if (!contract || !opts.v4) {
            opts.markAvailability(false);
            return SQUARE_LAYOUT;
        }
        candidate = squareV4Layout(contract, opts.v4.url);
    } else if (opts.wanted === 'v5') {
        const contract = opts.v5 ? await opts.v5.contract() : null;
        if (!contract || !opts.v5) {
            opts.markAvailability(false);
            return SQUARE_LAYOUT;
        }
        candidate = squareV5Layout(contract, opts.v5.url);
    } else {
        candidate = opts.art ? withArtUrls(SQUARE_V3_LAYOUT, opts.art) : SQUARE_V3_LAYOUT;
    }
    const arrived = await opts.load(candidate);
    opts.markAvailability(arrived);
    return arrived ? candidate : SQUARE_LAYOUT;
}

/**
 * A layout whose paintings (and the river read off one) load from `url(path)`
 * instead of the CDN path. The loader and `mountPaintedWater` both pass an
 * absolute URL through `AssetService.getAssetUrl` untouched. The map JSON is
 * the app's own file and stays where it is.
 */
export function withArtUrls(layout: SquareLayout, url: (path: string) => string): SquareLayout {
    const { descriptor, river } = layout;
    return {
        ...layout,
        descriptor: {
            ...descriptor,
            ...(descriptor.image ? { image: url(descriptor.image) } : {}),
            ...(descriptor.imageAbove ? { imageAbove: url(descriptor.imageAbove) } : {}),
        },
        river: { ...river, imageUrl: url(river.imageUrl) },
    };
}
