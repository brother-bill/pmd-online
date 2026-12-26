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
 *
 * `phases` (owner R82, Deoxys at Meteor Cave) is a boss fought as a row of
 * formes, `BossDef.phases`: the first stands at the fight's start, and each
 * one's fall stands the next up on its tile at full HP. Only the last
 * forme's fall ends the fight.
 */
export type BossScript = 'flee-and-chase' | 'add-waves' | 'phases';

export interface BossDef {
    /** The guardian as the story knows it: its scenes, its portrait, its recruit (Normal Forme for Deoxys). */
    species: string;
    dexNo: number;
    /** Number of copies for swarm fights (Bidoof ×2, Meltan ×4). */
    count?: number;
    script?: BossScript;
    /**
     * The formes a `phases` boss is fought as, in order, by their dex names
     * (`createEntityStats` and `getBossMoveset` read each by name). Present
     * exactly when `script` is `phases`.
     */
    phases?: readonly string[];
    /**
     * `level`: the guardian fights with its level-up kit at its level
     * (`getDefaultMoveset`, the four latest moves its modern level-up list
     * has taught it by then, #6785), not `getBossMoveset`'s strongest moves
     * from anywhere in the gen-9 learnset. A move list: the guardian fights
     * with exactly those moves, where the level kit would hold (a kit tuned
     * by hand, Western Cave's Mewtwo). Set with `levelKit` and read only
     * through `bossUsesLevelKit` (where either holds) and `bossFixedKit`
     * (the list).
     */
    kit?: 'level' | readonly string[];
    /**
     * The moves this guardian fights with as a boss, in its own dungeon and
     * as a Pit trial, in place of `getBossMoveset`: for one whose learnset
     * holds no attack the game plays (owner 2026-12-24, Cosmog and Cosmoem),
     * or whose attacks are all over the boss power cap at its depth (Deoxys,
     * every one of its `phases` formes). The cap does not bind these moves
     * (`DungeonEntity.ignoresPowerCap`): they were picked by hand. One that
     * joins the team keeps its own moves. Set with `attackKit`, read only
     * through `bossAttackKit`.
     */
    attackKit?: readonly string[];
    /** The `attackKit` holds in the guardian's own dungeon only: its Pit trial keeps the guardian kit (Deoxys). */
    attackKitSkipsPit?: true;
    /**
     * Perish Song reaches this guardian. Bosses resist the song by default
     * (owner 2026-12-07: "bosses resisting Perish Song is the norm"), so
     * this is the per-boss opt-out, set on no boss yet: the owner picks
     * them. A guardian that hears it counts down from the full
     * `BALANCE.perishSongTurns`, never the boss-halved count. It holds for
     * the guardian itself (and each of its `phases` formes), never for a
     * story crew standing in its arena.
     */
    hearsPerishSong?: true;
}

/**
 * Whether a boss floor's body fights with the level kit (`getDefaultMoveset`)
 * rather than the guardian kit (`getBossMoveset`). A swarm always has (two
 * Hyper Fang Bidoofs would end a fresh starter). A guardian with a `kit`
 * (`level`, or a list `bossFixedKit` reads) has it where it stands as itself in its own dungeon: not as a crew's stand-in,
 * not as a weekly raid's boss and not as a Pit trial, which keep the guardian
 * kit they were tuned with.
 */
export function bossUsesLevelKit(
    boss: Pick<BossDef, 'count' | 'kit'>,
    where: { crew: boolean; raid: boolean; pit: boolean },
): boolean {
    if ((boss.count ?? 1) > 1) return true;
    return boss.kit !== undefined && !where.crew && !where.raid && !where.pit;
}

/**
 * The move list a `levelKit(def, moves)` guardian fights with in place of
 * `getDefaultMoveset`, for `species` (a body of the guardian's own species;
 * any other body keeps the level kit). Undefined for every other boss.
 * Read it only where `bossUsesLevelKit` holds.
 */
export function bossFixedKit(boss: Pick<BossDef, 'kit' | 'species'>, species: string): readonly string[] | undefined {
    return typeof boss.kit === 'object' && species === boss.species ? boss.kit : undefined;
}

/**
 * The attacks `species` fights with as a boss in place of its guardian kit
 * (`BossDef.attackKit`), or undefined where the guardian kit stands: for a
 * boss with no such row, for any body but the guardian itself or one of its
 * formes, and on a Pit trial of a boss whose list stays home
 * (`attackKitSkipsPit`).
 */
export function bossAttackKit(
    boss: Pick<BossDef, 'attackKit' | 'attackKitSkipsPit' | 'species' | 'phases'>,
    species: string,
    where: { pit: boolean },
): readonly string[] | undefined {
    if (where.pit && boss.attackKitSkipsPit) return undefined;
    return species === boss.species || boss.phases?.includes(species) ? boss.attackKit : undefined;
}

/**
 * What a body fighting with its row's `attackKit` deals, as a factor on the
 * boss damage scalar (`BALANCE.attackKitDamageScale`): Deoxys's Attack Forme
 * is eased, and every other body, or one off its kit (a Pit trial), is 1.
 */
export function bossAttackKitDamageScale(...args: Parameters<typeof bossAttackKit>): number {
    return bossAttackKit(...args) ? BALANCE.attackKitDamageScale[args[1]] ?? 1 : 1;
}

/**
 * Whether Perish Song reaches a boss floor's body (`BossDef.hearsPerishSong`,
 * read only here). A story crew standing in the arena is not the guardian,
 * so it keeps the boss default, which is to resist the song.
 */
export function bossHearsPerishSong(
    boss: Pick<BossDef, 'hearsPerishSong'> | undefined,
    where: { crew: boolean },
): boolean {
    return boss?.hearsPerishSong === true && !where.crew;
}

/** Deoxys's three fighting formes, in the order they stand up (owner R82: "defense, attack, speed"). */
export const DEOXYS_PHASES: readonly string[] = ['Deoxys-Defense', 'Deoxys-Attack', 'Deoxys-Speed'];

/** The formes a boss is fought as, in order, or null for a boss fought as itself. */
export function bossPhasesOf(boss: BossDef | undefined): readonly string[] | null {
    if (!boss || boss.script !== 'phases' || !boss.phases || boss.phases.length === 0) return null;
    return boss.phases;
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
 *    feature existed and what every floor but the Chasm descent's dark band
 *    (doc 71 §8) still does today.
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
    /**
     * The name in English: the en.json row of `nameKey`, and the words a
     * def with no key (a raid, a story run, the dojo) is called by. A
     * player-facing reader goes through `dungeonName`, never this field.
     */
    displayName: string;
    /**
     * The pack key of the name, `dungeon.name.<id>` (`dungeonNameKey`). Every
     * registry row has one; a copy that renames itself (a raid) drops it.
     */
    nameKey?: string;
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
     * `records/handoffs/2026-09-21-darkness-floors.md` proposes which rows.
     * The one place it is on is a story descent's capped copy: the Chasm's
     * B30F to B39F without the Stellar Lamp (doc 71 §8,
     * `StoryDescentDef.dark`, `storyDescentDungeon`).
     */
    darkness?: DungeonDarkness;
    /**
     * The unique halfway floor of a long dungeon, in free play (doc 68 §3.9,
     * doc 71 §1's table): a place with a name, said when the team arrives.
     * Filled with `halfwayAt` for Act 4's eight; a story descent is shorter
     * than it and never reaches it.
     */
    halfway?: DungeonHalfway;
    /**
     * Items hidden in this dungeon's walls per floor, the generator's
     * `buried_item_density` (PIGO adds ±2 itself). **Absent on every row but
     * the two Buried Relics on purpose**: absent means
     * `BALANCE.buriedItemDensity`, and a relic is the dungeon named for what
     * it buries. Read it through `buriedItemDensityFor`; set it with
     * `buried`, so the `def(...)` row stays one line.
     */
    buriedItemDensity?: number;
    /**
     * The deeper stretches of a long dungeon that wear another tileset
     * (#7034, Discord "Dungeons need more variance", owner 2026-12-14): the
     * unused variant of the dungeon's own tileset family, so Quicksand Cave
     * goes down into Quicksand Pit and Temporal Tower climbs into Temporal
     * Spire. In floor order; each holds from its `fromFloor` to the next one,
     * the last one through the boss floor. Absent on most rows: a dungeon
     * with no spare variant wears `tileset` all the way down. Set it with
     * `deepSections`, read it through `tilesetForFloor`.
     */
    tilesetSections?: readonly TilesetSection[];
}

/** One deeper stretch of a dungeon on its own tileset (`DungeonDef.tilesetSections`). */
export interface TilesetSection {
    /** The first regular floor that wears it (B13F is 13). */
    readonly fromFloor: number;
    /** A CDN tileset name, as `DungeonDef.tileset`. */
    readonly tileset: string;
}

/** A dungeon's halfway floor (doc 68 §3.9). */
export interface DungeonHalfway {
    /** The floor number (B29F is 29). */
    floor: number;
    /** The i18n key the dungeon log says on arrival. */
    key: string;
    /** The floor feeds the team (Apple Woods' King's Table): the belly fills. */
    feast?: true;
}

// ─── Floor count (doc 02 §3, doc 21 M-C) ───

/**
 * Regular floors before the boss floor, AUTHORED per dungeon and modelled on
 * Pokémon Mystery Dungeon's own lengths (owner, 2026-10-26).
 *
 * This used to be a formula, `5 + 5 × floor((index − 1) / 5)` capped at 100:
 * five floors for D1–5, ten for D6–10, and 25 regular floors by the end of
 * Act 2. The owner's call was that it climbed far too fast early on, so the
 * table below follows PMD instead. A dungeon's TOTAL is this plus its boss
 * floor (Tiny Woods: 3 + 1 = "B4F is the boss"). The rules it is written to:
 *
 *  - Act 1 (D1–10) opens at Tiny Woods' 3 floors and no Act 1 dungeon has
 *    more than 25 floors in total, its finale included (Surrounded Sea: 11).
 *    None is longer than it was under the formula, and the first ones are
 *    shorter (the owner's "too high early on").
 *  - Every dungeon through Act 4 (D1–55) is under 30 floors in total — 55 of
 *    the 104, just over half — the length of a PMD story dungeon (Sky Tower
 *    25F, Temporal Tower 24F, Dark Crater 29F).
 *  - Acts 5–8 grow into PMD's post-game lengths, and the last dungeon is the
 *    99F of Wish Cave or Purity Forest (98 regular floors + the boss).
 *  - Within an act, a side route (`regions.config.ts` threads) is shorter
 *    than the spine dungeons around it.
 *
 * `dungeon-registry.spec.ts` pins those rules, so an edit here that breaks
 * one is red in review rather than in a playtest. The level ramp is
 * proportional (`enemyLevelForFloor`), so every length keeps its DL..DL+4
 * band into the DL+5 boss.
 *
 * The EoS spawn bands in `dungeon-spawn-tables.generated.ts` are laid onto
 * these lengths by `rescaleFloorBand`, so an edit here is followed by
 * `pnpm run generate:spawn-tables` (it needs the EoS guide, docs/faq) and,
 * once merged, the contracts' acquisition catalog regeneration — the
 * server checks a recruit's floor against that catalog's pools.
 *
 * Indexed by `DungeonDef.index − 1`; one row per act.
 */
export const DUNGEON_FLOORS: readonly number[] = [
    // Act 1 "Wake Up" (1–10), 4–11F: Tiny Woods' 4F, then Thunderwave Cave and Mt. Steel lengths
    3, 4, 5, 5, 5, 6, 7, 8, 9, 10,
    // Act 2 "The Toll" (11–25), 9–25F: Aegis + lake-guardian routes short; Magma Cavern 23F, Sky Tower 25F
    11, 12, 8, 9, 10, 14, 16, 17, 22, 24, 15, 19, 13, 11, 13,
    // Act 3 "Not Chosen. Called." (26–40), 13–27F: Temporal Tower / Spacial Rift / Hidden Land 24F
    23, 23, 18, 22, 24, 17, 12, 12, 26, 25, 23, 24, 18, 19, 20,
    // Act 4 "The Dimming" (41–55), 21–29F: the last act under 30 floors in total
    25, 22, 27, 24, 25, 26, 20, 22, 28, 24, 26, 28, 25, 27, 28,
    // Act 5 "Something Small" (56–70), 31–41F: into post-game lengths (Fiery Field / Wyvern Hill 30F)
    30, 34, 30, 30, 34, 32, 33, 35, 30, 31, 32, 36, 38, 38, 40,
    // Act 6 "The Light-Eater" (71–85), 41–53F: Mt. Travail / Mt. Horn are the breather (doc 13 §6)
    41, 42, 42, 43, 45, 44, 46, 47, 46, 48, 48, 50, 52, 40, 42,
    // Act 7 "The Night of the Wish" (86–95), 53–63F: Southern Cavern 50F, Zero Isle Center 50F
    52, 54, 56, 54, 56, 58, 55, 60, 60, 62,
    // Act 8 "The Silent Chasm" (96–104), 65–99F: Far-off Sea 75F up to the 99F marathons
    64, 68, 72, 74, 76, 80, 84, 90, 98,
];

/** The shortest dungeon's regular floors (Tiny Woods). */
export const MIN_DUNGEON_FLOORS = Math.min(...DUNGEON_FLOORS);
/** The longest dungeon's regular floors (Silent Chasm, 99F with its boss). */
export const MAX_DUNGEON_FLOORS = Math.max(...DUNGEON_FLOORS);

/**
 * The ramp length a caller gets when it names no dungeon (`enemyLevelForFloor`
 * without `floors`, the debug free-roam run): the old flat five, kept so a
 * defaulted call reads the same as it always has.
 */
export const DEFAULT_RAMP_FLOORS = 5;

/**
 * Regular floors before the boss floor, by unlock index. An index outside
 * the table (there is none in the registry) takes the nearest end of it.
 */
export function floorsForDungeon(index: number): number {
    const slot = Math.min(DUNGEON_FLOORS.length, Math.max(1, Math.floor(index))) - 1;
    return DUNGEON_FLOORS[slot];
}

/**
 * A floor band written for a dungeon of `sourceFloors`, stretched or squeezed
 * onto one of `targetFloors`, so the band covers the same SHARE of the run.
 *
 * The EoS spawn bands (`SpawnEntry.floors`) are the original games' floor
 * numbers: Temporal Tower's run 1–13, Mystery Jungle's 1–29. Copied as they
 * are, a dungeon shorter than its EoS namesake never reached its deep
 * species, and a longer one spent its last floors on the four-species tail.
 * Mapped by proportion, the first floor stays the first, the last band ends
 * on the last floor, and adjacent bands still tile with no gap (a squeeze can
 * overlap them by a floor, which only widens a pool).
 */
export function rescaleFloorBand(
    band: readonly [number, number],
    sourceFloors: number,
    targetFloors: number,
): readonly [number, number] {
    const source = Math.max(1, Math.floor(sourceFloors));
    const target = Math.max(1, Math.floor(targetFloors));
    const lo = Math.max(1, Math.min(source, Math.floor(band[0])));
    const hi = Math.max(lo, Math.min(source, Math.floor(band[1])));
    const start = Math.min(target, Math.floor(((lo - 1) * target) / source) + 1);
    const end = Math.max(start, Math.min(target, Math.ceil((hi * target) / source)));
    return [start, end];
}

/**
 * The floor of a dungeon's OWN spawn bands that floor `floor` of a run
 * `runFloors` deep corresponds to. A raid re-depths its source dungeon to
 * RAID_FLOORS, but the source's spawn bands stay in its own floor count, so
 * raid floor 1 reads the source's floor 1 and raid floor 20 its last floor,
 * rather than running past the last band onto the floorless entries alone
 * (a 10-floor source's banded species on raid floors 11–20).
 */
export function bandFloorFor(floor: number, runFloors: number, sourceFloors: number): number {
    if (runFloors === sourceFloors) return floor;
    if (runFloors <= 1) return 1;
    // First floor to first floor, last to last, evenly between.
    const at = Math.round(((floor - 1) * (sourceFloors - 1)) / (runFloors - 1)) + 1;
    return Math.max(1, Math.min(sourceFloors, at));
}

/**
 * The floor a job's objective sits on in this dungeon. A daily job from before
 * `BOARD_DEEP_FLOORS_FROM_DAY` names B1F–B5F in any dungeon, and one can be
 * shorter than that (Tiny Woods has three regular floors), so a target past
 * the last regular floor is staged ON the last regular floor — never on the
 * boss floor, which stages no jobs.
 */
export function missionFloorFor(targetFloor: number, floors: number): number {
    return Math.max(1, Math.min(Math.max(1, floors), Math.floor(targetFloor) || 1));
}

/**
 * The floor a parked run (quicksave, frozen collapse, SOS) names in this
 * dungeon. A save made when the dungeon was longer can stand past today's
 * boss floor: it has walked every floor the dungeon now has, so it counts as
 * having reached the boss — clamped to the boss floor (`floors + 1`), which
 * the resume path then lands one staircase short of (`launchFrozenRun`).
 * A floor inside the dungeon is left exactly as saved.
 */
export function parkedFloorFor(savedFloor: number, floors: number): number {
    return Math.max(1, Math.min(Math.max(1, floors) + 1, Math.floor(savedFloor) || 1));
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
 * but would have put floor 98 at DL+97 — an 80-floor dungeon would have
 * ended 90 levels above its own boss. The ramp is proportional now, so the
 * band is the same shape at every length (3 floors or 98).
 *
 * `span` is how many levels the ramp climbs from first floor to last. It is
 * the main quest's `dungeonFloorLevelSpan` unless a mode has its own (the
 * weekly raid's `raidLevelSpan`) — one ramp, not a copy per mode.
 */
export function enemyLevelForFloor(
    dl: number,
    floor: number,
    floors: number = DEFAULT_RAMP_FLOORS,
    span: number = BALANCE.dungeonFloorLevelSpan,
): number {
    const lastFloor = Math.max(1, floors);
    const progress = lastFloor > 1 ? (Math.max(1, floor) - 1) / (lastFloor - 1) : 0;
    return Math.max(1, Math.min(MAX_LEVEL, dl + Math.floor(progress * span)));
}

/**
 * Levels taken off a regular floor's enemies by the opening ease
 * (`BALANCE.openingFloorLevelEase`, owner 2026-12-02): 0 for every floor of
 * every dungeon it does not name, and for a floor past its list.
 */
export function openingFloorLevelEase(dungeonId: string, floor: number): number {
    const ease = (BALANCE.openingFloorLevelEase as Readonly<Record<string, readonly number[]>>)[dungeonId];
    return ease?.[Math.floor(floor) - 1] ?? 0;
}

/**
 * The enemy level on a regular floor of THIS dungeon: the main quest's ramp
 * (`enemyLevelForFloor`) less the opening ease. What a run spawns at and what
 * the gate states, so the two cannot disagree.
 */
export function dungeonEnemyLevel(def: Pick<DungeonDef, 'id' | 'index' | 'floors'>, floor: number): number {
    const ramp = enemyLevelForFloor(dungeonLevel(def.index), floor, def.floors);
    return Math.max(1, ramp - openingFloorLevelEase(def.id, floor));
}

/** `from` through index `start`, `to` from index `end` on, linear between. */
function slideByIndex(index: number, start: number, from: number, end: number, to: number): number {
    if (index <= start) return from;
    if (index >= end) return to;
    return from + ((to - from) * (index - start)) / (end - start);
}

/**
 * The share of EoS's EXP award a kill in THIS dungeon pays, three levels
 * joined by two linear slides and never rising:
 *
 * - the opening's `BALANCE.openingExpPace.scale` through its
 *   `fullThroughIndex` (owner 2026-12-09);
 * - the main quest's `BALANCE.mainQuestExpPace.scale` from
 *   `openingExpPace.mainQuestFromIndex` through its own `fullThroughIndex`
 *   (owner 2026-12-26);
 * - `BALANCE.eosExpLadderScale` from `mainQuestExpPace.baseFromIndex` on.
 *
 * A run hands it to the engine (`DungeonRunService.expLadderScale`); rescues
 * and jobs in a dungeon pay its share, as they meet its levels.
 */
export function dungeonExpLadderScale(def: Pick<DungeonDef, 'index'>): number {
    const opening = BALANCE.openingExpPace;
    const main = BALANCE.mainQuestExpPace;
    if (def.index <= opening.mainQuestFromIndex) {
        return slideByIndex(def.index, opening.fullThroughIndex, opening.scale, opening.mainQuestFromIndex, main.scale);
    }
    return slideByIndex(def.index, main.fullThroughIndex, main.scale, main.baseFromIndex, BALANCE.eosExpLadderScale);
}

export function bossLevel(dl: number): number {
    return Math.min(MAX_LEVEL, dl + BALANCE.dungeonBossLevelOffset);
}

/**
 * The boss level of THIS dungeon: `bossLevel` less its opening ease
 * (`BALANCE.openingBossLevelEase`, 0 for a dungeon it does not name). What a
 * run's boss stands at and what the gate states, so the two cannot disagree.
 */
export function dungeonBossLevel(def: Pick<DungeonDef, 'id' | 'index'>): number {
    const ease = (BALANCE.openingBossLevelEase as Readonly<Record<string, number>>)[def.id] ?? 0;
    return Math.max(1, bossLevel(dungeonLevel(def.index)) - ease);
}

/**
 * How far a hand/EoS-authored spawn level may sit either side of its floor's
 * ramp level (`enemyLevelForFloor`). This is a variance around the ramp, not
 * the old "DL−2..DL+2 across floors" band of doc 02 §3, which the 2026-07-15
 * rebalance replaced with the DL..DL+span ramp (see `enemyLevelForFloor`).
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
 *
 * "The floor's level" here is the plain ramp (`enemyLevelForFloor`), taken
 * BEFORE the opening ease (`openingFloorLevelEase`): an explicit-level spawn
 * on an eased floor is fitted around the un-eased ramp, so it can sit above
 * that floor's `dungeonEnemyLevel`.
 */
export function clampSpawnLevel(
    explicit: number,
    dl: number,
    floor: number,
    floors: number = DEFAULT_RAMP_FLOORS,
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
 * otherwise: no registry row does, and the one def that does is a story
 * descent's copy (the Chasm's dark band) — see `DungeonDef.darkness`.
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

/** Wrap a registry row with its halfway floor (doc 68 §3.9), as `darkened` does darkness. */
export function halfwayAt(dungeon: DungeonDef, halfway: DungeonHalfway): DungeonDef {
    return { ...dungeon, halfway };
}

/**
 * Wrap a registry row so its guardian fights with its level-up kit
 * (`BossDef.kit`), or with `moves` where the level kit would hold, as
 * `darkened` does darkness.
 */
export function levelKit(dungeon: DungeonDef, moves?: readonly string[]): DungeonDef {
    return { ...dungeon, boss: { ...dungeon.boss, kit: moves ?? 'level' } };
}

/**
 * Wrap a registry row with the attacks its guardian fights with wherever it
 * is the boss (`BossDef.attackKit`), as `darkened` does darkness. `skipsPit`
 * leaves its Pit trial on the guardian kit.
 */
export function attackKit(dungeon: DungeonDef, moves: readonly string[], opts: { skipsPit?: true } = {}): DungeonDef {
    return { ...dungeon, boss: { ...dungeon.boss, attackKit: moves, ...(opts.skipsPit ? { attackKitSkipsPit: true } : {}) } };
}

/**
 * Wrap a registry row with deeper tileset stretches (`DungeonDef.tilesetSections`),
 * as `darkened` does darkness. Each stretch starts after `after: [n, of]`, n
 * of every `of` regular floors: Explorers of Sky's own split where the
 * original has one (Quicksand Cave's 10 floors, then Quicksand Pit's 10:
 * `[10, 20]`), else halfway (`[1, 2]`). Written as a share rather than a
 * floor so an edit to `DUNGEON_FLOORS` moves the change with the dungeon's
 * length, by `rescaleFloorBand`'s rule (whole numbers, so 13 of 23 floors on
 * a 23-floor dungeon is exactly B14F). A stretch never starts on floor 1 and
 * always starts on a regular floor.
 */
export function deepSections(
    dungeon: DungeonDef,
    sections: readonly { readonly tileset: string; readonly after: readonly [number, number] }[],
): DungeonDef {
    const lastStart = Math.max(2, dungeon.floors);
    const tilesetSections = sections.map(({ tileset, after: [n, of] }) => ({
        tileset,
        fromFloor: Math.max(2, Math.min(lastStart, Math.floor((n * dungeon.floors) / of) + 1)),
    }));
    return { ...dungeon, tilesetSections };
}

/**
 * The tileset floor `floor` of `dungeon` wears: the last of its
 * `tilesetSections` that has started by then, else its own `tileset`. A
 * floor past the last regular one (the boss floor) wears the deepest
 * stretch. `floor` is in the dungeon's OWN floor count: a raid or a story
 * descent maps its floor there first (`bandFloorFor`), as it does for its
 * spawn bands.
 */
export function tilesetForFloor(
    dungeon: Pick<DungeonDef, 'tileset' | 'tilesetSections'>,
    floor: number,
): string {
    let tileset = dungeon.tileset;
    for (const section of dungeon.tilesetSections ?? []) {
        if (floor >= section.fromFloor) tileset = section.tileset;
    }
    return tileset;
}

/** Wrap a registry row with its own buried-item density, as `darkened` does darkness. */
export function buried(dungeon: DungeonDef, buriedItemDensity: number): DungeonDef {
    return { ...dungeon, buriedItemDensity };
}

/** Items a floor of `dungeon` buries in its walls: its own density, else `BALANCE.buriedItemDensity`. */
export function buriedItemDensityFor(
    dungeon: Pick<DungeonDef, 'buriedItemDensity'> | null | undefined,
): number {
    return dungeon?.buriedItemDensity ?? BALANCE.buriedItemDensity;
}

// ─── Lookup helpers ───

export function getDungeonByIndex(index: number): DungeonDef | undefined {
    return DUNGEON_REGISTRY[index - 1];
}

export function getDungeonById(id: string): DungeonDef | undefined {
    return DUNGEON_REGISTRY.find(d => d.id === id);
}

// ─── Names (doc 69 D14) ───

/** The pack key of a registry dungeon's name. */
export function dungeonNameKey(id: string): string {
    return `dungeon.name.${id}`;
}

/** `TranslationService.instant`, narrowed to a bare key. */
export type DungeonNameTranslate = (key: string) => string;

/**
 * A dungeon's name in the player's language. A def without a key, or a key
 * the loaded pack has no row for (a spec with no pack), says `displayName`.
 */
export function dungeonName(translate: DungeonNameTranslate, dungeon: Pick<DungeonDef, 'displayName' | 'nameKey'>): string {
    if (!dungeon.nameKey) return dungeon.displayName;
    const text = translate(dungeon.nameKey);
    return text && text !== dungeon.nameKey ? text : dungeon.displayName;
}

/** `dungeonName` of a registry id, or null for an id this build does not know. */
export function dungeonNameById(translate: DungeonNameTranslate, id: string): string | null {
    const dungeon = getDungeonById(id);
    return dungeon ? dungeonName(translate, dungeon) : null;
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
    phases?: readonly string[],
): DungeonDef {
    const boss: BossDef = { species, dexNo };
    if (count) boss.count = count;
    if (script) boss.script = script;
    if (phases) boss.phases = phases;
    const id = displayName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
    return {
        id,
        index,
        displayName,
        nameKey: dungeonNameKey(id),
        tileset,
        floors: floorsForDungeon(index),
        boss,
        themeTags,
    };
}

/**
 * Western Cave's Mewtwo's kit (`levelKit`'s list): its Explorers of Sky
 * level-up kit at the Lv 10 it is met at, one 50-power attack (doc 01,
 * "Western Cave's Mewtwo retuned").
 */
export const WESTERN_CAVE_MEWTWO_KIT: readonly string[] = ['Disable', 'Confusion', 'Barrier'];

/**
 * What Cosmog and Cosmoem fight with as bosses (`attackKit`'s list; owner
 * 2026-12-24). Cosmog learns only Splash, which the game does not play, and
 * Teleport, and Cosmoem only Teleport and Cosmic Power, none of which the
 * boss AI casts, so they had nothing but the Tackle fallback beside their
 * target. These are four attacks Lunala, which they grow into, learns by
 * level. Shadow Ball flies down a line, Night Daze hits the tiles around, and
 * Psychic and Moonblast hit the tile in front (doc 03 §1).
 */
export const COSMOG_LINE_BOSS_KIT: readonly string[] = ['Psychic', 'Moonblast', 'Shadow Ball', 'Night Daze'];

/**
 * What all three Deoxys formes fight with at Meteor Cave (`attackKit`'s
 * list; owner 2026-12-24: "Let it use its two strong attacks"). They are the
 * only attacks its level-up list has taught it by its Lv 28, at 65 and 80
 * power, and the boss cap at that depth is 60, so it swung the Tackle
 * fallback. Its Pit trial, past every cap, keeps the guardian kit (Hyper
 * Beam, Extreme Speed).
 */
export const DEOXYS_BOSS_KIT: readonly string[] = ['Knock Off', 'Psyshock'];

/**
 * Doc 02 §4 — the full boss ↔ dungeon mapping, strict National Dex order.
 *
 * `deepSections` rows (#7034): each dungeon whose tileset family has a
 * variant no row wears (doc 02 §6's bonus pool) changes onto it partway down,
 * at Explorers of Sky's own split where the original has one and halfway
 * otherwise. Every section tileset is on the CDN list and worn by no other
 * row (`dungeon-registry.spec.ts`). The `Unused` and `Test` tilesets stay
 * dev-only, and a variant whose family has no dungeon here (Brine Cave, Zero
 * Isle, Dark Ice Mountain, Limestone Cavern above its Deep namesake) waits
 * for one. Spawn pools do not change with a section: each dungeon's EoS
 * bands already climb across its floors.
 */
export const DUNGEON_REGISTRY: readonly DungeonDef[] = [
    def(1, 'Tiny Woods', 'TinyWoods', 'Bidoof', 399, ['forest'], 2),
    // Articuno is held to its level kit (owner 2026-12-06, after "hail plus
    // a room-wide attack feels unfair"): by the Lv 7 it is met at
    // (`dungeonBossLevel`) its modern level-up list (`levelUpLearnset`, #6785)
    // has taught it Gust, Mist and Powder Snow, so Ancient Power and Ice
    // Shard, the guardian kit's picks, come off. Powder Snow's room range and
    // the hail are EoS's or milder.
    levelKit(def(2, 'Frosty Forest', 'FrostyForest', 'Articuno', 144, ['ice', 'forest'])),
    deepSections(def(3, 'Mt. Thunder', 'MtThunder', 'Zapdos', 145, ['electric', 'mountain']), [{ tileset: 'MtThunderPeak', after: [1, 2] }]),
    // Moltres and Mewtwo are eased as Articuno is (owner 2026-12-09,
    // docs/audit/early-xp.md): two levels off, half the HP wall, and the
    // moves their level-up list teaches them by their Lv 9 and 10 instead of
    // the guardian kit. Moltres reads the modern list (`levelUpLearnset`,
    // #6785): Gust, Leer and Ember.
    levelKit(def(4, 'Mt. Blaze', 'MtBlaze', 'Moltres', 146, ['fire', 'mountain'])),
    // Mewtwo keeps the Explorers of Sky kit the owner eased it with. The
    // modern list's Lv 10 kit (Life Dew, Confusion, Swift, Ancient Power: two
    // 60-power attacks and a heal) took a played party's clear from Lv 12 to
    // 76%, and a weak-kit starter's party to about half. With this kit it is
    // 97%, every starter's party 67% or more (doc 01, "Western Cave's Mewtwo
    // retuned", 2026-12-16).
    deepSections(levelKit(def(5, 'Western Cave', 'WesternCave1', 'Mewtwo', 150, ['cave']), WESTERN_CAVE_MEWTWO_KIT), [{ tileset: 'WesternCave2', after: [1, 2] }]),
    buried(def(6, 'Buried Relic', 'BuriedRelic1', 'Mew', 151, ['ruin']), 12),
    def(7, 'Lightning Field', 'LightningField', 'Raikou', 243, ['electric', 'meadow']),
    def(8, 'Deep Dark Crater', 'DeepDarkCrater', 'Entei', 244, ['fire', 'cave']),
    def(9, 'Northwind Field', 'NorthwindField', 'Suicune', 245, ['water', 'meadow']),
    def(10, 'Surrounded Sea', 'SurroundedSea', 'Lugia', 249, ['water']),
    deepSections(def(11, 'Mt. Faraway', 'MtFaraway2', 'Ho-Oh', 250, ['ice', 'mountain']), [{ tileset: 'MtFaraway4', after: [1, 2] }]),
    // Three spare variants: the forest changes every quarter of the way down.
    deepSections(def(12, 'Purity Forest', 'PurityForest2', 'Celebi', 251, ['forest']), [{ tileset: 'PurityForest4', after: [1, 4] }, { tileset: 'PurityForest6', after: [2, 4] }, { tileset: 'PurityForest7', after: [3, 4] }]),
    def(13, 'Aegis Cave: Rock', 'RockAegisCave', 'Regirock', 377, ['rock', 'cave']),
    def(14, 'Aegis Cave: Ice', 'IceAegisCave', 'Regice', 378, ['ice', 'cave']),
    def(15, 'Aegis Cave: Steel', 'SteelAegisCave', 'Registeel', 379, ['steel', 'cave']),
    def(16, 'Pitfall Valley', 'PitfallValley1', 'Latias', 380, ['sky']),
    def(17, 'Northern Range', 'NorthernRange1', 'Latios', 381, ['sky', 'mountain']),
    deepSections(def(18, 'Stormy Sea', 'StormySea1', 'Kyogre', 382, ['water']), [{ tileset: 'StormySea2', after: [1, 2] }]),
    def(19, 'Magma Cavern', 'MagmaCavern2', 'Groudon', 383, ['fire', 'cave']),
    def(20, 'Sky Tower', 'SkyTower', 'Rayquaza', 384, ['sky']),
    deepSections(def(21, 'Wish Cave', 'WishCave1', 'Jirachi', 385, ['cave']), [{ tileset: 'WishCave2', after: [1, 2] }]),
    attackKit(def(22, 'Meteor Cave', 'MeteorCave', 'Deoxys', 386, ['space', 'cave'], undefined, 'phases', DEOXYS_PHASES), DEOXYS_BOSS_KIT, { skipsPit: true }),
    def(23, 'Foggy Forest', 'FoggyForest', 'Uxie', 480, ['forest', 'spooky']),
    // Explorers of Sky: Quicksand Cave's 10 floors, then Quicksand Pit's 10.
    deepSections(def(24, 'Quicksand Cave', 'QuicksandCave', 'Mesprit', 481, ['desert', 'cave']), [{ tileset: 'QuicksandPit', after: [10, 20] }]),
    def(25, 'Crystal Crossing', 'CrystalCrossing', 'Azelf', 482, ['crystal']),
    // Explorers of Sky: Temporal Tower's 13 floors, then Temporal Spire's 10.
    deepSections(def(26, 'Temporal Tower', 'TemporalTower', 'Dialga', 483, ['space', 'ruin']), [{ tileset: 'TemporalSpire', after: [13, 23] }]),
    // Explorers of Sky: Spacial Rift's 15 floors, then Deep Spacial Rift's 9.
    deepSections(def(27, 'Spacial Rift', 'SpacialRift1', 'Palkia', 484, ['space']), [{ tileset: 'SpacialRift2', after: [15, 24] }]),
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
    deepSections(def(45, 'Northern Desert', 'NorthernDesert1', 'Landorus', 645, ['desert']), [{ tileset: 'NorthernDesert2', after: [1, 2] }]),
    // Explorers of Sky: Vast Ice Mountain's 9 floors, then its Peak's 8.
    deepSections(def(46, 'Vast Ice Mountain', 'VastIceMountain', 'Kyurem', 646, ['ice', 'mountain']), [{ tileset: 'VastIceMountainPeak', after: [9, 17] }]),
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
    attackKit(def(60, 'Sky Peak 7th Pass', 'SkyPeak7thPass', 'Cosmog', 789, ['sky', 'mountain'], undefined, 'flee-and-chase'), COSMOG_LINE_BOSS_KIT),
    attackKit(def(61, 'Spacial Cliffs', 'SpacialCliffs', 'Cosmoem', 790, ['space']), COSMOG_LINE_BOSS_KIT),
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
    deepSections(buried(def(72, 'Buried Relic Vault', 'BuriedRelic2', 'Magearna', 801, ['ruin', 'steel']), 15), [{ tileset: 'BuriedRelic3', after: [1, 2] }]),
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
    deepSections(def(90, 'Dusk Forest', 'DuskForest1', 'Spectrier', 897, ['spooky', 'forest']), [{ tileset: 'DuskForest2', after: [1, 2] }]),
    halfwayAt(def(91, 'Apple Woods', 'AppleWoods', 'Calyrex', 898, ['forest', 'grass']), { floor: 29, key: 'story.act4.halfway.apple-woods', feast: true }),
    halfwayAt(def(92, 'Tiny Meadow', 'TinyMeadow', 'Enamorus', 905, ['meadow']), { floor: 28, key: 'story.act4.halfway.tiny-meadow' }),
    deepSections(def(93, 'Deep Dusk Forest', 'DeepDuskForest1', 'Wo-Chien', 1001, ['spooky', 'forest']), [{ tileset: 'DeepDuskForest2', after: [1, 2] }]),
    def(94, 'Ice Maze', 'IceMaze', 'Chien-Pao', 1002, ['ice']),
    def(95, 'Desert Region', 'DesertRegion', 'Ting-Lu', 1003, ['desert']),
    def(96, 'Golden Chamber', 'GoldenChamber', 'Chi-Yu', 1004, ['ruin', 'fire']),
    def(97, 'Deep Limestone Cavern', 'DeepLimestoneCavern', 'Koraidon', 1007, ['cave', 'crystal']),
    // Explorers of Sky's future: Temporal Tower's 10 floors, then Temporal Spire's 9.
    deepSections(def(98, 'Future Temporal Tower', 'FutureTemporalTower', 'Miraidon', 1008, ['space', 'steel']), [{ tileset: 'FutureTemporalSpire', after: [10, 19] }]),
    deepSections(halfwayAt(def(99, 'Rock Path', 'RockPathTDS', 'Okidogi', 1014, ['rock', 'poison']), { floor: 37, key: 'story.act4.halfway.rock-path' }), [{ tileset: 'RockPathRB', after: [1, 2] }]),
    halfwayAt(def(100, 'Side Path', 'SidePath', 'Munkidori', 1015, ['meadow', 'poison']), { floor: 38, key: 'story.act4.halfway.side-path' }),
    halfwayAt(def(101, 'Forest Path', 'ForestPath', 'Fezandipiti', 1016, ['forest', 'poison']), { floor: 40, key: 'story.act4.halfway.forest-path' }),
    halfwayAt(def(102, 'Uproar Forest', 'UproarForest', 'Ogerpon', 1017, ['forest', 'grass']), { floor: 42, key: 'story.act4.halfway.uproar-forest' }),
    halfwayAt(def(103, 'Crystal Cave Depths', 'CrystalCave2', 'Terapagos', 1024, ['crystal', 'cave']), { floor: 45, key: 'story.act4.halfway.crystal-cave-depths' }),
    halfwayAt(def(104, 'Silent Chasm', 'SilentChasm', 'Pecharunt', 1025, ['spooky', 'poison']), { floor: 49, key: 'story.act4.halfway.silent-chasm' }),
];
