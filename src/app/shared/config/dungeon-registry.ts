/**
 * The 104-dungeon main quest registry (design doc 02).
 *
 * This file is the authoritative source for the linear unlock chain: one
 * entry per dungeon, strict National Dex boss order, each boss hand-mapped
 * to a thematic tileset (canon PMD boss locations honored where they exist).
 *
 * Its only runtime import is the shared balance table, so the node content
 * scripts (`scripts/generate-spawn-tables.ts`,
 * `scripts/validate-dungeon-registry.ts`) can still import it directly via
 * `node --experimental-strip-types`.
 */

import { BALANCE } from './balance.config';
import { MAX_LEVEL } from '../types/pokemon';

/** Theme tags drive spawn-table generation (doc 02 §5 rule 1). */
export type ThemeTag =
    | 'forest'
    | 'meadow'
    | 'jungle'
    | 'grass'
    | 'ice'
    | 'electric'
    | 'fire'
    | 'water'
    | 'cave'
    | 'rock'
    | 'crystal'
    | 'mountain'
    | 'desert'
    | 'steel'
    | 'ruin'
    | 'sky'
    | 'spooky'
    | 'space'
    | 'poison';

export interface SpawnEntry {
    species: string;
    /** Relative weight within the dungeon's pool. */
    weight: number;
    /**
     * Unified dungeon format (doc 16): EoS-authentic explicit spawn level.
     * Absent → the per-floor formula level (enemyLevelForFloor). Lets faithful
     * EoS dungeon bands coexist with procedural, formula-levelled pools.
     */
    level?: number;
    /**
     * Inclusive floor range [min, max] this entry spawns on (EoS per-floor
     * bands). Absent → the whole dungeon. Procedural entries stay floorless.
     */
    floors?: readonly [number, number];
}

/**
 * Scripted gimmick for stat-weak bosses (doc 03 §1): flee-and-chase warps
 * the boss across the arena at HP thresholds; add-waves calls dungeon mobs
 * as reinforcements at the same thresholds. Swarms use `count` instead.
 */
export type BossScript = 'flee-and-chase' | 'add-waves';

export interface BossDef {
    species: string;
    dexNo: number;
    /** Number of copies for swarm fights (Bidoof ×2, Meltan ×4). */
    count?: number;
    script?: BossScript;
}

/** Floor weather candidates (doc 02 §2). Matches the store's WeatherType. */
export type DungeonWeather =
    | 'sunny'
    | 'rain'
    | 'sandstorm'
    | 'hail'
    | 'snow'
    | 'cloudy'
    | 'fog';

/**
 * How much of the floor you can see (doc 30 §1.3 "darkness / visibility
 * radius"). EoS's own three levels, named rather than numbered:
 *
 *  - `none` — everything is drawn, which is what every floor did before the
 *    feature existed and what every floor still does today.
 *  - `dim`  — a wider hall radius; the floor reads as gloomy, not blind.
 *  - `dark` — EoS's canon 2 tiles in a hall; a room you stand IN is lit whole.
 */
export type DarknessLevel = 'none' | 'dim' | 'dark';

/** A floor range that darkens, inclusive on both ends (1-based floors). */
export interface DarknessBand {
    readonly floors: readonly [number, number];
    readonly level: DarknessLevel;
}

/**
 * A dungeon's darkness: one level for the whole dungeon, or per-floor bands
 * (EoS darkens the DEEP end of a dungeon, not its entrance).
 */
export type DungeonDarkness = DarknessLevel | readonly DarknessBand[];

export interface DungeonDef {
    /** kebab-case slug, stable id for saves/missions. */
    id: string;
    /** 1..104, unlock order. */
    index: number;
    displayName: string;
    /** One of the CDN tileset names (tilesets/<name>/dungeon-atlas.*). */
    tileset: string;
    /** Regular floors before the boss floor — see floorsForDungeon. */
    floors: number;
    boss: BossDef;
    /** Spawn generation inputs; the generated table is keyed by `id`. */
    themeTags: ThemeTag[];
    /** Hand-tuned weather override; omitted → derived from themeTags. */
    weatherPool?: DungeonWeather[];
    /**
     * Visibility radius on this dungeon's floors (doc 30 §1.3). **Absent on
     * every one of the 104 rows on purpose** — doc 30 §5 parks darkness with
     * the owner, so the mechanic ships built and switched OFF, and turning a
     * dungeon on is a one-line edit here in review.
     * `docs/handoffs/2026-09-21-darkness-floors.md` proposes which rows.
     */
    darkness?: DungeonDarkness;
}

// ─── Floor count (doc 02 §3) ───

/** Every dungeon opens with at least this many regular floors. */
export const MIN_DUNGEON_FLOORS = 5;
/** Ceiling on regular floors — reached at dungeon 96. */
export const MAX_DUNGEON_FLOORS = 100;
/** Dungeons per step, and floors added per step. */
export const FLOORS_STEP_EVERY = 5;

/**
 * Regular floors before the boss floor, by unlock index.
 *
 * A flat 5 everywhere meant the 104th dungeon was the same length as the
 * first. Expeditions now grow one floor per dungeon on average, applied in
 * blocks of five so a run's length is a property of its whole tier rather
 * than changing under you every single unlock:
 *
 *   D1–5 → 5    D6–10 → 10    D11–15 → 15    …    D96+ → 100 (cap)
 *
 * The cap matters: uncapped, this reaches 105 floors, and the last block
 * would be longer than the Pit's boss interval for no design reason.
 */
export function floorsForDungeon(index: number): number {
    const step = Math.floor((Math.max(1, index) - 1) / FLOORS_STEP_EVERY);
    return Math.min(MAX_DUNGEON_FLOORS, MIN_DUNGEON_FLOORS + FLOORS_STEP_EVERY * step);
}

// ─── Level scaling (doc 02 §3) ───

/** Dungeon level: one linear ramp across the whole quest. */
export function dungeonLevel(index: number): number {
    return Math.min(MAX_LEVEL, 3 + Math.round((index - 1) * BALANCE.dungeonLevelSlope));
}

/**
 * Enemy level on a given regular floor (1-based): the floors span
 * DL..DL+`dungeonFloorLevelSpan` spread evenly across however many floors the
 * dungeon has, ramping into the boss.
 *
 * 2026-07-15 rebalance: was DL−2..DL+2 — with walking regen restored,
 * under-DL mobs were free XP while the boss stayed on-curve. The floors
 * now climb toward the boss instead of orbiting two levels under it.
 *
 * 2026-08-01: `floors` arrives with the scaled floor counts. This used to
 * be a bare `dl + (floor - 1)`, which is identical for a 5-floor dungeon
 * but would have put floor 100 at DL+99 — an 80-floor dungeon would have
 * ended 90 levels above its own boss. The ramp is proportional now, so the
 * band is the same shape at every length.
 *
 * `span` is how many levels the ramp climbs from first floor to last. It is
 * the main quest's `dungeonFloorLevelSpan` unless a mode has its own (the
 * weekly raid's `raidLevelSpan`) — one ramp, not a copy per mode.
 */
export function enemyLevelForFloor(
    dl: number,
    floor: number,
    floors: number = MIN_DUNGEON_FLOORS,
    span: number = BALANCE.dungeonFloorLevelSpan,
): number {
    const lastFloor = Math.max(1, floors);
    const progress = lastFloor > 1 ? (Math.max(1, floor) - 1) / (lastFloor - 1) : 0;
    return Math.max(1, Math.min(MAX_LEVEL, dl + Math.floor(progress * span)));
}

export function bossLevel(dl: number): number {
    return Math.min(MAX_LEVEL, dl + BALANCE.dungeonBossLevelOffset);
}

/**
 * How far a hand/EoS-authored spawn level may sit either side of its floor's
 * level (doc 02 §3's "DL−2..DL+2 across floors" band).
 */
export const SPAWN_LEVEL_VARIANCE = 2;

/**
 * Fit an explicit `SpawnEntry.level` to the dungeon it actually lives in.
 *
 * The EoS import (scripts/generate-spawn-tables.ts) copies the original
 * games' ABSOLUTE levels whenever a dungeon name matches. But this game's
 * order is the 104-dungeon dex-order map, which has no relationship to EoS
 * progression — Surrounded Sea is a late-game dungeon there and our 10th
 * dungeon here. That shipped a level-43 Starmie into a DL-12 floor whose own
 * boss is level 17, and 10 other dungeons had the same overshoot.
 *
 * So an explicit level is a RELATIVE hint ("this species is the tough one
 * here"), never an absolute: it's clamped to ±SPAWN_LEVEL_VARIANCE around the
 * floor's level and can never reach the dungeon's own boss.
 */
export function clampSpawnLevel(
    explicit: number,
    dl: number,
    floor: number,
    floors: number = MIN_DUNGEON_FLOORS,
): number {
    const floorLevel = enemyLevelForFloor(dl, floor, floors);
    const lo = Math.max(1, floorLevel - SPAWN_LEVEL_VARIANCE);
    // Never at or above the boss — it's meant to be the wall at the end
    const hi = Math.max(lo, Math.min(bossLevel(dl) - 1, floorLevel + SPAWN_LEVEL_VARIANCE));
    return Math.max(lo, Math.min(hi, Math.round(explicit)));
}

export function recommendedLevel(index: number): number {
    return dungeonLevel(index);
}

/** Cosmetic display band on the dungeon map (doc 02 §3, rank names per doc 04). */
export function rankBand(index: number): string {
    if (index <= 10) return 'Normal';
    if (index <= 25) return 'Bronze';
    if (index <= 40) return 'Silver';
    if (index <= 55) return 'Gold';
    if (index <= 70) return 'Diamond';
    if (index <= 85) return 'Super';
    if (index <= 95) return 'Ultra';
    return 'Master';
}

// ─── Weather (doc 02 §2) ───

/** Theme → candidate floor weather; themes absent here stay clear-skied. */
const THEME_WEATHER: Partial<Record<ThemeTag, DungeonWeather[]>> = {
    desert: ['sandstorm', 'sunny'],
    fire: ['sunny'],
    // Snow joined the union with doc 17: it chips like hail (Ice immune),
    // and an icy dungeon is the one place both belong.
    ice: ['hail', 'snow'],
    water: ['rain', 'fog'],
    sky: ['rain', 'sunny', 'cloudy'],
    spooky: ['fog', 'cloudy'],
    jungle: ['rain'],
    mountain: ['fog', 'cloudy'],
    space: ['fog'],
};

/** Floor weather candidates: explicit pool if set, else derived from themes. */
export function weatherPoolFor(dungeon: DungeonDef): DungeonWeather[] {
    if (dungeon.weatherPool) return dungeon.weatherPool;
    const pool: DungeonWeather[] = [];
    for (const tag of dungeon.themeTags) {
        for (const weather of THEME_WEATHER[tag] ?? []) {
            if (!pool.includes(weather)) pool.push(weather);
        }
    }
    return pool;
}

// ─── Darkness (doc 30 §1.3) ───

/**
 * This floor's visibility level. `none` unless the dungeon declares
 * otherwise, which today is every dungeon — see `DungeonDef.darkness`.
 *
 * Bands are matched in order and the FIRST hit wins, so an overlapping pair
 * is a readable override ("dark from 20 down, except 25–27") rather than an
 * error nobody notices. A floor outside every band is lit.
 */
export function darknessForFloor(
    dungeon: Pick<DungeonDef, 'darkness'> | null | undefined,
    floor: number,
): DarknessLevel {
    const darkness = dungeon?.darkness;
    if (!darkness) return 'none';
    if (typeof darkness === 'string') return darkness;
    for (const band of darkness) {
        if (floor >= band.floors[0] && floor <= band.floors[1]) return band.level;
    }
    return 'none';
}

/**
 * Wrap a registry row to darken it — the one-line edit the handoff list
 * proposes, e.g.
 *
 * ```ts
 * darkened(def(70, 'Murky Cave', …), [{ floors: [48, 70], level: 'dark' }]),
 * ```
 *
 * Exists because `def()` is positional and already takes eight arguments: a
 * ninth would be the kind of parameter people pass in the wrong slot, and a
 * spread at the call site (`{ ...def(…), darkness }`) reads like a patch
 * rather than like a property of the dungeon.
 */
export function darkened(dungeon: DungeonDef, darkness: DungeonDarkness): DungeonDef {
    return { ...dungeon, darkness };
}

// ─── Lookup helpers ───

export function getDungeonByIndex(index: number): DungeonDef | undefined {
    return DUNGEON_REGISTRY[index - 1];
}

export function getDungeonById(id: string): DungeonDef | undefined {
    return DUNGEON_REGISTRY.find(d => d.id === id);
}

function def(
    index: number,
    displayName: string,
    tileset: string,
    species: string,
    dexNo: number,
    themeTags: ThemeTag[],
    count?: number,
    script?: BossScript,
): DungeonDef {
    const boss: BossDef = { species, dexNo };
    if (count) boss.count = count;
    if (script) boss.script = script;
    return {
        id: displayName
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, ''),
        index,
        displayName,
        tileset,
        floors: floorsForDungeon(index),
        boss,
        themeTags,
    };
}

/** Doc 02 §4 — the full boss ↔ dungeon mapping, strict National Dex order. */
export const DUNGEON_REGISTRY: readonly DungeonDef[] = [
    def(1, 'Tiny Woods', 'TinyWoods', 'Bidoof', 399, ['forest'], 2),
    def(2, 'Frosty Forest', 'FrostyForest', 'Articuno', 144, ['ice', 'forest']),
    def(3, 'Mt. Thunder', 'MtThunder', 'Zapdos', 145, ['electric', 'mountain']),
    def(4, 'Mt. Blaze', 'MtBlaze', 'Moltres', 146, ['fire', 'mountain']),
    def(5, 'Western Cave', 'WesternCave1', 'Mewtwo', 150, ['cave']),
    def(6, 'Buried Relic', 'BuriedRelic1', 'Mew', 151, ['ruin']),
    def(7, 'Lightning Field', 'LightningField', 'Raikou', 243, ['electric', 'meadow']),
    def(8, 'Deep Dark Crater', 'DeepDarkCrater', 'Entei', 244, ['fire', 'cave']),
    def(9, 'Northwind Field', 'NorthwindField', 'Suicune', 245, ['water', 'meadow']),
    def(10, 'Surrounded Sea', 'SurroundedSea', 'Lugia', 249, ['water']),
    def(11, 'Mt. Faraway', 'MtFaraway2', 'Ho-Oh', 250, ['ice', 'mountain']),
    def(12, 'Purity Forest', 'PurityForest2', 'Celebi', 251, ['forest']),
    def(13, 'Aegis Cave — Rock', 'RockAegisCave', 'Regirock', 377, ['rock', 'cave']),
    def(14, 'Aegis Cave — Ice', 'IceAegisCave', 'Regice', 378, ['ice', 'cave']),
    def(15, 'Aegis Cave — Steel', 'SteelAegisCave', 'Registeel', 379, ['steel', 'cave']),
    def(16, 'Pitfall Valley', 'PitfallValley1', 'Latias', 380, ['sky']),
    def(17, 'Northern Range', 'NorthernRange1', 'Latios', 381, ['sky', 'mountain']),
    def(18, 'Stormy Sea', 'StormySea1', 'Kyogre', 382, ['water']),
    def(19, 'Magma Cavern', 'MagmaCavern2', 'Groudon', 383, ['fire', 'cave']),
    def(20, 'Sky Tower', 'SkyTower', 'Rayquaza', 384, ['sky']),
    def(21, 'Wish Cave', 'WishCave1', 'Jirachi', 385, ['cave']),
    def(22, 'Meteor Cave', 'MeteorCave', 'Deoxys', 386, ['space', 'cave']),
    def(23, 'Foggy Forest', 'FoggyForest', 'Uxie', 480, ['forest', 'spooky']),
    def(24, 'Quicksand Cave', 'QuicksandCave', 'Mesprit', 481, ['desert', 'cave']),
    def(25, 'Crystal Crossing', 'CrystalCrossing', 'Azelf', 482, ['crystal']),
    def(26, 'Temporal Tower', 'TemporalTower', 'Dialga', 483, ['space', 'ruin']),
    def(27, 'Spacial Rift', 'SpacialRift1', 'Palkia', 484, ['space']),
    def(28, 'Magma Cavern Pit', 'MagmaCavern3', 'Heatran', 485, ['fire', 'cave']),
    def(29, 'Concealed Ruins', 'ConcealedRuins', 'Regigigas', 486, ['ruin', 'spooky']),
    def(30, 'World Abyss', 'WorldAbyss2', 'Giratina', 487, ['spooky', 'cave']),
    def(31, 'The Nightmare', 'TheNightmare', 'Cresselia', 488, ['spooky', 'space']),
    def(32, 'Miracle Sea', 'MiracleSea', 'Phione', 489, ['water'], undefined, 'add-waves'),
    def(33, 'Waterfall Pond', 'WaterfallPond', 'Manaphy', 490, ['water']),
    def(34, 'Dark Crater', 'DarkCrater', 'Darkrai', 491, ['fire', 'spooky']),
    def(35, 'Sky Peak Summit', 'SkyPeakSummitPass', 'Shaymin', 492, ['sky', 'mountain']),
    def(36, 'Hidden Land', 'HiddenLand', 'Arceus', 493, ['ruin', 'sky']),
    def(37, 'Final Maze', 'FinalMaze2', 'Victini', 494, ['cave', 'ruin']),
    def(38, 'Mt. Steel Depths', 'MtSteel2', 'Cobalion', 638, ['steel', 'mountain']),
    def(39, 'Great Canyon', 'GreatCanyon', 'Terrakion', 639, ['desert', 'mountain']),
    def(40, 'Lush Prairie', 'LushPrairie', 'Virizion', 640, ['meadow', 'grass']),
    def(41, 'Sky Peak Pass', 'SkyPeak4thPass', 'Tornadus', 641, ['sky', 'mountain']),
    def(42, 'Amp Plains', 'AmpPlains', 'Thundurus', 642, ['electric', 'meadow']),
    def(43, 'Wyvern Hill', 'WyvernHill', 'Reshiram', 643, ['sky', 'mountain']),
    def(44, 'Far Amp Plains', 'FarAmpPlains', 'Zekrom', 644, ['electric', 'meadow']),
    def(45, 'Northern Desert', 'NorthernDesert1', 'Landorus', 645, ['desert']),
    def(46, 'Vast Ice Mountain', 'VastIceMountain', 'Kyurem', 646, ['ice', 'mountain']),
    def(47, 'Craggy Coast', 'CraggyCoast', 'Keldeo', 647, ['water', 'rock']),
    def(48, 'Mystifying Forest', 'MystifyingForest', 'Meloetta', 648, ['forest']),
    def(49, 'Darknight Relic', 'DarknightRelic', 'Genesect', 649, ['ruin', 'spooky']),
    def(50, 'Treeshroud Forest', 'TreeshroudForest1', 'Xerneas', 716, ['forest']),
    def(51, 'Dark Wasteland', 'DarkWasteland', 'Yveltal', 717, ['spooky', 'desert']),
    def(52, 'Southern Cavern', 'SouthernCavern1', 'Zygarde', 718, ['cave']),
    def(53, 'Crystal Cave', 'CrystalCave1', 'Diancie', 719, ['crystal', 'cave']),
    def(54, 'Deep Sealed Ruin', 'DeepSealedRuin', 'Hoopa', 720, ['ruin', 'spooky']),
    def(55, 'Steam Cave', 'SteamCave', 'Volcanion', 721, ['fire', 'cave']),
    def(56, 'Electric Maze', 'ElectricMaze', 'Tapu Koko', 785, ['electric']),
    def(57, 'Joyous Tower', 'JoyousTower', 'Tapu Lele', 786, ['meadow', 'forest']),
    def(58, 'Grass Maze', 'GrassMaze', 'Tapu Bulu', 787, ['grass']),
    def(59, 'Water Maze', 'WaterMaze', 'Tapu Fini', 788, ['water']),
    def(60, 'Sky Peak 7th Pass', 'SkyPeak7thPass', 'Cosmog', 789, ['sky', 'mountain'], undefined, 'flee-and-chase'),
    def(61, 'Spacial Cliffs', 'SpacialCliffs', 'Cosmoem', 790, ['space']),
    def(62, 'Solar Cave', 'SolarCave1', 'Solgaleo', 791, ['cave', 'space']),
    def(63, 'Moonlit Courtyard', 'MoonlitCourtyard', 'Lunala', 792, ['ruin', 'space']),
    def(64, 'Poison Maze', 'PoisonMaze', 'Nihilego', 793, ['poison']),
    def(65, 'Southern Jungle', 'SouthernJungle', 'Buzzwole', 794, ['jungle']),
    def(66, 'Mystery Jungle', 'MysteryJungle1', 'Pheromosa', 795, ['jungle']),
    def(67, 'Thunderwave Cave', 'ThunderwaveCave', 'Xurkitree', 796, ['electric', 'cave']),
    def(68, 'Hidden Highland', 'HiddenHighland', 'Celesteela', 797, ['sky', 'meadow']),
    def(69, 'Treeshroud Thicket', 'TreeshroudForest2', 'Kartana', 798, ['forest']),
    def(70, 'Murky Cave', 'MurkyCave', 'Guzzlord', 799, ['cave', 'poison']),
    def(71, 'Dark Hill', 'DarkHill1', 'Necrozma', 800, ['spooky']),
    def(72, 'Buried Relic Vault', 'BuriedRelic2', 'Magearna', 801, ['ruin', 'steel']),
    def(73, 'Murky Forest', 'MurkyForest', 'Marshadow', 802, ['forest', 'spooky']),
    def(74, 'Chasm Cave', 'ChasmCave1', 'Poipole', 803, ['cave', 'poison']),
    def(75, 'Chasm Cave Depths', 'ChasmCave2', 'Naganadel', 804, ['cave', 'poison']),
    def(76, 'Rock Maze', 'RockMaze', 'Stakataka', 805, ['rock']),
    def(77, 'Dark Hill Summit', 'DarkHill2', 'Blacephalon', 806, ['spooky']),
    def(78, 'Northern Range Peak', 'NorthernRange2', 'Zeraora', 807, ['mountain', 'electric']),
    def(79, 'Mt. Steel', 'MtSteel1', 'Meltan', 808, ['steel', 'mountain'], 4),
    def(80, 'Deep Boulder Quarry', 'DeepBoulderQuarry', 'Melmetal', 809, ['rock', 'steel']),
    def(81, 'Howling Forest', 'HowlingForest1', 'Zacian', 888, ['forest']),
    def(82, 'Howling Forest Depths', 'HowlingForest2', 'Zamazenta', 889, ['forest', 'spooky']),
    def(83, 'Barren Valley', 'BarrenValley', 'Eternatus', 890, ['desert', 'poison']),
    def(84, 'Mt. Travail', 'MtTravail', 'Kubfu', 891, ['mountain']),
    def(85, 'Mt. Horn', 'MtHorn', 'Urshifu', 892, ['mountain']),
    def(86, 'Mystery Jungle Depths', 'MysteryJungle2', 'Zarude', 893, ['jungle']),
    def(87, 'Sealed Ruin', 'SealedRuin', 'Regieleki', 894, ['ruin', 'electric']),
    def(88, 'Southern Cavern Pit', 'SouthernCavern2', 'Regidrago', 895, ['cave']),
    def(89, 'Snow Path', 'SnowPath', 'Glastrier', 896, ['ice']),
    def(90, 'Dusk Forest', 'DuskForest1', 'Spectrier', 897, ['spooky', 'forest']),
    def(91, 'Apple Woods', 'AppleWoods', 'Calyrex', 898, ['forest', 'grass']),
    def(92, 'Tiny Meadow', 'TinyMeadow', 'Enamorus', 905, ['meadow']),
    def(93, 'Deep Dusk Forest', 'DeepDuskForest1', 'Wo-Chien', 1001, ['spooky', 'forest']),
    def(94, 'Ice Maze', 'IceMaze', 'Chien-Pao', 1002, ['ice']),
    def(95, 'Desert Region', 'DesertRegion', 'Ting-Lu', 1003, ['desert']),
    def(96, 'Golden Chamber', 'GoldenChamber', 'Chi-Yu', 1004, ['ruin', 'fire']),
    def(97, 'Deep Limestone Cavern', 'DeepLimestoneCavern', 'Koraidon', 1007, ['cave', 'crystal']),
    def(98, 'Future Temporal Tower', 'FutureTemporalTower', 'Miraidon', 1008, ['space', 'steel']),
    def(99, 'Rock Path', 'RockPathTDS', 'Okidogi', 1014, ['rock', 'poison']),
    def(100, 'Side Path', 'SidePath', 'Munkidori', 1015, ['meadow', 'poison']),
    def(101, 'Forest Path', 'ForestPath', 'Fezandipiti', 1016, ['forest', 'poison']),
    def(102, 'Uproar Forest', 'UproarForest', 'Ogerpon', 1017, ['forest', 'grass']),
    def(103, 'Crystal Cave Depths', 'CrystalCave2', 'Terapagos', 1024, ['crystal', 'cave']),
    def(104, 'Silent Chasm', 'SilentChasm', 'Pecharunt', 1025, ['spooky', 'poison']),
];
