import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { DungeonRunService } from '../services/dungeon-run.service';
import { DungeonStateManager } from '../lib/dungeon-state';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { EnemySpawner, isReplicatedEnemyId, type EnemyEntity } from '../lib/turn-system';
import { DungeonGenerator } from '../lib/dungeon-generator/dungeon-generator';
import type { PitRunOrder } from '@singularity/pmd-contracts';
import type { PitMiniArena } from '../lib/boss/pit-mini-arena';
import { pitMiniBossId } from '../lib/pit-mini-boss';
import { BALANCE } from '../../../shared/config/balance.config';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import type { GridPosition } from '../../../shared/types/grid';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { resetGameplayRng } from '../../../shared/lib/util/rng';
import { parkedRunResume } from '../services/parked-resume';
import type { PitMiniBossHost } from './pit-mini-boss';
import { PIT_ID } from '../../../shared/config/pit-config';
import { FakeDatabaseService } from '../../../core/services/sync/restore-db.testing';
import { dtefAtlasFrames, fakeTileScene } from '../../../../testing/dungeon-tile-scene.fake';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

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
/** Only a run in the order of a day has mini bosses. */
const ORDER = { pitDay: '2027-01-04', pitRule: 1 };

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
        const sprite = () => ({ scene: {}, x: 0, y: 0, destroy: vi.fn(), setPosition: vi.fn(), setDepth: vi.fn() });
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
    async function arrive(floor: number, opts: { down?: boolean; seed?: number; order?: PitRunOrder; whole?: { freshEntry: boolean } } = {}) {
        store.startDungeon();
        run.startPitRun(opts.seed ?? RUN_SEED, opts.order ?? ORDER);
        run.pitAdvanceTo(floor);
        while (store.floorNumber() < floor) store.advanceFloor();
        if (opts.down) run.noteBossTaken(floor);
        if (opts.whole?.freshEntry) run.setResume({ floor, belly: 100, inventory: [] });
        const state = new DungeonStateManager();
        const generate = vi.spyOn(DungeonGenerator, 'generateReachableFloor').mockClear();
        const wild = vi.spyOn(EnemySpawner, 'spawnEnemies').mockClear().mockResolvedValue([]);
        const lines: string[] = [];
        const stairs: string[] = [];
        const shouts: string[] = [];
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
                // The staircases drawn, by the object each is drawn as
                textures: { exists: () => true, get: () => ({ getFrameNames: () => [], has: () => true }) },
                objectManager: {
                    clear: () => void stairs.splice(0),
                    createObjectFromConfig: (_x: number, _y: number, key: string) => void stairs.push(key),
                    placeStairs: () => void stairs.push('stairs_down'),
                },
                drawVisibleTraps: vi.fn(),
                drawShopCarpet: vi.fn(),
                crashReports: { reportRejection: () => () => undefined },
                floorSync: { sharedEnemyRoster: () => null },
                session: { updateLocalStatus: vi.fn(), isActive: () => false, runExclusiveSets: () => [], publishExclusiveSet: vi.fn() },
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
            // The whole of it, up to the turn loop
            ...(opts.whole
                ? {
                      spawnShopkeeper: vi.fn(async () => undefined),
                      quicksaveRun: async () => true, revealFloor: async () => true, applySavedVitals: vi.fn(), wakeDownedOnNewFloor: vi.fn(),
                      wireEventHandlers: vi.fn(),
                      registerTutorialSkip: vi.fn(), carryBagIn: async () => undefined, guardSavedRun: async () => null,
                      openAcquisitionRun: vi.fn(), runDungeonName: () => 'The Pit', settleLootRound: async () => undefined,
                      megaHintsShown: new Set(), storyGuestHealed: new Set(),
                      chatBubbles: { show: (key: string) => void shouts.push(key) },
                      cameras: { main: { width: 1920 } },
                      time: { now: 0, delayedCall: vi.fn() },
                      trans: { instant: (key: string) => key },
                  }
                : {}),
        });
        if (opts.whole) vi.spyOn(TurnEngine.prototype, 'run').mockResolvedValue(undefined);
        const turnLimit = vi.spyOn(TurnEngine.prototype, 'setFloorTurnLimit');
        await (method('initTurnSystem').call(scene, entrance.x, entrance.y, opts.whole?.freshEntry ?? false) as Promise<void>);
        const engine = scene['turnEngine'] as TurnEngine;
        return {
            scene, engine, shouts, lines, state, stairs, entrance,
            arena: scene['secretRoom'] as PitMiniArena | undefined,
            boss: engine.getAllEnemies()[0] as EnemyEntity | undefined,
            generated: generate.mock.calls.length,
            wild: wild.mock.calls.length,
            spawnOptions: wild.mock.lastCall?.[5],
            weather: (scene['rollFloorWeather'] as ReturnType<typeof vi.fn>).mock.calls.length,
            turnLimit: turnLimit.mock.lastCall![0],
            foes: method('floorFoes').call(scene) as { species: string }[],
        };
    }

    it('is an arena of its own: nothing generated, lying about or wild on it, in the segment\'s tileset and weather', async () => {
        const floor = await arrive(10);
        expect([floor.generated, floor.wild]).toEqual([0, 0]);
        expect([floor.state.getItemLocations(), floor.state.getTrapLocations()]).toEqual([[], []]);
        expect(floor.engine.getAllEnemies()).toHaveLength(1);
        expect(floor.entrance).toEqual(floor.arena!.spawn);
        // The dungeon of floors 6 to 9, its look and its sky
        expect(run.floorTileset(10)).toBe(run.dungeon()!.tileset);
        expect(floor.scene['currentMapName']).toBe(run.dungeon()!.tileset);
        expect(floor.weather).toBe(1);
        // The Pit's clock runs, so nobody rests there without end
        expect(floor.turnLimit).toBe(BALANCE.pitFloorTurnLimit);
    });

    it('stands one of the floor\'s own before the stairs, which are locked until it falls', async () => {
        const floor = await arrive(10);
        const boss = floor.boss!;
        expect(boss.id).toBe(pitMiniBossId(10));
        expect(isReplicatedEnemyId(boss.id)).toBe(true);
        expect((await run.buildEnemyPool(10)).map(entry => entry.name)).toContain(boss.speciesName);
        expect(boss.position).toEqual(floor.arena!.boss);
        expect(floor.stairs).toEqual(['stairs_sealed']);
        expect(floor.engine.stairsGuard?.()).toMatchObject({ name: boss.speciesName });
        expect(floor.lines).toContain('dungeon.log.floor.mini-boss');
        // A teammate's client knows what a kill of it may pay
        expect(floor.foes.map(foe => foe.species)).toEqual([boss.speciesName]);
    });

    it('shouts once as the party comes down the stairs, over itself and in the log', async () => {
        const floor = await arrive(10, { whole: { freshEntry: false } });
        expect(floor.shouts).toEqual([pitMiniBossId(10)]);
        expect(floor.lines.filter(line => line === 'dungeon.log.boss.shout')).toHaveLength(1);
        // Nobody waits for it: the turns have started
        expect(TurnEngine.prototype.run).toHaveBeenCalledOnce();
    });

    it('does not shout again at a run resumed on its floor, or a member who joins there', async () => {
        const floor = await arrive(10, { whole: { freshEntry: true } });
        expect(floor.boss).toBeDefined();
        expect(floor.shouts).toEqual([]);
        expect(floor.lines).not.toContain('dungeon.log.boss.shout');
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
        expect(floor.stairs).toEqual(['stairs_down']);
        expect(floor.lines).not.toContain('dungeon.log.floor.mini-boss');
    });

    it('no other floor has one, nor any with the switch off', async () => {
        for (const [floor, enabled] of [[9, true], [11, true], [10, false]] as const) {
            miniSwitch.enabled = enabled;
            const built = await arrive(floor);
            expect(built.boss, `floor ${floor}`).toBeUndefined();
            expect(built.engine.stairsGuard).toBeUndefined();
            expect([built.arena, built.generated, built.wild]).toEqual([undefined, 1, 1]);
        }
    });

    describe('in the order of the day (doc 106 §3)', () => {
        it('an ordinary floor hands its strength to everything that spawns on it', async () => {
            const { spawnOptions } = await arrive(9);
            expect(spawnOptions?.strength).toEqual(run.foeStrengthOn(9, await run.buildEnemyPool(9)));
            expect(spawnOptions!.strength!.stats).not.toBe(1);
        });

        it('and to its mini boss', async () => {
            const { boss } = await arrive(10);
            expect(boss!.stats.strength).toEqual(run.foeStrengthOn(10, await run.buildEnemyPool(10)));
        });
    });

    it("gives nobody a strength in the main quest's order, and builds its tens as ordinary floors", async () => {
        for (const floor of [9, 10]) {
            const built = await arrive(floor, { order: {} });
            expect(built.spawnOptions?.strength).toBeUndefined();
            expect([built.boss, built.arena, built.generated, built.wild], `floor ${floor}`).toEqual([undefined, undefined, 1, 1]);
        }
    });

    it('its fall is one save: the item and the Poké stay, the floor is marked, and a resume finds it down (§6)', async () => {
        const db = new FakeDatabaseService();
        const marked: unknown[] = [];
        store.startDungeon();
        run.startPitRun(RUN_SEED, ORDER);
        run.pitAdvanceTo(10);
        while (store.floorNumber() < 10) store.advanceFloor();
        store.addToInventory('oran_berry', 3);
        store.earnRunMoney(120);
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
        host.earn(500);
        host.park();
        // The party went on before the save was down: the mark is floor 10's
        store.advanceFloor();
        await vi.waitFor(() => expect(marked).toHaveLength(1));

        const row = (await db.getRunState(PIT_ID))!;
        expect(row).toMatchObject({ dungeonId: PIT_ID, floorNumber: 10, bossTakenFloor: 10, money: 620 });
        expect(row.inventory.map(({ itemKey, count }) => [itemKey, count])).toEqual([['oran_berry', 3], ['sitrus_berry', 2]]);
        expect(marked[0]).toEqual([{ dungeonId: PIT_ID, runSeed: run.runSeed(), coatSalt: run.coatSalt(1), floor: 10 }, true]);

        const again = TestBed.runInInjectionContext(() => new DungeonRunService());
        again.startPitRun(row.runSeed, ORDER);
        again.setResume(parkedRunResume(row, row.floorNumber));
        expect(again.miniBossDown(10)).toBe(true);
        // A bag with no room says so, and changes nothing
        store.setBagCap(3);
        expect(host.keepItem('max_elixir', 1)).toBe(false);
        expect(store.looseCount('max_elixir')).toBe(0);
    });
});
