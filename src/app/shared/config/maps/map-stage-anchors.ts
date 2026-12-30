import type { BaseTerrainId } from '../terrain-registry';

/**
 * The anchors each map stage publishes (doc 90 §1.4, PS-6): the names a
 * player's story may stand a body at on one of the maps the map browser can
 * stand up (`MAP_PREVIEW_ENTRIES`, whose rows say which map they stand up
 * through `mapStageOf`). A pack never holds a world pixel: it names one of
 * these, plus a step in whole tiles, and the stage reads the point off the
 * live map (`DistrictScene.holdForMapStage`) and keeps it on standable
 * ground (`StageGround`).
 *
 * A map's anchors are its own named points: the "Stations" object layer of
 * its Tiled file (doc 08), and on the square, whose painting's contract
 * carries no such layer, its stations (`SquareLayout.stations`). Plus
 * `spawn`, where a player arrives on it, on every map. A name is published
 * only when it is standable: the walker's body fits where the stage puts a
 * body sent there (the nearest standable spot to the point), the spawn can
 * walk to it, and it is within the walk-up radius of the point it names, so
 * "by the shop" is by the shop. `map-anchors.spec.ts` holds every row here
 * to that, by `station-reach.ts`'s flood of the map's own collision.
 *
 * Left out on purpose: a map's numbered dressing (`pot_3`, `fence_7`,
 * `tent_0`: props, not places), the friend areas' `keep-clear` markers,
 * and the four points the flood puts too far from where they stand (the
 * Cave Stop's `entrance_north` at 60px, the Garden's `start` and `house`,
 * Mt. Cleft's `house`, all behind scenery from the ground the player is on).
 *
 * The painted stage's names (`center`, `left`, `keeper`, the eight edges) are
 * published on every map stage too, laid out in tiles around `spawn`
 * (`player-stories/lib/map-anchors.ts`), so a cast member's `place` and a
 * converted Keeper scene's steps mean something on a map.
 *
 * Pure data, keyed by the map's own name: the square, the Guild Grounds
 * (`north`), the Landing (`south`), a base camp by its terrain, and a friend
 * area as `zone-<slug>`.
 */

/** A map stage's key: `square`, `north`, `south`, a base camp's terrain, or `zone-<slug>`. */
export type MapStageMapKey = 'square' | 'north' | 'south' | BaseTerrainId | `zone-${string}`;

/** A friend area's points: where a player arrives, where a house would stand, its sign. */
const AREA = ['spawn', 'house', 'sign'] as const;
/** The same, by its water. */
const AREA_POND = [...AREA, 'pond'] as const;
/** A friend area whose map names no point but its arrival. */
const SPAWN_ONLY = ['spawn'] as const;

/** Every map stage's published anchors, `spawn` first, then the map's own points in map order. */
export const MAP_STAGE_ANCHOR_NAMES: Readonly<Record<string, readonly string[]>> = {
    square: ['spawn', 'gate', 'board', 'shop', 'tmshop', 'storage', 'bank', 'party', 'team', 'guild', 'appraisal', 'plot', 'stairs'],
    north: ['spawn', 'stump_table', 'mission_board', 'shop', 'appraisal', 'swap', 'tutor', 'locator', 'juice', 'music', 'entrance_west', 'entrance_north', 'entrance_post_office', 'spawn-south', 'dojo', 'quiz', 'yard', 'yard-chess', 'yard-gummi', 'yard-memory', 'rps', 'casino', 'stadium', 'stadium-door', 'restaurant', 'restaurant-door', 'colosseum', 'colosseum-gate'],
    // The Landing drawn on 2026-12-30 keeps the old map's names, each at what stands for it now: stories are written with them.
    south: ['spawn', 'sign', 'assembly', 'storage', 'west_logpile', 'east_logpile', 'statue_center', 'statue_left', 'statue_right', 'ferry', 'entrance_center', 'entrance_east', 'entrance_west', 'entrance_north', 'courier', 'spring', 'pond', 'entrance_ferry'],
    forest: ['spawn', 'assembly', 'storage', 'campfire', 'entrance_south', 'entrance_center', 'entrance_north', 'entrance_tent', 'house', 'sign'],
    cliff: ['spawn', 'assembly', 'storage', 'entrance_west', 'entrance_center', 'entrance_east', 'house', 'sign'],
    cavestop: ['spawn', 'assembly', 'storage', 'entrance_south', 'entrance_center', 'house', 'sign'],
    // The three camps removed on 2026-12-25: a story written on one still names their points (`mapStageAnchorsOf`).
    snow: ['spawn', 'assembly', 'storage', 'entrance_south', 'entrance_center', 'entrance_north', 'house', 'sign'],
    canyon: ['spawn', 'assembly', 'storage', 'entrance_west', 'entrance_center', 'entrance_east', 'house', 'sign', 'pond'],
    spring: ['spawn', 'assembly', 'storage', 'entrance_south', 'house', 'sign', 'pond'],
    garden: ['spawn', 'gracidea', 'sign'],
    'zone-beau-plains': AREA,
    'zone-sky-blue-plains': AREA,
    'zone-sacred-field': AREA,
    'zone-safari': AREA,
    'zone-wild-plains': AREA,
    'zone-ravaged-field': AREA,
    'zone-magnetic-quarry': AREA,
    'zone-thunder-meadow': AREA,
    'zone-turtleshell-pond': AREA_POND,
    'zone-tadpole-pond': SPAWN_ONLY,
    'zone-healing-forest': AREA_POND,
    'zone-mushroom-forest': AREA,
    'zone-transform-forest': AREA,
    'zone-secretive-forest': AREA,
    'zone-jungle': AREA_POND,
    'zone-mist-rise-forest': AREA_POND,
    'zone-flyaway-forest': AREA,
    'zone-overgrown-forest': AREA,
    'zone-energetic-forest': AREA,
    'zone-scorched-plains': AREA,
    'zone-crater': AREA,
    'zone-volcanic-pit': SPAWN_ONLY,
    'zone-ancient-ruins': AREA,
    'zone-aged-chamber-an': AREA,
    'zone-aged-chamber-o': AREA,
    'zone-furnace-desert': AREA,
    'zone-waterfall-lake': SPAWN_ONLY,
    'zone-mystic-lake': SPAWN_ONLY,
    'zone-rub-a-dub-river': AREA_POND,
    'zone-mt-deepgreen': AREA,
    'zone-mt-cleft': ['spawn', 'sign'],
    'zone-mt-moonview': AREA,
    'zone-mt-discipline': AREA,
    'zone-darkness-ridge': AREA,
    'zone-rainbow-peak': SPAWN_ONLY,
    'zone-peanut-swamp': AREA_POND,
    'zone-poison-swamp': AREA,
    'zone-echo-cave': AREA,
    'zone-dragon-cave': AREA,
    'zone-boulder-cave': AREA,
    'zone-cryptic-cave': AREA,
    'zone-decrepit-lab': AREA,
    'zone-power-plant': AREA,
    'zone-shallow-beach': AREA_POND,
    'zone-ice-floe-beach': AREA_POND,
    'zone-frigid-cavern': AREA,
    'zone-legendary-island': AREA,
    'zone-southern-island': AREA_POND,
    'zone-final-island': AREA,
    'zone-enclosed-island': AREA,
    'zone-treasure-sea': AREA,
    'zone-deep-sea-floor': AREA,
    'zone-seafloor-cave': AREA,
    'zone-bountiful-sea': AREA,
    'zone-serene-sea': AREA,
    'zone-deep-sea-current': AREA,
    'zone-stratos-lookout': SPAWN_ONLY,
};

/** The anchors `map` publishes, or an empty list for a map that is not a map stage. */
export function mapStageAnchorNames(map: string): readonly string[] {
    return Object.hasOwn(MAP_STAGE_ANCHOR_NAMES, map) ? MAP_STAGE_ANCHOR_NAMES[map]! : [];
}
