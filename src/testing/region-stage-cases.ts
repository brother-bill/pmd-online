import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { reachGrid } from './station-reach';
import type { ObstacleFixture, ReachGrid } from './station-reach';
import { faults, fmt, stageRun } from './stage-walk-audit';
import type { StagedCast, StageRunParts } from './stage-walk-audit';
import { stageGround } from '../app/shared/lib/cutscene-stage/stage-ground';
import { arrivalPoint } from '../app/core/scenes/district-kit/district-descriptor';
import { readDistrictMap } from '../app/core/scenes/district-kit/district-map';
import type { ColliderSpec, MapPoint, TiledMapJson } from '../app/core/scenes/district-kit/district-map';
import { poiSolidRects } from '../app/features/town/scenes/district/district-poi';
import type { RegionMapDef } from '../app/features/town/scenes/region/region-maps';
import type { StorySetDef } from '../app/features/town/scenes/region/story-sets';

/**
 * A region map's ground, or a story set's (`story-sets.ts`), for holding a
 * story scene's cast to it, as `square-stage-cases.ts` does for the square. A region is a
 * `DistrictScene`, so its story stage stands the cast on the map's colliders
 * plus every point of interest's solid footprint (`poiSolidRects`), read
 * from where the player stands.
 *
 * The map is the shipped Tiled file (`public/<mapJson>`), so a collision
 * mask re-authored under a scene shows up here as a fault.
 */
export interface RegionCase {
    name: string;
    region: RegionMapDef | StorySetDef;
    width: number;
    height: number;
    colliders: ColliderSpec[];
    anchors: ReadonlyMap<string, MapPoint>;
    /** Every place an arrival can put the player: the gate's, the road home's, and the default spawn. */
    arrivals: MapPoint[];
}

/** One region's case, or one story set's, off its shipped map. */
export function regionCase(region: RegionMapDef | StorySetDef): RegionCase {
    const json = JSON.parse(readFileSync(resolve('public', region.descriptor.mapJson), 'utf8')) as TiledMapJson;
    const map = readDistrictMap(json);
    const descriptor = region.descriptor;
    const froms = ['gate', ...Object.keys(descriptor.spawns ?? {})];
    const arrivals = [descriptor.spawnDefault, ...froms.map(from => arrivalPoint(descriptor, map, from).spawn)];
    const unique = arrivals.filter((point, index) => arrivals.findIndex(other => other.x === point.x && other.y === point.y) === index);
    return {
        name: 'regionId' in region ? region.regionId : region.setId,
        region,
        width: map.widthPx,
        height: map.heightPx,
        colliders: [...map.colliders, ...poiSolidRects(region.pois, map.anchors).map(rect => ({ kind: 'rect' as const, ...rect }))],
        anchors: map.anchors,
        arrivals: unique,
    };
}

/** A named point on the region's map (its "Stations" layer); throws when the map has none by that name. */
export function regionAnchor(region: RegionCase, name: string): MapPoint {
    const at = region.anchors.get(name);
    if (!at) throw new Error(`${region.name} has no '${name}' point`);
    return { x: at.x, y: at.y };
}

const GRIDS = new WeakMap<RegionCase, ReachGrid>();

/** The flood a region's walkers are judged by, from its default spawn (flooded once per region). */
export function regionGrid(region: RegionCase): ReachGrid {
    let grid = GRIDS.get(region);
    if (!grid) {
        const fixture: ObstacleFixture = { mapWidth: region.width, mapHeight: region.height, colliders: region.colliders };
        grid = reachGrid(fixture, region.region.descriptor.spawnDefault);
        GRIDS.set(region, grid);
    }
    return grid;
}

/** A scene as a region plays it: handed its context, with the run's stage, director and scene in it. */
export type RegionScenePlay = (parts: StageRunParts, player: MapPoint) => Promise<unknown>;

/** One run of a scene on this region with the player at `player`: who it staged, and what `faults` says of them. */
export async function playOnRegion(
    region: RegionCase,
    player: MapPoint,
    play: RegionScenePlay,
): Promise<{ cast: StagedCast[]; faults: string[] }> {
    const ground = stageGround({ width: region.width, height: region.height, colliders: region.colliders, home: player });
    const cast = await stageRun(ground, parts => play(parts, player));
    return { cast, faults: faults(regionGrid(region), cast) };
}

/**
 * Play a scene on this region from every arrival point and return every
 * fault, each prefixed with where the player stood. `[]` is a pass; a
 * scene's own spec also asserts its run staged somebody, so an early
 * return cannot pass for clean ground.
 */
export async function regionSceneFaults(region: RegionCase, play: RegionScenePlay): Promise<string[]> {
    const problems: string[] = [];
    for (const arrival of region.arrivals) {
        const run = await playOnRegion(region, arrival, play);
        problems.push(...run.faults.map(line => `player at ${fmt(arrival)}: ${line}`));
    }
    return problems;
}
