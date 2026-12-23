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
 *   A retired row (`SwatchDef.retired`, the two animated walls whose strip
 *   never reached the CDN) is refused the same way, by `swatchOffered`.
 *
 * One explicit row per tileset in `DUNGEON_REGISTRY`, as `ZONE_ACCESS` has
 * one per zone, so a new atlas cannot slip onto a shelf unjudged:
 * `swatch-fit.config.spec.ts` fails until it has a row here. The grades
 * are the grading pass's (T3, #4732): each tileset looked at in the woven
 * 3D room, never judged from its name, with one line of reason per
 * surface in `docs/art/home-surfaces/curation.md` and every kept swatch on
 * the sheets under `docs/art/home-surfaces/kept/`. Change a grade there
 * first, with the room in front of you.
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
    TinyWoods: { wall: 'unsuited', floor: 'fine' }, // Tiny Woods
    FrostyForest: { wall: 'unsuited', floor: 'fine' }, // Frosty Forest
    MtThunder: { wall: 'fine', floor: 'fine' }, // Mt. Thunder
    MtBlaze: { wall: 'fine', floor: 'fine' }, // Mt. Blaze
    WesternCave1: { wall: 'unsuited', floor: 'fine' }, // Western Cave
    BuriedRelic1: { wall: 'unsuited', floor: 'best' }, // Buried Relic
    LightningField: { wall: 'unsuited', floor: 'fine' }, // Lightning Field
    DeepDarkCrater: { wall: 'unsuited', floor: 'fine' }, // Deep Dark Crater
    NorthwindField: { wall: 'unsuited', floor: 'fine' }, // Northwind Field
    SurroundedSea: { wall: 'unsuited', floor: 'unsuited' }, // Surrounded Sea
    MtFaraway2: { wall: 'fine', floor: 'unsuited' }, // Mt. Faraway
    PurityForest2: { wall: 'unsuited', floor: 'fine' }, // Purity Forest
    RockAegisCave: { wall: 'best', floor: 'fine' }, // Aegis Cave: Rock
    IceAegisCave: { wall: 'best', floor: 'fine' }, // Aegis Cave: Ice
    SteelAegisCave: { wall: 'best', floor: 'fine' }, // Aegis Cave: Steel
    PitfallValley1: { wall: 'best', floor: 'fine' }, // Pitfall Valley
    NorthernRange1: { wall: 'fine', floor: 'fine' }, // Northern Range
    StormySea1: { wall: 'unsuited', floor: 'unsuited' }, // Stormy Sea
    MagmaCavern2: { wall: 'unsuited', floor: 'fine' }, // Magma Cavern
    SkyTower: { wall: 'unsuited', floor: 'unsuited' }, // Sky Tower
    WishCave1: { wall: 'best', floor: 'fine' }, // Wish Cave
    MeteorCave: { wall: 'fine', floor: 'fine' }, // Meteor Cave
    FoggyForest: { wall: 'unsuited', floor: 'fine' }, // Foggy Forest
    QuicksandCave: { wall: 'fine', floor: 'fine' }, // Quicksand Cave
    CrystalCrossing: { wall: 'fine', floor: 'best' }, // Crystal Crossing
    TemporalTower: { wall: 'best', floor: 'best' }, // Temporal Tower
    SpacialRift1: { wall: 'fine', floor: 'fine' }, // Spacial Rift
    MagmaCavern3: { wall: 'unsuited', floor: 'fine' }, // Magma Cavern Pit
    ConcealedRuins: { wall: 'unsuited', floor: 'fine' }, // Concealed Ruins
    WorldAbyss2: { wall: 'unsuited', floor: 'unsuited' }, // World Abyss
    TheNightmare: { wall: 'fine', floor: 'unsuited' }, // The Nightmare
    MiracleSea: { wall: 'fine', floor: 'unsuited' }, // Miracle Sea
    WaterfallPond: { wall: 'unsuited', floor: 'unsuited' }, // Waterfall Pond
    DarkCrater: { wall: 'unsuited', floor: 'fine' }, // Dark Crater
    SkyPeakSummitPass: { wall: 'best', floor: 'fine' }, // Sky Peak Summit
    HiddenLand: { wall: 'unsuited', floor: 'unsuited' }, // Hidden Land
    FinalMaze2: { wall: 'unsuited', floor: 'unsuited' }, // Final Maze
    MtSteel2: { wall: 'fine', floor: 'best' }, // Mt. Steel Depths
    GreatCanyon: { wall: 'fine', floor: 'fine' }, // Great Canyon
    LushPrairie: { wall: 'unsuited', floor: 'unsuited' }, // Lush Prairie
    SkyPeak4thPass: { wall: 'unsuited', floor: 'unsuited' }, // Sky Peak Pass
    AmpPlains: { wall: 'fine', floor: 'fine' }, // Amp Plains
    WyvernHill: { wall: 'fine', floor: 'unsuited' }, // Wyvern Hill
    FarAmpPlains: { wall: 'fine', floor: 'unsuited' }, // Far Amp Plains
    NorthernDesert1: { wall: 'fine', floor: 'fine' }, // Northern Desert
    VastIceMountain: { wall: 'fine', floor: 'fine' }, // Vast Ice Mountain
    CraggyCoast: { wall: 'fine', floor: 'fine' }, // Craggy Coast
    MystifyingForest: { wall: 'unsuited', floor: 'fine' }, // Mystifying Forest
    DarknightRelic: { wall: 'best', floor: 'fine' }, // Darknight Relic
    TreeshroudForest1: { wall: 'unsuited', floor: 'unsuited' }, // Treeshroud Forest
    DarkWasteland: { wall: 'fine', floor: 'fine' }, // Dark Wasteland
    SouthernCavern1: { wall: 'unsuited', floor: 'fine' }, // Southern Cavern
    CrystalCave1: { wall: 'fine', floor: 'fine' }, // Crystal Cave
    DeepSealedRuin: { wall: 'best', floor: 'fine' }, // Deep Sealed Ruin
    SteamCave: { wall: 'unsuited', floor: 'fine' }, // Steam Cave
    ElectricMaze: { wall: 'best', floor: 'best' }, // Electric Maze
    JoyousTower: { wall: 'best', floor: 'best' }, // Joyous Tower
    GrassMaze: { wall: 'unsuited', floor: 'unsuited' }, // Grass Maze
    WaterMaze: { wall: 'unsuited', floor: 'unsuited' }, // Water Maze
    SkyPeak7thPass: { wall: 'fine', floor: 'fine' }, // Sky Peak 7th Pass
    SpacialCliffs: { wall: 'fine', floor: 'fine' }, // Spacial Cliffs
    SolarCave1: { wall: 'unsuited', floor: 'best' }, // Solar Cave
    MoonlitCourtyard: { wall: 'unsuited', floor: 'unsuited' }, // Moonlit Courtyard
    PoisonMaze: { wall: 'unsuited', floor: 'unsuited' }, // Poison Maze
    SouthernJungle: { wall: 'unsuited', floor: 'unsuited' }, // Southern Jungle
    MysteryJungle1: { wall: 'unsuited', floor: 'fine' }, // Mystery Jungle
    ThunderwaveCave: { wall: 'fine', floor: 'fine' }, // Thunderwave Cave
    HiddenHighland: { wall: 'unsuited', floor: 'unsuited' }, // Hidden Highland
    TreeshroudForest2: { wall: 'unsuited', floor: 'fine' }, // Treeshroud Thicket
    MurkyCave: { wall: 'unsuited', floor: 'fine' }, // Murky Cave
    DarkHill1: { wall: 'fine', floor: 'fine' }, // Dark Hill
    BuriedRelic2: { wall: 'best', floor: 'best' }, // Buried Relic Vault
    MurkyForest: { wall: 'unsuited', floor: 'fine' }, // Murky Forest
    ChasmCave1: { wall: 'unsuited', floor: 'fine' }, // Chasm Cave
    ChasmCave2: { wall: 'unsuited', floor: 'fine' }, // Chasm Cave Depths
    RockMaze: { wall: 'fine', floor: 'fine' }, // Rock Maze
    DarkHill2: { wall: 'fine', floor: 'fine' }, // Dark Hill Summit
    NorthernRange2: { wall: 'fine', floor: 'fine' }, // Northern Range Peak
    MtSteel1: { wall: 'fine', floor: 'fine' }, // Mt. Steel
    DeepBoulderQuarry: { wall: 'fine', floor: 'fine' }, // Deep Boulder Quarry
    HowlingForest1: { wall: 'unsuited', floor: 'fine' }, // Howling Forest
    HowlingForest2: { wall: 'unsuited', floor: 'fine' }, // Howling Forest Depths
    BarrenValley: { wall: 'best', floor: 'fine' }, // Barren Valley
    MtTravail: { wall: 'fine', floor: 'fine' }, // Mt. Travail
    MtHorn: { wall: 'fine', floor: 'fine' }, // Mt. Horn
    MysteryJungle2: { wall: 'unsuited', floor: 'unsuited' }, // Mystery Jungle Depths
    SealedRuin: { wall: 'best', floor: 'fine' }, // Sealed Ruin
    SouthernCavern2: { wall: 'fine', floor: 'fine' }, // Southern Cavern Pit
    SnowPath: { wall: 'fine', floor: 'fine' }, // Snow Path
    DuskForest1: { wall: 'unsuited', floor: 'fine' }, // Dusk Forest
    AppleWoods: { wall: 'unsuited', floor: 'unsuited' }, // Apple Woods
    TinyMeadow: { wall: 'unsuited', floor: 'unsuited' }, // Tiny Meadow
    DeepDuskForest1: { wall: 'unsuited', floor: 'fine' }, // Deep Dusk Forest
    IceMaze: { wall: 'fine', floor: 'fine' }, // Ice Maze
    DesertRegion: { wall: 'fine', floor: 'fine' }, // Desert Region
    GoldenChamber: { wall: 'best', floor: 'fine' }, // Golden Chamber
    DeepLimestoneCavern: { wall: 'fine', floor: 'fine' }, // Deep Limestone Cavern
    FutureTemporalTower: { wall: 'best', floor: 'best' }, // Future Temporal Tower
    RockPathTDS: { wall: 'fine', floor: 'fine' }, // Rock Path
    SidePath: { wall: 'fine', floor: 'fine' }, // Side Path
    ForestPath: { wall: 'unsuited', floor: 'unsuited' }, // Forest Path
    UproarForest: { wall: 'unsuited', floor: 'fine' }, // Uproar Forest
    CrystalCave2: { wall: 'fine', floor: 'fine' }, // Crystal Cave Depths
    SilentChasm: { wall: 'best', floor: 'fine' }, // Silent Chasm
};

/** Shelf order: `best` before `fine` (an `unsuited` row is not listed). */
const GRADE_RANK: Record<SwatchGrade, number> = { best: 0, fine: 1, unsuited: 2 };

/**
 * A swatch's grade. A sheet-shaped row is always `fine`, whatever its
 * tileset's plain grade: an animated strip was chosen as a fill in the first
 * place, and a named still floor (`SwatchDef.stillTile`) was kept as an
 * option by the owner (2026-12-21, #7148 item 5), which is the only way to
 * lay Miracle Sea's and Waterfall Pond's floors.
 *
 * An atlas with no row reads `fine`, so a gap never hides a theme a player
 * may already own; the spec is what keeps the table whole.
 */
export function swatchGrade(def: SwatchDef, fit: SwatchFitTable = SWATCH_FIT): SwatchGrade {
    if (def.art.kind === 'sheet') return 'fine';
    return fit[def.art.tileset]?.[def.section] ?? 'fine';
}

/**
 * Whether a swatch is offered at all: on the shelf, in the editor. A retired
 * row (`SwatchDef.retired`) never is, whatever its grade.
 */
export function swatchOffered(def: SwatchDef, fit: SwatchFitTable = SWATCH_FIT): boolean {
    return !def.retired && swatchGrade(def, fit) !== 'unsuited';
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
