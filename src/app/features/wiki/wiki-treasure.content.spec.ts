import { MINT_SOURCES, isVaultEligible } from '@singularity/pmd-contracts';
import { BALANCE } from '../../shared/config/balance.config';
import { DEPOSIT_BOXES } from '../../shared/config/deposit-box.config';
import { ITEM_REGISTRY, SEALED_KEY_ITEM_ID } from '../../shared/config/item-registry';
import { depositBoxPrizesFor } from '../../shared/lib/items/deposit-box';
import { isTradeable } from '../../shared/lib/items/item-trade';
import { TREASURE_BOX_PRIZES } from '../../shared/lib/items/treasure-box';
import { TREASURE_RATES, importStallOdds, itemSources } from '../../shared/lib/items/treasure-rates';
import { pmdGenerations } from '../../shared/lib/pokemon-data/pmd-generations';
import { LUMINOUS_RIBBON_ID, evolutionOptionsFor, evolutionTargets } from '../dungeon/lib/progression/evolution';
import { PMD_EVOLUTIONS } from '../dungeon/lib/progression/pmd-evolution.generated';
import { chanceText } from './lib/wiki-words';
import { WIKI_SECTIONS } from './wiki.content';
import { EXCLUSIVE_SECTION, TYPE_ITEMS_TITLE } from './wiki-exclusive.content';
import type { WikiTable, WikiTopic } from './wiki.models';
import {
    BOX_GALLERY, BOX_TABLE, CHAMBER_BOX_TABLE, EEVEE_CHART, EVOLUTION_CHAMBER_TABLE, EVOLUTION_ITEM_TABLE,
    TRADE_FRIENDSHIP_EVOLUTIONS, TRADE_FRIENDSHIP_EXAMPLES, TRADE_FRIENDSHIP_TABLE,
    EVOLUTION_KIND_EXAMPLES, EVOLUTION_SECTION, EVOLUTION_SECTION_ID, EVOLUTION_STALL_TABLE, KEY_IMPORT_ODDS,
    LUMINOUS_RIBBON_TABLE, MOVE_EVOLUTIONS, TRADE_VS_POST_TABLE, TRADE_VS_POST_TOPICS, TREASURE_BOX_FOE_TEXT, TREASURE_BOX_TEXT,
    TREASURE_SECTION, TREASURE_SECTION_ID, UNUSED_EVOLUTION_ITEMS, itemSourceLines,
} from './wiki-treasure.content';

const dex = () => pmdGenerations.get(9);
const reqOf = (from: string, to: string) => PMD_EVOLUTIONS[dex().species.get(from)!.id]?.find(req => req.to === to);
const topicText = (topic: WikiTopic): string =>
    [...(topic.paragraphs ?? []), ...(topic.bullets ?? []), topic.note ?? '', topic.difference ?? '',
        ...(topic.more?.paragraphs ?? []), ...(topic.more?.bullets ?? [])].join(' ');
const topic = (title: string): WikiTopic =>
    [...EVOLUTION_SECTION.topics, ...TREASURE_SECTION.topics, ...TRADE_VS_POST_TOPICS].find(t => t.title === title)!;
const EVOLUTION_ITEMS = Object.values(ITEM_REGISTRY).filter(def => def.evolutionItem);
const cell = (table: WikiTable, row: number, column: number): string => table.rows[row][column];

describe('wiki: evolution (player report 2026-12-03)', () => {
    it('is on the page, after the team, and linked from the feature list, the team and the items', () => {
        const ids = WIKI_SECTIONS.map(s => s.id);
        expect(ids).toContain(EVOLUTION_SECTION_ID);
        expect(ids).toContain(TREASURE_SECTION_ID);
        expect(ids.indexOf(EVOLUTION_SECTION_ID)).toBe(ids.indexOf('party') + 1);
        const linksTo = (id: string) => WIKI_SECTIONS.filter(s => s.topics.some(t => t.links?.some(l => l.href === `/wiki#${id}`)))
            .map(s => s.id);
        expect(linksTo(EVOLUTION_SECTION_ID)).toEqual(expect.arrayContaining(['features', 'items', 'party', 'trading-rescues']));
        expect(linksTo(TREASURE_SECTION_ID)).toEqual(expect.arrayContaining(['features', 'items', EVOLUTION_SECTION_ID]));
    });

    it('picks an example of each kind of evolution that really is that kind', () => {
        expect(reqOf(...EVOLUTION_KIND_EXAMPLES.level)?.method).toBe('level');
        expect(reqOf(...EVOLUTION_KIND_EXAMPLES.iq)).toEqual(expect.objectContaining({ method: 'iq' }));
        expect(reqOf(...EVOLUTION_KIND_EXAMPLES.iq)?.needsRibbon).toBeFalsy();
        expect(reqOf(...EVOLUTION_KIND_EXAMPLES.item)?.method).toBe('item');
        expect(reqOf(...EVOLUTION_KIND_EXAMPLES.iqRibbon)).toEqual(expect.objectContaining({ method: 'iq', needsRibbon: true }));
        // Sylveon is the fallback: no Explorers of Sky row, no level, so a Luminous Ribbon.
        const [from, to] = EVOLUTION_KIND_EXAMPLES.ribbon;
        expect(reqOf(from, to)).toBeUndefined();
        expect(dex().species.get(to)?.evoLevel).toBeFalsy();
        expect(MOVE_EVOLUTIONS.length).toBe(Object.values(PMD_EVOLUTIONS).flat().filter(req => req.method === 'move').length);
    });

    it('charts every Eevee evolution the Spring offers, with its item and its type', () => {
        const targets = evolutionTargets('Eevee').map(t => t.toSpecies);
        expect(EEVEE_CHART.tiles.map(tile => tile.label)).toEqual(targets);
        for (const tile of EEVEE_CHART.tiles) {
            expect(tile.art[0]).toEqual({ kind: 'species', species: tile.label });
            for (const type of dex().species.get(tile.label)!.types) expect(tile.detail, tile.label).toContain(type);
        }
        const vaporeon = EEVEE_CHART.tiles.find(tile => tile.label === 'Vaporeon')!;
        expect(vaporeon.art[1]).toEqual({ kind: 'item', itemId: 'water_stone' });
        expect(vaporeon.detail).toContain('Water Stone');
    });

    it('says Sylveon takes a Luminous Ribbon and no move, as the Spring decides it', () => {
        // Level 1, no IQ, no moves, one Ribbon: the Spring offers Sylveon.
        const offered = evolutionOptionsFor('Eevee', 1, 1, 0, [], []);
        expect(offered.find(o => o.toSpecies === 'Sylveon')?.condition).toBe('ribbon');
        expect(evolutionOptionsFor('Eevee', 1, 0).some(o => o.toSpecies === 'Sylveon')).toBe(false);
        const sylveon = EEVEE_CHART.tiles.find(tile => tile.label === 'Sylveon')!;
        expect(sylveon.art[1]).toEqual({ kind: 'item', itemId: LUMINOUS_RIBBON_ID });
        expect(sylveon.detail).toBe('Fairy type. With a Luminous Ribbon.');
        expect(topicText(topic('Eevee’s evolutions'))).toContain('Sylveon is the Fairy type, and it takes a Luminous Ribbon.');
        expect(EVOLUTION_SECTION.inShort![1]).toBe('Moves never matter for Eevee: a Water Stone gives Vaporeon, and a Luminous Ribbon gives Sylveon.');
        // Espeon and Umbreon: their IQ and the Luminous Ribbon, both open at once.
        const iq = reqOf('Eevee', 'Espeon')!.iqReq!;
        const both = evolutionOptionsFor('Eevee', 1, 1, iq).map(o => o.toSpecies);
        expect(both).toEqual(expect.arrayContaining(['Espeon', 'Umbreon', 'Sylveon']));
        expect(evolutionOptionsFor('Eevee', 1, 0, iq).some(o => o.toSpecies === 'Espeon')).toBe(false);
    });

    it('lists every evolution item once, with its icon, its band and its sources', () => {
        expect(EVOLUTION_ITEM_TABLE.rows).toHaveLength(EVOLUTION_ITEMS.length);
        expect(EVOLUTION_ITEM_TABLE.rowArt).toHaveLength(EVOLUTION_ITEMS.length);
        EVOLUTION_ITEM_TABLE.rows.forEach((row, i) => {
            const def = EVOLUTION_ITEMS.find(d => d.name === row[0])!;
            expect(EVOLUTION_ITEM_TABLE.rowArt![i]).toEqual([{ kind: 'item', itemId: def.id }]);
            expect(row[1].toLowerCase()).toBe(def.evolutionBand);
            expect(row[3]).toBe(`${itemSourceLines(def.id).join('. ')}.`);
        });
        const water = EVOLUTION_ITEM_TABLE.rows.find(row => row[0] === 'Water Stone')!;
        expect(water[2]).toContain('Eevee into Vaporeon');
        expect(TREASURE_RATES.waterStone.stallDungeons.length).toBeGreaterThan(0);
        expect(itemSourceLines('water_stone')[0]).toMatch(/^Kecleon’s evolution stalls in /);
    });

    it('is right that no counter, floor or Post carries an evolution item', () => {
        for (const def of EVOLUTION_ITEMS) {
            const sources = itemSources(def.id);
            expect(sources.floor, def.id).toBe(false);
            expect(sources.greenCounter, def.id).toBe(false);
            expect(sources.importStall, def.id).toBe(false);
            expect(isVaultEligible(def.id), def.id).toBe(false);
            expect(isTradeable(def.id), def.id).toBe(true);
        }
        expect(topicText(topic('Evolution items'))).toContain('No counter in town sells them, they never lie loose on a floor, and the Post Vault never carries them.');
    });

    it('names the evolution items nothing evolves with', () => {
        const used = new Set(Object.values(PMD_EVOLUTIONS).flat().flatMap(req => (req.method === 'item' && req.item ? [req.item] : [])));
        expect(UNUSED_EVOLUTION_ITEMS).toEqual(EVOLUTION_ITEMS.filter(d => !used.has(d.id)).map(d => d.name).sort((a, b) => a.localeCompare(b)));
    });

    it('reads every odds cell from TREASURE_RATES', () => {
        const stall = TREASURE_RATES.evolutionStall;
        expect(cell(EVOLUTION_STALL_TABLE, 0, 4)).toBe(chanceText(stall.perItemPerEvolutionStall.common));
        expect(cell(EVOLUTION_STALL_TABLE, 1, 4)).toBe(chanceText(stall.perItemPerEvolutionStall.special));
        expect(cell(EVOLUTION_STALL_TABLE, 0, 2)).toBe(`${Math.round(stall.stallShare * 1000) / 10}%`);
        const pretty = EVOLUTION_CHAMBER_TABLE.rows.findIndex(row => row[0].startsWith('Pretty Box'));
        expect(cell(EVOLUTION_CHAMBER_TABLE, pretty, 1)).toBe(chanceText(TREASURE_RATES.chamberBox.byBox.shallow['box_pretty']));
        expect(cell(EVOLUTION_CHAMBER_TABLE, pretty, 2)).toBe(chanceText(TREASURE_RATES.chamberBox.byBox.deep['box_pretty']));
        const water = EVOLUTION_CHAMBER_TABLE.rows.findIndex(row => row[0].includes('Water Stone'));
        expect(cell(EVOLUTION_CHAMBER_TABLE, water, 2)).toBe(chanceText(TREASURE_RATES.waterStone.perChamber.deep));
        const ribbon = TREASURE_RATES.luminousRibbon;
        expect(LUMINOUS_RIBBON_TABLE.rows.map(row => row[1])).toEqual([
            chanceText(ribbon.greenCounterByRankTier[1]), chanceText(ribbon.greenCounterByRankTier[10]),
            chanceText(ribbon.importStallPerDay), chanceText(ribbon.perTier1Box), chanceText(ribbon.perChamber),
            chanceText(ribbon.perFloorItemTile),
        ]);
        DEPOSIT_BOXES.forEach((box, i) => {
            expect(cell(CHAMBER_BOX_TABLE, i, 1), box.id).toBe(chanceText(TREASURE_RATES.chamberBox.byBox.shallow[box.id]));
            expect(cell(BOX_TABLE, i, 4), box.id).toBe(`1 in ${depositBoxPrizesFor(box.id).length}`);
        });
    });

    it('says a Lycanroc keeps its form, and one from before the rule may change once (owner 2026-12-19)', () => {
        const words = topicText(topic('Rockruff and the hour'));
        expect(words).toContain("A Lycanroc's form is permanent: the form a Rockruff evolves into is the one it keeps");
        expect(words).toContain('A Lycanroc you already had before this rule came in may change once, free, into the form of the hour at the Luminous Spring');
        expect(words).not.toContain('as often as you like');
    });

    it('states the daily notice treasure from BALANCE', () => {
        const { boardTreasureChance, boardTreasureMinDifficulty } = BALANCE.evolutionItems;
        expect(topicText(topic('Where evolution items come from')))
            .toContain(`A daily notice of ${boardTreasureMinDifficulty} stars or more pays a Beauty Scarf, Lunar Ribbon or Sun Ribbon on top of its reward ${Math.round(boardTreasureChance * 1000) / 10}% of the time.`);
    });
});

describe('wiki: trade and friendship evolutions (Discord #chat, 2026-12-04 to 12-06)', () => {
    const row = ([from, to]: readonly [string, string]) => TRADE_FRIENDSHIP_EVOLUTIONS.find(r => r.from === from && r.to === to);

    it('holds each example to the kind it stands for', () => {
        expect(row(TRADE_FRIENDSHIP_EXAMPLES.linkCable)).toEqual(expect.objectContaining({ mainSeries: 'Trade', here: 'with a Link Cable' }));
        expect(row(TRADE_FRIENDSHIP_EXAMPLES.heldItem)).toEqual(expect.objectContaining({
            mainSeries: 'Trade, holding a Metal Coat', here: 'with a Metal Coat',
        }));
        expect(row(TRADE_FRIENDSHIP_EXAMPLES.friendship)?.mainSeries).toBe('High friendship');
        expect(row(TRADE_FRIENDSHIP_EXAMPLES.friendship)?.here).toMatch(/^at IQ \d+$/);
        expect(row(TRADE_FRIENDSHIP_EXAMPLES.ribbon)?.here).toBe('with a Luminous Ribbon');
    });

    it('lists every trade and friendship evolution the Spring has, once, and what each takes', () => {
        const expected = [...dex().species].filter(s => s.num > 0).flatMap(s => evolutionTargets(s.name)
            .filter(t => ['trade', 'levelFriendship'].includes(dex().species.get(t.toSpecies)?.evoType ?? ''))
            .map(t => `${s.name}>${t.toSpecies}`));
        expect(TRADE_FRIENDSHIP_EVOLUTIONS.map(r => `${r.from}>${r.to}`).sort()).toEqual(expected.sort());
        expect(TRADE_FRIENDSHIP_TABLE.rows).toHaveLength(expected.length);
        for (const r of TRADE_FRIENDSHIP_EVOLUTIONS) expect(r.here, `${r.from}>${r.to}`).toMatch(/^(with|at) /);
    });

    it('lists the regional forms’ own trade and friendship lines, which take the Ribbon (#6340)', () => {
        // Owner 2026-12-10: a regional form evolves along its own region's line at any Spring.
        expect(row(['Meowth-Alola', 'Persian-Alola'])).toEqual(expect.objectContaining({
            mainSeries: 'High friendship', here: 'with a Luminous Ribbon',
        }));
        expect(row(['Graveler-Alola', 'Golem-Alola'])).toEqual(expect.objectContaining({
            mainSeries: 'Trade', here: 'with a Luminous Ribbon',
        }));
    });

    it('no longer says every trade and friendship evolution takes a Luminous Ribbon', () => {
        const prose = WIKI_SECTIONS.flatMap(section => section.topics.flatMap(topic => [topic.difference ?? '', ...(topic.paragraphs ?? [])]));
        expect(prose.join(' ')).not.toMatch(/Trade and friendship evolutions(,| use) [^.]*Luminous Ribbon/);
    });
});

describe('wiki: Keys, sealed chambers and deposit boxes', () => {
    it('says what a Key is: a floor find Kecleon never sells and no party can trade', () => {
        expect(ITEM_REGISTRY[SEALED_KEY_ITEM_ID].shopWeight).toBe(0);
        expect(itemSources(SEALED_KEY_ITEM_ID).greenCounter).toBe(false);
        expect(isTradeable(SEALED_KEY_ITEM_ID)).toBe(false);
        expect(KEY_IMPORT_ODDS).toBe(importStallOdds(SEALED_KEY_ITEM_ID));
        const keys = topicText(topic('Keys'));
        expect(keys).toContain(`about ${chanceText(TREASURE_RATES.floorLoot.keyPerItemTile)} items on a floor is one`);
        // The server's own list decides the Import stall, not the client's flag.
        if (isVaultEligible(SEALED_KEY_ITEM_ID)) expect(keys).toContain(`stocks one on ${chanceText(KEY_IMPORT_ODDS)} of days`);
        else expect(keys).toContain('not at the Trade Post');
    });

    it("keeps the floor treasure odds the one pool gave before the theme × band pools (generator v16)", () => {
        // Before v16 every floor drew one 491-entry pool, the Key and each
        // floor box 2 entries of it. The switch draws them from their own
        // sub-pool at `treasureShare` (10/491), so each is still one number
        // in every dungeon, and the page needs no new wording.
        const nonPile = 1 - BALANCE.moneyPileChance;
        const floorBoxes = DEPOSIT_BOXES.filter(box => box.onFloors);
        const loot = TREASURE_RATES.floorLoot;
        expect(loot.keyPerItemTile).toBeCloseTo((nonPile * 2) / 491, 15);
        for (const box of floorBoxes) expect(loot.boxPerItemTile[box.id], box.id).toBeCloseTo((nonPile * 2) / 491, 15);
        expect(loot.anyBoxPerItemTile).toBeCloseTo((nonPile * 2 * floorBoxes.length) / 491, 15);
        // And the words the page prints are the same ones.
        expect(chanceText(loot.keyPerItemTile)).toBe(chanceText((nonPile * 2) / 491));
        expect(chanceText(loot.anyBoxPerItemTile)).toBe(chanceText((nonPile * 8) / 491));
        const tier1 = depositBoxPrizesFor(floorBoxes.find(box => box.tier === 1)!.id).length;
        const ribbonBefore = (3 * nonPile * 2) / 491 / tier1;
        expect(TREASURE_RATES.luminousRibbon.perFloorItemTile).toBeCloseTo(ribbonBefore, 15);
        expect(chanceText(TREASURE_RATES.luminousRibbon.perFloorItemTile)).toBe(chanceText(ribbonBefore));
    });

    it('states the sealed staircase and chamber from BALANCE', () => {
        const text = topicText(topic('Sealed staircases'));
        expect(text).toContain(`About ${Math.round(BALANCE.sealedChamberChance * 1000) / 10}% of floors have a sealed staircase`);
        expect(text).toContain(`one deposit box and ${BALANCE.sealedChamberItems} other items`);
    });

    it('draws every box, and the Key, from its own icon', () => {
        expect(BOX_GALLERY.tiles.map(tile => tile.art)).toEqual([
            [{ kind: 'item', itemId: SEALED_KEY_ITEM_ID }],
            ...DEPOSIT_BOXES.map(box => [{ kind: 'item', itemId: box.id }]),
        ]);
        expect(BOX_TABLE.rows.map(row => row[0])).toEqual(DEPOSIT_BOXES.map(box => box.name));
        // Only the boxes marked `onFloors` (tier 1 and the Pretty Box) are floor loot.
        DEPOSIT_BOXES.forEach((box, i) => expect(cell(BOX_TABLE, i, 2).includes('dungeon floors'), box.id).toBe(box.onFloors));
    });
});

describe('wiki: the Treasure Box (doc 88 §5, EX-4a)', () => {
    it('says where one comes from and what is inside, from the tuned numbers and the pool, on both pages that explain boxes', () => {
        expect(TREASURE_BOX_TEXT).toContain(`one of ${TREASURE_BOX_PRIZES.length} exclusive items`);
        expect(TREASURE_BOX_TEXT).toContain(`${Math.round(BALANCE.exclusiveItems.treasureBoxTeamShare * 1000) / 10}% of the time`);
        expect(TREASURE_BOX_TEXT).toContain(`${Math.round(BALANCE.exclusiveItems.treasureBoxDropChance * 1000) / 10}% chance`);
        expect(topicText(topic('Deposit boxes'))).toContain(TREASURE_BOX_TEXT);
        const items = WIKI_SECTIONS.find(s => s.id === 'items')!.topics.find(t => t.title === 'Keys, boxes and the Link Box')!;
        expect(topicText(items)).toContain(TREASURE_BOX_TEXT);
        expect(items.table!.rows.map(row => row[0])).toContain('Treasure Box');
    });

    it('says what a box that remembers its foe holds, from the tuned numbers, beside the older rule', () => {
        const pct = (share: number) => `${Math.round(share * 1000) / 10}%`;
        expect(TREASURE_BOX_FOE_TEXT).toContain(`${pct(BALANCE.exclusiveItems.treasureBoxOrdinaryShare)} of the newer boxes hold an ordinary item`);
        expect(TREASURE_BOX_FOE_TEXT).toContain(`${pct(BALANCE.exclusiveItems.treasureBoxFoeShare)} of the time the item is one that helps the Pokémon that left the box`);
        for (const paragraphs of [topic('Deposit boxes').paragraphs!, WIKI_SECTIONS.find(s => s.id === 'items')!.topics.find(t => t.title === 'Keys, boxes and the Link Box')!.paragraphs!]) {
            expect(paragraphs.indexOf(TREASURE_BOX_FOE_TEXT)).toBe(paragraphs.indexOf(TREASURE_BOX_TEXT) + 1);
        }
    });

    it('is in none of the deposit boxes’ tables, which are tiers and chamber odds', () => {
        for (const table of [BOX_TABLE, CHAMBER_BOX_TABLE]) {
            expect(table.rows.some(row => row[0].startsWith('Treasure Box')), table.caption).toBe(false);
        }
    });
});

describe('wiki: the way from the treasure page to the exclusive items (doc 88 §8, EX-4d)', () => {
    it('says the Silks’ floors always have a sealed staircase, and links to the table that names them', () => {
        const staircases = topic('Sealed staircases');
        expect(topicText(staircases)).toContain(`Some floors always have one on an expedition: each floor named in the table under “${TYPE_ITEMS_TITLE}”`);
        expect(EXCLUSIVE_SECTION.topics.map(t => t.title)).toContain(TYPE_ITEMS_TITLE);
        for (const from of [staircases, topic('Deposit boxes')]) {
            expect(from.links?.map(link => link.href), from.title).toContain(`/wiki#${EXCLUSIVE_SECTION.id}`);
        }
    });
});

describe('wiki: a party trade against the Post Vault', () => {
    it('answers the Luminous Ribbon question in one sentence', () => {
        expect(topicText(topic('A party trade or the Trade Post?')))
            .toContain('Can I give my Luminous Ribbon to Pelipper? Not from your bag. Trade it to a friend in your party instead.');
        expect(isTradeable(LUMINOUS_RIBBON_ID)).toBe(true);
    });

    it('reads each row from the party rule and the server’s vault rule', () => {
        const row = (what: string) => TRADE_VS_POST_TABLE.rows.find(r => r[0] === what)!;
        expect(row('Evolution items').slice(1)).toEqual(['Yes', 'Never']);
        expect(row('Mega stones').slice(1)).toEqual(['Yes', 'Never']);
        expect(row('Luminous Ribbon').slice(1)).toEqual(['Yes', isVaultEligible(LUMINOUS_RIBBON_ID) ? 'Yes, from your Vault' : 'Never']);
        expect(row('Keys, Link Boxes and deposit boxes')[1]).toBe('Never');
    });

    it('names every way the server puts goods in a Vault', () => {
        expect(topic('How goods get into your Vault').bullets).toHaveLength(MINT_SOURCES.length);
    });
});

describe('wiki: pictures', () => {
    it('gives every table with pictures one entry per row', () => {
        for (const s of WIKI_SECTIONS) {
            for (const t of s.topics) {
                for (const table of [t.table, t.extraTable, t.more?.table]) {
                    if (table?.rowArt) expect(table.rowArt.length, table.caption).toBe(table.rows.length);
                }
            }
        }
    });
});
