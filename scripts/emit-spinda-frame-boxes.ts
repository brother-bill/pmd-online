/**
 * Writes `src/testing/fixtures/spinda-frame-boxes.json`: for every frame of
 * Spinda's (0327) dungeon sheets (`DUNGEON_ACTOR_ANIMATIONS`, normal coat),
 * the box its opaque pixels fill inside its cell (doc 94 §6.1).
 *
 * The repacked painted atlas (`pokemon-sprite/atlas-repack.ts`) packs each
 * frame to exactly that box, so its spec rebuilds the real sheets' layout
 * from this file and holds the packed bytes to §6.1's `trimmedBytes`
 * (1,087,504 for the dungeon set) without reading the CDN.
 *
 *   node --experimental-transform-types --import ./scripts/ts-extension-resolver.mjs \
 *       scripts/emit-spinda-frame-boxes.ts [--check]
 *
 * `--check` writes nothing and fails when the file on disk is not what it
 * would write. Reads the CDN through the prototype's disk cache
 * (`PMD_SPINDA_SPOTS_CACHE`, default `~/.cache/pmd-online-spinda-spots`).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assetBase } from './assets/asset-base.ts';
import { AssetCache, framesOf, sheetOf } from './spinda-spots-prototype.ts';
import type { Manifest } from './spinda-spots-prototype.ts';
import { DUNGEON_ACTOR_ANIMATIONS } from '../src/app/shared/config/sprite-animation-sets.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEX = '0327';
const OUT = join(HERE, '../src/testing/fixtures/spinda-frame-boxes.json');

/** One sheet: its cell size, and per facing row, per frame, the opaque box `[x, y, w, h]` in the cell (`[0, 0, 0, 0]`: nothing drawn). */
export interface SpindaSheetBoxes {
    animation: string;
    cell: [number, number];
    rows: [number, number, number, number][][];
}

export interface SpindaFrameBoxes {
    source: string;
    /** Each frame's opaque box only, summed (packing waste left out): doc 94 §6.1's `trimmedBytes`. */
    trimmedBytes: number;
    sheets: SpindaSheetBoxes[];
}

async function main(): Promise<void> {
    const base = assetBase({ script: 'emit-spinda-frame-boxes' });
    const cache = new AssetCache(base,
        process.env['PMD_SPINDA_SPOTS_CACHE'] ?? join(homedir(), '.cache/pmd-online-spinda-spots'));
    const manifest = await cache.json<Manifest>(`sprites/${DEX}/manifest.json`);
    const variant = manifest?.variants?.['0000'];
    if (!variant) throw new Error(`no ${DEX}/0000 in the manifest`);
    const sheets: SpindaSheetBoxes[] = [];
    let trimmedBytes = 0;
    for (const animation of DUNGEON_ACTOR_ANIMATIONS) {
        const sheet = await sheetOf(cache, variant, animation);
        if (!sheet) continue;
        const rows: [number, number, number, number][][] = [];
        let cell: [number, number] = [0, 0];
        for (const frame of framesOf(sheet)) {
            const { x: fx, y: fy, w, h } = frame.cell.frame;
            cell = [frame.cell.sourceSize.w, frame.cell.sourceSize.h];
            let x0 = Infinity;
            let y0 = Infinity;
            let x1 = -1;
            let y1 = -1;
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    if (!sheet.rgba[((fy + y) * sheet.width + fx + x) * 4 + 3]) continue;
                    x0 = Math.min(x0, x);
                    y0 = Math.min(y0, y);
                    x1 = Math.max(x1, x);
                    y1 = Math.max(y1, y);
                }
            }
            const sx = frame.cell.spriteSourceSize.x;
            const sy = frame.cell.spriteSourceSize.y;
            const box: [number, number, number, number] = x1 < 0 ? [0, 0, 0, 0] : [sx + x0, sy + y0, x1 - x0 + 1, y1 - y0 + 1];
            trimmedBytes += box[2] * box[3] * 4;
            (rows[frame.facing] ??= [])[frame.index] = box;
        }
        sheets.push({ animation, cell, rows });
    }
    const report: SpindaFrameBoxes = { source: `${base}/sprites/${DEX}/0000`, trimmedBytes, sheets };
    const text = `{\n    "source": ${JSON.stringify(report.source)},\n    "trimmedBytes": ${trimmedBytes},\n    "sheets": [\n${
        sheets.map(s => `        {"animation": ${JSON.stringify(s.animation)}, "cell": ${JSON.stringify(s.cell)}, "rows": [\n${
            s.rows.map(row => `            ${JSON.stringify(row)}`).join(',\n')}\n        ]}`).join(',\n')}\n    ]\n}\n`;
    if (process.argv.includes('--check')) {
        if (readFileSync(OUT, 'utf8') !== text) throw new Error(`${OUT} is stale: run scripts/emit-spinda-frame-boxes.ts`);
        return;
    }
    writeFileSync(OUT, text);
    console.log(`wrote ${OUT}: ${sheets.length} sheets, ${trimmedBytes} trimmed bytes`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
    main().catch(err => {
        console.error(err);
        process.exit(1);
    });
}
