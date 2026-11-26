import type { FurnitureFamily, RoomSetFamily } from './furniture-family';

/**
 * The furniture material palette and its family rule, as approved by the
 * owner on 2026-11-24 (#4820 parts 2 and 3:
 * `docs/art/furniture-sets-2026-11/README.md`, "Part 2: the palette" and
 * "The family rule"). It is the one contract that the run-time remap, the
 * art order and the set tickets read, so a color is named here once and
 * never typed again as a hex somewhere else.
 *
 * Nine materials (three woods, four fabrics, one metal, one stone) and three
 * finishes that the catalog already agrees on (cast iron, enamel, fired
 * clay). Every hex is a real cluster from the material audit's albedo pass,
 * a color a shipped model already has. The Lab beside it is that hex in
 * CIELAB (D65), to one decimal; `furniture-palette.config.spec.ts` derives it
 * from the hex and fails when the two disagree, so a hex edit has to carry
 * its Lab with it.
 *
 * Pure data, free of three.js: a loader turns an entry into a material, and
 * this file never does.
 */

/**
 * What an entry is for, after the family rule's numbered parts: a wood part
 * takes a wood (rule 1), cloth a fabric (rule 2), a fitting or cast iron a
 * metal (rule 3), masonry, porcelain, enamel and pots a stone (rule 4).
 */
export type FurnitureMaterialKind = 'wood' | 'fabric' | 'metal' | 'stone';

export interface FurniturePaletteEntry {
    /** The name the proposal, the boards and the art order use. */
    readonly name: string;
    readonly kind: FurnitureMaterialKind;
    /**
     * True for the three finishes (Kettle Black, Enamel White, Terracotta).
     * They are not a choice of material: they are kept where the catalog
     * already has them, and a remap moves a stray shade onto them.
     */
    readonly finish: boolean;
    /** sRGB, `#rrggbb`, lower case. */
    readonly hex: string;
    /** The hex in CIELAB (D65), each value to one decimal. */
    readonly lab: { readonly L: number; readonly a: number; readonly b: number };
    /** The audited model the color was sampled from, and its share of that model. */
    readonly sampledFrom: { readonly model: string; readonly share: number };
}

/** Every entry, keyed by id, in the proposal's order: the nine materials, then the three finishes. */
export const FURNITURE_PALETTE = {
    honeyPine: {
        name: 'Honey Pine', kind: 'wood', finish: false, hex: '#d49d66',
        lab: { L: 68.8, a: 14.1, b: 36.6 }, sampledFrom: { model: 'potters_wheel', share: 0.2 },
    },
    orchardOak: {
        name: 'Orchard Oak', kind: 'wood', finish: false, hex: '#a56240',
        lab: { L: 48.4, a: 23.8, b: 30.7 }, sampledFrom: { model: 'plank_shelf', share: 0.52 },
    },
    hearthWalnut: {
        name: 'Hearth Walnut', kind: 'wood', finish: false, hex: '#513126',
        lab: { L: 24, a: 13.1, b: 13.1 }, sampledFrom: { model: 'piano_upright', share: 0.42 },
    },
    villageLinen: {
        name: 'Village Linen', kind: 'fabric', finish: false, hex: '#f4e3d0',
        lab: { L: 91.1, a: 2.7, b: 11.4 }, sampledFrom: { model: 'cottage_mushroom_stool', share: 0.23 },
    },
    berryRed: {
        name: 'Berry Red', kind: 'fabric', finish: false, hex: '#972627',
        lab: { L: 34.2, a: 46.5, b: 27.9 }, sampledFrom: { model: 'sofa_cozy', share: 0.17 },
    },
    meadowGreen: {
        name: 'Meadow Green', kind: 'fabric', finish: false, hex: '#3f6548',
        lab: { L: 39.3, a: -20.4, b: 12.3 }, sampledFrom: { model: 'tent_treecko', share: 0.59 },
    },
    lakeBlue: {
        name: 'Lake Blue', kind: 'fabric', finish: false, hex: '#457bbc',
        lab: { L: 50.8, a: 2.6, b: -39.5 }, sampledFrom: { model: 'bed_double', share: 0.36 },
    },
    lanternBrass: {
        name: 'Lantern Brass', kind: 'metal', finish: false, hex: '#ebb061',
        lab: { L: 75.8, a: 13.1, b: 48.2 }, sampledFrom: { model: 'music_harp', share: 0.26 },
    },
    riverStone: {
        name: 'River Stone', kind: 'stone', finish: false, hex: '#857d77',
        lab: { L: 52.9, a: 1.9, b: 4.4 }, sampledFrom: { model: 'wonder_tile_plinth', share: 0.44 },
    },
    /** Cast iron: stoves, cauldrons, pots and tools (rule 3). */
    kettleBlack: {
        name: 'Kettle Black', kind: 'metal', finish: true, hex: '#2c2829',
        lab: { L: 16.6, a: 2.1, b: 0 }, sampledFrom: { model: 'stove', share: 0.78 },
    },
    /** Enamel and porcelain (rule 4). */
    enamelWhite: {
        name: 'Enamel White', kind: 'stone', finish: true, hex: '#f0eeec',
        lab: { L: 94.2, a: 0.3, b: 1.2 }, sampledFrom: { model: 'bathtub', share: 0.2 },
    },
    /** Fired clay: the pots (rule 4), which the audit's class rules read as wood. */
    terracotta: {
        name: 'Terracotta', kind: 'stone', finish: true, hex: '#ba6137',
        lab: { L: 51, a: 32.5, b: 39.4 }, sampledFrom: { model: 'clay_planter', share: 0.29 },
    },
} as const satisfies Readonly<Record<string, FurniturePaletteEntry>>;

export type FurniturePaletteId = keyof typeof FURNITURE_PALETTE;

/** The ids, in the palette's order. */
export const FURNITURE_PALETTE_IDS = Object.keys(FURNITURE_PALETTE) as FurniturePaletteId[];

/**
 * One family's rule: for each kind of part, the palette entries it may take.
 * An empty list means the family has no such part to match (a family with no
 * timber, the cloth of a likeness). Where a list has two, a part takes the
 * nearer one (the proposal's fate table names the target per model).
 */
export interface FurnitureFamilyMaterials {
    readonly wood: readonly FurniturePaletteId[];
    readonly fabric: readonly FurniturePaletteId[];
    readonly metal: readonly FurniturePaletteId[];
    readonly stone: readonly FurniturePaletteId[];
}

const ANY_FABRIC = ['villageLinen', 'berryRed', 'meadowGreen', 'lakeBlue'] as const satisfies readonly FurniturePaletteId[];
/** Rule 3: every fitting is Lantern Brass, cast iron Kettle Black. */
const METAL = ['lanternBrass', 'kettleBlack'] as const satisfies readonly FurniturePaletteId[];
/** Rule 4: masonry River Stone, porcelain and enamel Enamel White, pots Terracotta. */
const STONE = ['riverStone', 'enamelWhite', 'terracotta'] as const satisfies readonly FurniturePaletteId[];

/**
 * The general rule for a family: its own woods, and rules 2 to 4 for every
 * other part. The proposal's family table names the woods; where its note
 * narrows a fabric or a stone, the family says so below.
 */
const woods = (...wood: FurniturePaletteId[]): FurnitureFamilyMaterials => ({
    wood, fabric: ANY_FABRIC, metal: METAL, stone: STONE,
});

/**
 * Which palette materials each family may use (the proposal's family
 * table, then each approved set's own "Materials" line).
 *
 * Two things sit outside this table and are for its readers to apply:
 * - **Exempt colors are never remapped** (rule 5): a species likeness,
 *   food, living plants and flowers, crystals and glow, the Poké Ball's red
 *   and white, trophy grades, painted toys and plastics, and a dungeon
 *   treasure box's paint. Only such a piece's wood, metal and stone parts
 *   follow its family here.
 * - **A set wins** (rule 6): a piece in a set takes the set's materials,
 *   even where its own family would pick the other wood (`bed_double`, a
 *   basics row nearer Hearth Walnut, goes Orchard Oak in Snug Burrow). The
 *   five set families below are those sets' rules; an existing row a set
 *   takes in keeps its id and its family, and its set membership says which
 *   rule wins.
 */
export const FURNITURE_FAMILY_MATERIALS: Readonly<Record<FurnitureFamily, FurnitureFamilyMaterials>> = {
    // The piano and the pool table are walnut already; the rest take whichever is nearer.
    basics: woods('orchardOak', 'hearthWalnut'),
    // Outdoor timber; Orchard Oak for bark and cut logs.
    yard: woods('honeyPine', 'orchardOak'),
    // Honey Pine poles, plain canvas Village Linen; the species tents are exempt.
    tents: { ...woods('honeyPine'), fabric: ['villageLinen'] },
    // The recipes' own timber: Orchard Oak for the plank recipes, Honey Pine for woven and turned work.
    crafted: woods('orchardOak', 'honeyPine'),
    // Statues and plinths River Stone.
    guild: woods('orchardOak', 'honeyPine'),
    // No timber; Terracotta pots, the plants exempt.
    flowers: woods(),
    // No 3D models: the 2D rows (tiles, walls, carpets) follow the palette in the later 2D pass.
    'floor-wall': woods(),
    bath: { ...woods('honeyPine'), stone: ['enamelWhite', 'riverStone'] },
    // Driftwood stays bleached (exempt).
    beach: woods('honeyPine'),
    // Food and plants exempt.
    cafe: woods('honeyPine', 'orchardOak'),
    cottage: woods('honeyPine', 'orchardOak'),
    // River Stone bases; the crystal is exempt.
    crystal: { ...woods(), stone: ['riverStone'] },
    // A likeness: its cloth is the species it shows (exempt); only fittings and stands follow.
    doll: { ...woods(), fabric: [] },
    // Honey Pine only for the baskets; Lantern Brass instruments.
    explorer: woods('hearthWalnut', 'honeyPine'),
    // A painted piece moves to the wood under the paint.
    extra: woods('hearthWalnut', 'orchardOak'),
    // Painted toys exempt.
    festival: woods('honeyPine'),
    garden: woods('honeyPine', 'orchardOak'),
    kitchen: woods('orchardOak'),
    music: woods('hearthWalnut', 'orchardOak'),
    // The Poké Ball motif is exempt.
    pokeball: woods('orchardOak'),
    spooky: woods('hearthWalnut'),
    // Carved stone, no timber.
    statue: { ...woods(), stone: ['riverStone'] },
    tech: woods('hearthWalnut'),
    toys: woods('honeyPine'),
    // Trophy grades exempt.
    trophy: woods('hearthWalnut'),
    winter: woods('honeyPine'),
    // The approved sets: each set's "Materials" line (ROOM_SET_LOOK), plus the entries
    // its own table gives a piece beyond that line, named beside each. Nothing else.
    // Snug Burrow, a bedroom. + Berry Red (the book stack's spines), Terracotta (`plant_tall`'s pot).
    burrow: {
        wood: ['orchardOak'], fabric: ['villageLinen', 'lakeBlue', 'berryRed'],
        metal: ['lanternBrass'], stone: ['terracotta'],
    },
    // Hearthside Kitchen. + Village Linen (the dining table's cloth, the tea set's glaze).
    hearth: {
        wood: ['orchardOak', 'honeyPine'], fabric: ['meadowGreen', 'villageLinen'],
        metal: ['kettleBlack', 'lanternBrass'], stone: ['enamelWhite', 'riverStone'],
    },
    // Chartroom Study. + Honey Pine (the scroll basket), River Stone (the small fireplace's stones).
    chart: {
        wood: ['hearthWalnut', 'honeyPine'], fabric: ['berryRed', 'villageLinen'],
        metal: ['lanternBrass'], stone: ['riverStone'],
    },
    // Brookstone Washroom. + Kettle Black (the water heater's firebox), Village Linen (the towels, the mat's stripes).
    brook: {
        wood: ['honeyPine'], fabric: ['meadowGreen', 'villageLinen'],
        metal: ['lanternBrass', 'kettleBlack'], stone: ['riverStone', 'enamelWhite'],
    },
    // Emberglow Parlor. + Kettle Black (the fire tools).
    ember: {
        wood: ['hearthWalnut'], fabric: ['berryRed', 'villageLinen'],
        metal: ['lanternBrass', 'kettleBlack'], stone: ['riverStone'],
    },
};

/** Every palette entry a family may use, in palette order. */
export function furnitureFamilyPalette(family: FurnitureFamily): FurniturePaletteId[] {
    const rule = FURNITURE_FAMILY_MATERIALS[family];
    const allowed = new Set<FurniturePaletteId>([...rule.wood, ...rule.fabric, ...rule.metal, ...rule.stone]);
    return FURNITURE_PALETTE_IDS.filter(id => allowed.has(id));
}

/**
 * Each approved set's look: its "Materials" line in the proposal, in that
 * order, the colors that make the room read as one suite (the art order's
 * brief). Every one is in the set's family rule above, which adds the few
 * accents the set's own pieces carry beyond it.
 */
export const ROOM_SET_LOOK: Readonly<Record<RoomSetFamily, readonly FurniturePaletteId[]>> = {
    burrow: ['orchardOak', 'villageLinen', 'lakeBlue', 'lanternBrass'],
    hearth: ['orchardOak', 'honeyPine', 'kettleBlack', 'enamelWhite', 'riverStone', 'lanternBrass', 'meadowGreen'],
    chart: ['hearthWalnut', 'lanternBrass', 'berryRed', 'villageLinen'],
    brook: ['riverStone', 'enamelWhite', 'honeyPine', 'meadowGreen', 'lanternBrass'],
    ember: ['hearthWalnut', 'berryRed', 'riverStone', 'lanternBrass', 'villageLinen'],
};
