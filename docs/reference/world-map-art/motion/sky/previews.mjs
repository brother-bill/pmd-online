/* global process, console, Buffer -- a Node CLI script; docs/reference gets no Node globals from the lint config */
// What the owner looks at: the sheet over the backdrop at x3, as the map
// shows it, down to row 120 so the pillars and the isles are in the picture.
//
//   node motion/sky/previews.mjs [sheet.png] [out-dir]
//                (default the sheet itself, motion/sky/previews)
//
// sky-x3.gif is one whole loop at the game's own speed, 10 pictures a second
// (ffmpeg writes it). still-x3.png is the picture reduced motion keeps.
// moments-x3.png is the loop at 0, 60, 120 and 180 seconds, top to bottom.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createImage, readPng, writePng } from '../../pipeline/png.mjs';
import { BACKDROP, H, HERE, LOOP_SECONDS, S, STRIP, W, drawBand, rgbAt, shiftsAt, unpack } from './sky.mjs';

const FPS = 10;
const WIDTH = W * S;
const HEIGHT = 120 * S;
const sheet = readPng(resolve(process.argv[2] ?? STRIP));
const out = resolve(process.argv[3] ?? resolve(HERE, 'previews'));
const backdrop = readPng(BACKDROP);
mkdirSync(out, { recursive: true });
const draw = drawBand(sheet, backdrop);

/** The top of the map `seconds` into the loop, one packed color a screen px. */
const base = Int32Array.from({ length: WIDTH * HEIGHT }, (_, i) => rgbAt(backdrop, Math.floor((i % WIDTH) / S), Math.floor(i / WIDTH / S)));
const shot = seconds => {
    const picture = base.slice();
    picture.set(draw(shiftsAt(seconds)).subarray(0, WIDTH * H * S));
    return picture;
};

const png = (name, moments) => {
    const image = createImage(WIDTH, HEIGHT * moments.length);
    moments.forEach((seconds, k) => shot(seconds).forEach((rgb, i) => image.data.set([...unpack(rgb), 255], (k * WIDTH * HEIGHT + i) * 4)));
    writePng(join(out, name), image);
};
png('still-x3.png', [0]);
png('moments-x3.png', [0, 1, 2, 3].map(k => (k * LOOP_SECONDS) / 4));

// Indexed pictures go in, so every color stays exact. Entry 255 is the clear
// one ffmpeg needs to store only the pixels that changed.
const colors = [...new Set([...base, ...shot(0)])];
const index = new Uint8Array(1 << 24);
colors.forEach((rgb, i) => (index[rgb] = i));
const table = Buffer.alloc(1024);
colors.forEach((rgb, i) => table.writeUInt32LE((0xff000000 | rgb) >>> 0, i * 4));
const args = ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'pal8', '-s', `${WIDTH}x${HEIGHT}`, '-r', `${FPS}`, '-i', '-', '-loop', '0', join(out, 'sky-x3.gif')];
const ffmpeg = spawn('ffmpeg', args, { stdio: ['pipe', 'inherit', 'inherit'] });
const closed = once(ffmpeg, 'close');
for (let frame = 0; frame < LOOP_SECONDS * FPS; frame++) {
    const picture = Buffer.allocUnsafe(WIDTH * HEIGHT + table.length);
    const seen = shot(frame / FPS);
    for (let i = 0; i < seen.length; i++) picture[i] = index[seen[i]];
    table.copy(picture, seen.length);
    if (!ffmpeg.stdin.write(picture)) await once(ffmpeg.stdin, 'drain');
}
ffmpeg.stdin.end();
const [code] = await closed;
if (code !== 0) throw new Error(`ffmpeg ended with ${code}`);
console.log(`${out}: still-x3.png, moments-x3.png, sky-x3.gif (${LOOP_SECONDS} s, ${LOOP_SECONDS * FPS} pictures)`);
