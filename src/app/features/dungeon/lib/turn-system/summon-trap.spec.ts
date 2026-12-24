import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, describe, expect, it } from 'vitest';
import { AppEvents, EventBus } from '../../../../shared/events';
import { BALANCE } from '../../../../shared/config/balance.config';
import { enemySpringsTrap, trapUseLimit } from '../../../../shared/config/trap-rules';
import { TRAP_DEFS, TrapType } from '../../../../shared/config/trap-table';
import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { resetGameplayRng, seedGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import type { GridPosition } from '../../../../shared/types/grid';
import { DungeonStateManager } from '../dungeon-state';
import { EnemyAI } from './enemy-ai';
import { EnemySpawner } from './enemy-spawner';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { StatusEngine } from './status-engine';
import { TileInteractionHandler } from './tile-interaction-handler';
import { TrapEffectHandler } from './trap-effect-handler';
import { TurnEngine } from './turn-engine';
import { pushLogKeys } from '../../../../../testing/log-text';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * The Summon Trap, after the owner's launch-day report (2026-12-02): "The
 * summon trap keeps getting activated by pokemon who are walking around stuck
 * in a corridor. ideally a summon trap only works 1 or twice and that's it."
 *
 * Three rules are fenced here:
 *  1. it is SPENT after `BALANCE.trapSummonUses` springs (2) and leaves the
 *     floor, and the count comes back with a resumed floor;
 *  2. a WILD Pokémon does not spring it at all, nor the Pokémon Trap or the
 *     Trigger Trap (`BALANCE.trap*EnemiesSpring`), nor through a Random Trap;
 *  3. what it summons is held to the floor's enemy cap and never stands on a
 *     trap.
 *
 * The party half (the count in `FloorSimState`, replayed on every peer) is
 * `features/multiplayer/lib/floor-sim.spec.ts`.
 *
 * ## The report, as a sim
 *
 * Two 5×5 rooms joined by one eight-tile corridor, a Summon Trap in the
 * middle of it, and one wild Pokémon in the corridor on the real wander AI.
 * The leader stands in a sealed pocket far out of sight and waits, so
 * nothing on the floor ever has a target, and everything the trap summons
 * wanders on the same AI.
 *
 * Measured on this floor BEFORE the fix, 50 turns: on the seed below the trap
 * fired 11 times and the floor went from 1 enemy to 8, the cap
 * (`BALANCE.maxEnemiesAfterReinforcements`), by turn 13. Seven seeds of eight
 * reached the cap inside 22 turns (the trap fired 4 to 11 times), and the
 * eighth reached it by turn 185. Over 200 turns it fired 10 to 31 times.
 * Once the floor was full the trap kept firing into the cap ("…but nothing
 * appeared"), so every enemy the party felled was replaced on the next pass.
 * `the unfixed rules` below keeps that behaviour runnable behind the BALANCE
 * knobs.
 *
 * Why the walker keeps coming back (left as it is here; a ticket was filed
 * with this change). `EnemyAI.corridorWander` carries a wanderer the whole
 * length of a corridor. The corridor's last tile before a room has four
 * walkable neighbors (the corridor behind and three room tiles), so
 * `isInRoom` calls it a room and `randomWander` picks a step with no memory
 * of the heading. The two diagonals cut a wall corner, so the only legal
 * steps are on into the room and back the way it came: half the time the
 * walker turns round in the doorway and is carried the whole length again.
 * Once inside, the room wander is a uniform random walk with no exit in
 * mind, so it also drifts back out of the door it came in by. On this floor
 * a lone walker (nothing summoned) spent 6 to 49 of its 50 turns in the
 * corridor over eight seeds, and crossed the trap up to 7 times.
 */

const WIDTH = 44;
const HEIGHT = 7;
/** Two 5×5 rooms (x 1..5 and x 14..18, y 1..5) joined by one corridor. */
const CORRIDOR = { y: 3, from: 6, to: 13 };
const CORRIDOR_TRAP: GridPosition = { x: 9, y: 3 };
/** The middle of the west room, with every neighbor walkable. */
const ROOM_TRAP: GridPosition = { x: 3, y: 3 };
/** The leader's sealed pocket: no path to the rooms, far out of any sight. */
const POCKET: GridPosition = { x: 42, y: 3 };
const SEED = 0x5ca1ab1e;

function isFloor(x: number, y: number): boolean {
    if (x === POCKET.x && y === POCKET.y) return true;
    if (y === CORRIDOR.y && x >= CORRIDOR.from && x <= CORRIDOR.to) return true;
    const inRoomRows = y >= 1 && y <= 5;
    return inRoomRows && ((x >= 1 && x <= 5) || (x >= 14 && x <= 18));
}

function floorTiles(): Tile[][] {
    const tiles: Tile[][] = [];
    for (let x = 0; x < WIDTH; x++) {
        tiles[x] = [];
        for (let y = 0; y < HEIGHT; y++) {
            const tile = new Tile();
            tile.terrain_flags.terrain_type = isFloor(x, y)
                ? TerrainType.TERRAIN_NORMAL
                : TerrainType.TERRAIN_WALL;
            tile.room_index = 0xff;
            tiles[x][y] = tile;
        }
    }
    return tiles;
}

let enemySeq = 0;

/**
 * A wild Pokémon whose body is a position and a facing. `wanders` puts it on
 * the real AI; without it the Pokémon stands still, for the tests where the
 * leader does the walking and a fight would only be noise.
 */
function wildPokemon(pos: GridPosition, wanders: boolean): DungeonEntity {
    const self = {
        id: `enemy-${enemySeq++}`,
        speciesName: 'Rattata',
        pokemonId: '0019',
        position: { ...pos },
        direction: 'right',
        stats: createEntityStats('Rattata', 5),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: (context: TurnEngineContext) =>
            Promise.resolve<EntityAction>(
                wanders ? EnemyAI.decide(self as unknown as DungeonEntity, context) : { type: 'wait' },
            ),
        executeAction: (action: EntityAction) => {
            if (action.direction) self.direction = action.direction;
            return Promise.resolve();
        },
        destroy: () => undefined,
    };
    return self as unknown as DungeonEntity;
}

/** Where the (spied) spawner put each summoned body, in order. */
const SPAWNED_AT: GridPosition[] = [];

/**
 * `EnemySpawner.spawnEnemyNear`'s own placement rule without the sprite:
 * the nearest free plain-floor tile in the square that the caller has not
 * ruled out, candidates in the spawner's order.
 */
function spySpawner(wanders: boolean) {
    SPAWNED_AT.length = 0;
    return vi
        .spyOn(EnemySpawner, 'spawnEnemyNear')
        .mockImplementation((_scene, listTiles, entityGrid, _loader, _pool, center, radius, ...rest) => {
            const blocked = rest[2];
            const candidates: GridPosition[] = [];
            for (let dx = -radius; dx <= radius; dx++) {
                for (let dy = -radius; dy <= radius; dy++) {
                    const pos = { x: center.x + dx, y: center.y + dy };
                    const tile = listTiles[pos.x]?.[pos.y];
                    if (!tile || tile.terrain_flags.terrain_type !== 1) continue;
                    if (entityGrid.getAt(pos) || blocked?.(pos)) continue;
                    candidates.push(pos);
                }
            }
            const distance = (pos: GridPosition) =>
                Math.abs(pos.x - center.x) + Math.abs(pos.y - center.y);
            candidates.sort((a, b) => distance(a) - distance(b));
            const at = candidates[0];
            if (!at) return Promise.resolve(null);
            SPAWNED_AT.push(at);
            return Promise.resolve(wildPokemon(at, wanders) as never);
        });
}

interface SimOptions {
    turns: number;
    /** Wild Pokémon on the floor at the start, and whether they wander. */
    wild?: GridPosition[];
    wanders?: boolean;
    /** Traps laid by hand, as `DungeonScene.placeDebugTrap` lays them. */
    traps: { at: GridPosition; type: TrapType }[];
    /** Where the leader starts, and the steps it takes (then it waits). */
    leaderAt?: GridPosition;
    leaderSteps?: GridPosition[];
}

function sim(options: SimOptions) {
    enemySeq = 0;
    let turns = 0;
    const keys: string[] = [];
    const population: number[] = [];
    const tiles = floorTiles();
    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
    for (const trap of options.traps) state.setTrapAt(trap.at.x, trap.at.y, trap.type);

    const grid = new EntityGrid();
    const steps = [...(options.leaderSteps ?? [])];
    const leader = {
        id: 'player',
        speciesName: 'Charmander',
        pokemonId: '0004',
        position: { ...(options.leaderAt ?? POCKET) },
        direction: 'down' as const,
        stats: createEntityStats('Charmander', 10),
        moves: ['Scratch'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
        setConfusionRedirect: vi.fn(),
        waitForAction: () => {
            const to = steps.shift();
            return Promise.resolve<EntityAction>(
                to ? { type: 'move', direction: 'down', targetPosition: to } : { type: 'wait' },
            );
        },
        executeAction: () => Promise.resolve(),
        tickIdleWait: () => false,
        lockInput: vi.fn(),
    };
    grid.add(leader as never);
    const wild = (options.wild ?? []).map(pos => wildPokemon(pos, options.wanders === true));
    for (const body of wild) grid.add(body);
    const liveEnemies = () => grid.getAllEnemies().filter(enemy => enemy.stats.hp > 0);

    const store = {
        dungeonActive: () => turns < options.turns,
        turnNumber: () => turns,
        advanceTurn: () => {
            turns++;
            population.push(liveEnemies().length);
        },
        floorNumber: () => 1,
        belly: () => 100,
        depleteBelly: vi.fn(),
        currentWeather: () => null,
        tickWeather: vi.fn(() => null),
        inventory: () => [],
        allyTactic: () => 'normal' as const,
        allyTacticFor: () => 'normal' as const,
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        showFloorBanner: vi.fn(),
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        terrainData: () => null,
        addMessage: pushLogKeys(keys),
    };
    const engine = new TurnEngine(
        store as never,
        grid,
        {
            getTileAt: (x: number, y: number) =>
                x >= 0 && y >= 0 && x < WIDTH && y < HEIGHT
                    ? { type: isFloor(x, y) ? 2 : 0, roomIndex: 0xff }
                    : null,
        } as never,
        leader as never,
        state as never,
    );
    engine.setEnemies(wild);
    engine.setSpawnerContext(
        {} as never,
        tiles,
        { loadPokemon: () => Promise.resolve(null) } as never,
        [{ id: '0019', name: 'Rattata' }] as never,
    );
    engine.setFloorTurnLimit(0);
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();

    const count = (key: string) => keys.filter(logged => logged === key).length;
    const trapAt = (at: GridPosition) =>
        state.getTrapLocations().find(trap => trap.x === at.x && trap.y === at.y);
    return { engine, state, grid, keys, population, leader, liveEnemies, count, trapAt };
}

/** The shipped knobs, to put back after a test turned one. */
const SHIPPED = {
    trapSummonUses: BALANCE.trapSummonUses,
    trapSummonEnemiesSpring: BALANCE.trapSummonEnemiesSpring,
    trapPokemonEnemiesSpring: BALANCE.trapPokemonEnemiesSpring,
    trapTriggerEnemiesSpring: BALANCE.trapTriggerEnemiesSpring,
    trapEnemiesSpring: BALANCE.trapEnemiesSpring,
};
const knobs = BALANCE as unknown as {
    trapSummonUses: number;
    trapSummonEnemiesSpring: boolean;
    trapPokemonEnemiesSpring: boolean;
    trapTriggerEnemiesSpring: boolean;
    trapEnemiesSpring: boolean;
};

afterEach(() => {
    Object.assign(knobs, SHIPPED);
    vi.restoreAllMocks();
    resetGameplayRng();
});

/** One wild Pokémon in the corridor, facing the trap two tiles ahead. */
const PATROL = {
    wild: [{ x: CORRIDOR.from + 1, y: CORRIDOR.y }],
    wanders: true,
    traps: [{ at: CORRIDOR_TRAP, type: TrapType.Summon }],
};

describe('a wild Pokémon pacing a corridor over a Summon Trap (owner 2026-12-02)', () => {
    it('ships with the trap spent after two uses, and wild Pokémon not springing it', () => {
        expect(BALANCE.trapSummonUses).toBe(2);
        expect(trapUseLimit(TrapType.Summon)).toBe(2);
        expect(enemySpringsTrap(TrapType.Summon)).toBe(false);
        expect(enemySpringsTrap(TrapType.Pokemon)).toBe(false);
        expect(enemySpringsTrap(TrapType.Trigger)).toBe(false);
    });

    it('the unfixed rules: the trap fires again and again and fills the floor to its cap', async () => {
        // What shipped until 2026-12-02, kept runnable behind the knobs.
        knobs.trapSummonEnemiesSpring = true;
        knobs.trapSummonUses = 0;
        seedGameplayRng(SEED);
        spySpawner(true);
        const run = sim({ turns: 50, ...PATROL });

        await run.engine.run();

        const cap = BALANCE.maxEnemiesAfterReinforcements;
        expect(run.count('dungeon.log.trap.summon')).toBeGreaterThan(4);
        expect(run.population.at(-1)).toBe(cap);
        // The cap is reached in the first half of the fifty turns…
        expect(run.population.findIndex(enemies => enemies >= cap)).toBeLessThan(25);
        // …and is the only thing that ever stops it: the trap fires into it
        expect(run.count('dungeon.log.trap.nothing-appeared')).toBeGreaterThan(0);
        expect(Math.max(...run.population)).toBe(cap);
        expect(run.trapAt(CORRIDOR_TRAP)).toBeDefined();
    });

    it('fixed: fifty turns of pacing over it summon nothing and leave it unseen', async () => {
        seedGameplayRng(SEED);
        const spawner = spySpawner(true);
        const run = sim({ turns: 50, ...PATROL });

        await run.engine.run();

        expect(run.population).toHaveLength(50);
        expect(new Set(run.population)).toEqual(new Set([1]));
        expect(spawner).not.toHaveBeenCalled();
        // Not sprung, not revealed, nothing said, no use spent
        expect(run.keys.filter(key => key.startsWith('dungeon.log.trap.'))).toEqual([]);
        expect(run.trapAt(CORRIDOR_TRAP)).toEqual({ ...CORRIDOR_TRAP, trapType: TrapType.Summon, revealed: false });
        expect(run.state.getTrapUses()).toEqual({});
    });

    it('the use count alone ends it too: with wild Pokémon springing it, it fires twice', async () => {
        // The two rules are independent. With the enemy rule switched off the
        // limit still spends the trap after two springs, whoever springs it.
        knobs.trapSummonEnemiesSpring = true;
        seedGameplayRng(SEED);
        spySpawner(true);
        const run = sim({ turns: 50, ...PATROL });

        await run.engine.run();

        expect(run.count('dungeon.log.trap.summon')).toBe(2);
        expect(run.count('dungeon.log.trap.spent')).toBe(1);
        expect(run.trapAt(CORRIDOR_TRAP)).toBeUndefined();
        expect(Math.max(...run.population)).toBeLessThanOrEqual(1 + 2 * BALANCE.trapSummonMax);
    });
});

describe('the Summon Trap is spent after its uses (BALANCE.trapSummonUses)', () => {
    /**
     * The leader steps onto the trap in the middle of the west room and off
     * it again, diagonally, three times. A diagonal, because the summoned
     * Pokémon take the nearest free tiles (the four beside the trap first)
     * and stand still: the leader's way back has to stay open.
     */
    const AWAY: GridPosition = { x: 4, y: 4 };
    const THREE_VISITS = [ROOM_TRAP, AWAY, ROOM_TRAP, AWAY, ROOM_TRAP, AWAY];

    it('springs for the player twice, says it is spent, and is gone on the third step', async () => {
        seedGameplayRng(SEED);
        spySpawner(false);
        const emit = vi.spyOn(EventBus, 'emit');
        const run = sim({
            turns: 6,
            traps: [{ at: ROOM_TRAP, type: TrapType.Summon }],
            leaderAt: AWAY,
            leaderSteps: THREE_VISITS,
        });

        await run.engine.run();

        expect(run.count('dungeon.log.trap.sprung')).toBe(2);
        expect(run.count('dungeon.log.trap.summon')).toBe(2);
        // The log reads: sprung, enemies appeared, spent (the last time only)
        const trapLines = run.keys.filter(key => key.startsWith('dungeon.log.trap.'));
        expect(trapLines).toEqual([
            'dungeon.log.trap.sprung',
            'dungeon.log.trap.summon',
            'dungeon.log.trap.sprung',
            'dungeon.log.trap.summon',
            'dungeon.log.trap.spent',
        ]);
        // Off the tile state, and the scene is told to take the sprite away
        expect(run.trapAt(ROOM_TRAP)).toBeUndefined();
        expect(run.engine.hasTrapAt(ROOM_TRAP)).toBe(false);
        const spentEvents = emit.mock.calls.filter(([event]) => event === AppEvents.TRAP_SPENT);
        expect(spentEvents).toEqual([
            [AppEvents.TRAP_SPENT, { ...ROOM_TRAP, trapType: TrapType.Summon }],
        ]);
        // A spent trap is not a smashed one: nothing reports it as a smash
        expect(emit.mock.calls.some(([event]) => event === AppEvents.TRAP_DESTROYED)).toBe(false);
        // Between 2 and 6 Pokémon came, and the third step called nobody
        expect(run.liveEnemies().length).toBeGreaterThanOrEqual(2 * BALANCE.trapSummonMin);
        expect(run.liveEnemies().length).toBeLessThanOrEqual(2 * BALANCE.trapSummonMax);
        expect(run.population[5]).toBe(run.population[2]);
    });

    it('an ally springs it as the leader does: it is the player’s side', () => {
        const state = new DungeonStateManager();
        state.processGenerationResult(floorTiles(), NEUTRAL_LOOT_KEY);
        state.setTrapAt(ROOM_TRAP.x, ROOM_TRAP.y, TrapType.Summon);
        const handler = new TileInteractionHandler(state, {} as never);
        const ally = { ...wildPokemon(ROOM_TRAP, false), id: 'ally-1', isAlly: true } as DungeonEntity;
        ally.stats.iq = 0;
        const context = { addMessage: () => undefined } as unknown as TurnEngineContext;

        expect(handler.checkTile(ally, ROOM_TRAP, context)).toEqual({
            type: 'trap',
            trapType: TrapType.Summon,
            hiddenTrap: true,
        });
    });

    it('a limit of 1 spends it on the first spring, and 0 leaves it armed forever', async () => {
        knobs.trapSummonUses = 1;
        seedGameplayRng(SEED);
        spySpawner(false);
        const once = sim({
            turns: 6,
            traps: [{ at: ROOM_TRAP, type: TrapType.Summon }],
            leaderAt: AWAY,
            leaderSteps: THREE_VISITS,
        });
        await once.engine.run();
        expect(once.count('dungeon.log.trap.summon')).toBe(1);
        expect(once.trapAt(ROOM_TRAP)).toBeUndefined();

        knobs.trapSummonUses = 0;
        expect(trapUseLimit(TrapType.Summon)).toBeUndefined();
        seedGameplayRng(SEED);
        spySpawner(false);
        const forever = sim({
            turns: 6,
            traps: [{ at: ROOM_TRAP, type: TrapType.Summon }],
            leaderAt: AWAY,
            leaderSteps: THREE_VISITS,
        });
        await forever.engine.run();
        expect(forever.count('dungeon.log.trap.summon')).toBe(3);
        expect(forever.count('dungeon.log.trap.spent')).toBe(0);
        expect(forever.trapAt(ROOM_TRAP)?.revealed).toBe(true);
    });

    it('no other trap has a use limit', () => {
        for (const def of TRAP_DEFS) {
            expect(trapUseLimit(def.type) !== undefined, def.type).toBe(def.type === TrapType.Summon);
        }
        const state = new DungeonStateManager();
        state.processGenerationResult(floorTiles(), NEUTRAL_LOOT_KEY);
        state.setTrapAt(ROOM_TRAP.x, ROOM_TRAP.y, TrapType.Slow);
        for (let spring = 0; spring < 5; spring++) {
            expect(state.useTrap(ROOM_TRAP.x, ROOM_TRAP.y)).toBeNull();
        }
        expect(state.getTileStateAt(ROOM_TRAP.x, ROOM_TRAP.y)?.hasTrap?.trapType).toBe(TrapType.Slow);
        expect(state.getTrapUses()).toEqual({});
    });

    it('a Random Trap that fires a summon is not counted: the tile’s own trap is', async () => {
        // Three visits, each one a summon by way of the Random Trap. It is
        // the Summon Trap that is spent after two, not the summon effect.
        seedGameplayRng(SEED);
        spySpawner(false);
        vi.spyOn(TrapEffectHandler.prototype, 'random').mockImplementation(function (
            this: TrapEffectHandler,
            entity,
            context,
        ) {
            return this.applyTrapEffect(TrapType.Summon, entity, context);
        });
        const run = sim({
            turns: 6,
            traps: [{ at: ROOM_TRAP, type: TrapType.Random }],
            leaderAt: AWAY,
            leaderSteps: THREE_VISITS,
        });

        await run.engine.run();

        expect(run.count('dungeon.log.trap.summon')).toBe(3);
        expect(run.count('dungeon.log.trap.spent')).toBe(0);
        expect(run.trapAt(ROOM_TRAP)?.trapType).toBe(TrapType.Random);
        expect(run.state.getTrapUses()).toEqual({});
    });
});

describe('a spent Summon Trap survives a mid-run reload (the quicksave’s trapUses)', () => {
    /** A floor as the scene builds it: traps hashed from the floor's seed. */
    function builtFloor(salt: number): { state: DungeonStateManager; traps: GridPosition[] } {
        const tiles = floorTiles();
        const trapTiles = [ROOM_TRAP, { x: 16, y: 2 }, CORRIDOR_TRAP];
        for (const at of trapTiles) tiles[at.x][at.y].spawn_or_visibility_flags.f_trap = true;
        const state = new DungeonStateManager();
        state.setTrapSalt(salt, [TrapType.Summon]);
        state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
        return { state, traps: trapTiles };
    }

    it('the rebuilt floor gets its spent trap back spent and its used one with one use left', () => {
        const before = builtFloor(77);
        const [spent, usedOnce, untouched] = before.traps;
        expect(before.state.useTrap(spent.x, spent.y)).toEqual({
            trapType: TrapType.Summon,
            uses: 1,
            spent: false,
        });
        expect(before.state.useTrap(spent.x, spent.y)?.spent).toBe(true);
        before.state.revealTrap(usedOnce.x, usedOnce.y);
        before.state.useTrap(usedOnce.x, usedOnce.y);

        // What `quicksaveRun` parks, through the save's JSON and back
        const parked = JSON.parse(JSON.stringify(before.state.getTrapUses())) as Record<string, number>;
        expect(parked).toEqual({ [`${spent.x},${spent.y}`]: 2, [`${usedOnce.x},${usedOnce.y}`]: 1 });

        // The reload: the same seed lays all three traps again, unsprung
        const after = builtFloor(77);
        expect(after.state.getTrapLocations()).toHaveLength(3);
        after.state.restoreTrapUses(parked);

        const tile = (at: GridPosition) => after.state.getTileStateAt(at.x, at.y)?.hasTrap;
        expect(tile(spent)).toBeUndefined();
        // Sprung once before the park: seen, and one use from spent
        expect(tile(usedOnce)).toEqual({ trapType: TrapType.Summon, revealed: true });
        expect(after.state.useTrap(usedOnce.x, usedOnce.y)).toEqual({
            trapType: TrapType.Summon,
            uses: 2,
            spent: true,
        });
        expect(tile(untouched)).toEqual({ trapType: TrapType.Summon, revealed: false });
        // …and a second park carries the same ledger forward
        expect(after.state.getTrapUses()).toEqual({ ...parked, [`${usedOnce.x},${usedOnce.y}`]: 2 });
    });

    it('a count from elsewhere only ever raises ours (the party ledger’s rule)', () => {
        const { state } = builtFloor(77);
        state.useTrap(ROOM_TRAP.x, ROOM_TRAP.y);
        // A teammate's first spring, ordered after ours: still one use left
        expect(state.syncTrapUses(ROOM_TRAP.x, ROOM_TRAP.y, 1)).toEqual({
            trapType: TrapType.Summon,
            uses: 1,
            spent: false,
        });
        // The floor's count reaches the limit: spent here as well
        expect(state.syncTrapUses(ROOM_TRAP.x, ROOM_TRAP.y, 2)?.spent).toBe(true);
        expect(state.syncTrapUses(ROOM_TRAP.x, ROOM_TRAP.y, 2)).toBeNull();
        expect(state.getTileStateAt(ROOM_TRAP.x, ROOM_TRAP.y)?.hasTrap).toBeUndefined();
    });

    it('a save from before the count, or a damaged one, changes nothing', () => {
        const { state } = builtFloor(77);
        state.restoreTrapUses({});
        state.restoreTrapUses({ 'not-a-tile': 2, '40,40': 2, [`${ROOM_TRAP.x},${ROOM_TRAP.y}`]: Number.NaN });
        expect(state.getTrapLocations()).toHaveLength(3);
        expect(state.getTrapUses()).toEqual({});
    });
});

describe('wild Pokémon do not spring the traps that call more of them', () => {
    function floor(trapType: TrapType) {
        const state = new DungeonStateManager();
        state.processGenerationResult(floorTiles(), NEUTRAL_LOOT_KEY);
        state.setTrapAt(ROOM_TRAP.x, ROOM_TRAP.y, trapType);
        const keys: string[] = [];
        const context = { addMessage: pushLogKeys(keys) } as unknown as TurnEngineContext;
        const handler = new TileInteractionHandler(state, {} as never);
        return { state, handler, context, keys };
    }

    for (const trapType of [TrapType.Summon, TrapType.Pokemon, TrapType.Trigger]) {
        it(`a wild Pokémon walks over a ${trapType} Trap as if it were not there`, () => {
            const { state, handler, context, keys } = floor(trapType);
            const emit = vi.spyOn(EventBus, 'emit');
            const wild = wildPokemon(ROOM_TRAP, false);

            expect(handler.checkTile(wild, ROOM_TRAP, context)).toEqual({ type: 'none' });

            expect(keys).toEqual([]);
            expect(emit).not.toHaveBeenCalled();
            expect(state.getTileStateAt(ROOM_TRAP.x, ROOM_TRAP.y)?.hasTrap).toEqual({
                trapType,
                revealed: false,
            });
            // …and it is still there for the player's side
            const leader = { ...wildPokemon(ROOM_TRAP, false), id: 'player', isPlayer: true } as DungeonEntity;
            expect(handler.checkTile(leader, ROOM_TRAP, context)).toEqual({ type: 'trap', trapType, hiddenTrap: true });
        });
    }

    it('no trap catches a wild Pokémon as shipped (EoS, dec7 pass)', () => {
        for (const def of TRAP_DEFS) {
            expect(enemySpringsTrap(def.type), def.type).toBe(false);
        }
    });

    it('with trapEnemiesSpring on, every other trap catches a wild Pokémon again', () => {
        knobs.trapEnemiesSpring = true;
        const spared = new Set<string>([TrapType.Summon, TrapType.Pokemon, TrapType.Trigger]);
        for (const def of TRAP_DEFS) {
            expect(enemySpringsTrap(def.type), def.type).toBe(!spared.has(def.type));
        }
        const { handler, context } = floor(TrapType.Slumber);
        const wild = wildPokemon(ROOM_TRAP, false);
        wild.stats.types = ['Normal'];
        expect(handler.checkTile(wild, ROOM_TRAP, context)).toEqual({
            type: 'trap',
            trapType: TrapType.Slumber,
            hiddenTrap: true,
        });
    });

    it('each rule is its own BALANCE flag', () => {
        knobs.trapPokemonEnemiesSpring = true;
        expect(enemySpringsTrap(TrapType.Pokemon)).toBe(true);
        expect(enemySpringsTrap(TrapType.Summon)).toBe(false);
        expect(enemySpringsTrap(TrapType.Trigger)).toBe(false);
        const { handler, context } = floor(TrapType.Pokemon);
        expect(handler.checkTile(wildPokemon(ROOM_TRAP, false), ROOM_TRAP, context).type).toBe('trap');
    });

    it('a Random Trap sprung by a wild Pokémon never fires one of them', () => {
        // Only reachable with the general rule on: as shipped no wild
        // Pokémon springs the Random Trap at all (`trapEnemiesSpring`).
        knobs.trapEnemiesSpring = true;
        const effects = new TrapEffectHandler(
            {
                inventory: () => [],
                dropRandomItem: () => null,
                convertRandomItem: () => null,
                stickableSlots: () => [],
                makeInventorySlotSticky: () => null,
            } as never,
            new StatusEngine(() => 0.5),
        );
        const context = { addMessage: () => undefined } as unknown as TurnEngineContext;
        // Sweep the one draw across the whole table, for both sides
        const outcomes = (stepper: () => DungeonEntity) => {
            const seen = { summon: 0, alarm: 0 };
            for (let step = 0; step < 200; step++) {
                setGameplayRng(() => (step + 0.5) / 200);
                const result = effects.applyTrapEffect(TrapType.Random, stepper(), context);
                if (result.summon) seen.summon++;
                if (result.alarm) seen.alarm++;
            }
            return seen;
        };

        expect(outcomes(() => wildPokemon(ROOM_TRAP, false))).toEqual({ summon: 0, alarm: 0 });
        const player = outcomes(
            () => ({ ...wildPokemon(ROOM_TRAP, false), id: 'player', isPlayer: true }) as DungeonEntity,
        );
        expect(player.summon).toBeGreaterThan(0);
        expect(player.alarm).toBeGreaterThan(0);
    });
});

describe('what a Summon Trap calls is capped, and never stands on a trap', () => {
    const AWAY: GridPosition = { x: 4, y: 4 };
    /** Wild Pokémon parked in the east room, out of the way. */
    const parked = (count: number): GridPosition[] =>
        Array.from({ length: count }, (_, i) => ({ x: 14 + (i % 5), y: 1 + Math.floor(i / 5) }));

    it('a full floor gets nothing more: the enemy cap holds for a summon', async () => {
        const cap = BALANCE.maxEnemiesAfterReinforcements;
        seedGameplayRng(SEED);
        const spawner = spySpawner(false);
        const run = sim({
            turns: 1,
            wild: parked(cap),
            traps: [{ at: ROOM_TRAP, type: TrapType.Summon }],
            leaderAt: AWAY,
            leaderSteps: [ROOM_TRAP],
        });

        await run.engine.run();

        expect(run.count('dungeon.log.trap.summon')).toBe(1);
        expect(spawner).not.toHaveBeenCalled();
        expect(run.liveEnemies()).toHaveLength(cap);
        expect(run.count('dungeon.log.trap.nothing-appeared')).toBe(1);
    });

    it('one below the cap gets exactly one, however many the trap rolled', async () => {
        const cap = BALANCE.maxEnemiesAfterReinforcements;
        // The top of the roll: the trap asks for trapSummonMax
        setGameplayRng(() => 0.999);
        const spawner = spySpawner(false);
        const run = sim({
            turns: 1,
            wild: parked(cap - 1),
            traps: [{ at: ROOM_TRAP, type: TrapType.Summon }],
            leaderAt: AWAY,
            leaderSteps: [ROOM_TRAP],
        });

        await run.engine.run();

        expect(BALANCE.trapSummonMax).toBeGreaterThan(1);
        expect(spawner).toHaveBeenCalledTimes(1);
        expect(run.liveEnemies()).toHaveLength(cap);
    });

    it('nothing is summoned onto the sprung trap or onto another trap beside it', async () => {
        // Slow Traps on three of the four tiles beside the Summon Trap: the
        // nearest free tiles, where the summoned Pokémon would otherwise go
        const beside: GridPosition[] = [
            { x: ROOM_TRAP.x - 1, y: ROOM_TRAP.y },
            { x: ROOM_TRAP.x, y: ROOM_TRAP.y - 1 },
            { x: ROOM_TRAP.x, y: ROOM_TRAP.y + 1 },
        ];
        setGameplayRng(() => 0.999);
        const spawner = spySpawner(false);
        const run = sim({
            turns: 1,
            traps: [
                { at: ROOM_TRAP, type: TrapType.Summon },
                ...beside.map(at => ({ at, type: TrapType.Slow })),
            ],
            leaderAt: AWAY,
            leaderSteps: [ROOM_TRAP],
        });

        await run.engine.run();

        expect(SPAWNED_AT).toHaveLength(BALANCE.trapSummonMax);
        const onTrap = (at: GridPosition) =>
            [ROOM_TRAP, ...beside].some(trap => trap.x === at.x && trap.y === at.y);
        expect(SPAWNED_AT.filter(onTrap)).toEqual([]);
        // The rule the engine hands the spawner, asked directly: the sprung
        // tile is ruled out even with nobody standing on it
        const blocked = spawner.mock.calls[0][9];
        expect(blocked?.(ROOM_TRAP)).toBe(true);
        expect(blocked?.(beside[0])).toBe(true);
        expect(blocked?.({ x: ROOM_TRAP.x + 1, y: ROOM_TRAP.y })).toBe(false);
    });

    it('the spawner itself skips a tile the caller rules out', async () => {
        const build = vi
            .spyOn(EnemySpawner as unknown as { buildEnemy(...args: unknown[]): Promise<unknown> }, 'buildEnemy')
            .mockImplementation((...args: unknown[]) => Promise.resolve({ position: args[2] }));
        const nearest: GridPosition = { x: ROOM_TRAP.x - 1, y: ROOM_TRAP.y };
        const spawn = (blocked?: (pos: GridPosition) => boolean) =>
            EnemySpawner.spawnEnemyNear(
                {} as never,
                floorTiles(),
                new EntityGrid(),
                {} as never,
                [{ id: '0019', name: 'Rattata' }] as never,
                ROOM_TRAP,
                2,
                0,
                undefined,
                blocked,
            );

        // With nothing ruled out the trap's own (empty) tile is the nearest
        expect((await spawn())?.position).toEqual(ROOM_TRAP);
        const placed = await spawn(pos => pos.x === ROOM_TRAP.x && pos.y === ROOM_TRAP.y);
        expect(placed?.position).toEqual(nearest);
        expect(build).toHaveBeenCalledTimes(2);
    });
});
