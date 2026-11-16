/**
 * Scores a PixelLab redraw batch's candidates before the pick
 * (docs/art/perspective-redraw-2026-10.md §3). The measures are
 * `features/home/lib/redraw-candidate.ts`'s, which are the projection audit's
 * own: feet gap, rule (d), the box cut and its stretch, plus the two the
 * stage camera adds (a box fills its width; a box stands on its whole front
 * edge, which a corner-on drawing does not).
 *
 * Layout: one folder per asset, named as the batch names it, holding that
 * asset's candidates as PNGs:
 *
 *   <dir>/Crate_Wood_Front.None/03.png
 *   <dir>/Turn4_driftwood_table_V2/01.png     (a whole strip)
 *
 * which is what `pick.py`'s `<call>/<NN>` crops come out as once copied
 * under their asset name. A folder the batch does not name is reported and
 * skipped.
 *
 * Prints, per piece, every candidate ranked (passing first, by score) with
 * its FAILs, and writes `<dir>/scores.json`. A report, not a gate: exit 0
 * whatever it finds, 1 only when it could not run.
 *
 * Run: pnpm run score:redraw-candidates <dir> [--batch <batch.json>]
 *      (default batch: docs/art/perspective-redraw-2026-10-batch.json)
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { getFurnitureDef } from '../src/app/features/home/config/furniture-registry.ts';
import { scoreFrontCandidate, scoreTurnCandidate } from '../src/app/features/home/lib/redraw-candidate.ts';
import { decodePng } from '../src/app/shared/lib/wardrobe/wardrobe-art.ts';

interface BatchPiece {
    rank: number;
    id: string;
    asset: string;
    kind3dAfter: 'box' | 'card' | 'turnaround';
    sourcePx?: { w: number; h: number };
    art?: { w: number; h: number };
    views?: string[];
    canvasPx?: { w: number; h: number };
}

const args = process.argv.slice(2);
const dir = args.find(arg => !arg.startsWith('--'));
const batchFlag = args.indexOf('--batch');
const batchPath = batchFlag >= 0 ? args[batchFlag + 1] : 'docs/art/perspective-redraw-2026-10-batch.json';
if (!dir || !existsSync(dir)) {
    console.error('usage: score-redraw-candidates <candidatesDir> [--batch <batch.json>]');
    process.exit(1);
}
const batch = JSON.parse(readFileSync(batchPath, 'utf8')) as { calls: { pieces: BatchPiece[] }[] };
const pieces = new Map(batch.calls.flatMap(call => call.pieces).map(piece => [piece.asset, piece]));

const read = (file: string) => decodePng(new Uint8Array(readFileSync(file)), data => new Uint8Array(inflateSync(data)));
const report: Record<string, unknown> = {};

for (const folder of readdirSync(dir).sort()) {
    const path = join(dir, folder);
    if (!statSync(path).isDirectory()) continue;
    const piece = pieces.get(folder);
    if (!piece) {
        console.log(`? ${folder}: not in the batch, skipped`);
        continue;
    }
    const def = getFurnitureDef(piece.id);
    if (!def) throw new Error(`${piece.id} is not a furniture row`);
    const files = readdirSync(path).filter(name => name.toLowerCase().endsWith('.png')).sort();
    const rows = files.map(name => {
        const image = read(join(path, name));
        if (piece.kind3dAfter === 'turnaround') {
            const canvas = piece.canvasPx!.w;
            const score = scoreTurnCandidate(image, { views: piece.views!.length, canvas, displayWidth: def.art?.w ?? def.footprint.w * 16 });
            return { name, pass: score.fails.length === 0, rankBy: 0, ...score };
        }
        const score = scoreFrontCandidate(image, {
            sourcePx: piece.sourcePx!,
            art: piece.art!,
            footprint: def.footprint,
            box: piece.kind3dAfter === 'box',
        });
        return { name, pass: score.fails.length === 0, rankBy: score.score, ...score };
    });
    rows.sort((a, b) => Number(b.pass) - Number(a.pass) || b.rankBy - a.rankBy || a.name.localeCompare(b.name));
    console.log(`\n#${piece.rank} ${piece.id} → ${folder} (${piece.kind3dAfter}), ${rows.length} candidate(s)`);
    for (const row of rows) {
        const facts = 'fill' in row
            ? `fill ${row.fill.toFixed(2)} base ${row.baseShare.toFixed(2)} feet ${row.feetGap}` +
              (row.boxTop === null ? '' : ` boxTop ${row.boxTop} stretch ${row.stretch!.toFixed(2)}`)
            : `art ${row.art} feet ${row.feet} widths ${row.frames.map(frame => frame.width).join('/')}`;
        console.log(`  ${row.pass ? 'pass' : 'FAIL'}  ${row.name.padEnd(12)} ${facts}${row.fails.length ? `  — ${row.fails.join('; ')}` : ''}`);
    }
    report[folder] = { id: piece.id, rank: piece.rank, kind3dAfter: piece.kind3dAfter, candidates: rows };
}
for (const [asset, piece] of pieces) {
    if (!existsSync(join(dir, asset))) console.log(`- #${piece.rank} ${piece.id}: no folder ${asset}`);
}
writeFileSync(join(dir, 'scores.json'), `${JSON.stringify(report, null, 1)}\n`);
