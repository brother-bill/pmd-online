/**
 * The wiki's exclusive items page (doc 88 §8, EX-4d): what they do, where
 * each kind comes from, the four items of each type, and the items of each
 * line of Pokémon.
 *
 * Both tables are built from `EXCLUSIVE_ITEMS_TABLE` and list an item only
 * when it is built (`exclusiveItemStatuses`) and something in the game hands
 * it out (`hasLiveSource`), so they grow as items land, with no edit here.
 * Every number is read from the code that uses it. A legendary Pokémon's
 * item is in neither table: the page says in words that chambers hold them.
 * `wiki-exclusive.content.spec.ts` holds all of it to its sources.
 */
import { BALANCE } from '../../shared/config/balance.config';
import { DUNGEON_REGISTRY } from '../../shared/config/dungeon-registry';
import { builtChamberPlacements } from '../../shared/config/exclusive-items/exclusive-chamber-placements';
import { describeExclusiveEffect } from '../../shared/config/exclusive-items/exclusive-effect-text';
import { EXCLUSIVE_ITEMS_TABLE } from '../../shared/config/exclusive-items/exclusive-item-additions';
import { EXCLUSIVE_ITEMS_BY_ID, exclusiveItemId } from '../../shared/config/exclusive-items/exclusive-item-id';
import type { EosExclusiveItem, ExclusiveSource } from '../../shared/config/exclusive-items/exclusive-item-source';
import { exclusiveItemStatuses } from '../../shared/config/exclusive-items/exclusive-items-status';
import { TREASURE_BOX } from '../../shared/config/treasure-box.config';
import { gameSpeciesName } from '../../shared/lib/items/exclusive-item-helps';
import { TREASURE_BOX_PRIZES } from '../../shared/lib/items/treasure-box';
import { pmdGenerations } from '../../shared/lib/pokemon-data/pmd-generations';
import { SWAP_RECIPES, offeredSwaps } from '../town/lib/swap-shop/swap-shop';
import { listAnd, percent, wikiSection } from './lib/wiki-words';
import type { WikiSection, WikiTable } from './wiki.models';

export const EXCLUSIVE_SECTION_ID = 'exclusive-items';

const dungeonName = (id: string): string => DUNGEON_REGISTRY.find(d => d.id === id)?.displayName ?? id;

// ─── Which items the tables list ───

const BUILT = new Set(exclusiveItemStatuses().filter(({ status }) => status !== 'not-started').map(({ name }) => name));
/** Each chamber item's place, as the dungeon lays it. */
const CHAMBER_PLACES = new Map(builtChamberPlacements().map(({ item, dungeonId, floor }) => [item, `${dungeonName(dungeonId)}, B${floor}F`]));
const BOX_ITEMS = new Set(TREASURE_BOX_PRIZES.map(prize => prize.itemId));
/** Croagunk's offers today, by the bag id of what each gives. */
const OFFERS = new Map(offeredSwaps().map(recipe => [recipe.outputId, recipe]));

/**
 * Whether something in the game hands the item out today: the list each
 * source's own code reads, never the source table's word for it. A named
 * swap also needs every item it takes to be one a player can get.
 */
function hasLiveSource(row: EosExclusiveItem): boolean {
    return row.sources.some(source => {
        const id = exclusiveItemId(row.name);
        switch (source.kind) {
            case 'locked-chamber': return CHAMBER_PLACES.has(row.name);
            case 'treasure-box': return BOX_ITEMS.has(id);
            case 'swap-any': return OFFERS.get(id)?.kind === 'any';
            case 'swap': {
                const offer = OFFERS.get(id);
                return offer?.kind === 'named' && offer.inputs.every(input => {
                    const paid = EXCLUSIVE_ITEMS_BY_ID.get(input);
                    return paid !== undefined && isListed(paid);
                });
            }
            // A daily job pays any Dust, and a hatchling brings any Egg item, that is built.
            case 'job-reward': case 'egg': return true;
            case 'special-episode': return false;
        }
    });
}

/** Whether a table may name the item: built, and a player can get it. */
function isListed(row: EosExclusiveItem): boolean {
    return BUILT.has(row.name) && hasLiveSource(row);
}

const withEffect = (row: EosExclusiveItem): string => `${row.name}: ${describeExclusiveEffect(row.effect)}`;
/** A cell for an item that exists but cannot be had. */
const NOT_YET = 'Not yet';

// ─── The type items ───

/** The type items (doc 88 §8, EX-3): 18 families of a Silk, a Dust, a Gem and a Globe, told apart by how each is obtained. */
const TYPE_ITEMS: readonly EosExclusiveItem[] = EXCLUSIVE_ITEMS_TABLE.filter(row => row.group === 'type');

/** The fewest stars of a daily job that can pay a Dust, as the table has it. */
const DUST_STARS = Math.min(...TYPE_ITEMS.flatMap(row =>
    row.sources.flatMap(source => (source.kind === 'job-reward' ? [source.minDifficulty] : []))));

/** One family's row: what each item is, and where the Silk lies or what the Gem and the Globe do. */
function typeFamilyRow(family: string): string[] {
    const rows = TYPE_ITEMS.filter(row => row.family === family);
    const cell = (kind: ExclusiveSource['kind'], stars: number, words: (row: EosExclusiveItem) => string): string => {
        const row = rows.find(r => r.stars === stars && r.sources.some(source => source.kind === kind));
        return row && isListed(row) ? words(row) : NOT_YET;
    };
    const { appliesTo } = rows[0];
    return [
        'type' in appliesTo ? appliesTo.type : family,
        cell('locked-chamber', 1, row => `${row.name}: ${CHAMBER_PLACES.get(row.name)}`),
        cell('job-reward', 1, row => row.name),
        cell('swap', 2, withEffect),
        cell('swap', 3, withEffect),
    ];
}

export const TYPE_ITEM_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'The four items of each type',
    headings: ['Type', 'Silk, and where it lies', 'Dust', 'Gem, and what it does', 'Globe, and what it does'],
    rows: [...new Set(TYPE_ITEMS.map(row => row.family))].map(typeFamilyRow),
};

export const TYPE_ITEMS_TITLE = 'Type items: Silks, Dusts, Gems and Globes';

// ─── The species lines ───

const SPECIES_ITEMS: readonly EosExclusiveItem[] = EXCLUSIVE_ITEMS_TABLE.filter(row => row.group === 'species');
const dexNumber = (species: string): number => pmdGenerations.get(9).species.get(species)?.num ?? Number.MAX_SAFE_INTEGER;

/** Who an item helps, by this game's names: the Unown letters are one Pokémon here. */
function helps(row: EosExclusiveItem): string[] {
    const species = 'species' in row.appliesTo ? row.appliesTo.species : [];
    return [...new Set(species.map(gameSpeciesName))].sort((a, b) => dexNumber(a) - dexNumber(b) || a.localeCompare(b));
}

/**
 * The line an item is filed under: its own family's, or, for an item swapped
 * from another family's three (Hitmonlee's, from Tyrogue's), that family's.
 */
function lineOf(row: EosExclusiveItem): string {
    const swap = row.sources.find(source => source.kind === 'swap');
    const base = swap?.kind === 'swap' ? SPECIES_ITEMS.find(other => other.name === swap.inputs[0]) : undefined;
    return gameSpeciesName((base ?? row).family);
}

interface SpeciesLine {
    readonly name: string;
    readonly helps: readonly string[];
    /** Every item of the line, the ones nobody can get yet included. */
    readonly items: readonly EosExclusiveItem[];
}

/** Every line, by the Pokédex number of the first Pokémon it helps, so a family of evolutions stays together. */
const SPECIES_LINES: readonly SpeciesLine[] = (() => {
    const lines = new Map<string, EosExclusiveItem[]>();
    for (const row of SPECIES_ITEMS) lines.set(lineOf(row), [...(lines.get(lineOf(row)) ?? []), row]);
    return [...lines].map(([name, items]): SpeciesLine => ({
        name,
        // The found items help the whole line; a split evolution's 3★ item helps only its own.
        helps: helps(items.find(row => row.stars === 1) ?? items[0]),
        items,
    })).sort((a, b) => dexNumber(a.helps[0]) - dexNumber(b.helps[0]) || dexNumber(a.name) - dexNumber(b.name) || a.name.localeCompare(b.name));
})();

/** One cell: the line's items of one kind, `None` when it has none and `Not yet` when none can be had. */
function lineCell(line: SpeciesLine, kind: ExclusiveSource['kind'], stars: number): string {
    const rows = line.items.filter(row => row.stars === stars && row.sources.some(source => source.kind === kind));
    if (rows.length === 0) return 'None';
    const listed = rows.filter(isListed).map(row => {
        const only = helps(row);
        const who = only.join() === line.helps.join() ? '' : ` (only ${listAnd(only)})`;
        return `${row.name}${who}: ${describeExclusiveEffect(row.effect)}`;
    });
    return listed.length > 0 ? listed.join('. ') : NOT_YET;
}

/** How many exclusive items of any kind buy a single 3★ item. */
const ANY_COUNT = Math.max(...SWAP_RECIPES.flatMap(recipe => (recipe.kind === 'any' ? [recipe.count] : [])));

const LISTED_LINES = SPECIES_LINES.filter(line => line.items.some(isListed));
const hasListed = (line: SpeciesLine, kind: ExclusiveSource['kind']): boolean =>
    line.items.some(row => isListed(row) && row.sources.some(source => source.kind === kind));
const BOX_LINES = LISTED_LINES.filter(line => hasListed(line, 'treasure-box'));
const ANY_LINES = LISTED_LINES.filter(line => hasListed(line, 'swap-any'));

export const SPECIES_LINE_TABLE: WikiTable = {
    wholeWords: true,
    caption: 'The items of each line of Pokémon',
    headings: [
        'Line', 'Helps', `1★ items, from a ${TREASURE_BOX.name}`, '2★ item, for those two', '3★ item, for those three',
        `3★ item, for any ${ANY_COUNT} exclusive items`,
    ],
    rows: LISTED_LINES.map(line => [
        line.name,
        listAnd(line.helps),
        lineCell(line, 'treasure-box', 1),
        lineCell(line, 'swap', 2),
        lineCell(line, 'swap', 3),
        lineCell(line, 'swap-any', 3),
    ]),
};

/** `Eevee’s 2★ and 3★ items`, for each line with items nobody can get yet. */
const MISSING_ITEMS: readonly string[] = SPECIES_LINES.flatMap(line => {
    const stars = [...new Set(line.items.filter(row => !isListed(row)).map(row => row.stars))].sort();
    return stars.length > 0 ? [`${line.name}’s ${listAnd(stars.map(n => `${n}★`))} items`] : [];
});

// ─── The section ───

const EXCLUSIVE = BALANCE.exclusiveItems;

export const EXCLUSIVE_SECTION: WikiSection = {
    id: EXCLUSIVE_SECTION_ID, title: 'Exclusive items',
    summary: 'Items that help one type or one line of Pokémon just by being in your bag: what they do, where each kind comes from, and who has which.',
    inShort: [
        'Keep an exclusive item in your bag and it helps the Pokémon it was made for. Different items add up, but a second copy does nothing.',
        'You find the 1★ items in dungeons and on daily jobs, and Croagunk on the Guild Grounds swaps them for rarer ones.',
    ],
    sources: [
        'src/app/shared/config/exclusive-items/exclusive-item-additions.ts',
        'src/app/shared/config/exclusive-items/exclusive-items-status.ts',
        'src/app/shared/config/exclusive-items/exclusive-chamber-placements.ts',
        'src/app/shared/config/exclusive-items/exclusive-effect-text.ts',
        'src/app/features/dungeon/lib/exclusive/exclusive-bag-hook.ts',
        'src/app/features/dungeon/lib/secret-room/exclusive-chamber.ts',
        'src/app/features/town/lib/missions/board-dust.ts',
        'src/app/shared/lib/items/treasure-box.ts',
        'src/app/features/town/lib/swap-shop/swap-shop.ts',
        'src/app/features/town/lib/eggs/egg-hatch.ts',
    ],
    topics: [
        { title: 'What exclusive items do', paragraphs: [
            'An exclusive item works in a dungeon just by being in your bag. No Pokémon holds it, and you never use it or throw it. One left in storage or stuck by a Sticky Trap does nothing, and none of them work in a dojo bout or a friendly spar.',
        ], bullets: [
            'A type item helps every Pokémon of its type on your team.',
            'A species item helps the Pokémon it was made for, often a whole line of evolutions.',
            'An Egg item helps only the Pokémon that hatched with it.',
            'Different items add up. A second copy of the same item does nothing.',
            'In a party, the items in every player’s bag help the whole team, but an Egg item still helps only its own Pokémon. The same item in two bags counts once.',
            'They are never sold or traded. No shop buys or sells them, you cannot hand one to a friend in your party, and they never go on the Trade Post.',
            `You can lose them. If your team is defeated and no rescue comes, ${percent(BALANCE.collapseItemLossPct)} of every stack in the bag is lost, rounded against you. Exclusive items do not stack, so every one in the bag is lost. Those in storage are safe.`,
        ] },
        { title: 'Where exclusive items come from', paragraphs: [
            'Stars say how rare an exclusive item is, from 1★ to 3★. You find the 1★ items, and most of the others are swaps.',
        ], bullets: [
            `Sealed chambers. Each of the ${TYPE_ITEMS.filter(row => CHAMBER_PLACES.has(row.name)).length} Silks lies in a sealed chamber on one floor, which never changes. On an expedition it is there on every visit, and each visit takes a Key. Some chambers hold an item for one legendary Pokémon in the same way.`,
            `Daily jobs. Some daily jobs of ${DUST_STARS} stars or more also pay a Dust: about ${percent(EXCLUSIVE.boardDustChance)} of the ones that can.`,
            `Treasure Boxes. On an expedition, a foe your team knocks out leaves a ${TREASURE_BOX.name} ${percent(EXCLUSIVE.treasureBoxDropChance)} of the time. A boss never does. Xatu in the square opens it for free, and inside is one of ${TREASURE_BOX_PRIZES.length} species items. ${percent(EXCLUSIVE.treasureBoxTeamShare)} of the time he finds one that helps a Pokémon on your team, if there is any. Otherwise it can be any of them.`,
            `Croagunk’s Swap Shop on the Guild Grounds. Two 1★ items of a set buy its 2★ item, and all three buy its 3★ item. Any ${ANY_COUNT} exclusive items buy a single 3★ item, if it helps a Pokémon on your team. He takes them from your bag or your storage, keeps them, and asks for no Poké.`,
            `Eggs. Some Pokémon can hatch with an item of their own, about ${percent(BALANCE.eggs.itemChance)} of the time.`,
        ], links: [
            wikiSection('treasure', 'Keys, sealed chambers & deposit boxes: how to open a sealed chamber'),
            wikiSection('eggs', 'Eggs: which Pokémon can hatch with an item'),
        ] },
        { title: TYPE_ITEMS_TITLE, paragraphs: [
            `Each of the ${TYPE_ITEM_TABLE.rows.length} types has four items of its own. They work just by being in your bag, and no Pokémon holds them. Each one helps every Pokémon of its type on your team, even one with a second type. Different items add up, but a second copy of the same item adds nothing.`,
            'A Silk or a Dust raises two stats, and its Info says which. The table says what each Gem and Globe does.',
        ], bullets: [
            'A Silk lies in a sealed chamber, on the one floor the table names. On an expedition that floor always has a sealed staircase, so bring a Key.',
            `A Dust is an extra on some daily jobs of ${DUST_STARS} stars or more, and the notice shows it before you take the job. Jobs that already bring an Egg, a treasure or a new teammate never have one, and neither do jobs from a Pokémon that has Treasure Box items of its own. About ${percent(EXCLUSIVE.boardDustChance)} of the rest do, and it can be the Dust of any type.`,
            'Croagunk’s Swap Shop on the Guild Grounds gives a Gem for two items, the Silk and the Dust of its type. It gives a Globe for three, the Silk, the Dust and the Gem. He keeps what you hand over and asks for no Poké.',
        ], table: TYPE_ITEM_TABLE },
        { title: 'Species items, line by line', paragraphs: [
            `${BOX_LINES.length} lines of Pokémon have two 1★ items, which come out of Treasure Boxes. Croagunk swaps those two for the line’s 2★ item, and all three for a 3★ item.`,
            `${ANY_LINES.length} lines have a 3★ item that Croagunk gives for any ${ANY_COUNT} exclusive items.`,
            'The table lists every line in Pokédex order. An item helps every Pokémon under “Helps”, unless it says “only”.',
        ],
        more: { table: SPECIES_LINE_TABLE },
        ...(MISSING_ITEMS.length > 0 ? { note: `${listAnd(MISSING_ITEMS)} cannot be had yet, so the table leaves them out.` } : {}) },
    ],
};
