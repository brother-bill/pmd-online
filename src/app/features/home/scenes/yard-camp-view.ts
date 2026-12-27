import type { PlotExitFact, PlotFacts, PlotPoint } from '../services/plot-scene-source';
import { home3dYardHouse } from '../services/home-3d-yard-house';
import type { ResolvedHouseVisual } from '../lib/house-visual';
import { campDressingItems } from '../config/camp-dressing.config';
import { arrivalPoint, belowTextureKey, districtExitRects } from '../../../core/scenes/district-kit/district-descriptor';
import { exitSigns } from '../../../core/scenes/district-kit/district-exit-signs';
import type { ExitSign } from '../../../core/scenes/district-kit/district-exit-signs';
import type { DistrictMapData, MapPoint } from '../../../core/scenes/district-kit/district-map';
import type { HouseDef } from '../../../shared/config/home/house-registry';
import type { TerrainDef, TerrainId } from '../../../shared/config/terrain-registry';
import { EXTERIOR_ID, yardShape } from '../../../shared/lib/home-layout/placement';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import { yardOrigin } from './base-ground';
import { campWalls } from './camp-walls';
import type { StandingSpots } from './camp-spots-check';
import { plotPropColliders } from './plot-prop-colliders';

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

import { waresStallCollider, waresStallFor, waresStandPoint } from '../config/wares-stall';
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

/**
 * The camp's own pieces that stand on this yard, as the outdoor plot stands
 * them (`PlotScene.refreshPropColliders`): none off the solid-prop camps,
 * else each one `plotPropColliders` keeps (one the owner's pieces cover
 * yields, one that would cut a route goes), from the map's own collision,
 * spawn, walk-up points and road home.
 *
 * One difference, said here: off the four camps (`campWalls`), the map's RAW
 * colliders, since the room scene mounts no ground supports
 * (`activeGroundSurfaces`). A support only ever opens ground, so this can
 * only keep fewer pieces than the camp does.
 */
export function standingCampDressing(input: {
    readonly terrain: Pick<TerrainDef, 'id' | 'descriptor' | 'water'>;
    readonly map: DistrictMapData;
    readonly door: MapPoint;
    readonly origin: MapPoint;
    readonly size: { readonly w: number; readonly h: number };
    readonly placed: readonly PlacedItem[];
    readonly house: HouseDef | null;
    /** Where Sudowoodo's stall stands; absent, where the camp puts it. */
    readonly shop?: MapPoint | null;
}): PlacedItem[] {
    const { terrain, map } = input;
    // Empty off the solid-prop camps (`campDressingFor`).
    const dressing = campDressingItems(terrain.id, input.size);
    if (!dressing.length) return [];
    const stations: MapPoint[] = [];
    for (const station of map.stations) {
        if (station.name === 'sign' || (station.name === 'pond' && terrain.water)) stations.push({ x: station.x, y: station.y });
    }
    // Sudowoodo's stall, a walk-up and solid, as the outdoor plot has it on the owner's camp.
    const wares = input.shop ?? waresStallFor(terrain.id);
    if (wares) stations.push({ ...wares });
    // The walls the walker meets on the camp (`campWalls`), as the outdoor plot guards its routes with.
    const walls = campWalls(terrain.id) ?? map.colliders;
    const props = plotPropColliders({
        door: input.door,
        house: input.house,
        placed: input.placed,
        origin: input.origin,
        map: { colliders: wares ? [...walls, waresStallCollider(wares)] : walls, widthPx: map.widthPx, heightPx: map.heightPx },
        spawn: map.anchors.get('spawn') ?? arrivalPoint(terrain.descriptor, map).spawn,
        stations,
        exit: districtExitRects(terrain.descriptor, map).get('hub'),
        dressing,
    });
    const standing = new Set(props.dressing.map(piece => piece.instanceId));
    return dressing.filter(item => standing.has(item.instanceId));
}

/** What the room scene knows about the owner's yard: whose camp, its cached map, today's tier, the yard room and the structure on the door. */
export interface YardCampInput {
    readonly terrain: Pick<TerrainDef, 'id' | 'descriptor' | 'water'>;
    /** The camp's map, read off the tilemap cache (`readDistrictMap`). */
    readonly map: DistrictMapData;
    readonly tier: number;
    /** The editor's yard room, or null before its first piece. */
    readonly yard: RoomLayout | null;
    /** The structure drawn on the door, or null while its sheet is not up. */
    readonly house: CampHouse | null;
    /** Where the owner has the house and the shop; absent, where the camp puts them. */
    readonly spots?: Pick<StandingSpots, 'door' | 'shop'>;
}

/**
 * The camp under the owner's yard as the room scene sees it (doc 77 §2.2,
 * A4): the outdoor plot's facts for the same camp, read off the cached map.
 * The yard's grid is centred on the map's door at today's tier
 * (`yardOrigin`), the house stands on that door, and the dressing is what
 * the camp would stand there. Undefined on a map with no door.
 */
export function yardCampFacts(input: YardCampInput): PlotFacts | undefined {
    const camp = campGround(input.terrain, input.map);
    if (!camp) return undefined;
    const { spots } = input;
    const ground: CampGround = spots ? { ...camp, door: spots.door, ...(spots.door.x !== camp.door.x || spots.door.y !== camp.door.y ? { home: camp.door } : {}), wares: spots.shop && waresStandPoint(spots.shop) } : camp;
    const size = input.yard ? { w: input.yard.w, h: input.yard.h } : yardShape(input.tier);
    const origin = yardOrigin(camp.door, input.tier, size);
    const dressing = standingCampDressing({
        terrain: input.terrain,
        map: input.map,
        door: ground.door,
        origin,
        size,
        placed: input.yard?.placed ?? [],
        house: input.house?.def ?? null,
        shop: spots?.shop,
    });
    return campPlotFacts(ground, { origin, size, room: input.yard, dressing }, input.house);
}
