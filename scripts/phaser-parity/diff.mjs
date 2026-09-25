#!/usr/bin/env node
/**
 * Diff a capture against the Phaser 3 reference frames (doc 47 P4-1).
 *
 *   node scripts/phaser-parity/diff.mjs <candidate-dir>
 *   node scripts/phaser-parity/diff.mjs <candidate-dir> --ref docs/reference/phaser3 --out <diff-dir>
 *
 * Prints one row per frame and exits 1 when any frame is over its budget or
 * missing. The comparison and the budgets are `compare.mjs`'s; the numbers
 * are in `docs/reference/phaser3/README.md`. A pass is not a verdict: open
 * the diff PNGs (red = differing pixel) and the frames side by side before
 * calling a renderer change invisible.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { TOP_APP_DIR, APP_DIR } from '../title-capture/lib.mjs';
import { PIXEL_THRESHOLD, compareDirs } from './compare.mjs';

const argv = process.argv.slice(2);
let cand = null;
let ref = join(APP_DIR, 'docs', 'reference', 'phaser3');
let out = null;
for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--ref') ref = resolve(argv[++i]);
    else if (argv[i] === '--out') out = resolve(argv[++i]);
    else if (!cand) cand = resolve(argv[i]);
    else throw new Error(`unknown argument ${argv[i]}`);
}
cand ??= join(TOP_APP_DIR, 'local-assets', 'phaser-parity', 'latest');
out ??= `${cand}.diff`;

const manifestFile = join(ref, 'manifest.json');
const manifest = existsSync(manifestFile) ? JSON.parse(readFileSync(manifestFile, 'utf8')) : {};
const budgets = manifest.budget ?? {};

const report = await compareDirs(ref, cand, { diffDir: out, budgets });

console.log(`reference ${ref}`);
console.log(`candidate ${cand}`);
console.log(`pixelmatch threshold ${PIXEL_THRESHOLD}, anti-aliased pixels counted; diff PNGs in ${out}\n`);
console.log(`${'frame'.padEnd(28)} ${'differing px'.padStart(13)} ${'%'.padStart(8)} ${'budget'.padStart(9)}  verdict`);
for (const r of report.rows) {
    const verdict = r.missing ? 'MISSING' : r.sizeMismatch ? `SIZE ${r.sizeMismatch}` : r.pass ? 'ok' : 'OVER';
    console.log(
        `${r.file.padEnd(28)} ${String(r.diffPixels ?? '—').padStart(13)} ${r.percent.toFixed(3).padStart(8)} ${String(r.budget ?? '—').padStart(9)}  ${verdict}`,
    );
}
console.log(report.pass ? '\nall frames within budget' : '\nOVER BUDGET — look at the diff PNGs');
process.exit(report.pass ? 0 : 1);
