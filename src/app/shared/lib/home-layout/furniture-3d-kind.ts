import type { FurnitureDef } from '../../config/furniture-registry';
import { mirrorCompass, turnClockwise, type Compass } from './facing';

/**
 * What the home's 3D view draws a furniture row as (design doc 58 §2.4).
 *
 * A picture stood up as one card is a flat sign the moment the camera
 * orbits (§2.1), so a boxy piece becomes a box cut from its own art (§2.3)
 * and a piece a box cannot draw gets an eight-view turnaround (§2.5). This
 * is the one place that decides which, so the renderer, the audit's
 * `kind3d` column and the spec cannot disagree.
 *
 * Pure, and every import is `import type` or the import-free `facing.ts`,
 * for the reason `projection-audit.ts` gives: the audit script borrows it
 * without the app's module graph.
 */
export type Furniture3dKind = 'floor-decal' | 'wall-decal' | 'card' | 'box' | 'turnaround';

/** What the rule reads off a row, and nothing more. */
export type Furniture3dRow = Pick<FurnitureDef, 'layer' | 'view3d' | 'boxTop' | 'turnaround' | 'liesFlat'>;

/**
 * The rules, in order:
 *
 *  1. the layer decides decals, and a surface item is a card, unless its
 *     row lies flat on its host's top (`liesFlat`, a book): a floor decal
 *     laid on that top;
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
            return def.liesFlat ? 'floor-decal' : 'card';
        case 'object':
            break;
    }
    if (def.view3d) return def.view3d;
    if (def.turnaround) return 'turnaround';
    if (def.boxTop !== undefined) return 'box';
    return 'card';
}

/**
 * The strip view a rotation draws (doc 58 §2.5), whatever the camera does:
 * the frame whose declared way (`frames`, one per frame) is where the piece
 * faces at `rot`, `facing` turned clockwise by `rot` quarter-turns, which is
 * where its 3D model faces too. A strip without that view draws a stand-in:
 * the opposite side view mirrored, or, for the back, the front mirrored (a
 * two-view strip is drawn front and back alike). `shows` is the way the
 * drawn picture faces, which differs from the wanted way only for the
 * front standing in for the back.
 *
 * Generated strips do not share one order: half of batch 2 is S, E, N, W
 * and half S, W, N, E, and the patchwork bed's starts on a side view
 * (2026-11-29 audit, `furniture-facing.spec.ts`), so the order is read off
 * each sheet and declared on its row, never assumed.
 */
export function turnaroundFrame(
    frames: readonly (Compass | null)[], rot: 0 | 1 | 2 | 3, facing: Compass = 'S',
): { frame: number; flipX: boolean; shows: Compass } {
    if (![2, 4, 8].includes(frames.length)) throw new Error(`Unsupported turnaround strip: ${frames.length} frames`);
    const want = turnClockwise(facing, rot);
    const exact = frames.indexOf(want);
    if (exact >= 0) return { frame: exact, flipX: false, shows: want };
    const mirrored = frames.indexOf(mirrorCompass(want));
    if (want !== 'N' && want !== 'S' && mirrored >= 0) return { frame: mirrored, flipX: true, shows: want };
    const front = frames.indexOf(want === 'N' ? 'S' : 'N');
    if (front >= 0) return { frame: front, flipX: true, shows: want === 'N' ? 'S' : 'N' };
    throw new Error(`Turnaround strip has no view for ${want}: ${frames.join(',')}`);
}
