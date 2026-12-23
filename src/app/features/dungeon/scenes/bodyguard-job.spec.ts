import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mission } from '@singularity/pmd-contracts';
import { AppEvents } from '../../../shared/events';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { FloorHost } from '../../multiplayer/lib/floor-host';
import { applyEvent, initialFloorState, seedEnemies, seedEscorts, type EscortLiveState } from '../../multiplayer/lib/floor-state';
import type { FloorEvent } from '../../multiplayer/lib/protocol';
import { createEntityStats, createOutlawStats, outlawLevel } from '../lib/turn-system';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import type { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { DungeonScene } from './dungeon.scene';

/**
 * The bodyguard job (#7152): an escort whose `target` is the species of one
 * attacker, staged on the job's floor as an outlaw is. The scene's own
 * staging, defeat handler, settlement and floor exit run here over a real
 * `TurnEngine`, `EntityGrid` and store, solo and in a party. The party's
 * `floorSync` is a stand-in over the real `FloorHost` and reducer, so the
 * host's verdict is the shipped one; its rules are `floor-escorts.spec.ts`.
 */

const FLOOR = 3;
const FLOOR_LEVEL = 12;
const LEADER_AT = { x: 5, y: 5 };
const ATTACKER_AT = { x: 1, y: 1 };
const SELF = 'a-self';

const guard: Mission = {
    id: 'daily-guard', kind: 'daily', type: 'escort', variant: 'bodyguard',
    dungeonId: 'not-a-registry-dungeon', targetFloor: FLOOR, client: 'Pichu', target: 'Zubat',
    difficulty: 1, reward: { money: 100, rp: 10 },
};
const plain: Mission = { ...guard, id: 'daily-escort', variant: undefined, target: undefined };

const ESCORT = `escort-${guard.id}`;
const ATTACKER = `outlaw-${guard.id}`;
const LINE = 'dungeon.log.mission.';

const call = (scene: object, method: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[method].apply(scene, args);

/** Every pending microtask and the scene's own deferrals behind them. */
const settled = async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
};

interface Options {
    mission?: Mission;
    party?: 'host' | 'guest';
    floor?: number;
    /** The client's carried HP; null when it fell on the way down. */
    carried?: number | null;
    noTile?: boolean;
    secretRoom?: boolean;
    doc?: boolean;
}

function floorOf(opts: Options = {}) {
    const mission = opts.mission ?? guard;
    const floor = opts.floor ?? FLOOR;
    const carriedHp = opts.carried === undefined ? 9 : opts.carried;
    const escortId = `escort-${mission.id}`;
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.jumpToFloor(floor);
    const lines: { key: string; params?: unknown }[] = [];
    vi.spyOn(store, 'addMessage').mockImplementation(((line: string | { key: string; params?: unknown }, params?: unknown) => {
        lines.push(typeof line === 'string' ? { key: line, params } : line);
    }) as never);

    const grid = new EntityGrid();
    const leader = {
        id: 'player', speciesName: 'Machop', pokemonId: '0066', position: { ...LEADER_AT }, direction: 'right',
        stats: createEntityStats('Machop', 5), moves: [], isPlayer: true, isAlly: false, statuses: [], heldItem: null,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as unknown as DungeonEntity;
    grid.add(leader);
    const engine = new TurnEngine(store, grid, { getTileAt: () => ({ type: 2, roomIndex: 0 }) } as never, leader as never, {} as never);

    const carry = new Map<string, unknown>();
    if (!opts.party && carriedHp !== null) {
        carry.set(escortId, { stats: { ...createEntityStats(mission.client, 6), hp: carriedHp }, moves: ['Tackle'] });
    }

    // ── the party's ordered floor ──
    const host = new FloorHost(floor);
    const wire = {
        state: initialFloorState(floor, SELF, [mission.id]),
        reported: [] as string[],
        onMissionCompleted: (_missionId: string): void => undefined,
        apply(events: FloorEvent[]) {
            for (const event of events) {
                wire.state = applyEvent(wire.state, event);
                if (event.body.kind === 'missionCompleted') wire.onMissionCompleted(event.body.missionId);
            }
        },
    };
    const floorSync = {
        isHosting: () => opts.party === 'host',
        carriedEscort: () => carriedHp === null || !opts.party ? null : {
            escortId, missionId: mission.id, species: mission.client, level: 6, pos: { x: 9, y: 9 }, dir: 'left', hp: carriedHp, maxHp: 20,
        },
        reportEnemyDefeated: (enemyId: string) =>
            wire.apply(host.validate(wire.state, SELF, { kind: 'defeatEnemy', enemyId, byPlayer: true })),
        reportMissionCompleted: (missionId: string) => {
            wire.reported.push(missionId);
            wire.apply(host.validate(wire.state, SELF, { kind: 'completeMission', missionId }));
        },
        hostDefeatEscort: (id: string) => wire.apply([host.defeatEscort(id)]),
        hostReviveEscort: (id: string, hp: number) => wire.apply([host.reviveEscort(id, hp)]),
    };

    const completeMission = vi.fn().mockResolvedValue(true);
    const queue = vi.fn();
    const findFreeMissionTile = vi.fn(() => (opts.noTile ? null : { ...ATTACKER_AT }));
    const loadPokemon = vi.fn(async (..._args: unknown[]): Promise<object | null> => ({}));
    const handlers = new Map<string, (data: unknown) => void>();
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        activeMissions: [{ mission, doc: opts.doc === false ? null : { id: mission.id, status: 'accepted', progress: {} } }],
        sharedMissionsDone: new Set<string>(),
        foundMissionItems: new Set<string>(),
        missionClientTiles: new Map(), missionClientSprites: new Map(), missionItemTiles: new Map(),
        floorObjectiveIds: new Set<string>(),
        pendingEscortCompletions: [] as string[],
        creditedDefeats: new Set<string>(),
        allyCarry: carry,
        entityGrid: grid,
        playerAdapter: leader,
        turnEngine: engine,
        enemies: [] as EnemyEntity[],
        dungeonTurnStore: store,
        dungeonState: {},
        dungeonRenderer: { getDataManager: () => ({ getTileAt: () => ({ type: 2 }) }) },
        secretRoom: opts.secretRoom ? { tiles: [], spawn: { x: 1, y: 1 } } : undefined,
        run: { isActive: () => true, enemyLevelFor: () => FLOOR_LEVEL, floorSeed: () => 7, isSeeded: () => false, sparring: () => null, onBossFloor: () => false },
        pokemonLoader: { loadPokemon },
        findFreeMissionTile,
        spawnStoryGuest: async () => undefined,
        onBus: (event: string, fn: (data: unknown) => void) => void handlers.set(event, fn),
        events: { on: () => undefined, once: () => undefined },
        input: { keyboard: undefined },
        debugTools: { canUseDevTools: () => false, isOn: () => false },
        session: { isActive: () => opts.party !== undefined, selfId: SELF, peers: () => [] },
        floorSync,
        saveService: { completeMission },
        noteShinyKnockedOut: () => undefined,
        wasPlayerKill: () => true,
        trans: { instant: (key: string) => key },
    });
    Object.defineProperty(scene, 'requestLeave', { value: { queue } });
    wire.onMissionCompleted = missionId => call(scene, 'settleEscortCompletion', missionId);
    call(scene, 'setupEventHandlers');

    const body = (id: string) =>
        grid.getAllAllies().find(ally => ally.id === id) ?? engine.getAllEnemies().find(enemy => enemy.id === id);
    /** A body falls, as the resolver reports one: its HP first, then the event. */
    const fell = (id: string) => {
        const target = body(id);
        if (target) target.stats.hp = 0;
        handlers.get(AppEvents.ENTITY_DEFEATED)!({ entityId: id, defeatedBy: 'player' });
        if (target && id.startsWith('outlaw-')) engine.removeEntity(target);
    };
    return {
        scene, engine, grid, store, wire, carry, lines, completeMission, queue, findFreeMissionTile, loadPokemon, body, fell,
        keys: () => lines.map(line => line.key.replace(LINE, '')),
        async stage() {
            await call(scene, 'spawnMissionObjectives');
            // `startMultiplayerFloor`: the ledger starts from the bodies placed.
            if (opts.party) {
                wire.state = seedEscorts(wire.state, call(scene, 'floorEscortSnapshots') as EscortLiveState[]);
                wire.state = seedEnemies(wire.state, engine.getAllEnemies().map(enemy => ({
                    enemyId: enemy.id, pos: { ...enemy.position }, dir: 'down', species: enemy.speciesName,
                    level: enemy.stats.level, shiny: false,
                })));
                const pending = (scene as unknown as { pendingEscortCompletions: string[] }).pendingEscortCompletions;
                for (const id of pending.splice(0)) floorSync.reportMissionCompleted(id);
            }
            await settled();
        },
        unfinished: () => call(scene, 'unfinishedFloorMissions') as Mission[],
        objectives: () => store.missionObjectives().map(objective => objective.done),
    };
}

const MODES: { name: string; party?: 'host' | 'guest' }[] = [{ name: 'solo' }, { name: 'party', party: 'host' }];

beforeEach(() => {
    TestBed.configureTestingModule({});
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockReturnValue({ sprite: {}, shadow: {} } as never);
    vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined);
    vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe.each(MODES)('a bodyguard job on its floor ($name)', ({ party }) => {
    it('stands the client beside the leader with its carried HP, stages one attacker as an outlaw, and says so', async () => {
        const h = floorOf({ party });
        await h.stage();
        const client = h.body(ESCORT)!;
        expect(Math.max(Math.abs(client.position.x - LEADER_AT.x), Math.abs(client.position.y - LEADER_AT.y))).toBe(1);
        expect(client.stats.hp).toBe(9);
        const attacker = h.body(ATTACKER)!;
        expect(attacker.speciesName).toBe('Zubat');
        expect(attacker.position).toEqual(ATTACKER_AT);
        expect(attacker.stats).toEqual(createOutlawStats('Zubat', outlawLevel(FLOOR_LEVEL)));
        expect(h.engine.getAllEnemies()).toHaveLength(1);
        expect(h.lines).toEqual([{ key: `${LINE}attacker-here`, params: { target: 'Zubat', name: 'Pichu' } }]);
        expect(h.completeMission).not.toHaveBeenCalled();
        expect(h.wire.reported).toEqual([]);
        // The stairs ask first, and the prompt names this job.
        expect(h.unfinished()).toEqual([guard]);
    });

    it('is done when the attacker falls: the client says goodbye and leaves, and "Leave the dungeon?" is asked', async () => {
        const h = floorOf({ party });
        await h.stage();
        h.lines.length = 0;
        h.fell(ATTACKER);
        await settled();
        expect(h.lines).toEqual([
            { key: `${LINE}attacker-defeated`, params: { target: 'Zubat', name: 'Pichu' } },
            { key: `${LINE}escort-arrived`, params: { name: 'Pichu' } },
            { key: `${LINE}escort-complete`, params: undefined },
        ]);
        expect(h.completeMission).toHaveBeenCalledExactlyOnceWith(guard.id, { escorted: true });
        expect(h.queue).toHaveBeenCalledExactlyOnceWith('done', guard.id);
        expect(h.body(ESCORT)).toBeUndefined();
        expect(h.unfinished()).toEqual([]);
        expect(h.objectives()).toEqual([true]);
        if (party) {
            // Off the shared floor too, or a repair would stand it back up.
            expect(h.wire.state.completedMissions).toEqual([guard.id]);
            expect(h.wire.state.escorts).toEqual({});
        }
        // The stairs take nobody along and say nothing more.
        h.lines.length = 0;
        call(h.scene, 'leaveGuardedClients');
        expect(h.lines).toEqual([]);
    });

    it('the client falling ends the attempt: the job stays accepted and the attacker pays nothing', async () => {
        const h = floorOf({ party });
        await h.stage();
        h.lines.length = 0;
        const client = h.body(ESCORT)!;
        h.fell(ESCORT);
        expect(h.lines).toEqual([{ key: `${LINE}guard-failed`, params: { name: 'Pichu' } }]);
        // Nothing left to stay for.
        expect(h.unfinished()).toEqual([]);
        h.grid.remove(client);
        h.fell(ATTACKER);
        await settled();
        expect(h.keys()).toEqual(['guard-failed']);
        expect(h.completeMission).not.toHaveBeenCalled();
        expect(h.queue).not.toHaveBeenCalled();
        expect(h.objectives()).not.toContain(true);
        expect(h.wire.state.completedMissions).toEqual([]);
    });

    it.each([['the attacker first', [ATTACKER, ESCORT]], ['the client first', [ESCORT, ATTACKER]]])(
        'both felled by one strike, %s: the job is not done', async (_order, order) => {
            const h = floorOf({ party });
            await h.stage();
            h.lines.length = 0;
            // In a party the strike's own reports wait for it (`holdStrikeReports`).
            const held: (() => void)[] = [];
            const sync = (h.scene as unknown as { floorSync: Record<string, (...args: never[]) => void> }).floorSync;
            const live = { ...sync };
            for (const report of ['reportEnemyDefeated', 'reportMissionCompleted']) {
                sync[report] = (...args) => void held.push(() => live[report](...args));
            }
            for (const id of order) h.fell(id);
            Object.assign(sync, live);
            for (const report of held) report();
            await settled();
            expect(h.keys()).toEqual(['guard-failed']);
            expect(h.completeMission).not.toHaveBeenCalled();
            expect(h.wire.state.completedMissions).toEqual([]);
        },
    );

    it('a Reviver Seed puts the job back: with the attacker standing it goes on, with it down it is done', async () => {
        for (const attackerFell of [false, true]) {
            const h = floorOf({ party });
            await h.stage();
            const client = h.body(ESCORT)!;
            if (attackerFell) h.fell(ATTACKER);
            h.fell(ESCORT);
            await settled();
            expect(h.completeMission).not.toHaveBeenCalled();
            client.stats.hp = 20;
            call(h.scene, 'escortRevived', client);
            await settled();
            if (!attackerFell) {
                expect(h.completeMission).not.toHaveBeenCalled();
                expect(h.unfinished()).toEqual([guard]);
                h.fell(ATTACKER);
                await settled();
            }
            expect(h.completeMission).toHaveBeenCalledExactlyOnceWith(guard.id, { escorted: true });
        }
    });

    it('leaving with the attacker standing ends the attempt, and the deeper floor completes nothing', async () => {
        const h = floorOf({ party });
        await h.stage();
        h.lines.length = 0;
        call(h.scene, 'leaveGuardedClients');
        expect(h.lines).toEqual([{ key: `${LINE}guard-failed`, params: { name: 'Pichu' } }]);

        const below = floorOf({ party, floor: FLOOR + 1 });
        await below.stage();
        expect(below.body(ESCORT)).toBeUndefined();
        expect(below.body(ATTACKER)).toBeUndefined();
        expect(below.lines).toEqual([]);
        expect(below.completeMission).not.toHaveBeenCalled();
        expect(below.wire.reported).toEqual([]);
        expect(below.carry.size).toBe(0);
        call(below.scene, 'leaveGuardedClients');
        expect(below.lines).toEqual([]);
    });

    it('a detour off its floor, which keeps the floor number, is leaving it too', async () => {
        const h = floorOf({ party, secretRoom: true });
        await h.stage();
        expect(h.body(ESCORT)).toBeUndefined();
        expect(h.body(ATTACKER)).toBeUndefined();
        expect(h.lines).toEqual([]);
        expect(h.completeMission).not.toHaveBeenCalled();
        expect(h.wire.reported).toEqual([]);
    });

    it.each([['no tile for it', 'tile'], ['no body for it', 'body']])(
        'an attacker that cannot be placed (%s) completes on arrival, like a plain escort', async (_why, missing) => {
            const h = floorOf({ party, noTile: missing === 'tile' });
            if (missing === 'body') {
                h.loadPokemon.mockImplementation(async (...args) => (args[2] === 'Zubat' ? null : {}));
            }
            await h.stage();
            expect(h.keys()).toEqual(['escort-arrived', 'escort-complete']);
            expect(h.completeMission).toHaveBeenCalledExactlyOnceWith(guard.id, { escorted: true });
            expect(h.queue).toHaveBeenCalledExactlyOnceWith('done', guard.id);
            expect(h.body(ESCORT)).toBeUndefined();
            expect(h.unfinished()).toEqual([]);
        },
    );

    it('a client that cannot be placed has arrived all the same', async () => {
        const h = floorOf({ party });
        h.loadPokemon.mockResolvedValue(null);
        await h.stage();
        expect(h.keys()).toEqual(['escort-arrived', 'escort-complete']);
        expect(h.completeMission).toHaveBeenCalledOnce();
    });

    it('a client that fell on the way down brings no attacker, but the tile is drawn as on every screen', async () => {
        const h = floorOf({ party, carried: null });
        await h.stage();
        expect(h.engine.getAllEnemies()).toEqual([]);
        expect(h.lines).toEqual([]);
        expect(h.findFreeMissionTile).toHaveBeenCalledOnce();
        expect(h.unfinished()).toEqual([]);
    });

    it('walks along on the floors before its own', async () => {
        const h = floorOf({ party, floor: FLOOR - 1 });
        await h.stage();
        expect(h.body(ESCORT)?.stats.hp).toBe(9);
        expect(h.body(ATTACKER)).toBeUndefined();
        expect(h.lines).toEqual([]);
        expect(h.findFreeMissionTile).not.toHaveBeenCalled();
        call(h.scene, 'leaveGuardedClients');
        expect(h.lines).toEqual([]);
    });

    it('a leader switch on its floor stands the client back up and stages no second attacker', async () => {
        const h = floorOf({ party });
        await call(h.scene, 'spawnEscortClients', FLOOR, { sameFloor: true });
        await settled();
        expect(h.body(ESCORT)).toBeDefined();
        expect(h.engine.getAllEnemies()).toEqual([]);
        expect(h.lines).toEqual([]);
        expect(h.completeMission).not.toHaveBeenCalled();
    });
});

describe('a bodyguard job in a party', () => {
    it("a helper's job is completed for the party and written by its owner only", async () => {
        const h = floorOf({ party: 'host', doc: false });
        await h.stage();
        h.fell(ATTACKER);
        await settled();
        expect(h.wire.state.completedMissions).toEqual([guard.id]);
        expect(h.completeMission).not.toHaveBeenCalled();
        expect(h.queue).toHaveBeenCalledExactlyOnceWith('done', guard.id);
        expect(h.body(ESCORT)).toBeUndefined();
    });

    it("a guest's trap KO is the host's to judge, even with the client's body missing here", async () => {
        const h = floorOf({ party: 'guest' });
        await h.stage();
        h.lines.length = 0;
        h.grid.remove(h.body(ESCORT)!);
        h.fell(ATTACKER);
        await settled();
        expect(h.wire.reported).toEqual([guard.id]);
        expect(h.wire.state.completedMissions).toEqual([guard.id]);
        expect(h.completeMission).toHaveBeenCalledOnce();
        expect(h.keys()).toEqual(['escort-arrived', 'escort-complete']);
    });

    it('a completion caught up on from an adopted floor takes the client off it, and asks nothing', async () => {
        const h = floorOf({ party: 'guest' });
        await h.stage();
        call(h.scene, 'settleMissionCompletion', guard.id, false);
        expect(h.body(ESCORT)).toBeUndefined();
        expect(h.queue).not.toHaveBeenCalled();
    });

    it('a client hit in the moment before it leaves is not called a failure', async () => {
        const h = floorOf({ party: 'host' });
        await h.stage();
        // The host's log for a teammate's strike has half a second to land.
        const later: (() => void)[] = [];
        Object.assign(h.scene, {
            time: { now: 1000, delayedCall: (_ms: number, run: () => void) => void later.push(run) },
        });
        call(h.scene, 'noteStrikeLog', 500);
        h.lines.length = 0;
        call(h.scene, 'settleEscortCompletion', guard.id);
        await settled();
        expect(h.completeMission).toHaveBeenCalledOnce();
        expect(h.lines).toEqual([]);
        expect(h.body(ESCORT)).toBeDefined();
        h.fell(ESCORT);
        expect(h.lines).toEqual([]);
        for (const run of later) run();
        expect(h.keys()).toEqual(['escort-arrived', 'escort-complete']);
        expect(h.body(ESCORT)).toBeUndefined();
    });
});

describe.each(MODES)('a plain escort is as it was ($name)', ({ party }) => {
    const id = `escort-${plain.id}`;

    it('completes on arrival, is not placed, stages nobody and draws nothing', async () => {
        const h = floorOf({ party, mission: plain });
        await h.stage();
        expect(h.keys()).toEqual(['escort-arrived', 'escort-complete']);
        expect(h.completeMission).toHaveBeenCalledExactlyOnceWith(plain.id, { escorted: true });
        expect(h.queue).toHaveBeenCalledExactlyOnceWith('done', plain.id);
        expect(h.body(id)).toBeUndefined();
        expect(h.engine.getAllEnemies()).toEqual([]);
        expect(h.findFreeMissionTile).not.toHaveBeenCalled();
        expect(h.unfinished()).toEqual([]);
    });

    it('still completes past its floor, and says its own line when it falls on the way', async () => {
        const deep = floorOf({ party, mission: plain, floor: FLOOR + 1 });
        await deep.stage();
        expect(deep.keys()).toEqual(['escort-arrived', 'escort-complete']);

        const h = floorOf({ party, mission: plain, floor: FLOOR - 1 });
        await h.stage();
        h.fell(id);
        expect(h.keys()).toEqual(['escort-fallen']);
        expect(h.completeMission).not.toHaveBeenCalled();
    });

    it('a variant with no target is the plain job', async () => {
        const h = floorOf({ party, mission: { ...guard, target: undefined } });
        await h.stage();
        expect(h.keys()).toEqual(['escort-arrived', 'escort-complete']);
        expect(h.engine.getAllEnemies()).toEqual([]);
    });
});

describe('the stairs and a strike', () => {
    it('performFloorAdvance says the attempt is over before the floor goes, the boss floor included', async () => {
        for (const boss of [false, true]) {
            const h = floorOf();
            await h.stage();
            h.lines.length = 0;
            const order: string[] = [];
            const go = vi.fn(async () => void order.push(...h.keys(), 'gone'));
            Object.assign(h.scene, {
                battleSfx: { play: async () => undefined },
                advanceFloor: go,
                bossFloorController: { enterBossFloor: go },
                run: { isActive: () => true, isPit: () => false, onBossFloor: () => false, stairsLeadToBoss: () => boss },
            });
            Object.assign((h.scene as unknown as { dungeonState: object }).dungeonState, {
                getLootedTiles: () => [], getTrapUses: () => ({}),
            });
            Object.defineProperty(h.scene, 'bossFloor', { value: { enterBossFloor: go } });
            await call(h.scene, 'performFloorAdvance');
            expect(order).toEqual(['guard-failed', 'gone']);
        }
    });

    it("an area move's later target: the client leaves once that hit has landed, not before", async () => {
        const h = floorOf();
        await h.stage();
        h.lines.length = 0;
        const client = h.body(ESCORT)!;
        h.engine['areaHits'].beginStrike();
        h.engine.beginTargetHit(1);
        h.fell(ATTACKER);
        h.engine.endTargetHit(1, client, {} as never);
        const landed = h.engine['areaHits'].endStrike([]);
        await settled();
        expect(h.lines).toEqual([]);
        expect(h.body(ESCORT)).toBeDefined();
        await landed;
        await settled();
        expect(h.keys()).toEqual(['attacker-defeated', 'escort-arrived', 'escort-complete']);
        expect(h.body(ESCORT)).toBeUndefined();
        // Off the board on its feet, and out of any round still holding it.
        expect(client.stats.hp).toBe(0);
        expect(h.engine.faintedTeammates(h.engine['playerAdapter'])).toBe(0);
    });
});
