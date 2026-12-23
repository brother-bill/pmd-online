/**
 * The wiki's "Loot on dungeon floors" page (owner 2026-12-19, the Lootpool
 * thread: "is this in the wiki? could be nice to have a link to this in the
 * wiki to show users the lootpools").
 *
 * Every number is `lib/floor-loot.ts`, which reads the floor builder's own
 * tables (`floorLootPool`, `TREASURE_SUBPOOL`, `LOOKALIKE_LOOT`,
 * `SIGNATURE_LOOT`, `BURIED_LOOT_TABLE` and `BALANCE.floorLoot`), so the
 * page follows the game. Each static dungeon page (`scripts/site-pages/
 * pages/dungeons/`) prints its own dungeon's pool from the same module and
 * links here; this page holds the rules and every theme × band pool.
 */
import { BALANCE } from '../../shared/config/balance.config';
import { DUNGEON_REGISTRY } from '../../shared/config/dungeon-registry';
import { ITEM_REGISTRY, POKE_MONEY_ITEM_ID, getItemDef } from '../../shared/config/item-registry';
import type { LootBand, LootTheme } from '../../shared/lib/items/floor-loot-pool';
import { FLOOR_GENERATION_SECTION_ID } from './lib/floor-generation';
import {
    BURIED_ODDS,
    LOOT_BAND_RANGES,
    LOOT_THEMES,
    allDungeonFloorLoot,
    bandMultipliers,
    bandPoolRows,
    floorTileOdds,
    hasOwnSignatures,
    plainPoolKey,
    tagsOfTheme,
    themeMultipliers,
    type DungeonFloorLoot,
    type FloorLootRange,
    type LootBandRange,
    type LootMultiplier,
} from './lib/floor-loot';
import { listAnd, listOr, percent, sentenceCase, wikiSection } from './lib/wiki-words';
import type { WikiArt, WikiSection, WikiTable, WikiTopic } from './wiki.models';

export const FLOOR_LOOT_SECTION_ID = 'floor-loot';

// ─── Words ───

/** Each theme as the page names it. */
export const LOOT_THEME_NAMES: Readonly<Record<LootTheme, string>> = {
    orchard: 'Orchard',
    highland: 'Highland',
    cavern: 'Cavern',
    shore: 'Shore',
    heat: 'Heat',
    mystic: 'Mystic',
    neutral: 'Neutral',
};

/** Each band as the page names it. */
export const LOOT_BAND_NAMES: Readonly<Record<LootBand, string>> = {
    beginner: 'Beginner',
    middle: 'Middle',
    late: 'Late',
    deep: 'Deep',
};

/** The words for a pile of Poké, which is not an item with a name of its own. */
export const POKE_PILE_NAME = 'Pile of Poké';

/** An item's name, or the Poké pile's words. */
export function lootItemName(itemId: string): string {
    return itemId === POKE_MONEY_ITEM_ID ? POKE_PILE_NAME : (getItemDef(itemId)?.name ?? itemId);
}

/**
 * The odds of one floor item as a table cell: a percentage, to a tenth down
 * to 1% and to a hundredth below it, so the rows can be compared down the
 * column (`chanceText`'s `1 in N` reads well alone, not in a column of 70).
 */
export function lootChance(odds: number): string {
    if (!(odds > 0)) return 'None';
    if (odds >= 0.01) return percent(odds);
    if (odds < 0.00005) return 'Under 0.01%';
    return `${(Math.round(odds * 10000) / 100).toFixed(2)}%`;
}

/** `dungeon levels 15–40`. */
export function bandLevels(range: LootBandRange): string {
    return `dungeon levels ${range.fromDL}–${range.toDL}`;
}

const bandRange = (band: LootBand): LootBandRange => LOOT_BAND_RANGES.find(range => range.band === band)!;

/** `Highland pool, Late band`. */
export function poolName(theme: LootTheme, band: LootBand): string {
    return `${LOOT_THEME_NAMES[theme]} pool, ${LOOT_BAND_NAMES[band]} band`;
}

/** `B3F`, `B1F–B8F`. */
export function floorRangeName(from: number, to: number): string {
    return from === to ? `B${from}F` : `B${from}F–B${to}F`;
}

/** Every Gummi of one type, by id: the 18 a band raises together. */
const TYPE_GUMMI_IDS: readonly string[] = Object.values(ITEM_REGISTRY)
    .filter(def => def.effect.kind === 'iq-gain' && def.effect.gummiType !== undefined)
    .map(def => def.id);

/** The names of `itemIds`, all the type Gummis together as one entry when every one is there. */
function groupNames(itemIds: readonly string[]): string[] {
    if (!TYPE_GUMMI_IDS.every(id => itemIds.includes(id))) return itemIds.map(lootItemName);
    return [
        ...itemIds.filter(id => !TYPE_GUMMI_IDS.includes(id)).map(lootItemName),
        `the ${TYPE_GUMMI_IDS.length} type Gummis`,
    ];
}

/** `×2: Apple and Big Apple. ×0.5: Gravelerock`: a row of multipliers, grouped by size. */
function multiplierWords(rows: readonly LootMultiplier[]): string {
    const groups = new Map<number, string[]>();
    for (const row of rows) groups.set(row.multiplier, [...(groups.get(row.multiplier) ?? []), row.itemId]);
    return [...groups].map(([multiplier, ids]) => `×${multiplier}: ${listAnd(groupNames(ids))}`).join('. ');
}

const dungeonName = (id: string): string => DUNGEON_REGISTRY.find(dungeon => dungeon.id === id)?.displayName ?? id;
const item = (itemId: string): WikiArt => ({ kind: 'item', itemId });

// ─── The draw ───

const MONEY = BALANCE.moneyPileChance;
const TREASURE_SHARE = BALANCE.floorLoot.treasureShare;

/** The treasure rows, the same on every floor: read off any key's draw. */
const TREASURE_ROWS = floorTileOdds(plainPoolKey('neutral', 'beginner')).filter(row => row.source === 'treasure');

export const FLOOR_TREASURE_TABLE: WikiTable = {
    caption: 'Treasure on every floor, per floor item',
    headings: ['Treasure', 'Chance per floor item'],
    rows: TREASURE_ROWS.map(row => [lootItemName(row.itemId), lootChance(row.odds)]),
    rowArt: TREASURE_ROWS.map(row => [item(row.itemId)]),
};

// ─── Themes and bands ───

export const LOOT_THEME_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'Loot themes, by the dungeon’s first landscape',
    headings: ['Theme', 'Landscapes', 'More common', 'Less common'],
    rows: LOOT_THEMES.map(theme => {
        const rows = themeMultipliers(theme);
        return [
            LOOT_THEME_NAMES[theme],
            sentenceCase(listAnd([...tagsOfTheme(theme)])),
            multiplierWords(rows.filter(row => row.multiplier > 1)) || 'Nothing',
            multiplierWords(rows.filter(row => row.multiplier < 1)) || 'Nothing',
        ];
    }),
};

/** What a band changes, in words: the items it never lays, then the ones it lays more or less of. */
export function bandChangeWords(band: LootBand): string {
    const rows = bandMultipliers(band);
    const never = rows.filter(row => row.multiplier === 0).map(row => lootItemName(row.itemId));
    const scaled = rows.filter(row => row.multiplier !== 0);
    const parts = [
        never.length > 0 ? `No ${listOr(never)}` : '',
        scaled.length > 0 ? multiplierWords(scaled) : '',
    ].filter(Boolean);
    return parts.length > 0 ? parts.join('. ') : 'Every item at its usual weight';
}

export const LOOT_BAND_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'Loot bands, by dungeon level',
    headings: ['Band', 'Dungeon levels', 'What changes'],
    rows: LOOT_BAND_RANGES.map(range => [
        LOOT_BAND_NAMES[range.band],
        `${range.fromDL}–${range.toDL}`,
        bandChangeWords(range.band),
    ]),
};

/** One band's six pools side by side: an item a row, a theme a column. */
export function bandPoolTable(band: LootBand): WikiTable {
    const rows = bandPoolRows(band);
    return {
        caption: `Every item in the ${LOOT_BAND_NAMES[band]} band’s pools (${bandLevels(bandRange(band))}), per floor item`,
        headings: ['Item', ...LOOT_THEMES.map(theme => LOOT_THEME_NAMES[theme])],
        rows: rows.map(row => [lootItemName(row.itemId), ...row.odds.map(lootChance)]),
        rowArt: rows.map(row => [item(row.itemId)]),
    };
}

// ─── Every dungeon ───

/**
 * `B1F–B8F: Blast Seed and Sleep Seed`, one run of floors after another,
 * neighbors that list the same merged; `None` when no floor has any.
 */
function perRange(ranges: readonly FloorLootRange[], names: (range: FloorLootRange) => readonly string[]): string {
    const runs: { from: number; to: number; words: string }[] = [];
    for (const range of ranges) {
        const words = listAnd([...names(range)]);
        const last = runs[runs.length - 1];
        if (last && last.words === words && last.to + 1 === range.from) last.to = range.to;
        else runs.push({ from: range.from, to: range.to, words });
    }
    const parts = runs.filter(run => run.words !== '').map(run => `${floorRangeName(run.from, run.to)}: ${run.words}`);
    return parts.length > 0 ? parts.join('. ') : 'None';
}

/** The dungeon's signature items, by floors. */
export function signatureWords(loot: DungeonFloorLoot): string {
    return perRange(loot.ranges, range => range.signatures.map(lootItemName));
}

/** The dungeon's lookalikes, by floors, each with its odds. */
export function lookalikeWords(loot: DungeonFloorLoot): string {
    return perRange(loot.ranges, range =>
        range.lookalikes.map(row => `${lootItemName(row.itemId)} (${lootChance(row.tileOdds)})`));
}

const DUNGEON_LOOT = allDungeonFloorLoot();

export const DUNGEON_LOOT_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'Every dungeon’s loot pool, signature items and lookalikes',
    headings: ['Dungeon', 'Pool', 'Signature items', 'Lookalikes'],
    rows: DUNGEON_LOOT.map(loot => [
        dungeonName(loot.dungeonId),
        `${poolName(loot.theme, loot.band)} (dungeon level ${loot.dungeonLevel})`,
        signatureWords(loot),
        lookalikeWords(loot),
    ]),
};

const SIGNATURE_DUNGEONS = DUNGEON_LOOT.filter(loot => loot.ranges.some(range => range.signatures.length > 0));

/** How many dungeons have their Explorers of Sky namesake's signature items on some floor. */
export const EOS_SIGNATURE_DUNGEON_COUNT = SIGNATURE_DUNGEONS.filter(loot => !hasOwnSignatures(loot.dungeonId)).length;

/** How many later dungeons have signature items of our own. */
export const OWN_SIGNATURE_DUNGEON_COUNT = SIGNATURE_DUNGEONS.filter(loot => hasOwnSignatures(loot.dungeonId)).length;

// ─── The walls ───

export const BURIED_TABLE: WikiTable = {
    caption: 'What a buried item turns out to be, in every dungeon',
    headings: ['Item', 'Chance per buried item'],
    rows: BURIED_ODDS.map(row => [lootItemName(row.itemId), lootChance(row.odds)]),
    rowArt: BURIED_ODDS.map(row => [item(row.itemId)]),
};

const BURIED_MONEY = BURIED_ODDS.find(row => row.itemId === POKE_MONEY_ITEM_ID)?.odds ?? 0;

// ─── The section ───

const bandTopic = (range: LootBandRange): WikiTopic => ({
    title: `${LOOT_BAND_NAMES[range.band]} band (${bandLevels(range)})`,
    paragraphs: [
        `The six pools of the ${LOOT_BAND_NAMES[range.band]} band, one column per theme. A chance here is per floor item, on a floor with no signature items or lookalikes, so the column adds up to what is left after the Poké piles and treasure.`,
    ],
    more: { table: bandPoolTable(range.band) },
});

export const FLOOR_LOOT_SECTION: WikiSection = {
    id: FLOOR_LOOT_SECTION_ID, title: 'Loot on dungeon floors',
    summary: 'What a dungeon’s floors can lay: its loot pool and the chance of every item in it, the treasure, the lookalikes and what lies buried in the walls.',
    inShort: [
        'Every dungeon draws its floor items from a pool set by its landscape and how deep in the game it is.',
        'The tables are read from the tables the floors are built from, so they always match the game.',
    ],
    sources: [
        'src/app/shared/lib/items/floor-loot-pool.ts',
        'src/app/shared/config/balance.config.ts',
        'src/app/shared/config/item-registry.ts',
        'src/app/shared/config/eos-signature-loot.generated.ts',
        'src/app/shared/config/late-signature-loot.config.ts',
        'src/app/shared/config/lookalike-loot.ts',
        'src/app/shared/config/buried-loot.config.ts',
        'src/app/features/dungeon/lib/dungeon-state.ts',
        'src/app/features/wiki/lib/floor-loot.ts',
    ],
    topics: [
        { title: 'What a floor item turns out to be', paragraphs: [
            `Every item lying on a floor is decided in up to four steps. First, ${percent(MONEY)} of them are piles of Poké, worth more deeper down. Of the rest, ${percent(TREASURE_SHARE)} are treasure: a Key or a deposit box, at the same odds in every dungeon.`,
            'On some floors of the dungeons named after Explorers of Sky dungeons, a few of what is left are lookalike items. Everything else is drawn from the dungeon’s own loot pool.',
            'The chances on this page are per floor item: 1% means about one item in a hundred lying on the floors. The items in a Monster House are drawn the same way. Kecleon’s wares in a floor shop are his own stock, not floor items.',
        ], table: FLOOR_TREASURE_TABLE,
        links: [
            wikiSection('treasure', 'Keys, sealed chambers and deposit boxes: what a box holds'),
            wikiSection(FLOOR_GENERATION_SECTION_ID, 'How many items a floor has at each dungeon level'),
        ] },
        { title: 'Which pool a dungeon uses', paragraphs: [
            'A dungeon’s pool is set by two things: its theme, from its first landscape (a forest is an orchard, a cave a cavern), and its band, from its dungeon level.',
            'A theme makes a few items more or less common than their usual weight. A band can make an item more or less common deeper down, or keep it off the floors altogether: an item a band leaves out is never on its floors, not merely rare.',
            `Every pool has at least a set amount of food in it, ${BALANCE.floorLoot.minBellyPerItemTile} Belly per floor item on average. A pool that would fall short gets a few extra Apples.`,
        ], table: LOOT_THEME_TABLE, extraTable: LOOT_BAND_TABLE },
        { title: 'Signature items and lookalikes', paragraphs: [
            `${EOS_SIGNATURE_DUNGEON_COUNT} dungeons named after an Explorers of Sky dungeon have signature items: on some or all of their floors, up to five of the items that dungeon lays far more often than most are ${BALANCE.floorLoot.signatureBoost} times as common.`,
            `${OWN_SIGNATURE_DUNGEON_COUNT} more dungeons late in the game have three signature items each, picked to suit the place, and these are ${BALANCE.floorLoot.signatureBoost} times as common on every floor.`,
            'Lookalike items lie only on the floors of the dungeons named after the Explorers of Sky dungeons that hold them, each at its own chance per floor item.',
            'The table below lists every dungeon with its pool, its signature items and its lookalikes, by floor.',
        ], more: { table: DUNGEON_LOOT_TABLE },
        links: [wikiSection('items', 'Items & effects: what each lookalike really does')] },
        ...LOOT_BAND_RANGES.map(bandTopic),
        { title: 'Buried in the walls', paragraphs: [
            `Some walls hide an item. What it is comes from one table in every dungeon, apart from the floor pools: ${percent(BURIED_MONEY)} of buried items are piles of Poké, and the rest lean toward vitamins, Gummis and the better seeds.`,
            'Breaking the wall brings the item out onto the floor. Specs that show buried items mark them on the minimap.',
        ], more: { table: BURIED_TABLE },
        links: [wikiSection(FLOOR_GENERATION_SECTION_ID, 'How many items a floor buries at each dungeon level')] },
    ],
};
