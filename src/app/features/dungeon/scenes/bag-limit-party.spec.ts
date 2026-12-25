import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { FakePartyGoods } from '../../../../testing/fake-party-goods';
import { dungeonPresence, FakeNet } from '../../../../testing/floor-sync-net.harness';
import { bagLimitFor } from '../../../shared/config/bag-limits.config';
import { AppEvents, EventBus } from '../../../shared/events';
import type { EventMap } from '../../../shared/events/event-types';
import type { GridPosition } from '../../../shared/types/grid';
import { floorItemAt, floorStateHash, type FloorSimState } from '../../multiplayer/lib/floor-state';
import { parseFloorEvent, parseFloorIntent, parseFloorSnapshot } from '../../multiplayer/lib/parse';
import type { FloorEvent } from '../../multiplayer/lib/protocol';
import { DungeonStateManager } from '../lib/dungeon-state';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { DungeonScene } from './dungeon.scene';

/**
 * Bag limits between players on one floor (doc 104 §7, "In co-op"). Each
 * player here is a real run store, floor and tile handler over a real
 * `FloorSyncService`, on one fake wire, with the scene's own listener bodies.
 *
 * The rule every test comes back to: the copies in the bags and on the tile
 * add up to what the pile held, on every screen.
 */
const HOST = 'aaa-host';
const PEER = 'bbb-peer';
const OTHER = 'ccc-other';
const AT: GridPosition = { x: 6, y: 5 };
const SEED = 'reviver_seed';
const LIMIT = bagLimitFor(SEED)!;
const ROCK = 'gravelerock';
const ROCKS = bagLimitFor(ROCK)!;

type Picked = EventMap[typeof AppEvents.ITEM_PICKED_UP];

function party(ids: readonly string[] = [HOST, PEER, OTHER]) {
    vi.useFakeTimers();
    const net = new FakeNet();
    const players = ids.map(id => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.setBagCap(16);
        const { session, sync } = net.client(id);
        session.presence = ids.filter(other => other !== id)
            .map(other => ({ ...dungeonPresence(other, 1), name: other }));
        const board = new DungeonStateManager();
        const goods = new FakePartyGoods();
        const leader = {
            id: 'player', speciesName: 'Gastly', position: { ...AT }, direction: 'down' as const,
            stats: createEntityStats('Gastly', 10), moves: ['Lick'], isPlayer: true, isAlly: false, statuses: [],
        };
        const walls = new Set<string>();
        const tileAt = (x: number, y: number) => ({ type: walls.has(`${x},${y}`) ? 0 : 2, roomIndex: 0 });
        const engine = new TurnEngine(store, new EntityGrid(), { getTileAt: tileAt } as never, leader as never, board);
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            dungeonTurnStore: store,
            dungeonState: board,
            dungeonRenderer: { getDataManager: () => ({ getTileAt: tileAt }) },
            session: Object.assign(session, { isActive: () => true }),
            floorSync: sync,
            partyGoods: goods,
            activeMissions: [],
            dropsInFlight: new Map(),
            attackTimeline: { outcomeDelayMs: () => 0 },
            turnEngine: engine,
            redrawFloorItems: () => undefined,
        });
        const call = (method: string, ...args: unknown[]) =>
            (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[method].apply(scene, args);
        engine.floorItemRefusal = at => call('floorItemRefusal', at) as ReturnType<NonNullable<TurnEngine['floorItemRefusal']>>;
        // `startMultiplayerFloor`'s wiring, for the callbacks a claim reaches.
        sync.onPeerItemDropped = (...args) => void call('landPeerDrop', ...args);
        sync.onPeerClaimedItem = at => void call('retireClaimedTile', at.x, at.y);
        sync.onItemSnatched = at => void call('removeFloorItemAt', at.x, at.y);
        sync.onFloorItemsSynced = ledger => void call('reconcileFloorItems', ledger);
        sync.onClaimOutOfReach = (...args) => void call('undoPickup', ...args);
        sync.onGoodsTaken = taken => void goods.record([taken]);
        sync.onClaimRejected = (at, itemKey, count) => {
            store.removeFromInventory(itemKey, count);
            store.addMessage('dungeon.log.party.lost-item-race');
            call('retireClaimedTile', at.x, at.y);
        };
        const lying = (at = AT) => {
            const item = board.getTileStateAt(at.x, at.y)?.hasItem;
            return item && !item.pickedUp ? item.count : 0;
        };
        /** Our leader steps onto the tile. The event bus is one for every player here, so only this one listens. */
        const step = (at = AT) => {
            const heard = (event: Picked) => void call('onItemPickedUp', event);
            EventBus.on(AppEvents.ITEM_PICKED_UP, heard);
            const { tileHandler } = engine as unknown as { tileHandler: { checkTile(...a: unknown[]): { type: string } } };
            const { type } = tileHandler.checkTile(leader, at, engine);
            EventBus.off(AppEvents.ITEM_PICKED_UP, heard);
            return type;
        };
        const state = () => (sync as unknown as { state: FloorSimState }).state;
        return {
            id, store, session, sync, board, goods, walls, scene, call, lying, step, state,
            bag: (key = SEED) => store.looseCount(key),
            keys: () => store.messages().map(line => line.key),
            buried: () => board.getBuriedItemAt(AT.x, AT.y)?.count ?? 0,
        };
    });
    for (const { sync } of players) {
        sync.startFloor(1);
        sync.seedExpectedPeers(ids.map(peerId => ({ peerId, pos: { ...AT }, roomIndex: 0 })));
    }
    net.flush();
    /** The floor made this pile, so every screen starts with it and the ledger has no entry. */
    const seeded = (key: string, count: number) => {
        for (const player of players) player.board.setItemAt(AT.x, AT.y, key, count);
    };
    /** `who` puts `count` down out of their own bag. */
    const drops = (who: (typeof players)[number], key: string, count: number) => {
        who.board.setItemAt(AT.x, AT.y, key, count);
        who.call('onItemDropped', { ...AT, itemKey: key, count, fromBag: true });
        net.flush();
    };
    const all = <T>(read: (player: (typeof players)[number]) => T): T[] => players.map(read);
    const stop = () => {
        for (const { sync } of players) sync.stopFloor();
        vi.useRealTimers();
    };
    return { net, players, seeded, drops, all, stop };
}

describe('bag limits in a party', () => {
    useBagLimits(true);
    let room: ReturnType<typeof party>;
    afterEach(() => room.stop());

    const claims = (player: { session: { intentsSent: { intent: { kind: string } }[]; sent: FloorEvent[] } }) => [
        ...player.session.intentsSent.filter(({ intent }) => intent.kind === 'claimItem'),
        ...player.session.sent.filter(({ body }) => body.kind.startsWith('itemClaim')),
    ];

    it.each([['the host', 0], ['a guest', 1]])('%s takes what fits, and everybody sees what is left', (_, taker) => {
        room = party();
        room.seeded(ROCK, 5);
        const me = room.players[taker];
        me.store.addToInventory(ROCK, ROCKS - 2);
        expect(me.step()).toBe('item');
        // At once on our own floor, and on every other once the host has ruled.
        expect([me.lying(), me.bag(ROCK)]).toEqual([3, ROCKS]);
        room.net.flush();
        expect(room.all(p => p.lying())).toEqual([3, 3, 3]);
        expect(room.all(p => floorItemAt(p.state(), AT))).toEqual(
            Array(3).fill(expect.objectContaining({ itemKey: ROCK, count: 3, leftBy: me.id, spawned: true })),
        );
        expect(new Set(room.all(p => floorStateHash(p.state()))).size).toBe(1);

        // A teammate takes the rest, once.
        const mate = room.players[2];
        expect(mate.step()).toBe('item');
        room.net.flush();
        expect(room.all(p => p.lying())).toEqual([0, 0, 0]);
        expect([me.bag(ROCK), mate.bag(ROCK)]).toEqual([ROCKS, 3]);
        // It was the floor's own, so it is on nobody's daily limit.
        expect(room.all(p => p.goods.recorded)).toEqual([[], [], []]);
    });

    it('a player at the limit sends no claim, and a teammate can take the item', () => {
        room = party();
        room.seeded(SEED, 1);
        const [, me, mate] = room.players;
        me.store.addToInventory(SEED, LIMIT);
        expect(me.step()).toBe('none');
        room.net.flush();
        expect(claims(me)).toEqual([]);
        expect(me.keys().at(-1)).toBe('dungeon.log.bag.at-limit');
        expect(room.all(p => p.lying())).toEqual([1, 1, 1]);
        mate.step();
        room.net.flush();
        expect(mate.bag()).toBe(1);
        expect(room.all(p => p.lying())).toEqual([0, 0, 0]);
    });

    it.each([
        ['the guest’s part first', 1, 2],
        ['the other guest’s part first', 2, 1],
    ])('two players take part of one pile in the same moment: %s', (_, first, second) => {
        room = party();
        room.drops(room.players[0], SEED, 8);
        const [a, b] = [room.players[first], room.players[second]];
        a.store.addToInventory(SEED, LIMIT - 3);
        b.store.addToInventory(SEED, LIMIT - 2);
        a.step();
        b.step();
        room.net.flush();
        // The first claim stands; the second is taken back, and the rest lies there for them.
        expect([a.bag(), b.bag()]).toEqual([LIMIT, LIMIT - 2]);
        expect(room.all(p => p.lying())).toEqual([5, 5, 5]);
        expect(b.keys()).toContain('dungeon.log.party.lost-item-race');
        b.step();
        room.net.flush();
        expect(b.bag()).toBe(LIMIT);
        expect(room.all(p => p.lying())).toEqual([3, 3, 3]);
    });

    it('a teammate with room who claims the whole pile behind a partial take gets nothing twice', () => {
        room = party();
        room.drops(room.players[0], SEED, 8);
        const [, a, b] = room.players;
        a.store.addToInventory(SEED, LIMIT - 3);
        a.step();
        b.step();
        expect([a.bag(), b.bag()]).toEqual([LIMIT, 8]);
        room.net.flush();
        expect([a.bag(), b.bag()]).toEqual([LIMIT, 0]);
        expect(room.all(p => p.lying())).toEqual([5, 5, 5]);
    });

    it('a partial take that comes second to a whole one gives back only its part', () => {
        room = party();
        room.drops(room.players[0], SEED, 8);
        const [, a, b] = room.players;
        a.store.addToInventory(SEED, LIMIT - 3);
        b.step();
        a.step();
        room.net.flush();
        expect([a.bag(), b.bag()]).toEqual([LIMIT - 3, 8]);
        expect(room.all(p => p.lying())).toEqual([0, 0, 0]);
    });

    it('the rest waits for the host’s answer before we may take more of it', () => {
        room = party();
        room.drops(room.players[0], SEED, 8);
        const [, me] = room.players;
        me.store.addToInventory(SEED, LIMIT - 3);
        me.step();
        me.store.removeFromInventory(SEED, 4);
        expect(me.step()).toBe('none');
        expect(me.keys().at(-1)).toBe('dungeon.log.mp.rest-pending');
        room.net.flush();
        expect(me.step()).toBe('item');
        room.net.flush();
        expect(me.bag()).toBe(LIMIT);
        expect(room.all(p => p.lying())).toEqual([1, 1, 1]);
    });

    it('a take from too far away puts its part back on the pile', () => {
        room = party();
        room.drops(room.players[0], SEED, 8);
        const [host, me] = room.players;
        me.store.addToInventory(SEED, LIMIT - 3);
        for (const p of room.players) p.state().peers[PEER].pos = { x: 60, y: 60 };
        me.step();
        expect(me.lying()).toBe(5);
        room.net.flush();
        expect(me.bag()).toBe(LIMIT - 3);
        expect(room.all(p => p.lying())).toEqual([8, 8, 8]);
        expect(floorItemAt(host.state(), AT)?.by).toBeUndefined();
    });

    it('counts only what was taken of a teammate’s goods, and the rest is still theirs', () => {
        room = party();
        const [host, a, b] = room.players;
        room.drops(host, SEED, 8);
        a.store.addToInventory(SEED, LIMIT - 3);
        a.step();
        room.net.flush();
        expect(a.goods.recorded).toMatchObject([{ item: SEED, count: 3, from: HOST }]);
        expect(floorItemAt(b.state(), AT)).toMatchObject({ count: 5, from: HOST });
        b.step();
        room.net.flush();
        expect(b.goods.recorded).toMatchObject([{ item: SEED, count: 5, from: HOST }]);
    });

    it('part of a pile buried in a wall leaves the rest in the rock on every screen', () => {
        room = party();
        for (const p of room.players) {
            p.walls.add(`${AT.x},${AT.y}`);
            p.board.restoreBuriedItem(AT.x, AT.y, { itemKey: ROCK, count: 5 });
        }
        const [, me] = room.players;
        me.store.addToInventory(ROCK, ROCKS - 2);
        me.step();
        room.net.flush();
        expect(room.all(p => [p.buried(), p.lying()])).toEqual([[3, 0], [3, 0], [3, 0]]);
    });

    describe('a snapshot', () => {
        const reconcile = (player: ReturnType<typeof party>['players'][number], snapshot: FloorSimState) => {
            Object.assign(player.sync, { state: parseFloorSnapshot(JSON.parse(JSON.stringify(snapshot)))! });
            (player.sync as unknown as { syncFloorItems(): void }).syncFloorItems();
        };

        it('gives a mid-floor joiner the rest, not the pile the floor was built with', () => {
            room = party();
            room.seeded(ROCK, 5);
            const [host, me, joiner] = room.players;
            me.store.addToInventory(ROCK, ROCKS - 2);
            me.step();
            room.net.flush();
            joiner.board.setItemAt(AT.x, AT.y, ROCK, 5);
            reconcile(joiner, host.state());
            expect(joiner.lying()).toBe(3);
        });

        it('settles a partial take whose verdict it replaced, for the taker and for who lost to it', () => {
            room = party();
            room.drops(room.players[0], SEED, 8);
            const [host, a, b] = room.players;
            a.store.addToInventory(SEED, LIMIT - 3);
            b.store.addToInventory(SEED, LIMIT - 2);
            a.step();
            b.step();
            // The host hears both; its verdicts are lost on the way back.
            const deaf = [a, b].map(p => [p, p.session.onFloorEvent] as const);
            for (const [p] of deaf) p.session.onFloorEvent = undefined;
            room.net.flush();
            for (const p of [a, b]) {
                const inner = p.sync as unknown as { intentOutbox: { entries: unknown[] } };
                inner.intentOutbox = { ...inner.intentOutbox, entries: [] };
                reconcile(p, host.state());
            }
            expect([a.bag(), b.bag()]).toEqual([LIMIT, LIMIT - 2]);
            expect([a.lying(), b.lying()]).toEqual([5, 5]);
            expect(a.sync.leftoverPending(AT)).toBe(false);
            expect(a.goods.recorded).toMatchObject([{ count: 3 }]);
        });
    });

    describe('a build from before partial takes', () => {
        /** What such a build's `parse.ts` keeps of a message: it has never heard of these fields. */
        const older = <T>(message: T): T => JSON.parse(JSON.stringify(message, (key, value: unknown) =>
            key === 'left' || key === 'leftBy' || key === 'seen' ? undefined : value)) as T;

        it('as a guest still sees the rest, and agrees with the floor', () => {
            room = party();
            room.drops(room.players[0], SEED, 8);
            const [host, me, old] = room.players;
            const hear = old.session.onFloorEvent!;
            old.session.onFloorEvent = (event, from) => hear(older(event), from);
            me.store.addToInventory(SEED, LIMIT - 3);
            me.step();
            room.net.flush();
            expect(room.all(p => p.lying())).toEqual([5, 5, 5]);
            expect(floorStateHash(old.state())).toBe(floorStateHash(host.state()));
        });

        it('as the host gives us the whole tile, and we lay the rest down again', () => {
            room = party();
            room.drops(room.players[0], SEED, 8);
            const [old, me] = room.players;
            const hear = old.session.onFloorIntent!;
            old.session.onFloorIntent = (envelope, from) => hear(older(envelope), from);
            me.store.addToInventory(SEED, LIMIT - 3);
            me.step();
            room.net.flush();
            expect(me.bag()).toBe(LIMIT);
            expect(room.all(p => p.lying())).toEqual([5, 5, 5]);
        });
    });

    it("a job's item is wanted until it is found, and a party plan's own copy is not any copy", () => {
        room = party([HOST]);
        const [me] = room.players;
        const entry = (over: object = {}) => ({
            doc: { id: 'job', status: 'accepted', progress: {}, acceptedAt: '2026-12-01T00:00:00Z' },
            mission: { id: 'job', type: 'find-item', target: SEED },
            ...over,
        });
        const wanted = (...missions: object[]) => {
            me.scene.activeMissions = missions;
            return me.call('jobForPickup', SEED) !== null;
        };
        expect(wanted(entry())).toBe(true);
        expect(wanted()).toBe(false);
        expect(wanted(entry({ doc: { ...entry().doc, progress: { found: true } } }))).toBe(false);
        expect(wanted(entry({ ownerPeerIds: [PEER] }))).toBe(false);
    });

    it('refuses a claim that leaves more than the pile could, and nobody loses the item', () => {
        room = party();
        const [host, me] = room.players;
        room.drops(host, SEED, 2);
        me.sync.claimItem(AT, SEED, 1, undefined, { kept: true, left: 90 });
        room.net.flush();
        expect(room.all(p => floorItemAt(p.state(), AT))).toEqual(
            Array(3).fill(expect.objectContaining({ count: 2, from: HOST })),
        );
        // The floor makes no pile of seeds, so nothing can be left of one.
        const bare = { x: 7, y: 5 };
        me.sync.claimItem(bare, SEED, 1, undefined, { kept: true, left: 1 });
        room.net.flush();
        expect(floorItemAt(host.state(), bare)).toBeUndefined();
    });

    it('the wire keeps the new fields, and refuses nonsense in them', () => {
        room = party([HOST]);
        const claim = { kind: 'claimItem', at: AT, itemKey: SEED, left: 5, seen: 'i1:4' };
        expect(parseFloorIntent(claim)).toMatchObject(claim);
        expect(parseFloorIntent({ ...claim, left: 0 })).toBeNull();
        expect(parseFloorIntent({ ...claim, left: 99 })).toBeNull();
        const event = (body: object) => parseFloorEvent({ seq: 1, floor: 1, body });
        const claimed = { kind: 'itemClaimed', peerId: PEER, at: AT, itemKey: SEED, instanceId: 'i1:4', left: 5 };
        expect(event(claimed)?.body).toMatchObject(claimed);
        const rest = { kind: 'itemDropped', byPeerId: HOST, at: AT, itemKey: SEED, count: 5, instanceId: 'i1:5', leftBy: PEER };
        expect(event(rest)?.body).toMatchObject(rest);
        expect(event({ ...rest, leftBy: 7 })).toBeNull();
    });
});

describe('with bag limits off', () => {
    useBagLimits(false);

    it('a claim is the message it always was', () => {
        const room = party();
        room.seeded(SEED, 1);
        room.players[1].step();
        const { intent } = room.players[1].session.intentsSent.find(sent => sent.intent.kind === 'claimItem')!;
        expect(Object.entries(intent).filter(([, value]) => value !== undefined).map(([key]) => key).sort())
            .toEqual(['at', 'itemKey', 'kind']);
        room.stop();
    });
});
