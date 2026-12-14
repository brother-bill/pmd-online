import { BALANCE } from '../../../shared/config/balance.config';
import { PAINTED_ANCHORS, paintedTilePx, type PaintedPlace, type PaintedPoint } from './painted-anchors';

/**
 * Where things stand on a map stage (doc 90 §1.4; PS-6): one of the town's
 * outdoor maps, stood up as the map browser stands it up. A pack names an
 * anchor the map publishes (`MAP_STAGE_ANCHOR_NAMES`: the map's own points
 * and `spawn`) plus a step in whole tiles, and never a world pixel.
 *
 * The painted stage's names mean something here too, so a cast member's
 * `place` (which every scene of a pack shares) and a converted Keeper
 * scene's steps from `keeper` still stand a body somewhere sensible: each is
 * laid out around `spawn` as it is around the painted frame's `center`, one
 * painted tile to one map tile (`BALANCE.playerStories.mapTilePx`). So
 * `left` is four tiles west of where the player arrived, and `keeper` a
 * little north of it.
 *
 * Pure: the point this answers is raw. The stage keeps it on standable
 * ground (`StageGround.nearest`, through `CutsceneStage.spotFor`), and
 * `map-anchors.spec.ts` proves every published anchor of every map lands
 * where a player could walk to.
 */

/** A world point on the map, px. */
export interface MapStagePoint {
    readonly x: number;
    readonly y: number;
}

/** What a live map stage reads its anchors from (`MapStageStaging`). */
export interface MapStagePoints {
    /** The map's own named points, raw (a station's point may sit on its counter). */
    readonly points: ReadonlyMap<string, MapStagePoint>;
    /** Where a player arrives on the map: the `spawn` anchor. */
    readonly spawn: MapStagePoint;
}

/** A whole tile on a map stage, world px. */
export function mapTilePx(): number {
    return BALANCE.playerStories.mapTilePx;
}

/**
 * A point of the painted frame laid out around the map's `spawn`: the
 * frame's `center` on `spawn`, one painted tile to one map tile. Where a
 * cameo or a prop a pack places by painting pixels stands on a map.
 */
export function paintedArtOnMap(point: PaintedPoint, spawn: MapStagePoint): MapStagePoint {
    const center = PAINTED_ANCHORS['center']!;
    const scale = mapTilePx() / paintedTilePx();
    return { x: Math.round(spawn.x + (point.x - center.x) * scale), y: Math.round(spawn.y + (point.y - center.y) * scale) };
}

/** A painted anchor's point, laid out around the map's `spawn` (see the header); null for a name that is not a painted one. */
export function paintedAnchorOnMap(name: string, spawn: MapStagePoint): MapStagePoint | null {
    const painted = Object.hasOwn(PAINTED_ANCHORS, name) ? PAINTED_ANCHORS[name] : undefined;
    return painted ? paintedArtOnMap(painted, spawn) : null;
}

/**
 * An anchor's raw point on this map: `spawn`, one of the map's own points,
 * or a painted name around `spawn`. Null for a name the map does not have
 * (a re-cut map that dropped a point the validator still knew): the stage
 * then stands the body at `spawn`.
 */
export function mapAnchorPoint(stage: MapStagePoints, name: string): MapStagePoint | null {
    if (name === 'spawn') return { x: stage.spawn.x, y: stage.spawn.y };
    const own = stage.points.get(name);
    if (own) return { x: own.x, y: own.y };
    return paintedAnchorOnMap(name, stage.spawn);
}

/** A place as a raw map point: its anchor's point (`spawn` when the map lacks it), moved by its step in whole tiles. */
export function mapPlacePoint(stage: MapStagePoints, place: PaintedPlace): MapStagePoint {
    const anchor = mapAnchorPoint(stage, place.at) ?? stage.spawn;
    const tile = mapTilePx();
    return { x: anchor.x + (place.step?.x ?? 0) * tile, y: anchor.y + (place.step?.y ?? 0) * tile };
}
