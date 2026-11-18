import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';

/**
 * Co-op revive, scene half (doc 10 §5, owner report 2026-09-21).
 *
 * The three ways to spend a Reviver Seed on a teammate all end up in the
 * scene, and so does the notice that tells the party there is a body at all —
 * `onPeerFainted` used to have no subscriber anywhere, which is how the owner
 * died out of their friend's sight and was never asked to help.
 *
 * Private methods are driven through `DungeonScene.prototype[...].call` over a
 * hand-built stand-in, the same technique as `shop-resume.spec.ts`: a real
 * DungeonScene needs a Phaser game, and what is under test here is bookkeeping
 * (log lines, the banner, the marker list, the refund ledger) rather than
 * anything drawn.
 */
describe('co-op revive — the teammate-down notice', () => {
    const SELF = 'aaa-self';
    const FRIEND = 'bbb-friend';

    let store: InstanceType<typeof DungeonTurnStore>;

    /** Peers as presence reports them, plus what the HOST has ordered down. */
    function makeScene(options: {
        downed?: string[];
        peers?: { peerId: string; name: string; hp: number; maxHp: number; x: number; y: number }[];
        sparring?: boolean;
        active?: boolean;
    } = {}) {
        const peers = options.peers ?? [
            { peerId: FRIEND, name: 'Vulpix', hp: 0, maxHp: 40, x: 8, y: 5 },
        ];
        const downed = new Set(options.downed ?? []);
        const revives: string[] = [];
        // Built ON the prototype: the methods under test call each OTHER
        // (the notice publishes the markers; a refusal goes through the one
        // place that puts a seed back), so a bare object would only ever see
        // the single method the spec applied.
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            dungeonTurnStore: store,
            session: {
                selfId: SELF,
                isActive: () => options.active !== false,
                peers: () => peers,
                peersOnFloor: () => peers,
            },
            floorSync: {
                isSyncing: () => true,
                isDownedShared: (peerId: string) => downed.has(peerId),
                isSelfDowned: () => downed.has(SELF),
                match: () => (options.sparring ? { seats: [SELF, FRIEND] } : null),
                reviveTeammate: (peerId: string) => revives.push(peerId) > 0,
            },
            revivesSent: new Set<string>(),
            fallenHinted: new Set<string>(),
            pendingRevives: new Map<string, string>(),
        }) as DungeonScene;
        return { scene, revives, downed };
    }

    const call = <K extends keyof DungeonScene | string>(
        scene: DungeonScene,
        method: K,
        ...args: unknown[]
    ) =>
        (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[
            method as string
        ].apply(scene, args);

    beforeEach(() => {
        TestBed.configureTestingModule({});
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
    });

    it('logs, banners and marks the body when the host orders a faint', () => {
        const { scene } = makeScene({ downed: [FRIEND] });
        call(scene, 'announceTeammateDown', FRIEND);

        expect(store.messages().map(m => m.key)).toEqual(['dungeon.log.party.peer-down']);
        expect(store.messages()[0].params).toMatchObject({ name: 'Vulpix' });
        expect(store.floorBanner()).toMatchObject({
            key: 'story.party.peer-down-banner',
            params: { name: 'Vulpix' },
        });
        // The marker goes on the tile the body is lying on, for the minimap
        // and the bag's picker both
        expect(store.downedTeammates()).toEqual([
            { peerId: FRIEND, name: 'Vulpix', x: 8, y: 5 },
        ]);
    });

    it('says nothing about our own KO, or about an arena knockout', () => {
        const { scene } = makeScene({ downed: [SELF, FRIEND] });
        call(scene, 'announceTeammateDown', SELF);
        expect(store.messages()).toEqual([]);

        const spar = makeScene({ downed: [FRIEND], sparring: true });
        call(spar.scene, 'announceTeammateDown', FRIEND);
        expect(store.messages()).toEqual([]);
        expect(store.floorBanner()).toBeNull();
    });

    it('marks only the bodies the HOST has down, and clears them when they stand up', () => {
        const { scene, downed } = makeScene({
            peers: [
                { peerId: FRIEND, name: 'Vulpix', hp: 0, maxHp: 40, x: 8, y: 5 },
                { peerId: 'ccc-third', name: 'Pikachu', hp: 12, maxHp: 30, x: 3, y: 3 },
            ],
        });
        // Presence can show hp<=0 a beat before the host orders it — a marker
        // there would promise a revive the host would refuse
        call(scene, 'publishDownedTeammates');
        expect(store.downedTeammates()).toEqual([]);

        downed.add(FRIEND);
        call(scene, 'publishDownedTeammates');
        expect(store.downedTeammates().map(p => p.peerId)).toEqual([FRIEND]);

        downed.delete(FRIEND);
        call(scene, 'publishDownedTeammates');
        expect(store.downedTeammates()).toEqual([]);
    });

    it('publishes nothing at all in a solo run', () => {
        const { scene } = makeScene({ downed: [FRIEND], active: false });
        call(scene, 'publishDownedTeammates');
        expect(store.downedTeammates()).toEqual([]);
    });
});

describe('co-op revive — spending and refunding the seed', () => {
    const SELF = 'aaa-self';
    const FRIEND = 'bbb-friend';

    let store: InstanceType<typeof DungeonTurnStore>;

    function makeScene(downedIds: string[] = [FRIEND]) {
        const downed = new Set(downedIds);
        const revives: string[] = [];
        // Built ON the prototype: the methods under test call each OTHER
        // (the notice publishes the markers; a refusal goes through the one
        // place that puts a seed back), so a bare object would only ever see
        // the single method the spec applied.
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            dungeonTurnStore: store,
            session: {
                selfId: SELF,
                isActive: () => true,
                peers: () => [{ peerId: FRIEND, name: 'Vulpix' }],
                peersOnFloor: () => [
                    { peerId: FRIEND, name: 'Vulpix', hp: 0, maxHp: 40, x: 8, y: 5 },
                ],
            },
            floorSync: {
                isSyncing: () => true,
                isDownedShared: (peerId: string) => downed.has(peerId),
                isSelfDowned: () => downed.has(SELF),
                match: () => null,
                reviveTeammate: (peerId: string) => revives.push(peerId) > 0,
            },
            revivesSent: new Set<string>(),
            fallenHinted: new Set<string>(),
            pendingRevives: new Map<string, string>(),
        }) as DungeonScene;
        return { scene, revives, downed };
    }

    const call = (scene: DungeonScene, method: string, ...args: unknown[]) =>
        (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[
            method
        ].apply(scene, args);

    const ledger = (scene: DungeonScene) =>
        (scene as unknown as { pendingRevives: Map<string, string> }).pendingRevives;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.setBagCap(8);
    });

    it('remembers the seed it spent until the host answers', () => {
        const { scene, revives } = makeScene();
        call(scene, 'sendTeammateRevive', FRIEND, 'reviver_seed');

        expect(revives).toEqual([FRIEND]);
        expect(ledger(scene).get(FRIEND)).toBe('reviver_seed');
    });

    it('refunds the seed when the host refuses, and says so', () => {
        const { scene } = makeScene();
        call(scene, 'sendTeammateRevive', FRIEND, 'reviver_seed');
        call(scene, 'refundRevive', FRIEND);

        expect(store.inventory()).toEqual([{ itemKey: 'reviver_seed', count: 1 }]);
        expect(store.messages().map(m => m.key)).toEqual(['dungeon.log.party.revive-refunded']);
        expect(store.messages()[0].params).toMatchObject({
            item: 'Reviver Seed',
            name: 'Vulpix',
        });
        // The ledger is closed: a repeated refusal must not mint a second seed
        call(scene, 'refundRevive', FRIEND);
        expect(store.inventory()).toEqual([{ itemKey: 'reviver_seed', count: 1 }]);
    });

    it('never refunds a revive that worked', () => {
        const { scene } = makeScene();
        call(scene, 'sendTeammateRevive', FRIEND, 'max_reviver_seed');
        // What `onPeerRevived` does for OUR revive
        ledger(scene).delete(FRIEND);
        call(scene, 'refundRevive', FRIEND);
        expect(store.inventory()).toEqual([]);
        expect(store.messages()).toEqual([]);
    });

    it('says the bag was too full instead of dropping the seed into nothing', () => {
        store.setBagCap(1);
        store.addToInventory('apple', 1);
        const { scene } = makeScene();
        call(scene, 'sendTeammateRevive', FRIEND, 'reviver_seed');
        call(scene, 'refundRevive', FRIEND);

        expect(store.inventory()).toEqual([{ itemKey: 'apple', count: 1 }]);
        expect(store.messages().map(m => m.key)).toEqual([
            'dungeon.log.party.revive-refund-full',
        ]);
    });

    it('still revives by stepping onto the tile, and records that spend too', () => {
        store.setBagCap(8);
        store.addToInventory('reviver_seed', 1);
        const { scene, revives } = makeScene();

        call(scene, 'tryReviveFallenTeammate', { x: 8, y: 5 });

        expect(revives).toEqual([FRIEND]);
        expect(store.inventory()).toEqual([]);
        expect(ledger(scene).get(FRIEND)).toBe('reviver_seed');
        expect(store.messages().map(m => m.key)).toEqual([
            'dungeon.log.party.peer-revive-sent',
        ]);
    });

    it('hints instead of spending when we have no seed, and only once', () => {
        const { scene, revives } = makeScene();
        call(scene, 'tryReviveFallenTeammate', { x: 8, y: 5 });
        call(scene, 'tryReviveFallenTeammate', { x: 8, y: 5 });

        expect(revives).toEqual([]);
        expect(store.messages().map(m => m.key)).toEqual(['dungeon.log.party.peer-fallen']);
    });

    it('spends nothing until the host agrees they are down', () => {
        store.addToInventory('reviver_seed', 1);
        const { scene, revives } = makeScene([]); // presence says down, host has not ordered it

        call(scene, 'tryReviveFallenTeammate', { x: 8, y: 5 });

        expect(revives).toEqual([]);
        expect(store.inventory()).toEqual([{ itemKey: 'reviver_seed', count: 1 }]);
    });
    // ─── never silently lost (doc 55 §4.6) ───

    it('a revive that could not even be queued puts the seed back at once', () => {
        const { scene } = makeScene();
        (scene as unknown as { floorSync: { reviveTeammate: () => boolean } }).floorSync.reviveTeammate = () => false;
        call(scene, 'sendTeammateRevive', FRIEND, 'reviver_seed');

        expect(store.inventory()).toEqual([{ itemKey: 'reviver_seed', count: 1 }]);
        expect(ledger(scene).size).toBe(0);
        expect(store.messages().map(m => m.key)).toEqual(['story.party.log.revive-unanswered']);
        expect(store.messages()[0].params).toMatchObject({ item: 'Reviver Seed', name: 'Vulpix' });
    });

    it('a floor change with the revive unanswered refunds it, and says why', () => {
        const { scene } = makeScene();
        call(scene, 'sendTeammateRevive', FRIEND, 'max_reviver_seed');
        call(scene, 'refundUnansweredRevives');

        expect(store.inventory()).toEqual([{ itemKey: 'max_reviver_seed', count: 1 }]);
        expect(ledger(scene).size).toBe(0);
        expect(store.messages().map(m => m.key)).toEqual(['story.party.log.revive-unanswered']);
        // Nothing left to refund twice.
        call(scene, 'refundUnansweredRevives');
        expect(store.inventory()).toEqual([{ itemKey: 'max_reviver_seed', count: 1 }]);
    });

    it('a floor change after the revive worked refunds nothing', () => {
        const { scene } = makeScene();
        call(scene, 'sendTeammateRevive', FRIEND, 'reviver_seed');
        ledger(scene).delete(FRIEND); // what `onPeerRevived` does for OUR revive
        call(scene, 'refundUnansweredRevives');

        expect(store.inventory()).toEqual([]);
        expect(store.messages()).toEqual([]);
    });

    it('an unanswered refund into a full bag says the seed could not come back', () => {
        store.setBagCap(1);
        store.addToInventory('apple', 1);
        const { scene } = makeScene();
        call(scene, 'sendTeammateRevive', FRIEND, 'reviver_seed');
        call(scene, 'refundRevive', FRIEND, 'unanswered');

        expect(store.inventory()).toEqual([{ itemKey: 'apple', count: 1 }]);
        expect(store.messages().map(m => m.key)).toEqual(['story.party.log.revive-unanswered-full']);
    });
});
