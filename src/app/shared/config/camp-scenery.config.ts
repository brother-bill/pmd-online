import type { SceneryKind } from './model-registry';
import type { TerrainId } from './terrain-registry';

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
 * - **Which preset draws it** (`rank`, `sceneryShown`): `hero` and
 *   `dressing` from Low up, `detail` from the cover density the grass needs
 *   (Medium up), and nothing on the software row (measured, doc 67 §5.1).
 *   `hero` marks the frame of the set (the trail's torches, the log, the
 *   hero conifers): the pieces to keep if a lighter row ever draws some.
 * - `yaw` is degrees about up (a model faces +Z, the camera, at 0);
 *   `scale` multiplies the slot's own size, so two rocks of one kind can
 *   differ.
 */
export type SceneryRank = 'hero' | 'dressing' | 'detail';

export interface CampSceneryPiece {
    /** Unique on its terrain. */
    readonly id: string;
    readonly kind: SceneryKind;
    /** Painting px (the 2D plot's), the model's centre on the ground. */
    readonly x: number;
    readonly y: number;
    readonly yaw: number;
    readonly scale?: number;
    readonly rank: SceneryRank;
}

/**
 * Each kind's footprint, half its width (x) and depth (z) in the file's
 * unit cube, read off the desktop tier (`models:tiers` keeps the pilot's
 * bounds), and `base`: the share of that half-extent its ground contact
 * really covers (a conifer stands on its trunk, not its skirt). The
 * footprint is what the checks keep clear; the base is where the ground
 * is sampled to stand it, never floating on a slope.
 */
export const SCENERY_FOOTPRINT: Readonly<Record<SceneryKind, { readonly hx: number; readonly hz: number; readonly base: number }>> = {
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
};

export const CAMP_SCENERY: Partial<Record<TerrainId, readonly CampSceneryPiece[]>> = {
    forest: [
        // The north bank, facing the camera across the clearing: the
        // backdrop. Two hero conifers frame it, the log lies along the lip
        // with mushrooms at its end, and two torches mark the trail north.
        { id: 'north-spruce', kind: 'conifer_a', x: 150, y: 10, yaw: 0, rank: 'hero' },
        { id: 'north-oak', kind: 'conifer_c', x: 440, y: 10, yaw: 0, rank: 'hero' },
        { id: 'north-log', kind: 'log_fallen', x: 340, y: 60, yaw: 8, rank: 'hero' },
        { id: 'north-log-shrooms', kind: 'mushroom_cluster', x: 386, y: 74, yaw: 30, rank: 'detail' },
        { id: 'north-boulder', kind: 'boulder', x: 80, y: 70, yaw: 0, rank: 'hero' },
        { id: 'north-boulder-fern', kind: 'fern', x: 121, y: 78, yaw: -10, rank: 'detail' },
        { id: 'north-rock', kind: 'rock_mossy_a', x: 180, y: 66, yaw: 40, scale: 0.8, rank: 'dressing' },
        { id: 'north-torch-west', kind: 'torch_post', x: 206, y: 50, yaw: 0, rank: 'hero' },
        { id: 'north-torch-east', kind: 'torch_post', x: 294, y: 46, yaw: 0, rank: 'hero' },
        { id: 'north-flowers', kind: 'flower_bush', x: 318, y: 18, yaw: 0, rank: 'dressing' },
        // The west bank: a stump and a slab under the trees, a flower bush,
        // a second oak, and small things at its foot.
        { id: 'west-stump', kind: 'stump_small', x: 62, y: 168, yaw: 15, rank: 'hero' },
        { id: 'west-flowers', kind: 'flower_bush', x: 72, y: 206, yaw: 0, rank: 'dressing' },
        { id: 'west-slab', kind: 'rock_mossy_b', x: 56, y: 252, yaw: 75, rank: 'hero' },
        { id: 'west-shrooms', kind: 'mushroom_cluster', x: 78, y: 292, yaw: -20, rank: 'detail' },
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
        { id: 'south-stump', kind: 'stump_small', x: 340, y: 494, yaw: -40, rank: 'dressing' },
        { id: 'south-shrooms', kind: 'mushroom_cluster', x: 362, y: 506, yaw: 0, rank: 'detail' },
        { id: 'south-grass-west', kind: 'grass_clump', x: 198, y: 512, yaw: 0, rank: 'detail' },
        { id: 'south-grass-east', kind: 'grass_clump', x: 306, y: 512, yaw: 40, rank: 'detail' },
    ],
};

/** A terrain's authored scenery; none where nothing is authored. */
export function campSceneryFor(terrain: TerrainId): readonly CampSceneryPiece[] {
    return CAMP_SCENERY[terrain] ?? [];
}
