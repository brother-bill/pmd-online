import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { RUN_NOTES } from '../../../core/services/play-numbers/run-notes';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';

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
        peers?: { peerId: string; name: string; hp: number; maxHp: number; x: number; y: number; dungeonId?: string }[];
        sparring?: boolean;
        /** In a match: our own side, and who is out of it. */
        side?: string[];
        out?: string[];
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
                match: () => (options.sparring ? { seats: peers.map(peer => peer.peerId) } : null),
                isTeammate: (peerId: string) => options.side?.includes(peerId) ?? false,
                isEliminated: (peerId: string) => options.out?.includes(peerId) ?? false,
                reviveTeammate: (peerId: string) => revives.push(peerId) > 0,
            },
            run: { describeForParty: () => ({ dungeonId: 'tiny-woods' }), dungeon: () => undefined },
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
        call(scene, 'publishTeammates');
        expect(store.downedTeammates()).toEqual([]);

        downed.add(FRIEND);
        call(scene, 'publishTeammates');
        expect(store.downedTeammates().map(p => p.peerId)).toEqual([FRIEND]);

        downed.delete(FRIEND);
        call(scene, 'publishTeammates');
        expect(store.downedTeammates()).toEqual([]);
    });

    it('publishes nothing at all in a solo run', () => {
        const { scene } = makeScene({ downed: [FRIEND], active: false });
        call(scene, 'publishTeammates');
        expect(store.downedTeammates()).toEqual([]);
        expect(store.standingTeammates()).toEqual([]);
    });

    const body = (peerId: string, x: number, more: object = {}) =>
        ({ peerId, name: peerId, hp: 20, maxHp: 40, x, y: 5, ...more });
    const standing = () => store.standingTeammates().map(mate => mate.peerId);

    it('a teammate is standing or down, one or the other, as the host has it', () => {
        const { scene, downed } = makeScene({ peers: [body(FRIEND, 8), body('ccc-third', 3)] });
        call(scene, 'publishTeammates');
        expect(store.standingTeammates()).toEqual([
            { peerId: FRIEND, x: 8, y: 5 },
            { peerId: 'ccc-third', x: 3, y: 5 },
        ]);
        downed.add(FRIEND);
        call(scene, 'announceTeammateDown', FRIEND);
        expect(standing()).toEqual(['ccc-third']);
        expect(store.downedTeammates().map(mate => mate.peerId)).toEqual([FRIEND]);
    });

    it('leaves the list alone while nobody moves, so the map is not redrawn every tick', () => {
        const { scene } = makeScene({ peers: [body(FRIEND, 8)] });
        call(scene, 'publishTeammates');
        const before = store.standingTeammates();
        call(scene, 'publishTeammates');
        expect(store.standingTeammates()).toBe(before);
    });

    it('skips a teammate on the same floor number of another dungeon', () => {
        const { scene } = makeScene({
            peers: [
                body(FRIEND, 8, { dungeonId: 'thunderwave-cave' }),
                body('ccc-third', 3, { dungeonId: 'tiny-woods' }),
                body('ddd-older-build', 4),
            ],
        });
        call(scene, 'publishTeammates');
        expect(standing()).toEqual(['ccc-third', 'ddd-older-build']);
    });

    it('in a match, marks our own side still fighting and never an opponent', () => {
        const { scene } = makeScene({
            sparring: true,
            peers: [body(FRIEND, 8), body('ccc-foe', 3), body('ddd-mate-out', 4)],
            side: [FRIEND, 'ddd-mate-out'],
            out: ['ddd-mate-out'],
        });
        call(scene, 'publishTeammates');
        expect(standing()).toEqual([FRIEND]);
    });

    it('a new floor starts with nobody marked', () => {
        const { scene } = makeScene({ peers: [body(FRIEND, 8)] });
        call(scene, 'publishTeammates');
        store.resetForNewFloor();
        expect(standing()).toEqual([]);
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

    it('counts the seed as used, and takes that back when the host refuses', () => {
        const counted: string[] = [];
        const notes = TestBed.inject(RUN_NOTES);
        vi.spyOn(notes, 'itemUsed').mockImplementation(item => void counted.push(`used ${item}`));
        vi.spyOn(notes, 'itemReturned').mockImplementation(item => void counted.push(`back ${item}`));
        store.addToInventory('reviver_seed');
        const { scene, revives } = makeScene();
        call(scene, 'tryReviveFallenTeammate', { x: 8, y: 5 });
        expect(revives).toEqual([FRIEND]);
        expect(counted).toEqual(['used reviver_seed']);
        call(scene, 'refundRevive', FRIEND);
        expect(counted).toEqual(['used reviver_seed', 'back reviver_seed']);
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

    describe('bag limits off, when a full bag takes nothing back', () => {
        useBagLimits(false);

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

    describe('bag limits off, when a full bag takes nothing back', () => {
        useBagLimits(false);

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
});

/**
 * The fallen side's Belly (#5509, Explorers of Sky parity: a Reviver Seed
 * revive sets `belly = max_belly`, pret/pmd-sky `src/overlay_29_02308FBC.c`).
 * A teammate's seed is a seed revive, so it fills the Belly: a player who
 * starved is not starved again on their next turn. Waking on a new floor
 * spends no seed and leaves the Belly as it was. The HP amounts (half, and
 * 1) are unchanged.
 *
 * A real `TurnEngine` over the real store, under a scene stand-in that has
 * only what the two revive paths read.
 */
describe('co-op revive — the Belly on the fallen side', () => {
    const SELF = 'aaa-self';
    const FRIEND = 'bbb-friend';

    let store: InstanceType<typeof DungeonTurnStore>;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
    });

    function makeScene() {
        const stats = createEntityStats('Pikachu', 10);
        stats.hp = 0;
        const playerAdapter = {
            id: 'player',
            speciesName: 'Pikachu',
            pokemonId: '0025',
            position: { x: 1, y: 1 },
            direction: 'down' as const,
            stats,
            moves: ['Tackle'],
            isPlayer: true,
            isAlly: false,
            statuses: [],
            lockInput: () => undefined,
            warpTo(pos: { x: number; y: number }) {
                this.position = { ...pos };
            },
        };
        const turnEngine = new TurnEngine(
            store as never,
            new EntityGrid(),
            { getTileAt: () => ({ type: 2, roomIndex: 0 }) } as never,
            playerAdapter as never,
            { getStairLocations: () => [] } as never,
        );
        const rejoinFloorAfterRevive = vi.fn();
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            dungeonTurnStore: store,
            turnEngine,
            playerAdapter,
            rejoinFloorAfterRevive,
            session: {
                selfId: SELF,
                isActive: () => true,
                peers: () => [{ peerId: FRIEND, name: 'Vulpix' }],
            },
        }) as DungeonScene;
        return { scene, playerAdapter, turnEngine, rejoinFloorAfterRevive };
    }

    const call = (scene: DungeonScene, method: string, ...args: unknown[]) =>
        (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[
            method
        ].apply(scene, args);

    it('a teammate’s seed stands a starved player up at half HP and a full Belly', () => {
        const { scene, playerAdapter, rejoinFloorAfterRevive } = makeScene();
        store.depleteBelly(store.maxBelly());

        call(scene, 'handleCoopRevive', FRIEND);

        expect(playerAdapter.stats.hp).toBe(Math.floor(playerAdapter.stats.maxHp / 2));
        expect(store.belly()).toBe(store.maxBelly());
        expect(store.messages().map(m => m.key)).toEqual(['dungeon.log.party.revived-by']);
        expect(rejoinFloorAfterRevive).toHaveBeenCalledOnce();
    });

    it('…and fills to a raised max, not a fixed 100', () => {
        const { scene } = makeScene();
        store.setMaxBelly(125);
        store.depleteBelly(store.belly() - 3);

        call(scene, 'handleCoopRevive', FRIEND);

        expect(store.belly()).toBe(125);
    });

    it('waking on a new floor (no seed) is 1 HP and leaves the Belly as it was', () => {
        const { scene, playerAdapter } = makeScene();
        store.depleteBelly(store.belly() - 4);

        call(scene, 'wakeDownedOnNewFloor');

        expect(playerAdapter.stats.hp).toBe(1);
        expect(store.belly()).toBe(4);
        expect(store.messages().map(m => m.key)).toEqual(['dungeon.log.party.woke-on-new-floor']);
    });

    it('a new floor wakes nobody who is standing, and touches nothing in a solo run', () => {
        const standing = makeScene();
        standing.playerAdapter.stats.hp = 9;
        call(standing.scene, 'wakeDownedOnNewFloor');
        expect(standing.playerAdapter.stats.hp).toBe(9);

        const solo = makeScene();
        (solo.scene as unknown as { session: { isActive: () => boolean } }).session.isActive = () => false;
        call(solo.scene, 'wakeDownedOnNewFloor');
        expect(solo.playerAdapter.stats.hp).toBe(0);
        expect(store.messages()).toEqual([]);
    });

    it('the engine refills only when asked: `reviveDownedPlayer` defaults to no refill', () => {
        const { turnEngine } = makeScene();
        store.depleteBelly(store.belly());
        turnEngine.reviveDownedPlayer(5);
        expect(store.belly()).toBe(0);
        turnEngine.reviveDownedPlayer(5, { refillBelly: true });
        expect(store.belly()).toBe(store.maxBelly());
    });
});
