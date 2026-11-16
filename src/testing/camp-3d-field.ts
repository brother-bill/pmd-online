import { decodeCampHeightfield, type CampHeightfield } from '../app/features/home/view-3d/camp/camp-heightfield';

/**
 * A small camp ground for the camp-3d specs: 40×40 texels (320×320 painting
 * px) climbing east, `RAMP_BASE + RAMP_STEP` a texel column, with a flat
 * square at `FLAT_VALUE` over texels 10..26 each way, so every bilinear
 * sample over painting px 84..212 is flat. A yard of 6×6 cells at
 * `FLAT_YARD_ORIGIN` (px 96..192) stands wholly on it.
 */
export const RAMP_BASE = 20;
export const RAMP_STEP = 5;
export const FLAT_VALUE = 100;
export const FLAT_TEXELS = { from: 10, to: 26 } as const;
export const FLAT_YARD_ORIGIN = { x: 96, y: 96 } as const;

export function campTestField(): CampHeightfield {
    const cols = 40;
    const rows = 40;
    const data = new Uint8Array(cols * rows);
    for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
            const flat = i >= FLAT_TEXELS.from && i <= FLAT_TEXELS.to && j >= FLAT_TEXELS.from && j <= FLAT_TEXELS.to;
            data[j * cols + i] = flat ? FLAT_VALUE : RAMP_BASE + RAMP_STEP * i;
        }
    }
    return decodeCampHeightfield({ w: cols, h: rows, data });
}
