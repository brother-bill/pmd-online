import { isVaultEligible } from '@singularity/pmd-contracts';
import { BALANCE } from '../../shared/config/balance.config';
import { DUNGEON_REGISTRY } from '../../shared/config/dungeon-registry';
import { builtChamberPlacements, chamberPlacements } from '../../shared/config/exclusive-items/exclusive-chamber-placements';
import { describeExclusiveEffect } from '../../shared/config/exclusive-items/exclusive-effect-text';
import { EXCLUSIVE_ITEMS_TABLE } from '../../shared/config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../shared/config/exclusive-items/exclusive-item-id';
import type { EosExclusiveItem } from '../../shared/config/exclusive-items/exclusive-item-source';
import { exclusiveItemStatuses } from '../../shared/config/exclusive-items/exclusive-items-status';
import { ITEM_REGISTRY } from '../../shared/config/item-registry';
import { exclusiveItemHelps, gameSpeciesName } from '../../shared/lib/items/exclusive-item-helps';
import { isTradeable } from '../../shared/lib/items/item-trade';
import { TREASURE_BOX_PRIZES } from '../../shared/lib/items/treasure-box';
import { applyCollapseItemLoss } from '../dungeon/scenes/expedition-settlement';
import { SWAP_RECIPES, offeredSwaps } from '../town/lib/swap-shop/swap-shop';
import { EXCLUSIVE_SECTION, EXCLUSIVE_SECTION_ID, SPECIES_LINE_TABLE, TYPE_ITEMS_TITLE, TYPE_ITEM_TABLE } from './wiki-exclusive.content';
import { WIKI_SECTIONS } from './wiki.content';
import type { WikiTopic } from './wiki.models';

const topicText = (topic: WikiTopic): string =>
    [...(topic.paragraphs ?? []), ...(topic.bullets ?? []), topic.note ?? '', topic.difference ?? ''].join(' ');
const topic = (title: string): WikiTopic => EXCLUSIVE_SECTION.topics.find(t => t.title === title)!;
const percentOf = (share: number): string => `${Math.round(share * 1000) / 10}%`;
const ofGroup = (group: EosExclusiveItem['group']): EosExclusiveItem[] => EXCLUSIVE_ITEMS_TABLE.filter(row => row.group === group);
const ROWS = new Map(EXCLUSIVE_ITEMS_TABLE.map(row => [row.name, row]));

/**
 * The items a table's cells name. A species cell is `Name: words` or
 * `Name (only Pokémon): words`, joined by `. `, and an item's words can hold
 * a colon or a full stop, so names are looked up, longest first.
 */
const NAMES = [...ROWS.keys()].sort((a, b) => b.length - a.length);
function itemsIn(cell: string): string[] {
    return NAMES.filter(name => cell === name || [': ', ' (only '].some(after =>
        cell.startsWith(name + after) || cell.includes(`. ${name}${after}`)));
}
const typeNames = TYPE_ITEM_TABLE.rows.flatMap(row => row.slice(1).flatMap(itemsIn));
const speciesNames = SPECIES_LINE_TABLE.rows.flatMap(row => row.slice(2).flatMap(itemsIn));
const LISTED = [...typeNames, ...speciesNames];

/** What hands each item out today, by bag id: the lists the game's own code reads. */
const LIVE_SOURCES: ReadonlySet<string> = new Set([
    ...builtChamberPlacements().map(({ item }) => exclusiveItemId(item)),
    ...TREASURE_BOX_PRIZES.map(prize => prize.itemId),
    ...offeredSwaps().map(recipe => recipe.outputId),
    ...EXCLUSIVE_ITEMS_TABLE.filter(row => row.sources.some(source => source.kind === 'job-reward')).map(row => exclusiveItemId(row.name)),
]);

describe('wiki: the exclusive items section (doc 88 §8, EX-4d)', () => {
    it('is on the page after the treasure, and linked from the features, the items and the treasure sections', () => {
        const ids = WIKI_SECTIONS.map(s => s.id);
        expect(EXCLUSIVE_SECTION_ID).toBe('exclusive-items');
        expect(ids.indexOf(EXCLUSIVE_SECTION_ID)).toBe(ids.indexOf('treasure') + 1);
        const linking = WIKI_SECTIONS.filter(s => s.topics.some(t => t.links?.some(l => l.href === `/wiki#${EXCLUSIVE_SECTION_ID}`)));
        expect(linking.map(s => s.id)).toEqual(['features', 'items', 'treasure']);
    });

    it('says what is true of every exclusive item: never sold, traded or stacked, and lost in a defeat', () => {
        const text = topicText(topic('What exclusive items do'));
        const defs = Object.values(ITEM_REGISTRY).filter(def => def.category === 'exclusive');
        expect(defs.length).toBeGreaterThan(0);
        for (const def of defs) {
            expect([def.buyPrice, def.sellPrice, def.shopWeight, def.stallWeight], def.id).toEqual([0, 0, 0, 0]);
            expect([isTradeable(def.id), isVaultEligible(def.id), def.stackable], def.id).toEqual([false, false, false]);
        }
        expect(text).toContain('They are never sold or traded.');
        expect(text).toContain(`${percentOf(BALANCE.collapseItemLossPct)} of every stack in the bag is lost`);
        // "every one in the bag is lost": a stack of one, rounded against the player.
        const { inventory } = applyCollapseItemLoss([{ itemId: 'grass_silk', qty: 1, stickyQty: 0 }]);
        expect(inventory).toEqual([]);
        expect(text).toContain('A second copy of the same item does nothing.');
    });
});

describe('wiki: where exclusive items come from', () => {
    const text = topicText(topic('Where exclusive items come from'));

    it('holds every number to its source', () => {
        const { boardDustChance, treasureBoxDropChance, treasureBoxTeamShare } = BALANCE.exclusiveItems;
        expect(text).toContain(`Each of the ${builtChamberPlacements().filter(({ item }) => ROWS.get(item)!.group === 'type').length} Silks`);
        const stars = new Set(EXCLUSIVE_ITEMS_TABLE.flatMap(row => row.sources.flatMap(s => (s.kind === 'job-reward' ? [s.minDifficulty] : []))));
        expect([...stars]).toHaveLength(1);
        expect(text).toContain(`daily jobs of ${[...stars][0]} stars or more also pay a Dust: about ${percentOf(boardDustChance)} of the ones that can`);
        expect(text).toContain(`leaves a Treasure Box ${percentOf(treasureBoxDropChance)} of the time`);
        expect(text).toContain(`one of ${TREASURE_BOX_PRIZES.length} species items. ${percentOf(treasureBoxTeamShare)} of the time he finds one that helps`);
        expect(text).toContain(`hatch with an item of their own, about ${percentOf(BALANCE.eggs.itemChance)} of the time`);
    });

    it('states Croagunk’s swaps as his recipes have them', () => {
        const counts = new Set(SWAP_RECIPES.flatMap(recipe => (recipe.kind === 'any' ? [recipe.count] : [])));
        expect([...counts]).toHaveLength(1);
        expect(text).toContain(`Any ${[...counts][0]} exclusive items buy a single 3★ item`);
        for (const recipe of SWAP_RECIPES) {
            if (recipe.kind !== 'named') { expect(recipe.output.stars, recipe.outputId).toBe(3); continue; }
            const paid = recipe.inputs.map(id => EXCLUSIVE_ITEMS_TABLE.find(row => exclusiveItemId(row.name) === id)!.stars);
            expect(paid, recipe.outputId).toEqual(recipe.output.stars === 2 ? [1, 1] : [1, 1, 2]);
        }
    });

    it('says you find every 1★ item, and nothing found is 2★', () => {
        const swapped = (row: EosExclusiveItem) => row.sources.every(source => source.kind === 'swap' || source.kind === 'swap-any');
        for (const row of EXCLUSIVE_ITEMS_TABLE) {
            if (row.stars === 1) expect(swapped(row), row.name).toBe(false);
            if (row.stars === 2) expect(swapped(row), row.name).toBe(true);
        }
    });
});

describe('wiki: which exclusive items the tables list', () => {
    it('lists only built items that something hands out, each once', () => {
        const status = new Map(exclusiveItemStatuses().map(entry => [entry.name, entry.status]));
        expect(LISTED.length).toBeGreaterThan(0);
        expect(new Set(LISTED).size).toBe(LISTED.length);
        for (const name of LISTED) {
            expect(status.get(name), name).not.toBe('not-started');
            expect(LIVE_SOURCES.has(exclusiveItemId(name)), name).toBe(true);
        }
    });

    it('leaves out none of the type and species items a player can get', () => {
        const expected = [...ofGroup('type'), ...ofGroup('species')].filter(row => LIVE_SOURCES.has(exclusiveItemId(row.name)));
        expect([...LISTED].sort()).toEqual(expected.map(row => row.name).sort());
    });

    it('puts all 220 Treasure Box items on a line, two to a line', () => {
        expect(TREASURE_BOX_PRIZES).toHaveLength(220);
        const boxed = SPECIES_LINE_TABLE.rows.map(row => itemsIn(row[2]));
        expect(boxed.flat().sort()).toEqual(TREASURE_BOX_PRIZES.map(prize => prize.row.name).sort());
        for (const items of boxed) expect([0, 2], items.join()).toContain(items.length);
    });

    it('names no legendary Pokémon’s item and no unbuilt one, anywhere in the section', () => {
        const strings = EXCLUSIVE_SECTION.topics.flatMap(t => [topicText(t), ...[t.table, t.more?.table].flatMap(table => table?.rows.flat() ?? [])]);
        const unbuilt = exclusiveItemStatuses().filter(entry => entry.status === 'not-started').map(entry => entry.name);
        const banned = [...ofGroup('legend').map(row => row.name), ...unbuilt];
        expect(banned.length).toBeGreaterThan(0);
        expect(banned.filter(name => strings.some(text => text.includes(name)))).toEqual([]);
    });
});

describe('wiki: the type items (doc 88 §8, EX-3d)', () => {
    const typeRows = ofGroup('type');
    const rowOf = (name: string) => typeRows.find(row => row.name === name)!;

    it('has one row a type, with all 72 items between them', () => {
        expect(topic(TYPE_ITEMS_TITLE).table).toBe(TYPE_ITEM_TABLE);
        expect(TYPE_ITEM_TABLE.rows).toHaveLength(18);
        expect(new Set(TYPE_ITEM_TABLE.rows.map(row => row[0])).size).toBe(18);
        const names = TYPE_ITEM_TABLE.rows.flatMap(row => row.slice(1).map(text => text.split(': ')[0]));
        expect([...names].sort()).toEqual(typeRows.map(row => row.name).sort());
        for (const [type, ...items] of TYPE_ITEM_TABLE.rows) {
            for (const text of items) expect(rowOf(text.split(': ')[0]).family, text).toBe(`type:${type}`);
        }
    });

    it('puts each Silk where chamberPlacements() does', () => {
        const silks = chamberPlacements().filter(({ item }) => rowOf(item));
        expect(silks).toHaveLength(18);
        const places = silks.map(({ item, dungeonId, floor }) =>
            `${item}: ${DUNGEON_REGISTRY.find(def => def.id === dungeonId)!.displayName}, B${floor}F`);
        expect(TYPE_ITEM_TABLE.rows.map(row => row[1]).sort()).toEqual(places.sort());
        expect(TYPE_ITEM_TABLE.rows.find(row => row[0] === 'Grass')![1]).toBe('Grass Silk: Uproar Forest, B15F');
    });

    it('says what each Gem and Globe does in the items’ own words', () => {
        for (const row of TYPE_ITEM_TABLE.rows) {
            for (const text of [row[3], row[4]]) {
                const [name, words] = text.split(': ');
                expect(words, name).toBe(describeExclusiveEffect(rowOf(name).effect));
            }
        }
    });

    it('reads the Dust rate from BALANCE and its stars from the table', () => {
        const text = topicText(topic(TYPE_ITEMS_TITLE));
        expect(text).toContain(`About ${percentOf(BALANCE.exclusiveItems.boardDustChance)} of the rest do`);
        const stars = new Set(typeRows.flatMap(row => row.sources.flatMap(s => (s.kind === 'job-reward' ? [s.minDifficulty] : []))));
        expect([...stars]).toHaveLength(1);
        expect(text).toContain(`daily jobs of ${[...stars][0]} stars or more`);
    });

    it('holds its plain words to the tables: the swaps, two stats each, and a second copy', () => {
        const text = topicText(topic(TYPE_ITEMS_TITLE));
        expect(text).toContain('a second copy of the same item adds nothing');
        expect(text).toContain('gives a Gem for two items, the Silk and the Dust of its type');
        expect(text).toContain('a Globe for three, the Silk, the Dust and the Gem');
        const swaps = SWAP_RECIPES.flatMap(swap => (swap.kind === 'named' && swap.output.group === 'type' ? [swap] : []));
        expect(swaps).toHaveLength(36);
        for (const { output, inputs } of swaps) {
            const [, silk, dust, gem] = TYPE_ITEM_TABLE.rows.find(row => `type:${row[0]}` === output.family)!.map(c => c.split(': ')[0]);
            const paid = inputs.map(id => ITEM_REGISTRY[id].name);
            expect(paid, output.name).toEqual(output.stars === 2 ? [silk, dust] : [silk, dust, gem]);
        }
        for (const row of typeRows.filter(row => row.stars === 1)) {
            expect(row.effect.kind, row.name).toBe('statBoost');
            expect(describeExclusiveEffect(row.effect).split(', '), row.name).toHaveLength(2);
        }
    });
});

describe('wiki: the species lines', () => {
    const lineRow = (name: string) => SPECIES_LINE_TABLE.rows.find(row => row[0] === name)!;

    it('is folded under its topic, one square row a line, with no line twice', () => {
        const lines = topic('Species items, line by line');
        expect(lines.table).toBeUndefined();
        expect(lines.more?.table).toBe(SPECIES_LINE_TABLE);
        for (const row of SPECIES_LINE_TABLE.rows) expect(row, row[0]).toHaveLength(SPECIES_LINE_TABLE.headings.length);
        const names = SPECIES_LINE_TABLE.rows.map(row => row[0]);
        expect(new Set(names).size).toBe(names.length);
    });

    it('counts the lines its words count', () => {
        const text = topicText(topic('Species items, line by line'));
        const withItems = (column: number) => SPECIES_LINE_TABLE.rows.filter(row => itemsIn(row[column]).length > 0).length;
        expect(text).toContain(`${withItems(2)} lines of Pokémon have two 1★ items`);
        expect(text).toContain(`${withItems(5)} lines have a 3★ item`);
    });

    it('files each item under a line it helps, with its own words, in the column of how it is had', () => {
        const KINDS = ['treasure-box', 'swap', 'swap', 'swap-any'];
        const STARS = [1, 2, 3, 3];
        for (const [name, helps, ...cells] of SPECIES_LINE_TABLE.rows) {
            cells.forEach((cell, i) => {
                const items = itemsIn(cell);
                if (items.length === 0) expect(['None', 'Not yet'], `${name} ${i}`).toContain(cell);
                for (const item of items) {
                    const row = ROWS.get(item)!;
                    expect(row.stars, item).toBe(STARS[i]);
                    expect(row.sources.map(source => source.kind), item).toContain(KINDS[i]);
                    expect(cell, item).toContain(`: ${describeExclusiveEffect(row.effect)}`);
                    const species = 'species' in row.appliesTo ? [...new Set(row.appliesTo.species.map(gameSpeciesName))] : [];
                    // Who it helps is the line's list, or the cell says "only".
                    const only = new RegExp(`${item.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(only ([^)]+)\\)`).exec(cell);
                    const said = (only ? only[1] : helps).split(/, | and /).sort();
                    expect(said, item).toEqual([...species].sort());
                    for (const one of species) expect(exclusiveItemHelps(row, one), `${item} ${one}`).toBe(true);
                }
            });
        }
    });

    it('reads as the source has it: a full line, a split one, and a single item', () => {
        expect(lineRow('Scizor')).toEqual([
            'Scizor', 'Scyther and Scizor', 'Scizor Wing: Atk +5. Scizor Card: Sp. Def +3', 'Steel Charm: Atk +5, Sp. Def +3',
            'Red Armlet: Flying damage heals instead', 'None',
        ]);
        expect(lineRow('Tyrogue')[4]).toContain('Counter Ruff (only Hitmonlee): ');
        expect(lineRow('Unown').slice(1, 5)).toEqual(['Unown', 'None', 'None', 'None']);
    });

    it('says which lines miss an item nobody can get yet, and only those', () => {
        const missing = ofGroup('species').filter(row => !LIVE_SOURCES.has(exclusiveItemId(row.name)));
        const { note } = topic('Species items, line by line');
        if (missing.length === 0) expect(note).toBeUndefined();
        else expect(note).toContain('cannot be had yet');
        const notYet = SPECIES_LINE_TABLE.rows.filter(row => row.includes('Not yet')).map(row => row[0]);
        for (const name of notYet) expect(note, name).toContain(`${name}’s `);
    });
});
