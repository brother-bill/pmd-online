// What the sea strip covers (doc 41 §4.4), and which of its pixels are water.
//
// Shared by guides.mjs, build.mjs, check.mjs and previews.mjs, so the mask
// the strip is cut with is the one it is checked against. The mask is read
// off the committed painting on every run, never off a saved file.
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng } from '../../pipeline/png.mjs';
import { RAMPS } from '../../pipeline/ramps.mjs';
import { toHex } from '../../pipeline/raster.mjs';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const PACKAGE = resolve(HERE, '../..');
export const STRIP_PATH = resolve(PACKAGE, 'feature/world-map/sea.png');

/** `WORLD_MAP_STRIPS.sea` in `world-map.config.ts`, in source px of the painting. */
export const RECT = { x: 156, y: 300, w: 276, h: 60 };
export const FRAMES = 8;
export const FPS = 8;
/** The size the map shows a source pixel at on a 1920x1080 stage. */
export const SCALE = 3;

/**
 * Columns at each side of the rect that never move, and the columns after
 * them over which the motion fades in. The sea outside the rect is still, so
 * without this the moving water would end on a vertical line.
 */
export const STILL = 10;
export const FADE = 12;

/**
 * The river is water but not open water. Above this painting row its last
 * reach, between these columns, stays still and clear in the strip.
 */
const RIVER_MOUTH = { x0: 257, x1: 267, y: 336 };

/** The painting's sea, dark to light: its deep water up to its foam. */
export const SEA = RAMPS.sea;

export function readBackdrop() {
    return readPng(resolve(PACKAGE, 'feature/world-map/backdrop.png'));
}

export function hexAt(image, x, y) {
    const o = (y * image.width + x) * 4;
    return toHex([image.data[o], image.data[o + 1], image.data[o + 2]]);
}

/**
 * 1 for every rect pixel that is open water in the painting, 0 for the rest.
 * Open water is a sea-ramp color reached from the painting's bottom row
 * through other sea-ramp pixels, side to side or up and down. Rocks, cliff,
 * beach and plateau hold none of those colors at the shore.
 */
export function waterMask(backdrop) {
    const { x: rx, y: ry, w, h } = RECT;
    const isSea = (x, y) => {
        const px = rx + x;
        const py = ry + y;
        if (py < RIVER_MOUTH.y && px >= RIVER_MOUTH.x0 && px <= RIVER_MOUTH.x1) return false;
        return SEA.includes(hexAt(backdrop, px, py));
    };
    const mask = new Uint8Array(w * h);
    const queue = [];
    const visit = (x, y) => {
        if (x < 0 || y < 0 || x >= w || y >= h || mask[y * w + x] || !isSea(x, y)) return;
        mask[y * w + x] = 1;
        queue.push([x, y]);
    };
    for (let x = 0; x < w; x++) visit(x, h - 1);
    while (queue.length) {
        const [x, y] = queue.pop();
        visit(x - 1, y);
        visit(x + 1, y);
        visit(x, y - 1);
        visit(x, y + 1);
    }
    return mask;
}

/**
 * How the rect is cut into PixelLab frames. Its longest side is 256 px and
 * the rect is 276, so either one wide tile, whose two missing 10 px strips
 * are the `STILL` columns, or three overlapping ones. Both show the land
 * above the shore, so the model can see what the water meets.
 */
export const TILE_Y = 264;
export const TILE_H = 96;
export const LAYOUTS = {
    wide: [{ id: 'wide', x: 166, w: 256 }],
    thirds: [
        { id: 'west', x: 156, w: 128 },
        { id: 'middle', x: 230, w: 128 },
        { id: 'east', x: 304, w: 128 },
    ],
};
