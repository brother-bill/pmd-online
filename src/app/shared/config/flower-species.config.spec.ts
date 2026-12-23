import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FLOWER_COLOUR_TINT, FLOWER_SPECIES_ROWS, FLOWER_STRIP_FRAMES } from './flower-species.config';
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
import { DUNGEON_REGISTRY } from './dungeon-registry';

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
const FIRST_FIVE = ['daisy', 'tulip', 'pansy', 'hibiscus', 'lily'];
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
        expect(isFlowerSpecies('bramble')).toBe(false);
    });

    it('ships the first five species and the art order\'s twelve new breeds, with its two new colours', () => {
        expect(FLOWER_SPECIES).toEqual([
            'daisy', 'tulip', 'pansy', 'hibiscus', 'lily',
            'rose', 'sunflower', 'cosmos', 'hyacinth', 'mum', 'windflower',
            'lavender', 'bellflower', 'orchid', 'poppy', 'lotus', 'gracidea',
        ]);
        expect(FLOWER_COLOUR_TINT.pink).toBe(0xf09ac0);
        expect(FLOWER_COLOUR_TINT.green).toBe(0x6fbf5a);
        // The nine nothing handed out rotate through the shop (owner, 2026-12-22).
        expect(Object.fromEntries(ROWS.filter(([, row]) => row.firstSeed.kind !== 'shop').map(([id, row]) => [id, row.firstSeed]))).toEqual({
            sunflower: { kind: 'rotation' },
            cosmos: { kind: 'rotation' },
            hyacinth: { kind: 'rotation' },
            mum: { kind: 'rotation' },
            windflower: { kind: 'rotation' },
            bellflower: { kind: 'rotation' },
            orchid: { kind: 'rotation' },
            poppy: { kind: 'rotation' },
            lotus: { kind: 'rotation' },
            gracidea: { kind: 'story', act: 3 },
        });
        // A dungeon first seed names a theme some dungeon really has.
        const themes = new Set(DUNGEON_REGISTRY.flatMap(dungeon => dungeon.themeTags));
        for (const [id, row] of ROWS) if (row.firstSeed.kind === 'dungeon') expect(themes, id).toContain(row.firstSeed.theme);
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
                expect([...new Set([...Object.values(row.table), ...(row.specialCross ? [row.specialCross.child] : [])])].sort())
                    .toEqual([...row.colours].sort());
                for (const colour of row.colours) {
                    expect(FLOWER_COLOURS, colour).toContain(colour);
                    expect(typeof lookup(`story.home.garden.colour.${colour}`), colour).toBe('string');
                }
                for (const genes of ALL_GENOTYPES.filter(g => g.endsWith('0'))) expect(row.table[genes]).toBe('white');
            });

            it('keeps its hybrid in the 222 slot alone, and a special cross out of the table', () => {
                const special = row.specialCross;
                if (special) {
                    expect(row.hybrids).toContain(special.child);
                    expect(Object.values(row.table)).not.toContain(special.child);
                    expect(Object.values(row.table)).toContain(special.parents);
                }
                const slot = row.hybrids.filter(colour => colour !== special?.child);
                expect(slot.length).toBeLessThanOrEqual(1);
                for (const colour of slot) {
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

            it('says how its first seed is found, and is on the Wares roll only if that is the shop', () => {
                expect(['shop', 'rotation', 'dungeon', 'fishing', 'resident', 'story']).toContain(row.firstSeed.kind);
                // A shop species is bought as a bed: at least one bed is on the
                // counter. Any other species' first seed is its system's to hand out.
                const sold = Object.keys(row.beds).filter(id => id !== row.wildRow && FURNITURE_REGISTRY[id].shopWeight !== 0);
                if (row.firstSeed.kind === 'shop') expect(sold.length).toBeGreaterThan(0);
                else expect(sold).toEqual([]);
            });

            it('stocks beds that bloom in colour, so a shelf never sells a white that reads as nothing', () => {
                for (const [bedId, bed] of Object.entries(row.beds)) {
                    if (bedId === row.wildRow) continue;
                    expect(row.table[bed.genes], bedId).not.toBe('white');
                }
            });

            it('has a model slot for every stage, each a row in the model registry', () => {
                expect(Object.keys(row.models).sort()).toEqual([...FLOWER_MODEL_STAGES].sort());
                for (const stage of FLOWER_MODEL_STAGES) {
                    const slot = row.models[stage];
                    expect(Object.prototype.hasOwnProperty.call(MODEL_REGISTRY, slot), slot).toBe(true);
                }
            });

            it('names its stage strips in the art order\'s shape', () => {
                const name = key[0].toUpperCase() + key.slice(1);
                expect(row.stageStrip?.base).toBe(`Flower_${name}_Base.None`);
                expect(row.stageStrip?.petals).toBe(`Flower_${name}_Petals.None`);
                // A new breed's beds draw its own base strip; the first five keep their sway strips.
                if (FIRST_FIVE.includes(key)) return;
                for (const bed of Object.values(row.beds)) expect(bed.strip).toBe(row.stageStrip?.base);
            });

            it('stands as the shared seed and sprout models and its own bloom (art order §3)', () => {
                expect(row.models).toEqual({
                    seed: 'flower_seed', sprout: 'flower_sprout',
                    bud: `flower_${key}_bloom`, bloom: `flower_${key}_bloom`, wilted: `flower_${key}_bloom`,
                });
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
