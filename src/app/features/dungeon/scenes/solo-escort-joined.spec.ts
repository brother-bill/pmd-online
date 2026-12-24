import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mission } from '@singularity/pmd-contracts';

import { dungeonPresence, FakeNet } from '../../../../testing/floor-sync-net.harness';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { runMissionsFromShared } from '../../../shared/lib/mission-ledger/run-missions';
import { parseRunStart } from '../../multiplayer/lib/parse';
import { FLOOR_SWEEP_INTERVAL_MS } from '../../multiplayer/lib/protocol';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import type { HeldBackAlly } from '../lib/held-back';
import { DungeonRunService } from '../services/dungeon-run.service';
import { DungeonScene } from './dungeon.scene';

/**
 * A solo run's escort client when a teammate joins mid-run. The floor was
 * built with no session, so its shared state was never opened and listed no
 * escort: the next floor sent the client "back to town". The party's floor
 * is now opened on the floor as it stands (`handEscortToParty`).
 *
 * Two screens on one fake wire, each a real `FloorSyncService` and the
 * scene's own methods over a stand-in (the `ally-held-back.spec.ts` way).
 * The joiner is told about the run by the owner's own whereabouts answer,
 * through the wire's parser.
 */
type Call = (...args: unknown[]) => unknown;
const call = (scene: object, name: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name].apply(scene, args);

const WENT_HOME = 'dungeon.log.party.went-home';
/** Deep enough that the client is still on its way on floor 3. */
const DUNGEON = DUNGEON_REGISTRY.find(def => def.floors >= 6)!;
const escort: Mission = {
    id: 'daily-escort', kind: 'daily', type: 'escort',
    dungeonId: DUNGEON.id, targetFloor: 5, client: 'Bidoof',
    difficulty: 1, reward: { money: 100, rp: 10 },
};
const rescue: Mission = { ...escort, id: 'daily-rescue', type: 'rescue', target: 'Caterpie' };
const ESCORT = `escort-${escort.id}`;
const OWNER = 'm-owner';
const SPAWN = { x: 5, y: 5 };

/** An object nobody looks at: every property it was not given is a call that answers with another. */
function inert(own: Record<string, unknown> = {}): unknown {
    return new Proxy(Object.assign(() => inert(), own), {
        get: (_target, key) => (key in own ? own[key as string] : key === 'then' ? undefined : inert()),
    });
}

/** A loaded sprite manager: ready, no fault, and every other call a no-op. */
function fakeManager() {
    const known: Record<string, unknown> = {
        fault: () => undefined,
        isReady: () => true,
        getSpeciesLabel: () => 'Bidoof',
        getPokemonId: () => '0399',
        getCurrentVariantId: () => '0000',
        getAnimationNames: () => [],
        getRequestedAnimationNames: () => [],
        hasAnimationInManifest: () => false,
    };
    return new Proxy(known, {
        get: (target, key: string) => (key in target ? target[key] : key === 'then' ? undefined : () => undefined),
    });
}

interface State {
    entityGrid: EntityGrid;
    playerAdapter: DungeonEntity;
    activeMissions: { mission: Mission; doc: { id: string; status: string } | null }[];
    heldBack?: Map<string, HeldBackAlly>;
    openPartyFloor?: () => void;
    cutsceneActive: boolean;
}

function screen(net: FakeNet, selfId: string, missions: Mission[]) {
    const { session, sync } = net.client(selfId);
    const link = { active: false, atPrompt: true };
    Object.assign(session, { isActive: () => link.active });
    const run = TestBed.runInInjectionContext(() => new DungeonRunService());
    run.startRun(DUNGEON, 4242);
    const lines: string[] = [];
    let floor = 0;
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        session, run, floorSync: sync,
        allyCarry: new Map(),
        allyRoster: new Map(),
        peerMirrors: new Map(),
        escortsLoading: new WeakMap(),
        escortDriftStrikes: new Map(),
        sharedMissionsDone: new Set(),
        activeMissions: missions.map(mission => ({ mission, doc: { id: mission.id, status: 'accepted' } })),
        pendingEscortCompletions: [],
        enemies: [],
        exitPlace: 0,
        openingFloor: false,
        waitingAtStairs: false,
        roomIndexAt: () => 0,
        dungeonState: { getShopTiles: () => [], getLootedTiles: () => ['2,2'], getTrapUses: () => ({}) },
        dungeonTurnStore: { floorNumber: () => floor, addMessage: (key: string) => lines.push(key), setCutsceneActive: () => undefined },
        pokemonLoader: { loadPokemon: async () => fakeManager() },
        add: { sprite: () => inert({ scene: {}, x: 0, y: 0, active: true, visible: true }) },
        anims: { get: () => undefined, exists: () => false },
        tweens: { killTweensOf: () => undefined },
        textures: { exists: () => false },
    });
    // Getters on the scene, so defined rather than assigned
    Object.defineProperties(scene, {
        bossFloor: { value: { bossPassedWithoutFight: false, onSharedScene: vi.fn() } },
        floorWeather: { value: { adopt: vi.fn(), goLive: vi.fn() } },
    });
    const state = scene as unknown as State;
    const body = () => state.entityGrid.getAllAllies().find(ally => ally.id === ESCORT);
    return {
        id: selfId, session, sync, scene, state, lines, link, run, body,
        /** A floor build: the leader, the escort, and the shared floor if this is a party. */
        build: async (floorNumber: number) => {
            floor = floorNumber;
            const grid = new EntityGrid();
            const leader = {
                id: 'player', speciesName: 'Machop', position: { ...SPAWN }, direction: 'down', isAlly: true, isPlayer: true,
                stats: createEntityStats('Machop', 12), moves: ['Tackle'], statuses: [], heldItem: null,
            } as unknown as DungeonEntity;
            grid.add(leader);
            Object.assign(scene, {
                entityGrid: grid,
                playerAdapter: leader,
                turnEngine: {
                    atTurnPrompt: () => link.atPrompt,
                    getPpSnapshot: () => undefined,
                    getMoveLinks: () => undefined,
                    refreshEntities: () => undefined,
                    setReplicatedEscortHp: (_id: string, hp: number) => { body()!.stats.hp = hp; },
                },
                mpSeededSpawn: { ...SPAWN },
                bodilessEscorts: [],
                openPartyFloor: undefined,
                dungeonRenderer: { getDataManager: () => ({
                    getTileAt: (x: number, y: number) => (x >= 0 && y >= 0 && x <= 10 && y <= 10 ? { type: 2 } : undefined),
                }) },
            });
            await (call(scene, 'spawnEscortClients', floor) as Promise<void>);
            if (link.active) call(scene, 'startMultiplayerFloor');
            else state.openPartyFloor = () => void call(scene, 'startMultiplayerFloor', true);
            // The adoption's own settling is `boss-arena-rejoin.spec.ts`'s.
            sync.onFloorAdopted = undefined;
        },
        tick: () => call(scene, 'handEscortToParty'),
        /** The rest of a presence tick this is about: where we stand, and the host's word on the escort. */
        presence: async () => {
            if (sync.isCatchingUp()) return;
            sync.reportMove({ ...state.playerAdapter.position }, 0);
            await (call(scene, 'reconcileReplicatedEscorts') as Promise<void>);
        },
        /** The stairs, as `advanceFloor` takes them: hand over, carry, tear down. */
        leave: () => {
            call(scene, 'handEscortToParty', true);
            sync.hostCarryEscorts();
            net.flush();
            call(scene, 'captureCarryOver');
            sync.stopFloor(true);
        },
    };
}
type Screen = ReturnType<typeof screen>;
const screens: Screen[] = [];

/** `ms` go by on the wire, then three presence ticks: a drift is put right on its second. */
const settle = async (net: FakeNet, ms = 0) => {
    net.flush();
    await vi.advanceTimersByTimeAsync(ms);
    for (let tick = 0; tick < 3; tick++) {
        net.flush();
        for (const s of screens) if (s.sync.isSyncing()) await s.presence();
    }
    net.flush();
};
const spot = (s: Screen) => {
    const client = s.body();
    return client && { pos: client.position, hp: client.stats.hp, maxHp: client.stats.maxHp, level: client.stats.level };
};

function pair(joinerId: string, jobs: Mission[] = [escort]) {
    const net = new FakeNet();
    const owner = screen(net, OWNER, jobs);
    const joiner = screen(net, joinerId, []);
    screens.push(owner, joiner);
    const stand = (floor: number) => {
        owner.session.presence = [dungeonPresence(joinerId, floor)];
        joiner.session.presence = [dungeonPresence(OWNER, floor)];
    };
    const formParty = () => {
        owner.link.active = joiner.link.active = true;
        owner.session.presence = [{ ...dungeonPresence(joinerId, 0), location: 'hub' }];
    };
    /** The joiner follows the owner's whereabouts answer onto the floor it is on. */
    const walkIn = async (floor: number) => {
        const told = parseRunStart(structuredClone(owner.run.describeForParty(floor)));
        joiner.state.activeMissions = runMissionsFromShared(told?.missions ?? [], [], DUNGEON.id);
        joiner.run.setJoiningInProgress();
        stand(floor);
        await joiner.build(floor);
        return told;
    };
    const descend = async (floor: number) => {
        owner.leave();
        joiner.leave();
        stand(floor);
        await owner.build(floor);
        await joiner.build(floor);
        await settle(net, 500);
    };
    return { net, owner, joiner, stand, formParty, walkIn, descend };
}

beforeEach(() => {
    TestBed.configureTestingModule({});
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
});
afterEach(() => {
    for (const { sync } of screens.splice(0)) sync.stopFloor();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('a teammate joins a solo run with an escort client along', () => {
    // Host election goes to the lowest id: the joiner's sorts after the owner's, then before it.
    it.each([['after', 'z-joiner'], ['before', 'a-joiner']])(
        'walks it on to the next floor on both screens (joiner id sorts %s the owner)', async (_order, joinerId) => {
            const { net, owner, joiner, formParty, walkIn, descend } = pair(joinerId);
            await owner.build(1);
            // It has gained levels since it set out: no fresh copy will do.
            Object.assign(owner.body()!.stats, { ...createEntityStats('Bidoof', 9), hp: 7 });
            expect(owner.sync.isSyncing()).toBe(false);

            formParty();
            owner.tick();
            expect(owner.sync.isHosting()).toBe(true);
            expect(owner.sync.escortStates()[ESCORT]).toMatchObject({ hp: 7, species: 'Bidoof' });

            const told = await walkIn(1);
            expect(told?.missions?.map(mission => mission.id)).toEqual([escort.id]);
            expect(told?.floorTaken?.lootedTiles).toEqual(['2,2']);
            await settle(net, FLOOR_SWEEP_INTERVAL_MS);
            expect(joiner.sync.isCatchingUp()).toBe(false);
            expect(spot(owner)).toMatchObject({ hp: 7, level: 9 });
            expect(spot(joiner)).toEqual(spot(owner));

            await descend(2);
            expect(spot(owner)).toMatchObject({ hp: 7, level: 9 });
            expect(spot(joiner)).toEqual(spot(owner));
            expect(joiner.sync.stateFingerprint()).toEqual(owner.sync.stateFingerprint());
            expect(Object.keys(owner.sync.escortStates())).toEqual([ESCORT]);

            await descend(3);
            expect(spot(owner)).toMatchObject({ hp: 7 });
            expect(spot(joiner)).toEqual(spot(owner));
            expect(joiner.sync.stateFingerprint()).toEqual(owner.sync.stateFingerprint());
            expect([...owner.lines, ...joiner.lines]).not.toContain(WENT_HOME);
        },
    );

    it('takes in a teammate who was on the floor before it opened, whoever sorts first', async () => {
        const { net, owner, joiner, formParty, walkIn } = pair('a-joiner');
        await owner.build(1);
        formParty();
        owner.link.atPrompt = false;
        owner.tick();
        expect(owner.sync.isSyncing()).toBe(false);
        await walkIn(1);
        await settle(net);
        expect(joiner.sync.isCatchingUp()).toBe(true);

        owner.link.atPrompt = true;
        owner.tick();
        expect(owner.sync.isHosting()).toBe(true);
        await settle(net, FLOOR_SWEEP_INTERVAL_MS);
        expect(joiner.sync.isCatchingUp()).toBe(false);
        expect(spot(joiner)).toEqual(spot(owner));
    });

    it('hands it over at the stairs when no prompt came first', async () => {
        const { net, owner, formParty, stand } = pair('z-joiner');
        await owner.build(1);
        formParty();
        owner.leave();
        stand(2);
        await owner.build(2);
        await settle(net);
        expect(owner.body()).toBeDefined();
        expect(owner.sync.escortStates()[ESCORT]).toBeDefined();
        expect(owner.lines).not.toContain(WENT_HOME);
    });

    it('lists a client that is waiting this floor out with no body', async () => {
        const { net, owner, joiner, formParty, walkIn, descend } = pair('z-joiner');
        await owner.build(1);
        const waiting = owner.body()!;
        owner.state.entityGrid.remove(waiting);
        owner.state.heldBack = new Map([[ESCORT, {
            name: 'Bidoof', carry: { stats: { ...waiting.stats, hp: 4 }, moves: ['Tackle'] },
        } as HeldBackAlly]]);
        formParty();
        owner.tick();
        expect(owner.sync.escortStates()[ESCORT]).toMatchObject({ hp: 4 });
        await walkIn(1);
        await settle(net, FLOOR_SWEEP_INTERVAL_MS);
        await descend(2);
        expect(spot(owner)).toMatchObject({ hp: 4 });
        expect(spot(joiner)).toEqual(spot(owner));
        expect(owner.lines).not.toContain(WENT_HOME);
    });

    it('tells the joiner the jobs still open, in the run\'s order', async () => {
        const done: Mission = { ...rescue, id: 'daily-done' };
        const { owner, formParty } = pair('z-joiner', [rescue, done, escort]);
        await owner.build(1);
        owner.state.activeMissions[1].doc!.status = 'completed';
        formParty();
        expect(owner.run.describeForParty(1)?.missions).toBeUndefined();
        owner.tick();
        expect(owner.run.describeForParty(1)?.missions?.map(mission => mission.id)).toEqual([rescue.id, escort.id]);
        owner.run.startRun(DUNGEON, 1);
        expect(owner.run.describeForParty(1)?.missions).toBeUndefined();
    });
});

describe('a floor built solo stays closed', () => {
    it('with no party, in a cutscene, without a living client, or to a teammate in another dungeon', async () => {
        const { owner, formParty, joiner } = pair('z-joiner');
        await owner.build(1);
        owner.tick();
        expect(owner.sync.isSyncing()).toBe(false);

        formParty();
        owner.state.cutsceneActive = true;
        owner.tick();
        owner.state.cutsceneActive = false;
        owner.session.presence = [{ ...dungeonPresence(joiner.id, 1), dungeonId: 'mt-thunder' } as never];
        owner.tick();
        owner.session.presence = [];
        const client = owner.body()!;
        client.stats.hp = 0;
        owner.tick();
        expect(owner.sync.isSyncing()).toBe(false);

        client.stats.hp = 5;
        owner.tick();
        expect(owner.sync.isHosting()).toBe(true);
    });

    it('opens once: a later tick leaves the live floor alone', async () => {
        const { owner, formParty } = pair('z-joiner');
        await owner.build(1);
        formParty();
        owner.tick();
        const start = vi.spyOn(owner.sync, 'startFloor');
        owner.tick();
        expect(start).not.toHaveBeenCalled();
        expect(owner.sync.escortStates()[ESCORT]?.missionId).toBe(escort.id);
    });
});
