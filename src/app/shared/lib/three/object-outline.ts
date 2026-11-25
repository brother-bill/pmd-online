import type * as THREE from 'three';

/**
 * The hover outline's marks: what every 3D view reads of it to leave a
 * ring alone (`isOutlineMesh`). The outline itself, its hull and cut-out
 * ring and their shaders, is `ObjectOutline` in `object-outline-rings.ts`,
 * a file of its own so a chunk that only reads these marks does not carry
 * it (a bundler places a whole file in one chunk).
 */
export interface ObjectOutlineOptions {
    /** The ring's colour, sRGB. */
    readonly colour: THREE.ColorRepresentation;
    /** Its width on screen, CSS px. */
    readonly widthPx: number;
    /** The outline meshes' name prefix, for a probe. */
    readonly name?: string;
}

/** The smoothed normal a hull is pushed out along: one attribute on the source geometry, made once. */
export const OUTLINE_NORMAL = 'outlineNormal';

/** `userData` flag on every outline mesh, so a pass over a target's materials can leave the ring alone. */
export const OUTLINE_MESH = 'objectOutline';

/** Is this one of an outline's meshes (`OUTLINE_MESH`)? */
export function isOutlineMesh(object: THREE.Object3D): boolean {
    return object.userData[OUTLINE_MESH] === true;
}

