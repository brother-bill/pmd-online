import { BALANCE } from '../../shared/config/balance.config';
import { BURIED_LOOT_TABLE, BURIED_LOOT_TOTAL_WEIGHT } from '../../shared/config/buried-loot.config';
import { DUNGEON_REGISTRY } from '../../shared/config/dungeon-registry';
import { EOS_SIGNATURE_LOOT } from '../../shared/config/eos-signature-loot.generated';
import { POKE_MONEY_ITEM_ID } from '../../shared/config/item-registry';
import { LATE_SIGNATURE_ITEMS, SIGNATURE_LOOT } from '../../shared/config/late-signature-loot.config';
import {
    LOOT_THEME_BY_TAG,
    bellyPerItemTile,
    floorLootKey,
    floorLootPool,
    lookalikesFor,
    lootBandFor,
    signatureItemsFor,
} from '../../shared/lib/items/floor-loot-pool';
import { floorItemTileOdds, floorTreasureTileOdds } from '../../shared/lib/items/treasure-rates';
import { FLOOR_GENERATION_SECTION_ID } from './lib/floor-generation';
import {
    BURIED_ODDS,
    LOOT_BAND_RANGES,
    LOOT_THEMES,
    allDungeonFloorLoot,
    bandPoolRows,
    floorTileOdds,
    plainPoolKey,
    tagsOfTheme,
} from './lib/floor-loot';
import {
    BURIED_TABLE,
    DUNGEON_LOOT_TABLE,
    EOS_SIGNATURE_DUNGEON_COUNT,
    FLOOR_LOOT_SECTION,
    FLOOR_LOOT_SECTION_ID,
    FLOOR_TREASURE_TABLE,
    LOOT_BAND_NAMES,
    LOOT_BAND_TABLE,
    LOOT_THEME_TABLE,
    OWN_SIGNATURE_DUNGEON_COUNT,
    bandPoolTable,
    lootChance,
    lootItemName,
} from './wiki-floor-loot.content';
import { WIKI_SECTIONS } from './wiki.content';

const close = (a: number, b: number) => Math.abs(a - b) < 1e-12;
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const DUNGEONS = [...DUNGEON_REGISTRY].sort((a, b) => a.index - b.index);

describe('wiki: loot on dungeon floors (owner 2026-12-19, the Lootpool thread)', () => {
    it('sits after how floors are generated, linked from the feature list, the floors and the lookalikes', () => {
        const ids = WIKI_SECTIONS.map(section => section.id);
        expect(ids.indexOf(FLOOR_LOOT_SECTION_ID)).toBe(ids.indexOf(FLOOR_GENERATION_SECTION_ID) + 1);
        const linksTo = WIKI_SECTIONS.filter(section =>
            section.topics.some(topic => topic.links?.some(link => link.href === `/wiki#${FLOOR_LOOT_SECTION_ID}`)))
            .map(section => section.id);
        expect(linksTo).toEqual(expect.arrayContaining(['features', 'floors', 'items']));
    });

    it('reads every floor item off the floor builder’s draw: the odds add up to 1 and match the treasure page’s', () => {
        const keys = [
            ...LOOT_THEMES.flatMap(theme => LOOT_BAND_RANGES.map(range => plainPoolKey(theme, range.band))),
            ...allDungeonFloorLoot().flatMap(loot => loot.ranges.map(range => range.key)),
        ];
        for (const key of keys) {
            const rows = floorTileOdds(key);
            expect(sum(rows.map(row => row.odds))).toBeCloseTo(1, 12);
            expect(new Set(rows.map(row => row.itemId)).size, JSON.stringify(key)).toBe(rows.length);
            expect(rows[0]).toEqual({ itemId: POKE_MONEY_ITEM_ID, odds: BALANCE.moneyPileChance, source: 'money' });
            for (const row of rows.slice(1)) expect(close(row.odds, floorItemTileOdds(row.itemId, key)), row.itemId).toBe(true);
            // Every pool row is on the list, and nothing else is.
            expect(rows.filter(row => row.source === 'pool').map(row => row.itemId)).toEqual([...new Set(floorLootPool(key))]);
            expect(rows.filter(row => row.source === 'lookalike').map(row => row.itemId))
                .toEqual(lookalikesFor(key).map(row => row.itemId));
        }
    });

    it('prints the treasure as the treasure page reads it', () => {
        expect(FLOOR_TREASURE_TABLE.rows.length).toBeGreaterThan(0);
        for (const [i, row] of FLOOR_TREASURE_TABLE.rows.entries()) {
            const art = FLOOR_TREASURE_TABLE.rowArt![i][0];
            expect(art.kind).toBe('item');
            if (art.kind !== 'item') continue;
            expect(row).toEqual([lootItemName(art.itemId), lootChance(floorTreasureTileOdds(art.itemId))]);
        }
    });

    it('names every landscape’s theme once, and the examples in its words are true', () => {
        const tags = LOOT_THEMES.flatMap(theme => [...tagsOfTheme(theme)]);
        expect(new Set(tags)).toEqual(new Set(Object.keys(LOOT_THEME_BY_TAG)));
        expect(tags.length).toBe(Object.keys(LOOT_THEME_BY_TAG).length);
        expect(LOOT_THEME_TABLE.rows.length).toBe(LOOT_THEMES.length);
        // "a forest is an orchard, a cave a cavern"
        expect(LOOT_THEME_BY_TAG.forest).toBe('orchard');
        expect(LOOT_THEME_BY_TAG.cave).toBe('cavern');
        const paragraph = FLOOR_LOOT_SECTION.topics.find(topic => topic.title === 'Which pool a dungeon uses')!.paragraphs!.join(' ');
        expect(paragraph).toContain('a forest is an orchard, a cave a cavern');
        // Orchard's apples: the table says what the config multiplies.
        expect(LOOT_THEME_TABLE.rows[LOOT_THEMES.indexOf('orchard')][2]).toContain(
            `×${BALANCE.floorLoot.themeMultipliers.orchard['apple_red']}: Apple`);
    });

    it('gives each band its dungeon levels as `lootBandFor` reads them, and what it leaves out', () => {
        expect(LOOT_BAND_TABLE.rows.map(row => row[0])).toEqual(LOOT_BAND_RANGES.map(range => LOOT_BAND_NAMES[range.band]));
        for (const range of LOOT_BAND_RANGES) {
            expect(lootBandFor(range.fromDL)).toBe(range.band);
            expect(lootBandFor(range.toDL)).toBe(range.band);
            if (range.fromDL > 1) expect(lootBandFor(range.fromDL - 1)).not.toBe(range.band);
        }
        // The Deep band names its 18 type Gummis as one, not one by one.
        expect(LOOT_BAND_TABLE.rows[3][2]).toContain('the 18 type Gummis');
        expect(LOOT_BAND_TABLE.rows[3][2]).not.toContain('Normal Gummi');
        // The Beginner band has no Golden Seed on its floors, and says so.
        expect(BALANCE.floorLoot.bandMultipliers.beginner['golden_seed']).toBe(0);
        expect(LOOT_BAND_TABLE.rows[0][2]).toContain('No Golden Seed');
        for (const theme of LOOT_THEMES) expect(floorLootPool(plainPoolKey(theme, 'beginner'))).not.toContain('golden_seed');
    });

    it('tables every item of every theme × band pool at its odds', () => {
        for (const range of LOOT_BAND_RANGES) {
            const table = bandPoolTable(range.band);
            const rows = bandPoolRows(range.band);
            expect(table.headings.length).toBe(1 + LOOT_THEMES.length);
            LOOT_THEMES.forEach((theme, t) => {
                const key = plainPoolKey(theme, range.band);
                const pool = new Set(floorLootPool(key));
                expect(new Set(rows.filter(row => row.odds[t] > 0).map(row => row.itemId))).toEqual(pool);
                for (const row of rows) {
                    const odds = pool.has(row.itemId) ? floorItemTileOdds(row.itemId, key) : 0;
                    expect(close(row.odds[t], odds), `${theme} ${range.band} ${row.itemId}`).toBe(true);
                }
            });
            expect(table.rows).toEqual(rows.map(row => [lootItemName(row.itemId), ...row.odds.map(lootChance)]));
        }
    });

    it('splits each dungeon’s floors where its signature items or lookalikes change, and covers every floor', () => {
        const loot = allDungeonFloorLoot();
        expect(loot.map(entry => entry.dungeonId)).toEqual(DUNGEONS.map(def => def.id));
        expect(DUNGEON_LOOT_TABLE.rows.length).toBe(DUNGEONS.length);
        for (const [i, def] of DUNGEONS.entries()) {
            const { ranges } = loot[i];
            expect(ranges[0].from).toBe(1);
            expect(ranges[ranges.length - 1].to).toBe(def.floors);
            for (let r = 1; r < ranges.length; r++) expect(ranges[r].from).toBe(ranges[r - 1].to + 1);
            for (const range of ranges) {
                // Up to five signature items, as the page says.
                expect(range.signatures.length).toBeLessThanOrEqual(5);
                for (let floor = range.from; floor <= range.to; floor++) {
                    const key = floorLootKey({ themeTags: def.themeTags, dungeonId: def.id, dungeonLevel: loot[i].dungeonLevel, floor });
                    expect(signatureItemsFor(key, SIGNATURE_LOOT)).toEqual(range.signatures);
                    expect(lookalikesFor(key)).toEqual(range.lookalikes);
                    expect(floorLootPool(key)).toBe(floorLootPool(range.key));
                    // "Every pool has at least a set amount of food in it."
                    expect(bellyPerItemTile(floorLootPool(key))).toBeGreaterThanOrEqual(BALANCE.floorLoot.minBellyPerItemTile);
                }
            }
        }
        expect(EOS_SIGNATURE_DUNGEON_COUNT).toBe(new Set(EOS_SIGNATURE_LOOT.map(row => row.dungeonId)).size);
        expect(OWN_SIGNATURE_DUNGEON_COUNT).toBe(Object.keys(LATE_SIGNATURE_ITEMS).length);
        // "three signature items each, on every floor"
        for (const entry of loot.filter(row => row.dungeonId in LATE_SIGNATURE_ITEMS)) {
            expect(entry.ranges.every(range => range.signatures.length === 3), entry.dungeonId).toBe(true);
        }
    });

    it('lists what a wall holds from `BURIED_LOOT_TABLE`', () => {
        expect(sum(BURIED_ODDS.map(row => row.odds))).toBeCloseTo(1, 12);
        expect(BURIED_ODDS.map(row => row.itemId)).toEqual([...new Set(BURIED_LOOT_TABLE.map(row => row.itemId))]);
        for (const row of BURIED_LOOT_TABLE) {
            const weight = sum(BURIED_LOOT_TABLE.filter(other => other.itemId === row.itemId).map(other => other.weight));
            expect(close(BURIED_ODDS.find(odds => odds.itemId === row.itemId)!.odds, weight / BURIED_LOOT_TOTAL_WEIGHT)).toBe(true);
        }
        expect(BURIED_TABLE.rows[0][0]).toBe('Pile of Poké');
    });

    it('writes a chance so a column of them compares', () => {
        expect(lootChance(0)).toBe('None');
        expect(lootChance(0.22)).toBe('22%');
        expect(lootChance(0.0345)).toBe('3.5%');
        expect(lootChance(0.0042)).toBe('0.42%');
        expect(lootChance(0.0015)).toBe('0.15%');
        expect(lootChance(0.00001)).toBe('Under 0.01%');
    });
});
