/**
 * The wiki's evolution and treasure pages, and the party trade against the
 * Post Vault (player report 2026-12-03: "how do I evolve my Eevee into a
 * Fairy type? … a Water Stone would work, but I don't know how to get
 * those").
 *
 * Every number and every list here is read from the code the game runs:
 * the evolution edges (`evolution.ts`, `PMD_EVOLUTIONS`), the treasure odds
 * (`TREASURE_RATES` and `itemSources`, `shared/lib/items/treasure-rates.ts`,
 * which `treasure-rates.spec.ts` holds to the real draws), the deposit boxes
 * and their pools (`deposit-box.ts`), the evolution-item bands, the party
 * trade rules (`item-trade.ts`) and the server's own vault rule
 * (`isVaultEligible` in `@singularity/pmd-contracts`, never the client's
 * `ItemDef.vaultEligible`). `wiki-treasure.content.spec.ts` holds the few
 * claims a table cannot carry to their sources.
 */
import {
    MARKET_CONFIG, MINT_SOURCES, POST_CREDIT_ITEMS, isVaultEligible,
} from '@singularity/pmd-contracts';
import type { TypeName } from '@pkmn/data';
import { BALANCE } from '../../shared/config/balance.config';
import { DEPOSIT_BOXES, type DepositBoxTier } from '../../shared/config/deposit-box.config';
import { DUNGEON_REGISTRY } from '../../shared/config/dungeon-registry';
import { chamberPlacements } from '../../shared/config/exclusive-items/exclusive-chamber-placements';
import { describeExclusiveEffect } from '../../shared/config/exclusive-items/exclusive-effect-text';
import { EXCLUSIVE_ITEMS_TABLE } from '../../shared/config/exclusive-items/exclusive-item-additions';
import type { EosExclusiveItem, ExclusiveSource } from '../../shared/config/exclusive-items/exclusive-item-source';
import { EVOLUTION_BANDS, type EvolutionBand } from '../../shared/config/evolution-band.config';
import { ITEM_REGISTRY, SEALED_KEY_ITEM_ID, getItemDef } from '../../shared/config/item-registry';
import { RANK_TIERS } from '../../shared/config/rank.config';
import { TREASURE_BOX } from '../../shared/config/treasure-box.config';
import { depositBoxPrizesFor } from '../../shared/lib/items/deposit-box';
import { TREASURE_BOX_PRIZES } from '../../shared/lib/items/treasure-box';
import { evolutionItemsInBand } from '../../shared/lib/items/evolution-bands';
import { isTradeable } from '../../shared/lib/items/item-trade';
import { TREASURE_RATES, importStallOdds, itemSources } from '../../shared/lib/items/treasure-rates';
import { pmdGenerations } from '../../shared/lib/pokemon-data/pmd-generations';
import { LUMINOUS_RIBBON_ID, evolutionTargets } from '../dungeon/lib/progression/evolution';
import { PMD_EVOLUTIONS, type EvoReq } from '../dungeon/lib/progression/pmd-evolution.generated';
import { evolutionLine } from './lib/evolution-line';
import { chanceText, listAnd, listOr, percent, sentenceCase, wikiSection } from './lib/wiki-words';
import type { WikiArt, WikiGalleryFigure, WikiSection, WikiTable, WikiTopic } from './wiki.models';

export const EVOLUTION_SECTION_ID = 'evolution';
export const TREASURE_SECTION_ID = 'treasure';

const dex = () => pmdGenerations.get(9);
const itemName = (id: string): string => getItemDef(id)?.name ?? id;
const dungeonName = (id: string): string => DUNGEON_REGISTRY.find(d => d.id === id)?.displayName ?? id;
const item = (itemId: string): WikiArt => ({ kind: 'item', itemId });
const species = (name: string): WikiArt => ({ kind: 'species', species: name });

// ─── Evolution ───

/** The words `evolutionLine` gives one step, `with a Water Stone`; null when the game has no such step. */
export function stepCondition(from: string, to: string): string | null {
    return evolutionLine(from)?.steps.find(step => step.from === from && step.to === to)?.condition ?? null;
}

/** `Eevee becomes Vaporeon with a Water Stone`. */
function stepSentence(from: string, to: string): string {
    return `${from} becomes ${to} ${stepCondition(from, to) ?? ''}`.trim();
}

/** Every Explorers of Sky requirement in the game, with the species it starts from. */
const EVO_REQS: readonly { from: string; req: EvoReq }[] = Object.entries(PMD_EVOLUTIONS).flatMap(
    ([id, reqs]) => reqs.map(req => ({ from: dex().species.get(id)?.name ?? id, req })),
);

/**
 * The examples in the table of evolution kinds, one pair each. Named here
 * (a registry cannot pick a good example), and `wiki-treasure.content.spec.ts`
 * holds each to the kind it stands for.
 */
export const EVOLUTION_KIND_EXAMPLES = {
    level: ['Charmander', 'Charmeleon'],
    iq: ['Azurill', 'Marill'],
    item: ['Pikachu', 'Raichu'],
    ribbon: ['Eevee', 'Sylveon'],
    iqRibbon: ['Eevee', 'Espeon'],
} as const;

/** The evolutions that also need a move: Explorers of Sky's own few. */
export const MOVE_EVOLUTIONS = EVO_REQS.filter(({ req }) => req.method === 'move')
    .map(({ from, req }) => ({ from, to: req.to, move: req.move ?? '', level: req.level }))
    .sort((a, b) => a.from.localeCompare(b.from));

const example = ([from, to]: readonly [string, string]): string => stepSentence(from, to);

export const EVOLUTION_KIND_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'What an evolution can need',
    headings: ['Kind', 'What it takes', 'For example'],
    rows: [
        ['Level', 'The Pokémon reaches a level.', example(EVOLUTION_KIND_EXAMPLES.level)],
        ['IQ', 'The Pokémon reaches an IQ. Feed it Gummis to raise it.', example(EVOLUTION_KIND_EXAMPLES.iq)],
        ['Evolution item', 'That one item in your bag. The Spring uses it up.', example(EVOLUTION_KIND_EXAMPLES.item)],
        ['Luminous Ribbon', 'A Luminous Ribbon in your bag, which the Spring uses up. A few also need an IQ.',
            `${example(EVOLUTION_KIND_EXAMPLES.ribbon)}. ${example(EVOLUTION_KIND_EXAMPLES.iqRibbon)}`],
        ['Move', 'The Pokémon knows one move, from a level on.',
            MOVE_EVOLUTIONS[0] ? stepSentence(MOVE_EVOLUTIONS[0].from, MOVE_EVOLUTIONS[0].to) : 'None'],
    ],
};

/** What one evolution needs, as a gallery tile shows it: the item it takes, if any. */
function evolutionArt(from: string, to: string): WikiArt[] {
    const id = dex().species.get(from)?.id;
    const req = id ? PMD_EVOLUTIONS[id]?.find(entry => entry.to === to) : undefined;
    if (req?.method === 'item' && req.item) return [item(req.item)];
    if (req?.method === 'iq' && req.needsRibbon) return [item(LUMINOUS_RIBBON_ID)];
    // No Explorers of Sky requirement: `evolution.ts`'s fallback, a level or the Luminous Ribbon.
    if (!req && !dex().species.get(to)?.evoLevel) return [item(LUMINOUS_RIBBON_ID)];
    return [];
}

const typesOf = (name: string): readonly TypeName[] => dex().species.get(name)?.types ?? [];

/** Eevee's evolutions, as the Luminous Spring offers them. */
export const EEVEE_EVOLUTIONS = evolutionTargets('Eevee').map(({ toSpecies }) => ({
    species: toSpecies,
    types: typesOf(toSpecies),
    condition: stepCondition('Eevee', toSpecies) ?? '',
}));

export const EEVEE_CHART: WikiGalleryFigure = {
    kind: 'gallery',
    caption: `Eevee’s ${EEVEE_EVOLUTIONS.length} evolutions at the Luminous Spring, each with its type and what it takes.`,
    tiles: EEVEE_EVOLUTIONS.map(evo => ({
        art: [species(evo.species), ...evolutionArt('Eevee', evo.species)],
        label: evo.species,
        detail: `${listAnd([...evo.types])} type. ${sentenceCase(evo.condition)}.`,
    })),
};

const SYLVEON = EEVEE_EVOLUTIONS.find(evo => evo.species === 'Sylveon');
const VAPOREON = EEVEE_EVOLUTIONS.find(evo => evo.species === 'Vaporeon');
/** `a Water Stone`, from `with a Water Stone`. */
const takes = (condition: string): string => condition.replace(/^with /, '');
const IQ_RIBBON_EEVEE = EEVEE_EVOLUTIONS.filter(evo => evo.condition.startsWith('at IQ'));

/**
 * Rockruff's forms, the evolutions the town clock's hour decides (owner
 * 2026-12-14; `evolutionHourOf`): each with its types and its window, as the
 * Luminous Spring offers them.
 */
export const ROCKRUFF_EVOLUTIONS = evolutionTargets('Rockruff').map(({ toSpecies }) => ({
    species: toSpecies,
    types: typesOf(toSpecies),
    condition: stepCondition('Rockruff', toSpecies) ?? '',
}));

export const ROCKRUFF_CHART: WikiGalleryFigure = {
    kind: 'gallery',
    caption: `Rockruff’s ${ROCKRUFF_EVOLUTIONS.length} forms of Lycanroc, each with its type and the hours it is open.`,
    tiles: ROCKRUFF_EVOLUTIONS.map(evo => ({
        art: [species(evo.species)],
        label: evo.species,
        detail: `${listAnd([...evo.types])} type. ${sentenceCase(evo.condition)}.`,
    })),
};

// ─── Evolution items ───

const EVOLUTION_ITEM_IDS: readonly string[] = Object.values(ITEM_REGISTRY)
    .filter(def => def.evolutionItem)
    .map(def => def.id);

/** Each band as the page names it. */
export const BAND_NAMES: Readonly<Record<EvolutionBand, string>> = {
    common: 'Common',
    special: 'Special',
    treasure: 'Treasure',
};

/** `Eevee into Vaporeon`, for every evolution `itemId` is the item of. */
function evolvesWith(itemId: string): string[] {
    return EVO_REQS.filter(({ req }) => req.method === 'item' && req.item === itemId).map(({ from, req }) =>
        `${from} into ${req.to}${req.gender === 'M' ? ' (male)' : req.gender === 'F' ? ' (female)' : ''}`);
}

/** The evolution items nothing evolves with yet. */
export const UNUSED_EVOLUTION_ITEMS: readonly string[] = EVOLUTION_ITEM_IDS
    .filter(id => evolvesWith(id).length === 0)
    .map(itemName)
    .sort((a, b) => a.localeCompare(b));

const boxName = (boxId: string): string => DEPOSIT_BOXES.find(box => box.id === boxId)?.name ?? boxId;
const withArticle = (name: string): string => `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;

/** The treasure a daily notice can pay on top of its reward (`board-treasure.ts`). */
const BOARD_TREASURE = BALANCE.evolutionItems;
const boardTreasureItems = (): readonly string[] =>
    BOARD_TREASURE.boardTreasureChance > 0 ? evolutionItemsInBand('treasure') : [];

/**
 * Where one item comes from, in words, read off `itemSources` (the Luminous
 * Spring's own list) plus the two sources it does not cover: a daily
 * notice's treasure, and a party trade.
 */
export function itemSourceLines(itemId: string): string[] {
    const sources = itemSources(itemId);
    const lines: string[] = [];
    if (sources.stallDungeons.length > 0) {
        lines.push(`Kecleon’s evolution stalls in ${listAnd(sources.stallDungeons.map(dungeonName))}`);
    }
    const floorBoxes = sources.boxes.filter(box => box.onFloors).map(box => boxName(box.boxId));
    const chamberOnly = sources.boxes.filter(box => !box.onFloors && box.inChambers).map(box => boxName(box.boxId));
    if (floorBoxes.length > 0) lines.push(`${sentenceCase(withArticle(listOr(floorBoxes)))}, on a floor or in a sealed chamber`);
    if (chamberOnly.length > 0) lines.push(`${sentenceCase(withArticle(listOr(chamberOnly)))}, from a sealed chamber`);
    const importBoxes = sources.boxes.filter(box => importStallOdds(box.boxId) > 0).map(box => boxName(box.boxId));
    if (importBoxes.length > 0) lines.push(`${sentenceCase(withArticle(listOr(importBoxes)))} bought at Pelipper’s Import stall, on some days`);
    if (sources.floor) lines.push('Lying on dungeon floors');
    if (sources.greenCounter) lines.push('The green Kecleon in the square, on some days');
    if (sources.importStall) lines.push('Pelipper’s Import stall, on some days');
    if (boardTreasureItems().includes(itemId)) {
        lines.push(`Now and then, a daily notice of ${BOARD_TREASURE.boardTreasureMinDifficulty} stars or more`);
    }
    if (isVaultEligible(itemId)) lines.push('Another player’s listing at the Trade Post');
    if (isTradeable(itemId)) lines.push('A trade with a friend in your party');
    return lines;
}

export const EVOLUTION_ITEM_TABLE: WikiTable = (() => {
    const rows = EVOLUTION_BANDS.flatMap(band => evolutionItemsInBand(band)
        .map(id => ({ id, band }))
        .sort((a, b) => itemName(a.id).localeCompare(itemName(b.id))));
    return {
        wholeWords: true,
        caption: 'Every evolution item, commonest first',
        headings: ['Item', 'Rarity', 'Evolves', 'Where to find it'],
        rows: rows.map(({ id, band }) => [
            itemName(id),
            BAND_NAMES[band],
            evolvesWith(id).join(', ') || 'Nothing yet',
            `${itemSourceLines(id).join('. ')}.`,
        ]),
        rowArt: rows.map(({ id }) => [item(id)]),
    };
})();

const stall = TREASURE_RATES.evolutionStall;
const { shallowLevel, deepLevel } = TREASURE_RATES.chamberBox.tier2Box;
const SHALLOW = `Dungeon level ${shallowLevel} or lower`;
const DEEP = `Dungeon level ${deepLevel} or higher`;

/** The tier-2 boxes and the bands each holds (`BALANCE.evolutionItems.tier2BoxBands`). */
const TIER2_BANDS = BALANCE.evolutionItems.tier2BoxBands;
const bandWords = (bands: readonly EvolutionBand[]): string => listOr(bands.map(band => BAND_NAMES[band].toLowerCase()));

export const EVOLUTION_STALL_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'Kecleon’s evolution stalls',
    headings: ['Rarity', 'Dungeons', 'A Kecleon stall there sells evolution items', 'Items on its shelf', 'Odds one item is on the shelf'],
    rows: (['common', 'special'] as const).map(band => [
        BAND_NAMES[band],
        listAnd(stall.dungeonsByBand[band].map(dungeonName)),
        percent(stall.stallShare),
        `${stall.stockSize.min} to ${stall.stockSize.max} of the ${stall.poolSize[band]}`,
        chanceText(stall.perItemPerEvolutionStall[band]),
    ]),
};

export const EVOLUTION_CHAMBER_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'Evolution items from one sealed chamber',
    headings: ['What the chamber holds', SHALLOW, DEEP],
    rows: [
        ...DEPOSIT_BOXES.filter(box => box.tier === 2).map(box => [
            `${box.name} (${bandWords(TIER2_BANDS[box.id as keyof typeof TIER2_BANDS] ?? [])} item)`,
            chanceText(TREASURE_RATES.chamberBox.byBox.shallow[box.id] ?? 0),
            chanceText(TREASURE_RATES.chamberBox.byBox.deep[box.id] ?? 0),
        ]),
        [`A ${itemName('water_stone')}, once Xatu opens the box`,
            chanceText(TREASURE_RATES.waterStone.perChamber.shallow), chanceText(TREASURE_RATES.waterStone.perChamber.deep)],
        [`${sentenceCase(withArticle(listOr(TREASURE_RATES.ribbonType.items.map(itemName))))}, once opened`,
            chanceText(TREASURE_RATES.ribbonType.perChamber.shallow), chanceText(TREASURE_RATES.ribbonType.perChamber.deep)],
    ],
    rowArt: [
        ...DEPOSIT_BOXES.filter(box => box.tier === 2).map(box => [item(box.id)]),
        [item('water_stone')],
        TREASURE_RATES.ribbonType.items.map(item),
    ],
};

// ─── The Luminous Ribbon ───

const ribbon = TREASURE_RATES.luminousRibbon;
const FIRST_RANK = RANK_TIERS[0];
const LAST_RANK = RANK_TIERS[RANK_TIERS.length - 1];

export const LUMINOUS_RIBBON_TABLE: WikiTable = {
    wholeWords: true,
    caption: `Odds of finding a ${itemName(LUMINOUS_RIBBON_ID)}`,
    headings: ['Where', 'Odds'],
    rows: [
        [`The green Kecleon’s stock for one day, or one paid refresh (${FIRST_RANK.name} rank)`, chanceText(ribbon.greenCounterByRankTier[FIRST_RANK.tier] ?? 0)],
        [`The same at ${LAST_RANK.name} rank, with its bigger stock`, chanceText(ribbon.greenCounterByRankTier[LAST_RANK.tier] ?? 0)],
        ['Pelipper’s Import stall, one day', chanceText(ribbon.importStallPerDay)],
        [`Opening one ${listOr(DEPOSIT_BOXES.filter(box => box.tier === 1).map(box => box.name))}`, chanceText(ribbon.perTier1Box)],
        ['One sealed chamber, once its box is opened', chanceText(ribbon.perChamber)],
        ['One item lying on a dungeon floor, once its box is opened', chanceText(ribbon.perFloorItemTile)],
    ],
};

// ─── Keys, sealed chambers and boxes ───

const loot = TREASURE_RATES.floorLoot;
/**
 * The server counts Keys and every deposit box as Post goods
 * (`isVaultEligible`), so Pelipper's Import stall can stock them. The page
 * says so, rather than "never sold", for as long as that list does.
 */
export const KEY_IMPORT_ODDS = importStallOdds(SEALED_KEY_ITEM_ID);
const boxImportOdds = (boxId: string): number => importStallOdds(boxId);
const TIER2_ON_IMPORT = DEPOSIT_BOXES.filter(box => box.tier === 2 && boxImportOdds(box.id) > 0);
const chamber = TREASURE_RATES.sealedChamber;

/** What one box can hold, in words. */
function boxHolds(boxId: string, tier: DepositBoxTier): string {
    const pool = depositBoxPrizesFor(boxId).length;
    if (tier === 2) {
        const bands = TIER2_BANDS[boxId as keyof typeof TIER2_BANDS] ?? [];
        return `One of ${pool} ${bandWords(bands)} evolution items`;
    }
    return tier === 3 ? `One of the ${pool} Mega stones` : `One of ${pool} rare items, listed below`;
}

export const BOX_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'The deposit boxes',
    headings: ['Box', 'Tier', 'Where it turns up', 'What is inside', 'Odds of each item inside'],
    rows: DEPOSIT_BOXES.map(box => [
        box.name,
        String(box.tier),
        sentenceCase(listAnd([
            ...(loot.boxPerItemTile[box.id] !== undefined ? ['rarely on dungeon floors'] : []),
            'in sealed chambers',
            ...(boxImportOdds(box.id) > 0 ? ['at Pelipper’s Import stall, some days'] : []),
        ])),
        boxHolds(box.id, box.tier),
        `1 in ${TREASURE_RATES.boxPrizes.poolSize[box.id]}`,
    ]),
    rowArt: DEPOSIT_BOXES.map(box => [item(box.id)]),
};

export const BOX_GALLERY: WikiGalleryFigure = {
    kind: 'gallery',
    caption: 'The Key, and the eight deposit boxes by tier, as they look in your bag.',
    tiles: [
        { art: [item(SEALED_KEY_ITEM_ID)], label: itemName(SEALED_KEY_ITEM_ID), detail: 'Opens one sealed staircase.' },
        ...DEPOSIT_BOXES.map(box => ({ art: [item(box.id)], label: box.name, detail: `Tier ${box.tier}.` })),
    ],
};

export const CHAMBER_BOX_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'Which box a sealed chamber holds',
    headings: ['Box', SHALLOW, DEEP],
    rows: DEPOSIT_BOXES.map(box => [
        `${box.name} (tier ${box.tier})`,
        chanceText(TREASURE_RATES.chamberBox.byBox.shallow[box.id] ?? 0),
        chanceText(TREASURE_RATES.chamberBox.byBox.deep[box.id] ?? 0),
    ]),
    rowArt: DEPOSIT_BOXES.map(box => [item(box.id)]),
};

/**
 * The Treasure Box (doc 88 §5): it has no tier and no chamber odds, so it is
 * in none of the tables above, and both pages that explain boxes say this.
 */
export const TREASURE_BOX_TEXT =
    `A ${TREASURE_BOX.name} has no tier. On an expedition, a foe your team knocks out sometimes leaves one (a ${percent(BALANCE.exclusiveItems.treasureBoxDropChance)} chance). A boss never does. It holds one of ${TREASURE_BOX_PRIZES.length} exclusive items, each of which helps one family of Pokémon just by being in your bag. ${percent(BALANCE.exclusiveItems.treasureBoxTeamShare)} of the time Xatu finds one that helps a Pokémon on your team, if there is any. Otherwise it can be any of them.`;

/** How boxes here differ from Explorers of Sky's. */
export const BOX_DIFFERENCE =
    `Only the ${TREASURE_BOX.name} holds exclusive items, as the boxes in Explorers of Sky do. A deposit box holds items you cannot find on a floor.`;

/**
 * The type items (doc 88 §8, EX-3): 18 families of a Silk, a Dust, a Gem and
 * a Globe, read off the source table by how each is obtained. No category
 * table lists an exclusive item yet (EX-4), so this topic is their page.
 */
const TYPE_ITEMS: readonly EosExclusiveItem[] = EXCLUSIVE_ITEMS_TABLE.filter(row => row.group === 'type');
const SILK_PLACES = new Map(chamberPlacements().map(({ item: name, dungeonId, floor }) => [name, `${dungeonName(dungeonId)}, B${floor}F`]));

/** The fewest stars of a daily job that can pay a Dust, as the table has it. */
const DUST_STARS = Math.min(...TYPE_ITEMS.flatMap(row =>
    row.sources.flatMap(source => (source.kind === 'job-reward' ? [source.minDifficulty] : []))));

/** One family's row: what each item is, and where the Silk lies or what the Gem and the Globe do. */
function typeFamilyRow(family: string): string[] {
    const from = (kind: ExclusiveSource['kind'], stars: number): EosExclusiveItem =>
        TYPE_ITEMS.find(row => row.family === family && row.stars === stars && row.sources.some(source => source.kind === kind))!;
    const withEffect = (row: EosExclusiveItem): string => `${row.name}: ${describeExclusiveEffect(row.effect)}`;
    const silk = from('locked-chamber', 1);
    return [
        'type' in silk.appliesTo ? silk.appliesTo.type : family,
        `${silk.name}: ${SILK_PLACES.get(silk.name)}`,
        from('job-reward', 1).name,
        withEffect(from('swap', 2)),
        withEffect(from('swap', 3)),
    ];
}

export const TYPE_ITEM_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'The four items of each type',
    headings: ['Type', 'Silk, and where it lies', 'Dust', 'Gem, and what it does', 'Globe, and what it does'],
    rows: [...new Set(TYPE_ITEMS.map(row => row.family))].map(typeFamilyRow),
};

const TYPE_ITEMS_TITLE = 'Type items: Silks, Dusts, Gems and Globes';

/** The boxes a floor can hold (`onFloors`), and the tier-2 ones among them. */
const FLOOR_BOXES = DEPOSIT_BOXES.filter(box => loot.boxPerItemTile[box.id] !== undefined);
const FLOOR_TIER2 = FLOOR_BOXES.filter(box => box.tier === 2);

/** The tier-1 pool, by name: the same for all three tier-1 boxes. */
const TIER1_PRIZES = depositBoxPrizesFor(DEPOSIT_BOXES.find(box => box.tier === 1)?.id ?? '').map(itemName);
const MEGA_STONE_COUNT = depositBoxPrizesFor(DEPOSIT_BOXES.find(box => box.tier === 3)?.id ?? '').length;

// ─── Party trade and the Post Vault ───

const MEGA_STONE_IDS = Object.values(ITEM_REGISTRY).filter(def => def.megaStone).map(def => def.id);
const KEYS_AND_BOXES = Object.values(ITEM_REGISTRY).filter(def => def.category === 'key' || def.category === 'box').map(def => def.id);
const onPost = (ids: readonly string[]): 'all' | 'none' | 'some' =>
    ids.every(isVaultEligible) ? 'all' : ids.some(isVaultEligible) ? 'some' : 'none';
const postWord = (ids: readonly string[]): string =>
    ({ all: 'Yes, from your Vault', none: 'Never', some: 'Some of them, from your Vault' })[onPost(ids)];
const tradeWord = (ids: readonly string[]): string =>
    ids.every(isTradeable) ? 'Yes' : ids.some(isTradeable) ? 'Some of them' : 'Never';

export const TRADE_VS_POST_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'A party trade or the Trade Post',
    headings: ['What', 'A party trade', 'Pelipper’s Trade Post'],
    rows: [
        ['Who with', 'A friend in your party', 'Any player, signed in and online'],
        ['What you can offer', 'Items from your bag', 'Only goods in your Post Vault, never your bag'],
        ['Evolution items', tradeWord(EVOLUTION_ITEM_IDS), postWord(EVOLUTION_ITEM_IDS)],
        ['Mega stones', tradeWord(MEGA_STONE_IDS), postWord(MEGA_STONE_IDS)],
        [itemName(LUMINOUS_RIBBON_ID), tradeWord([LUMINOUS_RIBBON_ID]), postWord([LUMINOUS_RIBBON_ID])],
        ['Keys, Link Boxes and deposit boxes', tradeWord(KEYS_AND_BOXES), postWord(KEYS_AND_BOXES)],
    ],
};

/** Where Vault goods come from (`MINT_SOURCES`), as the page names each. */
const MINT_WORDS: Readonly<Record<(typeof MINT_SOURCES)[number], string>> = {
    import: 'Buying from Pelipper’s Import stall',
    board: `A daily board job: Vault Poké worth ${percent(MARKET_CONFIG.postCreditRate)} of its reward, and at ${MARKET_CONFIG.postCreditItemDifficulty} stars or more one item (${listOr(POST_CREDIT_ITEMS.map(itemName))})`,
    rescue: `A rescue: ${MARKET_CONFIG.rescuePostCreditPoke} Vault Poké`,
    'coin-flip': `A winning daily coin flip: ${MARKET_CONFIG.coinFlipPostCreditPoke} Vault Poké`,
    raid: `The weekly raid: ${MARKET_CONFIG.raidPostCreditPoke.toLocaleString('en')} Vault Poké for the winners`,
    event: 'Events',
};

export const TRADE_VS_POST_TOPICS: readonly WikiTopic[] = [
    { title: 'A party trade or the Trade Post?', paragraphs: [
        'They are two different things. A party trade hands items from your bag to a friend. The Trade Post deals only in goods the server itself made and has held ever since, in your Post Vault.',
        'Nothing goes from your bag into the Vault, and that is on purpose. Your save lives on your device, and the server cannot check what is in it, so letting bag items in would let anyone make goods out of nothing and sell them to every player.',
        `Can I give my ${itemName(LUMINOUS_RIBBON_ID)} to Pelipper? Not from your bag. Trade it to a friend in your party instead.`,
    ], table: TRADE_VS_POST_TABLE,
    links: [wikiSection(EVOLUTION_SECTION_ID, 'Evolution items and where they come from')] },
    { title: 'How goods get into your Vault', paragraphs: [
        'Only the server puts goods in your Vault. They come from:',
    ], bullets: MINT_SOURCES.map(source => MINT_WORDS[source]),
    more: { paragraphs: [
        'Withdrawing a good moves it into your save for good. It cannot go back into the Vault.',
        ...(onPost(MEGA_STONE_IDS) === 'none' && onPost(EVOLUTION_ITEM_IDS) === 'none'
            ? ['Mega stones and evolution items are never on the Post, not even from the server: they are tied to your progress through the game.']
            : []),
    ] } },
];

// ─── Trade and friendship evolutions ───

/**
 * How the main series evolves `to`, when that is a trade or friendship
 * (@pkmn's `evoType`), in words; null for any other way.
 */
function tradeOrFriendship(to: string): string | null {
    const evolved = dex().species.get(to);
    if (evolved?.evoType === 'trade') {
        if (evolved.evoItem) return `Trade, holding ${withArticle(evolved.evoItem)}`;
        return evolved.evoCondition ? `Trade ${evolved.evoCondition}` : 'Trade';
    }
    if (evolved?.evoType === 'levelFriendship') {
        return evolved.evoCondition ? `High friendship, ${evolved.evoCondition}` : 'High friendship';
    }
    return null;
}

/**
 * Every evolution the main series does by trading or friendship, and what the
 * Luminous Spring takes instead (Discord #chat, 2026-12-04 to 12-06: wrong
 * answers for Haunter and the friendship evolutions spread there). Walked
 * over every species' Spring edges (`evolutionTargets`), so a row is an
 * evolution the game really has.
 */
export interface TradeFriendshipEvolution {
    from: string;
    to: string;
    /** `Trade, holding a Metal Coat`, `High friendship, at night`. */
    mainSeries: string;
    /** `with a Link Cable`, `at IQ 200`: the Spring's condition. */
    here: string;
}

export const TRADE_FRIENDSHIP_EVOLUTIONS: readonly TradeFriendshipEvolution[] = [...dex().species]
    .filter(species => species.num > 0)
    .flatMap(species => evolutionTargets(species.name).flatMap(({ toSpecies }): TradeFriendshipEvolution[] => {
        const mainSeries = tradeOrFriendship(toSpecies);
        return mainSeries
            ? [{ from: species.name, to: toSpecies, mainSeries, here: stepCondition(species.name, toSpecies) ?? '' }]
            : [];
    }))
    .sort((a, b) => (dex().species.get(a.from)?.num ?? 0) - (dex().species.get(b.from)?.num ?? 0) || a.to.localeCompare(b.to));

export const TRADE_FRIENDSHIP_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'Trade and friendship evolutions, and what they take here',
    headings: ['Pokémon', 'Evolves into', 'In the main series', 'At the Luminous Spring'],
    rows: TRADE_FRIENDSHIP_EVOLUTIONS.map(row => [row.from, row.to, row.mainSeries, sentenceCase(row.here)]),
    rowArt: TRADE_FRIENDSHIP_EVOLUTIONS.map(row => [species(row.from)]),
};

/**
 * One example of each way a trade or friendship evolution is met here, named
 * because a registry cannot pick a good one; `wiki-treasure.content.spec.ts`
 * holds each to the kind it stands for.
 */
export const TRADE_FRIENDSHIP_EXAMPLES = {
    linkCable: ['Haunter', 'Gengar'],
    heldItem: ['Onix', 'Steelix'],
    friendship: ['Golbat', 'Crobat'],
    ribbon: ['Woobat', 'Swoobat'],
} as const;

// ─── The sections ───

export const EVOLUTION_SECTION: WikiSection = {
    id: EVOLUTION_SECTION_ID, title: 'Evolution & evolution items',
    summary: 'How a Pokémon evolves at the Luminous Spring, what each evolution needs, and where to find evolution items and the Luminous Ribbon.',
    inShort: [
        'Pokémon evolve only at a Luminous Spring: the one in town, or, for a usual form becoming a regional one, the Spring in that form’s region. Bring what the evolution needs in your bag.',
        SYLVEON && VAPOREON
            ? `Moves never matter for Eevee: ${takes(VAPOREON.condition)} gives Vaporeon, and ${takes(SYLVEON.condition)} gives Sylveon.`
            : 'Moves never matter for Eevee: each of its evolutions takes an item, an IQ or a Luminous Ribbon.',
    ],
    sources: [
        'src/app/features/dungeon/lib/progression/evolution.ts',
        'src/app/features/dungeon/lib/progression/pmd-evolution.generated.ts',
        'src/app/features/dungeon/lib/progression/regional-evolution.ts',
        'src/app/features/town/scenes/region/region-maps.ts',
        'src/app/features/town/ui/dialog/luminous-spring-dialog/luminous-spring-dialog.component.ts',
        'src/app/shared/config/evolution-band.config.ts',
        'src/app/shared/config/shops/evolution-stall.config.ts',
        'src/app/shared/lib/items/treasure-rates.ts',
        'src/app/shared/lib/items/board-treasure.ts',
    ],
    topics: [
        { title: 'The Luminous Spring', paragraphs: [
            'Pokémon evolve at the Luminous Spring in town, never in a dungeon. It lists every evolution your Pokémon can take now, and what the others still need.',
            'Every Pokémon’s own evolution is in the Pokédex under Where Pokémon live: on its row, and on its card when you search for it.',
            'An item the evolution needs must be in your bag, not in Kangaskhan’s storage. The Spring uses it up.',
            'Evolving keeps your moves, experience and party slot, and a shiny stays shiny.',
            'Three regions keep a Luminous Spring of their own, where a Pokémon can take a regional form instead of the usual one: Alolan forms at Saltlight, Hisuian forms at Skyreach Steps and Galarian forms at Harrowfield. Each takes what the usual form takes, and you choose which form there. See Regional forms under Where Pokémon live.',
        ], table: EVOLUTION_KIND_TABLE,
        more: { paragraphs: [
            `Only ${MOVE_EVOLUTIONS.length} evolutions need a move: ${listAnd(MOVE_EVOLUTIONS.map(evo => `${evo.from} (${evo.move}${evo.level ? `, from level ${evo.level}` : ''})`))}. No other evolution looks at moves.`,
        ] },
        difference: 'Trading and friendship never matter, and the time of day matters only for Rockruff (see Rockruff and the hour). A trade or friendship evolution takes something else instead: see the next topic. Any other evolution Explorers of Sky did not have that is not by level takes a Luminous Ribbon.',
        links: [wikiSection('where-pokemon-live', 'Every Pokémon’s evolution: search it, or browse the Pokédex')] },
        { title: 'Trade and friendship evolutions', paragraphs: [
            `Nothing here needs a trade or friendship. ${sentenceCase(example(TRADE_FRIENDSHIP_EXAMPLES.linkCable))}: the Link Cable stands in for the trade.`,
            `A trade that needed a held item takes that item: ${example(TRADE_FRIENDSHIP_EXAMPLES.heldItem)}.`,
            `Friendship becomes IQ: ${example(TRADE_FRIENDSHIP_EXAMPLES.friendship)}. Feed it Gummis to raise its IQ.`,
            `A later Pokémon’s trade or friendship evolution takes a Luminous Ribbon: ${example(TRADE_FRIENDSHIP_EXAMPLES.ribbon)}. So do a few older ones. The table lists every one.`,
        ], table: TRADE_FRIENDSHIP_TABLE },
        { title: 'Eevee’s evolutions', paragraphs: [
            ...(SYLVEON ? [`Sylveon is the ${listAnd([...SYLVEON.types])} type, and it takes ${takes(SYLVEON.condition)}. Its moves play no part here, unlike the main series, where it needs a Fairy-type move.`] : []),
            ...(IQ_RIBBON_EEVEE.length > 0 ? [`${listAnd(IQ_RIBBON_EEVEE.map(evo => evo.species))} each evolve ${IQ_RIBBON_EEVEE[0].condition}, at any time of day. When more than one is open, you choose at the Spring.`] : []),
            'Every other one takes its own evolution item. See the table below for where to find each.',
        ], figure: EEVEE_CHART },
        { title: 'Rockruff and the hour', paragraphs: [
            `Rockruff evolves into the Lycanroc of the hour on the town clock, the clock the sky in town follows: ${listAnd(ROCKRUFF_EVOLUTIONS.map(evo => `${evo.species} ${evo.condition}`))}.`,
            'The Luminous Spring lists all three forms with their hours written out in your own time, and says what time it is on the town clock. Only the form whose hours it is now can be picked, so to get Lycanroc-Midnight, bring a Rockruff of the right level to the Spring at night on the town clock.',
            'A Lycanroc\'s form is permanent: the form a Rockruff evolves into is the one it keeps, so choose the hour before you evolve it.',
            'A Lycanroc you already had before this rule came in may change once, free, into the form of the hour at the Luminous Spring: bring it at night on the town clock and it may become Lycanroc-Midnight. Its level, moves, IQ, held item and nickname stay the same, and after that one change its form is permanent too.',
        ], difference: 'In the main series only a Rockruff with Own Tempo becomes Dusk Form, in one evening hour. Here any Rockruff can, for the whole dusk.',
        figure: ROCKRUFF_CHART },
        { title: 'Evolution items', paragraphs: [
            `There are ${EVOLUTION_ITEM_IDS.length} evolution items, in three rarities: ${listAnd(EVOLUTION_BANDS.map(band => `${evolutionItemsInBand(band).length} ${BAND_NAMES[band].toLowerCase()}`))}.`,
            'No counter in town sells them, they never lie loose on a floor, and the Post Vault never carries them. They come from dungeons, deposit boxes and friends.',
        ], table: EVOLUTION_ITEM_TABLE,
        ...(UNUSED_EVOLUTION_ITEMS.length > 0 ? {
            note: `Nothing evolves with ${listOr(UNUSED_EVOLUTION_ITEMS.map(name => withArticle(name)))} yet. ${listAnd(IQ_RIBBON_EEVEE.map(evo => evo.species))} take a Luminous Ribbon.`,
        } : {}) },
        { title: 'Where evolution items come from', bullets: [
            `Kecleon’s evolution stalls. In ${listAnd(stall.dungeonsByBand.common.map(dungeonName))}, ${percent(stall.stallShare)} of Kecleon’s stalls on a floor sell common evolution items instead of the usual goods. In ${listAnd(stall.dungeonsByBand.special.map(dungeonName))} they sell special ones. Which floor has one, and what is on its shelf, is a roll, so a hunt can take more than one trip.`,
            `A tier-2 deposit box from a sealed chamber${FLOOR_TIER2.length > 0 ? `, or ${withArticle(listOr(FLOOR_TIER2.map(box => box.name)))} lying on a floor` : ''}. ${sentenceCase(listAnd(DEPOSIT_BOXES.filter(box => box.tier === 2).map(box => `a ${box.name} holds a ${bandWords(TIER2_BANDS[box.id as keyof typeof TIER2_BANDS] ?? [])} item`)))}. Deeper floors hold more Shiny and Deluxe Boxes. See Keys, sealed chambers & deposit boxes.`,
            ...(boardTreasureItems().length > 0 ? [`A daily notice of ${BOARD_TREASURE.boardTreasureMinDifficulty} stars or more pays ${withArticle(listOr(boardTreasureItems().map(itemName)))} on top of its reward ${percent(BOARD_TREASURE.boardTreasureChance)} of the time. The board shows it before you take the job.`] : []),
            ...(TIER2_ON_IMPORT.length > 0 ? [`A deposit box from Pelipper’s Import stall. It stocks each box on ${chanceText(boxImportOdds(TIER2_ON_IMPORT[0].id))} of days, and a ${listOr(TIER2_ON_IMPORT.map(box => box.name))} bought there holds an evolution item like one from a chamber.`] : []),
            'A trade with a friend in your party.',
        ], table: EVOLUTION_STALL_TABLE, extraTable: EVOLUTION_CHAMBER_TABLE,
        links: [wikiSection(TREASURE_SECTION_ID, 'Keys, sealed chambers & deposit boxes'), wikiSection('trading-rescues', 'Trading & the Trade Post')] },
        { title: 'The Luminous Ribbon', paragraphs: [
            `The ${itemName(LUMINOUS_RIBBON_ID)} stands in for every evolution that has no item of its own here, and for the evolutions that need an IQ and a ribbon. The Spring uses one up each time. You can get one from:`,
        ], bullets: itemSourceLines(LUMINOUS_RIBBON_ID), table: LUMINOUS_RIBBON_TABLE },
    ],
};

export const TREASURE_SECTION: WikiSection = {
    id: TREASURE_SECTION_ID, title: 'Keys, sealed chambers & deposit boxes',
    summary: 'A Key opens a sealed staircase, the chamber behind it holds a deposit box, and Xatu opens boxes for you. Here are the odds.',
    inShort: [
        KEY_IMPORT_ODDS > 0
            ? 'Keys are rare floor finds. Kecleon never sells them and you cannot trade one in a party, but Pelipper’s Import stall stocks one now and then.'
            : 'Keys are rare floor finds, never sold, and cannot be traded. One Key opens one sealed staircase.',
        'Carry a deposit box out of the dungeon and Xatu in the square opens it for free.',
    ],
    sources: [
        'src/app/shared/config/deposit-box.config.ts',
        'src/app/shared/lib/items/deposit-box.ts',
        'src/app/shared/config/treasure-box.config.ts',
        'src/app/shared/lib/items/treasure-box.ts',
        'src/app/shared/lib/dungeon-detour/dungeon-detour.ts',
        'src/app/shared/config/exclusive-items/exclusive-chamber-placements.ts',
        'src/app/shared/config/exclusive-items/exclusive-effect-text.ts',
        'src/app/features/dungeon/lib/secret-room/exclusive-chamber.ts',
        'src/app/features/town/lib/missions/board-dust.ts',
        'src/app/features/town/lib/swap-shop/swap-shop.ts',
        'src/app/shared/lib/items/treasure-rates.ts',
        'src/app/features/town/ui/dialog/appraisal-dialog/appraisal-dialog.component.ts',
    ],
    topics: [
        { title: 'Keys', paragraphs: [
            `A ${itemName(SEALED_KEY_ITEM_ID)} opens one sealed staircase and is used up. Keys lie on dungeon floors, rarely: about ${chanceText(loot.keyPerItemTile)} items on a floor is one.`,
            KEY_IMPORT_ODDS > 0
                ? `Kecleon never sells them, and you cannot hand one to a friend in a party. The server does count Keys as Post goods, though: Pelipper’s Import stall stocks one on ${chanceText(KEY_IMPORT_ODDS)} of days, and a Key in your Vault can be listed at the Trade Post.`
                : 'Kecleon never sells them, and they cannot be traded, not even in a party, and not at the Trade Post.',
        ], figure: BOX_GALLERY },
        { title: 'Sealed staircases', paragraphs: [
            `About ${percent(chamber.perFloor)} of floors have a sealed staircase: a way down you can see, with a lock on it. Step onto it with a Key in your bag and the game asks whether to use it.`,
            `It leads to a sealed chamber: a room with one deposit box and ${chamber.itemsBesideBox} other items. The stairs out of it take you on to the next floor, as the plain stairs would.`,
            'Without a Key it stays shut, so keep the one you find for the next sealed staircase.',
            `Some floors always have one on an expedition: each floor named in the table under “${TYPE_ITEMS_TITLE}”, and each floor where a legendary Pokémon’s item lies. The item is in the chamber on every visit, beside the deposit box.`,
        ], table: CHAMBER_BOX_TABLE,
        more: { paragraphs: [
            `The tier is the same at every depth: tier 1 ${percent(TREASURE_RATES.chamberBox.byTier[1])}, tier 2 ${percent(TREASURE_RATES.chamberBox.byTier[2])} and tier 3 ${percent(TREASURE_RATES.chamberBox.byTier[3])}. Only which tier-2 box it is changes with the dungeon’s level, moving evenly between level ${shallowLevel} and level ${deepLevel}.`,
        ] } },
        { title: 'Deposit boxes', paragraphs: [
            'You cannot open a box yourself. Carry it out of the dungeon, and Xatu in the square opens it for free. He will not open one while your bag is full.',
            'Inside is one item, drawn evenly from what that box can hold.',
            TREASURE_BOX_TEXT,
        ], table: BOX_TABLE,
        more: { bullets: [
            `A tier-1 box holds one of: ${listAnd(TIER1_PRIZES)}.`,
            ...DEPOSIT_BOXES.filter(box => box.tier === 2).map(box =>
                `A ${box.name} holds one of: ${listAnd(depositBoxPrizesFor(box.id).map(itemName))}.`),
            `A tier-3 box holds any of the ${MEGA_STONE_COUNT} Mega stones.`,
            `On a floor, about ${chanceText(loot.anyBoxPerItemTile)} items is a box: ${withArticle(listOr(FLOOR_BOXES.map(box => box.name)))}. The others are never found lying there.`,
        ] },
        difference: BOX_DIFFERENCE },
        { title: TYPE_ITEMS_TITLE, paragraphs: [
            `Each of the ${TYPE_ITEM_TABLE.rows.length} types has four items of its own. They work just by being in your bag, and no Pokémon holds them. Each one helps every Pokémon of its type on your team, even one with a second type. Different items add up, but a second copy of the same item adds nothing.`,
            'A Silk or a Dust raises two stats, and its Info says which. The table says what each Gem and Globe does.',
        ], bullets: [
            'A Silk lies in a sealed chamber, on the one floor the table names. On an expedition that floor always has a sealed staircase, so bring a Key.',
            `A Dust is an extra on some daily jobs of ${DUST_STARS} stars or more, and the notice shows it before you take the job. Jobs that already bring an Egg, a treasure or a new teammate never have one, and neither do jobs from a Pokémon that has Treasure Box items of its own. About ${percent(BALANCE.exclusiveItems.boardDustChance)} of the rest do, and it can be the Dust of any type.`,
            'Croagunk’s Swap Shop in the square gives a Gem for two items, the Silk and the Dust of its type. It gives a Globe for three, the Silk, the Dust and the Gem. He keeps what you hand over and asks for no Poké.',
        ], table: TYPE_ITEM_TABLE },
    ],
};
