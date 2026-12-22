import { vi } from 'vitest';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { TestBed } from '@angular/core/testing';
import { FAKE_SELF_ID, FakeSession, dungeonPresence } from '../../../../testing/floor-sync-net.harness';
import { BALANCE } from '../../../shared/config/balance.config';
import { EGG_ITEM_ID, POKE_MONEY_ITEM_ID, WATERING_CAN_ID } from '../../../shared/config/item-registry';
import { TREASURE_BOX } from '../../../shared/config/treasure-box.config';
import type { ReceivedGoods } from '../../../shared/lib/records/received-goods';
import { FloorSyncService } from '../services/floor-sync.service';
import { PartySessionService } from '../services/party-session.service';
import { FloorHost } from './floor-host';
import { applyEvent, floorItemAt, floorStateHash, initialFloorState, upsertPeer, type FloorSimState } from './floor-state';
import { parseFloorEvent, parseFloorIntent, parseFloorSnapshot } from './parse';
import { isPlayerGoods, liesOnFloor } from './party-goods';
import type { FloorEvent, FloorEventBody, FloorIntent } from './protocol';

/**
 * Whose goods a party's floor items are (doc 100 §4.8): what a trade refuses
 * does not cross floors, the floor's own drops do, and only another player's
 * goods count as received.
 */

const HOST = 'aaa-host';
const PEER = 'bbb-peer';
const AT = { x: 6, y: 5 };
/** One of each kind a trade refuses. */
const REFUSED = [WATERING_CAN_ID, EGG_ITEM_ID, 'grass_silk', TREASURE_BOX.id, POKE_MONEY_ITEM_ID];

const wire = <T>(value: T): unknown => JSON.parse(JSON.stringify(value));

function floor(defeated: string[] = []): FloorSimState {
    let state = initialFloorState(2, HOST);
    state = upsertPeer(state, HOST, { x: 5, y: 5 }, 0);
    state = upsertPeer(state, PEER, AT, 0);
    return { ...state, defeatedEnemies: defeated };
}

const drop = (itemKey: string, over: Partial<Extract<FloorIntent, { kind: 'dropItem' }>> = {}): FloorIntent =>
    ({ kind: 'dropItem', at: AT, itemKey, ...over });
const event = (seq: number, body: FloorEventBody): FloorEvent => ({ seq, floor: 2, body });

describe('the floor host', () => {
    it.each(REFUSED)('orders no drop of %s out of a player’s bag', itemKey => {
        expect(new FloorHost(2).validate(floor(), PEER, drop(itemKey))).toEqual([]);
    });

    it('still orders a full-bag swap, a missed throw and a hand-off, and remembers whose they were', () => {
        for (const intent of [drop('oran_berry', { count: 3 }), drop('gravelerock'), drop('apple_red', { catcher: HOST })]) {
            const events = new FloorHost(2).validate(floor(), PEER, parseFloorIntent(wire(intent))!);
            expect(events.map(e => e.body.kind)).toEqual(['itemDropped']);
            const item = floorItemAt(applyEvent(floor(), parseFloorEvent(wire(events[0]))!), AT)!;
            expect(item).toMatchObject({ from: PEER });
            expect(isPlayerGoods(item)).toBe(true);
        }
    });

    it.each([[POKE_MONEY_ITEM_ID, 40], [TREASURE_BOX.id, 1], ['oran_berry', 1]])(
        'orders what a beaten foe left (%s) as the floor’s own',
        (itemKey, count) => {
            const intent = parseFloorIntent(wire(drop(itemKey, { count, spawned: true })))!;
            const [ordered] = new FloorHost(2).validate(floor(['enemy-1']), PEER, intent);
            const item = floorItemAt(applyEvent(floor(['enemy-1']), parseFloorEvent(wire(ordered))!), AT)!;
            expect(item).toMatchObject({ itemKey, spawned: true });
            expect(item.from).toBeUndefined();
            expect(isPlayerGoods(item)).toBe(false);
            expect(liesOnFloor(item)).toBe(true);
        },
    );

    it('does not take the floor’s word for a tool, an Egg or an exclusive item', () => {
        for (const itemKey of [WATERING_CAN_ID, EGG_ITEM_ID, 'grass_silk']) {
            expect(new FloorHost(2).validate(floor(['enemy-1']), PEER, drop(itemKey, { spawned: true })), itemKey).toEqual([]);
        }
    });
});

describe('the shared floor', () => {
    const spawned = (seq: number, itemKey = POKE_MONEY_ITEM_ID): FloorEvent =>
        event(seq, { kind: 'itemDropped', byPeerId: HOST, at: { x: seq, y: 1 }, itemKey, count: 99, instanceId: `i${seq}`, spawned: true });
    const after = (state: FloorSimState, count: number, itemKey?: string): FloorSimState =>
        Array.from({ length: count }, (_, i) => spawned(state.seq + i + 1, itemKey)).reduce(applyEvent, state);
    const perFoe = BALANCE.partyGoods.floorDropsPerFoe;

    it('believes no more of its own drops than its beaten foes could leave', () => {
        const state = after(floor(['enemy-1']), perFoe * 2 + 3);
        const laid = Object.values(state.items).filter(liesOnFloor);
        expect(laid).toHaveLength(perFoe * 2);
        expect(state.spawnedDrops).toBe(perFoe * 2);
    });

    it('reads a tradeable one past that as the dropper’s goods, which count', () => {
        const state = after(floor(), perFoe + 1, 'oran_berry');
        const item = floorItemAt(state, { x: perFoe + 1, y: 1 })!;
        expect(item).toMatchObject({ from: HOST });
        expect(isPlayerGoods(item)).toBe(true);
    });

    it('hashes as a build without the marks does, so mixed parties never desync over them', () => {
        const marked = applyEvent(floor(), spawned(1));
        const { spawned: _spawned, ...body } = spawned(1).body as Extract<FloorEventBody, { kind: 'itemDropped' }>;
        expect(floorStateHash(applyEvent(floor(), event(1, body)))).toBe(floorStateHash(marked));
    });

    it('hands a joiner the marks in its snapshot, but never the floor’s word for a tool', () => {
        const state = applyEvent(applyEvent(floor(), spawned(1)), event(2, {
            kind: 'itemDropped', byPeerId: PEER, at: AT, itemKey: 'apple_red', instanceId: 'i2', catcherPeerId: HOST,
        }));
        const joined = parseFloorSnapshot(wire(state))!;
        expect(joined).toEqual(state);
        expect(floorItemAt(joined, AT)).toMatchObject({ from: PEER, caughtBy: HOST });
        const forged = wire(state) as { items: Record<string, { itemKey: string; spawned?: boolean }> };
        forged.items['1,1'].itemKey = WATERING_CAN_ID;
        const item = floorItemAt(parseFloorSnapshot(forged)!, { x: 1, y: 1 })!;
        expect(item.spawned).toBeUndefined();
        expect(liesOnFloor(item)).toBe(false);
    });

    it('a robbed shop’s wares are the floor’s loot, nobody’s goods', () => {
        const shop = { ...floor(), items: { '6,5': { id: 'shop:6,5', itemKey: WATERING_CAN_ID, count: 1, shopPrice: 90 } } };
        const item = floorItemAt(applyEvent(shop, event(1, { kind: 'shopTurnedHostile', byPeerId: PEER })), AT)!;
        expect(isPlayerGoods(item)).toBe(false);
    });
});

describe('this player’s own game', () => {
    let sync: FloorSyncService;
    let session: FakeSession;
    let laid: string[];
    let taken: ReceivedGoods[];

    beforeEach(() => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({ providers: [{ provide: PartySessionService, useClass: FakeSession }] });
        sync = TestBed.inject(FloorSyncService);
        session = TestBed.inject(PartySessionService) as unknown as FakeSession;
        laid = [];
        taken = [];
        sync.onPeerItemDropped = (_at, itemKey) => void laid.push(itemKey);
        sync.onGoodsTaken = goods => void taken.push(goods);
    });

    afterEach(() => {
        sync.stopFloor();
        vi.useRealTimers();
    });

    function start(others: string[]): void {
        session.presence = others.map(id => ({ ...dungeonPresence(id, 1), name: 'Bob' }));
        sync.startFloor(1);
        sync.seedExpectedPeers([FAKE_SELF_ID, ...others].map(peerId => ({ peerId, pos: AT, roomIndex: 0 })));
        session.sent = [];
    }

    describe('hosting', () => {
        let seq = 0;
        const peerDrops = (intent: FloorIntent) =>
            session.onFloorIntent!({ from: PEER, seq: ++seq, sentAt: 0, intent }, PEER);

        beforeEach(() => {
            seq = 0;
            start([PEER]);
            expect(sync.isHosting()).toBe(true);
        });

        it('counts a teammate’s drop once we have it, with how it came and their name', () => {
            peerDrops(drop('oran_berry', { count: 3 }));
            expect(sync.othersGoodsAt(AT)).toMatchObject({ itemKey: 'oran_berry', count: 3 });
            sync.claimItem(AT, 'oran_berry', 3, undefined, { kept: true });
            expect(taken).toEqual([{ how: 'floor', item: 'oran_berry', count: 3, from: 'Bob' }]);
            expect(sync.othersGoodsAt(AT)).toBeNull();
            expect(sync.othersGoodsPending()).toBe(0);
        });

        it('calls a caught throw a throw, and still knows the name of a thrower who left', () => {
            peerDrops(drop('apple_red', { catcher: FAKE_SELF_ID }));
            session.presence = [];
            sync.claimItem(AT, 'apple_red', 1, undefined, { kept: true });
            expect(taken).toEqual([{ how: 'throw', item: 'apple_red', count: 1, from: 'Bob' }]);
        });

        it('counts nothing for the floor’s own loot, a foe’s drop, our own drop or an item a blast took', () => {
            sync.claimItem({ x: 1, y: 1 }, 'oran_berry', 1, undefined, { kept: true });
            peerDrops(drop(POKE_MONEY_ITEM_ID, { count: 40, spawned: true }));
            sync.claimItem(AT, POKE_MONEY_ITEM_ID, 40, undefined, { kept: true });
            sync.reportItemDropped({ x: 7, y: 5 }, 'apple_red');
            expect(sync.playerGoodsAt({ x: 7, y: 5 })).not.toBeNull();
            expect(sync.othersGoodsAt({ x: 7, y: 5 })).toBeNull();
            sync.claimItem({ x: 7, y: 5 }, 'apple_red', 1, undefined, { kept: true });
            peerDrops(drop('gravelerock', { count: 4 }));
            sync.claimItem(AT, 'gravelerock', 4, undefined, { consumed: true });
            expect(taken).toEqual([]);
            expect(laid).toEqual([POKE_MONEY_ITEM_ID, 'gravelerock']);
        });
    });

    describe('following a host that lets anything through', () => {
        const hears = (body: FloorEventBody, seq: number) => session.onFloorEvent!({ seq, floor: 1, body }, 'aaa-host');

        beforeEach(() => {
            start(['aaa-host', PEER]);
            expect(sync.isHosting()).toBe(false);
        });

        it.each(REFUSED)('does not lay %s dropped by a player', itemKey => {
            hears({ kind: 'itemDropped', byPeerId: PEER, at: AT, itemKey, count: 1, instanceId: 'i1' }, 1);
            expect(laid).toEqual([]);
            const synced: unknown[] = [];
            sync.onFloorItemsSynced = ledger => void synced.push(...ledger);
            (sync as unknown as { syncFloorItems(): void }).syncFloorItems();
            expect(synced).toEqual([]);
        });

        it('lays a Pay Day pile and an ordinary drop', () => {
            hears({ kind: 'itemDropped', byPeerId: 'aaa-host', at: AT, itemKey: POKE_MONEY_ITEM_ID, count: 40, instanceId: 'i1', spawned: true }, 1);
            hears({ kind: 'itemDropped', byPeerId: PEER, at: { x: 7, y: 5 }, itemKey: 'oran_berry', instanceId: 'i2' }, 2);
            expect(laid).toEqual([POKE_MONEY_ITEM_ID, 'oran_berry']);
        });

        it('holds the room for a pickup the host has not answered, and counts only a claim it won', () => {
            hears({ kind: 'itemDropped', byPeerId: PEER, at: AT, itemKey: 'oran_berry', count: 3, instanceId: 'i1' }, 1);
            sync.claimItem(AT, 'oran_berry', 3, undefined, { kept: true });
            expect(sync.othersGoodsPending()).toBe(3);
            expect(taken).toEqual([]);
            hears({ kind: 'itemClaimRejected', peerId: FAKE_SELF_ID, at: AT, itemKey: 'oran_berry' }, 2);
            expect(sync.othersGoodsPending()).toBe(0);
            expect(taken).toEqual([]);

            hears({ kind: 'itemDropped', byPeerId: PEER, at: AT, itemKey: 'oran_berry', count: 2, instanceId: 'i2' }, 3);
            sync.claimItem(AT, 'oran_berry', 2, undefined, { kept: true });
            const won: FloorEventBody = { kind: 'itemClaimed', peerId: FAKE_SELF_ID, at: AT, itemKey: 'oran_berry', instanceId: 'i2', count: 2 };
            hears(won, 4);
            hears(won, 5);
            expect(taken).toEqual([{ how: 'floor', item: 'oran_berry', count: 2, from: 'Bob' }]);
        });
    });
});
