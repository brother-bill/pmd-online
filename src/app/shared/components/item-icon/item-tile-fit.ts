import { BALANCE } from '../../config/balance.config';

/**
 * How a list of ITEM TILES is laid out: the one row shape the Kecleon
 * counters and Kangaskhan Storage share (`PmdItemTileComponent`).
 *
 * The Kecleon counters got tiles first (owner, 2026-11-04: "kecleon's shop
 * doesn't show many items [...] Most of it is empty space"): the icon, the
 * name beside it and the price, where a 44px icon cell hid everything but
 * the art behind the cursor. Then storage, whose grid of bare icons grew to
 * fill its row (owner, 2026-11-20):
 *
 * > "kangaskhan storage UI should be similar to the kecleon shop. having the
 * > name next to the icon and quantity is helpful without having to click on
 * > individual items. Also the icons are too large in current kangaskhan
 * > storage [...] we should make these types of lists consistent."
 *
 * So both lists are tiles now, always, and a list longer than a page PAGES
 * its tiles (the icon grid's rail and its arrow-at-the-edge page turn) rather
 * than falling back to bare icons, which the shop did until then.
 *
 * Pure arithmetic over the grid's measured box, in the pane's authored px
 * (`clientWidth` / `clientHeight`, which a CDK pane's zoom does not touch),
 * so it is checked without a browser. The tile WIDTH and HEIGHT the tile
 * draws at are the numbers chosen here (`PmdItemTileFitDirective` publishes
 * them as `--pmd-tile-w` / `--pmd-tile-h`), so the CSS and this arithmetic
 * cannot drift.
 */

/** The narrowest a tile may be: an icon beside a short name and a number. */
export const ITEM_TILE_MIN_WIDTH = 140;

/**
 * A tile's height: the name line and the line under it, plus the ring
 * clearance on both sides and the border, rounded up with a little air.
 * The 32px art box beside them fits inside it.
 */
export const ITEM_TILE_HEIGHT = 46;

/**
 * The gap between tiles, as an UPPER bound: the CSS gap is
 * `--ui-space-2` (4px times `--ui-chrome`, which is at most 1), so a fit
 * counted with 4 never overflows a box laid out with less.
 */
export const ITEM_TILE_GAP = 4;

export interface ItemTileFit {
    /** Tiles per row. */
    readonly cols: number;
    /**
     * Each tile's drawn width in authored px: the row shared out over `cols`,
     * one px kept in hand for `offsetWidth`'s rounding, so the icon grid's
     * own `floor(box / stride)` reads back exactly `cols`.
     */
    readonly width: number;
    /** Tile height in authored px. */
    readonly height: number;
    /** Rows of tiles one page holds. */
    readonly rows: number;
}

/**
 * The tile layout for `count` items in a `width` x `height` box, or null
 * when nothing has been measured yet (or there is nothing to lay out).
 *
 * Never more columns than items: a lone item is one wide tile, not a narrow
 * one beside empty slots. Never more than `maxColumns` either, the icon
 * grid's own cap (`BALANCE.iconGridMaxColumns`): a row the grid slices at
 * eight must not be drawn for ten.
 */
export function itemTileFit(
    box: { width: number; height: number },
    count: number,
    maxColumns: number = BALANCE.iconGridMaxColumns,
): ItemTileFit | null {
    if (count <= 0 || box.width <= 0 || box.height <= 0) return null;
    const fits = Math.floor((box.width + ITEM_TILE_GAP) / (ITEM_TILE_MIN_WIDTH + ITEM_TILE_GAP));
    const cols = Math.max(1, Math.min(fits, Math.floor(maxColumns), count));
    const width = Math.max(1, Math.floor((box.width - ITEM_TILE_GAP * (cols - 1)) / cols) - 1);
    const rows = Math.max(1, Math.floor((box.height + ITEM_TILE_GAP) / (ITEM_TILE_HEIGHT + ITEM_TILE_GAP)));
    return { cols, width, height: ITEM_TILE_HEIGHT, rows };
}
