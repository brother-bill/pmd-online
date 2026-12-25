import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { DungeonRunService } from '../services/dungeon-run.service';
import { DungeonStateManager } from '../lib/dungeon-state';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import type { TurnEngine } from '../lib/turn-system/turn-engine';
import { EnemySpawner, isReplicatedEnemyId, type EnemyEntity } from '../lib/turn-system';
import { pitMiniBossId } from '../lib/pit-mini-boss';
import { BALANCE } from '../../../shared/config/balance.config';
import { TrapType } from '../../../shared/config/trap-table';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { GridPosition } from '../../../shared/types/grid';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { resetGameplayRng } from '../../../shared/lib/util/rng';
import { parkedRunResume } from '../services/parked-resume';
import type { PitMiniBossHost } from './pit-mini-boss';
import { PIT_ID } from '../../../shared/config/pit-config';
import { FakeDatabaseService } from '../../../core/services/sync/restore-db.testing';
import { dtefAtlasFrames, fakeTileScene } from '../../../../testing/dungeon-tile-scene.fake';

/**
 * A mini boss's floor through the scene (doc 103 §2.1): the real
 * `buildDungeon` and `initTurnSystem` over a hand-built stand-in, on a real
 * run service. What it does once it stands is `pit-mini-boss.spec.ts`, and
 * which floors have one is `pit-config.spec.ts`.
 */
type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name];

const RUN_SEED = 7;

describe('a mini boss\'s floor in the scene (doc 103 §2.1)', () => {
    const miniSwitch: { enabled: boolean } = BALANCE.pitMiniBoss;
    const shipped = miniSwitch.enabled;
    let run: DungeonRunService;
    let store: DungeonTurnStore;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
        store = TestBed.inject(DungeonTurnStore);
        miniSwitch.enabled = true;
        vi.spyOn(console, 'info').mockImplementation(() => undefined);
        const sprite = () => ({ x: 0, y: 0, destroy: vi.fn(), setPosition: vi.fn(), setDepth: vi.fn() });
        vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockImplementation(() => ({ sprite: sprite(), shadow: sprite() }) as never);
        vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined as never);
        vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
    });
    afterEach(() => {
        miniSwitch.enabled = shipped;
        vi.restoreAllMocks();
        resetGameplayRng();
    });

    /** Floor `floor` of a Pit run, built as the scene builds it and stopped once its foes stand. */
    async function arrive(floor: number, opts: { down?: boolean; seed?: number } = {}) {
        store.startDungeon();
        run.startPitRun(opts.seed ?? RUN_SEED);
        run.pitAdvanceTo(floor);
        while (store.floorNumber() < floor) store.advanceFloor();
        if (opts.down) run.noteBossTaken(floor);
        const state = new DungeonStateManager();
        const traps = vi.spyOn(state, 'setTrapSalt');
        vi.spyOn(EnemySpawner, 'spawnEnemies').mockResolvedValue([]);
        const lines: string[] = [];
        vi.spyOn(store, 'addMessage').mockImplementation(((key: string) => void lines.push(key)) as never);
        const scene: Record<string, unknown> = Object.assign(
            Object.create(DungeonScene.prototype) as object,
            fakeTileScene('atlas', dtefAtlasFrames()).scene as unknown as object,
            {
                run,
                sceneVisit: {},
                currentMapName: run.dungeon()!.tileset,
                dungeonState: state,
                dungeonTurnStore: store,
                logger: { info: vi.fn(), debug: vi.fn() },
                bazaarStalls: [],
                bazaarStallSprites: [],
                shopCarpetSprites: [],
                clearTutorialCoach: vi.fn(),
                dungeonLoader: {
                    loadOrStandIn: async (_scene: unknown, mapName: string) => ({ mapName }),
                    loadedNames: () => [],
                    atlasKey: () => 'atlas',
                    unloadAllExcept: vi.fn(),
                },
                placeStairSprites: vi.fn(),
                drawVisibleTraps: vi.fn(),
                drawShopCarpet: vi.fn(),
                crashReports: { reportRejection: () => () => undefined },
                floorSync: { sharedEnemyRoster: () => null },
                session: { updateLocalStatus: vi.fn(), isActive: () => false },
                nameText: (key: string) => key,
                saveService: { wasBossTaken: async () => false, getProfile: async () => ({ rankPoints: 0 }) },
                pokemonLoader: { loadPokemon: async () => ({}) },
            },
        );
        await (method('buildDungeon').call(scene, scene['currentMapName'], floor) as Promise<void>);
        const entrance = method('builtFloorSpawn').call(scene) as GridPosition;
        scene['mpSeededSpawn'] = entrance;
        Object.assign(scene, {
            player: { currentGridPosition: { ...entrance }, defaultMoveName: 'Tackle', setTerrainPolicy: vi.fn() },
            leaderEntry: {
                id: 'r1', species: 'Pikachu', dexNo: 25, level: 5, xp: 0, moves: ['Thunder Shock'], heldItem: null, partySlot: 0,
            } as unknown as PmdRosterEntry,
            currentPokemonId: '0025',
            appearance: { bind: async () => () => undefined },
            carriedEgg: { itemBindings: async () => [] },
            dungeonActionService: {},
            musicService: { play: vi.fn(async () => undefined), stop: vi.fn(), current: () => null },
            allyCarry: new Map(),
            activeMissions: [],
            enemies: [],
            shinySightings: { reset: vi.fn() },
            testApi: { registerTurnEngine: vi.fn() },
            partySpawnReservation: () => undefined,
            spawnPartyAllies: vi.fn(async () => undefined),
            maybeArmGraypatch: vi.fn(async () => undefined),
            // The next stage after the mini boss: the floor goes, and the build stops
            wireLeavingQuestions: vi.fn(),
            spawnShopkeeper: vi.fn(async () => { scene['playerAdapter'] = undefined; }),
            spawnBazaarKeepers: vi.fn(async () => undefined),
            rollFloorWeather: vi.fn(),
        });
        await (method('initTurnSystem').call(scene, entrance.x, entrance.y, false) as Promise<void>);
        const engine = scene['turnEngine'] as TurnEngine;
        const exit = method('floorExitTile').call(scene) as GridPosition;
        const roomAt = (at: GridPosition) => method('roomIndexAt').call(scene, at) as number;
        return {
            engine, lines, exit, state,
            boss: engine.getAllEnemies()[0] as EnemyEntity | undefined,
            besideStairs: (at: GridPosition) => roomAt(at) === roomAt(exit),
            pitfalls: (traps.mock.lastCall![1] as string[]).includes(TrapType.Pitfall),
            foes: method('floorFoes').call(scene) as { species: string }[],
        };
    }

    it('stands one of the floor\'s own by the stairs, which stay shut, and lays no Pitfall', async () => {
        const floor = await arrive(10);
        const boss = floor.boss!;
        expect(boss.id).toBe(pitMiniBossId(10));
        expect(isReplicatedEnemyId(boss.id)).toBe(true);
        expect((await run.buildEnemyPool(10)).map(entry => entry.name)).toContain(boss.speciesName);
        expect(floor.besideStairs(boss.position)).toBe(true);
        expect(boss.position).not.toEqual(floor.exit);
        expect(floor.engine.stairsGuard?.()).toMatchObject({ name: boss.speciesName });
        expect(floor.lines).toContain('dungeon.log.floor.mini-boss');
        expect(floor.pitfalls).toBe(false);
        // …and a teammate's client knows what a kill of it may pay
        expect(floor.foes.some(foe => foe.species === boss.speciesName)).toBe(true);
    });

    it('is the same Pokémon on the same tile for every client of a run', async () => {
        for (const at of [20, 60, 120]) {
            const [one, other] = [await arrive(at), await arrive(at)];
            expect(one.boss).toBeDefined();
            expect([other.boss!.speciesName, other.boss!.position]).toEqual([one.boss!.speciesName, one.boss!.position]);
        }
    });

    it('is gone from a floor it already fell on, and the stairs are open', async () => {
        const floor = await arrive(10, { down: true });
        expect(floor.boss).toBeUndefined();
        expect(floor.engine.stairsGuard?.() ?? null).toBeNull();
        expect(floor.lines).not.toContain('dungeon.log.floor.mini-boss');
    });

    it('no other floor has one, nor any with the switch off', async () => {
        for (const [floor, enabled] of [[9, true], [11, true], [10, false]] as const) {
            miniSwitch.enabled = enabled;
            const built = await arrive(floor);
            expect(built.boss, `floor ${floor}`).toBeUndefined();
            expect(built.engine.stairsGuard).toBeUndefined();
            expect(built.pitfalls).toBe(true);
        }
    });

    it('its fall is one save: the item stays, the floor is marked, and a resume finds it down (§6)', async () => {
        const db = new FakeDatabaseService();
        const marked: unknown[] = [];
        store.startDungeon();
        run.startPitRun(RUN_SEED);
        run.pitAdvanceTo(10);
        while (store.floorNumber() < 10) store.advanceFloor();
        store.addToInventory('oran_berry', 3);
        store.markFloorArrival({ oran_berry: 3 });
        // Found on this floor, so still the stairs' to keep (`floor-gains.ts`)
        store.addToInventory('apple_red', 1);
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            run, db, dungeonTurnStore: store, dungeonState: new DungeonStateManager(),
            snapshotPartyVitals: () => [], pitPartyToSave: () => ({}),
            pickupSfx: { pickedUp: vi.fn() },
            saveService: { noteBossTaken: async (...boss: unknown[]) => void marked.push(boss) },
            crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        });
        const host = (DungeonScene as unknown as { pitMiniBossHost(scene: unknown): PitMiniBossHost }).pitMiniBossHost(scene);
        expect(host.running()).toBe(true);
        host.markDown();
        expect(host.keepItem('sitrus_berry', 2)).toBe(true);
        host.park();
        // The party went on before the save was down: the mark is floor 10's
        store.advanceFloor();
        await vi.waitFor(() => expect(marked).toHaveLength(1));

        const row = (await db.getRunState(PIT_ID))!;
        expect(row).toMatchObject({ dungeonId: PIT_ID, floorNumber: 10, bossTakenFloor: 10 });
        expect(row.inventory.map(({ itemKey, count }) => [itemKey, count])).toEqual([['oran_berry', 3], ['sitrus_berry', 2]]);
        expect(marked[0]).toEqual([{ dungeonId: PIT_ID, runSeed: run.runSeed(), coatSalt: run.coatSalt(), floor: 10 }, true]);

        const again = TestBed.runInInjectionContext(() => new DungeonRunService());
        again.startPitRun(row.runSeed);
        again.setResume(parkedRunResume(row, row.floorNumber));
        expect(again.miniBossDown(10)).toBe(true);
        // A bag with no room says so, and changes nothing
        store.setBagCap(3);
        expect(host.keepItem('max_elixir', 1)).toBe(false);
        expect(store.looseCount('max_elixir')).toBe(0);
    });
});
