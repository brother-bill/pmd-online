/* global process, console -- a Node CLI script; docs/reference gets no Node globals from the lint config */
// The painting's sky, taken apart into the sheet the game drifts:
//
//   node motion/sky/compose.mjs [out.png]       (default feature/world-map/sky.png)
//
// Row 0 is the sky with no cloud on it, painted wherever the backdrop is sky
// and clear over everything else. Rows 1 to 3 are the cloud layers of
// `LAYERS`, each cloud the painting's own pixels where the painting has it.
// The game puts the three over row 0, clips them to it and moves them. At
// rest the sheet is the painting again, pixel for pixel.
import { resolve } from 'node:path';
import { createImage, writePng } from '../../pipeline/png.mjs';
import { H, LAYERS, ROWS, STRIP, W, at, readBand, rgbAt, unpack } from './sky.mjs';

const out = resolve(process.argv[2] ?? STRIP);
const { backdrop, plate, sky, clouds } = readBand();

const sheet = createImage(W, H * ROWS);
const set = (row, x, y, rgb) => sheet.data.set([...unpack(rgb), 255], ((row * H + y) * W + x) * 4);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (sky[at(x, y)]) set(0, x, y, plate[at(x, y)]);
LAYERS.forEach((layer, i) => {
    for (const id of layer.clouds) for (const [x, y] of clouds.find(c => c.id === id).pixels) set(i + 1, x, y, rgbAt(backdrop, x, y));
});
writePng(out, sheet);
console.log(`${out}: ${W}x${H * ROWS}, the sky and ${LAYERS.length} cloud layers`);
