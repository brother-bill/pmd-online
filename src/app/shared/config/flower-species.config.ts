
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
    // The art order's two new colours (2026-11-18).
    pink: 0xf09ac0,
    green: 0x6fbf5a,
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
 * Rose: yellow alone leaves it white, and red shows pink, then red. Its
 * hybrid is the blue rose. Red at full strength with no yellow (`202`) is the
 * black rose, which breeds true, and two of those can give a gold one
 * (`specialCross`, owner 2026-12-22).
 */
const ROSE_TABLE: Record<string, FlowerColour> = {
    '000': 'white', '001': 'white',  '002': 'white',
    '010': 'white', '011': 'white',  '012': 'white',
    '020': 'white', '021': 'pink',   '022': 'pink',
    '100': 'white', '101': 'pink',   '102': 'pink',
    '110': 'white', '111': 'pink',   '112': 'pink',
    '120': 'white', '121': 'red',    '122': 'red',
    '200': 'white', '201': 'red',    '202': 'black',
    '210': 'white', '211': 'red',    '212': 'red',
    '220': 'white', '221': 'red',    '222': 'blue',
};

/** Sunflower: yellow-led, and red pigment reads orange on it. Its hybrid is red. */
const SUNFLOWER_TABLE: Record<string, FlowerColour> = {
    '000': 'white', '001': 'white',  '002': 'white',
    '010': 'white', '011': 'yellow', '012': 'yellow',
    '020': 'white', '021': 'yellow', '022': 'yellow',
    '100': 'white', '101': 'orange', '102': 'orange',
    '110': 'white', '111': 'orange', '112': 'orange',
    '120': 'white', '121': 'yellow', '122': 'yellow',
    '200': 'white', '201': 'orange', '202': 'orange',
    '210': 'white', '211': 'orange', '212': 'orange',
    '220': 'white', '221': 'orange', '222': 'red',
};

/**
 * Cosmos: yellow alone never colours it (its whole r = 0 row is white), so
 * both of its shop beds carry red. Its hybrid is black.
 */
const COSMOS_TABLE: Record<string, FlowerColour> = {
    '000': 'white', '001': 'white',  '002': 'white',
    '010': 'white', '011': 'white',  '012': 'white',
    '020': 'white', '021': 'white',  '022': 'white',
    '100': 'white', '101': 'red',    '102': 'red',
    '110': 'white', '111': 'pink',   '112': 'pink',
    '120': 'white', '121': 'pink',   '122': 'pink',
    '200': 'white', '201': 'red',    '202': 'red',
    '210': 'white', '211': 'red',    '212': 'red',
    '220': 'white', '221': 'red',    '222': 'black',
};

/**
 * Hyacinth: yellow pigment reads blue, and red reads pink until the yellow
 * locus is doubled. Its hybrid is purple.
 */
const HYACINTH_TABLE: Record<string, FlowerColour> = {
    '000': 'white', '001': 'white',  '002': 'white',
    '010': 'white', '011': 'blue',   '012': 'blue',
    '020': 'white', '021': 'blue',   '022': 'blue',
    '100': 'white', '101': 'pink',   '102': 'pink',
    '110': 'white', '111': 'pink',   '112': 'pink',
    '120': 'white', '121': 'blue',   '122': 'blue',
    '200': 'white', '201': 'pink',   '202': 'pink',
    '210': 'white', '211': 'pink',   '212': 'pink',
    '220': 'white', '221': 'blue',   '222': 'purple',
};

/** Mum: red-leaning like the daisy, yellow where red is absent. Its hybrid is green. */
const MUM_TABLE: Record<string, FlowerColour> = {
    '000': 'white', '001': 'white',  '002': 'white',
    '010': 'white', '011': 'yellow', '012': 'yellow',
    '020': 'white', '021': 'yellow', '022': 'yellow',
    '100': 'white', '101': 'red',    '102': 'red',
    '110': 'white', '111': 'red',    '112': 'red',
    '120': 'white', '121': 'yellow', '122': 'yellow',
    '200': 'white', '201': 'red',    '202': 'red',
    '210': 'white', '211': 'red',    '212': 'red',
    '220': 'white', '221': 'red',    '222': 'green',
};

/** Windflower: yellow pigment reads blue, red reads red. Its hybrid is purple. */
const WINDFLOWER_TABLE: Record<string, FlowerColour> = {
    '000': 'white', '001': 'white',  '002': 'white',
    '010': 'white', '011': 'blue',   '012': 'blue',
    '020': 'white', '021': 'blue',   '022': 'blue',
    '100': 'white', '101': 'red',    '102': 'red',
    '110': 'white', '111': 'red',    '112': 'red',
    '120': 'white', '121': 'blue',   '122': 'blue',
    '200': 'white', '201': 'red',    '202': 'red',
    '210': 'white', '211': 'red',    '212': 'red',
    '220': 'white', '221': 'red',    '222': 'purple',
};

/** Lavender: purple almost everywhere, pink where red outweighs yellow. Its hybrid is blue. */
const LAVENDER_TABLE: Record<string, FlowerColour> = {
    '000': 'white', '001': 'white',  '002': 'white',
    '010': 'white', '011': 'purple', '012': 'purple',
    '020': 'white', '021': 'purple', '022': 'purple',
    '100': 'white', '101': 'pink',   '102': 'pink',
    '110': 'white', '111': 'purple', '112': 'purple',
    '120': 'white', '121': 'purple', '122': 'purple',
    '200': 'white', '201': 'pink',   '202': 'pink',
    '210': 'white', '211': 'pink',   '212': 'pink',
    '220': 'white', '221': 'purple', '222': 'blue',
};

/** Bellflower: only cool colours, blue and purple. Its hybrid is gold. */
const BELLFLOWER_TABLE: Record<string, FlowerColour> = {
    '000': 'white', '001': 'white',  '002': 'white',
    '010': 'white', '011': 'blue',   '012': 'blue',
    '020': 'white', '021': 'blue',   '022': 'blue',
    '100': 'white', '101': 'purple', '102': 'purple',
    '110': 'white', '111': 'blue',   '112': 'blue',
    '120': 'white', '121': 'blue',   '122': 'blue',
    '200': 'white', '201': 'purple', '202': 'purple',
    '210': 'white', '211': 'purple', '212': 'purple',
    '220': 'white', '221': 'purple', '222': 'gold',
};

/** Orchid: pink, turning purple as red builds up. Its hybrid is black. */
const ORCHID_TABLE: Record<string, FlowerColour> = {
    '000': 'white', '001': 'white',  '002': 'white',
    '010': 'white', '011': 'white',  '012': 'white',
    '020': 'white', '021': 'pink',   '022': 'pink',
    '100': 'white', '101': 'pink',   '102': 'pink',
    '110': 'white', '111': 'pink',   '112': 'pink',
    '120': 'white', '121': 'purple', '122': 'purple',
    '200': 'white', '201': 'purple', '202': 'purple',
    '210': 'white', '211': 'purple', '212': 'purple',
    '220': 'white', '221': 'purple', '222': 'black',
};

/** Poppy: yellow pigment reads orange, doubled red reads red. Its hybrid is blue. */
const POPPY_TABLE: Record<string, FlowerColour> = {
    '000': 'white', '001': 'white',  '002': 'white',
    '010': 'white', '011': 'orange', '012': 'orange',
    '020': 'white', '021': 'orange', '022': 'orange',
    '100': 'white', '101': 'red',    '102': 'red',
    '110': 'white', '111': 'orange', '112': 'orange',
    '120': 'white', '121': 'orange', '122': 'orange',
    '200': 'white', '201': 'red',    '202': 'red',
    '210': 'white', '211': 'red',    '212': 'red',
    '220': 'white', '221': 'red',    '222': 'blue',
};

/** Lotus: yellow and pink. Its hybrid is gold. */
const LOTUS_TABLE: Record<string, FlowerColour> = {
    '000': 'white', '001': 'white',  '002': 'white',
    '010': 'white', '011': 'yellow', '012': 'yellow',
    '020': 'white', '021': 'yellow', '022': 'yellow',
    '100': 'white', '101': 'pink',   '102': 'pink',
    '110': 'white', '111': 'pink',   '112': 'pink',
    '120': 'white', '121': 'yellow', '122': 'yellow',
    '200': 'white', '201': 'pink',   '202': 'pink',
    '210': 'white', '211': 'pink',   '212': 'pink',
    '220': 'white', '221': 'pink',   '222': 'gold',
};

/**
 * Gracidea: pink nearly everywhere, red with doubled red and little yellow.
 * Like the hibiscus it has no hybrid; its special form is radiant
 * (doc 31 v2), which is a trait, not a colour.
 */
const GRACIDEA_TABLE: Record<string, FlowerColour> = {
    '000': 'white', '001': 'white',  '002': 'white',
    '010': 'white', '011': 'white',  '012': 'white',
    '020': 'white', '021': 'pink',   '022': 'pink',
    '100': 'white', '101': 'pink',   '102': 'pink',
    '110': 'white', '111': 'pink',   '112': 'pink',
    '120': 'white', '121': 'pink',   '122': 'pink',
    '200': 'white', '201': 'red',    '202': 'red',
    '210': 'white', '211': 'red',    '212': 'red',
    '220': 'white', '221': 'pink',   '222': 'pink',
};

/**
 * How a player gets the species' FIRST seed. Everything after the first is
 * bred, cloned, dug up or gifted.
 *
 *  - `shop`: its beds are on the Wares counter at the `decor` price band
 *    (`BALANCE.furniturePriceBand.decor`, set on the furniture rows).
 *  - `rotation`: its two stock beds take turns on the garden shelf
 *    (`flowerSeedShelf`), `BALANCE.gardenV2.seedBreedsPerDay` breeds a day.
 *  - `dungeon`: a seed in the haul of a dungeon whose theme is `theme`, a
 *    `ThemeTag` (`dungeon-registry.ts`; a string here, since importing that
 *    file would close an import cycle through `balance.config.ts`).
 *  - `fishing`: a seed on the line at the pond.
 *  - `resident`: a gift from a resident of `species` (`'grass'` = any
 *    Grass-type resident).
 *  - `story`: handed over in story act `act`.
 *
 * `shop` and `rotation` are wired (the owner, 2026-12-22: the nine breeds
 * nothing handed out rotate through the shop). The other kinds are what the
 * art order asked for
 * (`docs/art/orders/2026-11-18-flower-art-order.md`), and each names the
 * system that has to hand the seed out. Until it does, that species is only
 * reachable through a gift, a trade or the Dev tools.
 */
export type FlowerFirstSeed =
    | { readonly kind: 'shop' }
    | { readonly kind: 'rotation' }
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
     * Every colour this species can wear (its table's, and its
     * `specialCross` child), in Ledger order. "A full
     * species set" means every one of them has bloomed once.
     */
    readonly colours: readonly FlowerColour[];
    /**
     * The colours that pay tickets on their first bloom: the `222` slot and
     * the `specialCross` child, where the species has them.
     */
    readonly hybrids: readonly FlowerColour[];
    /**
     * A colour no genotype gives: two blooms whose genotype wears `parents`
     * have `BALANCE.gardenV2.specialCrossChance` of a `child`-coloured seed.
     * It is stored as `SPECIAL_MARK` after the parents' own three loci.
     */
    readonly specialCross?: { readonly parents: FlowerColour; readonly child: FlowerColour };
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
     * No longer offered (the Gracidea, owner 2026-12-22): its beds are
     * `retired` rows, the shops skip its Wild row, and the Ledger and the
     * wiki list it only for a save that has already grown one. The row stays,
     * so a bed or a seed bag somebody owns still grows and breeds.
     */
    readonly retired?: true;
    /**
     * The species' stage strips (the art order's 2D spec,
     * `docs/art/orders/2026-11-18-flower-art-order.md`, all seventeen live on
     * the CDN since 2026-11-18): one `base` strip (soil, stem, leaves,
     * outline, drawn as is) and one `petals` strip (white petals, tinted with
     * `FLOWER_COLOUR_TINT`), each five 32×32 frames in `FLOWER_STRIP_FRAMES`
     * order, feet on pixel row 28. Every row has them, and the 2D garden and
     * the editor palette draw them (`features/home/lib/flower-strip.ts`).
     * Until they load, a bed draws its own `baseTexture`.
     */
    readonly stageStrip?: { readonly base: string; readonly petals: string };
    /**
     * The camp's 3D model slot per stage (`model-registry.ts` ids, the art
     * order's §3): seed and sprout are two models every species shares, and
     * bud, bloom and wilted are the species' one bloom model, posed by code.
     */
    readonly models: Readonly<Record<FlowerStage, string>>;
    /**
     * Hours of server time from planting to bloom (#4607). Absent is
     * `BALANCE.gardenGrowth.growHours` (24), which every species takes
     * today; a row sets its own only when a longer bed is part of its data.
     */
    readonly growHours?: number;
}

/** Frame order in a species' stage strips: frame `i` is this stage. */
export const FLOWER_STRIP_FRAMES: readonly FlowerStage[] = ['seed', 'sprout', 'bud', 'bloom', 'wilted'];

/**
 * A species' model slots (art order §3, the shape `model-registry.ts`'s
 * `flowerModelId` spells): the shared `flower_seed` and `flower_sprout`,
 * and `flower_<species>_bloom` for the bud, the bloom and the wilt. The bud
 * is the bloom with its `head` node scaled down and the wilt the bloom with
 * its head tipped forward (the camp renderer poses both), so 17 species cost
 * 19 models, not 85.
 */
function speciesModels(id: string): Record<FlowerStage, string> {
    const bloom = `flower_${id}_bloom`;
    return { seed: 'flower_seed', sprout: 'flower_sprout', bud: bloom, bloom, wilted: bloom };
}

/** A species' two stage strips: `Flower_<Species>_Base.None` and `_Petals.None`. */
function stageStrip(id: string): { base: string; petals: string } {
    const name = id[0].toUpperCase() + id.slice(1);
    return { base: `Flower_${name}_Base.None`, petals: `Flower_${name}_Petals.None` };
}

/**
 * A new breed's three beds (art order §1): two stock beds and the Wild row,
 * `flowers_<species>_1`, `_2` and `_wild`. All three draw the species' own
 * base strip, so they differ only in the seed stock they carry. `_1` is the
 * species' seed row.
 */
function stripBeds(id: string, stock: readonly [string, string]): Record<string, FlowerBedRow> {
    const strip = stageStrip(id).base;
    return {
        [`flowers_${id}_1`]: { genes: stock[0], strip },
        [`flowers_${id}_2`]: { genes: stock[1], strip },
        [`flowers_${id}_wild`]: { genes: '222', strip },
    };
}

/**
 * The first five species' furniture rows are doc 31 §2.1's mapping, verbatim;
 * the twelve after them are the art order's.
 */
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
        stageStrip: stageStrip('daisy'),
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
        stageStrip: stageStrip('tulip'),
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
        stageStrip: stageStrip('pansy'),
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
        stageStrip: stageStrip('hibiscus'),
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
        stageStrip: stageStrip('lily'),
        models: speciesModels('lily'),
    },
    // ─── the twelve new breeds (art order §1, owner 2026-11-18) ───
    // Each table, colour list and seed stock is the art order's. Two stock
    // beds per species carry opposite heterozygotes (`011` and `101`); rose,
    // orchid and gracidea take `021` instead of `011`, which would bloom
    // white on them, and cosmos `111`, since its whole r = 0 row is white.
    // The "unusual" rule each one names in the art order (the sunflower's
    // shade, the lotus on water, …) is not a field yet: each is a garden
    // rule for the ticket that adds it.
    rose: {
        id: 'rose',
        nameKey: 'story.home.garden.species.rose',
        pollenSpecies: ['rose'],
        colours: ['white', 'pink', 'red', 'black', 'blue', 'gold'],
        hybrids: ['blue', 'gold'],
        specialCross: { parents: 'black', child: 'gold' },
        table: ROSE_TABLE,
        beds: stripBeds('rose', ['021', '101']),
        seedRow: 'flowers_rose_1',
        wildRow: 'flowers_rose_wild',
        firstSeed: { kind: 'shop' },
        stageStrip: stageStrip('rose'),
        models: speciesModels('rose'),
    },
    sunflower: {
        id: 'sunflower',
        nameKey: 'story.home.garden.species.sunflower',
        pollenSpecies: ['sunflower'],
        colours: ['white', 'yellow', 'orange', 'red'],
        hybrids: ['red'],
        table: SUNFLOWER_TABLE,
        beds: stripBeds('sunflower', ['011', '101']),
        seedRow: 'flowers_sunflower_1',
        wildRow: 'flowers_sunflower_wild',
        firstSeed: { kind: 'rotation' },
        stageStrip: stageStrip('sunflower'),
        models: speciesModels('sunflower'),
    },
    cosmos: {
        id: 'cosmos',
        nameKey: 'story.home.garden.species.cosmos',
        pollenSpecies: ['cosmos'],
        colours: ['white', 'pink', 'red', 'black'],
        hybrids: ['black'],
        table: COSMOS_TABLE,
        beds: stripBeds('cosmos', ['111', '101']),
        seedRow: 'flowers_cosmos_1',
        wildRow: 'flowers_cosmos_wild',
        firstSeed: { kind: 'rotation' },
        stageStrip: stageStrip('cosmos'),
        models: speciesModels('cosmos'),
    },
    hyacinth: {
        id: 'hyacinth',
        nameKey: 'story.home.garden.species.hyacinth',
        pollenSpecies: ['hyacinth'],
        colours: ['white', 'blue', 'pink', 'purple'],
        hybrids: ['purple'],
        table: HYACINTH_TABLE,
        beds: stripBeds('hyacinth', ['011', '101']),
        seedRow: 'flowers_hyacinth_1',
        wildRow: 'flowers_hyacinth_wild',
        firstSeed: { kind: 'rotation' },
        stageStrip: stageStrip('hyacinth'),
        models: speciesModels('hyacinth'),
    },
    mum: {
        id: 'mum',
        nameKey: 'story.home.garden.species.mum',
        pollenSpecies: ['mum'],
        colours: ['white', 'yellow', 'red', 'green'],
        hybrids: ['green'],
        table: MUM_TABLE,
        beds: stripBeds('mum', ['011', '101']),
        seedRow: 'flowers_mum_1',
        wildRow: 'flowers_mum_wild',
        firstSeed: { kind: 'rotation' },
        stageStrip: stageStrip('mum'),
        models: speciesModels('mum'),
    },
    windflower: {
        id: 'windflower',
        nameKey: 'story.home.garden.species.windflower',
        pollenSpecies: ['windflower'],
        colours: ['white', 'blue', 'red', 'purple'],
        hybrids: ['purple'],
        table: WINDFLOWER_TABLE,
        beds: stripBeds('windflower', ['011', '101']),
        seedRow: 'flowers_windflower_1',
        wildRow: 'flowers_windflower_wild',
        firstSeed: { kind: 'rotation' },
        stageStrip: stageStrip('windflower'),
        models: speciesModels('windflower'),
    },
    lavender: {
        id: 'lavender',
        nameKey: 'story.home.garden.species.lavender',
        pollenSpecies: ['lavender'],
        colours: ['white', 'pink', 'purple', 'blue'],
        hybrids: ['blue'],
        table: LAVENDER_TABLE,
        beds: stripBeds('lavender', ['011', '101']),
        seedRow: 'flowers_lavender_1',
        wildRow: 'flowers_lavender_wild',
        firstSeed: { kind: 'shop' },
        stageStrip: stageStrip('lavender'),
        models: speciesModels('lavender'),
    },
    bellflower: {
        id: 'bellflower',
        nameKey: 'story.home.garden.species.bellflower',
        pollenSpecies: ['bellflower'],
        colours: ['white', 'blue', 'purple', 'gold'],
        hybrids: ['gold'],
        table: BELLFLOWER_TABLE,
        beds: stripBeds('bellflower', ['011', '101']),
        seedRow: 'flowers_bellflower_1',
        wildRow: 'flowers_bellflower_wild',
        firstSeed: { kind: 'rotation' },
        stageStrip: stageStrip('bellflower'),
        models: speciesModels('bellflower'),
    },
    orchid: {
        id: 'orchid',
        nameKey: 'story.home.garden.species.orchid',
        pollenSpecies: ['orchid'],
        colours: ['white', 'pink', 'purple', 'black'],
        hybrids: ['black'],
        table: ORCHID_TABLE,
        beds: stripBeds('orchid', ['021', '101']),
        seedRow: 'flowers_orchid_1',
        wildRow: 'flowers_orchid_wild',
        firstSeed: { kind: 'rotation' },
        stageStrip: stageStrip('orchid'),
        models: speciesModels('orchid'),
    },
    poppy: {
        id: 'poppy',
        nameKey: 'story.home.garden.species.poppy',
        pollenSpecies: ['poppy'],
        colours: ['white', 'red', 'orange', 'blue'],
        hybrids: ['blue'],
        table: POPPY_TABLE,
        beds: stripBeds('poppy', ['011', '101']),
        seedRow: 'flowers_poppy_1',
        wildRow: 'flowers_poppy_wild',
        firstSeed: { kind: 'rotation' },
        stageStrip: stageStrip('poppy'),
        models: speciesModels('poppy'),
    },
    lotus: {
        id: 'lotus',
        nameKey: 'story.home.garden.species.lotus',
        pollenSpecies: ['lotus'],
        colours: ['white', 'yellow', 'pink', 'gold'],
        hybrids: ['gold'],
        table: LOTUS_TABLE,
        beds: stripBeds('lotus', ['011', '101']),
        seedRow: 'flowers_lotus_1',
        wildRow: 'flowers_lotus_wild',
        firstSeed: { kind: 'rotation' },
        stageStrip: stageStrip('lotus'),
        models: speciesModels('lotus'),
    },
    gracidea: {
        id: 'gracidea',
        nameKey: 'story.home.garden.species.gracidea',
        pollenSpecies: ['gracidea'],
        colours: ['white', 'pink', 'red'],
        hybrids: [],
        table: GRACIDEA_TABLE,
        beds: stripBeds('gracidea', ['021', '101']),
        seedRow: 'flowers_gracidea_1',
        wildRow: 'flowers_gracidea_wild',
        firstSeed: { kind: 'story', act: 3 },
        retired: true,
        stageStrip: stageStrip('gracidea'),
        models: speciesModels('gracidea'),
    },
} satisfies Readonly<Record<string, FlowerSpeciesRow>>;
