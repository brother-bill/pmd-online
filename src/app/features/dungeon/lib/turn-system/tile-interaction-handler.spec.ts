import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { AppEvents, EventBus } from '../../../../shared/events';
import { POKE_MONEY_ITEM_ID } from '../../../../shared/config/item-registry';
import { TrapType } from '../../../../shared/config/trap-table';
import { logLine, type LogLine } from '../../../../shared/lib/log-line/log-line';
import { pushLog, pushLogKeys } from '../../../../../testing/log-text';
import type { Tile } from '../../../../shared/lib/floor-generator';
import { DungeonStateManager } from '../dungeon-state';
import type { DungeonTurnStore, UnpaidItem } from './dungeon-turn.store';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { TileInteractionHandler } from './tile-interaction-handler';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * The leader's own tile, one branch at a time: what `checkLeaderTile` does
 * with a Poké pile, a shop ware, a full bag, and a tile carrying more than
 * one thing. Until this file the handler was only covered sideways — by the
 * shop, staircase and trap specs, each of which drives the branch it owns —
 * and the Poké pickup was covered by nothing at all (STATUS.md).
 */

/** Open floor; tiles inside `shop` carry the generator's kecleon-shop flag. */
function makeTiles(width: number, height: number, shop: { x: number; y: number }[]): Tile[][] {
    const inShop = new Set(shop.map(p => `${p.x},${p.y}`));
    const tiles: Tile[][] = [];
    for (let x = 0; x < width; x++) {
        tiles.push([]);
        for (let y = 0; y < height; y++) {
            tiles[x].push({
                terrain_flags: {
                    terrain_type: 1,
                    f_in_monster_house: false,
                    f_in_kecleon_shop: inShop.has(`${x},${y}`),
                },
                spawn_or_visibility_flags: { f_item: false, f_stairs: false, f_trap: false },
            } as unknown as Tile);
        }
    }
    return tiles;
}

/** A 2×2 carpet in the middle of a 6×6 floor; (0,0)–(1,1) is plain floor. */
const CARPET = [
    { x: 2, y: 2 },
    { x: 3, y: 2 },
    { x: 2, y: 3 },
    { x: 3, y: 3 },
];
const ON_CARPET = { x: 2, y: 2 };
const OFF_CARPET = { x: 0, y: 0 };

const APPLE = 'apple';
const ORAN = 'oran_berry';
const BAG_CAP = 16;

/**
 * The slice of the signal store this handler touches — bag, run money and
 * the shop ledger — with real bookkeeping, so an assertion reads the state
 * the handler left behind rather than which method it happened to call.
 */
function fakeStore(options: { fullBag?: boolean; hostile?: boolean } = {}) {
    const inventory: { itemKey: string; count: number; sticky?: boolean }[] = options.fullBag
        ? Array.from({ length: BAG_CAP }, (_, i) => ({ itemKey: `filler_${i}`, count: 1 }))
        : [];
    let unpaid: UnpaidItem[] = [];
    let money = 0;
    const hostile = options.hostile ?? false;
    return {
        inventory: () => inventory,
        addToInventory: vi.fn((itemKey: string, count = 1) => {
            const slot = inventory.find(i => i.itemKey === itemKey);
            if (slot) slot.count += count;
            else if (inventory.length >= BAG_CAP) return false;
            else inventory.push({ itemKey, count });
            return true;
        }),
        looseCount: (itemKey: string) =>
            inventory.reduce((n, i) => (i.itemKey === itemKey && !i.sticky ? n + i.count : n), 0),
        runMoney: () => money,
        earnRunMoney: vi.fn((amount: number) => {
            money = Math.max(0, money + amount);
        }),
        unpaidItems: () => unpaid,
        holdForPurchase(entry: UnpaidItem) {
            unpaid = [...unpaid, entry];
        },
        commitShopTheft() {
            const value = unpaid.reduce((sum, i) => sum + i.price, 0);
            unpaid = [];
            return value;
        },
        shopHostile: () => hostile,
        setOnShopCarpet: vi.fn(),
        floorNumber: () => 3,
    };
}

function harness(options: { fullBag?: boolean; hostile?: boolean } = {}) {
    const state = new DungeonStateManager();
    state.processGenerationResult(makeTiles(6, 6, CARPET), NEUTRAL_LOOT_KEY);
    const store = fakeStore(options);
    const handler = new TileInteractionHandler(state, store as unknown as DungeonTurnStore);
    const keys: string[] = [];
    const lines: string[] = [];
    const toKeys = pushLogKeys(keys);
    const toLines = pushLog(lines);
    const context = {
        addMessage: (key: string | LogLine, params?: Record<string, string | number>) => {
            toKeys(key as string, params);
            toLines(key as string, params);
        },
    } as unknown as TurnEngineContext;
    const leader = { isPlayer: true, speciesName: 'Piplup', stats: { hp: 20 } } as DungeonEntity;
    const emitted: { event: string; payload: unknown }[] = [];
    for (const event of [
        AppEvents.ITEM_PICKED_UP,
        AppEvents.FLOOR_ADVANCED,
        AppEvents.TRAP_TRIGGERED,
    ]) {
        EventBus.on(event, (payload: unknown) => emitted.push({ event, payload }));
    }
    const step = (at: { x: number; y: number }) => handler.checkTile(leader, at, context);
    return { state, store, step, keys, lines, emitted, context };
}

describe('TileInteractionHandler — a Poké pile', () => {
    it('credits the whole pile to run money and never touches the bag', () => {
        const { state, store, step, keys, lines, emitted } = harness();
        state.setItemAt(OFF_CARPET.x, OFF_CARPET.y, POKE_MONEY_ITEM_ID, 37);

        const result = step(OFF_CARPET);

        expect(result).toEqual({ type: 'item', itemKey: POKE_MONEY_ITEM_ID });
        expect(store.earnRunMoney).toHaveBeenCalledExactlyOnceWith(37);
        expect(store.runMoney()).toBe(37);
        expect(store.addToInventory).not.toHaveBeenCalled();
        expect(store.inventory()).toEqual([]);
        expect(state.getTileStateAt(OFF_CARPET.x, OFF_CARPET.y)?.hasItem?.pickedUp).toBe(true);
        expect(keys).toEqual(['dungeon.log.tile.poke-picked-up']);
        expect(lines).toEqual(['Picked up 37 Poké!']);
        // The same claim floor loot makes, so MP arbitrates the pile too
        expect(emitted).toEqual([
            {
                event: AppEvents.ITEM_PICKED_UP,
                payload: {
                    x: OFF_CARPET.x,
                    y: OFF_CARPET.y,
                    itemKey: POKE_MONEY_ITEM_ID,
                    count: 37,
                    missionId: undefined,
                },
            },
        ]);
    });

    it('is still picked up when the bag is full — it never needed a slot', () => {
        const { state, store, step } = harness({ fullBag: true });
        state.setItemAt(OFF_CARPET.x, OFF_CARPET.y, POKE_MONEY_ITEM_ID, 12);

        const result = step(OFF_CARPET);

        expect(result.type).toBe('item');
        expect(store.runMoney()).toBe(12);
        expect(store.addToInventory).not.toHaveBeenCalled();
        expect(store.inventory()).toHaveLength(BAG_CAP);
        expect(store.inventory().some(i => i.itemKey === POKE_MONEY_ITEM_ID)).toBe(false);
        expect(state.getTileStateAt(OFF_CARPET.x, OFF_CARPET.y)?.hasItem?.pickedUp).toBe(true);
    });

    it('an already-taken pile pays nothing a second time', () => {
        const { state, store, step } = harness();
        state.setItemAt(OFF_CARPET.x, OFF_CARPET.y, POKE_MONEY_ITEM_ID, 20);

        step(OFF_CARPET);
        const again = step(OFF_CARPET);

        expect(again.type).toBe('none');
        expect(store.runMoney()).toBe(20);
    });
});

describe('TileInteractionHandler — floor loot names the item with its article', () => {
    // Playtest 2026-10-17: "You picked up a Apple!" — en.json wrote "a" round
    // every name. The article now comes with the item (`indefiniteItem`).
    for (const [itemKey, line] of [
        ['apple_red', 'You picked up an Apple!'],
        ['oran_berry', 'You picked up an Oran Berry!'],
        ['reviver_seed', 'You picked up a Reviver Seed!'],
    ] as const) {
        it(line, () => {
            const { state, step, keys, lines } = harness();
            state.setItemAt(OFF_CARPET.x, OFF_CARPET.y, itemKey, 1);

            step(OFF_CARPET);

            expect(keys).toEqual(['dungeon.log.tile.item-picked-up']);
            expect(lines).toEqual([line]);
        });
    }
});

describe('TileInteractionHandler — goods from another player (doc 100 §4.8)', () => {
    it.each([false, true])('leaves what the day’s limit refuses, before any swap is offered (full bag: %s)', fullBag => {
        const { state, store, step, keys, emitted, context } = harness({ fullBag });
        context.floorItemRefusal = at => (at.x === OFF_CARPET.x ? logLine('dungeon.log.mp.goods-limit', { item: 'Oran Berry', max: 50 }) : null);
        state.setItemAt(OFF_CARPET.x, OFF_CARPET.y, ORAN, 1);
        state.setItemAt(1, 0, ORAN, 1);

        expect(step(OFF_CARPET)).toEqual({ type: 'none' });
        expect(keys).toEqual(['dungeon.log.mp.goods-limit']);
        expect(store.addToInventory).not.toHaveBeenCalled();
        expect(state.getTileStateAt(OFF_CARPET.x, OFF_CARPET.y)?.hasItem?.pickedUp).toBe(false);
        expect(emitted).toEqual([]);

        // The next tile holds the floor's own: taken, or swapped for, as ever.
        expect(step({ x: 1, y: 0 }).type).toBe(fullBag ? 'full-bag' : 'item');
    });

    it('says a pickup was off this player’s floor alone, so the party is asked for nothing', () => {
        const { state, step, emitted } = harness();
        state.setItemAt(OFF_CARPET.x, OFF_CARPET.y, ORAN, 1);
        state.markOwnItem(OFF_CARPET.x, OFF_CARPET.y);
        step(OFF_CARPET);
        expect(emitted.map(entry => entry.payload)).toEqual([expect.objectContaining({ itemKey: ORAN, own: true })]);
    });
});

describe('TileInteractionHandler — a Kecleon shop ware', () => {
    it('is HELD while Kecleon is calm: in the bag, and on the unpaid ledger', () => {
        const { state, store, step, keys } = harness();
        state.setShopItemAt(ON_CARPET.x, ON_CARPET.y, ORAN, 1, 120);

        const result = step(ON_CARPET);

        expect(result).toEqual({ type: 'item', itemKey: ORAN });
        expect(store.inventory()).toEqual([{ itemKey: ORAN, count: 1 }]);
        expect(store.unpaidItems()).toEqual([
            { itemKey: ORAN, count: 1, price: 120, from: { ...ON_CARPET } },
        ]);
        expect(keys).toEqual(['dungeon.log.shop.held-for-purchase']);
        expect(keys).not.toContain('dungeon.log.tile.item-picked-up');
    });

    it('is plain floor loot once Kecleon is hostile: in the bag, owed to nobody', () => {
        const { state, store, step, keys } = harness({ hostile: true });
        state.setShopItemAt(ON_CARPET.x, ON_CARPET.y, ORAN, 1, 120);

        const result = step(ON_CARPET);

        expect(result).toEqual({ type: 'item', itemKey: ORAN });
        expect(store.inventory()).toEqual([{ itemKey: ORAN, count: 1 }]);
        expect(store.unpaidItems()).toEqual([]);
        expect(state.getTileStateAt(ON_CARPET.x, ON_CARPET.y)?.hasItem?.pickedUp).toBe(true);
        expect(keys).toEqual(['dungeon.log.tile.item-picked-up']);
    });

    it('a calm shop with a full bag cannot hand the ware over — no swap offered', () => {
        const { state, store, step, keys } = harness({ fullBag: true });
        state.setShopItemAt(ON_CARPET.x, ON_CARPET.y, ORAN, 1, 120);

        const result = step(ON_CARPET);

        // `none`, not `full-bag`: a swap onto Kecleon's shelf would mint or
        // gift an item depending on which way the price went
        expect(result.type).toBe('none');
        expect(store.unpaidItems()).toEqual([]);
        expect(state.getTileStateAt(ON_CARPET.x, ON_CARPET.y)?.hasItem?.pickedUp).toBe(false);
        expect(keys).toEqual(['dungeon.log.shop.bag-full']);
    });
});

describe('TileInteractionHandler — a full bag', () => {
    it('returns full-bag with the whole pile and leaves the item on the tile', () => {
        const { state, store, step, keys, emitted } = harness({ fullBag: true });
        state.setItemAt(OFF_CARPET.x, OFF_CARPET.y, APPLE, 3, 'mission-7');

        const result = step(OFF_CARPET);

        // The swap prompt trades for the PILE, and carries the find-item
        // objective along, so both have to ride on the result
        expect(result).toEqual({
            type: 'full-bag',
            itemKey: APPLE,
            itemCount: 3,
            missionId: 'mission-7',
        });
        expect(store.addToInventory).toHaveBeenCalledExactlyOnceWith(APPLE, 3);
        expect(store.inventory()).toHaveLength(BAG_CAP);
        expect(state.getTileStateAt(OFF_CARPET.x, OFF_CARPET.y)?.hasItem).toEqual({
            itemKey: APPLE,
            count: 3,
            pickedUp: false,
            missionId: 'mission-7',
        });
        // Nothing was picked up, so nothing is claimed or announced — the
        // engine's swap/leave prompt speaks next
        expect(keys).toEqual([]);
        expect(emitted).toEqual([]);
    });

    it('the same step with room in the bag picks it up', () => {
        const { state, store, step, keys } = harness();
        state.setItemAt(OFF_CARPET.x, OFF_CARPET.y, APPLE, 3);

        expect(step(OFF_CARPET)).toEqual({ type: 'item', itemKey: APPLE });
        expect(store.inventory()).toEqual([{ itemKey: APPLE, count: 3 }]);
        expect(state.getTileStateAt(OFF_CARPET.x, OFF_CARPET.y)?.hasItem?.pickedUp).toBe(true);
        expect(keys).toEqual(['dungeon.log.tile.item-picked-up']);
    });
});

describe('TileInteractionHandler — priority: item, then stairs, then trap', () => {
    const AT = OFF_CARPET;

    it('the item on the stairs is taken, the stairs ride along as an offer, the trap is untouched', () => {
        const { state, store, step, keys, emitted } = harness();
        state.setStairsAt(AT.x, AT.y);
        state.setItemAt(AT.x, AT.y, APPLE, 1);
        state.setTrapAt(AT.x, AT.y, TrapType.Slow);

        const result = step(AT);

        // #5511: the item first, and the stairs only ASK (the engine's
        // Proceed / Cancel); nothing leaves the floor from in here.
        expect(result).toEqual({ type: 'item', itemKey: APPLE, stairs: { kind: 'plain', at: AT } });
        expect(store.inventory()).toEqual([{ itemKey: APPLE, count: 1 }]);
        const tile = state.getTileStateAt(AT.x, AT.y);
        expect(tile?.hasItem?.pickedUp).toBe(true);
        expect(tile?.hasTrap?.revealed).toBe(false);
        expect(keys).toEqual(['dungeon.log.tile.item-picked-up']);
        expect(emitted.map(e => e.event)).toEqual([AppEvents.ITEM_PICKED_UP]);
    });

    it('an item wins over a trap — the trap under it stays hidden and unsprung', () => {
        const { state, store, step, keys, emitted } = harness();
        state.setItemAt(AT.x, AT.y, APPLE, 1);
        state.setTrapAt(AT.x, AT.y, TrapType.Slow);

        const result = step(AT);

        expect(result).toEqual({ type: 'item', itemKey: APPLE });
        expect(store.inventory()).toEqual([{ itemKey: APPLE, count: 1 }]);
        expect(state.getTileStateAt(AT.x, AT.y)?.hasTrap?.revealed).toBe(false);
        expect(keys).toEqual(['dungeon.log.tile.item-picked-up']);
        expect(emitted.map(e => e.event)).toEqual([AppEvents.ITEM_PICKED_UP]);
    });

    it('a Poké pile outranks a trap the same way', () => {
        const { state, store, step } = harness();
        state.setItemAt(AT.x, AT.y, POKE_MONEY_ITEM_ID, 5);
        state.setTrapAt(AT.x, AT.y, TrapType.Slow);

        expect(step(AT).type).toBe('item');
        expect(store.runMoney()).toBe(5);
        expect(state.getTileStateAt(AT.x, AT.y)?.hasTrap?.revealed).toBe(false);
    });

    it('a full bag outranks the trap too: the step ends at the swap prompt', () => {
        const { state, step, emitted } = harness({ fullBag: true });
        state.setItemAt(AT.x, AT.y, APPLE, 1);
        state.setTrapAt(AT.x, AT.y, TrapType.Slow);

        expect(step(AT).type).toBe('full-bag');
        expect(state.getTileStateAt(AT.x, AT.y)?.hasTrap?.revealed).toBe(false);
        expect(emitted).toEqual([]);
    });

    it('once the item is gone the trap is what the tile does', () => {
        const { state, step, keys, emitted } = harness();
        state.setItemAt(AT.x, AT.y, APPLE, 1);
        state.setTrapAt(AT.x, AT.y, TrapType.Slow);
        step(AT);
        keys.length = 0;
        emitted.length = 0;

        const result = step(AT);

        expect(result).toEqual({ type: 'trap', trapType: TrapType.Slow, hiddenTrap: true });
        expect(state.getTileStateAt(AT.x, AT.y)?.hasTrap?.revealed).toBe(true);
        expect(keys).toEqual(['dungeon.log.trap.sprung']);
        expect(emitted).toEqual([
            {
                event: AppEvents.TRAP_TRIGGERED,
                payload: { x: AT.x, y: AT.y, trapType: TrapType.Slow },
            },
        ]);
    });
});
