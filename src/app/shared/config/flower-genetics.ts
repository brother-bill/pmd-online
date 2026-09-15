/**
 * Flower species, genes and colours (design doc 31 §2.1, ticket D4) — DATA.
 *
 * Doc 31 §2.1 asks for "a lookup on the genotype per species (a 27-row table
 * in `balance.config`-adjacent data, not in code paths)", and that is exactly
 * what this file is: five tables of twenty-seven literal rows, written out.
 * They are NOT derived from a rule at module load, on purpose — a generator
 * would be a code path with an opinion, and the point of the table is that a
 * designer can change one genotype's colour without reasoning about four
 * others. The RULES that read these tables live in
 * `shared/lib/home/garden.ts`; nothing here imports anything.
 *
 * ## The genotype
 *
 * Three loci, two alleles each (doc 31 §2.1): **R** red, **Y** yellow, **W**
 * the white-suppressor. A locus is stored as the NUMBER of dominant alleles
 * it carries — 0, 1 or 2 — which is the whole Mendelian state a locus has, so
 * a genotype is three digits and the table has 3³ = 27 rows. The key is
 * `` `${r}${y}${w}` `` in that order, always three characters, always ASCII
 * digits: it is a save value and a ledger key, so it has to survive JSON and
 * an i18n lookup without a separator anyone could get wrong.
 *
 * Reading the loci, which is what makes the tables legible:
 *
 *  - **w = 0** — no suppressor at all, so the pigment never shows: the flower
 *    is white whatever R and Y say. Every `..0` row below is white, in every
 *    species, and that is the one invariant `flower-genetics.spec.ts` holds.
 *  - **R and Y** then decide the pigment, and how a species handles carrying
 *    BOTH is where the five tables actually differ (a daisy leans red, a
 *    tulip leans yellow, a hibiscus blends to orange).
 *  - **`222`** — homozygous dominant at all three loci — is the HYBRID slot
 *    for the four species that have one (doc 31 §2.1: "hybrids … only from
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
 * the hex is only how it is painted today.
 */

/** The five species the ten shipped beds become (doc 31 §2.1). */
export type FlowerSpecies = 'daisy' | 'tulip' | 'pansy' | 'hibiscus' | 'lily';

export const FLOWER_SPECIES: readonly FlowerSpecies[] = [
    'daisy',
    'tulip',
    'pansy',
    'hibiscus',
    'lily',
] as const;

/**
 * Every colour any species can wear. A union rather than a string so a table
 * row cannot invent one, and so the Garden Ledger's i18n family is finite —
 * `story.home.garden.colour.<colour>` is enumerated in
 * `scripts/validate-story-keys.ts` from exactly this list.
 */
export type FlowerColour =
    | 'white'
    | 'yellow'
    | 'red'
    | 'orange'
    | 'gold'
    | 'purple'
    | 'blue'
    | 'black';

export const FLOWER_COLOURS: readonly FlowerColour[] = [
    'white',
    'yellow',
    'red',
    'orange',
    'gold',
    'purple',
    'blue',
    'black',
] as const;

/**
 * What a colour is painted as until the recolour batch lands (doc 31 §4 D6
 * B4). Picked off the PMDO object palette's own ramps, so a tinted bed still
 * reads as the same family of art it is tinting.
 *
 * `white` is deliberately not 0xffffff: a full-white tint on a sprite that is
 * already bright washes the outline out, and the outline is what keeps a
 * flower legible on grass (doc 31 §3's 1px grey-purple rule).
 */
export const FLOWER_COLOUR_TINT: Record<FlowerColour, number> = {
    white: 0xf2efe4,
    yellow: 0xf0d24a,
    red: 0xd8503c,
    orange: 0xe8873a,
    gold: 0xffd76b,
    purple: 0x9a5fc4,
    blue: 0x5a86e0,
    black: 0x4a4459,
};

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

/** One species: which colours it can wear, and which of them are hybrids. */
export interface FlowerSpeciesDef {
    id: FlowerSpecies;
    /**
     * Every colour reachable in this species' table, in ledger order. The
     * Garden Ledger draws one row per entry and "a full species set" means
     * every one of them has been bloomed once — so this list is the SET, and
     * `flower-genetics.spec.ts` holds it to the table's actual range.
     */
    colours: readonly FlowerColour[];
    /**
     * The colours that pay tickets on their first bloom (doc 31 §2.1). A
     * subset of `colours`; hibiscus has none, which is what makes its set the
     * short one a player finishes first.
     */
    hybrids: readonly FlowerColour[];
    /** Genotype → colour. Exactly 27 rows; see the file header for the key. */
    table: Readonly<Record<string, FlowerColour>>;
}

// ─── the five tables ───
//
// Row order is r (outer), then y, then w, so each block of three is "the same
// pigment pair at each suppressor dose" and the leading `..0` white in every
// block is visible at a glance.

/** Daisy — the red-leaning species: carrying both pigments shows red. */
const DAISY_TABLE: Record<string, FlowerColour> = {
    '000': 'white', '001': 'white',  '002': 'white',
    '010': 'white', '011': 'yellow', '012': 'yellow',
    '020': 'white', '021': 'yellow', '022': 'yellow',
    '100': 'white', '101': 'red',    '102': 'red',
    '110': 'white', '111': 'red',    '112': 'red',
    '120': 'white', '121': 'red',    '122': 'red',
    '200': 'white', '201': 'red',    '202': 'red',
    '210': 'white', '211': 'red',    '212': 'red',
    '220': 'white', '221': 'red',    '222': 'gold',
};

/** Tulip — the yellow-leaning species: both pigments shows yellow. */
const TULIP_TABLE: Record<string, FlowerColour> = {
    '000': 'white', '001': 'white',  '002': 'white',
    '010': 'white', '011': 'yellow', '012': 'yellow',
    '020': 'white', '021': 'yellow', '022': 'yellow',
    '100': 'white', '101': 'red',    '102': 'red',
    '110': 'white', '111': 'yellow', '112': 'yellow',
    '120': 'white', '121': 'yellow', '122': 'yellow',
    '200': 'white', '201': 'red',    '202': 'red',
    '210': 'white', '211': 'yellow', '212': 'yellow',
    '220': 'white', '221': 'yellow', '222': 'purple',
};

/**
 * Pansy — the DOSE-sensitive species: carrying both pigments shows red until
 * the yellow locus is homozygous, and then yellow takes it. This is the one
 * table where a single allele changes the answer, which is what makes a pansy
 * bed worth watching across generations.
 */
const PANSY_TABLE: Record<string, FlowerColour> = {
    '000': 'white', '001': 'white',  '002': 'white',
    '010': 'white', '011': 'yellow', '012': 'yellow',
    '020': 'white', '021': 'yellow', '022': 'yellow',
    '100': 'white', '101': 'red',    '102': 'red',
    '110': 'white', '111': 'red',    '112': 'red',
    '120': 'white', '121': 'yellow', '122': 'yellow',
    '200': 'white', '201': 'red',    '202': 'red',
    '210': 'white', '211': 'red',    '212': 'red',
    '220': 'white', '221': 'yellow', '222': 'blue',
};

/**
 * Hibiscus — the BLENDING species, and the only one with three colours and no
 * hybrid. Yellow pigment alone reads orange on this flower (there is no pale
 * hibiscus in the dump's art), so its set is red / orange / white: the short
 * set, finishable in a couple of generations, which is the one that teaches a
 * player what "a full species set" means before they commit to a blue pansy.
 */
const HIBISCUS_TABLE: Record<string, FlowerColour> = {
    '000': 'white', '001': 'white',  '002': 'white',
    '010': 'white', '011': 'orange', '012': 'orange',
    '020': 'white', '021': 'orange', '022': 'orange',
    '100': 'white', '101': 'red',    '102': 'red',
    '110': 'white', '111': 'orange', '112': 'orange',
    '120': 'white', '121': 'orange', '122': 'orange',
    '200': 'white', '201': 'red',    '202': 'red',
    '210': 'white', '211': 'orange', '212': 'orange',
    '220': 'white', '221': 'orange', '222': 'orange',
};

/** Lily — red-leaning like the daisy, and the doc's named black hybrid. */
const LILY_TABLE: Record<string, FlowerColour> = {
    '000': 'white', '001': 'white',  '002': 'white',
    '010': 'white', '011': 'yellow', '012': 'yellow',
    '020': 'white', '021': 'yellow', '022': 'yellow',
    '100': 'white', '101': 'red',    '102': 'red',
    '110': 'white', '111': 'red',    '112': 'red',
    '120': 'white', '121': 'red',    '122': 'red',
    '200': 'white', '201': 'red',    '202': 'red',
    '210': 'white', '211': 'red',    '212': 'red',
    '220': 'white', '221': 'red',    '222': 'black',
};

export const FLOWER_SPECIES_DEFS: Record<FlowerSpecies, FlowerSpeciesDef> = {
    daisy: {
        id: 'daisy',
        colours: ['white', 'yellow', 'red', 'gold'],
        hybrids: ['gold'],
        table: DAISY_TABLE,
    },
    tulip: {
        id: 'tulip',
        colours: ['white', 'yellow', 'red', 'purple'],
        hybrids: ['purple'],
        table: TULIP_TABLE,
    },
    pansy: {
        id: 'pansy',
        colours: ['white', 'yellow', 'red', 'blue'],
        hybrids: ['blue'],
        table: PANSY_TABLE,
    },
    hibiscus: {
        id: 'hibiscus',
        colours: ['white', 'red', 'orange'],
        hybrids: [],
        table: HIBISCUS_TABLE,
    },
    lily: {
        id: 'lily',
        colours: ['white', 'yellow', 'red', 'black'],
        hybrids: ['black'],
        table: LILY_TABLE,
    },
};

// ─── which shipped bed is which species ───

/**
 * Furniture row → species (doc 31 §2.1's mapping, verbatim): Town 1/2 →
 * Daisy, Town 3 → Tulip, Town 4/5 → Pansy, Tropical 1/3 → Hibiscus, Tropical
 * 2/4/5 → Lily. Two rows of one species is not a redundancy — they carry
 * different SEED STOCK below, which is what lets a player cross two shop
 * flowers instead of breeding a single genotype against itself forever.
 *
 * The five `_wild` rows are the reward tier (doc 31 §2.1's "a full species set
 * unlocks the species' Wild variant as a Wares item"): the same species, sold
 * already carrying the hybrid genotype.
 */
export const FLOWER_ROW_SPECIES: Readonly<Record<string, FlowerSpecies>> = {
    flowers_town_1: 'daisy',
    flowers_town_2: 'daisy',
    flowers_town_3: 'tulip',
    flowers_town_4: 'pansy',
    flowers_town_5: 'pansy',
    flowers_tropical_1: 'hibiscus',
    flowers_tropical_3: 'hibiscus',
    flowers_tropical_2: 'lily',
    flowers_tropical_4: 'lily',
    flowers_tropical_5: 'lily',
    flowers_daisy_wild: 'daisy',
    flowers_tulip_wild: 'tulip',
    flowers_pansy_wild: 'pansy',
    flowers_hibiscus_wild: 'hibiscus',
    flowers_lily_wild: 'lily',
};

/**
 * The genotype a freshly BOUGHT bed carries.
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
export const FLOWER_ROW_SEED_GENES: Readonly<Record<string, string>> = {
    flowers_town_1: '011',
    flowers_town_2: '101',
    flowers_town_3: '111',
    flowers_town_4: '011',
    flowers_town_5: '101',
    flowers_tropical_1: '101',
    flowers_tropical_3: '011',
    flowers_tropical_2: '011',
    flowers_tropical_4: '101',
    flowers_tropical_5: '111',
    flowers_daisy_wild: '222',
    flowers_tulip_wild: '222',
    flowers_pansy_wild: '222',
    flowers_hibiscus_wild: '222',
    flowers_lily_wild: '222',
};

/** The furniture row a species' bred SEED is planted as (doc 31 §2.1). */
export const FLOWER_SPECIES_ROW: Record<FlowerSpecies, string> = {
    daisy: 'flowers_town_1',
    tulip: 'flowers_town_3',
    pansy: 'flowers_town_4',
    hibiscus: 'flowers_tropical_1',
    lily: 'flowers_tropical_2',
};

/** What a flower that died of thirst leaves behind (doc 31 §2.1). */
export const WEEDS_FURNITURE_ID = 'weeds';

// ─── lookups ───

/** The species a placed row belongs to, or undefined if it is not a flower. */
export function flowerSpeciesOf(furnitureId: string): FlowerSpecies | undefined {
    return FLOWER_ROW_SPECIES[furnitureId];
}

/** Is this row one of the ten beds (or a Wild variant)? */
export function isFlowerRow(furnitureId: string): boolean {
    return furnitureId in FLOWER_ROW_SPECIES;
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
    return FLOWER_SPECIES_DEFS[species].table[genes] ?? 'white';
}

/** Does this species pay tickets for a first bloom of this colour? */
export function isHybridColour(species: FlowerSpecies, colour: FlowerColour): boolean {
    return FLOWER_SPECIES_DEFS[species].hybrids.includes(colour);
}

/** The Wares row unlocked by completing a species' set. */
export function wildRowFor(species: FlowerSpecies): string {
    return `flowers_${species}_wild`;
}

/** i18n key for a species name — spelled here so the validator can find it. */
export function flowerSpeciesKey(species: FlowerSpecies): string {
    return `story.home.garden.species.${species}`;
}

export function flowerColourKey(colour: FlowerColour): string {
    return `story.home.garden.colour.${colour}`;
}

export function flowerStageKey(stage: FlowerStage): string {
    return `story.home.garden.stage.${stage}`;
}
