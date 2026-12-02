/**
 * The wiki pictures' encoders (README.md in this folder): a PNG still to a
 * WebP still, and a rendered clip to a looping animated WebP. ffmpeg does
 * both (`libwebp`, `libwebp_anim`); `ffmpegBin` is the title capture's
 * lookup (`$FFMPEG`, then `local-assets/tools/ffmpeg`, then PATH).
 *
 * Every file is held to `MAX_BYTES`. A loop that comes out over it is
 * encoded again at a lower quality, down to `LOOP_QUALITY_FLOOR`, and
 * the capture fails rather than ship one that is still over.
 */
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ffmpegBin, run } from '../title-capture/lib.mjs';
import { MAX_BYTES } from './shots.mjs';

/** A still's WebP quality: pixel art with soft lighting, so lossy at a high setting. */
export const STILL_QUALITY = 86;
/** The qualities a loop is tried at, best first. */
export const LOOP_QUALITIES = [72, 64, 56, 48];
export const LOOP_QUALITY_FLOOR = LOOP_QUALITIES[LOOP_QUALITIES.length - 1];

const kb = bytes => `${Math.round(bytes / 1024)} KB`;

/** A PNG (bytes) → a lossy WebP still at `outFile`, cut to `width`x`height` from the top left of `crop`. */
export async function encodeStill(png, outFile, { width, height, crop = { x: 0, y: 0 } }) {
    const dir = mkdtempSync(join(tmpdir(), 'wiki-media-'));
    try {
        const input = join(dir, 'in.png');
        writeFileSync(input, png);
        await run(ffmpegBin(), [
            '-y', '-i', input,
            '-vf', `crop=${width}:${height}:${crop.x}:${crop.y}`,
            '-c:v', 'libwebp', '-quality', String(STILL_QUALITY), '-compression_level', '6', '-preset', 'picture',
            outFile,
        ]);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
    const bytes = statSync(outFile).size;
    if (bytes > MAX_BYTES) throw new Error(`${outFile} is ${kb(bytes)}, over the ${kb(MAX_BYTES)} cap`);
    return bytes;
}

/**
 * A clip (any ffmpeg input, at the viewport's size or a whole multiple of
 * it) → a looping animated WebP at `fps`, scaled to the viewport with
 * nearest-neighbor (the title capture's intermediate is a 2x upscale) and
 * cut to `width`x`height`.
 */
export async function encodeLoop(clip, outFile, { width, height, fps, viewport, crop = { x: 0, y: 0 } }) {
    const filters = [
        `fps=${fps}`,
        `scale=${viewport.width}:${viewport.height}:flags=neighbor`,
        `crop=${width}:${height}:${crop.x}:${crop.y}`,
    ].join(',');
    let bytes = Infinity;
    for (const quality of LOOP_QUALITIES) {
        await run(ffmpegBin(), [
            '-y', '-i', clip, '-vf', filters, '-an',
            '-c:v', 'libwebp_anim', '-loop', '0', '-quality', String(quality), '-compression_level', '6',
            outFile,
        ]);
        bytes = statSync(outFile).size;
        if (bytes <= MAX_BYTES) return { bytes, quality };
    }
    throw new Error(`${outFile} is ${kb(bytes)} even at quality ${LOOP_QUALITY_FLOOR}, over the ${kb(MAX_BYTES)} cap: shorten the loop`);
}

/** One frame of a clip, `at` seconds in, as PNG bytes at the viewport's size. */
export async function clipFrame(clip, at, viewport) {
    const dir = mkdtempSync(join(tmpdir(), 'wiki-media-'));
    try {
        const out = join(dir, 'frame.png');
        await run(ffmpegBin(), [
            '-y', '-ss', String(at), '-i', clip, '-frames:v', '1',
            '-vf', `scale=${viewport.width}:${viewport.height}:flags=neighbor`, out,
        ]);
        return readFileSync(out);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
