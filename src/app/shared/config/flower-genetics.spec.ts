import { describe, expect, it } from 'vitest';
import {
    FLOWER_COLOURS,
    FLOWER_COLOUR_TINT,
    FLOWER_ROW_SEED_GENES,
    FLOWER_ROW_SPECIES,
    FLOWER_SPECIES,
    FLOWER_SPECIES_DEFS,
    FLOWER_SPECIES_ROW,
    FLOWER_STAGE_DRAW,
    flowerColour,
    isHybridColour,
    wildRowFor,
} from './flower-genetics';
import { FURNITURE_REGISTRY } from './furniture-registry';

/**
 * The tables are DATA (doc 31 §2.1), written out by hand rather than
 * generated — so what a spec can usefully hold them to is not "does the rule
 * produce this" (there is no rule) but the four things a hand-written table
 * can quietly get wrong: a missing row, a colour outside the species' own
 * set, a hybrid that is reachable by accident, and a row the validator's
 * i18n family does not cover.
 */

const ALL_GENOTYPES: string[] = [];
for (let r = 0; r <= 2; r++) {
    for (let y = 0; y <= 2; y++) {
        for (let w = 0; w <= 2; w++) ALL_GENOTYPES.push(`${r}${y}${w}`);
    }
}

describe('flower genetics tables (doc 31 §2.1)', () => {
    it('gives every species all 27 genotypes and nothing else', () => {
        expect(ALL_GENOTYPES).toHaveLength(27);
        for (const species of FLOWER_SPECIES) {
            const table = FLOWER_SPECIES_DEFS[species].table;
            expect(Object.keys(table).sort(), species).toEqual([...ALL_GENOTYPES].sort());
        }
    });

    it('declares exactly the colours its table can actually produce', () => {
        for (const species of FLOWER_SPECIES) {
            const def = FLOWER_SPECIES_DEFS[species];
            const reachable = new Set(Object.values(def.table));
            if (def.specialCross) reachable.add(def.specialCross.child);
            // The declared set IS the collection goal — "a full species set"
            // means every entry here. A colour declared but unreachable would
            // be a set nobody can ever finish.
            expect([...reachable].sort(), species).toEqual([...def.colours].sort());
            expect(def.colours.length, species).toBeGreaterThanOrEqual(3);
            // The rose has six: its black and gold are the owner's (2026-12-22).
            expect(def.colours.length, species).toBeLessThanOrEqual(species === 'rose' ? 6 : 4);
        }
    });

    it('is white wherever the suppressor locus is absent', () => {
        // The one invariant across all five tables: w = 0 means no pigment
        // shows, whatever R and Y carry (see the file header).
        for (const species of FLOWER_SPECIES) {
            for (const genotype of ALL_GENOTYPES.filter(g => g.endsWith('0'))) {
                expect(flowerColour(species, genotype), `${species} ${genotype}`).toBe('white');
            }
        }
    });

    it('puts every hybrid behind the homozygous-dominant genotype alone', () => {
        for (const species of FLOWER_SPECIES) {
            const def = FLOWER_SPECIES_DEFS[species];
            for (const colour of def.hybrids) {
                // The gold rose is no genotype's: only `crossFlowers` gives it.
                if (colour === def.specialCross?.child) continue;
                const rows = Object.entries(def.table)
                    .filter(([, value]) => value === colour)
                    .map(([key]) => key);
                // Exactly one way in, and it is `222` — both parents must
                // already be homozygous dominant at all three loci, so a
                // hybrid cannot fall out of a lucky first cross.
                expect(rows, `${species} ${colour}`).toEqual(['222']);
            }
            // …and a species with no hybrid has no colour hiding at 222.
            if (def.hybrids.length === 0) {
                expect(def.colours).toContain(def.table['222']);
            }
        }
    });

    it('sells no row already carrying a hybrid except the Wild variants', () => {
        for (const [rowId, genes] of Object.entries(FLOWER_ROW_SEED_GENES)) {
            const species = FLOWER_ROW_SPECIES[rowId];
            expect(species, rowId).toBeTruthy();
            const colour = flowerColour(species, genes);
            if (rowId.endsWith('_wild')) {
                expect(genes, rowId).toBe('222');
            } else {
                expect(isHybridColour(species, colour), `${rowId} is a shop row`).toBe(false);
                // …and it must be able to colour at all: a `..0` seed stock
                // is a bed that is white for ever, whatever you breed it with.
                expect(genes.endsWith('0'), rowId).toBe(false);
            }
        }
    });

    it('names a real, flower-shaped furniture row for every species', () => {
        for (const rowId of Object.keys(FLOWER_ROW_SPECIES)) {
            const def = FURNITURE_REGISTRY[rowId];
            expect(def, rowId).toBeTruthy();
            expect(def.layer, rowId).toBe('floor');
            expect(def.interact, rowId).toBe('water');
            expect(def.walkable, rowId).toBe(true);
            expect(FLOWER_ROW_SEED_GENES[rowId], `${rowId} seed stock`).toBeTruthy();
        }
        for (const species of FLOWER_SPECIES) {
            // The row a BRED seed is planted as, and the row the Wild unlock
            // stocks — both have to exist or a species breeds into nothing.
            expect(FURNITURE_REGISTRY[FLOWER_SPECIES_ROW[species]], species).toBeTruthy();
            expect(FURNITURE_REGISTRY[wildRowFor(species)], species).toBeTruthy();
            expect(FURNITURE_REGISTRY[wildRowFor(species)].shopWeight, species).toBe(0);
        }
    });

    it('has a tint for every colour and a draw for every stage', () => {
        for (const colour of FLOWER_COLOURS) {
            expect(FLOWER_COLOUR_TINT[colour], colour).toBeGreaterThan(0);
        }
        const ladder = ['seed', 'sprout', 'bud', 'bloom'] as const;
        // Stages get visibly bigger up the ladder, which is the only cue a
        // player has for "how far along is this one" until per-stage art
        // lands (doc 31 §4 D6).
        for (let index = 1; index < ladder.length; index++) {
            expect(FLOWER_STAGE_DRAW[ladder[index]].scale).toBeGreaterThan(
                FLOWER_STAGE_DRAW[ladder[index - 1]].scale,
            );
        }
        expect(FLOWER_STAGE_DRAW.bloom.scale).toBe(1);
        expect(FLOWER_STAGE_DRAW.wilted.desaturate).toBe(true);
        expect(FLOWER_STAGE_DRAW.wilted.still).toBe(true);
    });
});
