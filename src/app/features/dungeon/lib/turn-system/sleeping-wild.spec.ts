import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import type { Scene } from 'phaser';
import type { PokemonConfig } from '../../../../shared/config/pokemon.config';
import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';
import type { PokemonLoaderService } from '../../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { gameplayRng, seedGameplayRng } from '../../../../shared/lib/util/rng';
import type { GridPosition } from '../../../../shared/types/grid';
import { DungeonStateManager } from '../dungeon-state';
import type { EnemyEntity } from './enemy-entity';
import { EnemySpawner, captureEnemyCarry } from './enemy-spawner';
import type { SpawnOptions } from './enemy-spawner';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, EntityStatus } from './entity-types';
import { pushLogKeys } from '../../../../../testing/log-text';
import { StatusEngine, hasStatus, layWildSleep, sleepsUntilRoused } from './status-engine';
import { TurnEngine } from './turn-engine';

/**
 * Wild Pokémon asleep when the team arrives (doc 02 §5.2): who is laid asleep, and what wakes them.
 */

const WOKE = 'dungeon.log.status.sleep.expired';
const RATTATA: PokemonConfig[] = [{ id: '0019', name: 'Rattata' }];

/** A 30×9 open room with four enemy flags; the first stands on a Monster House's tile when `house`. */
function openFloor(house = false): Tile[][] {
    const tiles = Array.from({ length: 30 }, (_, x) =>
        Array.from({ length: 9 }, (__, y) => {
            const tile = new Tile();
            const inRoom = x >= 1 && x <= 28 && y >= 1 && y <= 7;
            tile.terrain_flags.terrain_type = inRoom ? TerrainType.TERRAIN_NORMAL : TerrainType.TERRAIN_WALL;
            tile.room_index = inRoom ? 0 : 0xff;
            return tile;
        }),
    );
    for (const [x, y] of [[1, 1], [7, 1], [1, 7], [7, 7]]) tiles[x][y].spawn_or_visibility_flags.f_monster = true;
    tiles[1][1].terrain_flags.f_in_monster_house = house;
    return tiles;
}

const deadSprite = { setDepth: () => deadSprite, destroy: () => undefined };
const scene = { add: { sprite: () => deadSprite } } as unknown as Scene;
const loader = { loadPokemon: async () => ({}) } as unknown as PokemonLoaderService;
const options = (sleepPercent?: number): SpawnOptions => ({ levelMin: 5, levelMax: 5, movesetSeed: 0x2c05_809a, sleepPercent });

async function opening(opts: SpawnOptions, pool = RATTATA, tiles = openFloor()): Promise<EnemyEntity[]> {
    seedGameplayRng(0x95);
    return EnemySpawner.spawnEnemies(scene, tiles, new EntityGrid(), loader, pool, opts);
}

describe('who is asleep', () => {
    it('lays an opening enemy asleep with no clock on it', async () => {
        const enemies = await opening(options(100));
        expect(enemies).toHaveLength(4);
        for (const enemy of enemies) expect(enemy.statuses).toEqual([{ type: 'sleep', turnsLeft: -1 }]);
    });

    it('lays nobody asleep at 0, with no chance given, or off a run (no floor seed)', async () => {
        for (const opts of [options(0), options(), { ...options(100), movesetSeed: undefined }]) {
            expect((await opening(opts)).filter(sleepsUntilRoused)).toEqual([]);
        }
    });

    it('spends no gameplay draw and moves no roster', async () => {
        const roster = async (percent: number) => {
            const enemies = await opening(options(percent));
            return {
                bodies: enemies.map(e => [e.id, e.speciesName, e.position, e.stats.level, e.moves, e.isShiny]),
                next: gameplayRng(),
            };
        };
        expect(await roster(100)).toEqual(await roster(0));
    });

    it.each([
        ['0163', 'Hoothoot', 'Insomnia'], ['0056', 'Mankey', 'Vital Spirit'],
        ['0084', 'Doduo', 'Early Bird'], ['0775', 'Komala', 'Comatose'],
    ])('never a %s %s (%s)', async (id, name) => {
        const enemies = await opening(options(100), [{ id, name }]);
        expect(enemies).toHaveLength(4);
        expect(enemies.filter(sleepsUntilRoused)).toEqual([]);
    });

    it('never one on a Monster House\'s tiles', async () => {
        const enemies = await opening(options(100), RATTATA, openFloor(true));
        const awake = enemies.filter(enemy => !sleepsUntilRoused(enemy));
        expect(awake.map(enemy => enemy.position)).toEqual([{ x: 1, y: 1 }]);
    });

    it('never a Monster House wave, a reinforcement (a boss\'s add too) or a trap\'s summons', async () => {
        const wave = await EnemySpawner.spawnMonsterHouseWave(
            scene, [{ x: 2, y: 2 }, { x: 3, y: 2 }], openFloor(), new EntityGrid(), loader, RATTATA, options(100),
        );
        const single = await EnemySpawner.spawnSingleEnemy(
            scene, openFloor(), new EntityGrid(), loader, RATTATA, { x: 1, y: 1 }, 0, options(100),
        );
        const summoned = await EnemySpawner.spawnEnemyNear(
            scene, openFloor(), new EntityGrid(), loader, RATTATA, { x: 4, y: 4 }, 1, 0, options(100),
        );
        const bodies = [...wave, single!, summoned!];
        expect(bodies).toHaveLength(4);
        expect(bodies.filter(sleepsUntilRoused)).toEqual([]);
    });

    it('stays asleep through a same-floor rebuild, and one that woke stays awake', async () => {
        const enemies = await opening(options(100));
        new StatusEngine().rouse(enemies[0]);
        const rebuilt = await EnemySpawner.respawnCarried(scene, new EntityGrid(), loader, captureEnemyCarry(enemies));
        expect(rebuilt.filter(enemy => !sleepsUntilRoused(enemy)).map(enemy => enemy.id)).toEqual([enemies[0].id]);
    });
});

/** A plain foe body; `statuses` as given. */
function foe(id: string, position: GridPosition, statuses: EntityStatus[] = []) {
    const decide = vi.fn(() => Promise.resolve<EntityAction>({ type: 'wait' }));
    const entity = {
        id, speciesName: 'Rattata', pokemonId: '0019', position, direction: 'down' as const,
        stats: createEntityStats('Rattata', 10), moves: ['Tackle'], isPlayer: false, isAlly: false,
        statuses, heldItem: null, waitForAction: decide, executeAction: () => Promise.resolve(),
        updateStatusIndicator: vi.fn(), destroy: vi.fn(),
    } as unknown as DungeonEntity;
    return { entity, decide };
}

describe('the status', () => {
    it('shows the pose, never runs out, and always wakes on a hit without a draw', () => {
        const rng = vi.fn(() => 0.99);
        const engine = new StatusEngine(rng);
        const { entity } = foe('enemy-0', { x: 5, y: 5 });
        expect(layWildSleep(entity)).toBe(true);
        expect(entity.updateStatusIndicator).toHaveBeenCalledWith([{ type: 'sleep', turnsLeft: -1 }]);
        for (let turn = 0; turn < 50; turn++) engine.tick(entity);
        expect(sleepsUntilRoused(entity)).toBe(true);

        const log: string[] = [];
        engine.onDamaged(entity, pushLogKeys(log));
        expect(hasStatus(entity, 'sleep')).toBe(false);
        expect(log).toEqual([WOKE]);
        expect(rng).not.toHaveBeenCalled();
    });

    it('leaves a Sleep a move laid to its own rule: a roll to wake, and nobody rouses it', () => {
        const engine = new StatusEngine(() => 0.99);
        const { entity } = foe('enemy-0', { x: 5, y: 5 }, [{ type: 'sleep', turnsLeft: 3 }]);
        expect(engine.rouse(entity)).toBe(false);
        engine.onDamaged(entity);
        expect(hasStatus(entity, 'sleep')).toBe(true);
    });
});

/** One turn of a real engine in a 12×5 room, the leader waiting at 4,2. */
async function oneTurn(foes: DungeonEntity[], mates: DungeonEntity[] = [], follower = false) {
    const [width, height] = [12, 5];
    const wall = (y: number) => y === 0 || y === height - 1;
    const tiles = Array.from({ length: width }, () =>
        Array.from({ length: height }, (_, y) => {
            const tile = new Tile();
            tile.terrain_flags.terrain_type = wall(y) ? TerrainType.TERRAIN_WALL : TerrainType.TERRAIN_NORMAL;
            tile.room_index = 0;
            return tile;
        }),
    );
    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
    let turns = 0;
    const log: string[] = [];
    const store = {
        dungeonActive: () => turns < 1, turnNumber: () => turns, advanceTurn: () => { turns++; },
        floorNumber: () => 1, belly: () => 100, depleteBelly: vi.fn(), currentWeather: () => null,
        tickWeather: () => null, inventory: () => [], setMaxBelly: vi.fn(), markExplored: vi.fn(),
        lightFloor: vi.fn(), setMinimapPois: vi.fn(), syncEntities: vi.fn(), setPhase: vi.fn(),
        terrainData: () => tiles.map(column => column.map(tile => tile.terrain_flags.terrain_type)),
        allyTactic: () => 'normal' as const, addMessage: pushLogKeys(log),
        unpaidItems: () => [], endReason: () => null,
    };
    const leader = {
        id: 'player', speciesName: 'Treecko', position: { x: 4, y: 2 }, direction: 'right' as const,
        stats: createEntityStats('Treecko', 10), moves: ['Scratch'], isPlayer: true, isAlly: false,
        statuses: [], heldItem: null, executeAction: () => Promise.resolve(),
        waitForAction: () => Promise.resolve<EntityAction>({ type: 'wait' }),
        setConfusionRedirect: vi.fn(), tickIdleWait: () => false, lockInput: vi.fn(),
    };
    const grid = new EntityGrid();
    for (const body of [leader as unknown as DungeonEntity, ...mates, ...foes]) grid.add(body);
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: (_x: number, y: number) => ({ type: wall(y) ? 0 : 2, roomIndex: 0 }) } as never,
        leader as never,
        state,
    );
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    engine.setEnemies(foes);
    if (follower) engine.puppetEnemyPhase = () => true;
    else await engine.run();
    return { engine, log };
}

const ASLEEP = (): EntityStatus[] => [{ type: 'sleep', turnsLeft: -1 }];

describe('waking', () => {
    it('sleeps on two tiles from the leader, and says nothing about it', async () => {
        const { entity, decide } = foe('enemy-0', { x: 6, y: 2 }, ASLEEP());
        const { log } = await oneTurn([entity]);
        expect(sleepsUntilRoused(entity)).toBe(true);
        expect(decide).not.toHaveBeenCalled();
        expect(log.filter(key => key.startsWith('dungeon.log.status.'))).toEqual([]);
    });

    it.each([['beside', { x: 5, y: 2 }], ['diagonal to', { x: 5, y: 3 }]])('wakes %s the leader and acts that turn', async (_where, at) => {
        const { entity, decide } = foe('enemy-0', at, ASLEEP());
        const { log } = await oneTurn([entity]);
        expect(hasStatus(entity, 'sleep')).toBe(false);
        expect(decide).toHaveBeenCalledOnce();
        expect(log.filter(key => key === WOKE)).toHaveLength(1);
    });

    it('wakes beside a partner or a teammate\'s mirror, and not beside a fallen one', async () => {
        const mate = (id: string, position: GridPosition, extra: Partial<DungeonEntity> = {}) =>
            Object.assign(foe(id, position).entity, { isAlly: true }, extra);
        const beside = foe('enemy-0', { x: 9, y: 1 }, ASLEEP()).entity;
        const far = foe('enemy-1', { x: 1, y: 3 }, ASLEEP()).entity;
        const fallen = mate('ally-0', { x: 1, y: 2 }, { isRemotePeer: true });
        fallen.stats.hp = 0;
        await oneTurn([beside, far], [mate('peer-1', { x: 10, y: 1 }, { isRemotePeer: true }), fallen]);
        expect(sleepsUntilRoused(beside)).toBe(false);
        expect(sleepsUntilRoused(far)).toBe(true);
    });

    it('wakes anywhere once it has lost HP, whatever took it', async () => {
        const { entity, decide } = foe('enemy-0', { x: 10, y: 1 }, ASLEEP());
        entity.stats.hp -= 1;
        await oneTurn([entity]);
        expect(sleepsUntilRoused(entity)).toBe(false);
        expect(decide).toHaveBeenCalledOnce();
    });

    it('does not wake a foe a move put to sleep', async () => {
        const { entity, decide } = foe('enemy-0', { x: 5, y: 2 }, [{ type: 'sleep', turnsLeft: 4 }]);
        await oneTurn([entity]);
        expect(hasStatus(entity, 'sleep')).toBe(true);
        expect(decide).not.toHaveBeenCalled();
    });
});

describe('a follower\'s copy', () => {
    it('wakes when the host moves it, and when the host says it is hurt', async () => {
        const moved = foe('enemy-0', { x: 10, y: 1 }, ASLEEP()).entity;
        const hurt = foe('enemy-1', { x: 10, y: 3 }, ASLEEP()).entity;
        const still = foe('enemy-2', { x: 8, y: 1 }, ASLEEP()).entity;
        const { engine, log } = await oneTurn([moved, hurt, still], [], true);
        engine.applyReplicatedEnemyMove('enemy-0', { x: 9, y: 1 }, 'left');
        engine.setReplicatedEnemyHp('enemy-1', hurt.stats.hp - 1);
        engine.setReplicatedEnemyHp('enemy-2', still.stats.maxHp);
        expect([moved, hurt, still].map(sleepsUntilRoused)).toEqual([false, false, true]);
        expect(log.filter(key => key === WOKE)).toHaveLength(2);
    });

    it('takes the host\'s word that it woke', async () => {
        const { entity } = foe('enemy-0', { x: 10, y: 1 }, ASLEEP());
        const { engine } = await oneTurn([entity], [], true);
        engine.endReplicatedEnemyStatuses('enemy-0', ['sleep']);
        expect(sleepsUntilRoused(entity)).toBe(false);
    });
});
