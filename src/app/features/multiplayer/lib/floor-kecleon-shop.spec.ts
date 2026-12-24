import { describe, expect, it } from 'vitest';
import { FloorHost } from './floor-host';
import { parseFloorSnapshot } from './parse';
import {
    applyEvent,
    floorItemAt,
    floorStateHash,
    initialFloorState,
    seedShopItems,
    shopDebtFor,
    upsertPeer,
} from './floor-state';
import type { FloorEvent, FloorIntent, GridPos } from './protocol';

const HOST = 'aaa-host';
const GUEST = 'bbb-guest';
const WARE: GridPos = { x: 4, y: 4 };
const OTHER_WARE: GridPos = { x: 5, y: 4 };

function shopState() {
    let state = initialFloorState(3, HOST);
    state = upsertPeer(state, HOST, { x: 3, y: 4 }, 1);
    state = upsertPeer(state, GUEST, { x: 4, y: 5 }, 1);
    return seedShopItems(state, [
        { at: WARE, itemKey: 'oran_berry', count: 1, price: 120 },
        { at: OTHER_WARE, itemKey: 'apple_red', count: 2, price: 180 },
    ]);
}

function applyAll(state: ReturnType<typeof shopState>, events: FloorEvent[]) {
    return events.reduce(applyEvent, state);
}

function send(
    host: FloorHost,
    state: ReturnType<typeof shopState>,
    from: string,
    intent: FloorIntent,
) {
    const events = host.validate(state, from, intent);
    return { events, state: applyAll(state, events) };
}

describe('co-op Kecleon shop authority', () => {
    it('makes a guest unpaid exit hostile from host-owned debt', () => {
        const host = new FloorHost(3);
        let state = shopState();

        state = send(host, state, GUEST, {
            kind: 'claimItem', at: WARE, itemKey: 'oran_berry',
        }).state;
        expect(shopDebtFor(state, GUEST)).toMatchObject([
            { at: WARE, itemKey: 'oran_berry', count: 1, price: 120 },
        ]);

        const theft = send(host, state, GUEST, { kind: 'kecleonTheft', cause: 'unpaid' });
        expect(theft.events.map(event => event.body)).toEqual([
            { kind: 'shopTurnedHostile', byPeerId: GUEST, value: 120 },
        ]);
        expect(theft.state.shopHostile).toBe(true);
        expect(shopDebtFor(theft.state, GUEST)).toEqual([]);
    });

    it('returns only the wares physically put back and leaves consumed wares owed', () => {
        const host = new FloorHost(3);
        let state = shopState();
        state = send(host, state, GUEST, {
            kind: 'claimItem', at: WARE, itemKey: 'oran_berry',
        }).state;
        state = send(host, state, GUEST, {
            kind: 'claimItem', at: OTHER_WARE, itemKey: 'apple_red',
        }).state;

        const returned = send(host, state, GUEST, {
            kind: 'kecleonCheckout', action: 'returned', items: [WARE], transactionId: 1,
        });
        expect(returned.events[0]?.body).toMatchObject({
            kind: 'shopDebtSettled', peerId: GUEST, action: 'returned',
        });
        expect(floorItemAt(returned.state, WARE)).toMatchObject({
            by: undefined, shopPrice: 120,
        });
        expect(shopDebtFor(returned.state, GUEST)).toMatchObject([
            { at: OTHER_WARE, itemKey: 'apple_red', price: 180 },
        ]);
    });

    it('payment transfers ownership once for guests and for the host', () => {
        for (const buyer of [GUEST, HOST]) {
            const host = new FloorHost(3);
            let state = shopState();
            state = send(host, state, buyer, {
                kind: 'claimItem', at: WARE, itemKey: 'oran_berry',
            }).state;

            const paid = send(host, state, buyer, {
                kind: 'kecleonCheckout', action: 'paid', transactionId: 1,
            });
            expect(paid.events[0]?.body).toMatchObject({
                kind: 'shopDebtSettled', peerId: buyer, action: 'paid',
            });
            expect(floorItemAt(paid.state, WARE)).toEqual({
                id: 'shop:4,4', itemKey: 'oran_berry', count: 1, by: buyer,
            });
            expect(shopDebtFor(paid.state, buyer)).toEqual([]);
            // A delayed duplicate cannot charge or settle the same ware twice.
            expect(host.validate(paid.state, buyer, {
                kind: 'kecleonCheckout', action: 'paid',
                transactionId: 1,
            })).toEqual([]);
        }
    });

    it('applies the same theft verdict when the host is the shopper', () => {
        const host = new FloorHost(3);
        let state = shopState();
        state = send(host, state, HOST, {
            kind: 'claimItem', at: WARE, itemKey: 'oran_berry',
        }).state;

        const theft = send(host, state, HOST, { kind: 'kecleonTheft', cause: 'unpaid' });
        expect(theft.events[0]?.body).toEqual({
            kind: 'shopTurnedHostile', byPeerId: HOST, value: 120,
        });
        expect(theft.state.shopHostile).toBe(true);
    });

    it.each([WARE, { x: 4, y: 6 }])('keeps debt after a floor drop at %j', dropAt => {
        const host = new FloorHost(3);
        let state = shopState();
        state = send(host, state, GUEST, {
            kind: 'claimItem', at: WARE, itemKey: 'oran_berry',
        }).state;

        // Item use is owner-authoritative and sends no floor event. A drop
        // creates a new instance, but neither operation owns the original
        // shop claim, so neither can erase its debt.
        state = send(host, state, GUEST, {
            kind: 'dropItem', at: dropAt, itemKey: 'oran_berry',
        }).state;
        expect(floorItemAt(state, dropAt)?.by).toBeUndefined();
        expect(shopDebtFor(state, GUEST)).toMatchObject([{ at: WARE, price: 120 }]);
    });

    it('retains overwritten-tile debt through a snapshot and pays without deleting the new item', () => {
        const host = new FloorHost(3);
        let state = shopState();
        state = send(host, state, GUEST, {
            kind: 'claimItem', at: WARE, itemKey: 'oran_berry',
        }).state;
        state = send(host, state, GUEST, {
            kind: 'dropItem', at: WARE, itemKey: 'apple_red',
        }).state;
        const newItem = floorItemAt(state, WARE);
        const restored = parseFloorSnapshot(JSON.parse(JSON.stringify(state)));
        expect(restored).not.toBeNull();
        expect(shopDebtFor(restored!, GUEST)).toMatchObject([{ at: WARE, price: 120 }]);
        expect(floorStateHash(restored!)).toBe(floorStateHash(state));
        const paid = send(host, restored!, GUEST, {
            kind: 'kecleonCheckout', action: 'paid', transactionId: 1,
        }).state;
        expect(shopDebtFor(paid, GUEST)).toEqual([]);
        expect(floorItemAt(paid, WARE)).toEqual(newItem);
        expect(parseFloorSnapshot({ ...state, shopDebts: { bad: { price: -1 } } })).toBeNull();
    });

    it('ignores delayed/duplicate settlement and theft intents', () => {
        const host = new FloorHost(3);
        let state = shopState();
        state = send(host, state, GUEST, {
            kind: 'claimItem', at: WARE, itemKey: 'oran_berry',
        }).state;
        state = send(host, state, GUEST, {
            kind: 'kecleonCheckout', action: 'returned', items: [WARE], transactionId: 1,
        }).state;

        expect(host.validate(state, GUEST, {
            kind: 'kecleonCheckout', action: 'returned', items: [WARE], transactionId: 1,
        })).toEqual([]);
        expect(host.validate(state, GUEST, {
            kind: 'kecleonTheft', cause: 'unpaid',
        })).toEqual([]);

        state = send(host, state, GUEST, {
            kind: 'claimItem', at: WARE, itemKey: 'oran_berry',
        }).state;
        // The item is owed again, but the old return still cannot settle it.
        expect(host.validate(state, GUEST, {
            kind: 'kecleonCheckout', action: 'returned', items: [WARE], transactionId: 1,
        })).toEqual([]);
        state = send(host, state, GUEST, {
            kind: 'kecleonCheckout', action: 'returned', items: [WARE], transactionId: 2,
        }).state;
        state = send(host, state, GUEST, {
            kind: 'claimItem', at: WARE, itemKey: 'oran_berry',
        }).state;
        const stolen = send(host, state, GUEST, { kind: 'kecleonTheft' });
        expect(host.validate(stolen.state, GUEST, { kind: 'kecleonTheft' })).toEqual([]);
    });

    it('turns unpaid disconnect into theft before removing the guest', () => {
        const host = new FloorHost(3);
        let state = shopState();
        state = send(host, state, GUEST, {
            kind: 'claimItem', at: WARE, itemKey: 'oran_berry',
        }).state;

        const departure = host.peerDeparture(state, GUEST);
        expect(departure.map(event => event.body.kind)).toEqual([
            'shopTurnedHostile', 'peerLeftFloor',
        ]);
        state = applyAll(state, departure);
        expect(state.shopHostile).toBe(true);
        expect(state.peers[GUEST]).toBeUndefined();
    });

    // Player report 2026-12-02: a ware laid back on the carpet through Sell
    // reaches the host as the same exact-tile put-back as the sheet's
    // (`TurnEngine.sellItemToShop`). Once settled, leaving owes nothing: an
    // unpaid-exit report and a disconnect are both refused as theft.
    it.each([GUEST, HOST])('a ware %s laid back down clears the host debt for good', shopper => {
        const host = new FloorHost(3);
        let state = shopState();
        state = send(host, state, shopper, {
            kind: 'claimItem', at: WARE, itemKey: 'oran_berry',
        }).state;

        state = send(host, state, shopper, {
            kind: 'kecleonCheckout', action: 'returned', items: [WARE], transactionId: 1,
        }).state;

        expect(shopDebtFor(state, shopper)).toEqual([]);
        expect(floorItemAt(state, WARE)).toMatchObject({ itemKey: 'oran_berry', shopPrice: 120 });
        expect(host.validate(state, shopper, { kind: 'kecleonTheft', cause: 'unpaid' })).toEqual([]);
        expect(host.peerDeparture(state, shopper).map(event => event.body.kind)).toEqual([
            'peerLeftFloor',
        ]);
    });

    // In-game report 2026-12-23: a ware thrown off the carpet, stepped onto
    // and put back (`TurnEngine.returnWares`), as the host's ledger hears it.
    it.each([GUEST, HOST])('a ware %s threw off the carpet can be taken back up and returned', shopper => {
        const DOOR: GridPos = { x: 4, y: 5 };
        const host = new FloorHost(3);
        let state = shopState();
        state = send(host, state, shopper, { kind: 'claimItem', at: WARE, itemKey: 'oran_berry' }).state;
        state = send(host, state, shopper, { kind: 'dropItem', at: DOOR, itemKey: 'oran_berry', count: 1 }).state;
        expect(shopDebtFor(state, shopper)).toHaveLength(1);
        // The player's own stack came to rest on the empty shelf tile
        state = send(host, state, shopper, { kind: 'dropItem', at: WARE, itemKey: 'iron_thorn', count: 3 }).state;

        state = send(host, state, shopper, { kind: 'claimItem', at: DOOR, itemKey: 'oran_berry' }).state;
        state = send(host, state, shopper, {
            kind: 'kecleonCheckout', action: 'returned', items: [WARE], transactionId: 1,
        }).state;
        // …and is laid beside it once the ware is back
        state = send(host, state, shopper, { kind: 'dropItem', at: { x: 3, y: 5 }, itemKey: 'iron_thorn', count: 3 }).state;

        expect(shopDebtFor(state, shopper)).toEqual([]);
        expect(floorItemAt(state, WARE)).toMatchObject({ itemKey: 'oran_berry', shopPrice: 120, by: undefined });
        expect(floorItemAt(state, DOOR)?.by).toBe(shopper);
        expect(floorItemAt(state, { x: 3, y: 5 })).toMatchObject({ itemKey: 'iron_thorn', count: 3 });
        expect(host.validate(state, shopper, { kind: 'kecleonTheft', cause: 'unpaid' })).toEqual([]);
    });

    it('allows an assault without debt but refuses a fabricated unpaid theft', () => {
        const host = new FloorHost(3);
        const state = shopState();
        expect(host.validate(state, GUEST, {
            kind: 'kecleonTheft', cause: 'unpaid',
        })).toEqual([]);
        expect(host.validate(state, GUEST, {
            kind: 'kecleonTheft', cause: 'assault',
        })[0]?.body).toEqual({
            kind: 'shopTurnedHostile', byPeerId: GUEST, value: 0,
        });
    });

    it('seeds the same stock into the same deterministic shared hash', () => {
        expect(floorStateHash(shopState())).toBe(floorStateHash(shopState()));
        expect(floorItemAt(shopState(), WARE)).toEqual({
            id: 'shop:4,4', itemKey: 'oran_berry', count: 1, shopPrice: 120,
        });
    });
});
