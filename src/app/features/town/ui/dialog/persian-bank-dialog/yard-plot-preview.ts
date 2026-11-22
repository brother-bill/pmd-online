import { yardDoorCell } from '../../../../../shared/lib/home-layout/placement';

/**
 * The picture beside a yard upgrade at Persian's counter (#4606): the yard
 * as it is, drawn inside the size on offer, both about the house cell.
 *
 * A yard grows about its door (`growHomeRooms`), and every side is odd, so
 * the current outline sits centered in the new one and the house's cell is
 * the middle of both. Pure: one cell is one unit of the picture's viewBox.
 * Where the new size is narrower than the current one on a side (it never
 * is for a row on sale, since each row holds the one before), the picture is
 * drawn as wide as the larger of the two, so nothing is clipped.
 */
export interface YardPlotPreview {
    /** The picture's size in cells: the larger of the two sizes, side by side. */
    w: number;
    h: number;
    viewBox: string;
    /** The current outline, in cells, within the picture. */
    current: { x: number; y: number; w: number; h: number };
    /** The house's cell (the door), within the picture. */
    house: { x: number; y: number };
    /** Every cell of the picture; `owned` for a cell of the current yard. */
    cells: { key: string; x: number; y: number; owned: boolean }[];
}

export function yardPlotPreview(
    current: { w: number; h: number },
    next: { w: number; h: number },
): YardPlotPreview {
    const w = Math.max(current.w, next.w);
    const h = Math.max(current.h, next.h);
    const outer = yardDoorCell({ w, h });
    const inner = yardDoorCell(current);
    const box = { x: outer.x - inner.x, y: outer.y - inner.y, w: current.w, h: current.h };
    const cells: YardPlotPreview['cells'] = [];
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const owned = x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h;
            cells.push({ key: `${x},${y}`, x, y, owned });
        }
    }
    return { w, h, viewBox: `0 0 ${w} ${h}`, current: box, house: outer, cells };
}
