import { afterEach, describe, expect, it, vi } from 'vitest';

import { FLAT_REGEN } from '../lib/turn-system/natural-regen';
import { DungeonScene } from './dungeon.scene';
import { EnemySpawner } from '../lib/turn-system';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { DecoyEntity } from '../lib/turn-system/decoy-entity';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

/**
 * A leader switch is a rebuild on the floor the party is still standing on
 * (owner report 2026-12-04: swapping to the partner in a Kecleon shop wiped
 * the carpet and left the wares on bare ground).
 *
 * `rebuildLeaderSprite` tears the turn system down and builds it again, and
 * two kinds of thing went wrong with that:
 *
 *  - what the FLOOR owns and only the floor build draws was torn down and
 *    never put back: the carpet (`stockKecleonShop` is its one painter),
 *    and the decoys (on neither roster, so no carry held them);
 *  - what a floor does once, on arrival, was done again: the weather roll,
 *    the mission staging (a second outlaw, the clients moved, the quest item
 *    laid twice), the story room and encounter, a guest's per-floor heal.
 *
 * Driven through the scene's own `cleanupTurnSystem`, `drawShopCarpet`,
 * `shopCarpetReport`, `initTurnSystem` and `rebuildLeaderSprite` over
 * hand-built stand-ins (the `turn-system-build-superseded.spec.ts` way).
 * The engine's own floor-entry block is `continue-floor.spec.ts`, and the
 * foes' carry is `leader-faint.spec.ts`.
 */
type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name];

const SHOP = [{ x: 4, y: 4 }, { x: 5, y: 4 }, { x: 4, y: 5 }];

/** A carpet wash the way `add.rectangle` hands one back, on a display list. */
function carpetScene() {
    const onList = new Set<object>();
    const rectangle = (x: number, y: number) => {
        const wash = {
            x,
            y,
            active: true,
            setDepth: () => wash,
            destroy: () => {
                wash.active = false;
                onList.delete(wash);
            },
        };
        onList.add(wash);
        return wash;
    };
    const missionSprite = { destroy: vi.fn() };
    const clearMissionClient = vi.fn();
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        add: { rectangle },
        children: { exists: (obj: object) => onList.has(obj) },
        textures: { exists: () => false },
        dungeonState: { getShopTiles: () => SHOP.map(tile => ({ ...tile })), clearMissionClient },
        shopCarpetSprites: [],
        bazaarStallSprites: [],
        missionClientSprites: new Map([['m1', missionSprite]]),
        missionClientTiles: new Map([['m1', { x: 9, y: 9 }]]),
        missionItemTiles: new Map(),
        floorObjectiveIds: new Set(['m1']),
        enemies: [],
        floorSync: { stopFloor: vi.fn(), takeUnsentItems: () => [] },
        testApi: { registerTurnEngine: vi.fn(), registerBossArenaAmbienceReader: vi.fn() },
        closeSparResult: vi.fn(),
        clearStairsVote: vi.fn(),
        destroyGhosts: vi.fn(),
    });
    const report = () => method('shopCarpetReport').call(scene) as {
        tiles: { x: number; y: number }[];
        drawn: { x: number; y: number }[];
    };
    const sorted = (tiles: { x: number; y: number }[]) =>
        [...tiles].sort((a, b) => a.x - b.x || a.y - b.y);
    return { scene, report, sorted, missionSprite, clearMissionClient };
}

describe("Kecleon's carpet across a leader switch", () => {
    it('is drawn on every shop tile by the floor build', () => {
        const { scene, report, sorted } = carpetScene();
        method('drawShopCarpet').call(scene);
        expect(sorted(report().drawn)).toEqual(sorted(SHOP));
    });

    it('makes every wash before any marker, so the carpet draws in two batches (#chat 2026-12-06)', () => {
        // At one depth the draw order is the creation order, and a rectangle
        // and a sprite batch apart: made in pairs, each tile cost two flushes a frame.
        const made: string[] = [];
        const chain = <T extends object>(obj: T) =>
            Object.assign(obj, { setDepth: () => obj, setOrigin: () => obj, setAlpha: () => obj, destroy: () => undefined });
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            add: {
                rectangle: (x: number, y: number) => (made.push(`wash ${x},${y}`), chain({ x, y })),
                sprite: (x: number, y: number) => (made.push(`marker ${x},${y}`), chain({ x, y })),
            },
            textures: { exists: () => true },
            dungeonState: { getShopTiles: () => SHOP.map(tile => ({ ...tile })) },
            shopCarpetSprites: [] as { at: { x: number; y: number }; wash: { x: number; y: number }; marker?: { x: number; y: number } }[],
        });
        method('drawShopCarpet').call(scene);
        expect(made.map(entry => entry.split(' ')[0])).toEqual([
            ...SHOP.map(() => 'wash'),
            ...SHOP.map(() => 'marker'),
        ]);
        // Each tile still owns its own pair, on its own spot.
        for (const { wash, marker } of scene.shopCarpetSprites) {
            expect(marker).toBeDefined();
            expect({ x: marker!.x, y: marker!.y }).toEqual({ x: wash.x, y: wash.y });
        }
    });

    it('survives the same-floor teardown a switch runs, and the mission staging with it', () => {
        const { scene, report, sorted, missionSprite, clearMissionClient } = carpetScene();
        method('drawShopCarpet').call(scene);
        // `rebuildLeaderSprite`'s teardown
        method('cleanupTurnSystem').call(scene, true, true, true);
        expect(sorted(report().drawn)).toEqual(sorted(SHOP));
        expect(missionSprite.destroy).not.toHaveBeenCalled();
        expect(clearMissionClient).not.toHaveBeenCalled();
        expect((scene as { floorObjectiveIds: Set<string> }).floorObjectiveIds.has('m1')).toBe(true);
    });

    it('still goes with the floor: a stairs teardown takes the carpet and the staging down', () => {
        const { scene, report, missionSprite, clearMissionClient } = carpetScene();
        method('drawShopCarpet').call(scene);
        method('cleanupTurnSystem').call(scene, true);
        expect(report().drawn).toEqual([]);
        expect(report().tiles).toHaveLength(SHOP.length);
        expect(missionSprite.destroy).toHaveBeenCalledOnce();
        expect(clearMissionClient).toHaveBeenCalledWith(9, 9);
    });
});

function leader(): PmdRosterEntry {
    return {
        id: 'r1', species: 'Pikachu', dexNo: 25, level: 12, xp: 0, moves: ['Thunder Shock'],
        heldItem: null, partySlot: 0,
    } as unknown as PmdRosterEntry;
}

/**
 * The real `initTurnSystem` on a live expedition floor, stopped right after
 * the weather roll: `spawnBazaarKeepers` is the last stage before it, and
 * it hands the scene to a teardown here, which the build's `superseded()`
 * check stops on.
 */
function expeditionFloor() {
    const stages = {
        maybeArmGraypatch: vi.fn(async () => undefined),
        spawnMissionObjectives: vi.fn(async () => undefined),
        spawnEscortClients: vi.fn(async () => undefined),
        spawnStoryGuest: vi.fn(async () => undefined),
        spawnShopkeeper: vi.fn(async () => undefined),
        rollFloorWeather: vi.fn(),
        quicksaveRun: vi.fn(async () => undefined),
    };
    const registerTurnEngine = vi.fn();
    const player = {
        currentGridPosition: { x: 4, y: 4 },
        defaultMoveName: 'Tackle',
        setTerrainPolicy: vi.fn(),
    };
    // Which wild shinies have had their first-sight cue (`shiny-sighting.ts`)
    const shinySightings = { reset: vi.fn() };
    // The floor's catch count (`dungeon-fishing.ts`, doc 27 §2.3)
    const fishing = { beginFloor: vi.fn(async () => undefined), cast: vi.fn(async () => 'spent' as const) };
    const scene: Record<string, unknown> = Object.assign(Object.create(DungeonScene.prototype) as object, {
        player,
        leaderEntry: leader(),
        currentPokemonId: '0025',
        leaderMega: undefined,
        appearance: { bind: async () => () => undefined },
        // No hatched Egg binds an item (the bag hook, doc 88 §3).
        carriedEgg: { itemBindings: async () => [] },
        session: { updateLocalStatus: vi.fn(), isActive: () => false },
        run: {
            isActive: () => true, capRunKind: () => 'expedition', contentsSalt: () => null, floorSeed: () => 7,
            onBossFloor: () => false,
            dungeon: () => undefined,
            floorTileset: () => null,
            dojoBout: () => null,
            enemyLevelFor: () => 5,
            foeStrengthOn: () => undefined,
            restedBellyBonus: () => 0, expLadderScale: () => 0.4, expCatchUp: () => undefined,
            cafeMealOn: () => null,
            isTutorial: () => false,
            isPit: () => false,
            naturalRegenRule: () => FLAT_REGEN,
            isRaid: () => false,
            isDojo: () => false,
            dl: () => 3,
            totalFloors: () => 5,
            buildEnemyPool: async () => [],
        },
        dungeonActionService: {},
        dungeonTurnStore: {
            maxBellyRaise: () => 0,
            floorNumber: () => 2,
            setLeaderSwitchLocked: vi.fn(),
            setTerrainData: vi.fn(),
            setFloorDarkness: vi.fn(),
            addMessage: vi.fn(),
        },
        dungeonState: {},
        dungeonRenderer: { getDataManager: () => ({}) },
        dungeonGenerationResult: { generationSteps: [{ dungeon_data: { list_tiles: [] } }] },
        allyCarry: new Map(),
        enemies: [],
        shinySightings,
        floorFishingController: fishing,
        testApi: { registerTurnEngine },
        partySpawnReservation: () => undefined,
        spawnPartyAllies: vi.fn(async () => undefined),
        ...stages,
    });
    // The floor goes right after the keepers: the build stops at its next check
    scene['spawnBazaarKeepers'] = vi.fn(async () => {
        scene['playerAdapter'] = undefined;
    });
    vi.spyOn(EnemySpawner, 'spawnEnemies').mockResolvedValue([]);
    const engine = () => registerTurnEngine.mock.calls.find(([live]) => live)?.[0] as
        | { continuesFloor: boolean; onFish?: () => Promise<'spent' | 'refused'> }
        | undefined;
    return {
        stages,
        engine,
        shinySightings,
        fishing,
        build: (sameFloor: boolean) =>
            method('initTurnSystem').call(scene, 4, 4, false, sameFloor) as Promise<void>,
    };
}

describe('initTurnSystem on the same floor (a leader switch)', () => {
    afterEach(() => vi.restoreAllMocks());

    it('hands the engine the cast, and tells the water whether the floor goes on', async () => {
        for (const sameFloor of [false, true]) {
            const { engine, fishing, build } = expeditionFloor();
            await build(sameFloor);
            expect(fishing.beginFloor).toHaveBeenCalledExactlyOnceWith(sameFloor);
            expect(await engine()?.onFish?.()).toBe('spent');
            expect(fishing.cast).toHaveBeenCalledOnce();
        }
    });

    it('a floor arrival rolls the weather, stages the missions and arms the story room', async () => {
        const { stages, engine, shinySightings, build } = expeditionFloor();
        await build(false);
        expect(stages.maybeArmGraypatch).toHaveBeenCalledOnce();
        // A new floor: no shiny on it has been seen yet
        expect(shinySightings.reset).toHaveBeenCalledOnce();
        expect(stages.spawnMissionObjectives).toHaveBeenCalledOnce();
        expect(stages.rollFloorWeather).toHaveBeenCalledOnce();
        expect(stages.spawnShopkeeper).toHaveBeenCalledOnce();
        expect(engine()?.continuesFloor).toBe(false);
    });

    it('a switch does none of that again, and stands only the walkers back up', async () => {
        const { stages, engine, shinySightings, build } = expeditionFloor();
        await build(true);
        expect(stages.maybeArmGraypatch).not.toHaveBeenCalled();
        // A shiny the party already met does not announce itself again
        expect(shinySightings.reset).not.toHaveBeenCalled();
        expect(stages.spawnMissionObjectives).not.toHaveBeenCalled();
        expect(stages.rollFloorWeather).not.toHaveBeenCalled();
        // The escorts and the story guest are bodies: torn down, so stood up
        // (only the carried ones: a fainted escort stays down)
        expect(stages.spawnEscortClients).toHaveBeenCalledWith(2, { sameFloor: true });
        // …without the guest's per-floor heal (`sameFloor`)
        expect(stages.spawnStoryGuest).toHaveBeenCalledWith(2, { sameFloor: true });
        // Kecleon comes back from the enemy carry (idempotent spawn)
        expect(stages.spawnShopkeeper).toHaveBeenCalledOnce();
        // …and the engine skips its floor-entry block (continue-floor.spec.ts)
        expect(engine()?.continuesFloor).toBe(true);
    });
});

describe('rebuildLeaderSprite mid-run (the switch path)', () => {
    it('keeps the floor in its teardown, builds as the same floor, and puts the decoys back', async () => {
        const before = new EntityGrid();
        const decoy = new DecoyEntity('decoy-player-7', true, { x: 6, y: 3 }, 12);
        decoy.stats.hp = 4;
        before.add(decoy);
        const cleanupTurnSystem = vi.fn();
        const manager = { getCurrentVariant: () => 'Normal' };
        const loadPokemon = vi.fn(async () => undefined);
        const scene: Record<string, unknown> = Object.assign(Object.create(DungeonScene.prototype) as object, {
            dungeonTurnStore: { dungeonActive: () => true },
            session: { isActive: () => false },
            run: { onBossFloor: () => false },
            entityGrid: before,
            player: { currentGridPosition: { x: 2, y: 2 }, destroy: vi.fn() },
            currentPokemonId: '0025',
            pokemonManagers: new Map([['0007', manager]]),
            pokemonLoader: { loadPokemon, getLoadedPokemon: () => undefined },
            captureCarryOver: vi.fn(),
            cleanupTurnSystem,
            leaderSpriteVariant: () => ({}),
            spawnLeader: vi.fn(),
            followLeader: vi.fn(),
        });
        const initTurnSystem = vi.fn(async () => {
            // A fresh board and engine, as the real build makes
            scene['entityGrid'] = new EntityGrid();
            scene['turnEngine'] = {};
        });
        scene['initTurnSystem'] = initTurnSystem;

        await method('rebuildLeaderSprite').call(scene, '0007', { at: { x: 5, y: 3 }, captureCarry: false });

        expect(cleanupTurnSystem).toHaveBeenCalledWith(true, true, true);
        expect(initTurnSystem).toHaveBeenCalledWith(5, 3, false, true);
        const after = scene['entityGrid'] as EntityGrid;
        const [restored] = after.getAllDecoys();
        expect(restored).toBeDefined();
        expect(restored.id).toBe('decoy-player-7');
        expect(restored.position).toEqual({ x: 6, y: 3 });
        expect(restored.stats.hp).toBe(4);
        expect(restored.isAlly).toBe(true);
    });
});

describe('an escort across a leader switch on floor 1', () => {
    function escortScene() {
        const loadPokemon = vi.fn(async () => undefined);
        const addMessage = vi.fn();
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            entityGrid: new EntityGrid(),
            playerAdapter: { position: { x: 2, y: 2 } },
            session: { isActive: () => false },
            activeMissions: [{
                doc: null,
                mission: { id: 'e1', type: 'escort', client: 'Caterpie', dungeonId: 'tiny-woods', targetFloor: 3 },
            }],
            // Nobody carried: the escort fainted on this floor
            allyCarry: new Map(),
            run: { enemyLevelFor: () => 5 },
            dungeonTurnStore: { floorNumber: () => 1, addMessage },
            pokemonLoader: { loadPokemon },
            findAdjacentFreeTile: () => ({ x: 3, y: 2 }),
            missionFloor: () => 3,
        });
        return {
            loadPokemon,
            addMessage,
            spawn: (opts?: { sameFloor?: boolean }) => method('spawnEscortClients').call(scene, 1, opts) as Promise<void>,
        };
    }

    it('the floor build stands a fresh one up', async () => {
        const { loadPokemon, spawn } = escortScene();
        await spawn();
        expect(loadPokemon).toHaveBeenCalledOnce();
    });

    it('a switch leaves one that fainted down', async () => {
        const { loadPokemon, addMessage, spawn } = escortScene();
        await spawn({ sameFloor: true });
        expect(loadPokemon).not.toHaveBeenCalled();
        expect(addMessage).not.toHaveBeenCalled();
    });
});
