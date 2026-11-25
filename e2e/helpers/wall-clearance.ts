/**
 * Is a drawn Pokémon clear of the walls (owner playtest 2026-11-21: "that
 * should not happen regardless of pokemon size, always keep them within the
 * walls/house")? The judgment over the 3D probes' raw geometry, world units:
 * `__pmdTestApi.home3d.walkerClearance()` (`roomActorClearance`, `home-3d-probe.ts`) and
 * `__pmdTestApi.camp3d.walkerClearance()` (`campWalkerClearance`, `camp-3d-probe.ts`).
 * Kept here, not in the probes, so the 3D chunks carry none of it.
 */

/** One drawn body (`Home3dActorReach`): feet, reach either side, the z its depth stands on, upright or flat. */
export interface ActorReach {
    readonly id: string;
    readonly x: number;
    readonly z: number;
    readonly left: number;
    readonly right: number;
    readonly depthZ: number;
    readonly upright: boolean;
}

/** Half the walker's 16 px body, world units (a cell is 16 px and half a world unit). */
const BODY_HALF = 8 * (0.5 / 16);
/** A float's worth: feet stop ON a face. */
const TOUCH = 1e-3;

/** Why this body is inside the room's walls, or null when it is clear. */
export function roomWallFault(
    walls: { readonly left: number; readonly right: number; readonly back: number },
    actor: ActorReach,
): string | null {
    if (actor.x - actor.left < walls.left - TOUCH) return `${actor.id} reaches ${(walls.left - (actor.x - actor.left)).toFixed(3)} into the left wall`;
    if (actor.x + actor.right > walls.right + TOUCH) return `${actor.id} reaches ${(actor.x + actor.right - walls.right).toFixed(3)} into the right wall`;
    if (!actor.upright) return `${actor.id} sorts flat, so the back wall can cut its head`;
    if (actor.depthZ <= walls.back) return `${actor.id} sorts behind the back wall's face (${actor.depthZ.toFixed(3)} <= ${walls.back.toFixed(3)})`;
    return null;
}

/**
 * Why this body is inside the house, or null when it is clear: its feet
 * inside the house's footprint, or standing in front of the house within
 * its width with a depth the house's front could cover. A body behind the
 * house is hidden by it, as it should be.
 */
export function houseFault(
    house: { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number },
    actor: ActorReach,
): string | null {
    const across = (half: number, right = half) => actor.x + right > house.minX && actor.x - half < house.maxX;
    if (across(BODY_HALF) && actor.z > house.minZ && actor.z < house.maxZ - TOUCH) {
        return `${actor.id}'s feet stand ${(house.maxZ - actor.z).toFixed(3)} inside the house`;
    }
    if (across(actor.left, actor.right) && actor.z >= house.maxZ - TOUCH && (!actor.upright || actor.depthZ <= house.maxZ)) {
        return `${actor.id} stands in front of the house, but its depth (${actor.depthZ.toFixed(3)}) is not in front of the front face (${house.maxZ.toFixed(3)})`;
    }
    return null;
}
