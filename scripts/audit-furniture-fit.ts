/**
 * The furniture fit audit's review file (part of #4859, decorating): every
 * furniture row with a shipped model, stood at rot 0 by the one fit rule
 * from its measured box (`src/testing/furniture-3d-fit-audit.ts`, which
 * `furniture-3d-fit-audit.spec.ts` also reads), written into the generated
 * section of `docs/implementation/3d-look/furniture-fit.md`. Offline: the boxes come
 * from `furniture-model-bounds.generated.ts` (`measure:furniture-models`).
 *
 * Run (from apps/pmd-online):
 *   pnpm run audit:furniture-fit             # print the rows that miss a threshold
 *   pnpm run audit:furniture-fit -- --write  # and rewrite the review file's section
 *
 * The spec fails while the file's section is not what this writes, so a
 * change to a fit row, a height band or the boxes is followed by `--write`.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { FURNITURE_MODEL_BOUNDS_MEASURED } from '../src/app/features/home/config/furniture-model-bounds.generated.ts';
import { furnitureFitAudit, renderFurnitureFitReview, spliceFurnitureFitReview } from '../src/testing/furniture-3d-fit-audit.ts';

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));
export const FURNITURE_FIT_REVIEW_FILE = join(APP_ROOT, 'docs/implementation/3d-look/furniture-fit.md');

function main(): void {
    const write = process.argv.includes('--write');
    const audit = furnitureFitAudit();
    for (const row of audit.rows) {
        if (!row.misses.length) continue;
        const mark = row.exception ? 'excused' : 'MISSES';
        console.log(`${mark.padEnd(7)} ${row.furnitureId.padEnd(26)} ${row.misses.join(', ')}`);
    }
    const unexcused = audit.rows.filter(row => row.misses.length && !row.exception);
    console.log(`${audit.rows.length} rows, ${audit.rows.filter(row => row.exception).length} with an exception, ${unexcused.length} missing a threshold without one`);
    if (write) {
        const doc = readFileSync(FURNITURE_FIT_REVIEW_FILE, 'utf8');
        writeFileSync(FURNITURE_FIT_REVIEW_FILE, spliceFurnitureFitReview(doc, renderFurnitureFitReview(audit, FURNITURE_MODEL_BOUNDS_MEASURED)));
        console.log(`wrote ${FURNITURE_FIT_REVIEW_FILE}`);
    }
    if (unexcused.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
