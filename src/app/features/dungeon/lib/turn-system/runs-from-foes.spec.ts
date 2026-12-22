import { vi } from 'vitest';

// A real TurnEngine wraps a Phaser EventEmitter in its EventBus; the shared
// factory stands in for the package.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TerrainType, Tile } from '../../../../shared/lib/floor-generator';
import { chebyshev, deltaToDir } from '../../../../shared/lib/grid/grid-util';
import { PMDAnimationDriver } from '../../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';
import { gameplayRng, gameplaySeedForFloor, randInt, seedGameplayRng } from '../../../../shared/lib/util/rng';
import type { GridPosition } from '../../../../shared/types/grid';
import { DungeonGenerator, floorGenerationProps } from '../dungeon-generator/dungeon-generator';
import { groundRegion } from '../dungeon-generator/floor-reachability';
import { dmaTypeForTerrain } from '../dungeon-renderer/dungeon-tile-selector';
import { DungeonStateManager } from '../dungeon-state';
import { CombatResolver } from './combat-resolver';
import { DungeonPathfinder } from './dungeon-pathfinder';
import { EnemyAI } from './enemy-ai';
import { captureEnemyCarry, EnemySpawner } from './enemy-spawner';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';
import { movementCornersClear, movementWallBlocker } from './movement-corners';
import { TurnEngine } from './turn-engine';

/**
 * A wild Pokémon marked `runsFromFoes` (#7152, the thief outlaw): it runs
 * from the team it sees, fights when cornered, and never outlasts a leader
 * who only has melee.
 */
type Foe = DungeonEntity & { lastKnownPlayerPos?: GridPosition };

function body(id: string, species: string, at: GridPosition): Foe {
    const isPlayer = id === 'player';
    return {
        id,
        speciesName: species,
        pokemonId: '0052',
        position: { ...at },
        direction: 'right',
        stats: createEntityStats(species, 20),
        moves: isPlayer ? [] : ['Scratch'],
        isPlayer,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    } as unknown as Foe;
}

function runner(species: string, at: GridPosition): Foe {
    const foe = body('enemy-0', species, at);
    foe.stats.runsFromFoes = true;
    return foe;
}

/** The real engine over `tiles`, so every step obeys the game's own walk rules. */
function engineOn(tiles: Tile[][], leader: DungeonEntity, foe: DungeonEntity) {
    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
    const store = {
        floorNumber: () => 1,
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => [],
        addMessage: () => undefined,
        addDamageTrace: () => undefined,
        syncEntities: () => undefined,
        markExplored: () => undefined,
        setMinimapPois: () => undefined,
        setOnShopCarpet: () => undefined,
        terrainData: () => null,
        turnNumber: () => 1,
    };
    const dataManager = {
        getTileAt: (x: number, y: number) => {
            const tile = tiles[x]?.[y];
            return tile ? { type: dmaTypeForTerrain(tile.terrain_flags.terrain_type) } : undefined;
        },
    };
    const grid = new EntityGrid();
    grid.add(leader);
    grid.add(foe);
    const engine = new TurnEngine(store as never, grid, dataManager as never, leader as never, state as never);
    return { engine, grid };
}

const TERRAIN: Record<string, TerrainType> = {
    '#': TerrainType.TERRAIN_WALL,
    '.': TerrainType.TERRAIN_NORMAL,
    '~': TerrainType.TERRAIN_SECONDARY,
};

/** A 56x32 floor of wall with `rows` drawn at its top left corner. */
function drawn(rows: string[]): Tile[][] {
    return Array.from({ length: 56 }, (_column, x) =>
        Array.from({ length: 32 }, (_row, y) => {
            const tile = new Tile();
            tile.terrain_flags.terrain_type = TERRAIN[rows[y]?.[x] ?? '#'];
            return tile;
        }),
    );
}

const ROOM = drawn([
    '##########',
    '#........#',
    '#........#',
    '#........#',
    '#........#',
    '##########',
]);

describe('a wild Pokémon that runs from the team', () => {
    beforeEach(() => vi.spyOn(console, 'debug').mockImplementation(() => undefined));
    afterEach(() => vi.restoreAllMocks());

    it('steps away from the leader it sees, beside it or across the room, where an ordinary one closes in', () => {
        for (const x of [4, 7]) {
            const leader = body('player', 'Pikachu', { x: 3, y: 2 });
            const foe = runner('Meowth', { x, y: 2 });
            const { engine } = engineOn(ROOM, leader, foe);
            expect(EnemyAI.decide(foe, engine)).toMatchObject({ type: 'move', targetPosition: { x: x + 1, y: 2 } });
            expect(foe.lastKnownPlayerPos).toEqual({ x: 3, y: 2 });

            foe.stats.runsFromFoes = undefined;
            const ordinary = EnemyAI.decide(foe, engine);
            if (x === 4) expect(ordinary.type).toBe('attack');
            else expect(ordinary.targetPosition?.x).toBe(x - 1);
        }
    });

    it('cornered, it fights', () => {
        const leader = body('player', 'Pikachu', { x: 2, y: 2 });
        const foe = runner('Meowth', { x: 1, y: 1 });
        const { engine } = engineOn(ROOM, leader, foe);
        expect(EnemyAI.decide(foe, engine)).toMatchObject({ type: 'attack', direction: 'down-right' });
    });

    it('with nobody in sight, it takes the ordinary turn, draw for draw', () => {
        const turns = (runs: boolean) => {
            const leader = body('player', 'Pikachu', { x: 30, y: 20 });
            const foe = runner('Meowth', { x: 4, y: 2 });
            if (!runs) foe.stats.runsFromFoes = undefined;
            const { engine, grid } = engineOn(ROOM, leader, foe);
            seedGameplayRng(7152);
            const actions = Array.from({ length: 20 }, () => {
                const action = EnemyAI.decide(foe, engine);
                if (action.targetPosition) {
                    const from = foe.position;
                    foe.position = { ...action.targetPosition };
                    grid.moveEntity(foe, from, foe.position);
                }
                return action;
            });
            return { actions, nextDraw: gameplayRng() };
        };
        const ran = turns(true);
        expect(ran.actions.some(a => a.type === 'move')).toBe(true);
        expect(ran).toEqual(turns(false));
    });

    it('runs over ground its pursuer can walk, not out over the water', () => {
        const pool = drawn(['#######', '#...~~#', '#...~~#', '#...~~#', '#######']);
        const foe = runner('Scyther', { x: 3, y: 2 });
        const walker = body('player', 'Pikachu', { x: 2, y: 2 });
        expect(EnemyAI.decide(foe, engineOn(pool, walker, foe).engine).type).toBe('attack');
        // From a leader who can follow it there, it takes the water.
        const flyer = body('player', 'Pidgey', { x: 2, y: 2 });
        expect(EnemyAI.decide(foe, engineOn(pool, flyer, foe).engine))
            .toMatchObject({ type: 'move', targetPosition: { x: 4, y: 2 } });
    });

    it('is still a runner after a leader switch rebuilds the floor', async () => {
        vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockReturnValue({ sprite: {}, shadow: {} } as never);
        vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined);
        vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
        const ordinary = { ...body('enemy-1', 'Meowth', { x: 6, y: 3 }) } as Foe;
        const carry = captureEnemyCarry([runner('Meowth', { x: 4, y: 2 }), ordinary]);
        const [restored, plain] = await EnemySpawner.respawnCarried(
            {} as never, new EntityGrid(), { loadPokemon: async () => ({}) } as never, carry,
        );
        expect(restored.stats.runsFromFoes).toBe(true);
        expect(plain.stats.runsFromFoes).toBeUndefined();
        const { engine } = engineOn(ROOM, body('player', 'Pikachu', { x: 3, y: 2 }), restored);
        expect(EnemyAI.decide(restored, engine)).toMatchObject({ type: 'move', targetPosition: { x: 5, y: 2 } });
    });
});

/** How the leader follows: the shortest way there, or in the runner's own steps. */
type Chaser = 'shortest' | 'trail';

/** The most turns a chase may take, from first sight to the knockout. */
const CHASE_LIMIT = 200;

/**
 * One chase on a generated floor. The leader starts where a player does and
 * has only its regular attack; the runner starts on a seeded ground tile.
 * One action each a turn, the leader first. The leader never faints: what is
 * measured is the chase, not the duel.
 *
 * Returns the turns from the runner's first sight of the leader to its
 * knockout, or Infinity past the limit.
 */
function chase(species: string, dl: number, seed: number, chaser: Chaser): number {
    const { result } = DungeonGenerator.generateReachableFloor({ seed, floorProperties: floorGenerationProps(dl) });
    const step = result.generationSteps[result.generationSteps.length - 1];
    const info = step.dungeon_generation_info;
    const tiles = step.dungeon_data.list_tiles;
    const start = { x: info.player_spawn_x, y: info.player_spawn_y };
    const region = groundRegion(
        tiles.length,
        (x, y) => tiles[x]?.[y]?.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL,
        [start],
    );
    const ground: GridPosition[] = [];
    tiles.forEach((column, x) => column.forEach((_tile, y) => {
        if (region.has(x, y)) ground.push({ x, y });
    }));

    seedGameplayRng(gameplaySeedForFloor(seed));
    const spots = ground.filter(p => chebyshev(p, start) > 1);
    const leader = body('player', 'Pikachu', start);
    const foe = runner(species, spots[randInt(spots.length)]);
    const { engine, grid } = engineOn(tiles, leader, foe);

    const corner = movementWallBlocker(leader, engine);
    const canStep = (from: GridPosition, to: GridPosition) =>
        engine.isWalkableFor(leader, to) && movementCornersClear(from, to, corner);
    const go = (who: DungeonEntity, to: GridPosition) => {
        const from = who.position;
        who.direction = deltaToDir(to.x - from.x, to.y - from.y);
        who.position = { ...to };
        grid.moveEntity(who, from, who.position);
    };
    /** The ground nearest the runner: its own tile, or the shore when it is over water. */
    const nearestGround = (): GridPosition => {
        const gap = (p: GridPosition) => (p.x - foe.position.x) ** 2 + (p.y - foe.position.y) ** 2;
        return ground.reduce((best, p) => (gap(p) < gap(best) ? p : best));
    };

    const trail: GridPosition[] = [{ ...foe.position }];
    let followed = -1;
    const nextStep = (): GridPosition | undefined => {
        if (chaser === 'trail') {
            // The newest of its steps in reach, never one older than the last taken.
            for (let i = trail.length - 1; i > followed; i--) {
                if (chebyshev(trail[i], leader.position) !== 1 || !canStep(leader.position, trail[i])) continue;
                followed = i;
                return trail[i];
            }
        }
        return DungeonPathfinder.findPathBySteps(leader.position, nearestGround(), canStep, 4000)[0];
    };

    let seen = false;
    let chased = 0;
    // The walk to first sight is not the chase; 1000 turns crosses any floor.
    for (let turn = 0; turn < 1000 && chased <= CHASE_LIMIT; turn++) {
        if (seen) chased++;
        if (chebyshev(leader.position, foe.position) === 1 && movementCornersClear(leader.position, foe.position, corner)) {
            leader.direction = deltaToDir(foe.position.x - leader.position.x, foe.position.y - leader.position.y);
            CombatResolver.resolve(leader, { type: 'attack', direction: leader.direction }, engine);
            if (foe.stats.hp <= 0) return chased;
        } else {
            const next = nextStep();
            if (next && !grid.getAt(next)) go(leader, next);
        }
        const action = EnemyAI.decide(foe, engine);
        seen ||= !!foe.lastKnownPlayerPos;
        if (action.type === 'move' && action.targetPosition) {
            go(foe, action.targetPosition);
            trail.push({ ...foe.position });
        } else if (action.type === 'attack') {
            foe.direction = action.direction ?? foe.direction;
            CombatResolver.resolve(foe, action, engine);
            leader.stats.hp = leader.stats.maxHp;
            leader.statuses = [];
        }
    }
    return Infinity;
}

/**
 * At equal speed a runner could circle for good, so this is measured, not
 * assumed. 42 floors, a walker and a flyer (both on the outlaw board's
 * list), and two ways to follow. Before the runner kept to ground its
 * pursuer can walk, the flyer circled the pool of DL 1 seed 14 for as long
 * as it was left to, and pausing it one turn in three did not end it.
 *
 * No Ghost here: any wild Ghost may stand in a wall and strike a leader who
 * cannot strike back, runner or not, so a melee-only chase of one has no
 * bound to hold.
 */
describe('a melee-only leader always catches the runner', () => {
    beforeEach(() => vi.spyOn(console, 'debug').mockImplementation(() => undefined));
    afterEach(() => vi.restoreAllMocks());

    it.each(['Meowth', 'Scyther'].flatMap(species =>
        (['shortest', 'trail'] as const).map(chaser => ({ species, chaser })),
    ))('$species, followed by the $chaser way: within 200 turns on every floor', ({ species, chaser }) => {
        const over: string[] = [];
        for (const dl of [1, 8, 20]) {
            for (let seed = 1; seed <= 14; seed++) {
                const turns = chase(species, dl, seed, chaser);
                if (turns > CHASE_LIMIT) over.push(`DL ${dl} seed ${seed}`);
            }
        }
        expect(over).toEqual([]);
    });
});
