import { FLOWER_SPECIES_ROWS } from './flower-species.config';
import type { FlowerSpeciesRow } from './flower-species.config';

/**
 * Flower species, genes and colours (design doc 31 §2.1, ticket D4, and its
 * v2 section) — types and lookups over DATA.
 *
 * Each species is one row in `flower-species.config.ts` (its colours, its
 * 27-row genotype table, its hybrid, its beds and seed stock, its Wild row,
 * how its first seed is found, its sprites and its model slots). Everything
 * below is derived from those rows, so nothing here names a species. The
 * RULES that read the rows live in `shared/lib/garden/garden.ts`, and every
 * garden NUMBER is in balance.config.ts.
 *
 * ## The genotype
 *
 * Three loci, two alleles each (doc 31 §2.1): **R** red, **Y** yellow, **W**
 * the white-suppressor. A locus is stored as the NUMBER of dominant alleles
 * it carries — 0, 1 or 2 — which is the whole Mendelian state a locus has, so
 * a genotype is three digits and the table has 3³ = 27 rows. The key is
 * `` `${r}${y}${w}` `` in that order, always three characters, always ASCII
 * digits: it is a save value and a ledger key, so it has to survive JSON and
 * an i18n lookup without a separator anyone could get wrong. A RADIANT flower
 * (v2) carries one more character, `RADIANT_MARK`, after the three digits.
 *
 * Reading the loci, which is what makes the tables legible:
 *
 *  - **w = 0** — no suppressor at all, so the pigment never shows: the flower
 *    is white whatever R and Y say. Every `..0` row is white, in every
 *    species, and that is the one invariant the species spec holds.
 *  - **R and Y** then decide the pigment, and how a species handles carrying
 *    BOTH is where the tables actually differ (a daisy leans red, a tulip
 *    leans yellow, a hibiscus blends to orange).
 *  - **`222`** — homozygous dominant at all three loci — is the HYBRID slot
 *    for the species that have one (doc 31 §2.1: "hybrids … only from
 *    specific genotypes"). It cannot be bought and cannot be reached in one
 *    cross: both parents must already carry two dominants at every locus, so
 *    a blue pansy is several generations of deliberate breeding rather than a
 *    lucky roll. That is the collection goal the doc names.
 *
 * ## Art
 *
 * The colour dimension has no art yet (doc 31 §4 D6 B4 is the recolour
 * batch), so a colour is drawn as a TINT over the species' shipped strip —
 * `FLOWER_COLOUR_TINT`. Tinting is the honest placeholder here rather than a
 * shortcut: the ten beds are the art, the colour is the new fact about them,
 * and the day the recolours land the tint table becomes a texture table with
 * nothing else moving. It is also why the colours are named rather than
 * numbered — `story.home.garden.colour.blue` is a word a player reads, and
 * the hex is only how it is painted today. The art order
 * (`docs/handoffs/2026-11-18-flower-art-order.md`) keeps that contract:
 * white-petal strips, tinted in code.
 */

/** Every species there is: the keys of `FLOWER_SPECIES_ROWS`. */
export type FlowerSpecies = keyof typeof FLOWER_SPECIES_ROWS;

export const FLOWER_SPECIES: readonly FlowerSpecies[] = Object.keys(FLOWER_SPECIES_ROWS) as FlowerSpecies[];

/**
 * What a colour is painted as until the recolour batch lands (doc 31 §4 D6
 * B4). Picked off the PMDO object palette's own ramps, so a tinted bed still
 * reads as the same family of art it is tinting.
 *
 * This table IS the colour list: `FlowerColour` is its keys, so a new colour
 * is one row here (and its `story.home.garden.colour.<colour>` name).
 *
 * `white` is deliberately not 0xffffff: a full-white tint on a sprite that is
 * already bright washes the outline out, and the outline is what keeps a
 * flower legible on grass (doc 31 §3's 1px grey-purple rule).
 */
export const FLOWER_COLOUR_TINT = {
    white: 0xf2efe4,
    yellow: 0xf0d24a,
    red: 0xd8503c,
    orange: 0xe8873a,
    gold: 0xffd76b,
    purple: 0x9a5fc4,
    blue: 0x5a86e0,
    black: 0x4a4459,
} as const satisfies Readonly<Record<string, number>>;

/**
 * Every colour any species can wear. A union rather than a string so a table
 * row cannot invent one, and so the Garden Ledger's i18n family is finite —
 * `story.home.garden.colour.<colour>` is enumerated in `i18n-keys.spec.ts`
 * from exactly this list.
 */
export type FlowerColour = keyof typeof FLOWER_COLOUR_TINT;

export const FLOWER_COLOURS: readonly FlowerColour[] = Object.keys(FLOWER_COLOUR_TINT) as FlowerColour[];

/** Growth stages (doc 31 §2.1), in order. `wilted` is off the ladder. */
export type FlowerStage = 'seed' | 'sprout' | 'bud' | 'bloom' | 'wilted';

/**
 * The ladder one WATERED day climbs, in order. `wilted` is not on it: a wilt
 * is a state a bloom falls into and can be watered back out of, not a fifth
 * step forward (see `advanceStage` in garden.ts).
 */
export const FLOWER_STAGE_LADDER: readonly FlowerStage[] = [
    'seed',
    'sprout',
    'bud',
    'bloom',
] as const;

/**
 * How a stage DRAWS, relative to the bloom's own art.
 *
 * Per-stage sprites are the same unfinished art batch as the colours, so a
 * seed is the bed drawn small and faint and a bud is the bed drawn nearly
 * full — the reading a player needs ("this one is not ready yet") without
 * inventing a sprite. `wilted` keeps its size and goes grey and flat, which
 * is doc 31 §2.1's "frame 0, desaturated tint" said in the one vocabulary
 * this renderer has.
 */
export interface FlowerStageDraw {
    /** Multiplier on the piece's drawn size. */
    scale: number;
    alpha: number;
    /** Animation held on frame 0 — a seed does not sway. */
    still: boolean;
    /** Mixed toward this before the colour tint; undefined = colour only. */
    desaturate?: boolean;
}

export const FLOWER_STAGE_DRAW: Record<FlowerStage, FlowerStageDraw> = {
    seed: { scale: 0.35, alpha: 0.85, still: true },
    sprout: { scale: 0.55, alpha: 0.95, still: false },
    bud: { scale: 0.8, alpha: 1, still: false },
    bloom: { scale: 1, alpha: 1, still: false },
    wilted: { scale: 0.9, alpha: 0.8, still: true, desaturate: true },
};

/**
 * One species as the RULES read it: the subset of its table row the garden
 * needs. `FLOWER_SPECIES_DEFS[species]` is the row itself
 * (`flower-species.config.ts`), so the two can never disagree.
 */
export type FlowerSpeciesDef = FlowerSpeciesRow & { readonly id: FlowerSpecies };

/** Every species row, keyed by id. Read by the rules, the Ledger and the wiki. */
export const FLOWER_SPECIES_DEFS = FLOWER_SPECIES_ROWS as Readonly<Record<FlowerSpecies, FlowerSpeciesDef>>;

// ─── which furniture row is which species (all derived from the rows) ───

/**
 * Furniture row → species. Doc 31 §2.1's mapping lives on the rows
 * (`FlowerSpeciesRow.beds`): Town 1/2 → Daisy, Town 3 → Tulip, Town 4/5 →
 * Pansy, Tropical 1/3 → Hibiscus, Tropical 2/4/5 → Lily, plus each species'
 * `_wild` reward row (doc 31 §2.1's "a full species set unlocks the species'
 * Wild variant as a Wares item": the same species, sold already carrying the
 * hybrid genotype).
 */
export const FLOWER_ROW_SPECIES: Readonly<Record<string, FlowerSpecies>> = Object.fromEntries(
    FLOWER_SPECIES.flatMap(species => Object.keys(FLOWER_SPECIES_DEFS[species].beds).map(row => [row, species])),
);

/**
 * The genotype a freshly BOUGHT bed carries, off each row's `beds`.
 *
 * Chosen so the shop's own stock is worth crossing: within a species the two
 * shop rows are opposite heterozygotes (`011` yellow against `101` red), the
 * single-row species carry the fully heterozygous `111` so one bed can throw
 * the whole set on its own, and the Wild rows carry `222` — the hybrid you
 * earned, sold back to you as a plant rather than as a trophy.
 *
 * No row starts at `..0` (a white that can never colour) and no ordinary row
 * starts at `222`: a player must breed UP to a hybrid, which is the entire
 * mechanic.
 */
export const FLOWER_ROW_SEED_GENES: Readonly<Record<string, string>> = Object.fromEntries(
    FLOWER_SPECIES.flatMap(species =>
        Object.entries(FLOWER_SPECIES_DEFS[species].beds).map(([row, bed]) => [row, bed.genes]),
    ),
);

/** The furniture row a species' bred SEED is planted as (doc 31 §2.1). */
export const FLOWER_SPECIES_ROW: Readonly<Record<FlowerSpecies, string>> = Object.fromEntries(
    FLOWER_SPECIES.map(species => [species, FLOWER_SPECIES_DEFS[species].seedRow]),
) as Record<FlowerSpecies, string>;

/** What a flower that died of thirst leaves behind, and what neglect sprouts (doc 31 §2.1, v2). */
export const WEEDS_FURNITURE_ID = 'weeds';

// ─── the garden's items (doc 31 v2) ───
//
// Item ids the garden rules name. Only the Watering Can, the Shovel and Plant
// Fiber have `item-registry.ts` rows today; the rest are the wiring ticket's
// to add (docs/handoffs/2026-11-18-flower-art-order.md lists each row). Until
// a row exists, `GardenService` refuses the verb that would grant or spend it,
// so nothing is ever granted that the bag cannot hold.

/** Digs a flower up whole (genes, stage, water) so it can be replanted. */
export const SHOVEL_ITEM_ID = 'shovel';
/** What pulling weeds pays: the crafting material that already exists. */
export const WEED_FIBER_ITEM_ID = 'plant_fiber';
/** The rare find when weeds are pulled. */
export const LUCKY_CLOVER_ITEM_ID = 'lucky_clover';
/** Speeds a seed, sprout or bud one stage, once a flower a day. */
export const COMPOST_ITEM_ID = 'compost';
/** What a Combee resident leaves beside a full bed. */
export const HONEY_ITEM_ID = 'honey';

/** A picked bloom, by colour: `bloom_<colour>`. Bouquets and wreaths are crafted from these. */
export function bloomItemId(colour: FlowerColour): string {
    return `bloom_${colour}`;
}

// ─── the radiant variant (doc 31 v2) ───

/**
 * The genotype suffix a RADIANT flower carries: `'222+'`.
 *
 * A trait on top of the colour, not a colour: a radiant gold daisy is still
 * a gold daisy in the Ledger, drawn with a sparkle. It rides `genes` because
 * `genes` is the one field the wire already carries
 * (`HomePlacementSchema.state` is a strict object, `genes` up to 8 chars),
 * so a visitor sees it with no contract change. A build from before v2
 * refuses the suffix in its sanitizer and draws that one bed as plain
 * furniture, which is the safe direction.
 */
export const RADIANT_MARK = '+';

/** The three loci of a genotype, without the radiant mark. */
export function lociOf(genes: string): string {
    return genes.endsWith(RADIANT_MARK) ? genes.slice(0, -RADIANT_MARK.length) : genes;
}

/**
 * Is this a genotype a flower may carry: three loci 0–2, then the radiant
 * mark or nothing. The one shape check every reader of a stored or received
 * genotype goes through.
 */
export function isGenotype(genes: unknown): genes is string {
    return typeof genes === 'string' && /^[0-2]{3}$/.test(lociOf(genes));
}

/** Does this genotype carry the radiant mark? */
export function isRadiantGenes(genes: string): boolean {
    return genes.endsWith(RADIANT_MARK) && /^[0-2]{3}$/.test(lociOf(genes));
}

// ─── lookups ───

/** The species a placed row belongs to, or undefined if it is not a flower. */
export function flowerSpeciesOf(furnitureId: string): FlowerSpecies | undefined {
    return Object.prototype.hasOwnProperty.call(FLOWER_ROW_SPECIES, furnitureId)
        ? FLOWER_ROW_SPECIES[furnitureId]
        : undefined;
}

/** Is this id a species (a value read from a save or the wire)? */
export function isFlowerSpecies(value: unknown): value is FlowerSpecies {
    return typeof value === 'string' && Object.prototype.hasOwnProperty.call(FLOWER_SPECIES_ROWS, value);
}

/** Is this row one of a species' beds (a Wild row included)? */
export function isFlowerRow(furnitureId: string): boolean {
    return flowerSpeciesOf(furnitureId) !== undefined;
}

/**
 * The colour a genotype wears in a species.
 *
 * An unknown or malformed genotype reads as `white` rather than throwing:
 * this is called from the renderer with a value that came out of a save (and,
 * for a visitor, off the wire), and a flower nobody can name is still a
 * flower that has to be drawn.
 */
export function flowerColour(species: FlowerSpecies, genes: string): FlowerColour {
    return FLOWER_SPECIES_DEFS[species].table[lociOf(genes)] ?? 'white';
}

/** Does this species pay tickets for a first bloom of this colour? */
export function isHybridColour(species: FlowerSpecies, colour: FlowerColour): boolean {
    return FLOWER_SPECIES_DEFS[species].hybrids.includes(colour);
}

/** The Wares row unlocked by completing a species' set. */
export function wildRowFor(species: FlowerSpecies): string {
    return FLOWER_SPECIES_DEFS[species].wildRow;
}

/** i18n key for a species name — spelled here so the validator can find it. */
export function flowerSpeciesKey(species: FlowerSpecies): string {
    return FLOWER_SPECIES_DEFS[species].nameKey;
}

export function flowerColourKey(colour: FlowerColour): string {
    return `story.home.garden.colour.${colour}`;
}
