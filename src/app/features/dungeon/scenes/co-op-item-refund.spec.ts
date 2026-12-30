import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { RUN_NOTES } from '../../../core/services/play-numbers/run-notes';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { DungeonStateManager } from '../lib/dungeon-state';
import { FloorSyncService } from '../../multiplayer/services/floor-sync.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { initialFloorState } from '../../multiplayer/lib/floor-state';
import { FLOOR_SWEEP_INTERVAL_MS, INTENT_RESEND_MAX_TRIES } from '../../multiplayer/lib/protocol';
import type { EventMap, AppEvents } from '../../../shared/events';
import {
    FAKE_SELF_ID,
    FakeSession,
    dungeonPresence,
} from '../../../../testing/floor-sync-net.harness';

/**
 * Co-op item refunds, scene half (doc 39 §3.1 step 11; owner 2026-12-15,
 * #6482): an item that left our bag on an intent the floor host never
 * received comes back, with one `dungeon.log.mp.refunded` line, or
 * `mp.refund-full` when the bag cannot take it.
 *
 * The real `FloorSyncService` over the fake party session decides what
 * reached the host (its own spec pins the ledger); the scene's listener
 * bodies and its floor-end sweep are driven through
 * `DungeonScene.prototype[...].call` over a stand-in, the technique of
 * `co-op-revive.spec.ts`, since what is under test is the bag, the board
 * and the log rather than anything drawn.
 */
const SELF = FAKE_SELF_ID;
const HOST = 'aaa-host';
const PEER = 'bbb-peer';
const AT = { x: 6, y: 5 };

type Dropped = EventMap[typeof AppEvents.ITEM_DROPPED];
type PeerHit = EventMap[typeof AppEvents.PEER_ITEM_HIT];

describe('co-op item refunds (#6482)', () => {
    let store: InstanceType<typeof DungeonTurnStore>;
    let sync: FloorSyncService;
    let session: FakeSession;
    let board: DungeonStateManager;
    let scene: DungeonScene;

    const call = (method: string, ...args: unknown[]) =>
        (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[
            method
        ].apply(scene, args);
    const dropped = (data: Dropped) => call('onItemDropped', data);
    const hitPeer = (data: PeerHit) => call('onPeerItemHit', data);
    const floorEnds = (sameFloor = false) => call('refundUnsentItems', sameFloor);

    const keys = () => store.messages().map(m => m.key);
    const lying = () => {
        const item = board.getTileStateAt(AT.x, AT.y)?.hasItem;
        return item && !item.pickedUp ? item.itemKey : undefined;
    };

    /** Follow HOST's floor, with PEER on it too. */
    function followFloor(): void {
        session.presence = [dungeonPresence(HOST, 1), dungeonPresence(PEER, 1)];
        sync.startFloor(1);
        sync.seedExpectedPeers([
            { peerId: SELF, pos: { x: 5, y: 5 }, roomIndex: 0 },
            { peerId: HOST, pos: { x: 6, y: 5 }, roomIndex: 0 },
            { peerId: PEER, pos: { x: 7, y: 5 }, roomIndex: 0 },
        ]);
        expect(sync.isHosting()).toBe(false);
        session.sent = [];
    }

    const desync = () =>
        (sync as unknown as { _desync: { set(v: string): void } })._desync.set('test');

    /** The host's first ordered event: our intents through `through` arrived. */
    const seen = (through: number) =>
        session.onFloorEvent!(
            { seq: 1, floor: 1, body: { kind: 'intentsSeen', through: { [SELF]: through } } },
            HOST,
        );

    /** What the item handler did before announcing a drop out of the bag. */
    function putDown(itemKey: string, at = AT, count = 1): void {
        board.setItemAt(at.x, at.y, itemKey, count);
    }

    beforeEach(() => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({
            providers: [{ provide: PartySessionService, useClass: FakeSession }],
        });
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.setBagCap(8);
        sync = TestBed.inject(FloorSyncService);
        session = TestBed.inject(PartySessionService) as unknown as FakeSession;
        board = new DungeonStateManager();
        scene = Object.assign(Object.create(DungeonScene.prototype), {
            dungeonTurnStore: store,
            dungeonState: board,
            session: { isActive: () => true },
            floorSync: sync,
            redrawFloorItems: () => undefined,
        }) as DungeonScene;
        followFloor();
    });

    afterEach(() => {
        sync.stopFloor();
        vi.useRealTimers();
    });

    describe('a drop out of our bag', () => {
        it('on a desynced floor comes back exactly once, and its floor copy is gone', () => {
            desync();
            putDown('apple_red');
            dropped({ ...AT, itemKey: 'apple_red', fromBag: true });

            expect(store.inventory()).toEqual([{ itemKey: 'apple_red', count: 1 }]);
            expect(lying()).toBeUndefined();
            expect(keys()).toEqual(['dungeon.log.mp.refunded']);
            expect(store.messages()[0].params).toEqual({ item: 'Apple' });

            // Nothing was queued, so the floor's end owes nothing more.
            floorEnds();
            expect(store.inventory()).toEqual([{ itemKey: 'apple_red', count: 1 }]);
            expect(keys()).toEqual(['dungeon.log.mp.refunded']);
        });

        describe('bag limits off, when a full bag takes nothing back', () => {
            useBagLimits(false);

            it('that a full bag cannot take back stays where it fell, unannounced', () => {
                store.setBagCap(1);
                store.addToInventory('oran_berry', 1);
                desync();
                putDown('apple_red');
                dropped({ ...AT, itemKey: 'apple_red', fromBag: true });

                expect(store.inventory()).toEqual([{ itemKey: 'oran_berry', count: 1 }]);
                expect(lying()).toBe('apple_red');
                expect(keys()).toEqual([]);
            });
        });

        it('a caught throw that was not queued sends no hand-off cue', () => {
            desync();
            putDown('apple_red');
            dropped({ ...AT, itemKey: 'apple_red', fromBag: true, catcherEntityId: `peer-${PEER}` });

            expect(session.intentsSent).toEqual([]);
            expect(store.inventory()).toEqual([{ itemKey: 'apple_red', count: 1 }]);
        });

        it('still in the outbox when the floor ends comes back once, with its count', () => {
            putDown('gravelerock', AT, 3);
            dropped({ ...AT, itemKey: 'gravelerock', count: 3, fromBag: true });
            expect(store.inventory()).toEqual([]);

            floorEnds();
            expect(store.inventory()).toEqual([{ itemKey: 'gravelerock', count: 3 }]);
            expect(keys()).toEqual(['dungeon.log.mp.refunded']);

            floorEnds();
            expect(store.inventory()).toEqual([{ itemKey: 'gravelerock', count: 3 }]);
            expect(keys()).toEqual(['dungeon.log.mp.refunded']);
        });

        it('on a same-floor rebuild is taken off our board as it comes back', () => {
            putDown('apple_red');
            dropped({ ...AT, itemKey: 'apple_red', fromBag: true });

            floorEnds(true);
            expect(store.inventory()).toEqual([{ itemKey: 'apple_red', count: 1 }]);
            expect(lying()).toBeUndefined();
        });

        describe('bag limits off, when a full bag takes nothing back', () => {
            useBagLimits(false);

            it('on a same-floor rebuild with a full bag stays on our board, unannounced', () => {
                putDown('apple_red');
                dropped({ ...AT, itemKey: 'apple_red', fromBag: true });
                store.setBagCap(1);
                store.addToInventory('oran_berry', 1);

                floorEnds(true);
                expect(store.inventory()).toEqual([{ itemKey: 'oran_berry', count: 1 }]);
                expect(lying()).toBe('apple_red');
                expect(keys()).toEqual([]);
            });
        });

        describe('bag limits off, when a full bag takes nothing back', () => {
            useBagLimits(false);

            it('at the end of a floor, into a full bag, is lost and says so', () => {
                putDown('apple_red');
                dropped({ ...AT, itemKey: 'apple_red', fromBag: true });
                store.setBagCap(1);
                store.addToInventory('oran_berry', 1);

                floorEnds();
                expect(store.inventory()).toEqual([{ itemKey: 'oran_berry', count: 1 }]);
                expect(keys()).toEqual(['dungeon.log.mp.refund-full']);
                expect(store.messages()[0].params).toEqual({ item: 'Apple' });
            });
        });

        it('that we picked up again ourselves is in the bag already: nothing more comes back', () => {
            putDown('apple_red');
            dropped({ ...AT, itemKey: 'apple_red', fromBag: true });
            board.pickUpItem(AT.x, AT.y);
            store.addToInventory('apple_red', 1);

            floorEnds();
            expect(store.inventory()).toEqual([{ itemKey: 'apple_red', count: 1 }]);
            expect(keys()).toEqual([]);
        });

        it('that the host acknowledged refunds nothing', () => {
            putDown('apple_red');
            dropped({ ...AT, itemKey: 'apple_red', fromBag: true });
            seen(1);

            floorEnds();
            expect(store.inventory()).toEqual([]);
            expect(lying()).toBe('apple_red');
            expect(keys()).toEqual([]);
        });

        it('given up on, then delivered, refunds nothing — and nothing at the give-up', async () => {
            putDown('apple_red');
            dropped({ ...AT, itemKey: 'apple_red', fromBag: true });
            await vi.advanceTimersByTimeAsync(FLOOR_SWEEP_INTERVAL_MS * INTENT_RESEND_MAX_TRIES);
            expect(sync.intentDeliveryStats()).toMatchObject({ pending: 1, giveUps: 1 });
            expect(store.inventory()).toEqual([]);
            expect(keys()).toEqual([]);

            session.onSnapshot!(initialFloorState(1, HOST), HOST);
            seen(1);
            floorEnds();
            expect(store.inventory()).toEqual([]);
            expect(keys()).toEqual([]);
        });
    });

    describe('a drop that never was ours', () => {
        it("the Collector's box or a sold ware never refunds, desynced or unsent", () => {
            desync();
            putDown('apple_red');
            // The Collector's box (`scatterItem` unmarked) and a sale
            // (`TurnEngine.sellItem`) announce no `fromBag`.
            dropped({ ...AT, itemKey: 'apple_red' });
            expect(store.inventory()).toEqual([]);
            expect(lying()).toBe('apple_red');

            sync.stopFloor();
            followFloor();
            dropped({ ...AT, itemKey: 'apple_red' });
            floorEnds();
            expect(store.inventory()).toEqual([]);
            expect(keys()).toEqual([]);
        });
    });

    describe('a thrown item that struck a teammate', () => {
        it('a hit that carries the item and was not queued refunds it once', () => {
            desync();
            hitPeer({ peerEntityId: `peer-${PEER}`, itemKey: 'oran_berry', fromBag: true });

            expect(store.inventory()).toEqual([{ itemKey: 'oran_berry', count: 1 }]);
            expect(keys()).toEqual(['dungeon.log.mp.refunded']);
            floorEnds();
            expect(store.inventory()).toEqual([{ itemKey: 'oran_berry', count: 1 }]);
            expect(keys()).toEqual(['dungeon.log.mp.refunded']);
        });

        it('a hit that does not carry it (a second teammate, a host throw) refunds nothing', () => {
            desync();
            hitPeer({ peerEntityId: `peer-${PEER}`, itemKey: 'oran_berry' });
            expect(store.inventory()).toEqual([]);
            expect(keys()).toEqual([]);
        });

        it('a carrying hit still in the outbox at the floor end comes back once', () => {
            hitPeer({ peerEntityId: `peer-${PEER}`, itemKey: 'oran_berry', fromBag: true });
            hitPeer({ peerEntityId: `peer-${PEER}`, itemKey: 'oran_berry' });

            floorEnds();
            expect(store.inventory()).toEqual([{ itemKey: 'oran_berry', count: 1 }]);
            expect(keys()).toEqual(['dungeon.log.mp.refunded']);
        });
    });

    it('a thrown item that comes back was not used; a drop never was', () => {
        const back = vi.spyOn(TestBed.inject(RUN_NOTES), 'itemReturned');
        putDown('apple_red');
        dropped({ ...AT, itemKey: 'apple_red', fromBag: true });
        hitPeer({ peerEntityId: `peer-${PEER}`, itemKey: 'oran_berry', fromBag: true });
        floorEnds();
        expect(back.mock.calls).toEqual([['oran_berry']]);
    });

    it('says one line per refund', () => {
        putDown('apple_red');
        dropped({ ...AT, itemKey: 'apple_red', fromBag: true });
        hitPeer({ peerEntityId: `peer-${PEER}`, itemKey: 'oran_berry', fromBag: true });
        floorEnds();

        expect(keys()).toEqual(['dungeon.log.mp.refunded', 'dungeon.log.mp.refunded']);
        expect(store.messages().map(m => m.params)).toEqual([
            { item: 'Apple' },
            { item: 'Oran Berry' },
        ]);
    });
});
