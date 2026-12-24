import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';

import { dungeonPresence, FakeNet } from '../../../../testing/floor-sync-net.harness';
import { AppEvents, EventBus, type EventMap } from '../../../shared/events';
import type { FloorSimState } from '../../multiplayer/lib/floor-state';
import { DungeonStateManager } from '../lib/dungeon-state';
import { putBackShopItem } from '../lib/kecleon-shop';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import { TileInteractionHandler } from '../lib/turn-system/tile-interaction-handler';
import type { TurnEngineContext } from '../lib/turn-system/entity-types';
import { DungeonScene } from './dungeon.scene';

/**
 * A Kecleon ware picked up and put back in a party (Discord 2026-12-24: "they
 * completely disappear"). Until the host orders the return, the ledger calls
 * the ware the returner's, so a second pickup or a snapshot in that window
 * took it off their own floor, and the host's `returned` skipped them.
 *
 * Two real `FloorSyncService`s on one fake wire, each with its own run store,
 * floor and the scene's own methods. Nothing crosses the wire until `flush`.
 */
type Call = (...args: unknown[]) => unknown;
const call = (scene: object, name: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name].apply(scene, args);

const HOST = 'aaa-host';
const GUEST = 'bbb-guest';
const AT = { x: 4, y: 4 };
const WARE = { itemKey: 'oran_berry', count: 1, price: 120 };

function screen(net: FakeNet, selfId: string) {
    const { session, sync } = net.client(selfId);
    Object.assign(session, { isActive: () => true });
    const store = TestBed.runInInjectionContext(() => new DungeonTurnStore());
    store.startDungeon();
    const state = new DungeonStateManager();
    vi.spyOn(state, 'isShopTileAt').mockReturnValue(true);
    state.setShopItemAt(AT.x, AT.y, WARE.itemKey, WARE.count, WARE.price);
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        session, floorSync: sync, dungeonTurnStore: store, dungeonState: state,
        redrawFloorItems: vi.fn(), activeMissions: [], dropsInFlight: new Map(),
    });

    session.presence = [HOST, GUEST].filter(id => id !== selfId).map(id => dungeonPresence(id, 1));
    sync.startFloor(1);
    sync.seedExpectedPeers([HOST, GUEST].map((peerId, i) => ({ peerId, pos: { x: 3 + i, y: 5 }, roomIndex: 0 })));
    sync.seedFloorShop([{ at: AT, ...WARE }]);
    sync.onShopDebtSettled = (peerId, action, items) => {
        if (action === 'returned') call(scene, 'layReturnedWares', peerId, items);
    };
    sync.onClaimRejected = (at, itemKey, count) => {
        store.releaseUnpaid(itemKey, at);
        store.removeFromInventory(itemKey, count);
        call(scene, 'retireClaimedTile', at.x, at.y);
    };
    sync.onPeerClaimedItem = at => call(scene, 'retireClaimedTile', at.x, at.y);
    sync.onFloorItemsSynced = ledger => call(scene, 'reconcileFloorItems', ledger);

    const handler = new TileInteractionHandler(state, store);
    /** What `run` picks up is claimed by this screen, as its own scene's listener does. */
    const acting = (run: () => void) => {
        const claim = (data: EventMap[typeof AppEvents.ITEM_PICKED_UP]) => void call(scene, 'onItemPickedUp', data);
        EventBus.on(AppEvents.ITEM_PICKED_UP, claim);
        run();
        EventBus.off(AppEvents.ITEM_PICKED_UP, claim);
    };
    return {
        session, sync, store,
        pickUp: () => acting(() => {
            handler.checkTile({ isPlayer: true } as DungeonEntity, AT, { addMessage: vi.fn() } as unknown as TurnEngineContext);
        }),
        /** True when there was a held ware to put back. */
        putBack: (): boolean => {
            const entry = putBackShopItem(store, state, WARE.itemKey);
            if (entry) sync.reportKecleonCheckout('returned', [entry.from]);
            return entry !== null;
        },
        /** The ware as this screen offers it, null once the tile is empty. */
        onShelf: () => {
            const item = state.getTileStateAt(AT.x, AT.y)?.hasItem;
            return item && !item.pickedUp ? { itemKey: item.itemKey, count: item.count, price: item.shopPrice } : null;
        },
        inBag: () => store.looseCount(WARE.itemKey),
    };
}
type Screen = ReturnType<typeof screen>;

let net: FakeNet;
let host: Screen;
let guest: Screen;

beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    TestBed.configureTestingModule({});
    net = new FakeNet();
    host = screen(net, HOST);
    guest = screen(net, GUEST);
    net.flush();
});
afterEach(() => {
    for (const { sync } of [host, guest]) sync.stopFloor();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

/** The ware is on both shelves, in nobody's bag, and can still be taken. */
function expectShelvedAndTakeable() {
    for (const { onShelf, inBag, store } of [host, guest]) {
        expect(onShelf()).toEqual(WARE);
        expect(inBag()).toBe(0);
        expect(store.unpaidItems()).toEqual([]);
    }
    guest.pickUp();
    net.flush();
    expect(guest.inBag()).toBe(1);
    expect(guest.store.unpaidItems()).toHaveLength(1);
    expect(host.onShelf()).toBeNull();
}

it('is back on both shelves after pick up, put back, a quick pick up and put back', () => {
    guest.pickUp();
    net.flush();
    guest.putBack();
    // The host has not ordered the return: this claim is refused on the spot.
    guest.pickUp();
    expect(guest.onShelf()).toBeNull();
    expect(guest.putBack()).toBe(false);
    net.flush();
    expectShelvedAndTakeable();
});

it('is back on both shelves when all four went out before the host answered any', () => {
    guest.pickUp();
    expect(guest.putBack()).toBe(true);
    guest.pickUp();
    expect(guest.putBack()).toBe(true);
    net.flush();
    expectShelvedAndTakeable();
});

it('comes back when a snapshot from before the return took it off the shelf', () => {
    guest.pickUp();
    net.flush();
    const { state } = host.sync as unknown as { state: FloorSimState };
    host.session.sendSnapshot(structuredClone(state), GUEST);
    guest.putBack();
    net.flush();
    expectShelvedAndTakeable();
});

it('is not laid down again while we hold it once more', () => {
    guest.pickUp();
    guest.putBack();
    guest.pickUp();
    net.flush();
    for (const { onShelf } of [host, guest]) expect(onShelf()).toBeNull();
    expect(guest.inBag()).toBe(1);
    expect(guest.store.unpaidItems()).toHaveLength(1);
});

it('is not laid down again once we took it back and paid, before the return was ordered', () => {
    guest.pickUp();
    guest.putBack();
    guest.pickUp();
    guest.store.clearUnpaid();
    guest.sync.reportKecleonCheckout('paid');
    net.flush();
    for (const { onShelf } of [host, guest]) expect(onShelf()).toBeNull();
    expect(guest.inBag()).toBe(1);
});
