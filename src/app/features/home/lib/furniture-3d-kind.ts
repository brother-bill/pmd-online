import type { FurnitureDef } from '../../../shared/config/furniture-registry';

/**
 * What the home's 3D view draws a furniture row as (design doc 58 §2.4).
 *
 * A picture stood up as one card is a flat sign the moment the camera
 * orbits (§2.1), so a boxy piece becomes a box cut from its own art (§2.3)
 * and a piece a box cannot draw gets an eight-view turnaround (§2.5). This
 * is the one place that decides which, so the renderer, the audit's
 * `kind3d` column and the spec cannot disagree.
 *
 * Pure, and every import is `import type`, for the reason
 * `projection-audit.ts` gives: the audit script borrows it without the
 * app's module graph.
 */
export type Furniture3dKind = 'floor-decal' | 'wall-decal' | 'card' | 'box' | 'turnaround';

/** What the rule reads off a row, and nothing more. */
export type Furniture3dRow = Pick<FurnitureDef, 'layer' | 'view3d' | 'boxTop' | 'turnaround'>;

/**
 * The rules, in order:
 *
 *  1. the layer decides decals, and a surface item is a card — today's
 *     behaviour, which no field overrides;
 *  2. `view3d` wins when set (the spec holds it to the art it needs);
 *  3. a `turnaround` sheet makes a turnaround;
 *  4. a `boxTop` makes a box;
 *  5. everything else is a card.
 */
export function furniture3dKind(def: Furniture3dRow): Furniture3dKind {
    switch (def.layer) {
        case 'floor':
        case 'rug':
            return 'floor-decal';
        case 'wall':
            return 'wall-decal';
        case 'surface':
            return 'card';
        case 'object':
            break;
    }
    if (def.view3d) return def.view3d;
    if (def.turnaround) return 'turnaround';
    if (def.boxTop !== undefined) return 'box';
    return 'card';
}

/** Cardinal view by clockwise quarter turn; independent of the camera (doc 58 §2.5). */
export function turnaroundFrame(frames: number, rot: 0 | 1 | 2 | 3): { frame: number; flipX: boolean } {
    switch (frames) {
        case 8: return { frame: rot * 2, flipX: false };
        case 4: return { frame: rot, flipX: false };
        case 2: return { frame: rot % 2, flipX: rot >= 2 };
        default: throw new Error(`Unsupported turnaround strip: ${frames} frames`);
    }
}
