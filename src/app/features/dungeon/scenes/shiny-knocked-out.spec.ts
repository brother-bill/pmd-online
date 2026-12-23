import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { FakeNet, dungeonPresence } from '../../../../testing/floor-sync-net.harness';
import { FakeDatabaseService } from '../../../core/services/sync/restore-db.testing';
import { AppEvents, EventBus } from '../../../shared/events';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { FloorSimState } from '../../multiplayer/lib/floor-state';
import type { FloorSyncService } from '../../multiplayer/services/floor-sync.service';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import { EnemyEntity } from '../lib/turn-system/enemy-entity';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { DungeonRunService } from '../services/dungeon-run.service';
import { DungeonScene } from './dungeon.scene';

/**
 * A wild shiny knocked out stays gone after a resume (owner 2026-12-19,
 * epic #85). A resume keeps the floor's coats (`floor-contents.ts`), so the
 * scene records the knocked-out shiny's coat draw on the run, for the next
 * park, and at once on the parked row, for a reload before it. On a party
 * floor every member does, whoever landed the kill (owner 2026-12-23).
 *
 * The engine is real: a knockout is reported once the body's HP is zero, and
 * a stand-in list that still held it hid that nothing was ever recorded.
 */

const FLOOR = 2;
const SEED = 4242;
const HOST = 'aaa-host';
const GUEST = 'bbb-guest';
const MATE = 'ccc-mate';

interface Coat { id: string; isShiny: boolean; coatDraw?: number }

const call = (scene: object, method: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[method].apply(scene, args);

function body(coat: Coat, x: number): DungeonEntity {
    return {
        ...coat, speciesName: 'Rattata', pokemonId: '0019', position: { x, y: 3 }, direction: 'down',
        stats: createEntityStats('Rattata', 5), moves: ['Tackle'], isPlayer: false, isAlly: false, statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        playFaint: () => Promise.resolve(),
        destroy: () => undefined,
    } as unknown as DungeonEntity;
}

/** One client in a run parked on this floor, with `foes` standing on it. */
async function client(foes: Coat[], sync?: FloorSyncService, selfId = GUEST) {
    const db = new FakeDatabaseService();
    const run = TestBed.runInInjectionContext(() => new DungeonRunService());
    run.startRun(getDungeonById('tiny-woods')!, SEED);
    await db.saveRunState({
        dungeonId: 'tiny-woods', runSeed: SEED, floorNumber: FLOOR, belly: 80, inventory: [], status: 'active',
        rescueJobId: null, ...run.coatRecord(FLOOR),
    });
    const store = { addMessage: vi.fn(), syncEntities: vi.fn(), inventory: () => [], floorNumber: () => FLOOR };
    const grid = new EntityGrid();
    const leader = {
        id: 'player', speciesName: 'Pikachu', pokemonId: '0025', position: { x: 1, y: 3 }, direction: 'down',
        stats: createEntityStats('Pikachu', 5), moves: ['Tackle'], isPlayer: true, isAlly: false, statuses: [],
    };
    const engine = new TurnEngine(store as never, grid, { getTileAt: () => ({ type: 2, roomIndex: 0 }) } as never, leader as never, {} as never);
    const bodies = foes.map((foe, i) => body(foe, 3 + i * 2));
    for (const foe of bodies) grid.add(foe);
    engine.setEnemies(bodies);
    vi.spyOn(engine, 'awardSharedExperience').mockResolvedValue(undefined as never);
    const ownKill = vi.spyOn(engine, 'settleOwnOrderedKill').mockResolvedValue(undefined);
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        turnEngine: engine, enemies: engine.getAllEnemies(), entityGrid: grid, dungeonTurnStore: store, run, db,
        dungeonState: { isMonsterHouseAt: () => false },
        session: { selfId, isActive: () => sync !== undefined, peers: () => [] },
        floorSync: sync,
        time: { now: 0, delayedCall: (_ms: number, fn: () => void) => fn() },
        attackTimeline: { outcomeDelayMs: () => 0 },
        creditedDefeats: new Set<string>(), ownKillsSettled: new Set<string>(),
        faintingEnemies: new Map(), strikeFaints: new Map<string, number>(),
        pokemonLoader: { loadPokemon: async () => ({}) },
        seededModifier: () => null,
        enemyBodiesLoading: new Set<string>(), enemyBodyRetryAt: new Map<string, number>(), enemyDriftStrikes: new Map<string, number>(),
        crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        reconcileReplicatedEscorts: async () => undefined, stepOffOccupiedSpawn: () => undefined,
    });
    /** What the run holds for its next park, and what a reload would resume from now. */
    const taken = async () => {
        await db.saveSettled();
        const row = await db.getRunState('tiny-woods');
        expect(row?.coatsTaken).toEqual(run.coatsTakenOn(FLOOR));
        return run.coatsTakenOn(FLOOR);
    };
    return { scene, engine, run, db, ownKill, taken };
}

const settled = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

let started: FloorSyncService[] = [];
let off: (() => void)[] = [];

beforeEach(() => {
    TestBed.configureTestingModule({});
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockReturnValue({ sprite: {}, shadow: {} } as never);
    vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined);
    vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
    // The faint and the teardown draw; what is recorded does not wait on them
    vi.spyOn(EnemyEntity.prototype, 'playFaint').mockResolvedValue(undefined);
    vi.spyOn(EnemyEntity.prototype, 'destroy').mockImplementation(() => undefined);
});
afterEach(() => {
    for (const sync of started) sync.stopFloor();
    for (const undo of off) undo();
    started = [];
    off = [];
    vi.restoreAllMocks();
});

describe('a shiny our own engine knocks out (owner 2026-12-19)', () => {
    /** The scene's `ENTITY_DEFEATED` listener, over the engine's own knockouts. */
    const knockOutAll = (c: { scene: object; engine: TurnEngine }) => {
        const heard = (data: { entityId: string }) => void call(c.scene, 'noteShinyKnockedOut', data.entityId);
        EventBus.on(AppEvents.ENTITY_DEFEATED, heard);
        off.push(() => EventBus.off(AppEvents.ENTITY_DEFEATED, heard));
        c.engine.debugDefeatEnemies();
    };

    it('is recorded on the run and on the parked row, the first draw included', async () => {
        const c = await client([{ id: 'enemy-0', isShiny: true, coatDraw: 0 }, { id: 'enemy-r3-1', isShiny: true, coatDraw: 7 }]);
        knockOutAll(c);
        expect(await c.taken()).toEqual([0, 7]);
    });

    it('records nothing for a plain wild, a shiny with no draw (a boss, an authored floor) or a body it cannot find', async () => {
        const c = await client([{ id: 'enemy-0', isShiny: false, coatDraw: 2 }, { id: 'boss-0', isShiny: true }]);
        knockOutAll(c);
        call(c.scene, 'noteShinyKnockedOut', 'enemy-9');
        expect(await c.taken()).toEqual([]);
    });

    it('a seeded run, which never parks, writes no row', async () => {
        const c = await client([{ id: 'enemy-1', isShiny: true, coatDraw: 1 }]);
        vi.spyOn(c.run as { isSeeded: () => boolean }, 'isSeeded').mockReturnValue(true);
        knockOutAll(c);
        await c.db.saveSettled();
        expect(c.run.coatsTakenOn(FLOOR)).toEqual([1]);
        expect((await c.db.getRunState('tiny-woods'))?.coatsTaken).toEqual([]);
    });
});

/**
 * A guest's strikes resolve on the floor host, so no kill of its own, a
 * teammate's or the host's is an `ENTITY_DEFEATED` here: each arrives as an
 * ordered kill, or in the snapshot that stood in for one.
 */
describe('a shiny knocked out on a party floor, on a guest (owner 2026-12-23)', () => {
    const OPENING = { enemyId: 'enemy-1', pos: { x: 3, y: 3 }, dir: 'down', species: 'Rattata', level: 5, shiny: true, coatDraw: 4 };

    /** The host and our guest on one wire, the opening shiny on both. */
    async function party() {
        const net = new FakeNet();
        const [host, guest] = [net.client(HOST), net.client(GUEST)];
        host.session.presence = [dungeonPresence(GUEST, FLOOR), dungeonPresence(MATE, FLOOR)];
        guest.session.presence = [dungeonPresence(HOST, FLOOR), dungeonPresence(MATE, FLOOR)];
        for (const { sync } of [host, guest]) {
            sync.startFloor(FLOOR);
            started.push(sync);
            sync.seedExpectedPeers([HOST, GUEST, MATE].map((peerId, i) => ({ peerId, pos: { x: 1 + i, y: 1 }, roomIndex: 0 })));
            sync.seedFloorEnemies([OPENING]);
        }
        const c = await client([{ id: OPENING.enemyId, isShiny: true, coatDraw: OPENING.coatDraw }], guest.sync);
        guest.sync.onEnemyDefeated = (id, by, participants) => void call(c.scene, 'takeTeammateKill', id, by, participants);
        guest.sync.onEnemyReinforced = spawn => call(c.scene, 'spawnReplicatedReinforcement', spawn) as Promise<void>;
        net.flush();
        return { ...c, net, host: host.sync, guest: guest.sync };
    }

    it.each([
        ['our own, resolved on the host', GUEST],
        ['a teammate\'s', MATE],
        ['the host\'s', HOST],
    ])('the ordered kill: %s', async (_who, by) => {
        const c = await party();
        call(c.scene, 'takeTeammateKill', OPENING.enemyId, by, [by]);
        await settled();
        expect(await c.taken()).toEqual([4]);
        // …and only our own is ours to recruit, as before
        expect(c.ownKill).toHaveBeenCalledTimes(by === GUEST ? 1 : 0);
    });

    it('over the wire: the host\'s report reaches our row', async () => {
        const c = await party();
        c.host.reportEnemyDefeated(OPENING.enemyId);
        c.net.flush();
        await settled();
        expect(await c.taken()).toEqual([4]);
    });

    it('a reinforcement placed from the wire carries its draw, and its knockout is recorded', async () => {
        const c = await party();
        c.host.hostAnnounceReinforcement('enemy-mh0-1', 'Rattata', 5, { x: 7, y: 3 }, true, 19);
        c.net.flush();
        await vi.waitFor(() => expect(c.engine.findEnemyBody('enemy-mh0-1')).toBeDefined());
        expect((c.engine.findEnemyBody('enemy-mh0-1') as { coatDraw?: number }).coatDraw).toBe(19);
        c.host.reportEnemyDefeated('enemy-mh0-1');
        c.net.flush();
        await settled();
        expect(await c.taken()).toEqual([19]);
    });

    it('one felled while its body was still loading here is read off the announcement', async () => {
        const c = await party();
        Object.assign(c.scene, { pokemonLoader: { loadPokemon: () => new Promise(() => undefined) } });
        c.host.hostAnnounceReinforcement('enemy-r1', 'Rattata', 5, { x: 7, y: 3 }, true, 19);
        c.net.flush();
        c.host.reportEnemyDefeated('enemy-r1');
        c.net.flush();
        // The guest's stream waits on the placement, so its ordered half is the reducer's
        call(c.scene, 'noteShinyKnockedOut', 'enemy-r1');
        expect(c.engine.findEnemyBody('enemy-r1')).toBeUndefined();
        expect(await c.taken()).toEqual([19]);
    });

    it('the snapshot back-stop records a kill whose report we missed, and a reinforcement we never saw', async () => {
        const c = await party();
        c.guest.stopFloor();
        const wave = { enemyId: 'enemy-r2', species: 'Rattata', level: 5, at: { x: 7, y: 3 }, shiny: true, coatDraw: 30 };
        Object.assign(c.scene, { floorSync: { announcedReinforcement: (id: string) => (id === wave.enemyId ? wave : undefined), reportMove: () => undefined } });
        const state = {
            defeatedEnemies: [OPENING.enemyId, wave.enemyId], reinforcements: [wave], peers: {},
            enemyParticipants: { [OPENING.enemyId]: [MATE], [wave.enemyId]: [MATE] },
        } as unknown as FloorSimState;
        call(c.scene, 'adoptSharedFloor', state, 'resync');
        expect(await c.taken()).toEqual([4, 30]);
        expect(c.engine.findEnemyBody(OPENING.enemyId)).toBeUndefined();
    });

    it('a host on an older build names no draw: the knockout records nothing and nothing breaks', async () => {
        const c = await party();
        c.host.hostAnnounceReinforcement('enemy-r1', 'Rattata', 5, { x: 7, y: 3 }, true);
        c.net.flush();
        await vi.waitFor(() => expect(c.engine.findEnemyBody('enemy-r1')).toBeDefined());
        c.host.reportEnemyDefeated('enemy-r1');
        c.net.flush();
        await settled();
        expect(await c.taken()).toEqual([]);
    });
});
