import { HUB_AMBIENT_PROPS } from '../../../../core/scenes/hub-props/hub-ambient-props';
import type { HubAmbientProp } from '../../../../core/scenes/hub-props/hub-ambient-props';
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
    v4AmbientProps,
    v4Descriptor,
    v4GateTrigger,
    v4Pois,
    v4Presence,
    v4PresenceAnchors,
    v4Roads,
    v4StageGate,
    v4JirachiStone,
    v4Stations,
} from './square-v4-layout';
import type { SquareV4Contract } from './square-v4-contract';
import { contractTownsfolk, v5Colliders, v5Descriptor, v5Stations } from './square-v5-layout';
import type { SquareV5Contract } from './square-v5-contract';
import type { SquareV5Atlas } from './square-v5-atlas';
import type { DistrictDescriptor } from '../../../../core/scenes/district-kit/district-descriptor';
import type { MapPoint, MapRect } from '../../../../core/scenes/district-kit/district-map';
import type { DistrictStationDef } from '../../../../core/scenes/district-kit/district-stations';
import type { PaintedWaterSpec } from '../../../../core/scenes/district-kit/district-painted-water';

/**
 * Which Pokémon Square a visit stands in, as data (doc 42 §13).
 *
 * Square v5 (owner-approved 2026-10-23) is the square every player stands
 * in: built from its art contract on the CDN (`square-v5-layout.ts`, on v4's
 * tables in `square-v4-layout.ts`). `SQUARE_LAYOUT` is the square before it
 * (`5327.png`), built straight from the tables every spec measures
 * (`SQUARE_STATIONS`, `SQUARE_ROADS`, `SQUARE_RIVER`, `SQUARE_POIS`,
 * `SQUARE_LIGHTING`, `HUB_AMBIENT_PROPS`). It stays for two reasons: it is
 * where an entry lands when v5's contract or art does not arrive
 * (`pickSquareLayout`), and its px are the wire's coordinate space, which
 * v5's presence map crosses into and back (`square-presence.ts`).
 *
 * Both draw 1:1 at the same zoom, so nothing here scales: what differs is
 * where things are, how presence crosses between the two, and what only v5
 * has — a gate opened by walking into it, a notice board painted into the
 * art, and its contract's lamps, objects, windows, plants and light map.
 *
 * Phaser-free, like the tables it reads, so a spec imports it whole.
 */
export interface SquareLayout {
    readonly id: 'shipped' | 'v4' | 'v5';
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
    /**
     * Where Jirachi sleeps on the crossroads stone through its Week, and
     * where the Week's scenes stage it (`SQUARE_JIRACHI_STONE`,
     * `v4JirachiStone`): never on the visitor, a keeper or a townsfolk.
     */
    readonly jirachiStone: MapPoint;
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
    /**
     * Where a story stages "the gate" (every `waypoint('gate')`): inside
     * `gateTrigger`, where Set Out opens (`v4StageGate`). Absent: the gate
     * station, which stands inside its own step-in zone (`gate-step-in.ts`).
     */
    readonly stageGate?: MapPoint;
    /** The notice board is painted into the art: no `Mission_Board` prop. */
    readonly boardPainted: boolean;
    /**
     * v4's art contract and where its files resolve: the scene stands up its
     * lamps, ambient animations and sleeper from it. Absent on the others.
     */
    readonly v4?: { readonly contract: SquareV4Contract; url(path: string): string };
    /**
     * v5's contract (the same object as `v4.contract`, which v5 extends): the
     * scene stands its objects, windows, plants and light map up from it.
     */
    readonly v5?: {
        readonly contract: SquareV5Contract;
        url(path: string): string;
        /** Every object, window and plant sheet in one png (`square-v5-atlas.ts`); null, each loads alone. */
        readonly atlas: SquareV5Atlas | null;
    };
}

/** The evening hill's first-pass point, near the spring's rise (A1-6). */
export const SQUARE_HILL_POINT: MapPoint = { x: 140, y: 150 };

/**
 * Jirachi on the shipped square's crossroads stone: a step south of its
 * centre (`SQUARE_POIS`' 'crossroads'), so the visitor on its north rim and
 * the stone's own prompt keep their places.
 */
export const SQUARE_JIRACHI_STONE: MapPoint = (() => {
    const stone = SQUARE_POIS.find(poi => poi.id === 'crossroads');
    if (!stone) throw new Error('square: no crossroads stone in SQUARE_POIS');
    return { x: stone.x, y: stone.y + 6 };
})();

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
    jirachiStone: SQUARE_JIRACHI_STONE,
    hillPoint: SQUARE_HILL_POINT,
    roadRearmDistance: ROAD_REARM_DISTANCE,
    townsfolk: rows => rows,
    presence: IDENTITY_PRESENCE,
    paintedRiver: true,
    boardPainted: false,
};

/**
 * Where a story stages "the gate" on this square (`waypoint('gate')`): the
 * layout's mark inside the strip Set Out opens on (`stageGate`), else the
 * gate station's live point (`gateStation`), which stands inside its own
 * step-in zone (`gate-step-in.ts`). Null when the map has neither. One rule
 * for the scene (`HubWorldScene.storyWaypoint`) and the ground audit's
 * stand-in (`square-stage-cases.ts`), so the two cannot put the gate in
 * different places (owner R8, point 163).
 */
export function storyGatePoint(layout: Pick<SquareLayout, 'stageGate'>, gateStation: MapPoint | null): MapPoint | null {
    const point = layout.stageGate ?? gateStation;
    return point ? { x: point.x, y: point.y } : null;
}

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
        jirachiStone: v4JirachiStone(contract),
        hillPoint: contract.stations['hill'] ?? descriptor.spawnDefault,
        roadRearmDistance: ROAD_REARM_DISTANCE,
        // The shipped square's whole cast (owner 2026-10-23), the contract's
        // spots where it names them (`contractTownsfolk`).
        townsfolk: rows => contractTownsfolk(contract, rows, presence),
        presence,
        gateTrigger: v4GateTrigger(contract),
        stageGate: v4StageGate(contract),
        boardPainted: true,
        v4: { contract, url },
    };
}

/**
 * Square v5, from its contract (`square-v5-layout.ts`): v4's square on v5's
 * points, with no above layer, the light map's lighting profile and v5's
 * own extras (`v5`).
 */
export function squareV5Layout(
    contract: SquareV5Contract,
    url: (path: string) => string,
    atlas: SquareV5Atlas | null = null,
): SquareLayout {
    // The counter fronts the contract's colliders miss (`v5Colliders`) and
    // the stations the app stands elsewhere (`v5Stations`: the Kecleon
    // brothers' pixel), on every reader of the layout's contract: the
    // physics' map, the stations, presence, the cast's ground.
    const ground: SquareV5Contract = { ...contract, colliders: v5Colliders(contract), stations: v5Stations(contract) };
    const v4 = squareV4Layout(ground, url);
    const descriptor = v5Descriptor(ground, v4.roads, url);
    return {
        ...v4,
        id: 'v5',
        descriptor,
        hillPoint: ground.stations['hill'] ?? descriptor.spawnDefault,
        v5: { contract: ground, url, atlas },
    };
}

/**
 * What became of a layout's art: all of it is in the texture cache, some of it
 * is not there, or nothing was heard of it and the wait was given up.
 */
export type SquareArrival = 'arrived' | 'missing' | 'unanswered';

/**
 * Which square this entry stands in: v5 when it arrives, else the shipped one.
 *
 * `wanted` is `SquarePaintingService.wanted()`: false only once v5 is known
 * to be missing this session (or a test chose the shipped square). `load`
 * puts a layout's art in the texture cache and says whether ALL of it
 * arrived: the scene's `ensureDistrictAssets` plus a `textures.exists` per
 * layer. A v5 that did not arrive (its contract or painting not on the CDN,
 * or not readable) is reported through `markAvailability` and the shipped
 * square loads instead, so the worst a missing v5 costs is one failed
 * request a session. Art nobody answered for proves nothing about the CDN:
 * the shipped square this time, and the next entry asks again.
 */
export async function pickSquareLayout(opts: {
    wanted: boolean;
    /** v5: its contract (null when it is not there), its atlas (null when there is none) and its paths' resolver. */
    v5: { contract(): Promise<SquareV5Contract | null>; atlas?(): Promise<SquareV5Atlas | null>; url(path: string): string };
    load(layout: SquareLayout): Promise<SquareArrival>;
    markAvailability(available: boolean): void;
    reportUnanswered(): void;
}): Promise<SquareLayout> {
    if (!opts.wanted) return SQUARE_LAYOUT;
    const contract = await opts.v5.contract();
    if (!contract) {
        opts.markAvailability(false);
        return SQUARE_LAYOUT;
    }
    const candidate = squareV5Layout(contract, opts.v5.url, (await opts.v5.atlas?.()) ?? null);
    const arrival = await opts.load(candidate);
    if (arrival === 'unanswered') opts.reportUnanswered();
    else opts.markAvailability(arrival === 'arrived');
    return arrival === 'arrived' ? candidate : SQUARE_LAYOUT;
}
