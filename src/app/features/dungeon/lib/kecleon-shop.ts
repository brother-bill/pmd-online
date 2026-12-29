/**
 * In-dungeon Kecleon shop runtime (doc 30 §1.3, ticket G3) — the rules that
 * sit between the ledger in `DungeonTurnStore` and the tiles in
 * `DungeonStateManager`. Pure logic, no Phaser: the turn engine, the tile
 * handler and the specs all reach the shop through here.
 *
 * The shape of the feature, in one place:
 *
 *  - stock and prices derive from the floor seed (`kecleon-shop.config.ts`),
 *    so every peer sees one shelf without a single message being sent;
 *  - picking a ware up HOLDS it for purchase — it is in the bag, it is not
 *    yours (`holdForPurchase`);
 *  - stepping off the carpet with a held ware opens the pay-up sheet:
 *    pay (money leaves), put it back (tiles restored), or walk (theft);
 *  - laying a held ware down on the carpet, with Sell or with Place, puts it
 *    back too, and with nothing left owed no sheet opens;
 *  - leaving by the stairs with a held ware, or out through the wall of the
 *    shop's room (`DungeonStateManager.isShopWallAt`), is theft with no sheet
 *    at all;
 *  - an Escape Orb with a held ware is no theft: he takes it back first
 *    (`TurnEngine.reclaimHeldWares`, owner 2026-12-29);
 *  - nothing else turns him. A calm Kecleon is nobody's target
 *    (`RangeResolver`, `itemThrowPath`), and an attack aimed at him is
 *    refused before it costs a turn;
 *  - theft makes every Kecleon on the floor hostile, keeps more coming in
 *    place of the wild Pokémon (`BALANCE.kecleonPursuit`), stops Escape Orbs
 *    on that floor, and is remembered for the run-end rank penalty;
 *  - a ware taken once the shop is hostile goes straight into the bag, and its price is booked as theft
 *    all the same (`DungeonTurnStore.bookStolenWare`, Discord 2026-12-09);
 *  - stolen goods are this floor's gains, so a Save & leave leaves them
 *    behind (`floor-gains.ts`), while the hostility and the stolen total
 *    are parked with the run.
 */
import { AppEvents, EventBus } from '../../../shared/events';
import { getItemDef } from '../../../shared/config/item-registry';
import type { DungeonStateManager } from './dungeon-state';
import type { DungeonTurnStore, UnpaidItem } from './turn-system/dungeon-turn.store';
import type { AddMessage } from '../../../shared/lib/log-line/log-line';
import type { GridPosition } from '../../../shared/types/grid';

/** What the pay-up sheet came back with. */
export type ShopCheckoutChoice = 'pay' | 'put-back' | 'steal';

/** A line on the pay-up sheet. */
export interface ShopCheckoutLine {
    itemKey: string;
    name: string;
    count: number;
    price: number;
}

/** The sheet itself: what is held, what it costs, what can be afforded. */
export interface ShopCheckoutSheet {
    lines: ShopCheckoutLine[];
    total: number;
    money: number;
    canPay: boolean;
}

export function checkoutSheet(store: DungeonTurnStore): ShopCheckoutSheet {
    const lines = store.unpaidItems().map(entry => ({
        itemKey: entry.itemKey,
        name: getItemDef(entry.itemKey)?.name ?? entry.itemKey,
        count: entry.count,
        price: entry.price,
    }));
    const total = lines.reduce((sum, line) => sum + line.price, 0);
    // Run money AND the wallet brought in (owner 2026-12-06): a collapse
    // takes both, so both pay.
    const money = store.carriedMoney();
    return { lines, total, money, canPay: total > 0 && money >= total };
}

/**
 * Pay up: the debt leaves run money, then the wallet, and the wares become
 * genuinely yours.
 * Returns false (and changes nothing) when the party is short — the sheet's
 * `canPay` already knows, and this is the second check that makes the money
 * path safe to call from anywhere.
 */
export function payShopDebt(store: DungeonTurnStore): boolean {
    const sheet = checkoutSheet(store);
    if (!sheet.canPay || !store.spendCarriedMoney(sheet.total)) return false;
    store.clearUnpaid();
    return true;
}

/** An item lying loose on a floor tile. */
export interface LooseFloorItem {
    itemKey: string;
    count: number;
}

/** What a put-back may take off the ground, and what it does with an item in its way. */
export interface PutBackGround {
    /**
     * The leader's own tile: a thrown ware lying there goes back from the
     * ground when the bag had no room for it (player report 2026-12-23).
     */
    feet?: GridPosition;
    /** `item` lay on the shelf tile `from` a ware just went back on: the caller lays it elsewhere. */
    onDisplaced?: (item: LooseFloorItem, from: GridPosition) => void;
}

/**
 * Put the wares back where they came from: out of the bag, onto their own
 * carpet tiles, priced again. The tile is re-stocked even if something else
 * has since been dropped there — Kecleon rearranges his own shelf, and
 * `ground.onDisplaced` is told what lay there.
 *
 * A ware a Sticky Trap has glued down (doc 30 §1.2 meeting §1.4) CANNOT go
 * back — that is what stuck means — so it stays in the bag and stays on the
 * ledger: still owed, and still theft if you leave the floor with it. All-or
 * -nothing per entry, and the entry is only released once its wares are
 * physically out of the bag. Clearing the ledger blind is what would make a
 * Sticky Trap next to a shop a way to get wares for free.
 *
 * Returns only the entries that actually made it back.
 */
export function putBackShopItems(
    store: DungeonTurnStore,
    dungeonState: DungeonStateManager,
    ground: PutBackGround = {},
): UnpaidItem[] {
    return store.unpaidItems().filter(entry => putBackEntry(store, dungeonState, entry, ground));
}

/**
 * Put back the first held ware of ONE item — what laying it on the carpet
 * through the ground menu's Sell does when Kecleon still owns a copy
 * (`TurnEngine.sellItemToShop`, player report 2026-12-02), and Place for
 * each one held (`placeHeldWares`, 2026-12-24). Same rules as
 * `putBackShopItems`: the whole entry or nothing, so a stack with some of it
 * spent stays owed. Null when no entry of that item could go back.
 */
export function putBackShopItem(
    store: DungeonTurnStore,
    dungeonState: DungeonStateManager,
    itemKey: string,
    ground: PutBackGround = {},
): UnpaidItem | null {
    return store
        .unpaidItems()
        .find(entry => entry.itemKey === itemKey && putBackEntry(store, dungeonState, entry, ground)) ?? null;
}

/**
 * Is what lies on `at` a ware the leader owes for and no longer carries: one
 * thrown off the carpet, come to rest as a plain floor item?
 */
export function owedWareLiesAt(
    store: DungeonTurnStore,
    dungeonState: DungeonStateManager,
    at: GridPosition,
): boolean {
    const item = looseItemAt(dungeonState, at);
    if (!item) return false;
    const owed = store
        .unpaidItems()
        .reduce((sum, entry) => (entry.itemKey === item.itemKey ? sum + entry.count : sum), 0);
    return owed > store.looseCount(item.itemKey);
}

/** The unpriced item lying on a tile, or null. A quest item is not one: it is a job's. */
function looseItemAt(dungeonState: DungeonStateManager, at: GridPosition): LooseFloorItem | null {
    const item = dungeonState.getTileStateAt(at.x, at.y)?.hasItem;
    if (!item || item.pickedUp || item.shopPrice !== undefined || item.missionId !== undefined) return null;
    return { itemKey: item.itemKey, count: item.count ?? 1 };
}

function putBackEntry(
    store: DungeonTurnStore,
    dungeonState: DungeonStateManager,
    entry: UnpaidItem,
    ground: PutBackGround,
): boolean {
    const loose = store.looseCount(entry.itemKey);
    if (loose < entry.count) {
        const lying = ground.feet ? looseItemAt(dungeonState, ground.feet) : null;
        if (
            !ground.feet ||
            lying?.itemKey !== entry.itemKey ||
            lying.count > entry.count ||
            loose + lying.count < entry.count
        ) {
            return false;
        }
        takeOffGround(dungeonState, ground.feet, lying);
        if (lying.count < entry.count) store.removeFromInventory(entry.itemKey, entry.count - lying.count);
    } else {
        store.removeFromInventory(entry.itemKey, entry.count);
    }
    const inTheWay = looseItemAt(dungeonState, entry.from);
    dungeonState.setShopItemAt(
        entry.from.x,
        entry.from.y,
        entry.itemKey,
        entry.count,
        entry.price,
    );
    store.releaseUnpaid(entry.itemKey, entry.from);
    if (inTheWay) ground.onDisplaced?.(inTheWay, entry.from);
    return true;
}

/** A pickup that skips the bag. Announced as any other, so a party's floor host hears the tile is spent. */
function takeOffGround(dungeonState: DungeonStateManager, at: GridPosition, item: LooseFloorItem): void {
    const own = dungeonState.getTileStateAt(at.x, at.y)?.hasItem?.own ? { own: true as const } : {};
    dungeonState.pickUpItem(at.x, at.y);
    EventBus.emit(AppEvents.ITEM_PICKED_UP, { x: at.x, y: at.y, ...item, ...own });
}

/**
 * Commit the theft: the ledger empties into the run's stolen-goods total,
 * every Kecleon on the floor turns, and the scene is told to pour the wave
 * in and swap the BGM (`AppEvents.KECLEON_THEFT`).
 *
 * No-op when nothing is held. When the brothers are already hostile (a
 * teammate's theft) the held wares are still booked, but quietly: the
 * message is the loudest line in the log and it says itself once. Before,
 * a hostile shop booked nothing, so taking the wares and THEN striking
 * Kecleon carried them off the floor at no rank cost (#chat 2026-12-06).
 */
export function commitShopTheft(
    store: DungeonTurnStore,
    addMessage: AddMessage,
): boolean {
    // `?.` — this runs on every stairs step, and spec harnesses hand the
    // tile handler partial store stubs (see tile-interaction-handler).
    if ((store.unpaidItems?.() ?? []).length === 0) return false;
    if (store.shopHostile?.()) {
        store.commitShopTheft();
        return false;
    }
    const value = store.commitShopTheft();
    addMessage('dungeon.log.shop.thief');
    EventBus.emit(AppEvents.KECLEON_THEFT, { value });
    return true;
}
