import type { CampSceneryKind, SceneryKind } from '../../../shared/config/model-registry';
import type { CampId, TerrainId } from '../../../shared/config/terrain-registry';

/**
 * A camp's authored landscaping in 3D (#3519, owner 2026-11-02: "the camp
 * full of landscaping and foliage, not just the house and yard pieces").
 *
 * Each piece is one `scenery_<kind>` model slot (`MODEL_REGISTRY`), stood
 * by hand where the camp reads best: the hero dressing round the clearing
 * (a fallen log, mossy rocks, a boulder, mushroom clusters, stumps, torch
 * posts, flower bushes, a few hero conifers). The procedural forest
 * (`CampFoliage`) stays the mass of the woods; it yields its instances
 * under a piece only once that piece's model stands, so a placeholder
 * slot leaves the camp exactly as it was.
 *
 * - **Where:** `x`/`y` are painting px, as every other camp point
 *   (`CampHeightfield.toWorld`), and may lie past the painting's edge, on
 *   the 3D world round it. A piece stands where the 2D walker can never be:
 *   on the tree bank under the painting's edge trees, or off the camp. It
 *   is not solid (doc 67 §5.1): nothing here adds a collider, so
 *   `camp-3d-scenery.spec.ts` holds every footprint off the ground a
 *   walker reaches, the yard, the path, the pond, the signs and the
 *   pickups, and off every other piece.
 *   Since 2026-12-21 the walls stand as the 3D view draws them (`CAMP_WALK`,
 *   doc 67 §5.4), so a walker comes up to some of these: a tall one holds
 *   its drawn foot there. Run `pnpm run emit:camp-walk-ground` after an edit.
 * - **Which preset draws it** (`rank`, `sceneryShown`): `hero` and
 *   `dressing` from Low up, `detail` from the cover density the grass needs
 *   (Medium up), and nothing on the software row (measured, doc 67 §5.1).
 *   `hero` marks the frame of the set (the trail's torches, the log, the
 *   hero conifers): the pieces to keep if a lighter row ever draws some.
 * - `yaw` is degrees about up (a model faces +Z, the camera, at 0);
 *   `scale` multiplies the slot's own size, so two rocks of one kind can
 *   differ.
 * - **Per camp** (doc 67 §14): each camp's list stands only that camp's
 *   own kinds (`CAMP_SCENERY_KINDS`), so a camp's dressing is its own.
 * - **Two exceptions to "never where a walker is"**, each named on its
 *   piece or its kind and held by the spec in its own words:
 *   - `solid`: the piece stands ON a painted solid prop, a box the 2D
 *     map already has (the Snow's snow lumps). The walker is held off it
 *     by that box in both views, so the piece's footprint keeps inside it
 *     (`SOLID_OVERHANG_PX` past it at most) instead of off the walk.
 *     `camp-map-walls.spec.ts` lets a free box through only when a solid
 *     piece names it, and until the model ships the forest draws a
 *     procedural rock on it (`CampFoliage`'s stand-ins), so the box is
 *     never an invisible wall (§5.2).
 *   - a kind whose footprint is `walkOver` (the Snow's dais): a flat
 *     ground decal the walker crosses. It is sunk until its walked face
 *     (`surface`, a share of its height over its base) lies on the
 *     ground, so his feet stand on it; the ground under it is flat.
 *     A bridge (the Canyon's plank bridge) is a walk-over piece with a
 *     `deck`: the walked ground under it is the heightfield's (the river is
 *     cut by the world, `CampBiomeRiver`), it may span water, and its rails
 *     stand outside the deck's band, which the 2D map's own boxes keep the
 *     walker inside.
 */
export type SceneryRank = 'hero' | 'dressing' | 'detail';

/** A painting-px box: a 2D map collider. */
export interface SceneryBox {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

export interface CampSceneryPiece<K extends SceneryKind = SceneryKind> {
    /** Unique on its terrain. */
    readonly id: string;
    readonly kind: K;
    /** Painting px (the 2D plot's), the model's centre on the ground. */
    readonly x: number;
    readonly y: number;
    readonly yaw: number;
    readonly scale?: number;
    readonly rank: SceneryRank;
    /** The 2D map's collider this piece stands on (a painted solid prop); absent, it stands where no walker goes. */
    readonly solid?: SceneryBox;
}

/** How far past its box a solid piece's footprint may reach, painting px: a rock's rim over a box's edge. */
export const SOLID_OVERHANG_PX = 4;

/** A footprint (below): half its width and depth in the file's unit cube, its base's share, and for a decal its walked face. */
export interface SceneryFootprint {
    readonly hx: number;
    readonly hz: number;
    readonly base: number;
    /**
     * A ground decal the walker crosses: its walked face's height over its
     * base, as a share of its height; a bridge's `deck`, the share of its
     * half depth (`hz`) its planks span between the rails.
     */
    readonly walkOver?: { readonly surface: number; readonly deck?: number };
}

/**
 * Each kind's footprint, half its width (x) and depth (z) in the file's
 * unit cube, read off the desktop tier (`models:tiers` keeps the pilot's
 * bounds), and `base`: the share of that half-extent its ground contact
 * really covers (a conifer stands on its trunk, not its skirt). The
 * footprint is what the checks keep clear; the base is where the ground
 * is sampled to stand it, never floating on a slope.
 */
export const SCENERY_FOOTPRINT: Readonly<Record<SceneryKind, SceneryFootprint>> = {
    conifer_a: { hx: 0.319, hz: 0.323, base: 0.35 },
    conifer_c: { hx: 0.459, hz: 0.5, base: 0.3 },
    pine_small: { hx: 0.201, hz: 0.182, base: 0.4 },
    bush_round: { hx: 0.5, hz: 0.487, base: 0.8 },
    bush_leafy: { hx: 0.486, hz: 0.5, base: 0.8 },
    flower_bush: { hx: 0.5, hz: 0.5, base: 0.8 },
    fern: { hx: 0.402, hz: 0.5, base: 0.5 },
    grass_clump: { hx: 0.241, hz: 0.38, base: 0.7 },
    mushroom_cluster: { hx: 0.379, hz: 0.428, base: 0.8 },
    rock_mossy_a: { hx: 0.483, hz: 0.5, base: 1 },
    rock_mossy_b: { hx: 0.5, hz: 0.336, base: 1 },
    boulder: { hx: 0.496, hz: 0.5, base: 1 },
    log_fallen: { hx: 0.5, hz: 0.3, base: 1 },
    stump_small: { hx: 0.488, hz: 0.5, base: 0.8 },
    torch_post: { hx: 0.135, hz: 0.129, base: 1 },
    // The other camps' (doc 67 §14.3), read off the desktop tiers the same
    // way. A tree's base is its trunk's flare, a crystal's its rock.
    spring_ledge: { hx: 0.5, hz: 0.402, base: 1 },
    spring_boulder: { hx: 0.496, hz: 0.5, base: 0.9 },
    spring_crystal: { hx: 0.498, hz: 0.5, base: 0.9 },
    ice_pillar: { hx: 0.365, hz: 0.372, base: 1 },
    ice_arch: { hx: 0.499, hz: 0.24, base: 1 },
    // A disc 0.055 of its width thick; its inlaid face is 0.64 of that up
    // from its base, its rim and the snowflake's ridges a little above.
    snowflake_dais: { hx: 0.499, hz: 0.499, base: 1, walkOver: { surface: 0.64 } },
    snow_rock: { hx: 0.499, hz: 0.5, base: 1 },
    gracidea_stump: { hx: 0.499, hz: 0.499, base: 0.9 },
    garden_boulder: { hx: 0.498, hz: 0.491, base: 1 },
    rail_fence: { hx: 0.5, hz: 0.118, base: 1 },
    cliff_rocks: { hx: 0.5, hz: 0.388, base: 1 },
    // The deck's top over its base, and the band between the rope rails, read off the desktop tier.
    plank_bridge: { hx: 0.499, hz: 0.235, base: 1, walkOver: { surface: 0.55, deck: 0.66 } },
    dead_tree: { hx: 0.484, hz: 0.211, base: 0.55 },
    red_rocks: { hx: 0.5, hz: 0.359, base: 1 },
    mesa_wall: { hx: 0.5, hz: 0.445, base: 1 },
    canyon_shrub: { hx: 0.485, hz: 0.5, base: 0.8 },
    cave_boulder: { hx: 0.5, hz: 0.496, base: 1 },
    cave_mouth: { hx: 0.5, hz: 0.452, base: 1 },
};

/** Each camp's pieces, each of that camp's own kinds. */
export type CampSceneryList = { readonly [C in CampId]?: readonly CampSceneryPiece<CampSceneryKind<C>>[] };

export const CAMP_SCENERY: CampSceneryList = {
    forest: [
        // The north bank, facing the camera across the clearing: the
        // backdrop. Two hero conifers frame it, the log lies under the trees
        // with mushrooms at its end, and two torches mark the trail north.
        // Every piece stands north of the 19×19 yard's top edge (y 52, #6142),
        // and the west bank's past its west edge (x 76).
        { id: 'north-spruce', kind: 'conifer_a', x: 150, y: 10, yaw: 0, rank: 'hero' },
        { id: 'north-oak', kind: 'conifer_c', x: 440, y: 10, yaw: 0, rank: 'hero' },
        { id: 'north-log', kind: 'log_fallen', x: 346, y: 24, yaw: 8, rank: 'hero' },
        { id: 'north-log-shrooms', kind: 'mushroom_cluster', x: 296, y: 22, yaw: 30, rank: 'detail' },
        { id: 'north-boulder', kind: 'boulder', x: 44, y: 66, yaw: 0, rank: 'hero' },
        { id: 'north-boulder-fern', kind: 'fern', x: 58, y: 110, yaw: -10, rank: 'detail' },
        { id: 'north-rock', kind: 'rock_mossy_a', x: 214, y: 20, yaw: 40, scale: 0.8, rank: 'dressing' },
        { id: 'north-torch-west', kind: 'torch_post', x: 206, y: 44, yaw: 0, rank: 'hero' },
        { id: 'north-torch-east', kind: 'torch_post', x: 294, y: 44, yaw: 0, rank: 'hero' },
        { id: 'north-flowers', kind: 'flower_bush', x: 262, y: 20, yaw: 0, rank: 'dressing' },
        // The west bank: a stump and a slab under the trees, a flower bush,
        // a second oak, and small things at its foot.
        { id: 'west-stump', kind: 'stump_small', x: 56, y: 168, yaw: 15, rank: 'hero' },
        { id: 'west-flowers', kind: 'flower_bush', x: 56, y: 210, yaw: 0, rank: 'dressing' },
        { id: 'west-slab', kind: 'rock_mossy_b', x: 56, y: 252, yaw: 75, rank: 'hero' },
        { id: 'west-shrooms', kind: 'mushroom_cluster', x: 60, y: 292, yaw: -20, rank: 'detail' },
        { id: 'west-oak', kind: 'conifer_c', x: 30, y: 350, yaw: 0, scale: 0.9, rank: 'hero' },
        { id: 'west-grass', kind: 'grass_clump', x: 80, y: 380, yaw: 0, rank: 'detail' },
        { id: 'west-bush', kind: 'bush_round', x: 62, y: 420, yaw: 10, rank: 'dressing' },
        // The east bank, where the leader arrives: a mossy rock, a sapling,
        // flowers and a spruce behind them.
        { id: 'east-pine', kind: 'pine_small', x: 446, y: 178, yaw: 0, rank: 'dressing' },
        { id: 'east-rock', kind: 'rock_mossy_a', x: 440, y: 246, yaw: -30, rank: 'hero' },
        { id: 'east-spruce', kind: 'conifer_a', x: 474, y: 300, yaw: 0, scale: 0.9, rank: 'hero' },
        { id: 'east-flowers', kind: 'flower_bush', x: 436, y: 352, yaw: 0, rank: 'dressing' },
        { id: 'east-fern', kind: 'fern', x: 440, y: 400, yaw: 20, rank: 'detail' },
        { id: 'east-bush', kind: 'bush_leafy', x: 446, y: 446, yaw: -15, rank: 'dressing' },
        // The south bank, the camera's foreground: low pieces only, and two
        // torches at the road in.
        { id: 'south-torch-west', kind: 'torch_post', x: 214, y: 500, yaw: 0, rank: 'hero' },
        { id: 'south-torch-east', kind: 'torch_post', x: 292, y: 500, yaw: 0, rank: 'hero' },
        { id: 'south-slab', kind: 'rock_mossy_b', x: 170, y: 496, yaw: 20, scale: 0.8, rank: 'dressing' },
        { id: 'south-stump', kind: 'stump_small', x: 334, y: 502, yaw: -40, rank: 'dressing' },
        { id: 'south-shrooms', kind: 'mushroom_cluster', x: 362, y: 506, yaw: 0, rank: 'detail' },
        { id: 'south-grass-west', kind: 'grass_clump', x: 198, y: 512, yaw: 0, rank: 'detail' },
        { id: 'south-grass-east', kind: 'grass_clump', x: 306, y: 512, yaw: 40, rank: 'detail' },
    ],
    // The Cave Stop (doc 67 §14.2): the north cave mouth framing the dark
    // past the north exit, and slate boulders on the ring round the hollow.
    // The 19×19 yard (#6142) reaches y 88: the mouth stands 12 px further
    // north than it did, its foot just short of the square.
    cavestop: [
        { id: 'north-mouth', kind: 'cave_mouth', x: 228, y: 16, yaw: 0, scale: 0.8, rank: 'hero' },
        { id: 'west-boulder', kind: 'cave_boulder', x: -4, y: 196, yaw: 20, rank: 'hero' },
        { id: 'west-boulder-south', kind: 'cave_boulder', x: -4, y: 372, yaw: -15, scale: 0.85, rank: 'dressing' },
        { id: 'east-boulder', kind: 'cave_boulder', x: 460, y: 168, yaw: -25, rank: 'hero' },
        { id: 'east-boulder-south', kind: 'cave_boulder', x: 460, y: 440, yaw: 10, scale: 0.8, rank: 'dressing' },
    ],
    // The Spring (doc 67 §14.4): the stone ledge with its falls behind the
    // pool, its two mossy boulders either side, and a crystal at the head.
    spring: [
        { id: 'ledge', kind: 'spring_ledge', x: 300, y: 36, yaw: 0, scale: 0.9, rank: 'hero' },
        { id: 'west-boulder', kind: 'spring_boulder', x: 178, y: 140, yaw: 15, scale: 0.65, rank: 'hero' },
        { id: 'east-boulder', kind: 'spring_boulder', x: 422, y: 140, yaw: -15, scale: 0.65, rank: 'hero' },
        { id: 'head-crystal', kind: 'spring_crystal', x: 136, y: 84, yaw: 20, scale: 0.8, rank: 'dressing' },
    ],
    // The Snow (doc 67 §14.5). The seven snow lumps the painting has on the
    // field, each on its map box (`solid`); the ice cave fronts at the north
    // corners, an arch and a cluster of pillars each; the carved dais the
    // walker crosses, on the raised pad between the north bank and the
    // 19×19 yard (#6142: 1.34 and y 197 since that yard, so it stays flat and
    // off the square; its stone mark in `camp-biome.config.ts` follows it);
    // rocks half buried in the drifts either side.
    snow: [
        { id: 'lump-nw', kind: 'snow_rock', x: 128, y: 152, yaw: 10, scale: 0.42, rank: 'dressing', solid: { x: 120, y: 144, w: 16, h: 16 } },
        { id: 'lump-west-big', kind: 'snow_rock', x: 96, y: 180, yaw: -8, scale: 0.62, rank: 'dressing', solid: { x: 80, y: 168, w: 32, h: 24 } },
        { id: 'lump-west', kind: 'snow_rock', x: 176, y: 248, yaw: 20, scale: 0.42, rank: 'dressing', solid: { x: 168, y: 240, w: 16, h: 16 } },
        { id: 'lump-southwest', kind: 'snow_rock', x: 128, y: 296, yaw: -12, scale: 0.42, rank: 'dressing', solid: { x: 120, y: 288, w: 16, h: 16 } },
        { id: 'lump-east-big', kind: 'snow_rock', x: 448, y: 276, yaw: 6, scale: 0.62, rank: 'dressing', solid: { x: 432, y: 264, w: 32, h: 24 } },
        { id: 'lump-east', kind: 'snow_rock', x: 472, y: 280, yaw: -20, scale: 0.42, rank: 'dressing', solid: { x: 464, y: 272, w: 16, h: 16 } },
        { id: 'lump-southeast', kind: 'snow_rock', x: 416, y: 344, yaw: 14, scale: 0.42, rank: 'dressing', solid: { x: 408, y: 336, w: 16, h: 16 } },
        { id: 'nw-arch', kind: 'ice_arch', x: 68, y: 44, yaw: 10, rank: 'hero' },
        { id: 'ne-arch', kind: 'ice_arch', x: 532, y: 44, yaw: -10, rank: 'hero' },
        { id: 'nw-pillars', kind: 'ice_pillar', x: 162, y: 30, yaw: 0, scale: 0.7, rank: 'hero' },
        { id: 'ne-pillars', kind: 'ice_pillar', x: 438, y: 30, yaw: 0, scale: 0.7, rank: 'hero' },
        { id: 'nw-pillars-low', kind: 'ice_pillar', x: -24, y: 110, yaw: 45, scale: 0.5, rank: 'dressing' },
        { id: 'ne-pillars-low', kind: 'ice_pillar', x: 624, y: 110, yaw: -30, scale: 0.5, rank: 'dressing' },
        { id: 'dais', kind: 'snowflake_dais', x: 300, y: 197, yaw: 0, scale: 1.34, rank: 'hero' },
        { id: 'west-drift-rock', kind: 'snow_rock', x: 36, y: 440, yaw: 10, scale: 0.8, rank: 'detail' },
        { id: 'east-drift-rock', kind: 'snow_rock', x: 560, y: 470, yaw: -10, scale: 0.8, rank: 'detail' },
        { id: 'southwest-drift-rock', kind: 'snow_rock', x: 70, y: 600, yaw: 5, scale: 0.7, rank: 'detail' },
        { id: 'southeast-drift-rock', kind: 'snow_rock', x: 530, y: 610, yaw: -5, scale: 0.7, rank: 'detail' },
    ],
    // The Garden (doc 67 §14.6). The Gracidea stump on its plateau under the
    // light; the painting's boulders where they stand clear of the yard
    // square: the stacked pair on the plateau, the big one by the clearing,
    // two in the meadows south.
    garden: [
        { id: 'stump', kind: 'gracidea_stump', x: 204, y: 98, yaw: 0, scale: 0.85, rank: 'hero' },
        { id: 'plateau-boulders', kind: 'garden_boulder', x: 124, y: 92, yaw: 20, scale: 0.9, rank: 'hero' },
        { id: 'clearing-boulder', kind: 'garden_boulder', x: 314, y: 240, yaw: -15, scale: 0.75, rank: 'hero' },
        { id: 'west-meadow-boulder', kind: 'garden_boulder', x: 96, y: 530, yaw: 40, scale: 0.7, rank: 'dressing' },
        { id: 'east-meadow-boulder', kind: 'garden_boulder', x: 272, y: 552, yaw: -30, scale: 0.6, rank: 'dressing' },
    ],
    // The Cliff (doc 67 §14.7). The painting's rail fences: the five on the
    // ledge each on its map box (`solid`), the three on the north slope as
    // dressing; grey rocks just over the lip, on the face, where the painting's
    // stumps stood on PMDO's ground (the door's below the 19×19 yard, #6142).
    cliff: [
        { id: 'fence-lip-west', kind: 'rail_fence', x: 236, y: 316, yaw: 0, scale: 1.05, rank: 'hero', solid: { x: 200, y: 308, w: 72, h: 16 } },
        { id: 'fence-lip-door', kind: 'rail_fence', x: 404, y: 316, yaw: 0, scale: 0.4, rank: 'hero', solid: { x: 392, y: 308, w: 24, h: 16 } },
        { id: 'fence-lip-east', kind: 'rail_fence', x: 492, y: 316, yaw: 0, scale: 1.5, rank: 'hero', solid: { x: 440, y: 308, w: 104, h: 16 } },
        { id: 'fence-post-west', kind: 'rail_fence', x: 164, y: 340, yaw: 0, scale: 0.4, rank: 'hero', solid: { x: 152, y: 332, w: 24, h: 16 } },
        { id: 'fence-post-east', kind: 'rail_fence', x: 596, y: 340, yaw: 0, scale: 0.4, rank: 'hero', solid: { x: 584, y: 332, w: 24, h: 16 } },
        { id: 'fence-north-west', kind: 'rail_fence', x: 108, y: 92, yaw: 0, scale: 1.1, rank: 'dressing' },
        { id: 'fence-north-mid', kind: 'rail_fence', x: 252, y: 68, yaw: 0, scale: 0.4, rank: 'dressing' },
        { id: 'fence-north-east', kind: 'rail_fence', x: 696, y: 90, yaw: 0, scale: 1.0, rank: 'dressing' },
        { id: 'fence-north-far-east', kind: 'rail_fence', x: 760, y: 90, yaw: 0, scale: 1.0, rank: 'dressing' },
        { id: 'lip-rocks-west', kind: 'cliff_rocks', x: 130, y: 414, yaw: 15, scale: 0.7, rank: 'hero' },
        { id: 'lip-rocks-door', kind: 'cliff_rocks', x: 282, y: 418, yaw: -20, scale: 0.6, rank: 'hero' },
        { id: 'lip-rocks-mid', kind: 'cliff_rocks', x: 566, y: 392, yaw: 30, scale: 0.6, rank: 'dressing' },
        { id: 'lip-rocks-east', kind: 'cliff_rocks', x: 668, y: 418, yaw: -10, scale: 0.6, rank: 'dressing' },
    ],
    // The Canyon (doc 67 §14.8). The painting's leafless trees and red rocks,
    // each on its map box (`solid`); the plank bridge over the river's south
    // leg, its deck on the walked ground (`walkOver` with a `deck`); the
    // sandstone faces dressed where the mesas meet the floor; shrubs up top.
    // The 19×19 yard (#6142) reaches x 708 and y 124: the bridge stands 22 px
    // west of the painting's rails (the water, x 651 to 695, still under its
    // deck), and the north-east mesa face and shrub sit higher on the mesa.
    canyon: [
        { id: 'dead-tree-1', kind: 'dead_tree', x: 320, y: 192, yaw: 0, scale: 0.6, rank: 'hero', solid: { x: 312, y: 184, w: 16, h: 16 } },
        { id: 'dead-tree-2', kind: 'dead_tree', x: 272, y: 464, yaw: 90, scale: 0.6, rank: 'hero', solid: { x: 264, y: 456, w: 16, h: 16 } },
        { id: 'dead-tree-3', kind: 'dead_tree', x: 416, y: 352, yaw: 0, scale: 0.6, rank: 'hero', solid: { x: 408, y: 344, w: 16, h: 16 } },
        { id: 'dead-tree-4', kind: 'dead_tree', x: 712, y: 280, yaw: 90, scale: 0.6, rank: 'hero', solid: { x: 704, y: 272, w: 16, h: 16 } },
        { id: 'dead-tree-5', kind: 'dead_tree', x: 736, y: 168, yaw: 0, scale: 0.6, rank: 'hero', solid: { x: 728, y: 160, w: 16, h: 16 } },
        { id: 'dead-tree-6', kind: 'dead_tree', x: 888, y: 328, yaw: 90, scale: 0.6, rank: 'hero', solid: { x: 880, y: 320, w: 16, h: 16 } },
        { id: 'dead-tree-7', kind: 'dead_tree', x: 952, y: 514, yaw: 0, scale: 0.5, rank: 'hero', solid: { x: 944, y: 504, w: 16, h: 16 } },
        { id: 'dead-tree-8', kind: 'dead_tree', x: 960, y: 256, yaw: 90, scale: 0.6, rank: 'hero', solid: { x: 952, y: 248, w: 16, h: 16 } },
        { id: 'dead-tree-9', kind: 'dead_tree', x: 1048, y: 320, yaw: 0, scale: 0.6, rank: 'hero', solid: { x: 1040, y: 312, w: 16, h: 16 } },
        { id: 'red-rocks-north', kind: 'red_rocks', x: 536, y: 196, yaw: 10, scale: 0.85, rank: 'dressing', solid: { x: 520, y: 184, w: 32, h: 24 } },
        { id: 'red-rocks-east', kind: 'red_rocks', x: 960, y: 316, yaw: 180, scale: 0.85, rank: 'dressing', solid: { x: 944, y: 304, w: 32, h: 24 } },
        { id: 'red-rock-east', kind: 'red_rocks', x: 1000, y: 328, yaw: 0, scale: 0.45, rank: 'dressing', solid: { x: 992, y: 320, w: 16, h: 16 } },
        { id: 'red-rock-road', kind: 'red_rocks', x: 1120, y: 432, yaw: 0, scale: 0.45, rank: 'dressing', solid: { x: 1112, y: 424, w: 16, h: 16 } },
        { id: 'bridge', kind: 'plank_bridge', x: 650, y: 400, yaw: 0, scale: 1, rank: 'hero' },
        { id: 'mesa-west', kind: 'mesa_wall', x: 96, y: 246, yaw: 0, scale: 0.7, rank: 'dressing' },
        { id: 'mesa-north-west', kind: 'mesa_wall', x: 420, y: 100, yaw: 0, scale: 0.5, rank: 'dressing' },
        { id: 'mesa-north', kind: 'mesa_wall', x: 600, y: 100, yaw: 0, scale: 0.5, rank: 'dressing' },
        { id: 'mesa-north-east', kind: 'mesa_wall', x: 820, y: 94, yaw: 0, scale: 0.5, rank: 'dressing' },
        { id: 'shrub-mesa-west', kind: 'canyon_shrub', x: 330, y: 92, yaw: 0, scale: 0.8, rank: 'detail' },
        { id: 'shrub-mesa-mid', kind: 'canyon_shrub', x: 644, y: 148, yaw: 0, scale: 0.8, rank: 'detail' },
        { id: 'shrub-mesa-east', kind: 'canyon_shrub', x: 948, y: 110, yaw: 0, scale: 0.7, rank: 'detail' },
        { id: 'shrub-mesa-far-east', kind: 'canyon_shrub', x: 1124, y: 284, yaw: 0, scale: 0.8, rank: 'detail' },
    ],
};

/** A terrain's authored scenery; none where nothing is authored. */
export function campSceneryFor(terrain: TerrainId): readonly CampSceneryPiece[] {
    return CAMP_SCENERY[terrain as CampId] ?? [];
}
