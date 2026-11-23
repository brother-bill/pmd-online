import type { SwatchDef } from './swatch-registry';

/**
 * How well a dungeon atlas's wall and floor read as a ROOM's wallpaper and
 * floor (#4727). Every one of the 104 atlases carries both sets, but not
 * every set makes a room: some walls are a cliff face or open water, some
 * floors a lava sea, and a shelf that offers them all hands the player a
 * catalogue of rooms nobody would want to stand in.
 *
 * - `best`: leads its shelf and the editor's list.
 * - `fine`: offered, after the `best` rows.
 * - `unsuited`: never offered — not on the Wares shelf, not in the editor.
 *
 * One explicit row per tileset in `DUNGEON_REGISTRY`, as `ZONE_ACCESS` has
 * one per zone, so a new atlas cannot slip onto a shelf unjudged:
 * `swatch-fit.config.spec.ts` fails until it has a row here. Every row is
 * `fine`/`fine` until the grading pass (T3, #4732) fills them in, so this
 * table changes nothing a player sees on its own.
 *
 * What a grade never does: delete a registry row. The café's
 * `paletteSwatch` and `restaurant-lobby.ts` read `swatch_<section>_<tileset>`
 * by id whatever its grade, a room saved with an unsuited ref keeps drawing
 * it (and resolving its effects), and an owned one still sells back at the
 * Wares counter. A grade only decides what is OFFERED.
 */
export type SwatchGrade = 'best' | 'fine' | 'unsuited';

/** One atlas's grades, per section. */
export interface SwatchFit {
    wall: SwatchGrade;
    floor: SwatchGrade;
}

/** Keyed by `DungeonDef.tileset` (the CDN atlas name). */
export type SwatchFitTable = Readonly<Record<string, Readonly<SwatchFit>>>;

/** Registry order; the comment is the dungeon whose name the theme takes. */
export const SWATCH_FIT: SwatchFitTable = {
    TinyWoods: { wall: 'fine', floor: 'fine' }, // Tiny Woods
    FrostyForest: { wall: 'fine', floor: 'fine' }, // Frosty Forest
    MtThunder: { wall: 'fine', floor: 'fine' }, // Mt. Thunder
    MtBlaze: { wall: 'fine', floor: 'fine' }, // Mt. Blaze
    WesternCave1: { wall: 'fine', floor: 'fine' }, // Western Cave
    BuriedRelic1: { wall: 'fine', floor: 'fine' }, // Buried Relic
    LightningField: { wall: 'fine', floor: 'fine' }, // Lightning Field
    DeepDarkCrater: { wall: 'fine', floor: 'fine' }, // Deep Dark Crater
    NorthwindField: { wall: 'fine', floor: 'fine' }, // Northwind Field
    SurroundedSea: { wall: 'fine', floor: 'fine' }, // Surrounded Sea
    MtFaraway2: { wall: 'fine', floor: 'fine' }, // Mt. Faraway
    PurityForest2: { wall: 'fine', floor: 'fine' }, // Purity Forest
    RockAegisCave: { wall: 'fine', floor: 'fine' }, // Aegis Cave: Rock
    IceAegisCave: { wall: 'fine', floor: 'fine' }, // Aegis Cave: Ice
    SteelAegisCave: { wall: 'fine', floor: 'fine' }, // Aegis Cave: Steel
    PitfallValley1: { wall: 'fine', floor: 'fine' }, // Pitfall Valley
    NorthernRange1: { wall: 'fine', floor: 'fine' }, // Northern Range
    StormySea1: { wall: 'fine', floor: 'fine' }, // Stormy Sea
    MagmaCavern2: { wall: 'fine', floor: 'fine' }, // Magma Cavern
    SkyTower: { wall: 'fine', floor: 'fine' }, // Sky Tower
    WishCave1: { wall: 'fine', floor: 'fine' }, // Wish Cave
    MeteorCave: { wall: 'fine', floor: 'fine' }, // Meteor Cave
    FoggyForest: { wall: 'fine', floor: 'fine' }, // Foggy Forest
    QuicksandCave: { wall: 'fine', floor: 'fine' }, // Quicksand Cave
    CrystalCrossing: { wall: 'fine', floor: 'fine' }, // Crystal Crossing
    TemporalTower: { wall: 'fine', floor: 'fine' }, // Temporal Tower
    SpacialRift1: { wall: 'fine', floor: 'fine' }, // Spacial Rift
    MagmaCavern3: { wall: 'fine', floor: 'fine' }, // Magma Cavern Pit
    ConcealedRuins: { wall: 'fine', floor: 'fine' }, // Concealed Ruins
    WorldAbyss2: { wall: 'fine', floor: 'fine' }, // World Abyss
    TheNightmare: { wall: 'fine', floor: 'fine' }, // The Nightmare
    MiracleSea: { wall: 'fine', floor: 'fine' }, // Miracle Sea
    WaterfallPond: { wall: 'fine', floor: 'fine' }, // Waterfall Pond
    DarkCrater: { wall: 'fine', floor: 'fine' }, // Dark Crater
    SkyPeakSummitPass: { wall: 'fine', floor: 'fine' }, // Sky Peak Summit
    HiddenLand: { wall: 'fine', floor: 'fine' }, // Hidden Land
    FinalMaze2: { wall: 'fine', floor: 'fine' }, // Final Maze
    MtSteel2: { wall: 'fine', floor: 'fine' }, // Mt. Steel Depths
    GreatCanyon: { wall: 'fine', floor: 'fine' }, // Great Canyon
    LushPrairie: { wall: 'fine', floor: 'fine' }, // Lush Prairie
    SkyPeak4thPass: { wall: 'fine', floor: 'fine' }, // Sky Peak Pass
    AmpPlains: { wall: 'fine', floor: 'fine' }, // Amp Plains
    WyvernHill: { wall: 'fine', floor: 'fine' }, // Wyvern Hill
    FarAmpPlains: { wall: 'fine', floor: 'fine' }, // Far Amp Plains
    NorthernDesert1: { wall: 'fine', floor: 'fine' }, // Northern Desert
    VastIceMountain: { wall: 'fine', floor: 'fine' }, // Vast Ice Mountain
    CraggyCoast: { wall: 'fine', floor: 'fine' }, // Craggy Coast
    MystifyingForest: { wall: 'fine', floor: 'fine' }, // Mystifying Forest
    DarknightRelic: { wall: 'fine', floor: 'fine' }, // Darknight Relic
    TreeshroudForest1: { wall: 'fine', floor: 'fine' }, // Treeshroud Forest
    DarkWasteland: { wall: 'fine', floor: 'fine' }, // Dark Wasteland
    SouthernCavern1: { wall: 'fine', floor: 'fine' }, // Southern Cavern
    CrystalCave1: { wall: 'fine', floor: 'fine' }, // Crystal Cave
    DeepSealedRuin: { wall: 'fine', floor: 'fine' }, // Deep Sealed Ruin
    SteamCave: { wall: 'fine', floor: 'fine' }, // Steam Cave
    ElectricMaze: { wall: 'fine', floor: 'fine' }, // Electric Maze
    JoyousTower: { wall: 'fine', floor: 'fine' }, // Joyous Tower
    GrassMaze: { wall: 'fine', floor: 'fine' }, // Grass Maze
    WaterMaze: { wall: 'fine', floor: 'fine' }, // Water Maze
    SkyPeak7thPass: { wall: 'fine', floor: 'fine' }, // Sky Peak 7th Pass
    SpacialCliffs: { wall: 'fine', floor: 'fine' }, // Spacial Cliffs
    SolarCave1: { wall: 'fine', floor: 'fine' }, // Solar Cave
    MoonlitCourtyard: { wall: 'fine', floor: 'fine' }, // Moonlit Courtyard
    PoisonMaze: { wall: 'fine', floor: 'fine' }, // Poison Maze
    SouthernJungle: { wall: 'fine', floor: 'fine' }, // Southern Jungle
    MysteryJungle1: { wall: 'fine', floor: 'fine' }, // Mystery Jungle
    ThunderwaveCave: { wall: 'fine', floor: 'fine' }, // Thunderwave Cave
    HiddenHighland: { wall: 'fine', floor: 'fine' }, // Hidden Highland
    TreeshroudForest2: { wall: 'fine', floor: 'fine' }, // Treeshroud Thicket
    MurkyCave: { wall: 'fine', floor: 'fine' }, // Murky Cave
    DarkHill1: { wall: 'fine', floor: 'fine' }, // Dark Hill
    BuriedRelic2: { wall: 'fine', floor: 'fine' }, // Buried Relic Vault
    MurkyForest: { wall: 'fine', floor: 'fine' }, // Murky Forest
    ChasmCave1: { wall: 'fine', floor: 'fine' }, // Chasm Cave
    ChasmCave2: { wall: 'fine', floor: 'fine' }, // Chasm Cave Depths
    RockMaze: { wall: 'fine', floor: 'fine' }, // Rock Maze
    DarkHill2: { wall: 'fine', floor: 'fine' }, // Dark Hill Summit
    NorthernRange2: { wall: 'fine', floor: 'fine' }, // Northern Range Peak
    MtSteel1: { wall: 'fine', floor: 'fine' }, // Mt. Steel
    DeepBoulderQuarry: { wall: 'fine', floor: 'fine' }, // Deep Boulder Quarry
    HowlingForest1: { wall: 'fine', floor: 'fine' }, // Howling Forest
    HowlingForest2: { wall: 'fine', floor: 'fine' }, // Howling Forest Depths
    BarrenValley: { wall: 'fine', floor: 'fine' }, // Barren Valley
    MtTravail: { wall: 'fine', floor: 'fine' }, // Mt. Travail
    MtHorn: { wall: 'fine', floor: 'fine' }, // Mt. Horn
    MysteryJungle2: { wall: 'fine', floor: 'fine' }, // Mystery Jungle Depths
    SealedRuin: { wall: 'fine', floor: 'fine' }, // Sealed Ruin
    SouthernCavern2: { wall: 'fine', floor: 'fine' }, // Southern Cavern Pit
    SnowPath: { wall: 'fine', floor: 'fine' }, // Snow Path
    DuskForest1: { wall: 'fine', floor: 'fine' }, // Dusk Forest
    AppleWoods: { wall: 'fine', floor: 'fine' }, // Apple Woods
    TinyMeadow: { wall: 'fine', floor: 'fine' }, // Tiny Meadow
    DeepDuskForest1: { wall: 'fine', floor: 'fine' }, // Deep Dusk Forest
    IceMaze: { wall: 'fine', floor: 'fine' }, // Ice Maze
    DesertRegion: { wall: 'fine', floor: 'fine' }, // Desert Region
    GoldenChamber: { wall: 'fine', floor: 'fine' }, // Golden Chamber
    DeepLimestoneCavern: { wall: 'fine', floor: 'fine' }, // Deep Limestone Cavern
    FutureTemporalTower: { wall: 'fine', floor: 'fine' }, // Future Temporal Tower
    RockPathTDS: { wall: 'fine', floor: 'fine' }, // Rock Path
    SidePath: { wall: 'fine', floor: 'fine' }, // Side Path
    ForestPath: { wall: 'fine', floor: 'fine' }, // Forest Path
    UproarForest: { wall: 'fine', floor: 'fine' }, // Uproar Forest
    CrystalCave2: { wall: 'fine', floor: 'fine' }, // Crystal Cave Depths
    SilentChasm: { wall: 'fine', floor: 'fine' }, // Silent Chasm
};

/** Shelf order: `best` before `fine` (an `unsuited` row is not listed). */
const GRADE_RANK: Record<SwatchGrade, number> = { best: 0, fine: 1, unsuited: 2 };

/**
 * A swatch's grade. An animated (sheet) swatch is always `fine`: it was
 * chosen as a fill in the first place, and its atlas pair is only the still
 * it shows until its strip is on the CDN, not the art being judged.
 *
 * An atlas with no row reads `fine`, so a gap never hides a theme a player
 * may already own; the spec is what keeps the table whole.
 */
export function swatchGrade(def: SwatchDef, fit: SwatchFitTable = SWATCH_FIT): SwatchGrade {
    if (def.art.kind === 'sheet') return 'fine';
    return fit[def.art.tileset]?.[def.section] ?? 'fine';
}

/** Whether a swatch is offered at all: on the shelf, in the editor. */
export function swatchOffered(def: SwatchDef, fit: SwatchFitTable = SWATCH_FIT): boolean {
    return swatchGrade(def, fit) !== 'unsuited';
}

/** The order the shelf and the editor list swatches in: grade, then id. */
export function compareSwatchFit(
    a: SwatchDef,
    b: SwatchDef,
    fit: SwatchFitTable = SWATCH_FIT,
): number {
    return (
        GRADE_RANK[swatchGrade(a, fit)] - GRADE_RANK[swatchGrade(b, fit)] ||
        a.id.localeCompare(b.id)
    );
}
