/**
 * The lookalike items' own icons (doc 06 §3.12): painnodanna's nine PNGs,
 * posted to the game's Discord on 2026-12-16, staged as the CDN's 16 px
 * item sprites under `docs/art/lookalikes/cdn/item/` for the owner's upload
 * (`docs/art/lookalikes/README.md`).
 *
 *   node scripts/lookalike-art/stage-icons.mjs <folder of the posted PNGs>
 *   node scripts/lookalike-art/stage-icons.mjs <folder> --check   fails when a staged PNG differs
 *
 * Every item sprite the game draws is a 16x16 PNG, drawn at 1x on the floor
 * (`BALANCE.floorItemArtPx`) and in the bag. The posted sprites are about
 * 12 px and are near copies of the counterpart's sprite, so each is placed
 * on a 16x16 transparent canvas with NO resampling: its pixels are trimmed
 * to their bounding box, and that box is centered where the counterpart's
 * own pixels sit in its 16x16 sprite (fetched from the CDN, or `--base`), so
 * the lookalike stands on the tile exactly where the real item does. A
 * sprite larger than 16 px, or one with no transparent background, is
 * refused rather than shrunk or cut out: that is a question for the artist.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pngjs from 'pngjs';

const { PNG } = pngjs;

const APP = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(APP, 'docs', 'art', 'lookalikes', 'cdn', 'item');
const SIZE = 16;

/**
 * Posted file name (lowercased, no extension) → the staged sprite and the
 * counterpart sprite it is a copy of. The keys are the `lookalike.icon`
 * rows of `item-registry.ts`; the counterparts are those rows' `texture`.
 * "Wonder.png" is the Wander Gummi (painnodanna's name for the file).
 */
export const ICONS = {
    dough: { key: 'Seed_Dough.None', counterpart: 'Seed_DarkBlue.None' },
    gone: { key: 'Rock_Gone.None', counterpart: 'Rock_Gray.None' },
    gravely: { key: 'Rock_Gravely.None', counterpart: 'Rock_Brown.None' },
    mix: { key: 'Medicine_Mix.None', counterpart: 'Medicine_Purple.None' },
    oren: { key: 'Berry_Oren.None', counterpart: 'Berry_Oran.None' },
    reviser: { key: 'Seed_Reviser.None', counterpart: 'Seed_Yellow.None' },
    slip: { key: 'Seed_Slip.None', counterpart: 'Seed_DarkBlue.None' },
    via: { key: 'Seed_Via.None', counterpart: 'Seed_DarkBlue.None' },
    wonder: { key: 'Gummi_Wander.None', counterpart: 'Gummi_Gold_2.None' },
};

/** The box of pixels with any alpha, or null for an empty image. */
export function alphaBox(png) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < png.height; y++) {
        for (let x = 0; x < png.width; x++) {
            if (png.data[(y * png.width + x) * 4 + 3] === 0) continue;
            x0 = Math.min(x0, x);
            y0 = Math.min(y0, y);
            x1 = Math.max(x1, x);
            y1 = Math.max(y1, y);
        }
    }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Where a `w` x `h` box goes on the canvas so its center is `target`'s, kept inside. */
export function placeOn(target, w, h) {
    const place = (center, len) => Math.min(SIZE - len, Math.max(0, Math.round(center - len / 2)));
    return { x: place(target.x + target.w / 2, w), y: place(target.y + target.h / 2, h) };
}

/** The staged 16x16 PNG for one posted sprite, or a reason it cannot be staged. */
export function stage(source, counterpart) {
    const box = alphaBox(source);
    if (!box) return { error: 'has no visible pixels' };
    const corners = [0, source.width - 1, (source.height - 1) * source.width, source.height * source.width - 1];
    if (corners.every(i => source.data[i * 4 + 3] === 255)) return { error: 'has no transparent background' };
    if (box.w > SIZE || box.h > SIZE) return { error: `is ${box.w}x${box.h} px, larger than an item sprite's ${SIZE}x${SIZE}` };
    const target = alphaBox(counterpart) ?? { x: 0, y: 0, w: SIZE, h: SIZE };
    const at = placeOn(target, box.w, box.h);
    const out = new PNG({ width: SIZE, height: SIZE });
    out.data.fill(0);
    for (let y = 0; y < box.h; y++) {
        for (let x = 0; x < box.w; x++) {
            const from = ((box.y + y) * source.width + box.x + x) * 4;
            const to = ((at.y + y) * SIZE + at.x + x) * 4;
            source.data.copy(out.data, to, from, from + 4);
        }
    }
    return { png: out, box, at };
}

async function main() {
    const args = process.argv.slice(2);
    const check = args.includes('--check');
    const baseAt = args.indexOf('--base');
    const base = (baseAt >= 0 ? args[baseAt + 1] : process.env.ASSET_BASE_URL) ?? 'https://assets.tahatime.com';
    const folder = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--base');
    if (!folder) {
        console.error('usage: node scripts/lookalike-art/stage-icons.mjs <folder of the posted PNGs> [--check] [--base <url>]');
        process.exit(2);
    }
    const posted = new Map(
        readdirSync(folder)
            .filter(f => f.toLowerCase().endsWith('.png'))
            .map(f => [f.slice(0, -4).toLowerCase(), f]),
    );
    const problems = [];
    for (const name of posted.keys()) if (!(name in ICONS)) problems.push(`${posted.get(name)}: not one of the nine lookalike icons`);
    mkdirSync(OUT, { recursive: true });
    for (const [name, { key, counterpart }] of Object.entries(ICONS)) {
        const file = posted.get(name);
        if (!file) {
            problems.push(`${name}.png: missing from ${folder}`);
            continue;
        }
        const response = await fetch(`${base}/item/${counterpart}.png`);
        if (!response.ok) {
            problems.push(`${file}: counterpart item/${counterpart}.png answered ${response.status}`);
            continue;
        }
        const source = PNG.sync.read(readFileSync(join(folder, file)));
        const result = stage(source, PNG.sync.read(Buffer.from(await response.arrayBuffer())));
        if (result.error) {
            problems.push(`${file} ${result.error}`);
            continue;
        }
        const bytes = PNG.sync.write(result.png);
        const path = join(OUT, `${key}.png`);
        if (check) {
            let staged;
            try {
                staged = PNG.sync.read(readFileSync(path));
            } catch {
                problems.push(`${key}.png: not staged`);
                continue;
            }
            if (!staged.data.equals(result.png.data)) problems.push(`${key}.png: differs from ${file}`);
        } else {
            writeFileSync(path, bytes);
        }
        const sha = createHash('sha256').update(check ? readFileSync(path) : bytes).digest('hex');
        console.log(`${file.padEnd(12)} ${source.width}x${source.height}, pixels ${result.box.w}x${result.box.h} at (${result.at.x}, ${result.at.y}) → item/${key}.png  sha256 ${sha}`);
    }
    if (problems.length) {
        for (const p of problems) console.error(p);
        process.exit(1);
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
