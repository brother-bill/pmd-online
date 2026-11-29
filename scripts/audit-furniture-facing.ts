/**
 * The furniture facing audit's report (owner playtest 2026-11-29: the
 * rocking horse faced right in 3D and up in 2D at the same rotation): every
 * furniture row with a shipped model, at each of its rotations, the way the
 * 2D view draws it facing beside the way its 3D model faces
 * (`src/app/features/home/lib/furniture-facing.ts`, which
 * `furniture-facing.spec.ts` holds to no mismatch). Offline, from the
 * registries alone.
 *
 * Run (from apps/pmd-online):
 *   pnpm run audit:furniture-facing          # the rows that are not a plain match, and the totals
 *   pnpm run audit:furniture-facing -- --all # the whole table, Markdown
 *
 *   pnpm run audit:furniture-facing -- --sheet /tmp/facing-sheet.json <id...>
 *                                            # the contact sheet's cells (`capture-furniture-facing-sheet.cjs`)
 *
 * A cell is `<2D way>/<3D way>`: S faces the camera, N away, E right and
 * W left (`facing.ts`). `card` is a card turned, which draws its rot-0
 * picture again and so shows no way of its own; `any` is a model that reads
 * the same from every side.
 */

import { writeFileSync } from 'node:fs';
import { getFurnitureDef } from '../src/app/shared/config/furniture-registry.ts';
import { MODEL_REGISTRY, type ModelRow } from '../src/app/shared/config/model-registry.ts';
import { turnedFrame } from '../src/app/shared/lib/home-draw/furniture-draw.ts';
import { furniture3dFitRow } from '../src/app/features/home/config/furniture-3d-fit.config.ts';
import {
    furnitureFacingAudit, furnitureFacingRow, renderFurnitureFacingTable, shippedModelSlot,
} from '../src/app/features/home/lib/furniture-facing.ts';

/**
 * One contact-sheet row: the model file, the turn the room gives it at each
 * rotation (its yaw, then the heading's, three.js's sense), and the 2D
 * picture the room draws there (a sheet, its frame, mirrored or not; null
 * for a box view, whose top is composed and has no one frame to show).
 */
function sheetRow(id: string) {
    const def = getFurnitureDef(id);
    if (!def) throw new Error(`no furniture row ${id}`);
    const slot = shippedModelSlot(def);
    if (slot === null) throw new Error(`${id} has no shipped model`);
    const model = (MODEL_REGISTRY as Readonly<Record<string, ModelRow>>)[slot];
    const file = model.tiered ? model.path.replace(/\.glb$/, '.desktop.glb') : model.path;
    const yaw = furniture3dFitRow(slot).yaw ?? 0;
    const row = furnitureFacingRow(def);
    return {
        id, file, front: row.front,
        rots: row.checks.map(check => {
            const turned = turnedFrame(def, check.rot);
            const square = def.footprint.w === def.footprint.h;
            const picture = check.picture === 'box' ? null
                : turned ? { sheet: def.turnaround!.sheet, frame: turned.frame, flipX: turned.flipX }
                    : { sheet: def.baseTexture, frame: 0, flipX: def.boxTop === undefined && square && (check.rot === 1 || check.rot === 2) };
            return { rot: check.rot, yaw: yaw - check.rot * Math.PI / 2, model: check.model, drawn: check.drawn, picture: check.picture, verdict: check.verdict, art: picture };
        }),
    };
}

function main(): void {
    const sheetAt = process.argv.indexOf('--sheet');
    if (sheetAt >= 0) {
        const out = process.argv[sheetAt + 1];
        const ids = process.argv.slice(sheetAt + 2);
        writeFileSync(out, JSON.stringify({ rows: ids.map(sheetRow) }, null, 2));
        console.log(`wrote ${ids.length} rows to ${out}`);
        return;
    }
    const rows = furnitureFacingAudit();
    const all = process.argv.includes('--all');
    const shown = all ? rows : rows.filter(row => row.front === null || row.checks.some(check => check.verdict !== 'match'));
    console.log(renderFurnitureFacingTable(shown));
    const checks = rows.flatMap(row => row.checks);
    const count = (verdict: string) => checks.filter(check => check.verdict === verdict).length;
    console.log('');
    console.log(`${rows.length} rows, ${checks.length} rotations: ${count('match')} match, ${count('mismatch')} mismatch, `
        + `${count('stand-in')} drawn with a stand-in view, ${count('no-view')} a card turned (no view of its own); `
        + `${rows.filter(row => row.front === null).length} rows with no recorded front`);
    if (count('mismatch') > 0 || rows.some(row => row.front === null)) process.exitCode = 1;
}

main();
