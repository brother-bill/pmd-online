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
 * A cell is `<2D way>/<3D way>`: S faces the camera, N away, E right and
 * W left (`facing.ts`). `card` is a card turned, which draws its rot-0
 * picture again and so shows no way of its own; `any` is a model that reads
 * the same from every side.
 */

import { furnitureFacingAudit, renderFurnitureFacingTable } from '../src/app/features/home/lib/furniture-facing.ts';

function main(): void {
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
