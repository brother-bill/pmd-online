import { PMD_DIRECTIONS } from '../grid/grid-util';
import type { Direction8 } from '../../types/grid';

/**
 * Which row of which sheet draws a body facing `wanted`, when the sheet may
 * not have that row.
 *
 * Every sprite comes from SpriteCollab, and not every species there is drawn
 * in all eight directions for every animation (owner, 2026-12-19). The CDN's
 * manifest says which rows a sheet has (`available_directions`), and the
 * sprite manager registers an animation for those rows only. Farigiraf's
 * Idle, for one, has no `left` and no `right` row. The driver used to answer
 * a missing row with `down` (then `right`, `left`, `up`), so a Farigiraf that
 * stopped walking sideways turned to face the camera or the wall, never the
 * side (player report 2026-12-13, "Farigiraf seems to be unable to face to
 * the sides").
 *
 * The rule, in order:
 *  1. the sheet's own row for `wanted`;
 *  2. a sheet with exactly ONE row is direction-less, not short of rows
 *     (every Sleep sheet on the CDN draws only `down`): that row;
 *  3. the nearest row the sheet has, at most 45° off (`left` draws
 *     `down-left`, then `up-left`): still a body facing that side;
 *  4. when the caller allows a still, the first frame of Walk in `wanted`
 *     (`walk-still`), so the body at least faces the way it should;
 *  5. only then a row of the sheet facing elsewhere (`other`): `down`,
 *     `right`, `left`, `up`, then any. A body drawn the wrong way beats a
 *     blank one.
 *
 * `none` means the sheet has no row at all. Pure: the driver
 * (`PMDAnimationDriver`, which every body in the dungeon and the town draws
 * through) and the DOM still (`loadSpriteStill`) both ask it.
 */
export type DrawnDirection =
    /** The sheet itself, in `direction`: `wanted`, a 45° neighbor, or a one-row sheet's row. */
    | { readonly kind: 'sheet'; readonly direction: Direction8 }
    /** Walk's first frame in `direction` (the wanted one), held still. */
    | { readonly kind: 'walk-still'; readonly direction: Direction8 }
    /** The last resort: a row of the sheet that faces another way. */
    | { readonly kind: 'other'; readonly direction: Direction8 }
    | { readonly kind: 'none' };

/**
 * The two rows 45° either side of each facing, the one to try first first.
 * A side facing tries the row turned toward the camera before the one
 * turned away; a diagonal tries its side before its up or down, since which
 * side a body faces is what a player reads first.
 */
export const NEIGHBOR_DIRECTIONS: Readonly<Record<Direction8, readonly [Direction8, Direction8]>> = {
    down: ['down-right', 'down-left'],
    'down-right': ['right', 'down'],
    right: ['down-right', 'up-right'],
    'up-right': ['right', 'up'],
    up: ['up-right', 'up-left'],
    'up-left': ['left', 'up'],
    left: ['down-left', 'up-left'],
    'down-left': ['left', 'down'],
};

/** Rows tried, in order, when neither `wanted` nor its neighbors are drawn (the order before 2026-12-19). */
const LAST_RESORT: readonly Direction8[] = ['down', 'right', 'left', 'up', ...PMD_DIRECTIONS];

export interface DrawnDirectionOptions {
    /**
     * Does Walk have a playable row for this direction? Omit it (or answer
     * false) where a Walk still must not stand in: the walk itself, a sleep
     * pose, an emote.
     */
    readonly walkHas?: (direction: Direction8) => boolean;
}

export function drawnDirection(
    wanted: Direction8,
    has: (direction: Direction8) => boolean,
    options: DrawnDirectionOptions = {},
): DrawnDirection {
    if (has(wanted)) return { kind: 'sheet', direction: wanted };
    const rows = PMD_DIRECTIONS.filter(has);
    if (rows.length === 0) return { kind: 'none' };
    if (rows.length === 1) return { kind: 'sheet', direction: rows[0] };
    const near = NEIGHBOR_DIRECTIONS[wanted]?.find(has);
    if (near) return { kind: 'sheet', direction: near };
    if (options.walkHas?.(wanted)) return { kind: 'walk-still', direction: wanted };
    const other = LAST_RESORT.find(has) ?? rows[0];
    return { kind: 'other', direction: other };
}

/**
 * The directions an animation's manifest entry lacks, for a sheet that is
 * directional at all: `available_directions` absent means all eight (the
 * sprite manager reads it the same way), and a one-row sheet lacks nothing.
 */
export function missingDirections(available: readonly string[] | undefined): Direction8[] {
    if (!available || available.length <= 1) return [];
    return PMD_DIRECTIONS.filter(direction => !available.includes(direction));
}
