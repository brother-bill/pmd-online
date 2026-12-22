/**
 * "How floors are generated" (Discord #feedback, 2026-12-04): what the floor
 * generator is set to at each dungeon level, in the words a player reads.
 *
 * Everything here is read from `floorGenerationProfile`, the object the
 * generator itself runs on (`DungeonGenerator.generateDungeonSync`), so the
 * page and the game cannot disagree. The bands are not written down either:
 * they are the runs of dungeon levels whose profiles are equal, found by
 * asking the profile for every level.
 *
 * The page states counts ("2–4 per floor"), not raw densities. Each count
 * below mirrors the generator's own draw, named at its function, and
 * `floor-generation.spec.ts` runs the generator over many seeds to hold every
 * stated range to the floors it really builds.
 *
 * Language-free: a cell is a key of `story.wiki.floorGeneration.*` with its
 * params, resolved by the reader (`floorGenerationView`, in the player's
 * language) and the static site (English, `pages/wiki-sections` and
 * `pages/dungeons`).
 */
import {
    floorGenerationProfile,
    monsterHouseChances,
    type FloorGenerationProfile,
} from '../../dungeon/lib/dungeon-generator/floor-generation-profile';
import { BALANCE } from '../../../shared/config/balance.config';
import { DUNGEON_REGISTRY, dungeonLevel, dungeonNameKey, type DungeonDef } from '../../../shared/config/dungeon-registry';
import { EOS_MONSTER_HOUSE_CHANCES } from '../../../shared/config/eos-monster-house-chances.config';
import { FloorLayout } from '../../../shared/lib/floor-generator/enums';
import type { FloorProperties } from '../../../shared/lib/floor-generator/key_types';
import { GenerationConstants } from '../../../shared/lib/floor-generator/settings';
import { MAX_LEVEL } from '../../../shared/types/pokemon';
import type { WikiTable } from '../wiki.models';

/** A line of text as a key and its params; a param may itself be a keyed text (a dungeon's name). */
export interface WikiText {
    readonly key: string;
    readonly params?: Readonly<Record<string, string | number | WikiText>>;
    /** Said when the key has no row (a dungeon with no name key). */
    readonly fallback?: string;
}

/** `TranslationService.instant` or the static site's `translate`. */
export type WikiTranslate = (key: string, params: Readonly<Record<string, string | number>>) => string;

/** A keyed text in words: nested params first, then the key itself. */
export function resolveWikiText(text: WikiText, translate: WikiTranslate): string {
    const params: Record<string, string | number> = {};
    for (const [name, value] of Object.entries(text.params ?? {})) {
        params[name] = typeof value === 'object' ? resolveWikiText(value, translate) : value;
    }
    const words = translate(text.key, params);
    return text.fallback !== undefined && (!words || words === text.key) ? text.fallback : words;
}

/** Every key is written out whole, so the i18n spec finds each one. */
const t = (key: string, params?: WikiText['params']): WikiText => ({ key, ...(params ? { params } : {}) });

// ─── Counts, as the generator draws them ───

/** An inclusive range of whole numbers. */
export interface CountRange {
    readonly min: number;
    readonly max: number;
}

/**
 * dungeon-mystery's `RandRange(x, y)`: a whole number from min(x, y) up to
 * max(x, y) − 1, or x itself when the two are equal (`random.ts`).
 */
export function randRangeSpan(x: number, y: number): CountRange {
    if (x === y) return { min: x, max: x };
    return { min: Math.min(x, y), max: Math.max(x, y) - 1 };
}

const mapRange = (range: CountRange, f: (n: number) => number): CountRange => ({ min: f(range.min), max: f(range.max) });

/** The most traps `SpawnNonEnemies` lays on one floor (dungeon.ts). */
export const TRAP_CAP = 56;

/** Rooms: `AssignRooms` adds 0–2 to the density; a negative density is an exact count. */
export function roomCount(props: FloorProperties): CountRange {
    const density = props.room_density;
    return density < 0 ? { min: -density, max: -density } : { min: density, max: density + 2 };
}

/**
 * Items on the ground outside a Monster House and a room feature's island:
 * `SpawnNonEnemies` rolls density ± 2 (at least 1), then adds one.
 */
export function floorItemCount(props: FloorProperties): CountRange {
    const density = props.item_density;
    const rolled = density === 0 ? { min: 0, max: 0 } : mapRange(randRangeSpan(density - 2, density + 2), n => Math.max(n, 1));
    return mapRange(rolled, n => n + 1);
}

/** Items in the walls: `SpawnNonEnemies` rolls density ± 2. */
export function buriedItemCount(props: FloorProperties): CountRange {
    const density = props.buried_item_density;
    if (density === 0) return { min: 0, max: 0 };
    return mapRange(randRangeSpan(density - 2, density + 2), n => Math.max(n, 0));
}

/**
 * The floor's own traps and Wonder Tiles: half the density up to just under
 * it, capped. A Monster House's traps come on top (`monsterHouseTrapMax`);
 * the floor's own may also land inside the house.
 */
export function trapCount(props: FloorProperties): CountRange {
    const density = props.trap_density;
    return mapRange(randRangeSpan(Math.floor(density / 2), density), n => Math.min(Math.max(n, 0), TRAP_CAP));
}

/**
 * The most traps a Monster House lays among its items: none where the floor
 * builds no house or lays no traps of its own (`nonstory_flag`), otherwise
 * the profile's `monster_house_trap_max` (generator 21), at most the house's
 * own picks. A house may lay fewer: each pick is a trap on a coin flip.
 */
export function monsterHouseTrapMax(props: FloorProperties, picks: number = new GenerationConstants().max_number_monster_house_item_spawns): number {
    if (monsterHouseChance(props) === 0 || props.trap_density <= 0) return 0;
    return Math.min(props.monster_house_trap_max ?? picks, picks);
}

/**
 * Wild Pokémon standing on the floor when the team arrives. `SpawnEnemies`
 * rolls half the density up to just under it (at least 1; a density below 1
 * is an exact count) and adds one; the dungeon then fills at most
 * `maxEnemiesPerFloor` of those tiles (`EnemySpawner.selectSpawnTiles`).
 */
export function arrivalEnemyCount(props: FloorProperties, cap: number = BALANCE.maxEnemiesPerFloor): CountRange {
    const density = props.enemy_density;
    const rolled = density < 1
        ? { min: Math.abs(density), max: Math.abs(density) }
        : mapRange(randRangeSpan(Math.floor(density / 2), density), n => Math.max(n, 1));
    return mapRange(rolled, n => Math.min(n + 1, cap));
}

/**
 * dungeon-mystery's `GetFloorType`: a `fixed_room_id` from 1 to 0x6E marks a
 * fixed floor, and `GenerateMonsterHouse` returns at once on any floor that
 * is not a normal one.
 */
export const LAST_FIXED_FLOOR_ROOM_ID = 0x6e;

/**
 * The Monster House chance a floor really gets: its setting, or 0 on a floor
 * the generator counts as fixed. The profile carried `fixed_room_id: 1`
 * until generator 18, so every floor was one and no Monster House was ever
 * built, and the page said so. It carries 0 now and the page prints the
 * setting; the guard stays so a fixed id can never be printed as a chance.
 */
export function monsterHouseChance(props: FloorProperties): number {
    const fixed = props.fixed_room_id > 0 && props.fixed_room_id <= LAST_FIXED_FLOOR_ROOM_ID;
    return fixed ? 0 : props.monster_house_chance;
}

/** Lake passes: `GenerateSecondaryTerrainFormations` runs one per point of density. */
export function lakeCount(props: FloorProperties): number {
    return props.room_flags.f_secondary_terrain_generation ? Math.max(props.secondary_terrain_density, 0) : 0;
}

/** How many rivers a floor tries, and on what share of floors: one draw from the weighted table. */
export interface RiverShare {
    readonly count: number;
    readonly share: number;
}

export function riverShares(props: FloorProperties): RiverShare[] {
    const table = props.secondary_terrain_river_attempts ?? [];
    // A dry floor skips the whole pass, rivers included.
    if (lakeCount(props) === 0 || table.length === 0) return [{ count: 0, share: 1 }];
    const counts = [...new Set(table)].sort((a, b) => a - b);
    return counts.map(count => ({ count, share: table.filter(n => n === count).length / table.length }));
}

// ─── Bands ───

export interface FloorGenerationBand {
    readonly minDl: number;
    readonly maxDl: number;
    readonly profile: FloorGenerationProfile;
    /** Main-quest dungeons whose level falls in the band, in quest order. */
    readonly dungeons: readonly DungeonDef[];
}

const sameProfile = (a: FloorGenerationProfile, b: FloorGenerationProfile): boolean =>
    JSON.stringify(a.floor) === JSON.stringify(b.floor) &&
    a.hiddenStairsChance === b.hiddenStairsChance &&
    a.bonusWonderTileChance === b.bonusWonderTileChance;

/** The runs of dungeon levels that build floors the same way, from 1 to `maxDl`. */
export function floorGenerationBands(maxDl: number = MAX_LEVEL): FloorGenerationBand[] {
    const runs: { minDl: number; maxDl: number; profile: FloorGenerationProfile }[] = [];
    for (let dl = 1; dl <= maxDl; dl++) {
        const profile = floorGenerationProfile(dl);
        const last = runs[runs.length - 1];
        if (last && sameProfile(last.profile, profile)) last.maxDl = dl;
        else runs.push({ minDl: dl, maxDl: dl, profile });
    }
    const quest = [...DUNGEON_REGISTRY].sort((a, b) => a.index - b.index);
    return runs.map(run => ({
        ...run,
        dungeons: quest.filter(def => {
            const dl = dungeonLevel(def.index);
            return dl >= run.minDl && dl <= run.maxDl;
        }),
    }));
}

/** The band a dungeon level falls in. */
export function floorGenerationBandFor(dl: number, bands: readonly FloorGenerationBand[] = floorGenerationBands()): FloorGenerationBand {
    const band = bands.find(b => dl >= b.minDl && dl <= b.maxDl) ?? bands[bands.length - 1];
    return band;
}

// ─── Rows ───

/** One setting: its label and, per band, the lines its cell shows. */
export interface FloorGenerationRow {
    readonly id: string;
    readonly label: WikiText;
    readonly cell: (band: FloorGenerationBand) => readonly WikiText[];
    /** What one dungeon's own page says instead, where the dungeon can differ from its band. */
    readonly dungeonCell?: (def: DungeonDef) => readonly WikiText[];
}

const range = (r: CountRange): WikiText => (r.min === r.max ? t('story.wiki.floorGeneration.value.exact', { count: r.min }) : t('story.wiki.floorGeneration.value.range', { min: r.min, max: r.max }));
const chance = (percent: number): WikiText => (percent > 0 ? t('story.wiki.floorGeneration.value.chance', { percent }) : t('story.wiki.floorGeneration.value.never'));
const roundPercent = (fraction: number): number => Math.round(fraction * 1000) / 10;

const LAYOUT_WORDS: Partial<Record<FloorLayout, string>> = {
    [FloorLayout.LAYOUT_SMALL]: 'story.wiki.floorGeneration.value.layoutSmall',
    [FloorLayout.LAYOUT_MEDIUM]: 'story.wiki.floorGeneration.value.layoutMedium',
    [FloorLayout.LAYOUT_LARGE]: 'story.wiki.floorGeneration.value.layoutLarge',
};

/** The layouts the page has words for; the spec holds every band's layout to this list. */
export const NAMED_LAYOUTS: readonly FloorLayout[] = [FloorLayout.LAYOUT_SMALL, FloorLayout.LAYOUT_MEDIUM, FloorLayout.LAYOUT_LARGE];

function dungeonNameText(def: DungeonDef): WikiText {
    return { key: def.nameKey ?? dungeonNameKey(def.id), fallback: def.displayName };
}

function dungeonSpan(dungeons: readonly DungeonDef[]): WikiText {
    if (dungeons.length === 0) return t('story.wiki.floorGeneration.value.dungeonsNone');
    const first = dungeonNameText(dungeons[0]);
    if (dungeons.length === 1) return t('story.wiki.floorGeneration.value.dungeonsOne', { first });
    return t('story.wiki.floorGeneration.value.dungeonsSpan', { first, last: dungeonNameText(dungeons[dungeons.length - 1]), count: dungeons.length });
}

function monsterHouseWords(props: FloorProperties): WikiText {
    const real = monsterHouseChance(props);
    if (real === 0 && props.monster_house_chance > 0) {
        return t('story.wiki.floorGeneration.value.monsterHouseSkipped', { percent: props.monster_house_chance });
    }
    return chance(real);
}

/** Whether a dungeon's Monster House chances are its own, not its level's. */
export function hasOwnMonsterHouseChances(def: DungeonDef): boolean {
    return Object.hasOwn(EOS_MONSTER_HOUSE_CHANCES, def.id);
}

/**
 * A band's Monster House cell: its level's rule, then the lowest and highest
 * chance on any floor of the band's dungeons that have chances of their own.
 */
function monsterHouseBandLines(band: FloorGenerationBand): WikiText[] {
    const own = band.dungeons.filter(hasOwnMonsterHouseChances);
    const lines = [monsterHouseWords(band.profile.floor)];
    if (own.length === 0) return lines;
    const chances = own.flatMap(monsterHouseChances);
    const params = { count: own.length, min: Math.min(...chances), max: Math.max(...chances) };
    return [...lines, params.min === params.max
        ? t('story.wiki.floorGeneration.value.houseOwnExact', { count: params.count, percent: params.min })
        : t('story.wiki.floorGeneration.value.houseOwnRange', params)];
}

/** One dungeon's Monster House chance: one line when every floor has the same, else a line per run of floors. */
function monsterHouseDungeonLines(def: DungeonDef): WikiText[] {
    const chances = monsterHouseChances(def);
    const runs: { from: number; to: number; percent: number }[] = [];
    chances.forEach((percent, i) => {
        const last = runs[runs.length - 1];
        if (last?.percent === percent) last.to = i + 1;
        else runs.push({ from: i + 1, to: i + 1, percent });
    });
    if (runs.length === 1) return [chance(runs[0].percent)];
    return runs.map(({ from, to, percent }) => from === to
        ? t('story.wiki.floorGeneration.value.houseOnFloor', { percent, floor: from })
        : t('story.wiki.floorGeneration.value.houseOnFloors', { percent, min: from, max: to }));
}

/** The most traps one dungeon's Monster Houses lay: its band's, or none where no floor builds a house. */
function houseTrapDungeonLines(def: DungeonDef): WikiText[] {
    const { floor } = floorGenerationProfile(dungeonLevel(def.index), def.id, def);
    return houseTrapLines({ ...floor, monster_house_chance: Math.max(...monsterHouseChances(def)) });
}

function houseTrapLines(props: FloorProperties): WikiText[] {
    const max = monsterHouseTrapMax(props);
    return [max > 0 ? t('story.wiki.floorGeneration.value.upTo', { count: max }) : t('story.wiki.floorGeneration.value.none')];
}

function riverLines(props: FloorProperties): WikiText[] {
    const shares = riverShares(props);
    if (shares.length === 1 && shares[0].count === 0) return [t('story.wiki.floorGeneration.value.none')];
    return shares.map(({ count, share }) => count === 0
        ? t('story.wiki.floorGeneration.value.riversNone', { percent: roundPercent(share) })
        : t('story.wiki.floorGeneration.value.riversSome', { count, percent: roundPercent(share) }));
}

/**
 * Every row of the table, in reading order. The first places the band (its
 * dungeons; the column heading names its levels); the rest are the
 * generator's settings.
 */
export const FLOOR_GENERATION_ROWS: readonly FloorGenerationRow[] = [
    { id: 'dungeons', label: t('story.wiki.floorGeneration.row.dungeons'), cell: band => [dungeonSpan(band.dungeons)] },
    { id: 'size', label: t('story.wiki.floorGeneration.row.size'), cell: band => [t(LAYOUT_WORDS[band.profile.floor.layout] ?? 'story.wiki.floorGeneration.value.layoutOther')] },
    { id: 'rooms', label: t('story.wiki.floorGeneration.row.rooms'), cell: band => [range(roomCount(band.profile.floor))] },
    {
        id: 'roomFeatures', label: t('story.wiki.floorGeneration.row.roomFeatures'),
        cell: band => [band.profile.floor.secondary_structures_budget > 0
            ? t('story.wiki.floorGeneration.value.upTo', { count: band.profile.floor.secondary_structures_budget })
            : t('story.wiki.floorGeneration.value.none')],
    },
    { id: 'links', label: t('story.wiki.floorGeneration.row.links'), cell: band => [t('story.wiki.floorGeneration.value.exact', { count: band.profile.floor.floor_connectivity })] },
    { id: 'hallways', label: t('story.wiki.floorGeneration.row.hallways'), cell: band => [t('story.wiki.floorGeneration.value.upTo', { count: band.profile.floor.num_extra_hallways })] },
    { id: 'deadEnds', label: t('story.wiki.floorGeneration.row.deadEnds'), cell: band => [t(band.profile.floor.allow_dead_ends ? 'story.wiki.floorGeneration.value.allowed' : 'story.wiki.floorGeneration.value.removed')] },
    { id: 'wild', label: t('story.wiki.floorGeneration.row.wild'), cell: band => [range(arrivalEnemyCount(band.profile.floor))] },
    {
        id: 'reinforcements', label: t('story.wiki.floorGeneration.row.reinforcements'),
        cell: () => [t('story.wiki.floorGeneration.value.reinforcements', { turns: BALANCE.reinforcementIntervalTurns, max: BALANCE.maxEnemiesAfterReinforcements })],
    },
    { id: 'traps', label: t('story.wiki.floorGeneration.row.traps'), cell: band => [range(trapCount(band.profile.floor))] },
    { id: 'wonderTile', label: t('story.wiki.floorGeneration.row.wonderTile'), cell: band => [chance(roundPercent(band.profile.bonusWonderTileChance))] },
    { id: 'monsterHouse', label: t('story.wiki.floorGeneration.row.monsterHouse'), cell: monsterHouseBandLines, dungeonCell: monsterHouseDungeonLines },
    {
        id: 'houseTraps', label: t('story.wiki.floorGeneration.row.houseTraps'),
        cell: band => houseTrapLines(band.profile.floor), dungeonCell: houseTrapDungeonLines,
    },
    { id: 'shop', label: t('story.wiki.floorGeneration.row.shop'), cell: band => [chance(band.profile.floor.kecleon_shop_chance)] },
    { id: 'items', label: t('story.wiki.floorGeneration.row.items'), cell: band => [range(floorItemCount(band.profile.floor))] },
    { id: 'buried', label: t('story.wiki.floorGeneration.row.buried'), cell: band => [t('story.wiki.floorGeneration.value.buried', { range: range(buriedItemCount(band.profile.floor)) })] },
    { id: 'maze', label: t('story.wiki.floorGeneration.row.maze'), cell: band => [chance(band.profile.floor.maze_room_chance)] },
    {
        id: 'lakes', label: t('story.wiki.floorGeneration.row.lakes'),
        cell: band => [lakeCount(band.profile.floor) > 0 ? t('story.wiki.floorGeneration.value.upTo', { count: lakeCount(band.profile.floor) }) : t('story.wiki.floorGeneration.value.none')],
    },
    { id: 'rivers', label: t('story.wiki.floorGeneration.row.rivers'), cell: band => riverLines(band.profile.floor) },
    { id: 'hiddenStairs', label: t('story.wiki.floorGeneration.row.hiddenStairs'), cell: band => [chance(roundPercent(band.profile.hiddenStairsChance))] },
];

/** The rows for one dungeon's own page: every setting, without the band's list of dungeons. */
export const DUNGEON_FLOOR_ROWS: readonly FloorGenerationRow[] = FLOOR_GENERATION_ROWS.filter(row => row.id !== 'dungeons');

/** A row's cell on one dungeon's own page: the dungeon's where it can differ, else its band's. */
export function dungeonFloorCell(row: FloorGenerationRow, def: DungeonDef, band: FloorGenerationBand): readonly WikiText[] {
    return row.dungeonCell ? row.dungeonCell(def) : row.cell(band);
}

// ─── The words around the table ───

/**
 * The notes under the table. The Monster House note follows the generator:
 * how a house and a shop share a floor while houses are built, and that
 * none are while every floor skips them (`monsterHouseChance`).
 */
export function floorGenerationNotes(bands: readonly FloorGenerationBand[] = floorGenerationBands()): WikiText[] {
    const built = bands.some(band => monsterHouseChance(band.profile.floor) > 0);
    const skipped = bands.find(band => monsterHouseChance(band.profile.floor) === 0 && band.profile.floor.monster_house_chance > 0);
    return [
        t('story.wiki.floorGeneration.note.ranges'),
        ...(built ? [t('story.wiki.floorGeneration.note.shopFirst')] : []),
        ...(bands.some(band => band.dungeons.some(hasOwnMonsterHouseChances)) ? [t('story.wiki.floorGeneration.note.houseOwn')] : []),
        ...(skipped ? [t('story.wiki.floorGeneration.note.monsterHouseSkipped', { percent: skipped.profile.floor.monster_house_chance })] : []),
        t('story.wiki.floorGeneration.note.roomFeatures'),
        t('story.wiki.floorGeneration.note.money', { percent: roundPercent(BALANCE.moneyPileChance) }),
        t('story.wiki.floorGeneration.note.terrain'),
        t('story.wiki.floorGeneration.note.hiddenStairs'),
        t('story.wiki.floorGeneration.note.tutorial'),
    ];
}

export const FLOOR_GENERATION_TEXT = {
    intro: t('story.wiki.floorGeneration.intro'),
    caption: t('story.wiki.floorGeneration.caption'),
    settingHeading: t('story.wiki.floorGeneration.settingHeading'),
    bandHeading: (band: FloorGenerationBand): WikiText => t('story.wiki.floorGeneration.bandHeading', { min: band.minDl, max: band.maxDl }),
    notesHeading: t('story.wiki.floorGeneration.notesHeading'),
    notes: floorGenerationNotes(),
    lineageHeading: t('story.wiki.floorGeneration.lineageHeading'),
    lineage: t('story.wiki.floorGeneration.lineage'),
    lineageLink: t('story.wiki.floorGeneration.lineageLink'),
    creditsLink: t('story.wiki.floorGeneration.creditsLink'),
    dungeonHeading: t('story.wiki.floorGeneration.dungeonHeading'),
    dungeonIntro: (name: WikiText, dl: number, band: FloorGenerationBand): WikiText =>
        t('story.wiki.floorGeneration.dungeonIntro', { name, dl, min: band.minDl, max: band.maxDl }),
    /** Said on the page of a dungeon whose Monster House chances are its own. */
    dungeonHouses: t('story.wiki.floorGeneration.dungeonHouses'),
    dungeonCaption: (name: WikiText, dl: number): WikiText => t('story.wiki.floorGeneration.dungeonCaption', { name, dl }),
    pageLink: t('story.wiki.floorGeneration.pageLink'),
} as const;

/** Where the lineage note links: dungeon-mystery, as the credits section names it. */
export const DUNGEON_MYSTERY_URL = 'https://github.com/EpicYoshiMaster/dungeon-mystery';

/** The reader's section id for the page (`WIKI_SECTIONS`). */
export const FLOOR_GENERATION_SECTION_ID = 'floor-generation';

/** A dungeon's name as keyed text (its `nameKey`, falling back to the registry's English). */
export { dungeonNameText };

/** The page in words, as the reader draws it: its table is a plain `WikiTable`, drawn by the page's own table block. */
export interface FloorGenerationView {
    readonly intro: string;
    readonly table: WikiTable;
    readonly notesHeading: string;
    readonly notes: readonly string[];
    readonly lineageHeading: string;
    readonly lineage: string;
    readonly lineageLink: string;
    readonly creditsLink: string;
}

/**
 * The reader's page in one language. A cell of several lines (the rivers)
 * reads as one, joined by the language's own list separator.
 */
export function floorGenerationView(translate: WikiTranslate, bands: readonly FloorGenerationBand[] = floorGenerationBands()): FloorGenerationView {
    const words = (text: WikiText) => resolveWikiText(text, translate);
    const copy = FLOOR_GENERATION_TEXT;
    const separator = words(t('story.wiki.floorGeneration.listSeparator'));
    return {
        intro: words(copy.intro),
        table: {
            caption: words(copy.caption),
            headings: [words(copy.settingHeading), ...bands.map(band => words(copy.bandHeading(band)))],
            rows: FLOOR_GENERATION_ROWS.map(row => [words(row.label), ...bands.map(band => row.cell(band).map(words).join(separator))]),
        },
        notesHeading: words(copy.notesHeading),
        notes: floorGenerationNotes(bands).map(words),
        lineageHeading: words(copy.lineageHeading),
        lineage: words(copy.lineage),
        lineageLink: words(copy.lineageLink),
        creditsLink: words(copy.creditsLink),
    };
}
