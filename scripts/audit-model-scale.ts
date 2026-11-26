/**
 * The scale standard's review (part of #4859; the standard is
 * `docs/design/80-3d-scale-standard.md`): every 3D model the camp and the
 * room draw, stood as each view stands it, against its class's band
 * (`src/testing/model-scale-audit.ts`, which `model-scale.spec.ts` also
 * reads), written into the generated section of
 * `docs/implementation/3d-look/model-scale.md`. Offline: the boxes come from
 * `furniture-model-bounds.generated.ts` (`measure:furniture-models`) and
 * `camp-model-bounds.generated.ts` (`measure:camp-models`).
 *
 * Run (from apps/pmd-online):
 *   pnpm run audit:model-scale                       # print the rows out of band
 *   pnpm run audit:model-scale -- --write            # and rewrite the review's section
 *   pnpm run audit:model-scale -- --sheet <file.json> # the rows for the review sheet
 *                                                    # (`capture-model-scale-sheet.cjs`)
 *
 * The spec fails while the file's section is not what this writes, so a
 * change to a class, a fit row, a scenery piece or a box is followed by
 * `--write`.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { CAMP_MODEL_BOUNDS_MEASURED } from '../src/app/features/home/config/camp-model-bounds.generated.ts';
import { FURNITURE_MODEL_BOUNDS_MEASURED } from '../src/app/features/home/config/furniture-model-bounds.generated.ts';
import { LEADER_WORLD, MODEL_SCALE, TALL_POKEMON_WORLD } from '../src/app/features/home/config/model-scale.config.ts';
import { MODEL_REGISTRY, modelFilePath, type ModelRow } from '../src/app/shared/config/model-registry.ts';
import { modelScaleAudit, renderModelScaleReview, spliceModelScaleReview } from '../src/testing/model-scale-audit.ts';

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));
export const MODEL_SCALE_REVIEW_FILE = join(APP_ROOT, 'docs/implementation/3d-look/model-scale.md');

function main(): void {
    const args = process.argv.slice(2);
    const write = args.includes('--write');
    const sheetAt = args.indexOf('--sheet');
    const audit = modelScaleAudit();
    for (const row of audit.rows) {
        if (!row.misses.length) continue;
        console.log(`${(row.exception ? 'excused' : 'OUT').padEnd(7)} ${row.key.padEnd(40)} ${row.cls.padEnd(10)} ${(row.drawn.h / LEADER_WORLD).toFixed(2)} L (${row.misses.join(', ')})`);
    }
    const out = audit.rows.filter(row => row.misses.length && !row.exception);
    console.log(`${audit.rows.length} rows, ${audit.rows.filter(row => row.exception).length} excused, ${out.length} out of band without an exception`);
    if (write) {
        const doc = readFileSync(MODEL_SCALE_REVIEW_FILE, 'utf8');
        const section = renderModelScaleReview(audit, { furniture: FURNITURE_MODEL_BOUNDS_MEASURED, camp: CAMP_MODEL_BOUNDS_MEASURED });
        writeFileSync(MODEL_SCALE_REVIEW_FILE, spliceModelScaleReview(doc, section));
        console.log(`wrote ${MODEL_SCALE_REVIEW_FILE}`);
    }
    if (sheetAt >= 0) {
        const registry = MODEL_REGISTRY as Readonly<Record<string, ModelRow>>;
        // One sheet cell a model and size: two pieces that stand one model at one size share a cell.
        const seen = new Set<string>();
        const cells = audit.rows.flatMap(row => {
            const id = `${row.modelId}@${row.drawn.w.toFixed(3)}x${row.drawn.d.toFixed(3)}x${row.drawn.h.toFixed(3)}`;
            if (seen.has(id)) return [];
            seen.add(id);
            return [{
                key: row.key, modelId: row.modelId, file: modelFilePath(registry[row.modelId], 'desktop'), cls: row.cls,
                drawn: row.drawn, sheet: row.sheet, toLeader: row.drawn.h / LEADER_WORLD, toTarget: row.toTarget,
                band: { min: row.band.min / LEADER_WORLD, max: row.band.max / LEADER_WORLD }, misses: row.misses, exception: row.exception ?? null,
                views: row.views,
            }];
        });
        const sheet = { leader: { dex: '0025', world: LEADER_WORLD, texels: MODEL_SCALE.leaderTexels }, tall: { ...MODEL_SCALE.tall, world: TALL_POKEMON_WORLD }, cells };
        writeFileSync(resolve(args[sheetAt + 1]), JSON.stringify(sheet, null, 1));
        console.log(`wrote ${cells.length} sheet cells to ${args[sheetAt + 1]}`);
    }
    if (out.length) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
