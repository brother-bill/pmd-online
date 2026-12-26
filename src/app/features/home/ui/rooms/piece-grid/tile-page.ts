/** A box to fill with tiles, and the least a tile takes, all in the box's own CSS px. */
export interface TileRoom {
    readonly width: number;
    readonly height: number;
    readonly tileWidth: number;
    readonly tileHeight: number;
    readonly gap: number;
    /** How much higher than its least a tile may be, where there is room to spare. */
    readonly grow?: number;
}

/** As many whole tiles as fit. */
export interface TileFit {
    readonly columns: number;
    readonly rows: number;
    /** Every tile is this much higher than its least: what the rows leave over goes to the pictures first. */
    readonly taller: number;
    /** Between two rows, which share the rest. */
    readonly rowGap: number;
}

/** More than this between two rows, and they no longer look like one list. */
const MOST_ROW_GAP = 12;

/** Never less than one tile; null for a box that is not laid out. */
export function fitTiles({ width, height, tileWidth, tileHeight, gap, grow = 0 }: TileRoom): TileFit | null {
    if (!(width > 0 && height > 0 && tileWidth > 0 && tileHeight > 0)) return null;
    const columns = Math.max(1, Math.floor((width + gap) / (tileWidth + gap)));
    const rows = Math.max(1, Math.floor((height + gap) / (tileHeight + gap)));
    const taller = Math.min(grow, Math.max(0, Math.floor((height - rows * tileHeight - (rows - 1) * gap) / rows)));
    const over = height - rows * (tileHeight + taller);
    const rowGap = rows > 1 ? Math.min(MOST_ROW_GAP, Math.max(gap, Math.floor(over / (rows - 1)))) : gap;
    return { columns, rows, taller, rowGap };
}

/** The page that has the tile at `index`, of a list of `total`. */
export function pageOf(index: number, size: number, total: number): number {
    return Math.floor(Math.max(0, Math.min(index, total - 1)) / size);
}
