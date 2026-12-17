import { describe, expect, it } from 'vitest';
import {
    floorLootKey,
    floorLootPool,
    lookalikeRowTileOdds,
    lookalikeShare,
    lookalikesFor,
    lookalikesOnFloor,
    pickLookalike,
} from '../lib/items/floor-loot-pool';
import type { FloorLootKey } from '../lib/items/floor-loot-pool';
import { BALANCE } from './balance.config';
import { getDungeonById } from './dungeon-registry';
import { ITEM_REGISTRY, isLookalike } from './item-registry';
import { LOOKALIKE_LOOT } from './lookalike-loot';
import type { LookalikeLootRow } from './lookalike-loot';

/**
 * The lookalikes' floors (doc 06 §3.12, #6643; docs/audit/loot-pool-sources.md
 * §9): the hand-filled table's fixed parts, and the odds it is read at.
 */

const where = (row: LookalikeLootRow): string => `${row.dungeonId} ${row.itemId} ${row.fromFloor}-${row.toFloor}F`;

/** The plan's mapping table: every dungeon a lookalike may lie in. */
const NAMESAKES = new Set([
    'hidden-land', 'aegis-cave-rock', 'aegis-cave-ice', 'aegis-cave-steel', 'sky-peak-summit', 'sky-peak-pass',
    'sky-peak-7th-pass', 'surrounded-sea', 'miracle-sea', 'dark-crater', 'concealed-ruins', 'chasm-cave',
    'chasm-cave-depths', 'dark-hill', 'dark-hill-summit', 'temporal-tower', 'future-temporal-tower', 'spacial-rift',
    'steam-cave', 'mt-travail', 'world-abyss', 'mystifying-forest', 'the-nightmare', 'mystery-jungle',
]);

function keyFor(dungeonId: string, floor: number): FloorLootKey {
    const def = getDungeonById(dungeonId)!;
    return floorLootKey({ themeTags: def.themeTags, dungeonId, dungeonLevel: 50, floor });
}

function itemsOn(dungeonId: string): string[] {
    return [...new Set(LOOKALIKE_LOOT.filter(row => row.dungeonId === dungeonId).map(row => row.itemId))].sort();
}

describe('LOOKALIKE_LOOT', () => {
    it('names a namesake dungeon and a lookalike on every row, inside its floors', () => {
        for (const row of LOOKALIKE_LOOT) {
            expect(NAMESAKES.has(row.dungeonId), where(row)).toBe(true);
            const def = getDungeonById(row.dungeonId);
            expect(def, where(row)).toBeDefined();
            expect(isLookalike(ITEM_REGISTRY[row.itemId]), where(row)).toBe(true);
            expect(Number.isInteger(row.fromFloor) && Number.isInteger(row.toFloor), where(row)).toBe(true);
            expect(row.fromFloor, where(row)).toBeGreaterThanOrEqual(1);
            expect(row.toFloor, where(row)).toBeGreaterThanOrEqual(row.fromFloor);
            expect(row.toFloor, where(row)).toBeLessThanOrEqual(def!.floors);
        }
    });

    it('has every lookalike but the Y-Ray Specs, which lie on no floor', () => {
        const items = new Set(LOOKALIKE_LOOT.map(row => row.itemId));
        const lookalikes = Object.values(ITEM_REGISTRY).filter(item => isLookalike(item)).map(item => item.id);
        expect(lookalikes.filter(id => !items.has(id))).toEqual(['yray_specs']);
    });

    it('lists no row twice', () => {
        const keys = LOOKALIKE_LOOT.map(where);
        expect(new Set(keys).size).toBe(keys.length);
    });

    it('resolves "all dungeons", "post-story" and "onwards" by the EoS positions', () => {
        const everywhere = [...NAMESAKES];
        const story = new Set(['steam-cave', 'chasm-cave', 'chasm-cave-depths', 'dark-hill', 'dark-hill-summit', 'hidden-land', 'temporal-tower', 'future-temporal-tower']);
        const postStory = everywhere.filter(id => !story.has(id));
        const dungeonsOf = (itemId: string) =>
            [...new Set(LOOKALIKE_LOOT.filter(row => row.itemId === itemId).map(row => row.dungeonId))].sort();
        expect(dungeonsOf('reviser_seed')).toEqual([...everywhere].sort());
        expect(dungeonsOf('slip_seed')).toEqual([...everywhere].sort());
        expect(dungeonsOf('dropeye_seed')).toEqual([...postStory].sort());
        expect(dungeonsOf('wander_gummi')).toEqual([...postStory].sort());
        // From Hidden Land on, less the Aegis Caves, where it does nothing.
        expect(dungeonsOf('dough_seed')).toEqual(
            ['hidden-land', 'temporal-tower', 'future-temporal-tower', ...postStory.filter(id => !id.startsWith('aegis-cave'))].sort(),
        );
        expect(dungeonsOf('gaggle_specs')).toEqual(['sky-peak-7th-pass', 'sky-peak-pass', 'sky-peak-summit']);
        expect(dungeonsOf('no_slip_cap')).toEqual(['concealed-ruins', 'miracle-sea', 'spacial-rift', 'surrounded-sea']);
        expect(dungeonsOf('via_seed')).toEqual(['mt-travail', 'steam-cave', 'world-abyss']);
        // The Mix Elixir is on Temporal Tower's main-story list only.
        expect(dungeonsOf('mix_elixir')).toContain('temporal-tower');
        expect(dungeonsOf('mix_elixir')).not.toContain('future-temporal-tower');
    });

    it('stops Concealed Ruins at EoS B27F but for the two EoS B28-29F holds', () => {
        expect(itemsOn('concealed-ruins').length).toBeGreaterThan(2);
        const deep = LOOKALIKE_LOOT.filter(row => row.dungeonId === 'concealed-ruins' && row.toFloor === 22);
        expect(deep.map(row => [row.itemId, row.fromFloor])).toEqual([['gone_pebble', 21], ['wander_gummi', 21]]);
        expect(lookalikesFor(keyFor('concealed-ruins', 22)).map(row => row.itemId)).toEqual(['gone_pebble', 'wander_gummi']);
    });
});

describe('the lookalikes’ odds (BALANCE.floorLoot.lookalikes)', () => {
    const { measuredTileOdds, assumedTileOdds } = BALANCE.floorLoot.lookalikes;

    it('keys every measured figure on a dungeon or a range the table has, and an item that lies there', () => {
        for (const [key, odds] of Object.entries(measuredTileOdds)) {
            const [dungeonId, range] = key.split('@');
            const rows = LOOKALIKE_LOOT.filter(
                row => row.dungeonId === dungeonId && (range === undefined || `${row.fromFloor}-${row.toFloor}` === range),
            );
            expect(rows.length, key).toBeGreaterThan(0);
            for (const itemId of Object.keys(odds)) {
                expect(rows.some(row => row.itemId === itemId), `${key} ${itemId}`).toBe(true);
            }
        }
    });

    it('reads the ROM’s figures where #6021 measured them, and the assumption elsewhere', () => {
        const odds = (dungeonId: string, itemId: string, floor = 1) =>
            lookalikesFor(keyFor(dungeonId, floor)).find(row => row.itemId === itemId)?.tileOdds;
        expect(odds('mt-travail', 'dropeye_seed')).toBeCloseTo(0.0031, 10);
        expect(odds('world-abyss', 'gone_pebble')).toBeCloseTo(0.0045, 10);
        expect(odds('world-abyss', 'via_seed')).toBeCloseTo(0.0037, 10);
        expect(odds('the-nightmare', 'wander_gummi')).toBeCloseTo(0.0049, 10);
        expect(odds('concealed-ruins', 'gone_pebble', 1)).toBeCloseTo(0.0037, 10);
        expect(odds('concealed-ruins', 'gone_pebble', 22)).toBeCloseTo(0.0122, 10);
        // Floor 21 is on both of Concealed Ruins' ranges: the higher wins.
        expect(odds('concealed-ruins', 'gone_pebble', 21)).toBeCloseTo(0.0122, 10);
        expect(odds('mt-travail', 'wander_gummi')).toBeCloseTo(assumedTileOdds / 100, 10);
        for (const itemId of ['gaggle_specs', 'no_slip_cap', 'gravelyrock']) {
            for (const row of LOOKALIKE_LOOT.filter(r => r.itemId === itemId)) {
                expect(lookalikeRowTileOdds(row), where(row)).toBe(assumedTileOdds / 100);
            }
        }
    });

    it('takes a share of the non-pile, non-treasure draws that lands each item on its EoS figure, never all of them', () => {
        const poolShare = (1 - BALANCE.moneyPileChance) * (1 - BALANCE.floorLoot.treasureShare);
        for (const row of LOOKALIKE_LOOT) {
            for (const floor of [row.fromFloor, row.toFloor]) {
                const key = keyFor(row.dungeonId, floor);
                const share = lookalikeShare(key);
                expect(share, where(row)).toBeGreaterThan(0);
                expect(share, where(row)).toBeLessThan(0.1);
                const total = lookalikesFor(key).reduce((sum, r) => sum + r.tileOdds, 0);
                expect(poolShare * share, where(row)).toBeCloseTo(total, 12);
            }
        }
    });

    it('is no step at all on a floor no row covers, nor for a run with no dungeon', () => {
        expect(lookalikeShare(keyFor('tiny-woods', 1))).toBe(0);
        expect(lookalikeShare(keyFor('sky-tower', 5))).toBe(0);
        expect(lookalikeShare({ theme: 'neutral', band: 'deep', dungeonId: null, floor: 3 })).toBe(0);
        expect(pickLookalike(keyFor('tiny-woods', 1), 0.5)).toBeUndefined();
    });

    it('picks by tile odds, in item-id order', () => {
        const key = keyFor('world-abyss', 1);
        const rows = lookalikesFor(key);
        expect(rows.map(row => row.itemId)).toEqual([...rows.map(row => row.itemId)].sort());
        expect(pickLookalike(key, 0)).toBe(rows[0].itemId);
        expect(pickLookalike(key, 0.999999)).toBe(rows[rows.length - 1].itemId);
        const total = rows.reduce((sum, row) => sum + row.tileOdds, 0);
        let start = 0;
        for (const row of rows) {
            const mid = (start + row.tileOdds / 2) / total;
            expect(pickLookalike(key, mid), row.itemId).toBe(row.itemId);
            start += row.tileOdds;
        }
    });

    it('builds from a fixture table the same way', () => {
        const fixture: LookalikeLootRow[] = [
            { dungeonId: 'tiny-woods', itemId: 'slip_seed', fromFloor: 2, toFloor: 3 },
            { dungeonId: 'tiny-woods', itemId: 'oren_berry', fromFloor: 1, toFloor: 2 },
        ];
        const key = (floor: number): FloorLootKey => ({ theme: 'orchard', band: 'beginner', dungeonId: 'tiny-woods', floor });
        expect(lookalikesOnFloor(key(1), fixture).map(row => row.itemId)).toEqual(['oren_berry']);
        expect(lookalikesOnFloor(key(2), fixture).map(row => row.itemId)).toEqual(['oren_berry', 'slip_seed']);
        expect(lookalikesOnFloor(key(4), fixture)).toEqual([]);
    });

    it('leaves every floor pool without a lookalike', () => {
        for (const dungeonId of NAMESAKES) {
            const pool = floorLootPool(keyFor(dungeonId, 1));
            expect(pool.filter(id => isLookalike(ITEM_REGISTRY[id])), dungeonId).toEqual([]);
        }
    });
});
