import { convertFurniture } from '../../../shared/config/furniture-switch';
import { usePacks } from '../../../shared/config/pack-switch';
import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { beforeEach, describe, expect, it } from 'vitest';
import { AppEvents, EventBus } from '../../../shared/events';
import { pushLog } from '../../../../testing/log-text';
import { BALANCE } from '../../../shared/config/balance.config';
import {
    dungeonBuyPrice,
    dungeonSellPrice,
    dungeonShopPlacement,
    dungeonShopStock,
    isPurpleStall,
} from '../../../shared/config/shops/kecleon-shop.config';
import { ITEM_REGISTRY } from '../../../shared/config/item-registry';
import { DungeonStateManager } from './dungeon-state';
import { splitCarriedSpend } from './carried-money';
import {
    checkoutSheet,
    commitShopTheft,
    payShopDebt,
    putBackShopItems,
} from './kecleon-shop';
import { TileInteractionHandler } from './turn-system/tile-interaction-handler';
import { TurnEngine } from './turn-system/turn-engine';
import type { ShopCheckoutChoice, ShopCheckoutSheet } from './kecleon-shop';
import type { UnpaidItem } from './turn-system/dungeon-turn.store';
import type { DungeonTurnStore } from './turn-system/dungeon-turn.store';
import type { DungeonEntity, TurnEngineContext } from './turn-system/entity-types';
import type { Tile } from '../../../shared/lib/floor-generator';
import { NEUTRAL_LOOT_KEY } from '../../../shared/lib/items/floor-loot-pool';

/**
 * G3 (doc 30 §1.3) — the in-dungeon Kecleon shop, end to end at the level
 * where its rules live: the generator flag becoming a carpet, a ware becoming
 * "held for purchase", the pay/put-back/steal fork, and the seed determinism
 * the multiplayer floor depends on.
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

/** A 2×2 carpet in the middle of a 6×6 floor. */
const CARPET = [
    { x: 2, y: 2 },
    { x: 3, y: 2 },
    { x: 2, y: 3 },
    { x: 3, y: 3 },
];

const ORAN = 'oran_berry';
const APPLE = 'apple';

function makeState(shop = CARPET): DungeonStateManager {
    const state = new DungeonStateManager();
    state.processGenerationResult(makeTiles(6, 6, shop), NEUTRAL_LOOT_KEY);
    return state;
}

/**
 * A store that behaves like the real signal store for everything the shop
 * touches — bag, run money and the unpaid ledger — without pulling the
 * signal store (and Angular's DI) into a logic spec.
 */
function fakeStore(inventory: { itemKey: string; count: number; sticky?: boolean }[] = []) {
    let unpaid: UnpaidItem[] = [];
    let money = 0;
    let wallet = 0;
    /** The wallet the save holds now, when it differs from what was bound (`rereadWallet`). */
    let savedWallet: number | null = null;
    let rereads = 0;
    /** What reached the save: every wallet debit, in order. */
    const walletDebits: number[] = [];
    let hostile = false;
    let theftValue = 0;
    let onCarpet = false;
    const messages: string[] = [];
    return {
        messages,
        inventory: () => inventory,
        bagCap: () => 16,
        addToInventory(itemKey: string, count = 1) {
            const slot = inventory.find(i => i.itemKey === itemKey);
            if (slot) slot.count += count;
            else if (inventory.length >= 16) return false;
            else inventory.push({ itemKey, count });
            return true;
        },
        /** Sticky Trap: glue the first clean pile (deterministic here). */
        makeRandomItemSticky() {
            const slot = inventory.find(i => !i.sticky && i.count > 0);
            if (!slot) return null;
            slot.sticky = true;
            return slot.itemKey;
        },
        /** Spendable copies — a sticky pile is not one (doc 30 §1.4). */
        looseCount(itemKey: string) {
            return inventory.reduce(
                (n, i) => (i.itemKey === itemKey && !i.sticky ? n + i.count : n),
                0,
            );
        },
        removeFromInventory(itemKey: string, count = 1) {
            // Skips sticky piles and reports what it actually took, like the
            // real store — a stand-in that lied here would hide exactly the
            // stuck-ware case `putBackShopItems` now guards.
            const slot = inventory.find(i => i.itemKey === itemKey && !i.sticky);
            if (!slot) return 0;
            const took = Math.min(slot.count, count);
            slot.count -= took;
            if (slot.count <= 0) inventory.splice(inventory.indexOf(slot), 1);
            return took;
        },
        /** The bag UI's own verb: one whole slot, never a sticky one. */
        removeInventorySlot(index: number) {
            const slot = inventory[index];
            if (!slot || slot.sticky) return null;
            inventory.splice(index, 1);
            return slot;
        },
        takeChosenStack: () => undefined,
        runMoney: () => money,
        earnRunMoney(amount: number) {
            money = Math.max(0, money + amount);
        },
        setRunMoney(amount: number) {
            money = amount;
        },
        walletMoney: () => wallet,
        walletDebits,
        setWallet(amount: number) {
            wallet = amount;
        },
        /** Money paid into the saved wallet after the run bound its own figure. */
        setSavedWallet(amount: number) {
            savedWallet = amount;
        },
        rereads: () => rereads,
        /** The real store reads the save again and binds what it says. */
        async rereadWallet() {
            rereads++;
            if (savedWallet !== null) wallet = savedWallet;
        },
        carriedMoney: () => money + wallet,
        /** The real store's split, run money first (`splitCarriedSpend`). */
        spendCarriedMoney(amount: number) {
            const spend = splitCarriedSpend(money, wallet, amount);
            if (!spend) return false;
            money -= spend.fromRun;
            wallet -= spend.fromWallet;
            if (spend.fromWallet > 0) walletDebits.push(spend.fromWallet);
            return true;
        },
        unpaidItems: () => unpaid,
        holdForPurchase(entry: UnpaidItem) {
            unpaid = [...unpaid, entry];
        },
        releaseUnpaid(itemKey: string, from?: { x: number; y: number }) {
            const index = unpaid.findIndex(
                i => i.itemKey === itemKey && (!from || (i.from.x === from.x && i.from.y === from.y)),
            );
            if (index >= 0) unpaid = unpaid.filter((_, i) => i !== index);
        },
        clearUnpaid() {
            unpaid = [];
        },
        commitShopTheft() {
            const value = unpaid.reduce((sum, i) => sum + i.price, 0);
            unpaid = [];
            hostile = true;
            theftValue += value;
            return value;
        },
        shopHostile: () => hostile,
        setShopHostile(value: boolean) {
            hostile = value;
        },
        shopTheftValue: () => theftValue,
        bookStolenWare(price: number) {
            theftValue += price;
        },
        onShopCarpet: () => onCarpet,
        setOnShopCarpet(value: boolean) {
            onCarpet = value;
        },
        shopDebt: () => unpaid.reduce((sum, i) => sum + i.price, 0),
        floorNumber: () => 1,
        addMessage(text: string) {
            messages.push(text);
        },
    };
}

type FakeStore = ReturnType<typeof fakeStore>;

function harness(options: { stocked?: boolean; shop?: { x: number; y: number }[] } = {}) {
    const state = makeState(options.shop);
    if (options.stocked !== false) {
        state.setShopItemAt(2, 2, ORAN, 1, 120);
    }
    const store = fakeStore();
    const handler = new TileInteractionHandler(state, store as unknown as DungeonTurnStore);
    const messages: string[] = [];
    const context = {
        addMessage: pushLog(messages),
    } as unknown as TurnEngineContext;
    const player = { isPlayer: true, stats: { hp: 20 } } as DungeonEntity;
    return { state, store, handler, context, player, messages };
}

describe('kecleon shop — the generator flag becomes a shop', () => {
    it('reads f_in_kecleon_shop off the floor (it used to be ignored entirely)', () => {
        const state = makeState();
        expect(state.hasKecleonShop()).toBe(true);
        expect(state.isShopTileAt(2, 2)).toBe(true);
        expect(state.isShopTileAt(0, 0)).toBe(false);
        expect(state.getShopTiles()).toHaveLength(4);
    });

    it('a floor without the flag has no shop', () => {
        const state = makeState([]);
        expect(state.hasKecleonShop()).toBe(false);
        expect(state.getShopTiles()).toHaveLength(0);
        expect(state.getShopDoorTiles()).toHaveLength(0);
    });

    it('the doorway ring is the walkable border around the carpet', () => {
        const doors = makeState().getShopDoorTiles();
        // Every door is off the carpet and orthogonally next to it
        for (const door of doors) {
            expect(CARPET.some(t => t.x === door.x && t.y === door.y)).toBe(false);
            const adjacent = CARPET.some(
                t => Math.abs(t.x - door.x) + Math.abs(t.y - door.y) === 1,
            );
            expect(adjacent).toBe(true);
        }
        expect(doors.length).toBeGreaterThan(0);
    });

    it('free loot on the carpet is cleared before the wares go down', () => {
        const state = makeState();
        state.setItemAt(2, 2, APPLE, 1);
        state.clearShopFloorItems();
        expect(state.getTileStateAt(2, 2)?.hasItem).toBeUndefined();
    });

    it('a priced ware is marked as the shop’s, a floor item is not', () => {
        const state = makeState();
        state.setShopItemAt(2, 2, ORAN, 1, 90);
        state.setItemAt(4, 4, APPLE, 1);
        expect(state.getTileStateAt(2, 2)?.hasItem?.shopPrice).toBe(90);
        expect(state.getTileStateAt(4, 4)?.hasItem?.shopPrice).toBeUndefined();
    });
});

describe('kecleon shop — held for purchase', () => {
    it('picking a ware up puts it in the bag but not in your name', () => {
        const { handler, context, player, store, messages } = harness();

        const result = handler.checkTile(player, { x: 2, y: 2 }, context);

        expect(result.type).toBe('item');
        expect(store.inventory()).toEqual([{ itemKey: ORAN, count: 1 }]);
        expect(store.unpaidItems()).toEqual([
            { itemKey: ORAN, count: 1, price: 120, from: { x: 2, y: 2 } },
        ]);
        expect(store.shopDebt()).toBe(120);
        expect(messages.join(' ')).toMatch(/120 Poké/);
    });

    it('announces the pickup as a claim, so MP still arbitrates it', () => {
        const { handler, context, player } = harness();
        const emit = vi.spyOn(EventBus, 'emit');

        handler.checkTile(player, { x: 2, y: 2 }, context);

        expect(emit).toHaveBeenCalledWith(AppEvents.ITEM_PICKED_UP, {
            x: 2,
            y: 2,
            itemKey: ORAN,
            count: 1,
        });
        emit.mockRestore();
    });

    it('a full bag cannot pick a ware up at all (no swap inside a shop)', () => {
        const { state, handler, context, player, store, messages } = harness();
        for (let i = 0; i < 16; i++) store.inventory().push({ itemKey: `filler_${i}`, count: 1 });

        handler.checkTile(player, { x: 2, y: 2 }, context);

        expect(store.unpaidItems()).toHaveLength(0);
        expect(state.getTileStateAt(2, 2)?.hasItem?.pickedUp).toBe(false);
        expect(messages.join(' ')).toMatch(/bag is full/i);
    });

    it('walking the carpet with nothing held never prompts', () => {
        const { handler, context, player } = harness({ stocked: false });
        expect(handler.checkTile(player, { x: 2, y: 2 }, context).type).toBe('none');
        expect(handler.checkTile(player, { x: 0, y: 0 }, context).type).toBe('none');
    });

    it('stepping OFF the carpet with a held ware asks for payment', () => {
        const { handler, context, player } = harness();
        handler.checkTile(player, { x: 2, y: 2 }, context);

        const result = handler.checkTile(player, { x: 1, y: 1 }, context);

        expect(result.type).toBe('shop-checkout');
    });

    it('moving WITHIN the carpet does not', () => {
        const { handler, context, player } = harness();
        handler.checkTile(player, { x: 2, y: 2 }, context);

        expect(handler.checkTile(player, { x: 3, y: 3 }, context).type).not.toBe('shop-checkout');
    });

    it('tracks whether the leader is standing on the carpet (the Sell entry)', () => {
        const { handler, context, player, store } = harness({ stocked: false });
        handler.checkTile(player, { x: 2, y: 2 }, context);
        expect(store.onShopCarpet()).toBe(true);
        handler.checkTile(player, { x: 0, y: 0 }, context);
        expect(store.onShopCarpet()).toBe(false);
    });
});

describe('kecleon shop — paying, putting back, and not', () => {
    function held(): { store: FakeStore; state: DungeonStateManager } {
        const state = makeState();
        state.setShopItemAt(2, 2, ORAN, 1, 120);
        const store = fakeStore();
        store.addToInventory(ORAN, 1);
        state.pickUpItem(2, 2);
        store.holdForPurchase({ itemKey: ORAN, count: 1, price: 120, from: { x: 2, y: 2 } });
        return { store, state };
    }

    it('the sheet reports the debt against what the run is carrying', () => {
        const { store } = held();
        store.setRunMoney(50);

        const sheet = checkoutSheet(store as unknown as DungeonTurnStore);

        expect(sheet.total).toBe(120);
        expect(sheet.money).toBe(50);
        expect(sheet.canPay).toBe(false);
        expect(sheet.lines).toHaveLength(1);
    });

    it('paying deducts the run money and the ware becomes yours', () => {
        const { store } = held();
        store.setRunMoney(200);

        expect(payShopDebt(store as unknown as DungeonTurnStore)).toBe(true);
        expect(store.runMoney()).toBe(80);
        expect(store.unpaidItems()).toHaveLength(0);
        expect(store.inventory()).toEqual([{ itemKey: ORAN, count: 1 }]);
    });

    it('paying short changes nothing at all', () => {
        const { store } = held();
        store.setRunMoney(119);

        expect(payShopDebt(store as unknown as DungeonTurnStore)).toBe(false);
        expect(store.runMoney()).toBe(119);
        expect(store.unpaidItems()).toHaveLength(1);
    });

    /**
     * Owner 2026-12-06 (split from #5850): Poké carried into the dungeon
     * pays. A player with 3,000 in the wallet and nothing picked up yet was
     * told they had nothing.
     */
    describe('the wallet brought in pays too', () => {
        it('the sheet counts it, and paying with ONLY wallet money works', () => {
            const { store } = held();
            store.setWallet(3000);

            const sheet = checkoutSheet(store as unknown as DungeonTurnStore);
            expect(sheet).toMatchObject({ total: 120, money: 3000, canPay: true });

            expect(payShopDebt(store as unknown as DungeonTurnStore)).toBe(true);
            expect(store.walletMoney()).toBe(2880);
            expect(store.walletDebits).toEqual([120]);
            expect(store.unpaidItems()).toHaveLength(0);
            expect(store.inventory()).toEqual([{ itemKey: ORAN, count: 1 }]);
        });

        it('run money goes first, and only the rest leaves the wallet', () => {
            const { store } = held();
            store.setRunMoney(50);
            store.setWallet(100);

            expect(payShopDebt(store as unknown as DungeonTurnStore)).toBe(true);
            expect(store.runMoney()).toBe(0);
            expect(store.walletMoney()).toBe(30);
            expect(store.walletDebits).toEqual([70]);
        });

        it('run money that covers it all leaves the wallet untouched', () => {
            const { store } = held();
            store.setRunMoney(200);
            store.setWallet(500);

            expect(payShopDebt(store as unknown as DungeonTurnStore)).toBe(true);
            expect(store.runMoney()).toBe(80);
            expect(store.walletMoney()).toBe(500);
            expect(store.walletDebits).toEqual([]);
        });

        it('short across both purses changes neither', () => {
            const { store } = held();
            store.setRunMoney(60);
            store.setWallet(59);

            expect(checkoutSheet(store as unknown as DungeonTurnStore).canPay).toBe(false);
            expect(payShopDebt(store as unknown as DungeonTurnStore)).toBe(false);
            expect(store.runMoney()).toBe(60);
            expect(store.walletMoney()).toBe(59);
            expect(store.walletDebits).toEqual([]);
            expect(store.unpaidItems()).toHaveLength(1);
        });
    });

    it('putting back returns the ware to its own tile, priced again', () => {
        const { store, state } = held();

        const returned = putBackShopItems(
            store as unknown as DungeonTurnStore,
            state,
        );

        expect(returned).toHaveLength(1);
        expect(store.inventory()).toHaveLength(0);
        expect(store.unpaidItems()).toHaveLength(0);
        const tile = state.getTileStateAt(2, 2)?.hasItem;
        expect(tile).toEqual({ itemKey: ORAN, count: 1, pickedUp: false, shopPrice: 120 });
    });

    /**
     * The engine's half of a step off the carpet (`TurnEngine
     * .resolveShopCheckout`, which the tile handler's `shop-checkout` result
     * runs): the scene's prompt gets the sheet, and its answer is applied.
     * The browser walk that used to prove this was `e2e/tests/kecleon-shop`
     * (cut 2026-11-05); the dialog the prompt opens is
     * `kecleon-counter-dialog.component.spec.ts`.
     */
    async function resolveWith(choice: ShopCheckoutChoice | undefined, money = 0) {
        const { store, state } = held();
        store.setRunMoney(money);
        const sheets: ShopCheckoutSheet[] = [];
        // The engine's prototype, so the helpers the method calls are there
        const engine = Object.assign(Object.create(TurnEngine.prototype) as object, {
            store,
            dungeonState: state,
            playerAdapter: { position: { x: 1, y: 2 } },
            addMessage: (key: string) => void store.messages.push(key),
            recordShopCheckoutBoundary: () => undefined,
            onShopCheckoutPrompt: async (sheet: ShopCheckoutSheet) => {
                sheets.push(sheet);
                return choice as ShopCheckoutChoice;
            },
        });
        await (TurnEngine.prototype as unknown as { resolveShopCheckout(): Promise<void> })
            .resolveShopCheckout.call(engine);
        return { store, state, sheets };
    }

    /**
     * Discord #bugs, 2026-12-08 (Temporal Tower): the shop counted only the
     * Poké found on the floor, while the ground menu's purse, which reads
     * the save each time it opens, showed the wallet too. The sheet reads
     * the wallet again before it is built.
     */
    it('the sheet counts the wallet the save holds now, not only the one the run started with', async () => {
        const { store, state } = held();
        store.setSavedWallet(3000);
        const sheets: ShopCheckoutSheet[] = [];
        const engine = Object.assign(Object.create(TurnEngine.prototype) as object, {
            store,
            dungeonState: state,
            playerAdapter: { position: { x: 1, y: 2 } },
            addMessage: (key: string) => void store.messages.push(key),
            recordShopCheckoutBoundary: () => undefined,
            onShopCheckoutPrompt: async (sheet: ShopCheckoutSheet) => {
                sheets.push(sheet);
                return 'pay' as ShopCheckoutChoice;
            },
        });
        await (TurnEngine.prototype as unknown as { resolveShopCheckout(): Promise<void> })
            .resolveShopCheckout.call(engine);

        expect(store.rereads()).toBe(1);
        expect(sheets[0]).toMatchObject({ total: 120, money: 3000, canPay: true });
        expect(store.walletDebits).toEqual([120]);
        expect(store.inventory()).toEqual([{ itemKey: ORAN, count: 1 }]);
    });

    it('a step off the carpet shows the scene the sheet, and a put-back clears the debt', async () => {
        const { store, state, sheets } = await resolveWith('put-back');
        expect(sheets).toHaveLength(1);
        expect(sheets[0]).toMatchObject({ total: 120, canPay: false });
        expect(store.unpaidItems()).toHaveLength(0);
        expect(store.shopHostile()).toBe(false);
        expect(state.getTileStateAt(2, 2)?.hasItem).toMatchObject({ itemKey: ORAN, shopPrice: 120 });
        expect(store.messages).toContain('dungeon.log.shop.put-back');
    });

    it('a closed sheet is a put-back, never a free theft', async () => {
        const { store } = await resolveWith(undefined);
        expect(store.unpaidItems()).toHaveLength(0);
        expect(store.shopHostile()).toBe(false);
        expect(store.inventory()).toHaveLength(0);
    });

    it('pay settles from run money, and running for it turns the shop', async () => {
        const paid = await resolveWith('pay', 200);
        expect(paid.store.runMoney()).toBe(80);
        expect(paid.store.inventory()).toEqual([{ itemKey: ORAN, count: 1 }]);
        const stolen = await resolveWith('steal');
        expect(stolen.store.shopHostile()).toBe(true);
        expect(stolen.store.inventory()).toEqual([{ itemKey: ORAN, count: 1 }]);
    });

    /**
     * Where the Sticky Trap (doc 30 §1.2) meets sticky items (§1.4): a ware
     * glued to the bag cannot go back on the carpet. It has to STAY owed —
     * clearing the ledger blind would turn "step on a Sticky Trap next to a
     * shop" into a way to keep Kecleon's stock for free.
     */
    it('a ware a Sticky Trap glued down stays in the bag AND on the ledger', () => {
        const { store, state } = held();
        expect(store.makeRandomItemSticky()).toBe(ORAN);

        const returned = putBackShopItems(store as unknown as DungeonTurnStore, state);

        expect(returned).toEqual([]);
        // Still carried, still owed, and the carpet tile stays empty
        expect(store.inventory()).toEqual([{ itemKey: ORAN, count: 1, sticky: true }]);
        expect(store.unpaidItems()).toHaveLength(1);
        expect(state.getTileStateAt(2, 2)?.hasItem?.pickedUp).toBe(true);
    });

    it('puts back the loose wares and keeps only the stuck one owed', () => {
        const state = makeState();
        const store = fakeStore();
        // Two different wares held; one of them gets stuck
        store.addToInventory(ORAN, 1);
        store.addToInventory('apple_red', 1);
        store.holdForPurchase({ itemKey: ORAN, count: 1, price: 120, from: { x: 2, y: 2 } });
        store.holdForPurchase({ itemKey: 'apple_red', count: 1, price: 60, from: { x: 3, y: 3 } });
        store.inventory()[0].sticky = true;

        const returned = putBackShopItems(store as unknown as DungeonTurnStore, state);

        expect(returned.map(e => e.itemKey)).toEqual(['apple_red']);
        expect(store.unpaidItems().map(e => e.itemKey)).toEqual([ORAN]);
        expect(store.inventory()).toEqual([{ itemKey: ORAN, count: 1, sticky: true }]);
    });
});

describe('kecleon shop — thievery', () => {
    it('committing the theft banks the value, turns the shop, and shouts', () => {
        const store = fakeStore();
        store.addToInventory(ORAN, 1);
        store.holdForPurchase({ itemKey: ORAN, count: 1, price: 120, from: { x: 2, y: 2 } });
        const emit = vi.spyOn(EventBus, 'emit');
        const messages: string[] = [];

        const committed = commitShopTheft(
            store as unknown as DungeonTurnStore,
            pushLog(messages),
        );

        expect(committed).toBe(true);
        expect(store.shopHostile()).toBe(true);
        expect(store.shopTheftValue()).toBe(120);
        expect(store.unpaidItems()).toHaveLength(0);
        expect(messages.join(' ')).toMatch(/Thief! Thief!/);
        expect(emit).toHaveBeenCalledWith(AppEvents.KECLEON_THEFT, { value: 120 });
        emit.mockRestore();
        // The bag keeps the goods — that is what makes it a theft
        expect(store.inventory()).toEqual([{ itemKey: ORAN, count: 1 }]);
    });

    it('holding nothing is not a theft, and a second one is not a second shout', () => {
        const store = fakeStore();
        const messages: string[] = [];
        const commit = () =>
            commitShopTheft(store as unknown as DungeonTurnStore, pushLog(messages));

        expect(commit()).toBe(false);

        store.holdForPurchase({ itemKey: ORAN, count: 1, price: 40, from: { x: 2, y: 2 } });
        expect(commit()).toBe(true);
        store.holdForPurchase({ itemKey: APPLE, count: 1, price: 40, from: { x: 3, y: 2 } });
        expect(commit()).toBe(false);
        expect(messages.filter(m => /Thief/.test(m))).toHaveLength(1);
        // ...but the second ware is still booked.
        expect(store.shopTheftValue()).toBe(80);
    });

    it('wares taken before the shopkeeper was struck are still stolen at the exit (#chat 2026-12-06)', () => {
        const store = fakeStore();
        const messages: string[] = [];
        const emit = vi.spyOn(EventBus, 'emit');
        store.holdForPurchase({ itemKey: ORAN, count: 1, price: 120, from: { x: 2, y: 2 } });
        // The assault: the scene turns the shop hostile, booking nothing itself.
        store.setShopHostile(true);

        expect(commitShopTheft(store as unknown as DungeonTurnStore, pushLog(messages))).toBe(false);

        expect(store.shopTheftValue()).toBe(120);
        expect(store.unpaidItems()).toHaveLength(0);
        // Quietly: the shout and the posse already happened at the assault.
        expect(messages).toHaveLength(0);
        expect(emit).not.toHaveBeenCalledWith(AppEvents.KECLEON_THEFT, expect.anything());
        emit.mockRestore();
    });

    it('taking the stairs with unpaid wares is the theft, before the floor turns', () => {
        const state = makeState();
        state.setShopItemAt(2, 2, ORAN, 1, 120);
        const store = fakeStore();
        const handler = new TileInteractionHandler(state, store as unknown as DungeonTurnStore);
        const messages: string[] = [];
        const context = {
            addMessage: pushLog(messages),
        } as unknown as TurnEngineContext;
        const player = { isPlayer: true, stats: { hp: 20 } } as DungeonEntity;
        handler.checkTile(player, { x: 2, y: 2 }, context);
        // Stairs OUTSIDE the carpet (the generator never lays them inside)
        state.setStairsAt(5, 5);

        const result = handler.checkTile(player, { x: 5, y: 5 }, context);

        // The checkout boundary comes first — Kecleon is standing right
        // there — and the theft only lands if the sheet is walked away from
        expect(result.type).toBe('shop-checkout');
        expect(store.shopHostile()).toBe(false);

        // Stairs INSIDE the shop room (a Pitfall drop, a fixed room) are
        // where the theft path is the only one there is: no step off the
        // carpet happens, so the sheet never gets to open. Both held wares
        // go — the ledger is settled as a whole.
        state.setShopItemAt(3, 3, APPLE, 1, 60);
        handler.checkTile(player, { x: 3, y: 3 }, context);
        expect(store.shopDebt()).toBe(180);
        state.setStairsAt(3, 2, 'down');

        // Stepping onto them only ASKS (#5511): no theft until the answer
        // is Proceed, which is the engine's `leaveByStairs`.
        expect(handler.checkTile(player, { x: 3, y: 2 }, context).stairs?.kind).toBe('plain');
        expect(store.shopHostile()).toBe(false);
        handler.leaveByStairs({ x: 3, y: 2 }, context);

        expect(store.shopHostile()).toBe(true);
        expect(store.shopTheftValue()).toBe(180);
        expect(store.unpaidItems()).toHaveLength(0);
    });

    it('once the brothers are hostile a ware goes straight into the bag, and is still stolen', () => {
        const { handler, context, player, store } = harness();
        store.setShopHostile(true);

        handler.checkTile(player, { x: 2, y: 2 }, context);

        expect(store.inventory()).toEqual([{ itemKey: ORAN, count: 1 }]);
        expect(store.unpaidItems()).toHaveLength(0);
        // Striking (or beating) Kecleon first no longer makes the shelf free
        // (Discord 2026-12-09): the ware's price is booked as theft at once.
        expect(store.shopTheftValue()).toBe(120);
    });

    it('plain floor loot on a hostile floor is never booked', () => {
        const { handler, context, player, store, state } = harness({ stocked: false });
        store.setShopHostile(true);
        state.setItemAt(2, 2, APPLE, 1);

        handler.checkTile(player, { x: 2, y: 2 }, context);

        expect(store.inventory()).toEqual([{ itemKey: APPLE, count: 1 }]);
        expect(store.shopTheftValue()).toBe(0);
    });

    it('the rank penalty scales with the value taken and is capped', () => {
        const penaltyFor = (value: number) =>
            Math.min(
                BALANCE.kecleonTheftRpPenaltyCap,
                Math.ceil((value / 100) * BALANCE.kecleonTheftRpPenaltyPer100),
            );
        expect(penaltyFor(0)).toBe(0);
        expect(penaltyFor(100)).toBe(BALANCE.kecleonTheftRpPenaltyPer100);
        expect(penaltyFor(10_000_000)).toBe(BALANCE.kecleonTheftRpPenaltyCap);
    });
});

describe('kecleon shop — stock derives from the floor seed (MP, doc 10 §2.1)', () => {
    beforeEach(() => {
        // No gameplay-rng stubbing on purpose: the shop must not draw from
        // that stream at all, which is what makes a mid-floor rebuild safe.
    });

    it('the same seed is the same shelf, every time, on every peer', () => {
        expect(dungeonShopStock(12345, 10)).toEqual(dungeonShopStock(12345, 10));
        expect(dungeonShopPlacement(CARPET, 12345, 3)).toEqual(
            dungeonShopPlacement(CARPET, 12345, 3),
        );
        expect(isPurpleStall(12345)).toBe(isPurpleStall(12345));
    });

    it('different floors get different shelves', () => {
        const shelves = [1, 2, 3, 4, 5, 6].map(seed =>
            dungeonShopStock(seed * 7919, 10)
                .map(e => e.itemKey)
                .join(','),
        );
        expect(new Set(shelves).size).toBeGreaterThan(1);
    });

    it('stocks 4–8 distinct, real, shoppable items', () => {
        for (const seed of [1, 99, 40_000, 7_777_777]) {
            const stock = dungeonShopStock(seed, 20);
            expect(stock.length).toBeGreaterThanOrEqual(BALANCE.dungeonShopStockSize.min);
            expect(stock.length).toBeLessThanOrEqual(BALANCE.dungeonShopStockSize.max);
            expect(new Set(stock.map(e => e.itemKey)).size).toBe(stock.length);
            for (const entry of stock) {
                const def = ITEM_REGISTRY[entry.itemKey];
                expect(def).toBeDefined();
                expect(def.shopWeight).toBeGreaterThan(0);
                // The green counter's catalogue only (doc 30 §1.3)
                expect(def.category).not.toBe('tm');
                expect(def.category).not.toBe('furniture');
                expect(def.megaStone).not.toBe(true);
                expect(entry.buyPrice).toBeGreaterThan(0);
                expect(entry.sellPrice).toBeGreaterThan(0);
                expect(entry.sellPrice).toBeLessThan(entry.buyPrice);
            }
        }
    });

    it('prices climb with depth, and he never pays what he charges', () => {
        const shallow = dungeonBuyPrice(100, 1);
        const deep = dungeonBuyPrice(100, 40);
        expect(deep).toBeGreaterThan(shallow);
        expect(dungeonSellPrice(100, 40)).toBeLessThan(dungeonBuyPrice(100, 40));
    });

    it('placement only ever names carpet tiles, and never twice', () => {
        const placed = dungeonShopPlacement(CARPET, 555, 4);
        expect(placed).toHaveLength(4);
        expect(new Set(placed.map(t => `${t.x},${t.y}`)).size).toBe(4);
        for (const tile of placed) {
            expect(CARPET).toContainEqual(tile);
        }
        // Asking for more than the carpet holds is not an error
        expect(dungeonShopPlacement(CARPET, 555, 99)).toHaveLength(CARPET.length);
    });
});

describe('kecleon stall — permanent upgrades are rare on a floor (owner playtest 2026-11-29)', () => {
    it('rolls Farsight Specs at its stallWeight, far below a stall-weight-less held item', () => {
        let specs = 0;
        let xray = 0;
        let overCap = 0;
        const seeds = 4_000;
        for (let s = 0; s < seeds; s++) {
            for (const ware of dungeonShopStock((s * 2654435761 + 12345) >>> 0, 15)) {
                if (ware.itemKey === 'farsight_specs') specs++;
                if (ware.itemKey === 'xray_specs') xray++;
                if (ware.count > (ITEM_REGISTRY[ware.itemKey].maxPerStock ?? Infinity)) overCap++;
            }
        }
        expect(overCap).toBe(0);
        // About 2.3% of stalls carry X-Ray Specs; Farsight Specs about 0.1%.
        expect(xray / seeds).toBeGreaterThan(0.015);
        expect(specs / seeds).toBeLessThan(0.004);
        expect(specs).toBeLessThan(xray / 10);
    });
});

/**
 * Player report, launch day 2026-12-02 (Sentry feedback): "I collected an
 * item from a Kecleon Shop and sold the item, [and] the game still thought I
 * had the item on me and I could not proceed to the next floor without
 * making myself a thief or paying for it." Laying a held ware on the carpet
 * through the ground menu's Sell (`TurnEngine.sellItemToShop`) is putting it
 * BACK: that entry leaves the ledger, nothing is paid out for Kecleon's own
 * stock, and it goes back on its own tile at its own price.
 */
describe('kecleon shop — laying a held ware back down', () => {
    const THORN = 'iron_thorn';

    function sellHarness() {
        const state = makeState();
        state.setShopItemAt(2, 2, ORAN, 1, 120);
        state.setShopItemAt(3, 3, APPLE, 1, 60);
        const store = fakeStore();
        const handler = new TileInteractionHandler(state, store as unknown as DungeonTurnStore);
        const log: string[] = [];
        const context = { addMessage: pushLog(log) } as unknown as TurnEngineContext;
        const player = { isPlayer: true, stats: { hp: 20 } } as DungeonEntity;
        const settled: { action: string; from: { x: number; y: number }[] }[] = [];
        const offers: string[] = [];
        const position = { x: 2, y: 2 };
        const engine = Object.assign(Object.create(TurnEngine.prototype) as object, {
            store,
            dungeonState: state,
            playerAdapter: { position },
            shopLevel: 1,
            addMessage: (key: string) => void store.messages.push(key),
            onShopSellPrompt: async (offer: { itemKey: string }) => {
                offers.push(offer.itemKey);
                return true;
            },
            onShopDebtSettled: (action: string, items: { from: { x: number; y: number } }[]) =>
                void settled.push({ action, from: items.map(i => ({ ...i.from })) }),
        });
        const sell = (itemKey: string) =>
            (engine as unknown as { sellItemToShop(key: string): Promise<void> })
                .sellItemToShop(itemKey);
        const step = (x: number, y: number) => {
            position.x = x;
            position.y = y;
            return handler.checkTile(player, { x, y }, context);
        };
        // The engine's yes to the stairs prompt (#5511): leave by them.
        const leave = (x: number, y: number) => handler.leaveByStairs({ x, y }, context);
        return { state, store, sell, step, leave, settled, offers };
    }

    it('reproduction: pick up, sell back, walk off and take the stairs — no bill, no thief', async () => {
        const { state, store, sell, step, leave, settled, offers } = sellHarness();
        step(2, 2);
        expect(store.unpaidItems()).toHaveLength(1);

        await sell(ORAN);

        expect(store.unpaidItems()).toEqual([]);
        expect(store.inventory()).toEqual([]);
        // Not a sale: he does not buy his own stock, so no offer and no money
        expect(offers).toEqual([]);
        expect(store.runMoney()).toBe(0);
        expect(store.messages).toContain('dungeon.log.shop.put-back');
        expect(state.getTileStateAt(2, 2)?.hasItem).toEqual({
            itemKey: ORAN, count: 1, pickedUp: false, shopPrice: 120,
        });
        // Co-op: the host's ledger hears the exact tile, as a put-back does
        expect(settled).toEqual([{ action: 'returned', from: [{ x: 2, y: 2 }] }]);

        expect(step(0, 0).type).not.toBe('shop-checkout');
        state.setStairsAt(5, 5);
        expect(step(5, 5).stairs).toEqual({ kind: 'plain', at: { x: 5, y: 5 } });
        leave(5, 5);
        expect(store.shopHostile()).toBe(false);
        expect(store.shopTheftValue()).toBe(0);
    });

    it('never buys an Egg: no offer, no money, and it stays in the bag (doc 91 §8)', async () => {
        const { store, sell, offers } = sellHarness();
        store.addToInventory('egg', 1);

        await sell('egg');

        expect(offers).toEqual([]);
        expect(store.runMoney()).toBe(0);
        expect(store.looseCount('egg')).toBe(1);
        expect(store.messages).toContain('dungeon.log.shop.wont-buy');
    });

    it('never buys an exclusive item: no offer, no money, and it stays in the bag (doc 88 §3)', async () => {
        const { store, sell, offers } = sellHarness();
        store.addToInventory('grass_silk', 1);

        await sell('grass_silk');

        expect(offers).toEqual([]);
        expect(store.runMoney()).toBe(0);
        expect(store.looseCount('grass_silk')).toBe(1);
        expect(store.messages).toContain('dungeon.log.shop.wont-buy');
    });

    it('never buys an old piece of furniture: it is a new one at home (doc 22)', async () => {
        usePacks();
        convertFurniture();
        try {
            const { store, sell, offers } = sellHarness();
            store.addToInventory('crate', 1);

            await sell('crate');

            expect(offers).toEqual([]);
            expect(store.looseCount('crate')).toBe(1);
            expect(store.messages).toContain('dungeon.log.shop.wont-buy');
        } finally {
            convertFurniture(false);
            usePacks(false);
        }
    });

    it('clears that ware only: another held one is still owed', async () => {
        const { store, sell, step } = sellHarness();
        step(2, 2);
        step(3, 3);

        await sell(ORAN);

        expect(store.unpaidItems().map(e => e.itemKey)).toEqual([APPLE]);
        expect(store.inventory()).toEqual([{ itemKey: APPLE, count: 1 }]);
        expect(step(0, 0).type).toBe('shop-checkout');
    });

    it('with an own copy of the same item, the held one goes back first; the next one sells', async () => {
        const { store, sell, step, offers } = sellHarness();
        store.addToInventory(ORAN, 1);
        step(2, 2);
        expect(store.looseCount(ORAN)).toBe(2);

        await sell(ORAN);
        expect(store.unpaidItems()).toEqual([]);
        expect(store.looseCount(ORAN)).toBe(1);
        expect(store.runMoney()).toBe(0);

        const drops: { itemKey: string; fromBag?: true }[] = [];
        const onDrop = (d: { itemKey: string; fromBag?: true }) => void drops.push(d);
        EventBus.on(AppEvents.ITEM_DROPPED, onDrop);
        try {
            await sell(ORAN);
        } finally {
            EventBus.off(AppEvents.ITEM_DROPPED, onDrop);
        }
        expect(offers).toEqual([ORAN]);
        expect(store.looseCount(ORAN)).toBe(0);
        expect(store.runMoney()).toBeGreaterThan(0);
        // The sold ware joins his shelf; the player was paid for it, so no
        // co-op refund pays it back again (#6482)
        expect(drops).toHaveLength(1);
        expect(drops[0]).not.toHaveProperty('fromBag');
    });

    it('a held stack goes back whole, on its own tile at its own price', async () => {
        const { state, store, sell, step } = sellHarness();
        state.setShopItemAt(3, 2, THORN, 4, 200);
        step(3, 2);
        expect(store.looseCount(THORN)).toBe(4);

        await sell(THORN);

        expect(store.looseCount(THORN)).toBe(0);
        expect(store.unpaidItems()).toEqual([]);
        expect(state.getTileStateAt(3, 2)?.hasItem).toEqual({
            itemKey: THORN, count: 4, pickedUp: false, shopPrice: 200,
        });
    });

    it('a stack with some spent cannot go back, and is never bought from you either', async () => {
        const { state, store, sell, step, offers, settled } = sellHarness();
        state.setShopItemAt(3, 2, THORN, 4, 200);
        step(3, 2);
        // One thrown inside the shop: spent, and the stack's bill stands
        store.removeFromInventory(THORN, 1);

        await sell(THORN);

        expect(offers).toEqual([]);
        expect(store.runMoney()).toBe(0);
        expect(store.looseCount(THORN)).toBe(3);
        expect(store.unpaidItems()).toEqual([
            { itemKey: THORN, count: 4, price: 200, from: { x: 3, y: 2 } },
        ]);
        expect(store.messages).toContain('dungeon.log.shop.still-owed');
        expect(settled).toEqual([]);
    });

    it('a ware used inside the shop is spent and stays owed (the sheet asks for it)', () => {
        const { store, step } = sellHarness();
        step(2, 2);
        // Eaten on the carpet: it left the bag, but not by going back
        store.removeFromInventory(ORAN, 1);

        expect(step(0, 0).type).toBe('shop-checkout');
        expect(store.unpaidItems()).toHaveLength(1);
    });
});

/**
 * In-game report, 2026.12.18: a ware thrown from the carpet came to rest off
 * it, could not be picked back up, and after that nothing could be picked up
 * at all. A thrown ware leaves the bag but stays on the ledger (spent, still
 * owed), so Put back could never return it, and every later step off the
 * carpet opened the sheet again INSTEAD of taking the tile: no pickup, no
 * stairs, no trap, anywhere on the floor. The sheet now opens once per
 * departure from the carpet, and a Put back that leaves a ware owed says so.
 */
describe('kecleon shop — a ware that left the bag does not lock the floor', () => {
    function thrownOffCarpet() {
        const h = harness();
        h.handler.checkTile(h.player, { x: 2, y: 2 }, h.context);
        expect(h.store.unpaidItems()).toHaveLength(1);
        // Thrown: out of the bag, at rest on the floor just off the carpet,
        // as `ItemUseHandler.throwItem` lands a miss (a plain floor item).
        h.store.removeFromInventory(ORAN, 1);
        h.state.setItemAt(1, 2, ORAN, 1);
        return h;
    }

    it('the sheet opens on the step off the carpet, and not again on the next steps', () => {
        const { handler, context, player, store, state } = thrownOffCarpet();

        // Off by the tile beside the ware (onto the ware itself: the block below)
        expect(handler.checkTile(player, { x: 1, y: 3 }, context).type).toBe('shop-checkout');
        // Put back: nothing to put back, the ware is not in the bag
        expect(putBackShopItems(store as unknown as DungeonTurnStore, state)).toEqual([]);
        expect(store.unpaidItems()).toHaveLength(1);

        // Floor loot elsewhere is taken again
        state.setItemAt(0, 0, APPLE, 1);
        expect(handler.checkTile(player, { x: 0, y: 0 }, context)).toMatchObject({ type: 'item', itemKey: APPLE });
        expect(store.looseCount(APPLE)).toBe(1);
        // …and so is the thrown ware itself, back into the bag it left
        expect(handler.checkTile(player, { x: 1, y: 2 }, context)).toMatchObject({ type: 'item', itemKey: ORAN });
        expect(store.looseCount(ORAN)).toBe(1);
        // The stairs are offered too
        state.setStairsAt(0, 5);
        expect(handler.checkTile(player, { x: 0, y: 5 }, context).stairs?.kind).toBe('plain');
    });

    it('back on the carpet and off again asks again, and now the ware can go back', () => {
        const { handler, context, player, store, state } = thrownOffCarpet();
        // Off by the tile beside the ware (onto the ware itself: the block below)
        expect(handler.checkTile(player, { x: 1, y: 3 }, context).type).toBe('shop-checkout');
        putBackShopItems(store as unknown as DungeonTurnStore, state);
        // Picked back up off the floor on a later step
        handler.checkTile(player, { x: 0, y: 2 }, context);
        handler.checkTile(player, { x: 1, y: 2 }, context);
        expect(store.looseCount(ORAN)).toBe(1);

        handler.checkTile(player, { x: 2, y: 3 }, context);
        expect(handler.checkTile(player, { x: 1, y: 3 }, context).type).toBe('shop-checkout');
        expect(putBackShopItems(store as unknown as DungeonTurnStore, state)).toHaveLength(1);
        expect(store.unpaidItems()).toEqual([]);
        expect(store.inventory()).toEqual([]);
        expect(state.getTileStateAt(2, 2)?.hasItem).toMatchObject({ itemKey: ORAN, shopPrice: 120 });
    });

    it('a ware still owed after the sheet is theft on leaving the floor, as before', () => {
        const { handler, context, player, store } = thrownOffCarpet();
        handler.checkTile(player, { x: 1, y: 2 }, context);
        handler.leaveByStairs({ x: 0, y: 5 }, context);
        expect(store.shopHostile()).toBe(true);
        expect(store.shopTheftValue()).toBe(120);
    });

    it("the engine's Put back says a ware that could not go back is still owed", async () => {
        const state = makeState();
        state.setShopItemAt(2, 2, ORAN, 1, 120);
        const store = fakeStore();
        store.addToInventory(ORAN, 1);
        state.pickUpItem(2, 2);
        store.holdForPurchase({ itemKey: ORAN, count: 1, price: 120, from: { x: 2, y: 2 } });
        store.removeFromInventory(ORAN, 1);
        const engine = Object.assign(Object.create(TurnEngine.prototype) as object, {
            store,
            dungeonState: state,
            playerAdapter: { position: { x: 1, y: 2 } },
            addMessage: (key: string) => void store.messages.push(key),
            recordShopCheckoutBoundary: () => undefined,
            onShopCheckoutPrompt: async () => 'put-back' as ShopCheckoutChoice,
        });
        await (TurnEngine.prototype as unknown as { resolveShopCheckout(): Promise<void> })
            .resolveShopCheckout.call(engine);

        expect(store.unpaidItems()).toHaveLength(1);
        expect(store.messages).toContain('dungeon.log.shop.still-owed');
        expect(store.messages).not.toContain('dungeon.log.shop.put-back');
    });
});

/**
 * In-game report, 2026.12.22 (build 1fb500b7): "threw an item outside of
 * kecleon shop and can just infinitely select "put it back" but it never
 * gets placed back inside". The ware lay on the tile right beside the
 * carpet. Once per departure (above) did not cover that tile: stepping onto
 * the ware from the carpet IS a departure, so the sheet opened instead of
 * the pickup, Put back found nothing in the bag, and the step back onto the
 * carpet armed the sheet again. The step now takes the ware before the sheet
 * asks, and Put back takes it off the ground when the bag has no room.
 */
describe('kecleon shop — stepping from the carpet onto a thrown ware', () => {
    const DOOR = { x: 1, y: 2 };

    function thrownBesideCarpet(choice: ShopCheckoutChoice = 'put-back') {
        const h = harness();
        const position = { x: 2, y: 2 };
        const settled: { action: string; from: { x: number; y: number }[] }[] = [];
        let asked = 0;
        const engine = Object.assign(Object.create(TurnEngine.prototype) as object, {
            store: h.store,
            dungeonState: h.state,
            playerAdapter: { position },
            addMessage: (key: string) => void h.store.messages.push(key),
            recordShopCheckoutBoundary: () => undefined,
            isWalkable: () => true,
            dataManager: { getTileAt: () => ({ type: 2 }) },
            onShopCheckoutPrompt: async () => {
                asked++;
                return choice;
            },
            onShopDebtSettled: (action: string, items: { from: { x: number; y: number } }[]) =>
                void settled.push({ action, from: items.map(i => ({ ...i.from })) }),
        });
        /** A leader's step as the engine runs it: the tile, then the sheet it asks for. */
        const step = async (x: number, y: number) => {
            position.x = x;
            position.y = y;
            const result = h.handler.checkTile(h.player, { x, y }, h.context);
            if (result.type === 'shop-checkout') {
                await (engine as unknown as { resolveShopCheckout(): Promise<void> }).resolveShopCheckout();
            }
            return result;
        };
        /** A missed throw's landing (`ItemUseHandler.throwItem`): a plain floor item. */
        const land = (itemKey: string, at: { x: number; y: number }) => {
            h.store.removeFromInventory(itemKey, 1);
            h.state.setItemAt(at.x, at.y, itemKey, 1);
        };
        return { ...h, engine, settled, step, land, asked: () => asked };
    }

    /** Sixteen own stacks: no room for the ware. */
    function fillBag(store: FakeStore) {
        for (let i = 0; store.inventory().length < 16; i++) store.addToInventory(`own_${i}`, 1);
    }

    const lying = (state: DungeonStateManager, at: { x: number; y: number }) => {
        const item = state.getTileStateAt(at.x, at.y)?.hasItem;
        return item && !item.pickedUp ? item : null;
    };

    it('reproduction: Put back puts it on the shelf, and the sheet does not come back', async () => {
        const { step, land, state, store, asked, settled } = thrownBesideCarpet();
        await step(2, 2);
        land(ORAN, DOOR);

        await step(DOOR.x, DOOR.y);

        expect(asked()).toBe(1);
        expect(store.unpaidItems()).toEqual([]);
        expect(store.inventory()).toEqual([]);
        expect(lying(state, DOOR)).toBeNull();
        expect(lying(state, { x: 2, y: 2 })).toMatchObject({ itemKey: ORAN, count: 1, shopPrice: 120 });
        expect(settled).toEqual([{ action: 'returned', from: [{ x: 2, y: 2 }] }]);
        expect(store.messages).not.toContain('dungeon.log.shop.still-owed');

        // In and out by the same tile: nothing is owed, nothing is asked
        await step(3, 2);
        await step(DOOR.x, DOOR.y);
        expect(asked()).toBe(1);
    });

    it('with a full bag, Put back takes it off the ground and claims the tile', async () => {
        const { step, land, state, store, asked } = thrownBesideCarpet();
        await step(2, 2);
        land(ORAN, DOOR);
        fillBag(store);
        const own = store.inventory().map(i => ({ ...i }));
        const picked: { x: number; y: number; itemKey: string }[] = [];
        const onPick = (d: { x: number; y: number; itemKey: string }) => void picked.push(d);
        EventBus.on(AppEvents.ITEM_PICKED_UP, onPick);
        try {
            await step(DOOR.x, DOOR.y);
        } finally {
            EventBus.off(AppEvents.ITEM_PICKED_UP, onPick);
        }

        expect(asked()).toBe(1);
        expect(store.unpaidItems()).toEqual([]);
        expect(store.inventory()).toEqual(own);
        expect(lying(state, DOOR)).toBeNull();
        expect(lying(state, { x: 2, y: 2 })).toMatchObject({ itemKey: ORAN, shopPrice: 120 });
        // A party's floor host hears the ground copy was taken, once
        expect(picked).toEqual([{ x: DOOR.x, y: DOOR.y, itemKey: ORAN, count: 1 }]);
    });

    it('with every carpet tile taken, the ware gets its own tile and what lay there moves off it', async () => {
        const { step, land, state, store } = thrownBesideCarpet();
        for (const at of [{ x: 3, y: 2 }, { x: 2, y: 3 }, { x: 3, y: 3 }]) state.setShopItemAt(at.x, at.y, APPLE, 1, 60);
        await step(2, 2);
        land(ORAN, DOOR);
        // An item of the player's own came to rest on the empty shelf tile
        state.setItemAt(2, 2, 'iron_thorn', 3);

        await step(DOOR.x, DOOR.y);

        expect(store.unpaidItems()).toEqual([]);
        expect(lying(state, { x: 2, y: 2 })).toMatchObject({ itemKey: ORAN, shopPrice: 120 });
        const moved = state.getLyingItems();
        expect(moved).toHaveLength(1);
        expect(moved[0]).toMatchObject({ itemKey: 'iron_thorn', count: 3 });
        expect(state.isShopTileAt(moved[0].x, moved[0].y)).toBe(false);
    });

    it("in a party, another player's goods on the shelf tile are never laid down again as ours", async () => {
        const { engine, step, land, state, store } = thrownBesideCarpet();
        Object.assign(engine, { floorItemIsOthers: (at: { x: number; y: number }) => at.x === 2 && at.y === 2 });
        await step(2, 2);
        land(ORAN, DOOR);
        state.setItemAt(2, 2, 'iron_thorn', 3);

        await step(DOOR.x, DOOR.y);

        expect(store.unpaidItems()).toEqual([]);
        expect(lying(state, { x: 2, y: 2 })).toMatchObject({ itemKey: ORAN, shopPrice: 120 });
        expect(state.getLyingItems()).toEqual([]);
    });

    it("a thrown ware lying on another ware's tile is not lost when that one goes back", async () => {
        const { step, land, state, store } = thrownBesideCarpet();
        state.setShopItemAt(3, 3, APPLE, 1, 60);
        await step(2, 2);
        await step(3, 3);
        land(ORAN, { x: 3, y: 3 });

        await step(4, 3);

        expect(lying(state, { x: 3, y: 3 })).toMatchObject({ itemKey: APPLE, shopPrice: 60 });
        // Still owed, still on the floor, so it can still go back
        expect(store.unpaidItems().map(e => e.itemKey)).toEqual([ORAN]);
        const [stray] = state.getLyingItems();
        expect(stray).toMatchObject({ itemKey: ORAN, count: 1 });
        await step(stray.x, stray.y);
        expect(store.looseCount(ORAN)).toBe(1);
    });

    it('the leftover of a stack is one bill: the rock on the ground completes it', async () => {
        const { step, land, state, store } = thrownBesideCarpet();
        state.setShopItemAt(3, 2, 'iron_thorn', 4, 200);
        await step(3, 2);
        land('iron_thorn', DOOR);

        await step(DOOR.x, DOOR.y);

        expect(store.unpaidItems()).toEqual([]);
        expect(lying(state, { x: 3, y: 2 })).toMatchObject({ itemKey: 'iron_thorn', count: 4, shopPrice: 200 });
    });

    it('paying for it keeps it: it is already in the bag', async () => {
        const { step, land, store, state } = thrownBesideCarpet('pay');
        store.setRunMoney(200);
        await step(2, 2);
        land(ORAN, DOOR);

        await step(DOOR.x, DOOR.y);

        expect(store.runMoney()).toBe(80);
        expect(store.inventory()).toEqual([{ itemKey: ORAN, count: 1 }]);
        expect(lying(state, DOOR)).toBeNull();
    });

    it('any other item on that tile still waits for the shopkeeper, as before', async () => {
        const { step, state, store } = thrownBesideCarpet();
        await step(2, 2);
        state.setItemAt(DOOR.x, DOOR.y, APPLE, 1);

        await step(DOOR.x, DOOR.y);

        expect(store.unpaidItems()).toEqual([]);
        expect(store.looseCount(APPLE)).toBe(0);
        expect(lying(state, DOOR)).toMatchObject({ itemKey: APPLE });
    });
});

/**
 * In-game report, 2026.12.24 (build 705654a80): wares picked up by walking
 * over them, put down again for lack of money, and the pay-up sheet opened
 * on every step after leaving. That build asked on every step while anything
 * was owed (once per departure since 33f4b5222), and what was still owed was
 * the ware the player had PLACED: only Sell put a held ware back, while the
 * bag's Place laid it on the carpet as plain loot and left it on the ledger,
 * so the stairs still made a thief of a player carrying nothing.
 */
describe('kecleon shop — a held ware put down with Place', () => {
    const THORN = 'iron_thorn';

    function placeHarness(choice: ShopCheckoutChoice = 'put-back') {
        const h = harness();
        h.state.setShopItemAt(3, 3, APPLE, 1, 60);
        const position = { x: 0, y: 0 };
        const settled: { x: number; y: number }[][] = [];
        let asked = 0;
        const engine = Object.assign(Object.create(TurnEngine.prototype) as object, {
            store: h.store,
            dungeonState: h.state,
            playerAdapter: { position },
            addMessage: (line: string | { key: string }) =>
                void h.store.messages.push(typeof line === 'string' ? line : line.key),
            recordShopCheckoutBoundary: () => undefined,
            isWalkable: () => true,
            dataManager: { getTileAt: () => ({ type: 2 }) },
            onShopCheckoutPrompt: async () => {
                asked++;
                return choice;
            },
            onShopDebtSettled: (_action: string, items: { from: { x: number; y: number } }[]) =>
                void settled.push(items.map(i => ({ ...i.from }))),
        }) as unknown as { resolveShopCheckout(): Promise<void>; placeBagItem(itemKey: string): boolean };
        const step = async (x: number, y: number) => {
            position.x = x;
            position.y = y;
            const result = h.handler.checkTile(h.player, { x, y }, h.context);
            if (result.type === 'shop-checkout') await engine.resolveShopCheckout();
            return result;
        };
        /** Out of the shop by its left side, and on across the floor. */
        const leaveShop = async () => {
            for (const [x, y] of [[1, 3], [0, 3], [0, 4], [0, 5], [1, 5]]) await step(x, y);
        };
        const lying = (x: number, y: number) => {
            const item = h.state.getTileStateAt(x, y)?.hasItem;
            return item && !item.pickedUp ? item : null;
        };
        const takeStairs = () => h.handler.leaveByStairs({ x: 5, y: 5 }, h.context);
        return { ...h, step, leaveShop, lying, takeStairs, settled, place: (key: string) => engine.placeBagItem(key), asked: () => asked };
    }

    it.each([
        { where: 'its own tile', at: [2, 2] },
        { where: 'another tile of the carpet', at: [3, 2] },
    ])('on $where it is back on the shelf: no window on any step, no theft at the stairs', async ({ at: [x, y] }) => {
        const { step, place, leaveShop, takeStairs, lying, store, asked, settled } = placeHarness();
        await step(2, 2);
        await step(x, y);

        expect(place(ORAN)).toBe(true);

        expect(store.unpaidItems()).toEqual([]);
        expect(store.inventory()).toEqual([]);
        expect(lying(2, 2)).toMatchObject({ itemKey: ORAN, count: 1, shopPrice: 120 });
        if (x !== 2) expect(lying(x, y)).toBeNull();
        expect(store.messages).toContain('dungeon.log.shop.put-back');
        // Co-op: the host's ledger hears the ware's own tile
        expect(settled).toEqual([[{ x: 2, y: 2 }]]);

        await leaveShop();
        expect(asked()).toBe(0);
        takeStairs();
        expect(store.shopHostile()).toBe(false);
        expect(store.shopTheftValue()).toBe(0);
    });

    it('several wares put down one by one leave nothing owed', async () => {
        const { step, place, leaveShop, store, asked } = placeHarness();
        await step(2, 2);
        await step(3, 3);
        place(ORAN);
        expect(store.unpaidItems().map(e => e.itemKey)).toEqual([APPLE]);
        place(APPLE);

        await leaveShop();
        expect(store.unpaidItems()).toEqual([]);
        expect(asked()).toBe(0);
    });

    it('two held wares of one item are one stack in the bag, and both go back', async () => {
        const { state, step, place, lying, store } = placeHarness();
        state.setShopItemAt(2, 3, ORAN, 1, 120);
        await step(2, 2);
        await step(2, 3);
        expect(store.inventory()).toEqual([{ itemKey: ORAN, count: 2 }]);

        place(ORAN);

        expect(store.unpaidItems()).toEqual([]);
        expect(store.inventory()).toEqual([]);
        expect(lying(2, 2)).toMatchObject({ itemKey: ORAN, count: 1, shopPrice: 120 });
        expect(lying(2, 3)).toMatchObject({ itemKey: ORAN, count: 1, shopPrice: 120 });
    });

    it('own copies in the same stack stay in the bag; the next Place lays them down as yours', async () => {
        const { state, step, place, lying, store } = placeHarness();
        store.addToInventory(THORN, 3);
        state.setShopItemAt(3, 2, THORN, 4, 200);
        await step(3, 2);
        await step(2, 3);

        place(THORN);
        expect(store.unpaidItems()).toEqual([]);
        expect(lying(3, 2)).toMatchObject({ itemKey: THORN, count: 4, shopPrice: 200 });
        expect(store.inventory()).toEqual([{ itemKey: THORN, count: 3 }]);

        place(THORN);
        expect(store.inventory()).toEqual([]);
        expect(lying(2, 3)).toMatchObject({ itemKey: THORN, count: 3 });
        expect(lying(2, 3)?.shopPrice).toBeUndefined();
    });

    it('part of a stack does not go back: it stays in the bag and owed, asked about once per departure', async () => {
        const { state, step, place, leaveShop, takeStairs, lying, store, asked } = placeHarness();
        state.setShopItemAt(3, 2, THORN, 4, 200);
        await step(3, 2);
        store.removeFromInventory(THORN, 1);
        state.setItemAt(5, 2, THORN, 1);

        // Refused, so it costs no turn, and the parts are not scattered
        expect(place(THORN)).toBe(false);
        expect(store.messages).toContain('dungeon.log.shop.still-owed');
        expect(store.inventory()).toEqual([{ itemKey: THORN, count: 3 }]);
        expect(lying(3, 2)).toBeNull();

        await leaveShop();
        expect(asked()).toBe(1);
        expect(store.unpaidItems()).toHaveLength(1);

        // The missing one found: the whole stack goes back
        await step(5, 2);
        await step(3, 2);
        expect(place(THORN)).toBe(true);
        expect(store.unpaidItems()).toEqual([]);
        expect(lying(3, 2)).toMatchObject({ itemKey: THORN, count: 4, shopPrice: 200 });
        await leaveShop();
        expect(asked()).toBe(1);
        takeStairs();
        expect(store.shopHostile()).toBe(false);
    });

    it('just outside the carpet it is not back: still owed, asked once per departure, theft at the stairs', async () => {
        const { state, step, place, leaveShop, takeStairs, lying, store, asked } = placeHarness();
        await step(2, 2);
        // Thrown out and walked past, then picked up and put down out there
        store.removeFromInventory(ORAN, 1);
        state.setItemAt(1, 1, ORAN, 1);
        await step(1, 2);
        expect(asked()).toBe(1);
        await step(1, 1);
        expect(place(ORAN)).toBe(true);
        expect(lying(1, 1)).toMatchObject({ itemKey: ORAN, count: 1 });
        expect(store.unpaidItems()).toHaveLength(1);

        await leaveShop();
        expect(asked()).toBe(1);
        takeStairs();
        expect(store.shopHostile()).toBe(true);
        expect(store.shopTheftValue()).toBe(120);
    });

    it('with one ware put back and one still held, the window opens for the held one', async () => {
        const { step, place, leaveShop, store, asked } = placeHarness();
        await step(2, 2);
        await step(3, 3);
        place(ORAN);
        await step(3, 2);

        await leaveShop();

        expect(asked()).toBe(1);
        // …and its Put back settles that one too
        expect(store.unpaidItems()).toEqual([]);
    });

    it('an item of your own on the carpet is only laid down, never priced', async () => {
        const { step, place, lying, store } = placeHarness();
        store.addToInventory(THORN, 2);
        await step(3, 2);

        expect(place(THORN)).toBe(true);

        expect(lying(3, 2)).toMatchObject({ itemKey: THORN, count: 2 });
        expect(lying(3, 2)?.shopPrice).toBeUndefined();
        expect(store.messages).not.toContain('dungeon.log.shop.put-back');
    });

    it('once Kecleon is hostile nothing is taken back: the ware stays stolen', async () => {
        const { step, place, takeStairs, lying, store } = placeHarness();
        await step(2, 2);
        store.setShopHostile(true);

        expect(place(ORAN)).toBe(true);

        expect(lying(2, 2)?.shopPrice).toBeUndefined();
        expect(store.unpaidItems()).toHaveLength(1);
        takeStairs();
        expect(store.shopTheftValue()).toBe(120);
    });
});
