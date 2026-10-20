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
import { belowTextureKey } from '../district/district-descriptor';
import type { DistrictDescriptor, DistrictExit } from '../district/district-descriptor';
import type { MapPoint, MapRect, TiledLayerJson, TiledMapJson, TiledObjectLike } from '../district/district-map';
import type { DistrictStationDef } from '../district/district-stations';
import type { PaintedWaterSpec } from '../district/district-painted-water';
import type {
    BuildingShadow,
    GroundPool,
    LightingProfile,
    WindowSeed,
} from '../../../shared/lib/lighting/lighting.types';
import {
    SQUARE_V2_PAINTING,
    SQUARE_V2_PAINTING_ABOVE,
    SQUARE_V2_SCALE,
} from '../../../shared/config/square-painting.config';

/**
 * Which Pokémon Square a visit stands in, as data (doc 42 §13, owner
 * 2026-10-20).
 *
 * Two of them, and only ONE is authored: `SQUARE_LAYOUT` is the shipped
 * square, built straight from the tables every spec measures
 * (`SQUARE_STATIONS`, `SQUARE_ROADS`, `SQUARE_RIVER`, `SQUARE_POIS`,
 * `SQUARE_LIGHTING`, `HUB_AMBIENT_PROPS`), and `SQUARE_V2_LAYOUT` is that
 * square with every coordinate, width and height multiplied by
 * `SQUARE_V2_SCALE` — exactly doc 42 §13b's contract for the repaint ("no
 * crop, padding, recentering, moving a counter, widening a lane or adding
 * buildings"). A station moved in the authored table moves in both, so the
 * two cannot drift; `square-layout.spec.ts` holds the derived one to §13b's
 * landmark table.
 *
 * What is NOT scaled is what belongs to the sprites rather than the map: the
 * camera zoom (the repaint is drawn 1:1 like every painting, so a Pokémon is
 * smaller against it — the point of native density), the walk-up prompt
 * radius, walking speed, ghost interpolation, text sizes. Distances that are
 * the MAP's (how far off a shut road its line re-arms) scale with it.
 *
 * Phaser-free, like the tables it reads, so a spec imports it whole.
 */
export interface SquareLayout {
    /** 1 for the shipped square; every map number below is the authored one × this. */
    readonly scale: number;
    readonly descriptor: DistrictDescriptor;
    readonly stations: readonly DistrictStationDef<SquareStationKey>[];
    readonly roads: readonly SquareRoad[];
    readonly river: PaintedWaterSpec;
    readonly pois: readonly SquarePoi[];
    readonly ambientProps: readonly HubAmbientProp[];
    /** Where the day's visitor stands (`VISITOR_POINT`). */
    readonly visitorPoint: MapPoint;
    /** The evening hill (doc 15 A1-6) when the map names no `hill` point. */
    readonly hillPoint: MapPoint;
    /** How far off a shut road's mouth its closed line re-arms. */
    readonly roadRearmDistance: number;
}

/** The evening hill's first-pass point, near the spring's rise (A1-6). */
export const SQUARE_HILL_POINT: MapPoint = { x: 140, y: 150 };

/** The shipped square: `5327.png`, 944×704, the tables as authored. */
export const SQUARE_LAYOUT: SquareLayout = {
    scale: 1,
    descriptor: HUB_DESCRIPTOR,
    stations: SQUARE_STATIONS,
    roads: SQUARE_ROADS,
    river: SQUARE_RIVER,
    pois: SQUARE_POIS,
    ambientProps: HUB_AMBIENT_PROPS,
    visitorPoint: VISITOR_POINT,
    hillPoint: SQUARE_HILL_POINT,
    roadRearmDistance: ROAD_REARM_DISTANCE,
};

// ─── the scaling, one shape at a time ───

/** A point in the authored square, in a square drawn `scale` times as big. */
export function scalePoint<T extends MapPoint>(point: T, scale: number): T {
    return { ...point, x: point.x * scale, y: point.y * scale };
}

/** A trigger or collider rect: exact, half pixels kept (doc 42 §13b). */
export function scaleRect(rect: MapRect, scale: number): MapRect {
    return { x: rect.x * scale, y: rect.y * scale, w: rect.w * scale, h: rect.h * scale };
}

/**
 * A rect that names PIXELS of the painting (a texture frame cut out of it):
 * each edge scaled exactly, then rounded to the nearest pixel, half upward —
 * §13b's rasterisation rule, so the cut lands on the boundary the art drew.
 */
export function scalePixelRect(rect: MapRect, scale: number): MapRect {
    const x = Math.round(rect.x * scale);
    const y = Math.round(rect.y * scale);
    return {
        x,
        y,
        w: Math.round((rect.x + rect.w) * scale) - x,
        h: Math.round((rect.y + rect.h) * scale) - y,
    };
}

function scaleWindow(seed: WindowSeed, scale: number): WindowSeed {
    const { x, y, width, height } = seed.opening;
    const opening = scalePixelRect({ x, y, w: width, h: height }, scale);
    return {
        ...seed,
        x: Math.round(seed.x * scale),
        y: Math.round(seed.y * scale),
        opening: { x: opening.x, y: opening.y, width: opening.w, height: opening.h },
        ...(seed.maxPixels === undefined ? {} : { maxPixels: Math.round(seed.maxPixels * scale * scale) }),
    };
}

function scalePool(pool: GroundPool, scale: number): GroundPool {
    return {
        ...scalePoint(pool, scale),
        ...(pool.width === undefined ? {} : { width: pool.width * scale }),
        ...(pool.height === undefined ? {} : { height: pool.height * scale }),
    };
}

function scaleShadow(shadow: BuildingShadow, scale: number): BuildingShadow {
    return {
        ...shadow,
        height: shadow.height * scale,
        points: shadow.points.map(point => scalePoint(point, scale)),
    };
}

/** The evening's pools, shadows and lit windows, on the scaled painting. */
export function scaleLighting(profile: LightingProfile, scale: number): LightingProfile {
    return {
        ...profile,
        ...(profile.pools ? { pools: profile.pools.map(pool => scalePool(pool, scale)) } : {}),
        ...(profile.buildingShadows
            ? { buildingShadows: profile.buildingShadows.map(shadow => scaleShadow(shadow, scale)) }
            : {}),
        ...(profile.windows ? { windows: profile.windows.map(seed => scaleWindow(seed, scale)) } : {}),
    };
}

function scaleStation<K extends string>(station: DistrictStationDef<K>, scale: number): DistrictStationDef<K> {
    const scaled = scalePoint(station, scale);
    if (station.sitter) {
        scaled.sitter = { ...station.sitter, dx: station.sitter.dx * scale, dy: station.sitter.dy * scale };
    }
    return scaled;
}

/** A station table (the daily visitor's row included) on the scaled square. */
export function scaleStations<K extends string>(
    stations: readonly DistrictStationDef<K>[],
    scale: number,
): DistrictStationDef<K>[] {
    return stations.map(station => scaleStation(station, scale));
}

/** The townsfolk, on the scaled square. A function, not a table: the scene's rows are a field a spec may replace. */
export function scaleTownsfolk(rows: readonly SquareTownsfolk[], scale: number): readonly SquareTownsfolk[] {
    return scale === 1 ? rows : rows.map(row => scalePoint(row, scale));
}

function scaleExit<E extends DistrictExit>(exit: E, scale: number): E {
    return exit.rect ? { ...exit, rect: scaleRect(exit.rect, scale) } : exit;
}

function scaleRoad(road: SquareRoad, scale: number): SquareRoad {
    return {
        ...road,
        exit: { ...road.exit, rect: scaleRect(road.exit.rect, scale) },
        returnSpawn: scalePoint(road.returnSpawn, scale),
        ...(road.forgottenSignOffsetX === undefined
            ? {}
            : { forgottenSignOffsetX: road.forgottenSignOffsetX * scale }),
        ...(road.signpost ? { signpost: scalePoint(road.signpost, scale) } : {}),
    };
}

function mapValues<V>(record: Record<string, V> | undefined, fn: (value: V) => V): Record<string, V> | undefined {
    if (!record) return undefined;
    return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, fn(value)]));
}

/**
 * The scaled square's descriptor: the geometry it carries, and new art.
 *
 * `cacheKey` is its own because Phaser's loader is keyed, not versioned (the
 * plot's note on `cacheKey`): under the square's key, `HubWorldScene-below`
 * already holds `5327.png` from an earlier visit and the repaint would never
 * load. The scene KEY is unchanged — interactable ids, presence and every
 * transition still name `HubWorldScene`.
 */
function scaleDescriptor(
    descriptor: DistrictDescriptor,
    scale: number,
    art: { cacheKey: string; image: string; imageAbove: string },
): DistrictDescriptor {
    return {
        ...descriptor,
        ...art,
        ...(descriptor.lighting ? { lighting: scaleLighting(descriptor.lighting, scale) } : {}),
        spawnDefault: scalePoint(descriptor.spawnDefault, scale),
        spawnFallbacks: mapValues(descriptor.spawnFallbacks, point => scalePoint(point, scale)),
        exits: mapValues(descriptor.exits, exit => scaleExit(exit, scale)) ?? {},
    };
}

/** The repaint's loader prefix: see `scaleDescriptor`. */
export const SQUARE_V2_CACHE_KEY = `${HUB_DESCRIPTOR.key}-v2`;

function scaledLayout(scale: number): SquareLayout {
    const descriptor = scaleDescriptor(HUB_DESCRIPTOR, scale, {
        cacheKey: SQUARE_V2_CACHE_KEY,
        image: SQUARE_V2_PAINTING,
        imageAbove: SQUARE_V2_PAINTING_ABOVE,
    });
    return {
        scale,
        descriptor,
        stations: scaleStations(SQUARE_STATIONS, scale),
        roads: SQUARE_ROADS.map(road => scaleRoad(road, scale)),
        river: {
            ...SQUARE_RIVER,
            textureKey: belowTextureKey(descriptor),
            imageUrl: SQUARE_V2_PAINTING,
            // The shoreline guard is one pixel at any density; the smallest
            // region worth keeping is an AREA, so it grows by the square.
            mask: { ...SQUARE_RIVER.mask, minRegionPx: Math.round(SQUARE_RIVER.mask.minRegionPx * scale * scale) },
            above: SQUARE_RIVER.above.map(rect => scalePixelRect(rect, scale)),
        },
        pois: SQUARE_POIS.map(poi => scalePoint(poi, scale)),
        ambientProps: HUB_AMBIENT_PROPS.map(prop => scalePoint(prop, scale)),
        visitorPoint: scalePoint(VISITOR_POINT, scale),
        hillPoint: scalePoint(SQUARE_HILL_POINT, scale),
        roadRearmDistance: ROAD_REARM_DISTANCE * scale,
    };
}

/** The native-density square: `square-v2.png` + `square-v2-above.png`, 1416×1056. */
export const SQUARE_V2_LAYOUT: SquareLayout = scaledLayout(SQUARE_V2_SCALE);

// ─── the map JSON ───

const scaledMaps = new WeakMap<TiledMapJson, TiledMapJson>();

function scaleObject(object: TiledObjectLike, scale: number): TiledObjectLike {
    const out: TiledObjectLike = { ...object };
    if (object.x !== undefined) out.x = object.x * scale;
    if (object.y !== undefined) out.y = object.y * scale;
    if (object.width !== undefined) out.width = object.width * scale;
    if (object.height !== undefined) out.height = object.height * scale;
    if (Array.isArray(object.polygon)) out.polygon = (object.polygon as MapPoint[]).map(point => scalePoint(point, scale));
    if (Array.isArray(object.polyline)) out.polyline = (object.polyline as MapPoint[]).map(point => scalePoint(point, scale));
    return out;
}

function scaleLayer(layer: TiledLayerJson, layout: SquareLayout): TiledLayerJson {
    const scale = layout.scale;
    // An image layer's own size rides on the raw JSON, outside the read type.
    const source: TiledLayerJson & { imagewidth?: number; imageheight?: number } = layer;
    const out = { ...source };
    for (const field of ['x', 'y', 'offsetx', 'offsety', 'imagewidth', 'imageheight'] as const) {
        const value = source[field];
        if (typeof value === 'number') out[field] = value * scale;
    }
    // The one painting the JSON names is the one this layout draws, so
    // `mountDistrictMap`'s "map draws X but descriptor loads Y" stays quiet.
    if (layer.type === 'imagelayer' && layer.image === HUB_DESCRIPTOR.image) out.image = layout.descriptor.image;
    if (layer.objects) out.objects = layer.objects.map(object => scaleObject(object, scale));
    return out;
}

/**
 * `square.json` for a layout: the shipped map itself at scale 1, and for the
 * repaint every collider, canopy rect and layer offset × the scale on a grid
 * of `tilewidth × scale` (16 → 24 px, so `widthPx` is 59 × 24 = 1416). The
 * map stays ONE file in the repo — a second, hand-kept copy of 706 rects is
 * exactly the drift §13b forbids — and this is cached per parsed JSON.
 */
export function squareMapJson(json: TiledMapJson, layout: SquareLayout): TiledMapJson {
    if (layout.scale === 1) return json;
    const cached = scaledMaps.get(json);
    if (cached) return cached;
    const scaled: TiledMapJson = {
        ...json,
        tilewidth: json.tilewidth * layout.scale,
        tileheight: json.tileheight * layout.scale,
        layers: json.layers.map(layer => scaleLayer(layer, layout)),
    };
    scaledMaps.set(json, scaled);
    return scaled;
}

/**
 * Which square this entry stands in.
 *
 * `wanted` is `SquarePaintingService.wanted()`: the gate is open, the toggle
 * is on, and the pair is not already known to be missing. `load` puts a
 * layout's art in the texture cache and says whether ALL of it arrived — the
 * scene's `ensureDistrictAssets` plus a `textures.exists` per layer. A
 * repaint that did not arrive (the operator has not uploaded it, #2215) is
 * reported through `markAvailability` and the shipped square loads instead,
 * so the worst a missing pair costs is one failed request a session.
 */
export async function pickSquareLayout(opts: {
    wanted: boolean;
    load(layout: SquareLayout): Promise<boolean>;
    markAvailability(available: boolean): void;
}): Promise<SquareLayout> {
    if (!opts.wanted) return SQUARE_LAYOUT;
    const arrived = await opts.load(SQUARE_V2_LAYOUT);
    opts.markAvailability(arrived);
    return arrived ? SQUARE_V2_LAYOUT : SQUARE_LAYOUT;
}
