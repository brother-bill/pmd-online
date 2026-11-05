/**
 * Ware TILES instead of icon cells, when the whole shelf fits as tiles
 * (owner, 2026-11-04):
 *
 * > "kecleon's shop doesn't show many items, and thus, doesn't take up much
 * > space in the dialog. Most of it is empty space. [...] its not like
 * > storage where items leave and disappear."
 *
 * A daily counter holds six to a dozen wares, and the 44px icon grid built
 * for a sixty-slot storage box showed them as one short row in a dialog-sized
 * hole. A TILE spells out what a cell hides behind the cursor: the icon, the
 * name, the price in gold, and what the ware does. Tiles are used only when
 * EVERY ware on the shelf fits on one page of them; a shelf that would page
 * (a full bag on the Sell tab, a big Wares shelf) keeps the dense icon grid,
 * which is what paging is for.
 *
 * Pure arithmetic over the shelf's measured box, in the pane's authored px
 * (`clientWidth` / `clientHeight`, which a CDK pane's zoom does not touch),
 * so it is checked without a browser. The tile HEIGHT the template binds is
 * the number chosen here, so the CSS and this arithmetic cannot drift.
 */

/** The narrowest a tile may be: an icon, a short name and a price. */
export const WARE_TILE_MIN_WIDTH = 170;

/**
 * Tile heights, roomiest first: three lines of description, two, then one. Each is
 * the name line + the description lines + the ring clearance on both sides
 * + the border, rounded up with a little air.
 */
export const WARE_TILE_HEIGHTS = { threeLines: 74, twoLines: 60, oneLine: 46 } as const;

/**
 * The gap between tiles, as an UPPER bound: the CSS gap is
 * `--ui-space-2` (4px times `--ui-chrome`, which is at most 1), so a fit
 * counted with 4 never overflows a box laid out with less.
 */
export const WARE_TILE_GAP = 4;

export interface WareTileFit {
    /** Tiles per row; the CSS divides the row's width by it. */
    readonly cols: number;
    /** Tile height in authored px. */
    readonly height: number;
    /** Description lines the height leaves room for. */
    readonly descLines: 1 | 2 | 3;
}

/**
 * The roomiest tile layout that shows all `count` wares at once in a
 * `width` x `height` box, or null when even one-line tiles would page (or
 * nothing has been measured yet).
 */
export function wareTileFit(box: { width: number; height: number }, count: number): WareTileFit | null {
    if (count <= 0 || box.width <= 0 || box.height <= 0) return null;
    const cols = Math.max(1, Math.floor((box.width + WARE_TILE_GAP) / (WARE_TILE_MIN_WIDTH + WARE_TILE_GAP)));
    // Never more columns than wares: a lone ware is one wide tile, not a
    // narrow one beside empty slots.
    const used = Math.min(cols, count);
    const rowsNeeded = Math.ceil(count / used);
    for (const [height, descLines] of [
        [WARE_TILE_HEIGHTS.threeLines, 3],
        [WARE_TILE_HEIGHTS.twoLines, 2],
        [WARE_TILE_HEIGHTS.oneLine, 1],
    ] as const) {
        const rowsFit = Math.floor((box.height + WARE_TILE_GAP) / (height + WARE_TILE_GAP));
        if (rowsFit >= rowsNeeded) return { cols: used, height, descLines };
    }
    return null;
}
