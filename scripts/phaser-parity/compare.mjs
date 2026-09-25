/**
 * Pixel comparison for the Phaser parity frames — pixelmatch over two
 * directories of PNGs with the same file names. `diff.mjs` is the CLI;
 * `capture.mjs --repeat` uses it to measure the noise floor.
 *
 * The comparison, stated once (the reference README repeats it):
 *
 * - `pixelmatch(…, { threshold: PIXEL_THRESHOLD, includeAA: true })`.
 *   0.1 is pixelmatch's own default: the YIQ distance above which one pixel
 *   counts as different, on a 0–1 scale.
 * - `includeAA: true` — anti-aliased pixels COUNT. pixelmatch's default
 *   skips them, and that default would hide exactly the regression this set
 *   exists to catch: world text that goes soft is text whose edges turned
 *   into anti-aliased pixels.
 * - A frame passes when its differing pixels are at most its budget: the
 *   reference manifest's `budget[file]` — the measured v3-against-v3 noise
 *   (`noise`) plus `BUDGET_SLACK` of the frame's pixels.
 */

import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = dirname(fileURLToPath(import.meta.url));

/** pixelmatch's per-pixel YIQ threshold (its default). */
export const PIXEL_THRESHOLD = 0.1;
/** Share of a frame's pixels allowed on top of the measured noise (0.05 %). */
export const BUDGET_SLACK = 0.0005;

/**
 * pixelmatch and pngjs are not this app's dependencies: they are in the
 * monorepo's pnpm store already (jest-image-snapshot brings both), and adding
 * them here would mean a lockfile change in the superproject for a script
 * nobody ships. Same walk as `title-capture/lib.mjs` does for Playwright.
 */
function fromStore(name, pick = m => m) {
    const require = createRequire(import.meta.url);
    const candidates = [name];
    let dir = HERE;
    for (let up = 0; up < 7; up++) {
        const store = join(dir, 'node_modules', '.pnpm');
        if (existsSync(store)) {
            const entries = readdirSync(store)
                .filter(e => e.startsWith(`${name}@`))
                .sort()
                .reverse();
            for (const entry of entries) candidates.push(join(store, entry, 'node_modules', name));
        }
        dir = dirname(dir);
    }
    for (const id of candidates) {
        try {
            const mod = pick(require(id));
            if (mod) return mod;
        } catch {
            /* next */
        }
    }
    throw new Error(`${name} not found in the pnpm store — run this from inside the monorepo checkout`);
}

let libs = null;
function load() {
    if (!libs) {
        libs = {
            pixelmatch: fromStore('pixelmatch', m => (typeof m === 'function' ? m : m.default)),
            PNG: fromStore('pngjs', m => m.PNG),
        };
    }
    return libs;
}

const readPng = file => load().PNG.sync.read(readFileSync(file));

/**
 * Compare every PNG in `refDir` with the same name in `candDir`.
 * `budgets` — `{ file: maxDiffPixels }`, or null to only measure.
 * Writes a diff PNG per frame into `diffDir` (red = differing pixel over a
 * faded copy of the reference).
 */
export async function compareDirs(refDir, candDir, { diffDir, budgets }) {
    const { pixelmatch, PNG } = load();
    if (diffDir) mkdirSync(diffDir, { recursive: true });
    const rows = [];
    for (const file of readdirSync(refDir).filter(f => f.endsWith('.png')).sort()) {
        const candFile = join(candDir, file);
        if (!existsSync(candFile)) {
            rows.push({ file, missing: true, pass: false, diffPixels: null, percent: 100 });
            continue;
        }
        const a = readPng(join(refDir, file));
        const b = readPng(candFile);
        if (a.width !== b.width || a.height !== b.height) {
            rows.push({
                file,
                pass: false,
                sizeMismatch: `${a.width}×${a.height} vs ${b.width}×${b.height}`,
                diffPixels: null,
                percent: 100,
            });
            continue;
        }
        const out = new PNG({ width: a.width, height: a.height });
        const diffPixels = pixelmatch(a.data, b.data, out.data, a.width, a.height, {
            threshold: PIXEL_THRESHOLD,
            includeAA: true,
            alpha: 0.25,
        });
        if (diffDir) writeFileSync(join(diffDir, file), PNG.sync.write(out));
        const total = a.width * a.height;
        const budget = budgets ? (budgets[file] ?? Math.ceil(total * BUDGET_SLACK)) : null;
        rows.push({
            file,
            diffPixels,
            percent: (diffPixels / total) * 100,
            budget,
            pass: budget === null ? true : diffPixels <= budget,
        });
    }
    return { rows, pass: rows.every(r => r.pass) };
}

/** noise → budget: what v3 already disagrees with itself on, plus the slack. */
export function budgetsFromNoise(noise, frames) {
    const out = {};
    for (const f of frames) {
        const total = f.size.width * f.size.height;
        out[f.file] = (noise?.[f.file] ?? 0) + Math.ceil(total * BUDGET_SLACK);
    }
    return out;
}
