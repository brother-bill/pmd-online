import { TestBed } from '@angular/core/testing';
import Phaser from 'phaser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { DungeonRunService } from '../services/dungeon-run.service';
import { DungeonStateManager } from '../lib/dungeon-state';
import { DungeonGenerator } from '../lib/dungeon-generator/dungeon-generator';
import { floorWildSleepPercent } from '../lib/wild-sleep';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { EnemySpawner } from '../lib/turn-system';
import { BALANCE } from '../../../shared/config/balance.config';
import { isPitRestFloor, isPitRestockFloor, type PitRestRule } from '../../../shared/config/pit-config';
import type { BazaarStallPlacement } from '../lib/secret-room/secret-bazaar-builder';
import type { GridPosition } from '../../../shared/types/grid';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { resetGameplayRng } from '../../../shared/lib/util/rng';
import { useBagLimits } from '../../../../testing/bag-limits-switch';
import { dtefAtlasFrames, fakeTileScene } from '../../../../testing/dungeon-tile-scene.fake';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * The Pit's rest floor through the scene (doc 97 §1 and §2): the real
 * `buildDungeon`, `advanceFloor`, `performFloorAdvance`, `onCreate` and
 * `initTurnSystem` over a hand-built stand-in, on a real run service. A fixed interval of ten puts the floors where a
 * reader can see them; which floors a seed picks is `pit-config.spec.ts`.
 */
type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name];

const EVERY_TEN: PitRestRule = { enabled: true, minGapFloors: 10, maxGapFloors: 10, foesAfterRest: 2 };
const RUN_SEED = 7;

interface Room { width: number; height: number; spawn: GridPosition; stairs: GridPosition }

describe('a Pit rest floor in the scene (doc 97 §2)', () => {
    let run: DungeonRunService;
    let store: DungeonTurnStore;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        vi.spyOn(console, 'info').mockImplementation(() => undefined);
    });
    afterEach(() => {
        vi.restoreAllMocks();
        resetGameplayRng();
    });

    /**
     * A Pit run standing on `floor`, on the main quest's order: it has no mini
     * bosses, whose tens `EVERY_TEN` rests on. Its rest floors by `rule` (none given: as
     * shipped).
     */
    function pitOn(floor: number, rule?: PitRestRule): void {
        run.startPitRun(RUN_SEED);
        run.pitAdvanceTo(floor);
        while (store.floorNumber() < floor) store.advanceFloor();
        if (rule) {
            const shipped = DungeonRunService.prototype.isRestFloor.bind(run);
            const scale = DungeonRunService.prototype.foeScaleOn.bind(run);
            vi.spyOn(run, 'isRestFloor').mockImplementation(at => shipped(at, rule));
            vi.spyOn(run, 'foeScaleOn').mockImplementation(at => scale(at, rule));
        }
    }

    function sceneOver(extra: Record<string, unknown> = {}) {
        const state = new DungeonStateManager();
        const spawned: GridPosition[] = [];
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
                fadeToBlack: vi.fn(async () => true),
                pokemonLoader: { beginStretch: () => undefined, loadPokemon: async () => undefined }, freeLeftSprites: () => undefined,
                persistLeader: vi.fn(async () => undefined),
                recheckRescueReward: vi.fn(async () => undefined),
                crashReports: { reportRejection: () => () => undefined },
                floorSync: { hostCarryEscorts: vi.fn() },
                captureCarryOver: vi.fn(),
                cleanupTurnSystem: vi.fn(),
                beginFloorEntry: vi.fn(),
                announceFloorEntry: vi.fn(),
                pitGate: { takeClosed: () => [] },
                resolveMpSpawn: (x: number, y: number) => ({ x, y }),
                spawnLeader: (x: number, y: number) => void spawned.push({ x, y }),
                followLeader: vi.fn(),
                initTurnSystem: vi.fn(async () => undefined),
                session: { isActive: () => false },
                nameText: (key: string) => key,
                ...extra,
            },
        );
        return {
            scene,
            state,
            spawned,
            room: () => scene['secretRoom'] as Room | undefined,
            build: (floor: number) => method('buildDungeon').call(scene, scene['currentMapName'], floor) as Promise<void>,
            advance: () => method('advanceFloor').call(scene) as Promise<void>,
        };
    }

    it('floor 9 leads to a rest floor 10, and that to an ordinary floor 11', async () => {
        pitOn(9, EVERY_TEN);
        const generate = vi.spyOn(DungeonGenerator, 'generateReachableFloor');
        const { scene, state, spawned, room, build, advance } = sceneOver();
        await build(9);
        expect(room()).toBeUndefined();
        expect(generate).toHaveBeenCalledTimes(1);

        await advance();
        // A numbered floor of its own, unlike a detour, and no generator ran
        expect(store.floorNumber()).toBe(10);
        expect(generate).toHaveBeenCalledTimes(1);
        expect(room()).toMatchObject({ width: BALANCE.pitRest.roomWidth, height: BALANCE.pitRest.roomHeight });
        expect(spawned.at(-1)).toEqual(room()!.spawn);
        // Nothing of floor 9 is left in it, and it has the one way down
        expect(state.getItemLocations()).toEqual([]);
        expect(state.getTrapLocations()).toEqual([]);
        expect(state.getStairLocations().map(({ x, y }) => ({ x, y }))).toEqual([room()!.stairs]);
        // Electivire is at his counter: a tile to talk to, and the sprite's place
        const { keeper } = room() as Room & { keeper: BazaarStallPlacement };
        expect(keeper).toMatchObject({ kind: 'tutor', species: 'Electivire' });
        expect(scene['bazaarStalls']).toEqual([keeper]);
        expect(state.getTileStateAt(keeper.x, keeper.y)?.hasBazaarStall).toEqual({ kind: 'tutor', species: 'Electivire' });

        await advance();
        expect(scene['bazaarStalls']).toEqual([]);
        expect(store.floorNumber()).toBe(11);
        expect(room()).toBeUndefined();
        expect(generate).toHaveBeenCalledTimes(2);
        const info = generate.mock.results[1].value.result.generationSteps.at(-1).dungeon_generation_info;
        expect(spawned.at(-1)).toEqual({ x: info.player_spawn_x, y: info.player_spawn_y });
    });

    describe('with a restock (doc 104 §6)', () => {
        useBagLimits(true);
        const NO_MINI = { ...BALANCE.pitMiniBoss, enabled: false };
        const [restock] = Array.from({ length: 30 }, (_, i) => BALANCE.pitRest.restockEveryFloors + 1 + i).filter(floor => isPitRestockFloor(RUN_SEED, floor, undefined, undefined, NO_MINI));
        const [plain] = Array.from({ length: 30 }, (_, i) => 1 + i).filter(floor => isPitRestFloor(RUN_SEED, floor, undefined, NO_MINI));
        const keepers = (scene: Record<string, unknown>) => (scene['bazaarStalls'] as BazaarStallPlacement[]).map(({ species }) => species);

        it('Kangaskhan stands beside Electivire, a tile and a sprite, on that floor and no other rest floor', async () => {
            pitOn(restock);
            const { scene, state, build } = sceneOver();
            await build(restock);
            expect(keepers(scene)).toEqual(['Electivire', 'Kangaskhan']);
            const at = (scene['bazaarStalls'] as BazaarStallPlacement[])[1];
            expect(state.getTileStateAt(at.x, at.y)?.hasBazaarStall).toEqual({ kind: 'restock', species: 'Kangaskhan' });
            pitOn(plain);
            const other = sceneOver();
            await other.build(plain);
            expect(keepers(other.scene)).toEqual(['Electivire']);
        });

        it('not while the bag limits are off', async () => {
            (BALANCE.bagLimits as { enabled: boolean }).enabled = false;
            pitOn(restock);
            const { scene, build } = sceneOver();
            await build(restock);
            expect(keepers(scene)).toEqual(['Electivire']);
        });
    });

    it('a detour off floor 9 still comes back out onto the rest floor', async () => {
        pitOn(9, EVERY_TEN);
        const { scene, room, advance } = sceneOver({ detourPending: 'room' });
        await advance();
        expect(store.floorNumber()).toBe(9);
        expect(room()!.width).toBe(BALANCE.secretRoomWidth);
        // The detour keeps its own words: it is not the rest floor
        expect(method('onRestFloor').call(scene)).toBe(false);
        await advance();
        expect(store.floorNumber()).toBe(10);
        expect(room()!.width).toBe(BALANCE.pitRest.roomWidth);
        expect(method('onRestFloor').call(scene)).toBe(true);
    });

    it('leaves a Dough Seed armed for the next ordinary floor', async () => {
        pitOn(9, EVERY_TEN);
        run.armDoughSeed(9);
        const { build } = sceneOver();
        await build(10);
        expect(run.takeDoughSeed(11)).toBe(true);
    });

    it('with the switch off, floor 10 is the floor it always was', async () => {
        const fingerprint = async (isRestFloor: 'off' | 'absent') => {
            pitOn(10, { ...EVERY_TEN, enabled: false });
            const { scene, state, room, build } = sceneOver();
            if (isRestFloor === 'absent') scene['run'] = new Proxy(run, {
                get: (target, key) => (key === 'isRestFloor' ? undefined : Reflect.get(target, key, target)),
            });
            // The items are this visit's own roll: the same visit both times
            vi.spyOn(run, 'contentsSalt').mockReturnValue(null);
            vi.spyOn(run, 'floorContentsSeed').mockImplementation(floor => run.floorSeed(floor));
            await build(10);
            expect(room()).toBeUndefined();
            const steps = (scene['dungeonGenerationResult'] as { generationSteps: { dungeon_generation_info: object }[] }).generationSteps;
            return { info: steps.at(-1)!.dungeon_generation_info, items: state.getItemLocations(), traps: state.getTrapLocations(), stairs: state.getStairLocations() };
        };
        expect(await fingerprint('off')).toEqual(await fingerprint('absent'));
    });

    it.each([49, 99])("floor %i's stairs still lead to the trial", async floor => {
        // Also when that floor is itself a rest floor, which the shipped gaps allow
        for (const rule of [EVERY_TEN, { enabled: true, minGapFloors: 49, maxGapFloors: 49, foesAfterRest: 2 }]) {
            pitOn(floor, rule);
            const enterBossFloor = vi.fn(async () => undefined);
            const advanceFloor = vi.fn();
            const { scene } = sceneOver({
                bossFloorController: { enterBossFloor },
                advanceFloor,
                leaveGuardedClients: vi.fn(),
                battleSfx: { play: async () => undefined },
            });
            await method('performFloorAdvance').call(scene);
            expect(enterBossFloor).toHaveBeenCalledOnce();
            expect(advanceFloor).not.toHaveBeenCalled();
        }
    });

    it('a reload on floor 10 rebuilds the same room and stands the leader at its entrance', async () => {
        // The room the party walked into…
        pitOn(9, EVERY_TEN);
        const walkedIn = sceneOver();
        await walkedIn.advance();

        // …and a visit that starts there: nothing has been generated at all
        vi.spyOn(run, 'peekResumeFloor').mockReturnValue(10);
        const resumed = sceneOver({
            events: new Phaser.Events.EventEmitter(),
            busSubscriptions: [],
            unstuck: { register: () => () => undefined },
            cameras: { main: { setAlpha: vi.fn(), setZoom: vi.fn(), zoom: 1 } },
            debugTools: { canUseDevTools: () => false, isOn: () => false },
            leaderSpriteVariant: () => ({}),
            pokemonLoader: { unloadAllExcept: vi.fn() },
            loadInitialLeader: vi.fn(async () => undefined),
            particleLoader: { initFromCache: vi.fn() },
            sheetLoader: { initFromCache: vi.fn(), ensureLoaded: vi.fn(async () => true) },
            input: { on: vi.fn(), off: vi.fn() },
            game: { canvas: document.createElement('canvas') },
            battleSfx: { preload: vi.fn() },
            setupEventHandlers: vi.fn(),
            dungeonActionService: { cancelled: () => null, setStairsOffer: vi.fn() },
        });
        await method('onCreate').call(resumed.scene);

        expect(resumed.scene['dungeonGenerationResult']).toBeUndefined();
        expect(resumed.room()).toEqual(walkedIn.room());
        expect(resumed.spawned).toEqual([walkedIn.room()!.spawn]);
    });

    describe('on arrival (`initTurnSystem`)', () => {
        /** The real build of the turn system on `floor`, stopped after the weather. */
        async function arrive(floor: number, opts: { detour?: boolean } = {}) {
            pitOn(floor, EVERY_TEN);
            const rollFloorWeather = vi.fn();
            const spawn = vi.spyOn(EnemySpawner, 'spawnEnemies').mockResolvedValue([]);
            const turnLimit = vi.spyOn(TurnEngine.prototype, 'setFloorTurnLimit');
            const addMessage = vi.spyOn(store, 'addMessage');
            const darkness = vi.spyOn(store, 'setFloorDarkness');
            const built = sceneOver(opts.detour ? { detourPending: 'room' } : {});
            await built.build(floor);
            const { scene } = built;
            // The real one from here on
            delete scene['initTurnSystem'];
            const entrance = method('builtFloorSpawn').call(scene) as GridPosition;
            scene['mpSeededSpawn'] = entrance;
            Object.assign(scene, {
                player: { currentGridPosition: { x: 1, y: 3 }, defaultMoveName: 'Tackle', setTerrainPolicy: vi.fn() },
                leaderEntry: {
                    id: 'r1', species: 'Pikachu', dexNo: 25, level: 5, xp: 0, moves: ['Thunder Shock'], heldItem: null, partySlot: 0,
                } as unknown as PmdRosterEntry,
                currentPokemonId: '0025',
                appearance: { bind: async () => () => undefined },
                carriedEgg: { itemBindings: async () => [] },
                session: { updateLocalStatus: vi.fn(), isActive: () => false },
                dungeonActionService: {},
                musicService: { play: vi.fn(async () => undefined), stop: vi.fn(), current: () => null },
                allyCarry: new Map(),
                enemies: [],
                shinySightings: { reset: vi.fn() },
                testApi: { registerTurnEngine: vi.fn() },
                partySpawnReservation: () => undefined,
                spawnPartyAllies: vi.fn(async () => undefined),
                maybeArmGraypatch: vi.fn(async () => undefined),
                spawnShopkeeper: vi.fn(async () => undefined),
                rollFloorWeather,
                // The last stage before the weather: the floor goes, and the build stops
                spawnBazaarKeepers: vi.fn(async () => { scene['playerAdapter'] = undefined; }),
            });
            await (method('initTurnSystem').call(scene, 1, 3, false) as Promise<void>);
            return {
                entrance, rollFloorWeather, spawn, turnLimit: turnLimit.mock.lastCall![0], darkness: darkness.mock.lastCall![0],
                lines: addMessage.mock.calls.map(([key]) => key),
            };
        }

        it('a rest floor has no foes, weather, wind or dark, and says what it is', async () => {
            const floor = await arrive(10);
            expect(floor.spawn).not.toHaveBeenCalled();
            expect(floor.rollFloorWeather).not.toHaveBeenCalled();
            expect(floor.turnLimit).toBe(0);
            expect(floor.darkness).toBe('none');
            expect(floor.lines).toContain('dungeon.log.floor.rest-floor');
            expect(floor.lines).not.toContain('dungeon.log.floor.quiet-room');
        });

        it('a treasure room off a Pit floor keeps its wind, its weather and its own line', async () => {
            const floor = await arrive(9, { detour: true });
            expect(floor.rollFloorWeather).toHaveBeenCalledOnce();
            expect(floor.turnLimit).toBe(BALANCE.pitFloorTurnLimit);
            expect(floor.lines).toContain('dungeon.log.floor.quiet-room');
            expect(floor.lines).not.toContain('dungeon.log.floor.rest-floor');
        });

        it('the ordinary floor after it holds twice the foes, on tiles every client picks alike', async () => {
            const floor = await arrive(11);
            expect(floor.spawn).toHaveBeenCalledOnce();
            const [, tiles, , , , options] = floor.spawn.mock.lastCall!;
            const marked = tiles.flat().filter(tile => tile.spawn_or_visibility_flags.f_monster).length;
            const extra = options!.extraTiles!;
            expect(marked).toBeGreaterThan(0);
            expect(extra).toHaveLength(Math.min(marked, BALANCE.maxEnemiesPerFloor));
            expect(new Set(extra.map(({ x, y }) => `${x},${y}`)).size).toBe(extra.length);
            for (const { x, y } of extra) {
                expect(tiles[x][y].terrain_flags.terrain_type).toBe(1);
                expect(tiles[x][y].spawn_or_visibility_flags.f_monster).toBe(false);
                expect(Math.max(Math.abs(x - floor.entrance.x), Math.abs(y - floor.entrance.y))).toBeGreaterThan(5);
            }
            expect((await arrive(11)).spawn.mock.lastCall![5]!.extraTiles).toEqual(extra);
            // The floor below that is stocked as ever
            expect((await arrive(12)).spawn.mock.lastCall![5]!.extraTiles).toEqual([]);
        });

        it('hands the spawner this build\'s chance that a wild Pokémon is asleep, by dungeon level', async () => {
            const options = (await arrive(12)).spawn.mock.lastCall![5]!;
            expect(options.sleepPercent).toBe(floorWildSleepPercent(run.dl()));
        });

        it('and keeps its wind and its weather', async () => {
            const floor = await arrive(11);
            expect(floor.rollFloorWeather).toHaveBeenCalledOnce();
            expect(floor.turnLimit).toBe(BALANCE.pitFloorTurnLimit);
        });
    });

    it('flashes its name over the field on arrival, and an ordinary floor does not', async () => {
        pitOn(10, EVERY_TEN);
        const showFloorBanner = vi.spyOn(store, 'showFloorBanner');
        const { scene, build } = sceneOver({ playArrivalColumns: vi.fn(), runDungeonName: () => 'Pit' });
        delete scene['announceFloorEntry'];
        await build(10);
        method('announceFloorEntry').call(scene);
        expect(showFloorBanner).toHaveBeenCalledExactlyOnceWith('story.dungeon.rest-floor.banner');
        store.advanceFloor();
        await build(11);
        method('announceFloorEntry').call(scene);
        expect(showFloorBanner).toHaveBeenCalledOnce();
    });

    it('a line held for the arrival waits for the floor below, and shows once', async () => {
        pitOn(10, EVERY_TEN);
        const showFloorBanner = vi.spyOn(store, 'showFloorBanner');
        const { scene, build } = sceneOver({ playArrivalColumns: vi.fn(), runDungeonName: () => 'Pit' });
        delete scene['announceFloorEntry'];
        const line = { name: 'Keldeo', next: 'Nihilego', floor: 100 };
        method('sayOnArrival').call(scene, 'dungeon.log.recruit.trial-unregistered', line);
        for (const floor of [10, 11, 12]) {
            await build(floor);
            method('announceFloorEntry').call(scene);
            store.advanceFloor();
        }
        expect(showFloorBanner.mock.calls).toEqual([
            ['story.dungeon.rest-floor.banner'],
            ['dungeon.log.recruit.trial-unregistered', line, BALANCE.floorLongBannerMs],
        ]);
        expect(store.messages().filter(message => message.key === 'dungeon.log.recruit.trial-unregistered')).toHaveLength(1);
    });

    it("in a party, a teammate's weather ability brings no sky to a rest floor", async () => {
        pitOn(10, EVERY_TEN);
        const floorSync = { isHosting: () => true };
        const { scene, build } = sceneOver({ floorSync, session: { isActive: () => true } });
        const party = () => {
            const host = (DungeonScene as unknown as { floorWeatherHost(scene: unknown): { party(): unknown } }).floorWeatherHost(scene);
            return host.party();
        };
        expect(party()).toBe(floorSync);
        await build(10);
        expect(party()).toBeNull();
    });
});
