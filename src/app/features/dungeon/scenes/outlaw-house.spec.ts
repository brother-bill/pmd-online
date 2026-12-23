import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mission } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import type { PokemonConfig } from '../../../shared/config/pokemon.config';
import { AppEvents, EventBus } from '../../../shared/events';
import { NEUTRAL_LOOT_KEY } from '../../../shared/lib/items/floor-loot-pool';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data/pmd-species-adapter';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { gameplayRng, resetGameplayRng, seedGameplayRng } from '../../../shared/lib/util/rng';
import type { GridPosition } from '../../../shared/types/grid';
import { DungeonGenerator } from '../lib/dungeon-generator/dungeon-generator';
import { DungeonStateManager } from '../lib/dungeon-state';
import { createEntityStats } from '../lib/turn-system';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import type { EnemyEntity } from '../lib/turn-system/enemy-entity';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import type { DungeonEntity, TurnEngineContext } from '../lib/turn-system/entity-types';
import { TileInteractionHandler } from '../lib/turn-system/tile-interaction-handler';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { DungeonScene } from './dungeon.scene';

/**
 * The monster house outlaw and its ambush (#7152): the outlaw's floor gets a
 * Monster House around it, and the shipped ambush does the rest. Generated
 * floors, a real `DungeonStateManager`, `TileInteractionHandler`,
 * `TurnEngine` and wave spawner, and the scene's own staging, trigger and
 * defeat handlers over a stand-in. Which room is chosen, and when none is,
 * is `lib/missions/outlaw-room.spec.ts`.
 */
const ROUTE: PokemonConfig[] = ['Pidgey', 'Rattata', 'Geodude']
    .map(name => ({ id: getPMDSpriteInfo(name).spriteId, name }));

const MISSION: Mission = {
    id: 'daily-gang',
    kind: 'daily',
    type: 'defeat-outlaw',
    variant: 'monster-house',
    dungeonId: 'tiny-woods',
    targetFloor: 1,
    client: 'Bidoof',
    target: 'Meowth',
    difficulty: 1,
    reward: { money: 100, rp: 10 },
};

type Seat = 'solo' | 'host' | 'puppet';
type Floor = ReturnType<typeof generate>;

const call = (scene: object, method: string, ...args: unknown[]) =>
    (DungeonScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[method].apply(scene, args);

function generate(seed: number, dungeonLevel: number) {
    const { result } = DungeonGenerator.generateReachableFloor({ storeAllSteps: false, seed, dungeonLevel });
    const step = result.generationSteps[result.generationSteps.length - 1];
    const info = step.dungeon_generation_info;
    return {
        seed, result, tiles: step.dungeon_data.list_tiles, house: step.floor_generation_status.has_monster_house,
        spawn: { x: info.player_spawn_x, y: info.player_spawn_y },
    };
}
function floorWhere(house: boolean): Floor {
    for (let seed = 1; seed <= 200; seed++) {
        const floor = generate(seed, 20);
        if (floor.house === house && new Set(floor.tiles.flat().map(tile => tile.room_index)).size > 4) return floor;
    }
    throw new Error('no such floor in 200 seeds');
}
const PLAIN = floorWhere(false);
const HOUSED = floorWhere(true);

/** One client on `floor`. */
function client(floor: Floor, seat: Seat = 'solo', missions: Mission[] = [MISSION]) {
    seedGameplayRng(floor.seed);
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    const state = new DungeonStateManager();
    state.processGenerationResult(floor.tiles, NEUTRAL_LOOT_KEY);
    const grid = new EntityGrid();
    const leader = {
        id: 'player', speciesName: 'Machop', pokemonId: '0066', position: { ...floor.spawn }, direction: 'right',
        stats: createEntityStats('Machop', 5), moves: [], isPlayer: true, isAlly: false, statuses: [], heldItem: null,
        lockInput: () => undefined, destroy: () => undefined,
    } as unknown as DungeonEntity;
    grid.add(leader);
    const loader = { loadPokemon: async () => ({}) };
    const engine = new TurnEngine(store, grid, {} as never, leader as never, state);
    engine.setSpawnerContext({} as never, floor.tiles, loader as never, ROUTE);
    engine.puppetEnemyPhase = () => seat === 'puppet';
    const pour = vi.spyOn(engine, 'springMonsterHouseWave');
    const lines: string[] = [];
    vi.spyOn(store, 'addMessage').mockImplementation(((key: string) => void lines.push(key)) as never);
    const handlers = new Map<string, (data: unknown) => void>();
    const completeMission = vi.fn().mockResolvedValue(undefined);
    const reportMissionCompleted = vi.fn();
    const findFreeMissionTile = vi.fn(() => call(scene, 'findFreeMissionTile') as GridPosition | null);
    const scene: object = Object.assign(Object.create(DungeonScene.prototype) as object, {
        activeMissions: missions.map(mission => ({ mission, doc: { id: mission.id, status: 'accepted', progress: {} } })),
        sharedMissionsDone: new Set<string>(),
        missionClientTiles: new Map(), missionClientSprites: new Map(), missionItemTiles: new Map(),
        floorObjectiveIds: new Set<string>(),
        dungeonGenerationResult: floor.result,
        mpSeededSpawn: { ...floor.spawn },
        dungeonState: state, dungeonTurnStore: store,
        entityGrid: grid, playerAdapter: leader, turnEngine: engine, enemies: [] as EnemyEntity[],
        run: { isActive: () => true, enemyLevelFor: () => 12, floorSeed: () => floor.seed, isSeeded: () => false },
        pokemonLoader: loader,
        findFreeMissionTile,
        spawnEscortClients: async () => undefined,
        spawnStoryGuest: async () => undefined,
        // ── the ambush's presentation ──
        flashCamera: vi.fn(), musicService: { play: vi.fn() }, dropInAmbusher: vi.fn(),
        // ── the handlers ──
        onBus: (event: string, fn: (data: unknown) => void) => void handlers.set(event, fn),
        events: { on: () => undefined, once: () => undefined },
        input: { keyboard: undefined },
        debugTools: { canUseDevTools: () => false, isOn: () => false },
        session: { isActive: () => seat !== 'solo', updateLocalStatus: () => undefined },
        floorSync: {
            isHosting: () => seat === 'host', reportMissionCompleted, reportEnemyDefeated: vi.fn(),
            stopFloor: vi.fn(), takeUnsentItems: () => [], reportStairsWait: vi.fn(),
        },
        creditedDefeats: new Set<string>(), wasPlayerKill: () => true,
        saveService: { completeMission },
        noteShinyKnockedOut: () => undefined, markMissionObjectiveDone: vi.fn(),
        testApi: { registerTurnEngine: vi.fn(), registerBossArenaAmbienceReader: vi.fn() },
        peerMirrors: new Map(), shopCarpetSprites: [], bazaarStallSprites: [],
    });
    call(scene, 'setupEventHandlers');
    const steps = new TileInteractionHandler(state, store);
    const settled = () => vi.waitFor(() => expect((scene as { monsterHousePouring?: boolean }).monsterHousePouring).not.toBe(true));
    return {
        scene, state, leader, pour, lines, handlers, findFreeMissionTile, completeMission, reportMissionCompleted, settled,
        stage: () => call(scene, 'spawnMissionObjectives') as Promise<void>,
        outlaw: (mission = MISSION) => engine.getAllEnemies().find(e => e.id === `outlaw-${mission.id}`) as EnemyEntity,
        wave: () => engine.getAllEnemies().filter(e => e.id.startsWith('enemy-mh')),
        /** The leader of this client steps onto `at`, its scene hearing the bus. */
        step: async (at: GridPosition) => {
            const bus = vi.spyOn(EventBus, 'emit').mockImplementation(((event: string, data: unknown) => {
                handlers.get(event)?.(data);
                return true;
            }) as never);
            steps.checkTile(leader, at, { addMessage: (key: string) => void lines.push(key) } as unknown as TurnEngineContext);
            bus.mockRestore();
            await settled();
        },
        /** A teammate's step reaches this client. */
        peerStep: async (at: GridPosition) => {
            call(scene, 'checkPeerMonsterHouse', at.x, at.y);
            await settled();
        },
    };
}

const HOUSE_LINE = 'dungeon.log.tile.monster-house';
const said = (lines: string[], key: string) => lines.filter(line => line === key).length;
const doorway = (c: ReturnType<typeof client>) => c.state.getMonsterHouseTiles()
    .find(at => at.x !== c.outlaw().position.x || at.y !== c.outlaw().position.y)!;

beforeEach(() => {
    TestBed.configureTestingModule({});
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockReturnValue({
        sprite: { destroy: () => undefined }, shadow: { destroy: () => undefined },
    } as never);
    vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined);
    vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
});
afterEach(() => {
    vi.restoreAllMocks();
    resetGameplayRng();
});

describe('staging the outlaw and its house', () => {
    it('arms the room it stands in on arrival, and says a gang is here', async () => {
        const c = client(PLAIN);
        expect(c.state.hasMonsterHouse()).toBe(false);
        await c.stage();
        expect(c.state.monsterHouseArmed()).toBe(true);
        expect(c.state.isMonsterHouseAt(c.outlaw().position.x, c.outlaw().position.y)).toBe(true);
        expect(c.state.isMonsterHouseAt(PLAIN.spawn.x, PLAIN.spawn.y)).toBe(false);
        expect(c.lines).toEqual(['dungeon.log.mission.gang-here']);
        expect(c.wave()).toEqual([]);
        expect(c.pour).not.toHaveBeenCalled();
    });

    it('draws one tile and nothing else from the gameplay stream', async () => {
        const after = async (variant: Mission['variant']) => {
            const c = client(PLAIN, 'solo', [{ ...MISSION, variant }]);
            await c.stage();
            expect(c.findFreeMissionTile).toHaveBeenCalledOnce();
            return gameplayRng();
        };
        expect(await after('monster-house')).toBe(await after(undefined));
    });

    it('two clients that each stage the floor choose the same room and the same tile', async () => {
        // One after the other: this worker has one gameplay stream, and
        // `client` seeds it as each player's own floor build does.
        const host = client(PLAIN, 'host');
        await host.stage();
        const puppet = client(PLAIN, 'puppet');
        // The follower's own leader stands on its ring tile, not the seeded one.
        puppet.leader.position = { x: PLAIN.spawn.x + 1, y: PLAIN.spawn.y };
        await puppet.stage();
        expect(puppet.state.getMonsterHouseTiles()).toEqual(host.state.getMonsterHouseTiles());
        expect(puppet.outlaw().position).toEqual(host.outlaw().position);
    });

    it('a house the generator built is the one it waits in, and nothing is marked', async () => {
        const c = client(HOUSED);
        const built = c.state.getMonsterHouseTiles();
        const markHouse = vi.spyOn(c.state, 'markMonsterHouse');
        await c.stage();
        expect(markHouse).not.toHaveBeenCalled();
        expect(c.state.getMonsterHouseTiles()).toEqual(built);
        expect(built).toContainEqual(c.outlaw().position);
        expect(c.lines).toEqual(['dungeon.log.mission.gang-here']);
    });

    it('a house already sprung when the outlaw is staged stays sprung', async () => {
        const c = client(HOUSED);
        c.state.springMonsterHouse();
        await c.stage();
        expect(c.state.monsterHouseArmed()).toBe(false);
    });

    it('no room fits: an ordinary outlaw on the drawn tile, no house, and the job can still be done', async () => {
        const c = client(PLAIN);
        const oneRoom = PLAIN.tiles.map(column => column.map(tile => ({ ...tile, room_index: 0xff })));
        Object.assign(c.scene, {
            dungeonGenerationResult: { generationSteps: [{ dungeon_data: { list_tiles: oneRoom } }] },
        });
        await c.stage();
        expect(c.state.hasMonsterHouse()).toBe(false);
        expect(c.outlaw().position).toEqual(c.findFreeMissionTile.mock.results[0].value);
        expect(c.lines).toEqual(['dungeon.log.mission.outlaw-here']);
        c.handlers.get(AppEvents.ENTITY_DEFEATED)!({ entityId: c.outlaw().id, defeatedBy: 'player' });
        expect(c.completeMission).toHaveBeenCalledExactlyOnceWith(MISSION.id, { defeated: true });
    });

    it('two gangs on one floor share the one house, on two tiles', async () => {
        const second = { ...MISSION, id: 'daily-gang-2', target: 'Ekans' };
        const c = client(PLAIN, 'solo', [MISSION, second]);
        await c.stage();
        const [a, b] = [c.outlaw().position, c.outlaw(second).position];
        expect(c.state.isMonsterHouseAt(b.x, b.y)).toBe(true);
        expect(b).not.toEqual(a);
    });

    it('any other outlaw lays no house', async () => {
        for (const variant of [undefined, 'thief', 'impostor'] as const) {
            const c = client(PLAIN, 'solo', [{ ...MISSION, variant }]);
            await c.stage();
            expect(c.state.hasMonsterHouse()).toBe(false);
        }
    });
});

describe('the ambush', () => {
    it('drops once, when the leader enters the room', async () => {
        const c = client(PLAIN);
        await c.stage();
        await c.step(PLAIN.spawn);
        expect(c.state.monsterHouseArmed()).toBe(true);

        await c.step(doorway(c));
        expect(c.state.monsterHouseArmed()).toBe(false);
        const wave = c.wave();
        expect(wave).toHaveLength(BALANCE.monsterHouseWaveSize);
        for (const foe of wave) expect(c.state.isMonsterHouseAt(foe.position.x, foe.position.y)).toBe(true);

        await c.step(c.state.getMonsterHouseTiles()[1]);
        expect(c.pour).toHaveBeenCalledOnce();
        expect(c.wave()).toEqual(wave);
        expect(said(c.lines, HOUSE_LINE)).toBe(1);
    });

    it("the host pours for a teammate's step; a puppet never pours, on its own step or a teammate's", async () => {
        const host = client(PLAIN, 'host');
        await host.stage();
        await host.peerStep(doorway(host));
        await host.peerStep(doorway(host));
        expect(host.pour).toHaveBeenCalledOnce();
        expect(host.wave()).toHaveLength(BALANCE.monsterHouseWaveSize);

        for (const move of ['step', 'peerStep'] as const) {
            const puppet = client(PLAIN, 'puppet');
            await puppet.stage();
            await puppet[move](doorway(puppet));
            expect(puppet.state.monsterHouseArmed()).toBe(false);
            expect(said(puppet.lines, HOUSE_LINE)).toBe(1);
            expect(puppet.pour).not.toHaveBeenCalled();
            expect(puppet.wave()).toEqual([]);
        }
    });
});

describe('finishing the job', () => {
    it.each<Seat>(['solo', 'host', 'puppet'])('%s: the outlaw down is the job done, with the wave still standing', async seat => {
        const c = client(PLAIN, seat);
        await c.stage();
        await c.step(doorway(c));
        if (seat !== 'puppet') expect(c.wave().every(foe => foe.stats.hp > 0)).toBe(true);
        const defeated = c.handlers.get(AppEvents.ENTITY_DEFEATED)!;
        const [grunt] = c.wave();
        if (grunt) defeated({ entityId: grunt.id, defeatedBy: 'player' });
        expect(c.completeMission).not.toHaveBeenCalled();
        expect(c.reportMissionCompleted).not.toHaveBeenCalled();

        defeated({ entityId: c.outlaw().id, defeatedBy: 'player' });
        if (seat === 'solo') expect(c.completeMission).toHaveBeenCalledExactlyOnceWith(MISSION.id, { defeated: true });
        else expect(c.reportMissionCompleted).toHaveBeenCalledExactlyOnceWith(MISSION.id);
    });
});

describe('the house and its floor', () => {
    it("a leader switch's teardown keeps a sprung house sprung, and a waiting one armed", async () => {
        // The rebuild stages no mission again: `same-floor-rebuild.spec.ts`.
        for (const sprung of [true, false]) {
            const c = client(PLAIN);
            await c.stage();
            if (sprung) await c.step(doorway(c));
            const tiles = c.state.getMonsterHouseTiles();
            call(c.scene, 'cleanupTurnSystem', true, true, true);
            expect(c.state.monsterHouseArmed()).toBe(!sprung);
            expect(c.state.getMonsterHouseTiles()).toEqual(tiles);
        }
    });

    it('leaving the floor clears it, and the next floor stages none', async () => {
        const c = client(PLAIN);
        await c.stage();
        call(c.scene, 'cleanupTurnSystem', true);
        c.state.processGenerationResult(PLAIN.tiles, NEUTRAL_LOOT_KEY);
        expect(c.state.hasMonsterHouse()).toBe(false);
        (c.scene as { dungeonTurnStore: DungeonTurnStore }).dungeonTurnStore.advanceFloor();
        await c.stage();
        expect(c.state.hasMonsterHouse()).toBe(false);
    });
});
