/**
 * The dungeon's draw order: what stands further SOUTH draws in front.
 *
 * A dungeon used to draw every Pokémon at a flat 10 and its one standing
 * prop, the golden chest a guardian leaves (`placeGoldenChest`), at a flat
 * 500. The chest therefore covered the hero who walked up to it from below:
 * their head reaches into the chest's tile and the chest drew over it
 * (owner 2026-10-05, the Bidoof chest).
 *
 * Now both sort by where they stand on the floor, the convention the towns
 * already use (`districtActorDepth`): a body's FEET y, and for a Pokémon in a
 * dungeon that is `sprite.y` itself, the tile centre its shadow is drawn on
 * (`tileToWorld`). A prop that fills a tile stands where a Pokémon on that
 * tile would, so it sorts on the same line, a hair behind.
 *
 * The whole band sits inside the gap the dungeon's other layers already
 * leave around the old flat 10: shadows at 9, effects at 9.5 and 10.5
 * (`EFFECT_DEPTH_UNDER/OVER`), status badges and text above. Nothing that
 * was over or under every Pokémon before moves relative to them.
 *
 * Opt-in per scene (`enableDungeonYSort`), because `PMDAnimationDriver` also
 * draws the towns, which sort their own bodies into their own band.
 */
import type { Scene } from 'phaser';
import { tileToWorld } from '../config/dungeon.config';
import { DungeonConfig } from '../../../shared/lib/floor-generator/tile-config';

/** The flat depth every dungeon Pokémon used to draw at: the band's floor. */
export const DUNGEON_ACTOR_DEPTH = 10;

/**
 * How much depth the band spends from the top row to the bottom one. It has
 * to leave room for an accessory's own bracket under `EFFECT_DEPTH_OVER`
 * (`dungeon-depth.spec.ts` pins that).
 */
export const DUNGEON_ACTOR_DEPTH_SPAN = 0.4;

/**
 * The tallest floor any generator builds, in world px. Feet below it clamp,
 * so an actor walked off the map by a cutscene stays inside the band.
 */
export const DUNGEON_SORT_MAX_Y = DungeonConfig.TILE.PATCHED.FLOOR_MAX_Y * DungeonConfig.TILE.TILE_SIZE;

/** Depth per world px of feet y. */
const DEPTH_PER_PX = DUNGEON_ACTOR_DEPTH_SPAN / DUNGEON_SORT_MAX_Y;

/**
 * How far behind a Pokémon on the same tile a prop on that tile sorts: far
 * under one row's worth of depth, and far over an accessory's bracket (one
 * ulp, `accessoryDepth`), so even a hat worn BEHIND its body stays in front
 * of the prop.
 */
export const DUNGEON_PROP_TIE_BREAK = 0.001;

/** A dungeon body's depth from its FEET y in world px (a Pokémon's `sprite.y`). */
export function dungeonActorDepth(feetY: number): number {
    const y = Math.min(Math.max(feetY, 0), DUNGEON_SORT_MAX_Y);
    return DUNGEON_ACTOR_DEPTH + y * DEPTH_PER_PX;
}

/** The depth of a tile-sized prop standing on tile row `tileY`. */
export function dungeonPropDepth(tileY: number): number {
    return dungeonActorDepth(tileToWorld(tileY)) - DUNGEON_PROP_TIE_BREAK;
}

/**
 * Scenes whose Pokémon y-sort. A WeakSet keyed on the scene itself, never a
 * module flag: a flag would speak for every scene (and every spec's fake
 * scene) in the worker.
 */
const ySortedScenes = new WeakSet<object>();

/** Make every `PMDAnimationDriver` built in `scene` from now on y-sort its body. */
export function enableDungeonYSort(scene: Scene): void {
    ySortedScenes.add(scene);
}

export function isDungeonYSorted(scene: Scene): boolean {
    return ySortedScenes.has(scene);
}
