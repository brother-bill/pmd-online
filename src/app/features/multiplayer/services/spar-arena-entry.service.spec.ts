import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Subject } from 'rxjs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { SparArenaEntryService } from './spar-arena-entry.service';
import { DojoSessionService } from './dojo-session.service';
import { PartySessionService } from './party-session.service';
import { SparBettingService } from './spar-betting.service';
import { FloorSyncService } from './floor-sync.service';
import { SceneService } from '../../../core/services/scene/scene.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { BaseScene } from '../../../core/scenes/base/base.scene';
import { DungeonScene } from '../../dungeon/scenes/dungeon.scene';
import { Scenes } from '../../../shared/enums/scenes';
import { DOJO_DEFAULT_RULESET } from '../lib/dojo-ruleset';
import { emptyDojoRecord } from '../../../shared/lib/records/dojo-tickets';
import { buildDojoArena } from '../../dungeon/lib/dojo/dojo-arena-builder';
import { resetGameplayRng } from '../../../shared/lib/util/rng';
import { RegistryService } from '../../../core/services/registry/registry.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SealAccount, sealLeader, sealServer } from '../../../../testing/dojo-seal.fixture';
import type { SealServer } from '../../../../testing/dojo-seal.fixture';
import type { SparLobbyMessage } from './spar-lobby-link';
import { declDigest, mintSparNonce } from '../lib/dojo-seal';
import type { DojoStartPayload } from '../lib/protocol';
import { hearVisits } from '../../../../testing/heard-visits';

/** The registry's stand-in key (doc 62 §10.5): every seat here seals for real. */
let SERVER: SealServer;
beforeAll(async () => {
    SERVER = await sealServer();
});

function setup(selfId = 'a-host', key = Scenes.DistrictNorth) {
    const session = {
        selfId,
        isActive: signal(true),
        peers: () => ['a-host', 'b-peer', 'c-spectator'].filter(id => id !== selfId)
            .map(peerId => ({ peerId, location: 'hub', floor: 0, dsv: 1 })),
        connectionEpoch: () => 1,
        localPresence: signal({ species: 'pikachu', shiny: 0, level: 12, mvs: '' }),
        peersOnFloor: () => [],
        sendSparLobby: vi.fn(),
        sendSparAck: vi.fn(),
        onSparArenaState: vi.fn(),
    };
    const record = { ...emptyDojoRecord(), tickets: 2 };
    const dialogs = { closeAll: vi.fn() };
    /** Every player's account; a spec plays the others' seals by hand. */
    const accounts: Record<string, SealAccount> = Object.fromEntries(
        ['a-host', 'b-peer', 'c-spectator'].map((id, i) => [id, new SealAccount(SERVER, i + 1, sealLeader(`${id}-leader`))]),
    );
    const self = accounts[selfId];
    const peer = accounts['b-peer'];
    TestBed.configureTestingModule({ providers: [
        { provide: RegistryService, useValue: {
            sealMaterial: self.sealMaterial,
            attestationPayload: self.attestationPayload,
            attestationPublicKey: () => SERVER.publicKey,
        } },
        { provide: SaveService, useValue: { getLeader: self.getLeader } },
        { provide: PartySessionService, useValue: session },
        { provide: SparBettingService, useValue: {
            active: () => true,
            pool: () => ({ id: 'pool', host: 'a-host', phase: 'open' }),
            lock: () => 'pool',
            cancel: vi.fn(),
        } },
        { provide: TownRecordsService, useValue: {
            dojo: async () => record,
            spendDojoTickets: async () => ({ record, spent: true }),
            refundDojoTickets: async () => record,
        } },
        { provide: DialogService, useValue: dialogs },
    ] });
    const run = TestBed.inject(DungeonRunService);
    const sync = TestBed.inject(FloorSyncService);
    // Exercise the scene's real floor-sync handoff without constructing Phaser's renderer.
    const transition = vi.fn(async () => {
        DungeonScene.prototype['startMultiplayerFloor'].call({
        run, floorSync: sync,
        dungeonTurnStore: { floorNumber: () => 1 },
        mpSeededSpawn: null,
        floorEscortSnapshots: () => [],
        partyDungeonId: () => '',
        seedFloorSyncEnemies: vi.fn(),
            playerAdapter: { stats: { hp: 20, maxHp: 20 } },
        } as unknown as DungeonScene);
    });
    const scene = Object.assign(Object.create(BaseScene.prototype) as BaseScene, {
        scene: { key }, transitionToLazy: transition,
    });
    TestBed.inject(SceneService).setCurrentScene(scene);
    TestBed.inject(SparArenaEntryService).start();
    const dojo = TestBed.inject(DojoSessionService);
    const payload = { seed: 123, ruleset: DOJO_DEFAULT_RULESET,
        seats: ['a-host', 'b-peer'], bettingPoolId: 'pool' };
    const lobby = (message: SparLobbyMessage, from: string) =>
        (session as unknown as PartySessionService).onSparLobby!(message, null, from);
    /** A start with no nonce and no seals: what a legacy opener sends. */
    const receive = () => lobby({ k: 'start', start: payload }, 'a-host');
    /**
     * `a-host` (the lobby host) publishes the seats under a nonce and both
     * seats seal over it, as they would over the wire; resolves once this
     * client's book holds both, with the start a dsv opener would send.
     */
    const sealLobby = async (): Promise<DojoStartPayload> => {
        const n = mintSparNonce();
        lobby({ k: 'seats', seats: payload.seats, n }, 'a-host');
        const seals: Record<string, string> = {};
        for (const seat of payload.seats) {
            const seal = await accounts[seat].sealOver(seat, n);
            seals[seat] = await declDigest(seal.decl);
            if (seat !== selfId) lobby({ k: 'seal', seal }, seat);
        }
        await vi.waitFor(() => {
            for (const seat of payload.seats) expect(dojo.seatAttested(seat)).toBe(true);
        });
        return { ...payload, n, seals };
    };
    return { dojo, run, sync, session, dialogs, transition, payload, receive, lobby, sealLobby, peer };
}

afterEach(() => {
    TestBed.inject(FloorSyncService).stopFloor();
    TestBed.resetTestingModule();
    resetGameplayRng();
});

describe('spar lobby to arena', () => {
    it.each(['b-peer', 'c-spectator'])('enters %s without an open lobby and preserves the pool', async selfId => {
        const s = setup(selfId);
        const start = await s.sealLobby();
        s.lobby({ k: 'start', start }, 'a-host');
        TestBed.tick();
        expect(s.dojo.pendingStart()).toBeNull();
        expect(s.dialogs.closeAll).toHaveBeenCalledOnce();
        expect(s.transition).toHaveBeenCalledExactlyOnceWith(Scenes.Dungeon);
        expect(s.run.runSeed()).toBe(123);
        expect(s.run.isDojo()).toBe(true);
        expect(s.run.dojoBout()).toBeNull();
        expect(s.sync.match()).toMatchObject({ ruleset: s.payload.ruleset, seats: s.payload.seats });
        expect(s.sync.isSpectator()).toBe(selfId === 'c-spectator');
        expect(s.session.onSparArenaState).toHaveBeenLastCalledWith('pool',
            expect.objectContaining({ hostId: 'a-host', floor: 1 }));
        // Presence still says hub: do not elect a temporary host and refund the pool.
        s.sync.reevaluateHost();
        expect(s.sync.isHosting()).toBe(false);
        TestBed.tick();
        expect(s.transition).toHaveBeenCalledOnce();
    });

    it('consumes the opener start once after tickets are spent and the start is broadcast', async () => {
        const s = setup();
        // Seating is frozen by the pool; install the agreed seats before opening it.
        const betting = TestBed.inject(SparBettingService);
        vi.spyOn(betting, 'active').mockReturnValue(false);
        const lobby = (s.session as unknown as PartySessionService).onSparLobby!;
        // `a-host` is the lobby host (lowest id): it seats itself, and
        // b-peer's take and ready arrive as stamped requests.
        s.dojo.takeSeat();
        lobby({ k: 'seat', take: true }, { ep: 1, seq: 1 }, 'b-peer');
        vi.mocked(betting.active).mockReturnValue(true);
        await s.dojo.refreshTickets();
        // Both seats seal (doc 62 §10.5): ours by itself, b-peer's over the
        // nonce our last seat list carried.
        const lists = s.session.sendSparLobby.mock.calls
            .map(([message]) => message as SparLobbyMessage)
            .filter(message => message.k === 'seats');
        const n = lists.at(-1)?.k === 'seats' ? lists.at(-1)!.n! : '';
        lobby({ k: 'seal', seal: await s.peer.sealOver('b-peer', n) }, { ep: 1, seq: 2 }, 'b-peer');
        await vi.waitFor(() => {
            expect(s.dojo.seatAttested('a-host')).toBe(true);
            expect(s.dojo.seatAttested('b-peer')).toBe(true);
        });
        s.dojo.setSelfReady(true);
        lobby({ k: 'rdy', ready: true }, { ep: 1, seq: 3 }, 'b-peer');
        s.session.sendSparLobby.mockClear();
        await s.dojo.start(123);
        TestBed.tick();
        const starts = s.session.sendSparLobby.mock.calls.filter(([message]) => message.k === 'start');
        // The start carries the nonce and both seats' digests (doc 62 §10.2e).
        const sealed = {
            ...s.payload,
            n,
            seals: {
                'a-host': await declDigest(s.dojo.frozenFighters(123)!['a-host']),
                'b-peer': await declDigest((await s.peer.sealOver('b-peer', n)).decl),
            },
        };
        expect(starts.map(([message, , to]) => [message, to])).toEqual([
            [{ k: 'start', start: sealed }, 'b-peer'],
            [{ k: 'start', start: sealed }, 'c-spectator'],
        ]);
        expect(s.run.sparring()).toEqual(sealed);
        expect(s.sync.isHosting()).toBe(true);
        expect(s.dojo.isReady('a-host')).toBe(false);
        expect(s.dojo.pendingStart()).toBeNull();
        expect(s.transition).toHaveBeenCalledOnce();
        s.receive();
        TestBed.tick();
        expect(s.transition).toHaveBeenCalledOnce();
    });

    it.each(['b-peer', 'c-spectator'])('%s does not enter a start its book does not back', async selfId => {
        const s = setup(selfId);
        const start = await s.sealLobby();
        // A start with no nonce and no seals, as a legacy opener's would be.
        s.receive();
        TestBed.tick();
        // A start over a nonce this lobby never had.
        s.lobby({ k: 'start', start: { ...start, seed: 124, n: mintSparNonce() } }, 'a-host');
        TestBed.tick();
        expect(s.transition).not.toHaveBeenCalled();
        expect(s.run.sparring()).toBeNull();
        expect(s.dojo.pendingStart()).toBeNull();
        // Only a seat answers; `a-host` advertises dsv, so it hears both.
        const refused = s.session.sendSparLobby.mock.calls.filter(([message]) => message.k === 'refuse');
        expect(refused.map(([message, , to]) => [message, to])).toEqual(
            selfId === 'b-peer'
                ? [
                    [{ k: 'refuse', seed: 123, reason: 'stale' }, 'a-host'],
                    [{ k: 'refuse', seed: 124, reason: 'stale' }, 'a-host'],
                ]
                : [],
        );
    });

    it('does not replace an expedition or retain a start received after leaving the party', () => {
        const s = setup('b-peer', Scenes.Dungeon);
        s.receive();
        TestBed.tick();
        expect(s.transition).not.toHaveBeenCalled();
        expect(s.run.sparring()).toBeNull();
        expect(s.dojo.pendingStart()).toBeNull();
        s.session.isActive.set(false);
        s.receive();
        TestBed.tick();
        expect(s.transition).not.toHaveBeenCalled();
        expect(s.dojo.pendingStart()).toBeNull();
    });

    it('tears down a mat whose start the opener called off, without a forfeit', async () => {
        const s = setup('b-peer', Scenes.Dungeon);
        const start = await s.sealLobby();
        const scene = Object.assign(Object.create(DungeonScene.prototype) as DungeonScene, {
            scene: { key: Scenes.Dungeon },
            abortSparArena: vi.fn(),
        });
        TestBed.inject(SceneService).setCurrentScene(scene);
        s.run.startSparring(start);
        const lobby = (s.session as unknown as PartySessionService).onSparLobby!;
        lobby({ k: 'start', start }, { ep: 1, seq: 1 }, 'a-host');
        TestBed.tick();
        expect(scene.abortSparArena).not.toHaveBeenCalled();
        // A different match's abort is not ours.
        lobby({ k: 'abort', seed: 999 }, { ep: 1, seq: 2 }, 'a-host');
        TestBed.tick();
        expect(scene.abortSparArena).not.toHaveBeenCalled();
        lobby({ k: 'abort', seed: 123 }, { ep: 1, seq: 3 }, 'a-host');
        TestBed.tick();
        expect(scene.abortSparArena).toHaveBeenCalledOnce();
    });

    it('calls a mat off only on the dungeon, by key and shape (the dungeon class is a lazy chunk)', async () => {
        const s = setup('b-peer', Scenes.Dungeon);
        const start = await s.sealLobby();
        s.run.startSparring(start);
        const lobby = (s.session as unknown as PartySessionService).onSparLobby!;
        lobby({ k: 'start', start }, { ep: 1, seq: 1 }, 'a-host');
        TestBed.tick();
        // A world scene that happens to carry the method is not the mat.
        const square = Object.assign(Object.create(BaseScene.prototype) as BaseScene, {
            scene: { key: Scenes.HubWorld },
            abortSparArena: vi.fn(),
        });
        TestBed.inject(SceneService).setCurrentScene(square);
        lobby({ k: 'abort', seed: 123 }, { ep: 1, seq: 2 }, 'a-host');
        TestBed.tick();
        expect(square.abortSparArena).not.toHaveBeenCalled();
        // The dungeon's key without the method is left alone, not thrown at.
        const bare = Object.assign(Object.create(BaseScene.prototype) as BaseScene, { scene: { key: Scenes.Dungeon } });
        expect(() => {
            TestBed.inject(SceneService).setCurrentScene(bare);
            TestBed.tick();
        }).not.toThrow();
    });

    it('builds a seeded mat, uses agreed level and bag rules, and clears sparring on exit', () => {
        const s = setup();
        s.run.setResume({ floor: 5, belly: 10, inventory: [] });
        s.run.setJoinFloor(5);
        s.run.startSparring({ ...s.payload, ruleset: {
            ...s.payload.ruleset, levelCap: 30, items: 'bag', hazards: 'both',
        } });
        expect(s.run.peekResumeFloor()).toBe(1);
        expect(s.run.dojoLevelCap()).toBe(30);
        expect(s.run.dojoUsesBag()).toBe(true);
        expect(s.run.dojoArenaRules()).toMatchObject({ water: true, traps: true, pillars: true });
        const arena = buildDojoArena(s.run.runSeed(), 2, s.run.dojoArenaRules());
        expect(arena).toEqual(buildDojoArena(s.run.runSeed(), 2, s.run.dojoArenaRules()));
        const spawns = DungeonScene.prototype['mpSpawnAssignments'].call({
            run: s.run, session: s.session, dojoArena: arena,
            // The mat is the floor the party sets off onto: everyone ranks.
            openingFloor: true,
            dungeonRenderer: { getDataManager: () => ({ getTileAt: () => ({ type: 1 }) }) },
        } as unknown as DungeonScene, 1, 1);
        expect(spawns.get('a-host')).toEqual(arena.westSpawns[0]);
        expect(spawns.get('b-peer')).toEqual(arena.eastSpawns[0]);
        expect(new Set([...spawns.values()].map(p => `${p.x},${p.y}`)).size).toBe(3);
        s.run.startSparring({ ...s.payload, ruleset: { ...s.payload.ruleset, levelSync: false } });
        expect(s.run.dojoLevelCap()).toBeNull();
        expect(s.run.dojoUsesBag()).toBe(false);
        s.run.endRun();
        expect(s.run.sparring()).toBeNull();
        expect(s.run.isDojo()).toBe(false);
    });
});


describe('spar series scene lifecycle', () => {
    function resultScene(host = false, spectator = false) {
        const closed = new Subject<unknown>();
        const ref = { closed, close: () => closed.next(undefined) };
        const resetSparCombatant = vi.fn();
        const leaveSparArena = vi.fn();
        const hears = hearVisits();
        const scene: DungeonScene = Object.assign(Object.create(DungeonScene.prototype), {
            dialogService: { open: vi.fn(() => ref) },
            floorSync: {
                match: () => ({ game: 1 }),
                myTeam: () => 'a',
                isHosting: () => host,
                isSpectator: () => spectator,
                requestRematch: vi.fn(() => scene['restartSparGame']()),
            },
            run: { sparring: () => ({ seed: 7, seats: ['a-host', 'b-peer'] }), endRun: vi.fn() },
            visits: hears.visits,
            sparVisit: null,
            townRecords: {
                recordSparOutcome: vi.fn(async () => ({ ticketsEarned: 2, ticketsCapped: 0 })),
            },
            turnEngine: { resetSparCombatant },
            leaveSparArena,
        });
        return { scene, closed, resetSparCombatant, leaveSparArena, heard: hears.heard };
    }

    /** The payout call and the tickets the result sheet was handed. */
    async function paid(s: ReturnType<typeof resultScene>, winnerTeam: string | null, game = 1) {
        void s.scene['showSparResult']({ winnerTeam, reason: 'ko' }, game);
        // The payout is a chain of already-settled promises: drain the
        // microtask queue, no timer.
        for (let i = 0; i < 5; i++) await Promise.resolve();
        const open = s.scene['dialogService'].open as ReturnType<typeof vi.fn>;
        const data = open.mock.lastCall?.[1]?.data as { tickets?: () => unknown };
        return {
            record: s.scene['townRecords'].recordSparOutcome as ReturnType<typeof vi.fn>,
            sheet: data.tickets?.(),
        };
    }

    it.each([
        ['a', 'win'],
        ['b', 'loss'],
        [null, 'draw'],
    ] as const)('pays a fighter for a game won by %s as a %s (owner call 2026-09-28)', async (winner, outcome) => {
        const s = resultScene();
        const { record, sheet } = await paid(s, winner);
        expect(record).toHaveBeenCalledExactlyOnceWith(outcome);
        // The sheet shows what the ledger actually granted
        expect(sheet).toEqual({ ticketsEarned: 2, ticketsCapped: 0 });
    });

    describe('the visit, for the player numbers', () => {
        /** The scene with its own ways out, over a floor that is already gone. */
        function mat(spectator = false) {
            const s = resultScene(false, spectator);
            Object.assign(s.scene, {
                cleanupTurnSystem: () => s.scene['closeSparResult'](),
                dungeonTurnStore: { endDungeon: vi.fn() },
                changeScene: vi.fn(),
            });
            Object.assign(s.scene['floorSync'], { forfeitMatch: vi.fn() });
            s.scene['noteSparGame']();
            return { ...s, leave: () => DungeonScene.prototype['leaveSparArena'].call(s.scene) };
        }

        it('is one for the series, a round for each game', async () => {
            const s = mat();
            await paid(s, 'a', 1);
            await paid(s, 'a', 1);
            s.scene['restartSparGame']();
            await paid(s, 'b', 2);
            s.scene['restartSparGame']();
            await paid(s, 'b', 3);
            expect(s.heard).toEqual([]);
            s.leave();
            expect(s.heard).toEqual([{ game: 'sparring', end: 'lost', rounds: 3, players: 2 }]);
        });

        it('walking off the mat mid-game leaves it, and pays nothing as before', () => {
            const s = mat();
            s.leave();
            expect(s.heard).toEqual([{ game: 'sparring', end: 'left', rounds: 0, players: 2 }]);
            expect(s.scene['townRecords'].recordSparOutcome).not.toHaveBeenCalled();
        });

        it('a match called off before it began, or only watched, is none', () => {
            const called = mat();
            called.scene.abortSparArena();
            const watched = mat(true);
            watched.leave();
            expect([...called.heard, ...watched.heard]).toEqual([]);
        });
    });

    it('pays a spectator nothing — they fought nothing', async () => {
        const s = resultScene(false, true);
        const { record, sheet } = await paid(s, 'a');
        expect(record).not.toHaveBeenCalled();
        expect(sheet).toBeUndefined();
    });

    it('pays each game of a series once, however often its end is reported', async () => {
        const s = resultScene();
        const { record } = await paid(s, 'a', 1);
        await paid(s, 'a', 1);
        expect(record).toHaveBeenCalledOnce();
        await paid(s, 'b', 2);
        expect(record).toHaveBeenCalledTimes(2);
        expect(record).toHaveBeenLastCalledWith('loss');
    });

    it.each([false, true])('dismisses a peer result on restart without leaving (spectator=%s)', async spectator => {
        const s = resultScene(false, spectator);
        const result = s.scene['showSparResult']({ winnerTeam: 'a', reason: 'ko' }, 1);
        s.scene['restartSparGame']();
        await result;
        expect(s.resetSparCombatant).toHaveBeenCalledTimes(spectator ? 0 : 1);
        expect(s.leaveSparArena).not.toHaveBeenCalled();
        expect(s.scene['sparResultDialog']).toBeUndefined();
    });

    it('lets the host start the next game from its result dialog', async () => {
        const s = resultScene(true);
        const result = s.scene['showSparResult']({ winnerTeam: 'a', reason: 'ko' }, 1);
        s.closed.next('rematch');
        await result;
        expect(s.scene['floorSync'].requestRematch).toHaveBeenCalledOnce();
        expect(s.resetSparCombatant).toHaveBeenCalledOnce();
        expect(s.leaveSparArena).not.toHaveBeenCalled();
    });

    it('still leaves when a peer explicitly chooses Done', async () => {
        const s = resultScene();
        const result = s.scene['showSparResult']({ winnerTeam: 'a', reason: 'ko' }, 1);
        s.closed.next('done');
        await result;
        expect(s.leaveSparArena).toHaveBeenCalledOnce();
    });

    it('invalidates a pending result continuation during teardown', async () => {
        const s = resultScene();
        const result = s.scene['showSparResult']({ winnerTeam: 'a', reason: 'ko' }, 1);
        s.scene['closeSparResult']();
        await result;
        expect(s.leaveSparArena).not.toHaveBeenCalled();
        expect(s.resetSparCombatant).not.toHaveBeenCalled();
    });
});
