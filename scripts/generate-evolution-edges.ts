/**
 * Evolution-edge generator for the Guild Register.
 *
 * A registered Pokémon's species is the server's (doc 28 §2): `putSave`
 * refuses a save that names a different one, which is what stops a level-5
 * Bulbasaur being re-skinned into a shiny Rayquaza. Evolving at the Luminous
 * Spring (doc 12) is the one legitimate way that species changes, and the
 * register never heard about it — so every save carrying an evolved,
 * registered Pokémon was refused whole, at every checkpoint (prod, 2026-09-28).
 *
 * api-time holds no dex, and should not: `@pkmn/data` is client-side weight.
 * What it needs is exactly the edges the Spring can walk, so this writes them
 * into `@singularity/pmd-contracts` from the same `evolutionTargets` and
 * `regionalEvolutionTargets` the Spring's options come from. A regional
 * edge (Cubone → Marowak-Alola) is written without its region: the register
 * accepts the pair, and the Spring alone decides where it is offered. `evolution.spec.ts` compares the two in both
 * directions, so a dex bump that adds or drops an edge fails the unit suite
 * until this is re-run.
 *
 * WHERE IT WRITES. `src/evolution-edges.generated.ts` inside
 * `@singularity/pmd-contracts`, found by package resolution (`packageDir`),
 * so the generator works wherever the lib is mounted. It stays in
 * pmd-contracts because api-time reads the table from there. Once the
 * shared libs live in their own repositories (epic 74), every evolution
 * change (a dex bump, a Spring rule) that moves this table is a pmd-shared
 * PR with the regenerated file, plus a submodule pointer bump in each
 * consumer (pmd-online and api-time) before either deploys it.
 *
 * Run:   pnpm run generate:evolution-edges
 * Check: pnpm run validate:evolution-edges   (exits 1 on drift)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pmdGenerations } from '../src/app/shared/lib/pokemon-data/pmd-generations.ts';
import { evolutionTargets, regionalEvolutionTargets } from '../src/app/features/dungeon/lib/progression/evolution.ts';
import { packageDir } from './package-dir.ts';

const TARGET = join(
    packageDir('@singularity/pmd-contracts', import.meta.url, { source: true }),
    'src/evolution-edges.generated.ts',
);

/**
 * A floor, as in the market generator: several hundred species evolve, and a
 * dex that failed to load would otherwise write an empty table — which would
 * put every evolved registered Pokémon straight back behind the 400.
 */
const MIN_EDGES = 400;

const edges = new Map<string, { dexNo: number; from: Set<string> }>();
for (const species of pmdGenerations.get(9).species) {
    // A regional edge (Cubone → Marowak-Alola) goes in without its region:
    // which region's form a Pokémon may take is the Spring's to enforce.
    for (const { toSpecies, toDexNo } of [
        ...evolutionTargets(species.name),
        ...regionalEvolutionTargets(species.name),
    ]) {
        const edge = edges.get(toSpecies) ?? { dexNo: toDexNo, from: new Set<string>() };
        if (edge.dexNo !== toDexNo) {
            console.error(`✖ ${toSpecies} resolves to two dex numbers (${edge.dexNo}, ${toDexNo})`);
            process.exit(1);
        }
        edge.from.add(species.name);
        edges.set(toSpecies, edge);
    }
}

if (edges.size < MIN_EDGES) {
    console.error(
        `✖ only ${edges.size} evolution targets (expected ≥ ${MIN_EDGES}) — ` +
            'the dex did not load fully; refusing to write a truncated table.',
    );
    process.exit(1);
}

const body = [...edges.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([to, { dexNo, from }]) => {
        const froms = [...from].sort().map(name => JSON.stringify(name)).join(', ');
        return `    ${JSON.stringify(to)}: { dexNo: ${dexNo}, from: [${froms}] },`;
    })
    .join('\n');

const content = `// GENERATED FILE — DO NOT EDIT BY HAND.
//
// Source: apps/pmd-online \`evolutionTargets\` and \`regionalEvolutionTargets\`
// (features/dungeon/lib/progression/evolution.ts), the edges the Luminous
// Spring walks. A regional edge (Cubone → Marowak-Alola) is here without its
// region: the Spring alone enforces which region's form it offers, as
// \`REGISTER_FORM_SWAPS\` leaves the hour to it. Regenerate with
// \`pnpm run generate:evolution-edges\` in apps/pmd-online; \`evolution.spec.ts\`
// there fails when this table and the Spring disagree.
//
// Why this file exists: the Guild Register (doc 28) owns a registered
// Pokémon's species, and evolution (doc 12) is the one legitimate way it
// changes. The server has no dex, so these are the edges it accepts an
// evolution along — keyed by the evolved species, naming what it evolves from
// and the dex number it carries.

export interface EvolutionEdge {
    /** National dex number of the evolved species. */
    readonly dexNo: number;
    /** Every species that evolves directly into it. */
    readonly from: readonly string[];
}

export const EVOLUTION_EDGES: Readonly<Record<string, EvolutionEdge>> = Object.freeze({
${body}
});
`;

if (process.argv.includes('--check')) {
    let current = '';
    try {
        current = readFileSync(TARGET, 'utf8');
    } catch {
        console.error('✖ evolution-edges.generated.ts is missing — run generate:evolution-edges');
        process.exit(1);
    }
    if (current !== content) {
        console.error(
            '✖ evolution-edges.generated.ts is out of date with the Luminous Spring.\n' +
                '  Run: pnpm --filter @singularity/pmd-online generate:evolution-edges',
        );
        process.exit(1);
    }
    console.log(`✔ evolution-edge table in sync (${edges.size} evolved species).`);
} else {
    writeFileSync(TARGET, content);
    console.log(`Generated ${edges.size} evolution edges into ${TARGET}`);
}
