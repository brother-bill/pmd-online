import { districtPropDepth, SHADOW_DEPTH_GAP } from '../../../../features/town/scenes/district/district-plumbing';
import { ROOM_CELL_PX } from '../restaurant-map';

/**
 * A café customer's shadow, for the shift's customers and the idle café's
 * guests alike (#4264 item 10).
 *
 * `sortMonByFeet` puts a shadow one notch under its own body, which is right
 * for a walker and wrong at a table: a guest on a SIDE stool stands in the
 * table's row, so their shadow landed at T + 0.001, over the table (T), its
 * cloth (T + 0.0002) and the food on it (T + 0.0003, `table-tops.ts`); a
 * guest on a FRONT stool, one row down, put it at T + 0.011. A seated shadow
 * therefore goes just under the table's depth, and is drawn smaller and
 * fainter so it reads as the shade under the seat rather than a body's.
 *
 * Pure: the layers call `customerShadow` after `sortMonByFeet` in `place()`
 * each frame and hand the answer to `applyCustomerShadow`.
 */

/** What a seated customer's shadow looks like. */
export const SEATED_SHADOW = {
    /** Of the shadow sheet's own size. */
    scale: 0.6,
    alpha: 0.35,
    /**
     * How far under the table's depth: under the table art (T, or T + 0.0001
     * for a piece drawn above its feet) and its stools, and a small fraction of
     * one row (`ROW_DEPTH_STEP`, 0.01), so it never falls behind the row before.
     */
    underTable: 0.0005,
} as const;

/** A walking or standing customer's shadow: the sheet's own size, a little lighter than a plain walker's. */
export const WALKING_SHADOW = { scale: 1, alpha: 0.8 } as const;

export interface CustomerShadowLook {
    depth: number;
    scale: number;
    alpha: number;
}

/**
 * The depth a round table, and the furniture of its row, sorts at: the row's
 * bottom edge, as `room-art.ts` stands it (`feetY` = the cell's bottom).
 */
export function tableDepth(tableCell: number, w: number): number {
    return districtPropDepth((Math.floor(tableCell / w) + 1) * ROOM_CELL_PX);
}

/**
 * The shadow for a body at `bodyDepth`. `seatedAt` is the depth of the table
 * the customer is seated at (`tableDepth`), or null while they walk, queue or
 * stand. A back-stool guest is already under the table; the rule keeps the
 * shadow under its body there too.
 */
export function customerShadow(bodyDepth: number, seatedAt: number | null): CustomerShadowLook {
    const own = bodyDepth - SHADOW_DEPTH_GAP;
    if (seatedAt === null) return { depth: own, ...WALKING_SHADOW };
    return { depth: Math.min(own, seatedAt - SEATED_SHADOW.underTable), scale: SEATED_SHADOW.scale, alpha: SEATED_SHADOW.alpha };
}

/** The slice of a Phaser sprite the look is written to. */
export interface ShadowTarget {
    depth: number;
    scaleX: number;
    scaleY: number;
    alpha: number;
    setDepth(depth: number): unknown;
    setScale(scale: number): unknown;
    setAlpha(alpha: number): unknown;
}

/**
 * Write `look` onto the shadow, each property only when it changed: Phaser
 * queues a display-list sort on every `setDepth`, and this runs per customer
 * per frame (`sortMonByFeet`'s reason).
 */
export function applyCustomerShadow(shadow: ShadowTarget, look: CustomerShadowLook): void {
    if (shadow.depth !== look.depth) shadow.setDepth(look.depth);
    if (shadow.scaleX !== look.scale || shadow.scaleY !== look.scale) shadow.setScale(look.scale);
    if (shadow.alpha !== look.alpha) shadow.setAlpha(look.alpha);
}
