import type { TerrainId } from '../terrain-registry';

/**
 * Ground pickups on a base's camp (ticket #3303, step 6): a few authored
 * spots per terrain where a material lies on the ground, to be gathered
 * once and regrown on the garden's day (`shared/lib/camp-pickups/camp-pickups.ts`).
 *
 * Before this the camp paid no material at all — wood, twigs and fibre came
 * from the dungeon haul, the pond and the workshop shelf — so a pickup is a
 * small daily trickle of the starter crafting inputs, never a farm: one stack
 * a node, a handful of nodes a camp.
 *
 * ## Where a node stands
 *
 * Picked against the camp's shipped collision (the `emit:map-obstacles`
 * fixture) by flooding from the arrival spawn, with every structure the deed
 * can build standing on the door (`campSolidBoxes`). A node is:
 *
 *  - standable and walk-up-able from the spawn, for the default walker and
 *    for the roster's largest and smallest;
 *  - outside the largest yard square, so no tier's yard ever grows over it
 *    (the yard is the owner's to build on, and a pickup under a flowerbed
 *    would be a prompt nobody could reach);
 *  - at least `BALANCE.walkUpPromptRadiusPx` from the door, the sign, the
 *    three friend-plot signs and every other node, so the walk-up prompt can
 *    always tell them apart.
 *
 * `camp-pickups.config.spec.ts` holds every row to those rules. A terrain
 * with no row has no pickups; Forest, Cave Stop and Spring are authored so far.
 */

/** One authored pickup spot. */
export interface CampPickupNode {
    /** Stable within its terrain: it keys the take stamp and the grant id. */
    id: string;
    /** Sprite position in plot px, as the walk-up prompt measures it. */
    x: number;
    y: number;
    /** A material from the item registry. */
    itemId: string;
    qty: number;
}

/** The materials a node may lie on the ground as — the starter crafting inputs. */
export const CAMP_PICKUP_ITEMS: readonly string[] = ['wood', 'twigs', 'plant_fiber'];

/** Each terrain's nodes, by terrain. A missing terrain has none. */
export const CAMP_PICKUPS: Readonly<Partial<Record<TerrainId, readonly CampPickupNode[]>>> = {
    forest: [
        // The south-west corner under the tree line, below the 19×19 yard (#6142).
        { id: 'fallen-branch', x: 144, y: 416, itemId: 'wood', qty: 1 },
        // The south-west clearing below the yard, two spots apart.
        { id: 'twig-pile', x: 160, y: 360, itemId: 'twigs', qty: 2 },
        { id: 'tall-grass', x: 216, y: 408, itemId: 'plant_fiber', qty: 2 },
    ],
    cavestop: [
        // The stone ring along the west wall, in the strip between the
        // 19×19 yard's left edge (#6142) and the wall.
        { id: 'fallen-branch', x: 62, y: 288, itemId: 'wood', qty: 1 },
        // The south-west of the hollow, under the rocks, then the green by the south path.
        { id: 'twig-pile', x: 112, y: 400, itemId: 'twigs', qty: 2 },
        { id: 'tall-grass', x: 200, y: 424, itemId: 'plant_fiber', qty: 2 },
    ],
    spring: [
        // The 17×17 yard (#6142) is the strip wall to wall and down the green's
        // south tongue to the map's edge: the two nodes lie in the band under
        // the pool's wall, above the yard, a radius apart and west of the
        // arrival point and the pool's walk-up.
        { id: 'fallen-branch', x: 260, y: 316, itemId: 'wood', qty: 1 },
        { id: 'tall-grass', x: 320, y: 316, itemId: 'plant_fiber', qty: 2 },
    ],
    snow: [
        // A snowfield grows no grass: a branch and a pile of twigs blown
        // down off the drifts' woods, one each side of the field, in the
        // strip between the 19×19 yard (#6142) and the drift's wall.
        { id: 'fallen-branch', x: 130, y: 396, itemId: 'wood', qty: 1 },
        { id: 'twig-pile', x: 470, y: 396, itemId: 'twigs', qty: 2 },
    ],
    garden: [
        // The path is the yard from the clearing down: the two nodes lie on
        // its south stretch, below the yard, a radius apart.
        { id: 'fallen-branch', x: 194, y: 560, itemId: 'wood', qty: 1 },
        { id: 'tall-grass', x: 212, y: 620, itemId: 'plant_fiber', qty: 2 },
    ],
    cliff: [
        // The ledge's west end, past the yard and clear of the signs east:
        // a branch under the pines, the long grass a radius on.
        { id: 'fallen-branch', x: 112, y: 252, itemId: 'wood', qty: 1 },
        { id: 'tall-grass', x: 180, y: 280, itemId: 'plant_fiber', qty: 2 },
    ],
    canyon: [
        // Over the bridge, west: a branch by the wood's edge, twigs under a
        // leafless tree's spread, long grass by the south-west plaza.
        { id: 'fallen-branch', x: 150, y: 412, itemId: 'wood', qty: 1 },
        { id: 'twig-pile', x: 300, y: 372, itemId: 'twigs', qty: 2 },
        { id: 'tall-grass', x: 480, y: 360, itemId: 'plant_fiber', qty: 2 },
    ],
};

/** A terrain's nodes, or none. */
export function campPickupsFor(terrain: TerrainId): readonly CampPickupNode[] {
    return CAMP_PICKUPS[terrain] ?? [];
}

/** One node by id on a terrain, or undefined. */
export function campPickup(terrain: TerrainId, nodeId: string): CampPickupNode | undefined {
    return campPickupsFor(terrain).find(node => node.id === nodeId);
}

/**
 * The words a pickup says, as whole literal keys (`validate:story-keys` scans
 * for literals). `verb` names the walk-up prompt; `taken` takes `{{item}}` and
 * `{{qty}}`; the refusals are what `CampPickupsService.take` answers with.
 */
export const CAMP_PICKUP_KEYS = {
    verb: 'story.home.interact.verb.pickup',
    taken: 'story.home.pickup.taken',
    regrowing: 'story.home.pickup.regrowing',
    visiting: 'story.home.pickup.visiting',
} as const;
