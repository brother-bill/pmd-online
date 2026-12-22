/* global process, console -- a Node CLI script; docs/reference gets no Node globals from the lint config */
// The guide tiles PixelLab drew the first version from:
//
//   node motion/sky/guides.mjs [out-dir]        (default motion/sky/guides)
//
// cloud-01.png … cloud-10.png: each cloud painted in the backdrop's sky, cut
// out on transparency and centered on a 64x64 tile at 1:1. They were the
// frames the first version was drawn from; the sheet is not made from them.
// band-x3.png is for people: the band with every tile's cloud boxed in red,
// over the same band as the strip repaints it, without its clouds and with
// everything the strip may never touch left as a checkerboard.
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createImage, writePng } from '../../pipeline/png.mjs';
import { H, HERE, S, TILE, W, at, readBand, rgbAt, unpack } from './sky.mjs';

const out = resolve(process.argv[2] ?? resolve(HERE, 'guides'));
mkdirSync(out, { recursive: true });
const { backdrop, plate, sky, clouds } = readBand();

const set = (image, x, y, rgb) => image.data.set([...rgb, 255], (y * image.width + x) * 4);

for (const cloud of clouds) {
    const tile = createImage(TILE, TILE);
    for (const [x, y] of cloud.pixels) set(tile, x - cloud.tileX, y - cloud.tileY, unpack(rgbAt(backdrop, x, y)));
    writePng(resolve(out, `${cloud.id}.png`), tile);
    const { box } = cloud;
    console.log(`${cloud.id}  ${box.w}x${box.h} at (${box.x}, ${box.y}), tile corner (${cloud.tileX}, ${cloud.tileY})`);
}

const band = createImage(W * S, H * 2 * S);
for (let y = 0; y < H * S; y++) {
    for (let x = 0; x < W * S; x++) {
        const sx = Math.floor(x / S);
        const sy = Math.floor(y / S);
        set(band, x, y, unpack(rgbAt(backdrop, sx, sy)));
        const check = ((x >> 3) + (y >> 3)) & 1 ? 200 : 235;
        set(band, x, y + H * S, sky[at(sx, sy)] ? unpack(plate[at(sx, sy)]) : [check, check, check]);
    }
}
for (const { box } of clouds) {
    const [x0, y0, x1, y1] = [box.x - 2, box.y - 2, box.x + box.w + 2, box.y + box.h + 2].map(v => v * S);
    for (let x = x0; x < x1; x++) for (const y of [y0, y0 + 1, y1 - 2, y1 - 1]) set(band, x, y, [220, 0, 40]);
    for (let y = y0; y < y1; y++) for (const x of [x0, x0 + 1, x1 - 2, x1 - 1]) set(band, x, y, [220, 0, 40]);
}
writePng(resolve(out, 'band-x3.png'), band);
