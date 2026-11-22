import { HUB_DESCRIPTOR } from './square-stations';
import type { SquareRoad, SquareStationKey } from './square-stations';
import type { SquareTownsfolk } from './square-pois';
import type { SquarePresenceMap } from './square-presence';
import { rosterTownsfolk } from './square-roster';
import type { RosterGround } from './square-roster';
import type { SquareV4Contract } from './square-v4-contract';
import { v4Descriptor, v4JirachiStone } from './square-v4-layout';
import type { SquareV5Ambient, SquareV5Contract, SquareV5Object, SquareV5Plant, SquareV5Window } from './square-v5-contract';
import type { DistrictDescriptor } from '../../../../core/scenes/district-kit/district-descriptor';
import { ACTOR_TIE_BREAK, DISTRICT_LIGHTING_DEPTHS, districtPropDepth } from '../../../../core/scenes/district-kit/district-plumbing';
import type { MapPoint, MapRect } from '../../../../core/scenes/district-kit/district-map';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { LightSource } from '../../../../shared/lib/lighting/light-map';

/**
 * Pokémon Square v5 (owner 2026-10-23): v4's square from its contract, with
 * what the owner asked v5 to fix — depth, light, lit windows, plants, and
 * the whole cast standing in it. v4's tables (`square-v4-layout.ts`) do the
 * stations, roads, exits and presence on the contract's points unchanged;
 * this file adds v5's own.
 *
 * Depth. v4 drew one flat "above" painting at `DISTRICT_DEPTHS.above`, over
 * every walker, so Kangaskhan standing at the storage's mouth drew BEHIND the
 * storage roof. v5 has no above layer: each object is a sprite at
 * `districtPropDepth(footY)`, the rule every standing thing on the shipped
 * square sorts by, so a walker whose feet are below an object's foot row
 * draws in front of it and one above draws behind.
 *
 * Phaser-free: a spec builds a whole v5 square from a fixture.
 */

export const SQUARE_V5_PREFIX = 'feature/hub-world/square-v5';
export const SQUARE_V5_CONTRACT = 'square-v5.json';
/** Loader prefix: v5's art never stands in for v4's or 5327.png's. */
export const SQUARE_V5_CACHE_KEY = `${HUB_DESCRIPTOR.key}-v5`;
/** v5's contract-built map, in the tilemap cache under this. */
export const SQUARE_V5_MAP_KEY = 'square-v5:contract-map';

/**
 * The light map's depth: the top of the world band, over everything the world
 * draws (every y-sorted thing tops out near `actor` + 0.5, v4's tree crowns at
 * `above`, and a cutscene's pinned cast at 40 to 42), under the world's UI
 * (`stationLabel`: signposts; prompts and names above that).
 *
 * It was 40, halfway, which is exactly where the square's cutscenes pin their
 * cast (`CutsceneStage.spawn`'s `depth`). A tie is settled by the display
 * list, and a cast spawned after the night drew over it: Team Charm stood
 * daytime-bright among townsfolk in the dark (owner 2026-11-06). Anything a
 * script places between `above` and `stationLabel` is world, so the map takes
 * the whole band. It is `DISTRICT_LIGHTING_DEPTHS.lightMap`, the band every
 * zone's night light map shares.
 */
export const SQUARE_V5_LIGHT_MAP_DEPTH = DISTRICT_LIGHTING_DEPTHS.lightMap;

/**
 * How far under a walker on its own foot row an object sorts. A walker's
 * depth carries `ACTOR_TIE_BREAK` (0.002, about 3 px of rows), which on the
 * shipped square's 16 px rows only settled exact ties; v5's objects sort by
 * the PIXEL, so an object takes the same tie break minus this hair: a walker
 * whose feet are on its row or below draws in front, and one whose feet are
 * even a pixel above it draws behind. (Without it Sudowoodo, while his stall
 * stood here, feet at y 470,
 * drew over his own stall counter, foot row 472, which the art has hiding
 * his lower body.) Under one pixel's worth of rows (0.000625).
 */
export const SQUARE_V5_OBJECT_TIE = 0.0003;
/** A hair over its building: a window draws on the facade it is cut from. */
export const SQUARE_V5_WINDOW_LIFT = 0.0001;
/** A plant on an object's row draws after it, and before a walker on it. */
export const SQUARE_V5_PLANT_LIFT = 0.0001;

export function v5Descriptor(
    contract: SquareV5Contract,
    roads: readonly SquareRoad[],
    url: (path: string) => string,
): DistrictDescriptor {
    return {
        ...v4Descriptor(contract, roads, url),
        cacheKey: SQUARE_V5_CACHE_KEY,
        mapJson: SQUARE_V5_MAP_KEY,
        imageAbove: undefined,
        // The town's colour grade stays (the painting's dusk palette, the
        // actors' evening grade); its tint is the light map's ambient now.
        lighting: { lightMap: true },
    };
}

/** An object's depth: its foot row, by the pixel, against walkers (`SQUARE_V5_OBJECT_TIE`). */
export function v5ObjectDepth(object: Pick<SquareV5Object, 'footY'>): number {
    return districtPropDepth(object.footY) + ACTOR_TIE_BREAK - SQUARE_V5_OBJECT_TIE;
}

/**
 * The object a window is cut from: the one its `building` names, else the
 * front-most (largest `footY`) object whose sheet holds the window's corner
 * (`sizes` are the objects' sheet sizes once loaded; before that, the named
 * one only).
 */
export function v5WindowOwner(
    window: Pick<SquareV5Window, 'building' | 'x' | 'y'>,
    objects: readonly SquareV5Object[],
    sizes: ReadonlyMap<string, { width: number; height: number }> = new Map(),
): SquareV5Object | null {
    const named = objects.find(object => object.id === window.building);
    if (named) return named;
    let best: SquareV5Object | null = null;
    for (const object of objects) {
        const size = sizes.get(object.id);
        if (!size) continue;
        const holds = window.x >= object.x && window.y >= object.y && window.x < object.x + size.width && window.y < object.y + size.height;
        if (holds && (!best || object.footY > best.footY)) best = object;
    }
    return best;
}

/**
 * A window's depth: on its own `footY` when the art gives one (its
 * building's row), else its building's; either way lifted a hair over the
 * facade it is cut from. Alone, its light's row.
 */
export function v5WindowDepth(window: SquareV5Window, owner: SquareV5Object | null): number {
    if (window.footY !== undefined) return v5ObjectDepth({ footY: window.footY }) + SQUARE_V5_WINDOW_LIFT;
    return owner ? v5ObjectDepth(owner) + SQUARE_V5_WINDOW_LIFT : districtPropDepth(window.light.y);
}

/**
 * A plant's depth: its `footY` (else its base's row, `y + pivot.y`), a hair
 * after an object on the same row (the art's tie rule: objects first), and
 * still under a walker standing on that row.
 */
export function v5PlantDepth(plant: Pick<SquareV5Plant, 'y' | 'pivot' | 'footY'>): number {
    return v5ObjectDepth({ footY: plant.footY ?? plant.y + plant.pivot.y }) + SQUARE_V5_PLANT_LIFT;
}

/**
 * A counter whose front the contract's colliders stop short of, and the
 * rows they miss. Everywhere else on v5 a counter's collider ends on the
 * counter's own `footY` (the bank's, the Register's and the lampkeepers' at
 * 288, 288 and 504; Sudowoodo's stall's at 472 until it moved to the base),
 * so a walker coming up from
 * the south stops with its feet box (`walker-body.ts`, top edge at
 * `sprite.y`) on the counter's front edge.
 */
export interface SquareV5CounterFront {
    /** The counter as the contract places it; the fix holds only while it is still there. */
    readonly object: Pick<SquareV5Object, 'id' | 'x' | 'y' | 'footY'>;
    /** The counter's front face below the contract's colliders, world px. */
    readonly front: MapRect;
}

/**
 * Owner 2026-10-28: on v5 the player walked up INTO Kangaskhan Storage's
 * counter. The r5 export's colliders under it end at y 496 ([280,480,112,16])
 * while `storage-counter.png` (74×22 at (291,488)) draws its front face down
 * to row 508, its `footY` 509, so the feet box stood 13 px into the counter.
 * The appraisal dome's counter (90×53 at (604,471), front face x 623..674 to
 * row 523, `footY` 524) is short the same way by 4 px ([608,488,80,32] ends
 * at 520). Each `front` is that counter's front face, measured from its
 * sheet, from the collider's bottom to `footY`.
 *
 * Kecleon's counter needs nothing: its collider ([264,256,56,8], to 264)
 * already reaches past the counter's front (row 259).
 *
 * The contract is authored outside this repo; a re-export that carries
 * these rows makes a front redundant (an overlapping rect costs nothing),
 * and one that moves a counter drops its front with it.
 */
export const SQUARE_V5_COUNTER_FRONTS: readonly SquareV5CounterFront[] = [
    { object: { id: 'storage-counter', x: 291, y: 488, footY: 509 }, front: { x: 292, y: 496, w: 72, h: 13 } },
    { object: { id: 'dome-counter', x: 604, y: 471, footY: 524 }, front: { x: 623, y: 520, w: 52, h: 4 } },
];

/** v5's collision: the contract's colliders plus the counter fronts it misses (`SQUARE_V5_COUNTER_FRONTS`). */
export function v5Colliders(contract: Pick<SquareV5Contract, 'colliders' | 'objects'>): MapRect[] {
    const fronts = SQUARE_V5_COUNTER_FRONTS.filter(({ object }) =>
        contract.objects.some(o => o.id === object.id && o.x === object.x && o.y === object.y && o.footY === object.footY),
    ).map(({ front }) => front);
    return [...contract.colliders, ...fronts];
}

/**
 * A station the app stands somewhere other than the contract's point: where
 * the contract puts it (`at`; the nudge holds only while it is still there)
 * and where it stands instead (`to`).
 */
export interface SquareV5StationNudge {
    readonly key: SquareStationKey;
    readonly at: MapPoint;
    readonly to: MapPoint;
}

/**
 * Owner playtest 2026-11-20: "the kecleons in the shop in the pokemon
 * square, should both be moved 1 pixel to the right." The r5 export stands
 * the brothers at x 283 and 299 behind their counter; each stands a pixel
 * right of that. A station's point is where its keeper's sprite (and the
 * shadow under it) is drawn, where its walk-up prompt is anchored and
 * measured from, the no-stand spot the cast keeps off, and a presence anchor
 * (the shipped square's `SQUARE_STATIONS` moved the same pixel, so the wire
 * mapping between the two is unchanged), so moving the point moves all of it.
 * The counter's collider ([264,256,56,8]) is the counter's, not theirs.
 *
 * Like `SQUARE_V5_COUNTER_FRONTS`, the contract is authored outside this
 * repo: a re-export that already moved them (or moved them anywhere else)
 * drops the nudge rather than adding a second pixel.
 */
export const SQUARE_V5_STATION_NUDGES: readonly SquareV5StationNudge[] = [
    { key: 'shop', at: { x: 283, y: 237 }, to: { x: 284, y: 237 } },
    { key: 'tmshop', at: { x: 299, y: 237 }, to: { x: 300, y: 237 } },
];

/** v5's station points: the contract's, with `SQUARE_V5_STATION_NUDGES` applied where they still hold. */
export function v5Stations(contract: Pick<SquareV5Contract, 'stations'>): Record<string, MapPoint> {
    const stations: Record<string, MapPoint> = { ...contract.stations };
    for (const { key, at, to } of SQUARE_V5_STATION_NUDGES) {
        const point = stations[key];
        if (point && point.x === at.x && point.y === at.y) stations[key] = { ...point, x: to.x, y: to.y };
    }
    return stations;
}

/** The ground the cast may stand on: v4's or v5's contract alike. */
export function contractRosterGround(contract: SquareV4Contract): RosterGround {
    return {
        size: contract.size,
        colliders: contract.colliders,
        stations: Object.values(contract.stations),
        exits: Object.values(contract.exits),
        sleepers: [...(contract.sleeper ? [contract.sleeper] : []), v4JirachiStone(contract)],
    };
}

/**
 * A townsfolk the app stands at a spot of its own on v5, because the spot
 * belongs to a piece of the art (`object`, as the contract places it: the
 * spot holds only while that object is still there). The contract names no
 * `ambient` spots, so without one a townsfolk lands where the presence map
 * carries their shipped spot, nudged to free ground (`rosterTownsfolk`),
 * which can never be behind a counter: a counter is a collider.
 */
export interface SquareV5TownsfolkSpot {
    /** The townsfolk row's id (`SQUARE_TOWNSFOLK`). */
    readonly id: string;
    readonly object: Pick<SquareV5Object, 'id' | 'x' | 'y' | 'footY'>;
    readonly at: MapPoint;
    readonly facing: SquareTownsfolk['facing'];
}

/**
 * Owner playtest 2026-11-21: Smeargle stood in FRONT of the counter before
 * the south-east round house (`counter-lampkeepers`, 58×22 at (731,483),
 * opaque x 732..787 and rows 484..503), "he just stands there and says
 * random things". He keeps it as his look studio now (`square-pois.ts`),
 * from behind it: on the counter's centre line (x 760) and 5 px above its
 * top edge (row 484), facing the plaza, the way Persian stands behind the
 * bank's counter (y 262 over its top at 267). His feet are inside the
 * counter's collider ([728,480,64,24]), so nobody walks round to him; the
 * counter's foot row (504) draws it over his legs, and the round house
 * (foot row 472) draws behind him.
 *
 * No station or keeper stood at this counter, and no design doc gives it a
 * feature: the export's ids name the house after Ampharos's guild, whose
 * desk stays out on the crossroads (`guild` in `SQUARE_STATIONS`).
 */
export const SQUARE_V5_TOWNSFOLK_SPOTS: readonly SquareV5TownsfolkSpot[] = [
    {
        id: 'smeargle',
        object: { id: 'counter-lampkeepers', x: 731, y: 483, footY: 504 },
        at: { x: 760, y: 479 },
        facing: 'down',
    },
];

/** The `SQUARE_V5_TOWNSFOLK_SPOTS` whose object is still where the spot expects it. */
export function v5TownsfolkSpots(contract: Pick<SquareV5Contract, 'objects'>): SquareV5Ambient[] {
    return SQUARE_V5_TOWNSFOLK_SPOTS.filter(({ object }) =>
        contract.objects.some(o => o.id === object.id && o.x === object.x && o.y === object.y && o.footY === object.footY),
    ).map(({ id, at, facing }) => ({ id, x: at.x, y: at.y, facing }));
}

/**
 * The townsfolk on a contract square: v5's `ambient` spots, or v4's
 * `stations.<id>`, where the art names one, then the app's own (`extra`,
 * v5's `v5TownsfolkSpots`) for a row the art names nothing for; everyone
 * else carried over from the shipped square (`rosterTownsfolk`).
 */
export function contractTownsfolk(
    contract: SquareV4Contract & { ambient?: SquareV5Contract['ambient'] },
    rows: readonly SquareTownsfolk[],
    presence: SquarePresenceMap,
    extra: readonly SquareV5Ambient[] = [],
): SquareTownsfolk[] {
    const ids = new Set(rows.map(row => row.id));
    const placed: Record<string, MapPoint & { facing?: SquareTownsfolk['facing'] }> = {};
    for (const [id, point] of Object.entries(contract.stations)) if (ids.has(id)) placed[id] = point;
    for (const spot of contract.ambient ?? []) if (ids.has(spot.id)) placed[spot.id] = spot;
    for (const spot of extra) if (ids.has(spot.id) && !placed[spot.id]) placed[spot.id] = spot;
    return rosterTownsfolk(rows, contractRosterGround(contract), presence, placed);
}

/** The lamps as light sources, at a level and a reach each (`LampSchedule`'s). */
export function v5LampLights(contract: Pick<SquareV5Contract, 'lamps'>, levels: readonly number[], reaches: readonly number[] = []): LightSource[] {
    const strength = BALANCE.lightMap.lampStrength;
    return contract.lamps.map((lamp, index) => ({
        id: lamp.id,
        x: lamp.light.x,
        y: lamp.light.y,
        // The pool breathes with the flame (`LampLightState.reach`).
        radius: lamp.radius * (reaches[index] ?? 1),
        baseRadius: lamp.radius,
        colour: lamp.color,
        level: levels[index] ?? 0,
        strength,
    }));
}

/** The windows as light sources, at a level each (their schedule's). */
export function v5WindowLights(contract: Pick<SquareV5Contract, 'windows'>, levels: readonly number[]): LightSource[] {
    const strength = BALANCE.lightMap.windowStrength;
    return contract.windows.map((window, index) => ({
        id: window.id,
        x: window.light.x,
        y: window.light.y,
        radius: window.radius,
        colour: window.color,
        level: levels[index] ?? 0,
        strength,
    }));
}
