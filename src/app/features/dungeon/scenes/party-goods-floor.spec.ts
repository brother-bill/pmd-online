import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';

import { DungeonScene } from './dungeon.scene';
import { DungeonStateManager } from '../lib/dungeon-state';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { FloorSyncService } from '../../multiplayer/services/floor-sync.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import type { FloorSimState } from '../../multiplayer/lib/floor-state';
import type { FloorIntent } from '../../multiplayer/lib/protocol';
import type { AppEvents, EventMap } from '../../../shared/events';
import { BALANCE } from '../../../shared/config/balance.config';
import { WATERING_CAN_ID, POKE_MONEY_ITEM_ID } from '../../../shared/config/item-registry';
import { FAKE_SELF_ID, FakeSession, dungeonPresence } from '../../../../testing/floor-sync-net.harness';
import { FakeAccountRestriction } from '../../../../testing/fake-account-restriction';
import { FakePartyGoods } from '../../../../testing/fake-party-goods';

/**
 * Goods between players on a dungeon floor, scene half (doc 100 §4.8): what
 * we put down that cannot change hands stays ours alone, and what a teammate
 * put down is held to the day's limit. The real `FloorSyncService` over the
 * fake session, and the scene's listener bodies over a stand-in, as
 * `co-op-item-refund.spec.ts` drives them.
 */
const SELF = FAKE_SELF_ID;
const PEER = 'bbb-peer';
const AT = { x: 6, y: 5 };
const { itemsPerDay } = BALANCE.partyGoods;

type Dropped = EventMap[typeof AppEvents.ITEM_DROPPED];
type PickedUp = EventMap[typeof AppEvents.ITEM_PICKED_UP];

describe('goods between players on a floor', () => {
    let store: InstanceType<typeof DungeonTurnStore>;
    let sync: FloorSyncService;
    let session: FakeSession;
    let board: DungeonStateManager;
    let goods: FakePartyGoods;
    let restriction: FakeAccountRestriction;
    let scene: DungeonScene;
    let seq: number;

    const call = (method: string, ...args: unknown[]) =>
        (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[method].apply(scene, args);
    const keys = () => store.messages().map(m => m.key);
    const lying = (at = AT) => {
        const item = board.getTileStateAt(at.x, at.y)?.hasItem;
        return item && !item.pickedUp ? item.itemKey : undefined;
    };
    /** What the turn engine does before it announces a drop. */
    const weDrop = (itemKey: string, over: Partial<Dropped> = {}) => {
        board.setItemAt(AT.x, AT.y, itemKey, over.count ?? 1);
        call('onItemDropped', { ...AT, itemKey, fromBag: true, ...over } satisfies Dropped);
    };
    /** …and before it announces a pickup. */
    const wePickUp = (over: Partial<PickedUp> = {}) => {
        const item = board.getTileStateAt(AT.x, AT.y)!.hasItem!;
        board.pickUpItem(AT.x, AT.y);
        store.addToInventory(item.itemKey, item.count);
        call('onItemPickedUp', {
            ...AT, itemKey: item.itemKey, count: item.count, ...(item.own ? { own: true as const } : {}), ...over,
        } satisfies PickedUp);
    };
    const peerSends = (intent: FloorIntent) =>
        session.onFloorIntent!({ from: PEER, seq: ++seq, sentAt: 0, intent }, PEER);
    const refusal = (at = AT) => (call('floorItemRefusal', at) as { key: string } | null)?.key ?? null;
    const reconcile = () =>
        (sync as unknown as { syncFloorItems(): void }).syncFloorItems();

    beforeEach(() => {
        vi.useFakeTimers();
        seq = 0;
        TestBed.configureTestingModule({ providers: [{ provide: PartySessionService, useClass: FakeSession }] });
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.setBagCap(8);
        sync = TestBed.inject(FloorSyncService);
        session = TestBed.inject(PartySessionService) as unknown as FakeSession;
        board = new DungeonStateManager();
        goods = new FakePartyGoods();
        restriction = new FakeAccountRestriction();
        scene = Object.assign(Object.create(DungeonScene.prototype), {
            dungeonTurnStore: store,
            dungeonState: board,
            session: Object.assign(session, { isActive: () => true }),
            floorSync: sync,
            partyGoods: goods,
            restriction,
            activeMissions: [],
            dropsInFlight: new Map(),
            attackTimeline: { outcomeDelayMs: () => 0 },
            turnEngine: {
                layHostedItem: (itemKey: string, at: { x: number; y: number }, count: number) => {
                    board.setItemAt(at.x + 1, at.y, itemKey, count);
                    return { x: at.x + 1, y: at.y };
                },
                catchThrownItem: vi.fn(),
            },
            redrawFloorItems: () => undefined,
        }) as DungeonScene;
        sync.onPeerItemDropped = (...args) => void call('landPeerDrop', ...args);
        sync.onPeerClaimedItem = at => void call('retireClaimedTile', at.x, at.y);
        sync.onItemSnatched = at => void call('removeFloorItemAt', at.x, at.y);
        sync.onFloorItemsSynced = ledger => void call('reconcileFloorItems', ledger);
        sync.onGoodsTaken = taken => void goods.record([taken]);
        session.presence = [{ ...dungeonPresence(PEER, store.floorNumber()), name: 'Bob' } as never];
        sync.startFloor(store.floorNumber());
        sync.seedExpectedPeers([SELF, PEER].map(peerId => ({ peerId, pos: AT, roomIndex: 0 })));
        expect(sync.isHosting()).toBe(true);
        session.sent = [];
    });

    afterEach(() => {
        sync.stopFloor();
        vi.useRealTimers();
    });

    /** What we put on the wire, the host's own receipts aside. */
    const sentKinds = () => session.sent.map(event => event.body.kind).filter(kind => kind !== 'intentsSeen');

    describe('what a restricted account puts down (§4.4)', () => {
        beforeEach(() => restriction.on.set(true));

        it('stays on our own floor, says why, and comes back to our bag', () => {
            weDrop('oran_berry', { count: 3 });
            expect(session.sent).toEqual([]);
            expect(lying()).toBe('oran_berry');
            expect(keys()).toEqual(['dungeon.log.mp.restricted-floor']);
            wePickUp();
            expect(session.sent).toEqual([]);
            expect(store.inventory()).toEqual([{ itemKey: 'oran_berry', count: 3 }]);
        });

        it('leaves what a beaten foe drops to the whole party', () => {
            weDrop('oran_berry', { fromBag: undefined, spawned: true });
            expect(sentKinds()).toContain('itemDropped');
            expect(keys()).toEqual([]);
        });

        it('says nothing in a floor played alone', () => {
            Object.assign(session, { isActive: () => false });
            weDrop('oran_berry');
            expect(keys()).toEqual([]);
        });
    });

    describe('an item that cannot change hands', () => {
        it('stays on our own floor: no other game hears of it, and we are told', () => {
            weDrop(WATERING_CAN_ID);
            expect(session.sent).toEqual([]);
            expect(lying()).toBe(WATERING_CAN_ID);
            expect(keys()).toEqual(['dungeon.log.mp.own-floor']);
        });

        it('comes back to our bag without a claim', () => {
            weDrop(WATERING_CAN_ID);
            wePickUp();
            expect(session.sent).toEqual([]);
            expect(store.inventory()).toEqual([{ itemKey: WATERING_CAN_ID, count: 1 }]);
            expect(goods.recorded).toEqual([]);
        });

        it('survives a snapshot of the tile we swapped it onto', () => {
            // A full-bag swap: we take the floor's berry and leave the can.
            board.setItemAt(AT.x, AT.y, 'oran_berry');
            wePickUp();
            weDrop(WATERING_CAN_ID);
            reconcile();
            expect(lying()).toBe(WATERING_CAN_ID);
        });

        it('makes way for a teammate’s drop on the same tile, which their floor shows as free', () => {
            weDrop(WATERING_CAN_ID);
            peerSends({ kind: 'dropItem', at: AT, itemKey: 'oran_berry' });
            expect(lying()).toBe('oran_berry');
            expect(board.ownItemAt(AT.x + 1, AT.y)).toEqual({ itemKey: WATERING_CAN_ID, count: 1 });
        });
    });

    describe('honest play, unchanged', () => {
        it('a full-bag swap: the stack we leave reaches the party, whole', () => {
            board.setItemAt(AT.x, AT.y, 'oran_berry');
            wePickUp();
            weDrop('gravelerock', { count: 5 });
            expect(sentKinds()).toEqual(['itemClaimed', 'itemDropped']);
            expect(session.sent.find(event => event.body.kind === 'itemDropped')!.body).toMatchObject({ itemKey: 'gravelerock', count: 5 });
            expect(goods.recorded).toEqual([]);
        });

        it('a throw that missed: the thrower and everybody else may pick it up', () => {
            weDrop('gravelerock');
            expect(sentKinds()).toEqual(['itemDropped']);
            expect(refusal()).toBeNull();
            wePickUp();
            expect(goods.recorded).toEqual([]);
        });

        it('Pay Day coins: ours go out as the floor’s own, and a teammate’s are ours to take, uncounted', () => {
            goods.left = 0;
            weDrop(POKE_MONEY_ITEM_ID, { count: 40, spawned: true, fromBag: undefined });
            expect(session.sent[0].body).toMatchObject({ kind: 'itemDropped', itemKey: POKE_MONEY_ITEM_ID, count: 40, spawned: true });
            peerSends({ kind: 'dropItem', at: { x: 7, y: 5 }, itemKey: POKE_MONEY_ITEM_ID, count: 30, spawned: true });
            expect(lying({ x: 7, y: 5 })).toBe(POKE_MONEY_ITEM_ID);
            expect(refusal({ x: 7, y: 5 })).toBeNull();
        });

        it('a teammate’s revive item brings us back past the limit: it never enters the bag', () => {
            goods.left = 0;
            const revived = vi.fn();
            sync.onRevived = revived;
            // Down on the shared floor (the host's own HP check is not the subject).
            const shared = sync as unknown as { state: FloorSimState };
            shared.state = { ...shared.state, downed: [SELF] };
            peerSends({ kind: 'reviveTeammate', targetPeerId: SELF });
            expect(revived).toHaveBeenCalledWith(PEER);
            expect(goods.recorded).toEqual([]);
        });
    });

    describe('the daily limit', () => {
        it('counts what a teammate dropped and we picked up', () => {
            peerSends({ kind: 'dropItem', at: AT, itemKey: 'oran_berry', count: 3 });
            expect(refusal()).toBeNull();
            wePickUp();
            expect(goods.recorded).toEqual([{ how: 'floor', item: 'oran_berry', count: 3, from: 'Bob' }]);
            expect(goods.left).toBe(itemsPerDay - 3);
        });

        it('leaves a whole stack on the floor when it is more than we have room for, and says which', () => {
            peerSends({ kind: 'dropItem', at: AT, itemKey: 'gravelerock', count: 5 });
            goods.left = 4;
            expect(refusal()).toBe('dungeon.log.mp.goods-limit-room');
            goods.left = 0;
            expect(refusal()).toBe('dungeon.log.mp.goods-limit');
            goods.left = 5;
            expect(refusal()).toBeNull();
        });

        it('never holds back what the floor itself had, or our own drop', () => {
            goods.left = 0;
            board.setItemAt(AT.x, AT.y, 'oran_berry');
            expect(refusal()).toBeNull();
            weDrop('apple_red');
            expect(refusal()).toBeNull();
        });
    });
});
