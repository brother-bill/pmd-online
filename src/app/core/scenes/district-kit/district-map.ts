import { GROUND_TIMBER } from '../../../shared/lib/home-draw/yard-ground';
import type { GroundSurface } from '../../../shared/lib/home-draw/yard-ground';
/**
 * Reading an outdoor map (doc 32 §2, H1).
 *
 * Every number an outdoor scene needs comes off the Tiled JSON, and NONE of
 * it needs Phaser: this file is plain functions over the raw map so the same
 * reader serves the hub (whose object layers arrive as a
 * `Phaser.Tilemaps.ObjectLayer`), the district scenes (which read the JSON
 * straight out of the tilemap cache) and a spec (which can `import` a map and
 * assert on what was read).
 *
 * Two map shapes are supported, though the town now ships only the second:
 *
 * - **the tile-layer shape** — `tilelayer`s drawn through a tileset image
 *   ("Below Player", "World (Collide)", "Above Player"). The west road and
 *   then the square were the last of these; W5a moved the road onto doc
 *   33's painted camps and #1887 (2026-10-12) made the square one painting.
 *   The reader keeps it so a tile map can still be drawn;
 * - **the district shape** — an `imagelayer` below the player, optionally a
 *   second one above it, at whatever grid the painting was authored on.
 *   The painting IS the map (doc 32 §2): art layers are the identity
 *   transform, so `tilewidth` is authoring metadata and every object layer
 *   is read in WORLD PIXELS. Nothing here multiplies by a tile size.
 *
 * `animLayers` is a map property carrying the strip a district animates (the
 * Landing's 10-frame sea). H1 parses and exposes it; H3 draws it.
 */

/** A Tiled custom property, as both Tiled and Phaser hand them over. */
export interface TiledPropertyLike {
    name: string;
    type?: string;
    value?: unknown;
}

/**
 * One Tiled object. Shaped to accept BOTH the raw JSON and Phaser's
 * `Phaser.Types.Tilemaps.TiledObject` — hence every field optional.
 */
export interface TiledObjectLike {
    name?: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    rotation?: number;
    visible?: boolean;
    text?: unknown;
    template?: unknown;
    polygon?: unknown;
    polyline?: unknown;
    gid?: number;
    ellipse?: boolean;
    point?: boolean;
    properties?: TiledPropertyLike[] | Record<string, unknown> | unknown;
}

/** An object layer — `Phaser.Tilemaps.ObjectLayer` satisfies this. */
export interface TiledObjectLayerLike {
    objects?: TiledObjectLike[];
}

export interface TiledLayerJson extends TiledObjectLayerLike {
    name: string;
    type: string;
    /** `imagelayer` art path, relative to the asset CDN root. */
    image?: string;
    visible?: boolean;
    opacity?: number;
    x?: number;
    y?: number;
    offsetx?: number;
    offsety?: number;
    properties?: TiledPropertyLike[];
}

export interface TiledMapJson {
    width: number;
    height: number;
    tilewidth: number;
    tileheight: number;
    layers: TiledLayerJson[];
    properties?: TiledPropertyLike[];
}

export interface MapPoint {
    x: number;
    y: number;
}

export interface MapRect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/**
 * The two collider shapes an outdoor map may carry — a Tiled ellipse becomes
 * an Arcade circle body (`setCircle`), everything else an AABB. Same pair the
 * hub has built since doc 08, named so a fixture can be frozen from it
 * (`emit:map-obstacles`).
 */
export type ColliderSpec =
    | { kind: 'rect'; x: number; y: number; w: number; h: number }
    | { kind: 'circle'; cx: number; cy: number; r: number };

/** A named object with its custom properties flattened. */
export interface DistrictObject extends MapPoint {
    name: string;
    props: Record<string, string | number | boolean>;
}

/**
 * A second sheet drawn at a `TexLoc` offset over a region of the painting
 * (doc 32 §2) — the Landing's sea band. Carried verbatim from the map so H3
 * can mount it without re-deriving anything.
 */
export interface DistrictAnimLayer {
    name: string;
    sheet: string;
    sheetSize: [number, number];
    region: MapRect;
    texOffset: { dx: number; dy: number };
    frames: number;
    frameLength: number;
    /** CDN-relative art for the strip. */
    image: string;
}

export interface DistrictMapData {
    widthPx: number;
    heightPx: number;
    /** Authoring grid — metadata for painted maps, real for tile layers. */
    tileWidth: number;
    tileHeight: number;
    /** `imagelayer` art below / above the player (CDN-relative), if any. */
    belowImage?: string;
    aboveImage?: string;
    /** `tilelayer` names in draw order (the plot shape). */
    tileLayers: string[];
    /** Raw obstacles, unchanged even when authored supports cover them. */
    rawColliders: readonly ColliderSpec[];
    groundSurfaces: readonly GroundSurface[];
    /** Indices into immutable raw geometry; old obstacle bytes stay unchanged. */
    supportableWater: readonly number[];
    /** This visit's successfully mounted supports, empty after retirement. */
    activeGroundSurfaces: readonly GroundSurface[];
    /** Effective traversal AND placement geometry; raw until supports render. */
    colliders: ColliderSpec[];
    /** Exit rects by name, e.g. 'hub' / 'north_exit'. */
    exits: Map<string, MapRect>;
    /**
     * Every object on the "Stations" layer in map order. Names REPEAT on the
     * painted maps (the Guild Grounds has two `stump_table` points), which is
     * why this is a list and `anchors` is the by-name view.
     */
    stations: DistrictObject[];
    /** Stations by name; a repeated name keeps the LAST, as the hub's does. */
    anchors: Map<string, MapPoint>;
    npcs: DistrictObject[];
    decorations: DistrictObject[];
    animLayers: DistrictAnimLayer[];
    /**
     * The "Camp water" layer: open water a Friend Area's swimmers may stand
     * in on a camp visit (doc 65 §5). Nothing else reads it — the zone's own
     * collision, and so its walkability, is the `obstacles` layer's.
     */
    campWater: MapRect[];
    /** `music` map property — the PMDO track name, for reference. */
    music?: string;
    /** `source` map property — which .rsground this was converted from. */
    source?: string;
}

/** Tiled's default ellipse radius when a map ships one with no width. */
const DEFAULT_ELLIPSE_RADIUS = 32;

/** Exit rects default to the plot's 12×64 door when a rect has no size. */
const DEFAULT_EXIT_W = 12;
const DEFAULT_EXIT_H = 64;

/** Custom properties as a flat record — Tiled's array form and Phaser's. */
export function propsOf(object: TiledObjectLike): Record<string, string | number | boolean> {
    const raw = object.properties;
    const out: Record<string, string | number | boolean> = {};
    if (Array.isArray(raw)) {
        for (const property of raw as TiledPropertyLike[]) {
            const value = property?.value;
            if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
                out[property.name] = value;
            }
        }
    } else if (raw && typeof raw === 'object') {
        // Phaser flattens object properties into a record on some paths
        for (const [name, value] of Object.entries(raw as Record<string, unknown>)) {
            if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
                out[name] = value;
            }
        }
    }
    return out;
}

/**
 * Colliders from an `obstacles` object layer. The ONE place the
 * ellipse→circle rule lives; the hub, the plot, every district and the
 * offline reach fixture all read it from here.
 */
export function collidersFrom(layer?: TiledObjectLayerLike | null): ColliderSpec[] {
    const out: ColliderSpec[] = [];
    for (const object of layer?.objects ?? []) {
        const x = object.x ?? 0;
        const y = object.y ?? 0;
        const width = object.width ?? 0;
        const height = object.height ?? 0;
        if (object.ellipse) {
            const r = width ? width / 2 : DEFAULT_ELLIPSE_RADIUS;
            out.push({ kind: 'circle', cx: x + r, cy: y + r, r });
        } else {
            out.push({ kind: 'rect', x, y, w: width, h: height });
        }
    }
    return out;
}

/**
 * Named point anchors from an object layer (the "Stations" contract, doc 08):
 * a point named by key overrides a scene's hardcoded default. Rounded,
 * because every consumer compares them against sprite pixels.
 */
export function anchorPointsFrom(layer?: TiledObjectLayerLike | null): Map<string, MapPoint> {
    const out = new Map<string, MapPoint>();
    for (const object of layer?.objects ?? []) {
        if (!object.name || typeof object.x !== 'number' || typeof object.y !== 'number') continue;
        out.set(object.name, { x: Math.round(object.x), y: Math.round(object.y) });
    }
    return out;
}

/** Every named object on a layer, in map order, with its properties. */
export function objectsFrom(layer?: TiledObjectLayerLike | null): DistrictObject[] {
    const out: DistrictObject[] = [];
    for (const object of layer?.objects ?? []) {
        if (typeof object.x !== 'number' || typeof object.y !== 'number') continue;
        out.push({
            name: object.name ?? '',
            x: Math.round(object.x),
            y: Math.round(object.y),
            props: propsOf(object),
        });
    }
    return out;
}

/**
 * The four ways a player can be walking when they come through a door — the
 * direction they head INTO the map, not the edge they came from.
 */
export type Facing = 'N' | 'S' | 'E' | 'W';

/**
 * How far from a map edge a marker still counts as being ON it.
 *
 * The walk-up radius is the game's own "you are at this thing" distance, so a
 * marker within one of an edge is that edge's door. It separates the shipped
 * ones by a wide margin either way: the district gates sit 12–24px out, and the
 * nearest thing that must NOT resolve (`entrance_center`, the crossroads point
 * five maps carry) is 140px out at its closest. See
 * `BALANCE.walkUpPromptRadiusPx`, which this deliberately tracks.
 */
const EDGE_SLACK_PX = 56;

/**
 * Which way a player walks when they enter here — or null when this marker is
 * not an edge door at all (doc 32 §6; `station-reach.ts`'s lane oracle).
 *
 * A Stations point carries no direction and an Exits rect carries no direction,
 * which is why the reach harness could only ever ask "reachable from
 * somewhere". But the direction does not need authoring: it is a fact about the
 * geometry. A marker hard against the west edge is the west gate, and everyone
 * who comes through it is walking east. Deriving it beats adding a Tiled
 * property, which would mean re-cutting eleven maps to carry a number that
 * could then contradict where the marker actually is.
 *
 * Two kinds of marker correctly get null, and neither is a gap:
 *
 * - **Interior doors.** `entrance_post_office` is a door into a BUILDING, and
 *   `entrance_center` is a crossroads. Neither is a way into the map, so
 *   neither has an inward direction to give.
 * - **Terrain maps whose playable area stops short of the canvas.** The seven
 *   base terrains put their exits on a full-width trigger band inside a
 *   scenery border (forest's is 80px in) and drop the player at a `spawn` in
 *   the middle of the map rather than at an edge. There is no lane to walk
 *   there, so there is nothing for a null to hide.
 *
 * Ties cannot happen on a real map — a marker equidistant from two edges is in
 * a corner and is not a door — and the first-listed wins if they ever do.
 */
export function edgeFacing(point: MapPoint, mapW: number, mapH: number): Facing | null {
    const gaps: [Facing, number][] = [
        // Hard against the west edge → you walk east, and so on round.
        ['E', point.x],
        ['W', mapW - point.x],
        ['S', point.y],
        ['N', mapH - point.y],
    ];
    let best: [Facing, number] = gaps[0];
    for (const gap of gaps) if (gap[1] < best[1]) best = gap;
    return best[1] <= EDGE_SLACK_PX ? best[0] : null;
}

/** Exit trigger rects by name from an "Exits" object layer. */
/** Every sized rect object on a layer, in map order. */
export function rectsFrom(layer?: TiledObjectLayerLike | null): MapRect[] {
    const out: MapRect[] = [];
    for (const object of layer?.objects ?? []) {
        if (typeof object.x !== 'number' || typeof object.y !== 'number') continue;
        if (!object.width || !object.height) continue;
        out.push({ x: object.x, y: object.y, w: object.width, h: object.height });
    }
    return out;
}

export function exitRectsFrom(layer?: TiledObjectLayerLike | null): Map<string, MapRect> {
    const out = new Map<string, MapRect>();
    for (const object of layer?.objects ?? []) {
        if (!object.name || typeof object.x !== 'number' || typeof object.y !== 'number') continue;
        out.set(object.name, {
            x: object.x,
            y: object.y,
            w: object.width ?? DEFAULT_EXIT_W,
            h: object.height ?? DEFAULT_EXIT_H,
        });
    }
    return out;
}

/**
 * Nearest item within `radius`, or null — the walk-up prompt's rule on every
 * outdoor map (hub `updateStationPrompt` / plot `updatePrompt`). Plain
 * `Math.hypot` rather than `Phaser.Math.Distance.Between` so the rule can be
 * unit-tested without booting Phaser; the two are the same function.
 *
 * An item may carry a `reachPx` of its own, smaller than `radius`: it is
 * offered only that close (`walkUpReach`). The square's bulletin board does
 * (owner playtest 2026-11-22: its prompt reached the gate at the east edge).
 */
export function nearestWithin<T extends MapPoint & { readonly reachPx?: number }>(
    x: number,
    y: number,
    radius: number,
    items: readonly T[],
): T | null {
    let nearest: T | null = null;
    let nearestDist = radius;
    for (const item of items) {
        const dist = Math.hypot(item.x - x, item.y - y);
        if (dist >= walkUpReach(item, radius)) continue;
        if (dist < nearestDist) {
            nearest = item;
            nearestDist = dist;
        }
    }
    return nearest;
}

/**
 * How near a walk-up target offers itself: its own `reachPx` where it has
 * one, never more than `radius` (the map's, `BALANCE.walkUpPromptRadiusPx`).
 */
export function walkUpReach(item: { readonly reachPx?: number }, radius: number): number {
    const own = item.reachPx;
    return own !== undefined && Number.isFinite(own) && own > 0 ? Math.min(own, radius) : radius;
}

/**
 * How far above a walk-up target its label sits, in world px, and how far
 * above the player's own head when the label names no target.
 *
 * 30 is where the always-on station names hung before the walk-up prompt
 * became the only label: a 12px box with `origin(0.5, 1)` there clears an
 * idling keeper's head. 24 is the player's, unchanged — a shorter lift,
 * because a walker has no sign above them to clear.
 */
export const PROMPT_LIFT_PX = { target: 30, player: 24 } as const;

/**
 * Where the one walk-up label goes this frame.
 *
 * Over the THING it names when it names one — a counter, a door, the dungeon
 * gate — and over the player only when it does not (the plot's "stand up",
 * its interior verbs, a yard stool). Two labels for one interaction is the
 * bug this replaces: the square drew a name over every counter permanently
 * AND `[E] <name>` over the player's head once you were near one, so walking
 * up to Persian printed "Persian Bank" twice, overlapping.
 */
export function promptPosition(anchor: (MapPoint & { readonly labelLiftPx?: number }) | null, player: MapPoint): MapPoint {
    return anchor
        ? { x: anchor.x, y: anchor.y - (anchor.labelLiftPx ?? PROMPT_LIFT_PX.target) }
        : { x: player.x, y: player.y - PROMPT_LIFT_PX.player };
}

/** One map-level custom property as a string. */
function mapProperty(json: TiledMapJson, name: string): string | undefined {
    const value = json.properties?.find(property => property.name === name)?.value;
    return typeof value === 'string' ? value : undefined;
}

/**
 * The `animLayers` map property: a JSON array, stringified, because Tiled has
 * no list property type. A malformed value is ignored rather than fatal — a
 * district with no sea is still a district.
 */
export function parseAnimLayers(json: TiledMapJson): DistrictAnimLayer[] {
    const raw = mapProperty(json, 'animLayers');
    if (!raw) return [];
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        console.warn('[District] animLayers is not JSON — ignoring');
        return [];
    }
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((layer): layer is DistrictAnimLayer => {
        const candidate = layer as Partial<DistrictAnimLayer> | null;
        return (
            !!candidate &&
            typeof candidate.name === 'string' &&
            typeof candidate.image === 'string' &&
            typeof candidate.frames === 'number' &&
            !!candidate.region
        );
    });
}

/** Where a layer's frames are drawn, and how big they are. */
export interface AnimLayerPlacement {
    /** Top-left of frame 0 in world px. */
    x: number;
    y: number;
    frameWidth: number;
    frameHeight: number;
    frames: number;
    /**
     * Problems worth saying out loud: a sheet whose height does not divide
     * into `frames` frames, or a frame that does not cover its region.
     */
    warnings: string[];
}

/**
 * Read a layer's geometry — pure, so a spec can judge the map's own numbers
 * without booting Phaser.
 */
export function animLayerPlacement(layer: DistrictAnimLayer): AnimLayerPlacement {
    const frameWidth = layer.region.w;
    const frameHeight = layer.region.h;
    // `-0` is a real value that compares equal to 0 and prints as "-0" — in a
    // sprite position it is harmless and in a diff it is a red herring.
    const negate = (value: number): number => (value === 0 ? 0 : -value);
    const x = negate(layer.texOffset?.dx ?? 0);
    const y = negate(layer.texOffset?.dy ?? 0);
    const warnings: string[] = [];

    const [sheetW, sheetH] = layer.sheetSize ?? [0, 0];
    if (sheetH && sheetH !== frameHeight * layer.frames) {
        warnings.push(
            `sheet is ${sheetW}×${sheetH} but ${layer.frames} frames of ` +
                `${frameWidth}×${frameHeight} need ${frameHeight * layer.frames}px of height`,
        );
    }
    if (x !== layer.region.x || y !== layer.region.y) {
        warnings.push(
            `frame lands at (${x},${y}) but the region starts at ` +
                `(${layer.region.x},${layer.region.y}) — the strip would overhang`,
        );
    }
    return { x, y, frameWidth, frameHeight, frames: layer.frames, warnings };
}

function objectLayer(json: TiledMapJson, name: string): TiledObjectLayerLike | undefined {
    return json.layers.find(layer => layer.name === name && layer.type === 'objectgroup');
}

/** Invalid authoring fails closed as one layer; no rounding, clipping or guessed styles. */
export function readGroundSurfaces(json: TiledMapJson): readonly GroundSurface[] {
    const layers = json.layers.filter(layer => layer.name === 'Ground Surfaces');
    if (!layers.length) return Object.freeze([]);
    const width = json.width * json.tilewidth;
    const height = json.height * json.tileheight;
    if (layers.length !== 1 || layers[0].type !== 'objectgroup' ||
        !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 ||
        layers[0].visible === false || (layers[0].opacity ?? 1) !== 1 ||
        (layers[0].offsetx ?? 0) !== 0 || (layers[0].offsety ?? 0) !== 0 ||
        (layers[0].x ?? 0) !== 0 || (layers[0].y ?? 0) !== 0 ||
        !Array.isArray(layers[0].objects)) return Object.freeze([]);
    const result: GroundSurface[] = [];
    for (const object of layers[0].objects ?? []) {
        if (!object || typeof object !== 'object') return Object.freeze([]);
        const { x, y, width: w, height: h } = object;
        const props = propsOf(object);
        if (![x, y, w, h].every(Number.isSafeInteger) || x === undefined || y === undefined || w === undefined || h === undefined ||
            x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > width || y + h > height ||
            object.ellipse || object.point || object.polygon || object.polyline || object.text || object.template || object.gid !== undefined ||
            (object.rotation ?? 0) !== 0 || object.visible === false ||
            props['style'] !== 'wood-deck' || props['sheet'] !== GROUND_TIMBER.sheet) return Object.freeze([]);
        result.push(Object.freeze({ x, y, w, h, style: 'wood-deck', sheet: GROUND_TIMBER.sheet }));
    }
    return Object.freeze(result);
}

/** Explicit opt-in only: unknown/duplicate labels and every ellipse remain protected. */
export function supportableWaterIndices(json: TiledMapJson): readonly number[] {
    const layers = json.layers.filter(layer => layer.name === 'obstacles');
    if (layers.length !== 1 || layers[0].type !== 'objectgroup') return Object.freeze([]);
    return Object.freeze((layers[0].objects ?? []).flatMap((object, index) => {
        const labels = Array.isArray(object.properties)
            ? object.properties.filter(property => property.name === 'ground').map(property => property.value)
            : [propsOf(object)['ground']];
        return !object.ellipse && !object.point && !object.polygon && !object.polyline && !object.text && !object.template && object.gid === undefined &&
            (object.rotation ?? 0) === 0 && object.visible !== false &&
            [object.x, object.y, object.width, object.height].every(Number.isSafeInteger) &&
            (object.width ?? 0) > 0 && (object.height ?? 0) > 0 &&
            labels.length === 1 && labels[0] === 'supportable-water' ? [index] : [];
    }));
}

/**
 * Read a whole outdoor map. The result is everything an outdoor scene needs
 * and nothing it does not — no Phaser objects are made here, so the same call
 * serves the scene and the spec.
 */
export function readDistrictMap(json: TiledMapJson): DistrictMapData {
    const imageLayers = json.layers.filter(layer => layer.type === 'imagelayer');
    const below = imageLayers.find(layer => layer.name === 'Below Player') ?? imageLayers[0];
    const above = imageLayers.find(layer => layer.name === 'Above Player');
    const rawColliders = Object.freeze(collidersFrom(objectLayer(json, 'obstacles')).map(collider => Object.freeze(collider)));
    return {
        widthPx: json.width * json.tilewidth,
        heightPx: json.height * json.tileheight,
        tileWidth: json.tilewidth,
        tileHeight: json.tileheight,
        belowImage: below?.image,
        aboveImage: above?.image,
        tileLayers: json.layers.filter(layer => layer.type === 'tilelayer').map(layer => layer.name),
        rawColliders,
        groundSurfaces: readGroundSurfaces(json),
        supportableWater: supportableWaterIndices(json),
        activeGroundSurfaces: Object.freeze([]),
        colliders: rawColliders.map(collider => ({ ...collider })),
        exits: exitRectsFrom(objectLayer(json, 'Exits')),
        stations: objectsFrom(objectLayer(json, 'Stations')),
        anchors: anchorPointsFrom(objectLayer(json, 'Stations')),
        npcs: objectsFrom(objectLayer(json, 'NPCs')),
        decorations: objectsFrom(objectLayer(json, 'Decorations')),
        animLayers: parseAnimLayers(json),
        campWater: rectsFrom(objectLayer(json, 'Camp water')),
        music: mapProperty(json, 'music'),
        source: mapProperty(json, 'source'),
    };
}
