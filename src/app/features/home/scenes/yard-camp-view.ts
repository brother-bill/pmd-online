import type { PlotExitFact, PlotFacts, PlotPoint } from '../services/plot-scene-source';
import { home3dYardHouse } from '../services/home-3d-yard-house';
import type { ResolvedHouseVisual } from '../lib/house-visual';
import { arrivalPoint, belowTextureKey, districtExitRects } from '../../../core/scenes/district-kit/district-descriptor';
import { exitSigns } from '../../../core/scenes/district-kit/district-exit-signs';
import type { ExitSign } from '../../../core/scenes/district-kit/district-exit-signs';
import type { DistrictMapData, MapPoint } from '../../../core/scenes/district-kit/district-map';
import type { HouseDef } from '../../../shared/config/home/house-registry';
import type { TerrainDef, TerrainId } from '../../../shared/config/terrain-registry';
import { EXTERIOR_ID } from '../../../shared/lib/home-layout/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import { yardOrigin } from './base-ground';

/*
 * The owner's camp as its 3D view's facts (`PlotFacts`), from either side
 * of the door (doc 77 §2.2, A4).
 *
 * The outdoor plot reads them off the map it mounted (`PlotScene.campFacts`).
 * The room scene never mounts the camp: the docked editor's Yard sits on it,
 * so it reads the same camp off the CACHED map the yard pane already cuts
 * its ground from (`PlotScene.yardOnCamp`), through `yardCampFacts`. Both
 * end in `campPlotFacts`, so the two cannot drift: what differs is only
 * where the map's numbers came from.
 */

import { waresStallFor, waresStandPoint } from '../config/wares-stall';
/** The structure on the door before it has a door: the drawn def, its sheets, and the def before the CDN's stand-in. */
export interface CampHouse {
    readonly def: HouseDef;
    readonly visual: ResolvedHouseVisual | null;
    /** The structure the plot stands for this owner (`intended` when it differs from `def`). */
    readonly intended?: HouseDef;
    /** The size its 3D model stands at on this camp (`fitHouseModel`); absent, full size. */
    readonly modelScale?: number;
    /** The home's level (`packHouseFor`). */
    readonly level?: number;
}

/** What the camp's map says, in plot-world px: the painting, the door, the road sign and the ways off. */
export interface CampGround {
    readonly terrainId: TerrainId;
    readonly painting: PlotFacts['painting'];
    /** The structure's feet. */
    readonly door: PlotPoint;
    /** The map's `house` point, the yard's centre, when the house was moved off it. */
    readonly home?: PlotPoint;
    readonly sign: PlotPoint | null;
    readonly exits: readonly PlotExitFact[];
    /** Every walk-up and arrival point of the map (`campStations`); absent, none. */
    readonly stations?: readonly PlotPoint[];
    /** Where Sudowoodo's stand stands on this camp (`waresStandPoint`); absent or null, none. */
    readonly wares?: PlotPoint | null;
}

/** The yard on that ground: where its grid stands, its size, its room (null before a first piece) and the camp's own pieces that stand. */
export interface CampYard {
    readonly origin: PlotPoint;
    readonly size: { readonly w: number; readonly h: number };
    readonly room: RoomLayout | null;
    readonly dressing: readonly PlacedItem[];
}

/** The exits as the facts carry them: their direction, trigger and road patch, copied. */
export function campExitFacts(signs: readonly Pick<ExitSign, 'dir' | 'trigger' | 'path'>[]): PlotExitFact[] {
    return signs.map(sign => ({ dir: sign.dir, trigger: { ...sign.trigger }, path: { ...sign.path } }));
}

/**
 * THE camp facts, for the outdoor plot and the room scene alike. A camp
 * with no yard room yet still gets an empty one while its own pieces stand
 * (the campfire stands on the yard's grid). The yard room is handed on as
 * it is, never copied: the camp compares it by identity (`PlotGardenFrame`).
 */
export function campPlotFacts(ground: CampGround, yard: CampYard, house: CampHouse | null): PlotFacts {
    return {
        terrainId: ground.terrainId,
        painting: { ...ground.painting },
        yardOrigin: { ...yard.origin },
        ...(ground.home ? { home: { ...ground.home } } : {}),
        yard: yard.room ?? (yard.dressing.length ? { id: EXTERIOR_ID, w: yard.size.w, h: yard.size.h, placed: [] } : null),
        dressing: yard.dressing.map(item => ({ ...item })),
        house: house ? home3dYardHouse(house.def, ground.door, house.visual, house.intended, house.modelScale, house.level) : null,
        sign: ground.sign ? { ...ground.sign } : null,
        exits: ground.exits.map(exit => ({ dir: exit.dir, trigger: { ...exit.trigger }, path: { ...exit.path } })),
        ...(ground.stations ? { stations: ground.stations.map(point => ({ x: point.x, y: point.y })) } : {}),
        ...(ground.wares ? { wares: { ...ground.wares } } : {}),
    };
}

/** The camp's door on its map: the first `house` point on the "Stations" layer, as the yard pane reads it. Undefined without one. */
export function campDoor(map: Pick<DistrictMapData, 'stations'>): MapPoint | undefined {
    const station = map.stations.find(point => point.name === 'house');
    return station ? { x: station.x, y: station.y } : undefined;
}

/**
 * Every point of a camp's map a player walks up to or arrives on, plot-world
 * px: each point on its "Stations" layer but the house (its door is the
 * yard's, which the cover keeps off already) and the arrival spot the
 * walker stands on when the camp opens (`arrivalPoint`). Each point once.
 */
export function campStations(terrain: Pick<TerrainDef, 'id' | 'descriptor'>, map: DistrictMapData): PlotPoint[] {
    const points: PlotPoint[] = [];
    const add = (point: { readonly x: number; readonly y: number }) => {
        if (!points.some(p => p.x === point.x && p.y === point.y)) points.push({ x: point.x, y: point.y });
    };
    for (const station of map.stations) if (station.name !== 'house') add(station);
    add(arrivalPoint(terrain.descriptor, map).spawn);
    return points;
}

/** The camp's ground read off its map (`readDistrictMap`), or undefined on a map with no door. */
export function campGround(terrain: Pick<TerrainDef, 'id' | 'descriptor'>, map: DistrictMapData): CampGround | undefined {
    const door = campDoor(map);
    if (!door) return undefined;
    const { descriptor } = terrain;
    const sign = map.stations.find(point => point.name === 'sign');
    const stall = waresStallFor(terrain.id);
    return {
        terrainId: terrain.id,
        painting: { key: belowTextureKey(descriptor), image: descriptor.image ?? null, w: map.widthPx, h: map.heightPx },
        door,
        sign: sign ? { x: sign.x, y: sign.y } : null,
        stations: campStations(terrain, map),
        exits: campExitFacts(exitSigns(descriptor.exits, districtExitRects(descriptor, map), { width: map.widthPx, height: map.heightPx })),
        // The owner's own camp (the yard pane is only ever theirs): Sudowoodo's stall stands on it.
        wares: stall ? waresStandPoint(stall) : null,
    };
}

