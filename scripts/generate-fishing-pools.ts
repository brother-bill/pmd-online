/**
 * Generate the Whiscash Pond fishing pools (doc 27 / T3 brief).
 *
 * Every base-forme species with a Water type and a real sprite goes into a
 * tier by BST, reusing recruitBase()'s band edges. Legendaries, mythicals,
 * Ultra Beasts and Paradox mons are excluded outright (the spawn tables'
 * EXCLUDED_TAGS): legendaries are never fishable (owner, 2026-12-06).
 *
 * Each species is stamped with its progress gate, `opensAtLevel` (owner,
 * 2026-12-06): base-stage species are open from the pond's first day, and
 * everything else opens at the lowest dungeon level whose spawn table holds
 * it, which is where a team can first recruit it in a dungeon. Spawn levels
 * are clamped to the dungeon's own level at run time (`clampSpawnLevel`), so
 * an EoS table's absolute level does not move that point.
 *
 * Run: pnpm generate:fishing-pools
 * Check: pnpm generate:fishing-pools --check (fails when the committed file
 * differs from what this script would write, and writes nothing)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Dex } from '@pkmn/dex';

import { DUNGEON_SPAWN_TABLES } from '../src/app/features/dungeon/config/dungeon-spawn-tables.generated.ts';
import { DUNGEON_REGISTRY, dungeonLevel } from '../src/app/shared/config/dungeon-registry.ts';
import type {
    FishPoolEntry,
    FishStage,
    FishTier,
} from '../src/app/shared/config/fishing/fishing.config.ts';
import { hasSprite } from '../src/app/shared/config/sprite-coverage.ts';

const scriptDir = dirname(fileURLToPath(import.meta.url));

const MAX_SPRITE_ID = 1025;

/** Never fishable (the same vocabulary as generate-spawn-tables.ts). */
const EXCLUDED_TAGS = new Set([
    'Legendary',
    'Restricted Legendary',
    'Sub-Legendary',
    'Mythical',
    'Ultra Beast',
    'Paradox',
]);

/**
 * A `single` this weak is base-stage in the spawn rules' sense: they let it
 * appear at any dungeon level (`stageAllowsDL` in generate-spawn-tables.ts).
 */
const SINGLE_BASE_MAX_BST = 350;

/** BST → mortal tier, reusing recruitBase()'s band edges (recruitment.ts). */
function tierForBst(bst: number): FishTier {
    if (bst <= 320) return 'common';
    if (bst <= 420) return 'uncommon';
    if (bst <= 500) return 'rare';
    // recruitBase splits again at 540; both top bands are "very rare" fish.
    return 'veryRare';
}

/** The lowest dungeon level whose spawn table holds each species. */
const firstSpawnLevel = new Map<string, number>();
for (const def of DUNGEON_REGISTRY) {
    const level = dungeonLevel(def.index);
    for (const spawn of DUNGEON_SPAWN_TABLES[def.id] ?? []) {
        const known = firstSpawnLevel.get(spawn.species);
        if (known === undefined || level < known) firstSpawnLevel.set(spawn.species, level);
    }
}

function stageOf(prevo: string | undefined, evos: readonly string[] | undefined): FishStage {
    const hasPrevo = !!prevo;
    const hasEvos = (evos ?? []).length > 0;
    if (!hasPrevo && !hasEvos) return 'single';
    if (!hasPrevo) return 'basic';
    return hasEvos ? 'mid' : 'final';
}

const pools: Record<FishTier, FishPoolEntry[]> = {
    common: [],
    uncommon: [],
    rare: [],
    veryRare: [],
};

let failed = false;

for (const species of Dex.species.all()) {
    if (!species.exists) continue;
    if (species.num < 1 || species.num > MAX_SPRITE_ID) continue;
    if (!hasSprite(species.num)) continue;
    if (species.name !== species.baseSpecies) continue; // base formes only
    if (species.isNonstandard && species.isNonstandard !== 'Past') continue;
    if (!species.types.includes('Water')) continue;

    const tags = (species.tags ?? []) as string[];
    if (tags.some(t => EXCLUDED_TAGS.has(t))) continue;

    const bst = Object.values(species.baseStats).reduce((a, b) => a + b, 0);
    const stage = stageOf(species.prevo, species.evos);
    const baseStage = stage === 'basic' || (stage === 'single' && bst <= SINGLE_BASE_MAX_BST);
    let opensAtLevel = 0;
    if (!baseStage) {
        const spawnLevel = firstSpawnLevel.get(species.name);
        if (spawnLevel === undefined) {
            console.error(
                `✗ ${species.name} (${stage}) is in no dungeon's spawn table, so it has no ` +
                    'point where it becomes recruitable to open its fishing gate at.',
            );
            failed = true;
            continue;
        }
        opensAtLevel = spawnLevel;
    }

    pools[tierForBst(bst)].push({
        species: species.name,
        dexNo: species.num,
        bst,
        // @pkmn/dex has no height; 40·∛weightkg is a serviceable cm proxy
        // (Magikarp 10 kg → 86 cm vs the real 90 cm).
        baseSizeCm: Math.max(10, Math.round(40 * Math.cbrt(Math.max(0.1, species.weightkg)))),
        stage,
        opensAtLevel,
    });
}

for (const tier of Object.keys(pools) as FishTier[]) {
    pools[tier].sort((a, b) => a.dexNo - b.dexNo);
    if (pools[tier].length === 0) {
        console.error(`✗ Fishing tier '${tier}' is empty.`);
        failed = true;
    }
    console.log(`${tier}: ${pools[tier].length} species`);
}

if (failed) process.exitCode = 1;

const header = `// AUTO-GENERATED by scripts/generate-fishing-pools.ts (doc 27).
// Hand-tuning is allowed and expected — regenerating overwrites this file.
import type { FishPoolEntry, FishTier } from '../../../shared/config/fishing/fishing.config';

export const FISHING_POOLS: Record<FishTier, FishPoolEntry[]> = `;

const outPath = join(scriptDir, '../src/app/features/fishing/config/fishing-pools.generated.ts');
const contents = header + JSON.stringify(pools, null, 4) + ';\n';
if (process.argv.includes('--check')) {
    if (readFileSync(outPath, 'utf8') !== contents) {
        console.error(`✗ ${outPath} needs regeneration (pnpm run generate:fishing-pools).`);
        process.exitCode = 1;
    } else console.log(`Checked ${outPath}`);
} else {
    writeFileSync(outPath, contents);
    console.log(`Wrote ${outPath}`);
}
