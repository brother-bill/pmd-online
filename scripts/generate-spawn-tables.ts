/**
 * Spawn-table generator (design doc 02 §5).
 *
 * Produces each dungeon's weighted species pool from rules (`lib/spawn-generator.ts`):
 *   1. type affinity from the dungeon's theme tags
 *   2. evolution-stage band by dungeon level
 *   3. BST guardrail (>540 only in DL 80+)
 *   4. pool size 8–12, weighted, with low-weight rares
 *   5. no legendaries/mythicals/UBs/paradox of our own in wild spawns
 *   6. a species already met properly in three dungeons waits while others fit
 * plus a full-coverage pass: every eligible species appears somewhere.
 *
 * It writes the BASE tables, which nobody edits by hand:
 *   src/app/features/dungeon/config/dungeon-spawn-tables.base.generated.ts
 * The hand edits are rows in `dungeon-spawn-overrides.ts`, and
 * `pnpm run apply:spawn-overrides` lays them on the base and writes the
 * tables the game reads. A regeneration is followed by that script, which
 * names every row that no longer fits.
 *
 * It needs the Explorers of Sky guide (docs/faq/README.md).
 * Run: pnpm run generate:spawn-tables && pnpm run apply:spawn-overrides
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Dex } from '@pkmn/dex';
import { DUNGEON_REGISTRY } from '../src/app/shared/config/dungeon-registry.ts';
import { hasSprite } from '../src/app/shared/config/sprite-coverage.ts';
import { readFaqSource } from './faq-source.ts';
import {
    buildSpeciesTable,
    generateSpawnTables,
    normName,
    renderBaseTables,
    type EosSpawn,
} from './lib/spawn-generator.ts';

const scriptDir = dirname(fileURLToPath(import.meta.url));

/**
 * Parse the EoS per-floor spawn tables (docs/faq/dungeon-pokemon.txt) into the
 * unified format's building blocks: for each dungeon, ordered entries with an
 * explicit floor band, level, and %→weight. Boss-floor lists ("Game does not
 * use this list") and unresolvable species are skipped.
 */
function parseEosSpawns(): Record<string, EosSpawn[]> {
    const lines = readFaqSource('dungeon-pokemon.txt').split(/\r?\n/);
    const out: Record<string, EosSpawn[]> = {};
    let key: string | null = null;
    let floors: readonly [number, number] | null = null;
    let skip = false;
    for (const line of lines) {
        const nameM = /^\*{5,}(.+?)\*{5,}\s*$/.exec(line.trim());
        if (nameM) {
            key = normName(nameM[1]);
            out[key] ??= [];
            floors = null;
            skip = false;
            continue;
        }
        const floorM = /^Floors?\s+(\d+)(?:-(\d+))?/.exec(line.trim());
        if (floorM) {
            floors = [Number(floorM[1]), Number(floorM[2] ?? floorM[1])];
            skip = /Game does not use/i.test(line);
            continue;
        }
        if (skip || !key || !floors) continue;
        // "  Shellder       LV  1    25.00%     9 xp"  ([E]/[W] form tag stripped)
        const rowM = /^\s*([A-Za-z0-9'.\-]+(?:\s+[A-Za-z0-9'.\-]+)*?)\s*(?:\[[EW]\])?\s+LV\s*(\d+)\s+([\d.]+)%/.exec(line);
        if (!rowM) continue;
        const sp = Dex.species.get(rowM[1].trim());
        if (!sp?.exists || !hasSprite(sp.num)) continue;
        out[key].push({
            floors,
            species: sp.name,
            level: Number(rowM[2]),
            weight: Math.max(1, Math.round(Number(rowM[3]))),
        });
    }
    return out;
}

const speciesTable = buildSpeciesTable();
const { tables, eosBlended, rescued, orphans, warnings } =
    generateSpawnTables(DUNGEON_REGISTRY, speciesTable, parseEosSpawns());
for (const warning of warnings) console.warn(`⚠ ${warning}`);

const outPath = join(scriptDir, '../src/app/features/dungeon/config/dungeon-spawn-tables.base.generated.ts');
writeFileSync(outPath, renderBaseTables(tables));

console.log(`Species considered: ${speciesTable.length}`);
console.log(`EoS-blended dungeons (faithful core + newer-gen tail): ${eosBlended}`);
console.log(`Orphans rescued: ${rescued}`);
console.log(`Wrote ${Object.keys(tables).length} dungeon tables → ${outPath}`);
console.log('Next: pnpm run apply:spawn-overrides');
if (orphans.length > 0) {
    console.log(`\n✗ ${orphans.length} species need MANUAL assignment (no type-matching dungeon):`);
    for (const info of orphans) {
        console.log(`  - ${info.name} (${info.types.join('/')}, BST ${info.bst}, ${info.stage})`);
    }
    process.exitCode = 1;
}
