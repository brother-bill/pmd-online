
/**
 * Flower species, one ROW each (doc 31 §2.1 and its v2 section, "Species are
 * table rows").
 *
 * Adding a species is adding one row here and nothing else in code: the
 * `FlowerSpecies` union, the species list, the furniture-row lookups, the
 * seed stock, the Wild row, the Ledger's rows and the model slots are all
 * read off this table (`flower-genetics.ts`). What a new row still needs
 * OUTSIDE code is content: its furniture rows in `furniture-registry.ts`,
 * its name in `public/i18n/en.json`, and its model slots in
 * `model-registry.ts`. `flower-species.config.spec.ts` fails until every one
 * of those exists, so a half-added species is a red spec, never a flower that
 * draws as nothing.
 *
 * ## The genotype tables
 *
 * Three loci, `r` `y` `w`, each the count of dominant alleles (0, 1 or 2), so
 * a table has 27 rows keyed `` `${r}${y}${w}` ``. See `flower-genetics.ts`
 * for how the loci read. Row order below is r (outer), then y, then w, so
 * each block of three is "the same pigment pair at each suppressor dose" and
 * the leading `..0` white in every block is visible at a glance.
 *
 * The tables are written out by hand on purpose. A designer can change one
 * genotype's colour without reasoning about four others, and the spec holds
 * the table to its own invariants (27 rows, `..0` white, a hybrid only at
 * `222`, the declared colours exactly the reachable ones).
 */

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
 * from exactly this list (`FLOWER_COLOURS`, `flower-genetics.ts`).
 */
export type FlowerColour = keyof typeof FLOWER_COLOUR_TINT;

/** Growth stages (doc 31 §2.1), in order. `wilted` is off the ladder. */
export type FlowerStage = 'seed' | 'sprout' | 'bud' | 'bloom' | 'wilted';

/** Daisy: the red-leaning species. Carrying both pigments shows red. */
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

/** Tulip: the yellow-leaning species. Both pigments shows yellow. */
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
 * Pansy: the DOSE-sensitive species. Carrying both pigments shows red until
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
 * Hibiscus: the BLENDING species, and the only one with three colours and no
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

/** Lily: red-leaning like the daisy, and the doc's named black hybrid. */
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

/**
 * How a player gets the species' FIRST seed. Everything after the first is
 * bred, cloned, dug up or gifted.
 *
 *  - `shop`: its beds are on the Wares counter at the `decor` price band
 *    (`BALANCE.furniturePriceBand.decor`, set on the furniture rows).
 *  - `dungeon`: a seed in the haul of a dungeon whose theme is `theme`.
 *  - `fishing`: a seed on the line at the pond.
 *  - `resident`: a gift from a resident of `species` (`'grass'` = any
 *    Grass-type resident).
 *  - `story`: handed over in story act `act`.
 *
 * Only `shop` is wired today (the five shipped species). The other kinds are
 * what the art order's twelve new breeds ask for
 * (`docs/handoffs/2026-11-18-flower-art-order.md`), and each names the system
 * that has to hand the seed out.
 */
export type FlowerFirstSeed =
    | { readonly kind: 'shop' }
    | { readonly kind: 'dungeon'; readonly theme: string }
    | { readonly kind: 'fishing' }
    | { readonly kind: 'resident'; readonly species: string }
    | { readonly kind: 'story'; readonly act: number };

/** One furniture row that IS this species, and what it carries when bought. */
export interface FlowerBedRow {
    /** The genotype a freshly bought bed carries (see `FLOWER_ROW_SEED_GENES`). */
    readonly genes: string;
    /** The row's own strip, `furniture-registry.ts`'s `baseTexture`. */
    readonly strip: string;
}

/** Everything one species is. `flower-species.config.spec.ts` holds every field. */
export interface FlowerSpeciesRow {
    readonly id: string;
    /** `story.home.garden.species.<id>`, spelled here so the validators find it. */
    readonly nameKey: string;
    /** Species whose adjacent watered blooms may supply pollen (today: itself). */
    readonly pollenSpecies: readonly string[];
    /**
     * Every colour reachable in this species' table, in Ledger order. "A full
     * species set" means every one of them has bloomed once.
     */
    readonly colours: readonly FlowerColour[];
    /** The colours that pay tickets on their first bloom: the `222` slot, or none. */
    readonly hybrids: readonly FlowerColour[];
    /** Genotype → colour. Exactly 27 rows. */
    readonly table: Readonly<Record<string, FlowerColour>>;
    /**
     * Every furniture row that is this species, Wild row included. Two rows of
     * one species carry different seed stock, which is what lets a player
     * cross two shop flowers instead of breeding one genotype against itself.
     */
    readonly beds: Readonly<Record<string, FlowerBedRow>>;
    /** The row a bred, cloned or seed-bag seed is planted as. One of `beds`. */
    readonly seedRow: string;
    /** The reward row a full set unlocks (sold already carrying `222`). One of `beds`. */
    readonly wildRow: string;
    readonly firstSeed: FlowerFirstSeed;
    /**
     * The species' stage strips, once the art lands (the art order's 2D
     * spec, `docs/handoffs/2026-11-18-flower-art-order.md`): one `base` strip
     * (stem, leaves, outline, drawn as is) and one `petals` strip (white
     * petals, tinted with `FLOWER_COLOUR_TINT`), each five 32×32 frames in
     * `FLOWER_STRIP_FRAMES` order. Absent, every stage draws the bed's own
     * strip at `FLOWER_STAGE_DRAW`'s scale, which is every species today.
     */
    readonly stageStrip?: { readonly base: string; readonly petals: string };
    /** The camp's 3D model slot per stage (`model-registry.ts` ids). */
    readonly models: Readonly<Record<FlowerStage, string>>;
}

/** Frame order in a species' stage strips: frame `i` is this stage. */
export const FLOWER_STRIP_FRAMES: readonly FlowerStage[] = ['seed', 'sprout', 'bud', 'bloom', 'wilted'];

/**
 * The standard per-species model slots, `flower_<species>_<stage>` (the
 * shape `model-registry.ts`'s `flowerModelId` spells). The art order proposes
 * sharing the seed and sprout slots across species; when those models land,
 * a row names the shared slot here instead.
 */
function speciesModels(id: string): Record<FlowerStage, string> {
    return {
        seed: `flower_${id}_seed`,
        sprout: `flower_${id}_sprout`,
        bud: `flower_${id}_bud`,
        bloom: `flower_${id}_bloom`,
        wilted: `flower_${id}_wilted`,
    };
}

/** The furniture row → species mapping is doc 31 §2.1's, verbatim. */
export const FLOWER_SPECIES_ROWS = {
    daisy: {
        id: 'daisy',
        nameKey: 'story.home.garden.species.daisy',
        pollenSpecies: ['daisy'],
        colours: ['white', 'yellow', 'red', 'gold'],
        hybrids: ['gold'],
        table: DAISY_TABLE,
        beds: {
            flowers_town_1: { genes: '011', strip: 'Flowers_Town_1.Flip' },
            flowers_town_2: { genes: '101', strip: 'Flowers_Town_2.Flip' },
            flowers_daisy_wild: { genes: '222', strip: 'Flowers_Town_1.Flip' },
        },
        seedRow: 'flowers_town_1',
        wildRow: 'flowers_daisy_wild',
        firstSeed: { kind: 'shop' },
        models: speciesModels('daisy'),
    },
    tulip: {
        id: 'tulip',
        nameKey: 'story.home.garden.species.tulip',
        pollenSpecies: ['tulip'],
        colours: ['white', 'yellow', 'red', 'purple'],
        hybrids: ['purple'],
        table: TULIP_TABLE,
        beds: {
            // The one single-row shop species: `111` throws the whole set alone.
            flowers_town_3: { genes: '111', strip: 'Flowers_Town_3.Flip' },
            flowers_tulip_wild: { genes: '222', strip: 'Flowers_Town_3.Flip' },
        },
        seedRow: 'flowers_town_3',
        wildRow: 'flowers_tulip_wild',
        firstSeed: { kind: 'shop' },
        models: speciesModels('tulip'),
    },
    pansy: {
        id: 'pansy',
        nameKey: 'story.home.garden.species.pansy',
        pollenSpecies: ['pansy'],
        colours: ['white', 'yellow', 'red', 'blue'],
        hybrids: ['blue'],
        table: PANSY_TABLE,
        beds: {
            flowers_town_4: { genes: '011', strip: 'Flowers_Town_4.Flip' },
            flowers_town_5: { genes: '101', strip: 'Flowers_Town_5.Flip' },
            flowers_pansy_wild: { genes: '222', strip: 'Flowers_Town_4.Flip' },
        },
        seedRow: 'flowers_town_4',
        wildRow: 'flowers_pansy_wild',
        firstSeed: { kind: 'shop' },
        models: speciesModels('pansy'),
    },
    hibiscus: {
        id: 'hibiscus',
        nameKey: 'story.home.garden.species.hibiscus',
        pollenSpecies: ['hibiscus'],
        colours: ['white', 'red', 'orange'],
        hybrids: [],
        table: HIBISCUS_TABLE,
        beds: {
            flowers_tropical_1: { genes: '101', strip: 'Flowers_Tropical_1.Flip' },
            flowers_tropical_3: { genes: '011', strip: 'Flowers_Tropical_3.Flip' },
            flowers_hibiscus_wild: { genes: '222', strip: 'Flowers_Tropical_1.Flip' },
        },
        seedRow: 'flowers_tropical_1',
        wildRow: 'flowers_hibiscus_wild',
        firstSeed: { kind: 'shop' },
        models: speciesModels('hibiscus'),
    },
    lily: {
        id: 'lily',
        nameKey: 'story.home.garden.species.lily',
        pollenSpecies: ['lily'],
        colours: ['white', 'yellow', 'red', 'black'],
        hybrids: ['black'],
        table: LILY_TABLE,
        beds: {
            flowers_tropical_2: { genes: '011', strip: 'Flowers_Tropical_2.Flip' },
            flowers_tropical_4: { genes: '101', strip: 'Flowers_Tropical_4.Flip' },
            flowers_tropical_5: { genes: '111', strip: 'Flowers_Tropical_5.Flip' },
            flowers_lily_wild: { genes: '222', strip: 'Flowers_Tropical_2.Flip' },
        },
        seedRow: 'flowers_tropical_2',
        wildRow: 'flowers_lily_wild',
        firstSeed: { kind: 'shop' },
        models: speciesModels('lily'),
    },
} satisfies Readonly<Record<string, FlowerSpeciesRow>>;
