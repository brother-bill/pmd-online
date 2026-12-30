import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { FakeNet, dungeonPresence } from '../../../../testing/floor-sync-net.harness';
import { DatabaseService } from '../../../core/services/database/database.service';
import { SaveService } from '../../../core/services/save/save.service';
import { FakeCollection, FakeDatabaseService } from '../../../core/services/sync/restore-db.testing';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { notePartyPeerId, rememberParty } from '../../../shared/lib/net/remembered-party';
import type { FloorSimState } from '../../multiplayer/lib/floor-state';
import type { HostStrikeOutcome } from '../../multiplayer/lib/floor-host';
import { parseFloorSnapshot } from '../../multiplayer/lib/parse';
import type { FloorIntent } from '../../multiplayer/lib/protocol';
import { spawnMovesetFor } from '../lib/turn-system/enemy-spawner';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { DungeonRunService } from '../services/dungeon-run.service';
import { parkedRunResume } from '../services/parked-resume';
import { DungeonScene } from './dungeon.scene';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * A guest's own shiny knockout whose ordered report never reached it: the
 * host's floor snapshot stands in for the report, and the shiny asks to join
 * all the same, once.
 *
 * Two clients on one wire. The host's side is its real FloorSync, with the
 * strike's outcome given; the guest's is a real FloorSync, engine, run, save
 * and database methods behind a scene built off the prototype. Snapshots go
 * through the validator the transport uses.
 */

const DUNGEON = 'tiny-woods';
const FLOOR = 2;
const SEED = 4242;
const HOST = 'aaa-host';
const GUEST = 'bbb-guest';
const MATE = 'ccc-mate';
/** The guest's id after a reload: a page load draws a new one. */
const GUEST_AGAIN = 'ddd-guest';
const SHINY = { id: 'enemy-4', species: 'Rattata', level: 7, moves: ['Tackle', 'Tail Whip'], x: 5, y: 3, draw: 9 };
const WAVE = { id: 'enemy-r2', species: 'Pidgey', level: 8, x: 7, y: 4, draw: 30 };

type Any = Record<string, (...args: unknown[]) => unknown>;
const call = (scene: object, method: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Any)[method].apply(scene, args);

let db: FakeDatabaseService;
let save: SaveService;
let net: FakeNet;
let stop: (() => void)[] = [];

const parked = () => db.getRunState(DUNGEON);
const recruits = async () => (await save.getRoster()).filter(entry => entry.id !== 'hero');
const asked = (questions: readonly unknown[], times: number) => vi.waitFor(() => expect(questions).toHaveLength(times));
/** Long enough for a second question to have come up, had there been one. */
const settled = async () => {
    for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve));
    await db.saveSettled();
};

function body(over: Partial<DungeonEntity> & { id: string }): DungeonEntity {
    return {
        speciesName: SHINY.species, pokemonId: '0019', position: { x: SHINY.x, y: SHINY.y }, direction: 'down',
        stats: createEntityStats(SHINY.species, SHINY.level), moves: [...SHINY.moves], isPlayer: false, isAlly: false, statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        playFaint: () => Promise.resolve(),
        destroy: () => undefined,
        ...over,
    } as unknown as DungeonEntity;
}

/** One client's FloorSync, on the floor with everybody seated. */
function join(id: string, others: string[], joiningInProgress = false) {
    const { session, sync } = net.client(id);
    session.presence = others.map(peerId => dungeonPresence(peerId, FLOOR));
    sync.startFloor(FLOOR, undefined, { joiningInProgress });
    stop.push(() => sync.stopFloor());
    sync.seedExpectedPeers([id, ...others].sort().map((peerId, i) => ({ peerId, pos: { x: 1 + i, y: 1 }, roomIndex: 0 })));
    sync.seedFloorEnemies([{
        enemyId: SHINY.id, pos: { x: SHINY.x, y: SHINY.y }, dir: 'down', species: SHINY.species, level: SHINY.level, shiny: true, coatDraw: SHINY.draw,
    }]);
    const heard = session.onSnapshot;
    session.onSnapshot = (state, from) => {
        const read = parseFloorSnapshot(state);
        if (read) heard?.(read, from);
    };
    return { session, sync };
}

/** The host, whose engine answers every strike with the knockout of `target.id`. */
function hostClient(target = { id: SHINY.id }) {
    const host = join(HOST, [GUEST, MATE]);
    host.sync.onStrikeIntent = (): HostStrikeOutcome => ({
        moveName: 'Tackle', direction: 'right', at: { x: 2, y: 1 }, log: [], defeats: [target.id],
        strikes: [{ vfx: [], hits: [{ targetEnemyId: target.id, damage: 30, hpAfter: 0, fainted: true }] }],
    });
    const say = host.session.broadcastFloorEvents;
    return {
        ...host,
        /** Everything the host orders while `during` runs is lost on the way out. */
        unheard: (during: () => void) => {
            host.session.broadcastFloorEvents = () => undefined;
            during();
            net.flush();
            host.session.broadcastFloorEvents = say;
        },
    };
}

/** One page of the guest's: on the floor from the start, or back in it after a reload, off the parked row. */
async function guestPage(from: 'fresh' | 'reload' = 'fresh', { live = true } = {}) {
    const run = TestBed.runInInjectionContext(() => new DungeonRunService());
    run.startRun(getDungeonById(DUNGEON)!, SEED);
    if (from === 'reload') {
        const row = (await parked())!;
        run.setResume(parkedRunResume(row, row.floorNumber));
    } else {
        await db.saveRunState({
            dungeonId: DUNGEON, runSeed: SEED, floorNumber: FLOOR, belly: 80, inventory: [], status: 'active',
            rescueJobId: null, ...run.coatRecord(FLOOR),
        });
    }
    const log: string[] = [];
    const store = {
        addMessage: (line: string | { key: string }) => log.push(typeof line === 'string' ? line : line.key),
        syncEntities: vi.fn(), setPhase: vi.fn(), inventory: () => [], floorNumber: () => FLOOR, turnNumber: () => 1,
        belly: () => 100, currentWeather: () => null, allyTactic: () => 'normal',
    };
    const grid = new EntityGrid();
    const leader = body({
        id: 'player', speciesName: 'Pikachu', position: { x: 4, y: 3 }, stats: createEntityStats('Pikachu', 8), isPlayer: true, isAlly: true,
    });
    const engine = new TurnEngine(
        store as never, grid, { getTileAt: () => ({ type: 1 }) } as never, leader as never,
        { getTileStateAt: () => null, isShopTileAt: () => false, getStairLocations: () => [] } as never,
    );
    grid.add(leader);
    // A floor rebuilt from the parked row stands a shiny already knocked out up plain
    const shiny = body({ id: SHINY.id, isShiny: !run.coatsTakenOn(FLOOR).includes(SHINY.draw), coatDraw: SHINY.draw });
    grid.add(shiny);
    engine.setEnemies([shiny]);
    Object.assign(engine, { running: live });

    const { session, sync } = from === 'reload' ? join(GUEST_AGAIN, [HOST, MATE], true) : join(GUEST, [HOST, MATE]);
    const questions: { title: string; answer: (yes: boolean) => void }[] = [];
    const reported: string[] = [];
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        turnEngine: engine, enemies: engine.getAllEnemies(), entityGrid: grid, playerAdapter: leader, dungeonTurnStore: store,
        run, db, saveService: save, floorSync: sync,
        session: { selfId: session.selfId, isActive: () => true, peers: () => [] },
        trans: { instant: (key: string) => key },
        dialogService: {
            confirm: (data: { title: string }) => {
                // No nickname: the second question is `recruit-nickname-ask.spec.ts`'s
                if (data.title === 'story.dungeon.recruit.nickname.title') return Promise.resolve(false);
                return new Promise<boolean>(answer => questions.push({ title: data.title, answer }));
            },
        },
        battleSfx: { play: async () => undefined },
        crashReports: { reportRejection: (where: string) => () => reported.push(where) },
        acquisitionRun: null, acquisitionRefusalsSaid: new Set<string>(),
        time: { now: 0, delayedCall: (_ms: number, fn: () => void) => fn() },
        attackTimeline: { outcomeDelayMs: () => 0 },
        ownKillsSettled: new Set<string>(), faintingEnemies: new Map(), strikeFaints: new Map<string, number>(),
        creditSharedDefeat: vi.fn(), seededModifier: () => null, roomIndexAt: () => 0,
        reconcileReplicatedEscorts: async () => undefined, stepOffOccupiedSpawn: () => undefined,
        inBossArena: () => false, ringWalkable: () => () => true, freeTileNear: () => ({ x: 1, y: 1 }),
    });
    engine.onWildRecruit = recruit => call(scene, 'offerWildRecruit', recruit) as Promise<'party' | 'storage' | null>;
    engine.onRecruitPassed = coat => void call(scene, 'closeRecruitAsk', coat);
    sync.onEnemyDefeated = (id, by, participants) => void call(scene, 'takeTeammateKill', id, by, participants);
    sync.onFloorAdopted = (state, reason) => void call(scene, 'adoptSharedFloor', state, reason);
    return {
        scene, engine, run, session, sync, log, questions, reported,
        strike: () => {
            sync.submitStrike({
                kind: 'strike', direction: 'right', moveName: 'Tackle', sheet: { species: 'Pikachu', level: 8 }, hitDelayMs: 0, animMs: 0,
            } as unknown as Extract<FloorIntent, { kind: 'strike' }>);
        },
        /** The heal a desync, an Unstuck and a missed history all end in. */
        catchUp: async () => {
            const healed = sync.resync();
            net.flush();
            expect(await healed).toBe(true);
        },
        openAsks: async () => {
            await db.saveSettled();
            return (await parked())?.recruitAsks ?? [];
        },
    };
}

/** The guest's strike fells the shiny on the host, and the guest never hears of it. */
async function missedKnockout(options?: { live?: boolean }) {
    const host = hostClient();
    const guest = await guestPage('fresh', options);
    net.flush();
    host.unheard(() => guest.strike());
    expect(host.sync.isEnemyDefeatedShared(SHINY.id)).toBe(true);
    expect(guest.engine.findEnemyBody(SHINY.id)).toBeDefined();
    expect(guest.questions).toEqual([]);
    return { host, guest };
}

beforeEach(async () => {
    net = new FakeNet();
    db = new FakeDatabaseService();
    db.extras['pmdTownRecords'] = new FakeCollection('id');
    TestBed.configureTestingModule({ providers: [{ provide: DatabaseService, useValue: db }] });
    save = TestBed.inject(SaveService);
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    await db.store['pmdRoster'].insert({
        id: 'hero', species: 'Pikachu', dexNo: 25, level: 8, xp: 0, moves: [], heldItem: null, partySlot: 0,
        isBossRecruit: false, recruitedAt: '2026-12-01T00:00:00.000Z',
    });
    await save.updateProfile({ heroRosterId: 'hero' });
});
afterEach(() => {
    for (const end of stop) end();
    stop = [];
    vi.restoreAllMocks();
});

describe('a guest\'s own shiny knockout that arrives with the host\'s floor', () => {
    it('asks once, and a yes brings that Pokémon', async () => {
        const { guest } = await missedKnockout();
        await guest.catchUp();
        await asked(guest.questions, 1);
        expect(guest.questions[0].title).toBe('story.dungeon.recruit.title-shiny');
        const { species, level, moves, x, y, draw } = SHINY;
        expect(await guest.openAsks()).toEqual([{ species, level, moves, x, y, draw, floor: FLOOR }]);
        expect((await parked())?.coatsTaken).toEqual([draw]);

        guest.questions[0].answer(true);
        await vi.waitFor(async () => expect(await guest.openAsks()).toEqual([]));
        const [entry, ...more] = await recruits();
        expect(more).toEqual([]);
        expect(entry).toMatchObject({ species, level, moves, shiny: true, origin: 'wild' });
        expect(guest.reported).toEqual([]);
    });

    it.each([['while the question is open', null], ['after a yes', true], ['after a no', false]])(
        'a second catch-up %s asks nothing more', async (_when, answer) => {
            const { guest } = await missedKnockout();
            await guest.catchUp();
            await asked(guest.questions, 1);
            if (answer !== null) {
                guest.questions[0].answer(answer);
                await vi.waitFor(async () => expect(await guest.openAsks()).toEqual([]));
            }
            await guest.catchUp();
            await settled();
            expect(guest.questions).toHaveLength(1);
            expect(await recruits()).toHaveLength(answer ? 1 : 0);
        },
    );

    it('one whose report did arrive is not asked about again by a later catch-up', async () => {
        hostClient();
        const guest = await guestPage();
        guest.strike();
        net.flush();
        await asked(guest.questions, 1);
        await guest.catchUp();
        await settled();
        expect(guest.questions).toHaveLength(1);
        expect(guest.log.filter(line => line === 'dungeon.log.recruit.offer-shiny')).toHaveLength(1);
    });

    it('a page that closes on the question asks again on the reload, once', async () => {
        const { guest } = await missedKnockout();
        await guest.catchUp();
        await asked(guest.questions, 1);
        guest.sync.stopFloor();
        const back = await guestPage('reload');
        net.flush();
        void call(back.scene, 'askOpenRecruits');
        await settled();
        expect(back.questions).toHaveLength(1);
    });

    it('a floor taken before the first turn asks when the floor is up, not over the curtain', async () => {
        const { guest } = await missedKnockout({ live: false });
        await guest.catchUp();
        await settled();
        expect(guest.questions).toEqual([]);
        expect(guest.run.hasUnaskedRecruits()).toBe(true);
        void call(guest.scene, 'askOpenRecruits');
        void call(guest.scene, 'askOpenRecruits');
        await settled();
        expect(guest.questions).toHaveLength(1);
    });
});

describe('a page that reloaded before it heard of the knockout', () => {
    /** The new page takes the host's floor under a new peer id; the old one is what the party knows it by. */
    async function reloaded(target: { id: string } = SHINY, before?: (host: ReturnType<typeof hostClient>) => void) {
        const host = hostClient(target);
        const guest = await guestPage();
        before?.(host);
        net.flush();
        host.unheard(() => guest.strike());
        guest.sync.stopFloor();
        rememberParty('QK7PW3');
        notePartyPeerId(GUEST);
        notePartyPeerId(GUEST_AGAIN);
        host.session.presence = [dungeonPresence(GUEST_AGAIN, FLOOR), dungeonPresence(MATE, FLOOR)];
        const back = await guestPage('reload');
        net.flush();
        return { host, back };
    }

    it('is asked for the kill its old id made, once', async () => {
        const { back } = await reloaded();
        await asked(back.questions, 1);
        back.questions[0].answer(true);
        await vi.waitFor(async () => expect(await recruits()).toHaveLength(1));
        await back.catchUp();
        await settled();
        expect(back.questions).toHaveLength(1);
        expect(await recruits()).toHaveLength(1);
    });

    it('…also for a reinforcement that never stood on the new page', async () => {
        const { back } = await reloaded(WAVE, host =>
            host.sync.hostAnnounceReinforcement(WAVE.id, WAVE.species, WAVE.level, { x: WAVE.x, y: WAVE.y }, true, WAVE.draw));
        await asked(back.questions, 1);
        const moves = await spawnMovesetFor(WAVE.species, WAVE.level, WAVE.id, { movesetSeed: back.run.floorSeed(FLOOR) });
        const { species, level, x, y, draw } = WAVE;
        expect(await back.openAsks()).toEqual([{ species, level, moves: moves.slice(0, 4), x, y, draw, floor: FLOOR }]);
        await back.catchUp();
        await settled();
        expect(back.questions).toHaveLength(1);
    });
});

describe('what a catch-up asks nothing about', () => {
    it.each([
        ['a teammate\'s knockout', { byPeerId: MATE, participants: [MATE, GUEST] }],
        ['the host\'s', { byPeerId: HOST, participants: [HOST, GUEST] }],
        ['one nobody is credited with (a trap)', { byPeerId: GUEST, participants: [] }],
        ['one an older host\'s floor does not name', { byPeerId: undefined, participants: [GUEST] }],
    ])('%s: the shiny is gone from the row, and no question', async (_what, { byPeerId, participants }) => {
        const { host, guest } = await missedKnockout();
        const send = host.session.sendSnapshot;
        host.session.sendSnapshot = (state: FloorSimState, to: string) => send({
            ...state,
            enemyParticipants: { ...state.enemyParticipants, [SHINY.id]: participants },
            enemyDefeatedBy: byPeerId === undefined ? undefined : { [SHINY.id]: byPeerId },
        }, to);
        await guest.catchUp();
        await settled();
        expect(guest.engine.findEnemyBody(SHINY.id)).toBeUndefined();
        expect((await parked())?.coatsTaken).toEqual([SHINY.draw]);
        expect(await guest.openAsks()).toEqual([]);
        expect(guest.questions).toEqual([]);
    });

    it('a mode that recruits nobody', async () => {
        const { guest } = await missedKnockout();
        guest.engine.onWildRecruit = undefined;
        await guest.catchUp();
        await settled();
        expect(await guest.openAsks()).toEqual([]);
        expect(guest.questions).toEqual([]);
    });
});
