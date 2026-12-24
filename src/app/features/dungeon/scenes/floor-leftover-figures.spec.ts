import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import { RemotePeerEntity } from '../lib/turn-system/remote-peer-entity';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { EnemyLiveState, EscortLiveState } from '../../multiplayer/lib/floor-state';

/**
 * Discord report 2026-12-24: "Pokemon silhouettes you cannot interact with
 * showing up in multiplayer dungeons carrying over several floors until the
 * run ends". The scene lives for the whole run, so a body that leaves every
 * list with its sprite still up stands there, untouchable, until the run is
 * over. These count the sprites still on the scene against the bodies the
 * floor has, over the real engine, grid and entities; only the drawing is
 * faked.
 */

const call = (scene: object, method: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[method].apply(scene, args);

const FOE = 'enemy-0';

/** Every sprite made and not destroyed. */
const drawn = new Set<object>();

function part(x: number, y: number) {
    const sprite = {
        x, y, scene: {} as object | undefined, anims: {},
        setPosition: vi.fn(), setAlpha: vi.fn(),
        destroy: () => {
            sprite.scene = undefined;
            drawn.delete(sprite);
        },
    };
    return sprite;
}

function guest() {
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    const grid = new EntityGrid();
    const leader = {
        id: 'player', speciesName: 'Pikachu', pokemonId: '0025', position: { x: 1, y: 1 }, direction: 'down',
        stats: createEntityStats('Pikachu', 10), moves: ['Tackle'], isPlayer: true, isAlly: false, statuses: [],
        lockInput: vi.fn(), destroy: vi.fn(),
    } as unknown as DungeonEntity;
    grid.add(leader);
    const engine = new TurnEngine(
        store, grid, { getTileAt: () => ({ type: 2, roomIndex: 0 }) } as never, leader as never, {} as never,
    );
    const shared = {
        enemies: {} as Record<string, EnemyLiveState>,
        defeated: [] as string[],
        escorts: {} as Record<string, EscortLiveState>,
    };
    const timers: (() => void)[] = [];
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        entityGrid: grid, playerAdapter: leader, turnEngine: engine, enemies: [] as EnemyEntity[],
        dungeonTurnStore: store,
        run: { isActive: () => true, floorSeed: () => 7, isSeeded: () => false },
        pokemonLoader: { loadPokemon: vi.fn(async () => ({})) },
        seededModifier: () => null,
        enemyBodiesLoading: new Set<string>(), enemyBodyRetryAt: new Map<string, number>(),
        enemyDriftStrikes: new Map<string, number>(), escortDriftStrikes: new Map<string, number>(),
        escortsLoading: new WeakMap(), faintingEnemies: new Map<string, DungeonEntity>(),
        strikeFaints: new Map<string, number>(), peerMirrors: new Map(),
        attackTimeline: { outcomeDelayMs: () => 500 },
        time: { now: 0, delayedCall: (_ms: number, run: () => void) => void timers.push(run) },
        tweens: { add: (config: { onComplete?: () => void }) => config.onComplete?.(), killTweensOf: vi.fn() },
        cameras: { main: undefined },
        session: { isActive: () => true, peers: () => [] },
        floorSync: {
            isHosting: () => false, defeatReportPending: () => false,
            sharedEnemyRoster: () => ({ hosting: false, enemies: shared.enemies, defeated: shared.defeated }),
            escortStates: () => shared.escorts,
            stopFloor: vi.fn(), takeUnsentItems: () => [], reportStairsWait: vi.fn(),
        },
        testApi: { registerTurnEngine: vi.fn(), registerBossArenaAmbienceReader: vi.fn() },
        stairsVote: null, waitingAtStairs: false, shopCarpetSprites: [], bazaarStallSprites: [],
    });
    const wild = (hp?: number) => {
        const stats = createEntityStats('Rattata', 5);
        if (hp !== undefined) stats.hp = hp;
        const body = new EnemyEntity(
            FOE, 'Rattata', '0019', { x: 5, y: 5 }, scene as never,
            new PMDAnimationDriver(scene as never, {} as never), stats, ['Tackle'],
        );
        engine.addEnemy(body);
        Object.assign(scene, { enemies: engine.getAllEnemies() });
        shared.enemies[FOE] = { pos: { x: 5, y: 5 }, dir: 'down', hp: stats.hp, species: 'Rattata', level: 5, shiny: false };
        return body;
    };
    const repair = () => call(
        scene, 'repairEnemyRoster', { hosting: false, enemies: shared.enemies, defeated: shared.defeated },
    ) as Promise<void>;
    return { scene, engine, grid, shared, timers, wild, repair, tearDown: () => call(scene, 'cleanupTurnSystem', true) };
}

beforeEach(() => {
    TestBed.configureTestingModule({});
    drawn.clear();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockImplementation((x: number, y: number) => {
        const sprites = { sprite: part(x, y), shadow: part(x, y) };
        drawn.add(sprites.sprite).add(sprites.shadow);
        return sprites as never;
    });
    vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined);
    vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
    vi.spyOn(PMDAnimationDriver.prototype, 'hasAnimation').mockReturnValue(false);
});
afterEach(() => vi.restoreAllMocks());

/** A body is its sprite and its shadow. */
const bodiesDrawn = () => drawn.size / 2;

describe('a foe at 0 HP whose defeat has not been ordered yet', () => {
    it('is not built a second time by the roster repair, so its defeat leaves nothing standing', async () => {
        const g = guest();
        g.wild();
        // The killing blow's HP reaches the guest first, the defeat after it.
        g.engine.setReplicatedEnemyHp(FOE, 0);
        g.shared.enemies[FOE] = { ...g.shared.enemies[FOE], hp: 0 };
        await g.repair();
        await g.repair();
        expect(bodiesDrawn()).toBe(1);

        delete g.shared.enemies[FOE];
        g.shared.defeated.push(FOE);
        call(g.scene, 'removeReplicatedEnemy', FOE, 'host');
        // The hit's delay, then the spin's steps, each its own timer
        await vi.waitFor(() => {
            for (const run of g.timers.splice(0)) run();
            expect(bodiesDrawn()).toBe(0);
        });
    });

    // The shared roster can hold a foe at 0 HP with no defeat ordered behind
    // it: Struggle's recoil did, to the end of the floor, until the host
    // reported it (`coop-world-faint.spec.ts`).
    it('never comes back while the shared roster still holds it at 0 HP', async () => {
        const g = guest();
        const body = g.wild(0);
        g.engine.removeEntity(body);
        for (let i = 0; i < 5; i++) await g.repair();
        expect(bodiesDrawn()).toBe(0);
        expect(g.engine.findEnemyBody(FOE)).toBeUndefined();
    });

    it('is replaced, not doubled, when the host has it standing', async () => {
        const g = guest();
        g.wild(0);
        g.shared.enemies[FOE] = { ...g.shared.enemies[FOE], hp: 9 };
        await g.repair();
        expect(bodiesDrawn()).toBe(1);
        expect(g.engine.getAllEnemies().map(e => [e.id, e.stats.hp])).toEqual([[FOE, 9]]);
    });

    it('goes with its floor', () => {
        const g = guest();
        g.wild(0);
        g.tearDown();
        expect(bodiesDrawn()).toBe(0);
    });
});

describe('bodies on their way in or out as the floor ends', () => {
    it("takes down a teammate's kill still waiting for its hit, and its late faint draws nothing", () => {
        const g = guest();
        const body = g.wild();
        call(g.scene, 'removeReplicatedEnemy', FOE, 'host');
        expect(bodiesDrawn()).toBe(1);
        g.tearDown();
        expect(bodiesDrawn()).toBe(0);
        const fade = vi.spyOn(body as unknown as { fadeOut(): Promise<void> }, 'fadeOut');
        expect(() => g.timers.splice(0).forEach(run => run())).not.toThrow();
        expect(fade).not.toHaveBeenCalled();
    });

    it('refuses a foe that arrives once the engine has halted', () => {
        const g = guest();
        g.tearDown();
        g.wild();
        expect(bodiesDrawn()).toBe(0);
    });
});

describe("a guest's copy of a shared escort", () => {
    const ID = 'escort-job';
    const live = (): EscortLiveState => ({
        escortId: ID, missionId: 'job', species: 'Bidoof', level: 5,
        pos: { x: 3, y: 4 }, dir: 'down', hp: 10, maxHp: 10, defeated: false,
    });
    const tick = (g: ReturnType<typeof guest>) => call(g.scene, 'reconcileReplicatedEscorts') as Promise<void>;
    const escorts = (g: ReturnType<typeof guest>) => g.grid.getAllAllies().filter(a => a.id === ID).length;

    it('waits for a taken tile without leaving a body behind each tick', async () => {
        const g = guest();
        g.shared.escorts[ID] = live();
        const foe = g.wild();
        g.grid.moveEntity(foe, { ...foe.position }, { x: 3, y: 4 });
        for (let i = 0; i < 4; i++) await tick(g);
        expect(escorts(g)).toBe(0);
        expect(bodiesDrawn()).toBe(1);

        g.grid.moveEntity(foe, { x: 3, y: 4 }, { x: 5, y: 5 });
        await tick(g);
        expect(escorts(g)).toBe(1);
        expect(bodiesDrawn()).toBe(2);
        g.tearDown();
        expect(bodiesDrawn()).toBe(0);
    });

    it("takes the tile from a teammate's mirror, which always yields", async () => {
        const g = guest();
        g.shared.escorts[ID] = live();
        g.grid.add(new RemotePeerEntity('host', 'Pikachu', 5, { x: 3, y: 4 }));
        await tick(g);
        expect(escorts(g)).toBe(1);
        expect(bodiesDrawn()).toBe(1);
    });
});
