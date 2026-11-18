import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FLOWER_SPECIES_ROWS, FLOWER_STRIP_FRAMES } from './flower-species.config';
import type { FlowerSpeciesRow } from './flower-species.config';
import {
    FLOWER_COLOURS,
    FLOWER_ROW_SEED_GENES,
    FLOWER_ROW_SPECIES,
    FLOWER_SPECIES,
    FLOWER_SPECIES_ROW,
    flowerSpeciesKey,
    isFlowerSpecies,
    wildRowFor,
} from './flower-genetics';
import { FLOWER_MODEL_STAGES, MODEL_REGISTRY, flowerModelId, gardenModelIds } from './model-registry';
import { FURNITURE_REGISTRY } from './furniture-registry';

/**
 * A species is ONE row (doc 31 §2.4, owner 2026-11-18). This spec is what
 * makes that true in practice: it fails for a row that is missing any of the
 * things a species needs to exist in play, so the cost of adding one is the
 * row plus the content this spec names, and nothing silently half-works.
 */

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const EN = JSON.parse(readFileSync(join(nodeProcess?.cwd() ?? '', 'public/i18n/en.json'), 'utf8')) as Record<string, unknown>;

function lookup(key: string): unknown {
    return key.split('.').reduce<unknown>((node, part) =>
        node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined, EN);
}

const ROWS = Object.entries(FLOWER_SPECIES_ROWS) as [string, FlowerSpeciesRow][];
const ALL_GENOTYPES: string[] = [];
for (let r = 0; r <= 2; r++) for (let y = 0; y <= 2; y++) for (let w = 0; w <= 2; w++) ALL_GENOTYPES.push(`${r}${y}${w}`);

describe('flower species rows (doc 31 §2.4: a species is a table row)', () => {
    it('orders a stage strip by the ladder, then the wilt', () => {
        expect(FLOWER_STRIP_FRAMES).toEqual(['seed', 'sprout', 'bud', 'bloom', 'wilted']);
        expect([...FLOWER_STRIP_FRAMES].sort()).toEqual([...FLOWER_MODEL_STAGES].sort());
    });

    it('derives the species list from the rows, and from nothing else', () => {
        expect([...FLOWER_SPECIES].sort()).toEqual(Object.keys(FLOWER_SPECIES_ROWS).sort());
        for (const species of FLOWER_SPECIES) expect(isFlowerSpecies(species)).toBe(true);
        expect(isFlowerSpecies('toString')).toBe(false);
        expect(isFlowerSpecies('rose')).toBe(false);
    });

    for (const [key, row] of ROWS) {
        describe(key, () => {
            it('is keyed by its own id and names itself in en.json', () => {
                expect(row.id).toBe(key);
                expect(row.nameKey).toBe(`story.home.garden.species.${key}`);
                expect(flowerSpeciesKey(row.id as never)).toBe(row.nameKey);
                expect(typeof lookup(row.nameKey), row.nameKey).toBe('string');
            });

            it('has a whole genotype table that wears only its declared colours', () => {
                expect(Object.keys(row.table).sort()).toEqual([...ALL_GENOTYPES].sort());
                expect([...new Set(Object.values(row.table))].sort()).toEqual([...row.colours].sort());
                for (const colour of row.colours) {
                    expect(FLOWER_COLOURS, colour).toContain(colour);
                    expect(typeof lookup(`story.home.garden.colour.${colour}`), colour).toBe('string');
                }
                for (const genes of ALL_GENOTYPES.filter(g => g.endsWith('0'))) expect(row.table[genes]).toBe('white');
            });

            it('keeps its hybrid in the 222 slot alone', () => {
                expect(row.hybrids.length).toBeLessThanOrEqual(1);
                for (const colour of row.hybrids) {
                    expect(row.colours).toContain(colour);
                    expect(Object.entries(row.table).filter(([, c]) => c === colour).map(([g]) => g)).toEqual(['222']);
                }
            });

            it('pollinates only with species that exist', () => {
                expect(row.pollenSpecies.length).toBeGreaterThan(0);
                for (const other of row.pollenSpecies) expect(isFlowerSpecies(other), other).toBe(true);
            });

            it('names real furniture rows for every bed, with the strip the row draws', () => {
                expect(Object.keys(row.beds).length).toBeGreaterThan(0);
                for (const [bedId, bed] of Object.entries(row.beds)) {
                    const def = FURNITURE_REGISTRY[bedId];
                    expect(def, bedId).toBeTruthy();
                    expect(def.baseTexture, bedId).toBe(bed.strip);
                    expect(def.layer, bedId).toBe('floor');
                    expect(def.interact, bedId).toBe('water');
                    expect(bed.genes, bedId).toMatch(/^[0-2]{3}$/);
                    expect(FLOWER_ROW_SPECIES[bedId]).toBe(key);
                    expect(FLOWER_ROW_SEED_GENES[bedId]).toBe(bed.genes);
                }
            });

            it('plants bred seeds as one of its beds, and stocks a Wild row of its own', () => {
                expect(row.beds[row.seedRow], row.seedRow).toBeTruthy();
                expect(row.beds[row.wildRow], row.wildRow).toBeTruthy();
                expect(row.beds[row.wildRow].genes).toBe('222');
                expect(FURNITURE_REGISTRY[row.wildRow].shopWeight).toBe(0);
                expect(FLOWER_SPECIES_ROW[key as never]).toBe(row.seedRow);
                expect(wildRowFor(key as never)).toBe(row.wildRow);
                // Every OTHER bed is a shop bed: it can colour, and it is no hybrid.
                for (const [bedId, bed] of Object.entries(row.beds)) {
                    if (bedId === row.wildRow) continue;
                    expect(bed.genes.endsWith('0'), bedId).toBe(false);
                    expect(row.hybrids, bedId).not.toContain(row.table[bed.genes]);
                }
            });

            it('says how its first seed is found', () => {
                expect(['shop', 'dungeon', 'fishing', 'resident', 'story']).toContain(row.firstSeed.kind);
                if (row.firstSeed.kind === 'shop') {
                    // A shop species is bought as a bed: at least one bed is on the counter.
                    const sold = Object.keys(row.beds).filter(id => id !== row.wildRow && FURNITURE_REGISTRY[id].shopWeight !== 0);
                    expect(sold.length).toBeGreaterThan(0);
                }
            });

            it('has a model slot for every stage, each a row in the model registry', () => {
                expect(Object.keys(row.models).sort()).toEqual([...FLOWER_MODEL_STAGES].sort());
                for (const stage of FLOWER_MODEL_STAGES) {
                    const slot = row.models[stage];
                    expect(Object.prototype.hasOwnProperty.call(MODEL_REGISTRY, slot), slot).toBe(true);
                }
            });

            it('names its stage strips in the art order\'s shape, when it has them', () => {
                if (!row.stageStrip) return;
                const name = key[0].toUpperCase() + key.slice(1);
                expect(row.stageStrip.base).toBe(`Flower_${name}_Base.None`);
                expect(row.stageStrip.petals).toBe(`Flower_${name}_Petals.None`);
            });
        });
    }

    // The camp renderer asks `flowerModelId` for a slot; the art order's shared
    // seed and sprout slots change this helper and the rows together.
    it('names the same slots the camp renderer asks for (flowerModelId)', () => {
        for (const [key, row] of ROWS) {
            for (const stage of FLOWER_MODEL_STAGES) expect(row.models[stage]).toBe(flowerModelId(key as never, stage));
        }
        const fromRows = ROWS.flatMap(([, row]) => FLOWER_MODEL_STAGES.map(stage => row.models[stage]));
        for (const slot of fromRows) expect(gardenModelIds()).toContain(slot);
    });
});
