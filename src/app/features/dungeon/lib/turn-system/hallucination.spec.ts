import { vi } from 'vitest';
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);
import type { Scene } from 'phaser';
import type { SeededModifierId } from '@singularity/pmd-contracts';
import type { PokemonConfig } from '../../../../shared/config/pokemon.config';
import { KECLEON_SHOPKEEPER_ID } from '../../../../shared/config/shops/kecleon-shop.config';
import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';
import type { PokemonLoaderService } from '../../../../shared/lib/pokemon-sprite/pokemon-loader.service';
import { gameplayRng, seedGameplayRng } from '../../../../shared/lib/util/rng';
import { DungeonStateManager } from '../dungeon-state';
import type { EnemyEntity } from './enemy-entity';
import { EnemySpawner, captureEnemyCarry, drawnSpotSeed, wildSpotSeed } from './enemy-spawner';
import type { SpawnOptions } from './enemy-spawner';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { EntityAction } from './entity-types';
import { wildIllusionGuise } from './illusion';
import { TurnEngine } from './turn-engine';

/**
 * Hallucination, the Weekly Trial's omen (doc 95 §3): every wild body wears
 * an Illusion guise off its floor's table, and the floor's layout is
 * revealed on arrival. The guise's log, sprite and drop are Illusion's own
 * (`shield-abilities.spec.ts`).
 */

const FLOOR_SEED = 0x2c05_809a;
const TABLE: PokemonConfig[] = [
    { id: '0019', name: 'Rattata' },
    { id: '0074', name: 'Geodude' },
    { id: '0016', name: 'Pidgey' },
    { id: '0570', name: 'Zorua' },
];
const NAMES = TABLE.map(entry => entry.name);
const ids = Array.from({ length: 400 }, (_, i) => `enemy-${i}`);
const worn = (species: string, id: string, floorSeed = FLOOR_SEED) =>
    wildIllusionGuise(species, TABLE, floorSeed, id, true)?.species;

describe('wildIllusionGuise under the omen', () => {
    it('gives every body any species of the table, its own and an Illusion holder included, evenly', () => {
        const counts = new Map<string, number>();
        for (const id of ids) {
            const guise = wildIllusionGuise('Geodude', TABLE, FLOOR_SEED, id, true);
            expect(guise?.name).toBe(guise?.species);
            counts.set(guise!.species, (counts.get(guise!.species) ?? 0) + 1);
        }
        expect([...counts.keys()].sort()).toEqual([...NAMES].sort());
        for (const count of counts.values()) {
            expect(count).toBeGreaterThan(70);
            expect(count).toBeLessThan(130);
        }
    });

    it('counts a species once however many rows the table gives it', () => {
        const twice = [...TABLE, TABLE[0], TABLE[0]];
        for (const id of ids.slice(0, 40)) {
            expect(wildIllusionGuise('Pidgey', twice, FLOOR_SEED, id, true)?.species).toBe(worn('Pidgey', id));
        }
    });

    /**
     * What a seeded floor shows. A change here is a floor that moved: see
     * `generator-version.ts`'s list of what a bump covers.
     */
    it('pins the draws of a fixed floor', () => {
        expect(ids.slice(0, 8).map(id => worn('Geodude', id))).toEqual([
            'Geodude', 'Rattata', 'Geodude', 'Zorua', 'Pidgey', 'Geodude', 'Pidgey', 'Geodude',
        ]);
        expect(ids.slice(0, 8).map(id => worn('Geodude', id, 7))).toEqual([
            'Geodude', 'Pidgey', 'Geodude', 'Rattata', 'Rattata', 'Geodude', 'Rattata', 'Pidgey',
        ]);
    });

    it("leaves a real Zorua the guise it wears with no omen, and never lets it show itself", () => {
        for (const id of ids.slice(0, 40)) {
            const own = wildIllusionGuise('Zorua', TABLE, FLOOR_SEED, id);
            expect(own).toBeDefined();
            expect(wildIllusionGuise('Zorua', TABLE, FLOOR_SEED, id, true)).toEqual(own);
        }
    });

    it("runs on a stream apart from Illusion's own", () => {
        // The same three names either way, so only the salt can part them.
        const three = TABLE.slice(0, 3);
        const parted = ids.filter(
            id =>
                wildIllusionGuise('Zorua', three, FLOOR_SEED, id)?.species !==
                wildIllusionGuise('Geodude', three, FLOOR_SEED, id, true)?.species,
        );
        expect(parted.length).toBeGreaterThan(200);
    });

    it('never disguises a Kecleon shopkeeper or his hunters, and nobody without the omen', () => {
        expect(wildIllusionGuise('Kecleon', TABLE, FLOOR_SEED, KECLEON_SHOPKEEPER_ID, true)).toBeUndefined();
        expect(wildIllusionGuise('Kecleon', TABLE, FLOOR_SEED, 'kecleon-thief-hunter-0-12', true)).toBeUndefined();
        expect(wildIllusionGuise('Geodude', TABLE, FLOOR_SEED, 'enemy-0')).toBeUndefined();
        expect(wildIllusionGuise('Geodude', [], FLOOR_SEED, 'enemy-0', true)).toBeUndefined();
    });
});

/** A 30×9 open room with four enemy flags, long enough for a reinforcement to land far off. */
function openFloor(): Tile[][] {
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
    return tiles;
}

const deadSprite = { setDepth: () => deadSprite, destroy: () => undefined };
const scene = { add: { sprite: () => deadSprite } } as unknown as Scene;

interface LoadCall { id: string; name: string; spots?: number }

function recordingLoader(calls: LoadCall[]): PokemonLoaderService {
    return {
        loadPokemon: async (_scene: Scene, id: string, name: string, opts?: { spots?: number }) => {
            calls.push({ id, name, spots: opts?.spots });
            return {};
        },
    } as unknown as PokemonLoaderService;
}

const options = (hallucination?: boolean): SpawnOptions => ({
    levelMin: 5, levelMax: 5, movesetSeed: FLOOR_SEED, hallucination,
});

type Spawn = (loader: PokemonLoaderService, pool: PokemonConfig[], opts: SpawnOptions) => Promise<EnemyEntity[]>;
const single = (enemy: EnemyEntity | null): EnemyEntity[] => (enemy ? [enemy] : []);
const SITES: [string, Spawn][] = [
    ['the opening spawn', (loader, pool, opts) =>
        EnemySpawner.spawnEnemies(scene, openFloor(), new EntityGrid(), loader, pool, opts)],
    ['a Monster House wave', (loader, pool, opts) =>
        EnemySpawner.spawnMonsterHouseWave(
            scene, [{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 4, y: 2 }], openFloor(), new EntityGrid(), loader, pool, opts,
        )],
    ['a reinforcement', async (loader, pool, opts) =>
        single(await EnemySpawner.spawnSingleEnemy(
            scene, openFloor(), new EntityGrid(), loader, pool, { x: 1, y: 1 }, 0, opts,
        ))],
    ['a trap summon', async (loader, pool, opts) =>
        single(await EnemySpawner.spawnEnemyNear(
            scene, openFloor(), new EntityGrid(), loader, pool, { x: 4, y: 4 }, 1, 0, opts,
        ))],
];

describe.each(SITES)('%s under the omen', (_name, spawn) => {
    it('dresses every body, loads its sprite as the guise, and keeps its own species', async () => {
        seedGameplayRng(0x95);
        const calls: LoadCall[] = [];
        const enemies = await spawn(recordingLoader(calls), TABLE, options(true));
        expect(enemies.length).toBeGreaterThan(0);
        const drawn = enemies.map(enemy => {
            const guise = wildIllusionGuise(enemy.speciesName, TABLE, FLOOR_SEED, enemy.id, true);
            expect(guise).toBeDefined();
            expect(enemy.stats.illusion).toEqual(guise);
            return guise!.species;
        });
        expect(calls.map(call => call.name).sort()).toEqual(drawn.sort());
        for (const call of calls) expect(TABLE).toContainEqual({ id: call.id, name: call.name });
    });

    it('spends no gameplay draw and moves no roster: the bodies and the next draw are the same without it', async () => {
        const roster = async (hallucination?: boolean) => {
            seedGameplayRng(0x95);
            const enemies = await spawn(recordingLoader([]), TABLE, options(hallucination));
            return {
                bodies: enemies.map(e => [e.speciesName, e.position, e.stats.level, e.stats.maxHp, e.isShiny]),
                next: gameplayRng(),
            };
        };
        expect(await roster(true)).toEqual(await roster());
    });
});

describe('a guise after the spawn', () => {
    const SPINDA_TABLE: PokemonConfig[] = [{ id: '0327', name: 'Spinda' }, { id: '0074', name: 'Geodude' }];

    it('is kept through a same-floor rebuild, and a dropped one is not given again', async () => {
        seedGameplayRng(0x95);
        const enemies = await SITES[0][1](recordingLoader([]), TABLE, options(true));
        const [struck, ...rest] = enemies;
        struck.stats.illusion = undefined;
        const rebuilt = await EnemySpawner.respawnCarried(
            scene, new EntityGrid(), recordingLoader([]), captureEnemyCarry(enemies),
        );
        expect(rebuilt.find(e => e.id === struck.id)?.stats.illusion).toBeUndefined();
        expect(rest.length).toBeGreaterThan(0);
        for (const enemy of rest) {
            expect(rebuilt.find(e => e.id === enemy.id)?.stats.illusion).toEqual(enemy.stats.illusion);
        }
    });

    it("paints a Spinda's spots on a Spinda's sheets only, and the body keeps its seed", async () => {
        expect(drawnSpotSeed('Spinda', 7)).toBe(7);
        expect(drawnSpotSeed('Geodude', 7)).toBeUndefined();
        const faces = new Set<string>();
        for (let seed = 0; seed < 6; seed++) {
            seedGameplayRng(seed);
            const calls: LoadCall[] = [];
            const enemies = await SITES[0][1](recordingLoader(calls), SPINDA_TABLE, options(true));
            await EnemySpawner.respawnCarried(
                scene, new EntityGrid(), recordingLoader(calls), captureEnemyCarry(enemies),
            );
            for (const call of calls.filter(c => c.name !== 'Spinda')) expect(call.spots).toBeUndefined();
            for (const enemy of enemies.filter(e => e.speciesName === 'Spinda')) {
                expect(enemy.spotSeed).toBe(wildSpotSeed('Spinda', enemy.id, options()));
                faces.add(enemy.stats.illusion!.species);
                if (enemy.stats.illusion!.species === 'Spinda') {
                    expect(calls.some(c => c.name === 'Spinda' && c.spots === enemy.spotSeed)).toBe(true);
                }
            }
        }
        // Both cases came up.
        expect(faces).toEqual(new Set(['Spinda', 'Geodude']));
    });
});

describe('the revealed layout', () => {
    const WIDTH = 9;
    const HEIGHT = 4;

    /** One turn of a real engine on a 9×4 floor. `whole` is true when a single reveal covered every tile, walls included. */
    async function arrive(omen: SeededModifierId | null, continues = false) {
        const wall = (y: number) => y === 0 || y === HEIGHT - 1;
        const tiles = Array.from({ length: WIDTH }, () =>
            Array.from({ length: HEIGHT }, (_, y) => {
                const tile = new Tile();
                tile.terrain_flags.terrain_type = wall(y) ? TerrainType.TERRAIN_WALL : TerrainType.TERRAIN_NORMAL;
                tile.room_index = 0;
                return tile;
            }),
        );
        const state = new DungeonStateManager();
        state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
        let turns = 0;
        const revealed: number[] = [];
        const log: string[] = [];
        const lightFloor = vi.fn(() => true);
        const store = {
            dungeonActive: () => turns < 1,
            turnNumber: () => turns,
            advanceTurn: () => { turns++; },
            floorNumber: () => 1,
            belly: () => 100,
            depleteBelly: vi.fn(),
            currentWeather: () => null,
            tickWeather: () => null,
            inventory: () => [],
            setMaxBelly: vi.fn(),
            markExplored: (marked: { x: number; y: number }[]) => {
                const onMap = marked.filter(t => t.x >= 0 && t.x < WIDTH && t.y >= 0 && t.y < HEIGHT);
                if (onMap.length === marked.length) revealed.push(new Set(marked.map(t => `${t.x},${t.y}`)).size);
            },
            lightFloor,
            setMinimapPois: vi.fn(),
            syncEntities: vi.fn(),
            setPhase: vi.fn(),
            terrainData: () => tiles.map(column => column.map(tile => tile.terrain_flags.terrain_type)),
            allyTactic: () => 'normal' as const,
            addMessage: (key: string) => void log.push(key),
            unpaidItems: () => [],
            endReason: () => null,
        };
        const leader = {
            id: 'player', speciesName: 'Treecko', position: { x: 4, y: 1 }, direction: 'right' as const,
            stats: createEntityStats('Treecko', 10), moves: ['Scratch'], isPlayer: true, isAlly: false,
            statuses: [], heldItem: null, executeAction: () => Promise.resolve(),
            waitForAction: () => Promise.resolve<EntityAction>({ type: 'wait' }),
            setConfusionRedirect: vi.fn(), tickIdleWait: () => false, lockInput: vi.fn(),
        };
        const grid = new EntityGrid();
        grid.add(leader as never);
        const engine = new TurnEngine(
            store as never,
            grid,
            { getTileAt: (_x: number, y: number) => ({ type: wall(y) ? 0 : 2, roomIndex: 0 }) } as never,
            leader as never,
            state,
        );
        vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
        engine.setSeededModifier(omen);
        if (continues) engine.continueFloor();
        await engine.run();
        return { whole: revealed.includes(WIDTH * HEIGHT), lightFloor, log };
    }

    it('reveals every tile and lights the floor as it begins, with no line of its own', async () => {
        const f = await arrive('hallucination');
        expect(f.whole).toBe(true);
        expect(f.lightFloor).toHaveBeenCalledOnce();
        expect(f.log.filter(key => key.startsWith('dungeon.log.item.'))).toEqual([]);
    });

    it.each<[string, SeededModifierId | null, boolean]>([
        ['a run with no omen', null, false],
        ['the other omen', 'trawl', false],
        ['a floor already in play (a leader switch)', 'hallucination', true],
    ])('does nothing on %s', async (_name, omen, continues) => {
        const f = await arrive(omen, continues);
        expect(f.whole).toBe(false);
        expect(f.lightFloor).not.toHaveBeenCalled();
    });
});
