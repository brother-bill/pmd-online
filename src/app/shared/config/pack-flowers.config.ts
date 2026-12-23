import { PACKS_URL, packsOn } from './pack-assets';
import type { FlowerSpecies, FlowerStage } from './flower-genetics';

/**
 * The garden's flowers out of the purchased packs (owner, 2026-12-22), which
 * take the Tripo flowers' place. They are files of their own (`plant_*`), so
 * a client from before the swap keeps the files it asks for.
 *
 * Two things differ from the Tripo set, whose bud is the bloom posed and
 * whose seed and sprout every species shares: an open flower ships a bud of
 * its own (`PACK_BUD_SPECIES`), and the lotus, which grows on water, its own
 * seed and sprout.
 */

/** The species with a closed bud of their own; the others' bud is their bloom posed. */
export const PACK_BUD_SPECIES: ReadonlySet<FlowerSpecies> = new Set<FlowerSpecies>([
    'daisy', 'sunflower', 'poppy', 'hibiscus', 'lily', 'cosmos', 'windflower', 'pansy', 'orchid',
]);

/** The species with a seed and a sprout of their own. */
export const PACK_YOUNG_SPECIES: ReadonlySet<FlowerSpecies> = new Set<FlowerSpecies>(['lotus']);

/** Whether the pack flowers stand. */
export const packFlowers = packsOn;

/** The pack's slot for a species' stage, or null for a species no pack covers (a retired one). */
export function packFlowerModelId(species: FlowerSpecies, stage: FlowerStage): string | null {
    if (species === 'gracidea') return null;
    if (stage === 'seed' || stage === 'sprout') return PACK_YOUNG_SPECIES.has(species) ? `plant_${species}_${stage}` : `plant_${stage}`;
    return `plant_${species}_${packHasBud(species, stage) ? 'bud' : 'bloom'}`;
}

/** Whether this stage is a bud with a file of its own, so nothing poses it. */
export function packHasBud(species: FlowerSpecies | undefined, stage: FlowerStage): boolean {
    return stage === 'bud' && species !== undefined && PACK_BUD_SPECIES.has(species);
}

/** The model row of a pack flower slot (a `ModelRow`, whose file imports this one). */
export function packFlowerRow(id: string) {
    return { path: `${PACKS_URL}nature/garden/${id}.glb`, scale: 0.5, yOffset: 0, status: 'shipped', tiered: true } as const;
}
