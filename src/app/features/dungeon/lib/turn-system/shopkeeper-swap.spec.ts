import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { PlayerEntityAdapter } from './player-entity-adapter';
import { RemotePeerEntity } from './remote-peer-entity';
import { isCalmShopkeeper } from './entity-queries';
import { KECLEON_SHOPKEEPER_ID } from '../../../../shared/config/shops/kecleon-shop.config';
import { EnemyAI } from './enemy-ai';
import type { DungeonEntity, EntityAction } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * Walking into the Kecleon shopkeeper (owner 2026-10-05: "Sometimes they
 * block the path to a hallway, would be nice to be able to move past them").
 *
 * He stands on whichever ring tile around his carpet was free, corridor
 * mouths included, so a calm shopkeeper now trades places with the leader the
 * way a standing teammate does. A hostile one — after a theft, or after being
 * struck — is solid again: the step is refused at input, as into any enemy.
 *
 * Allies trade places with him too (owner, same day): a leader-only swap
 * that pushed him into a corridor left the team stuck behind him. And so
 * the walking does not carry him off, on a turn nobody traded with him he
 * steps back toward his post. The host's arbitration of both trades is in
 * floor-sim.spec.ts.
 */

/** Tiles as `x,y` strings: `#` is wall, anything else floor. */
function tileMap(rows: string[]) {
    const floor = new Set<string>();
    rows.forEach((row, y) =>
        [...row].forEach((c, x) => {
            if (c !== '#') floor.add(`${x},${y}`);
        }),
    );
    return {
        getTileAt: (x: number, y: number) => ({ type: floor.has(`${x},${y}`) ? 2 : 0 }),
    };
}

/** A shop: `S` is carpet, `R` a ring tile around it (sorted, as the state sorts them). */
function shopState(rows: string[]) {
    const carpet = new Set<string>();
    const ring: GridPosition[] = [];
    rows.forEach((row, y) =>
        [...row].forEach((c, x) => {
            if (c === 'S') carpet.add(`${x},${y}`);
            if (c === 'R') ring.push({ x, y });
        }),
    );
    ring.sort((a, b) => `${a.x},${a.y}`.localeCompare(`${b.x},${b.y}`));
    return {
        getTileStateAt: () => undefined,
        getShopDoorTiles: () => ring.map(t => ({ ...t })),
        isShopTileAt: (x: number, y: number) => carpet.has(`${x},${y}`),
    };
}

function makeKeeper(pos: GridPosition, calm = true) {
    const moves: EntityAction[] = [];
    const keeper = {
        id: KECLEON_SHOPKEEPER_ID,
        speciesName: 'Kecleon',
        pokemonId: '0352',
        position: { ...pos },
        direction: 'down' as const,
        stats: createEntityStats('Kecleon', 50),
        moves: ['Fury Swipes'],
        isPlayer: false,
        isAlly: false,
        isPassive: calm,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: (action: EntityAction) => {
            moves.push(action);
            return Promise.resolve();
        },
        destroy: vi.fn(),
    };
    return { keeper: keeper as unknown as DungeonEntity, animated: moves };
}

function makeEngine(keeper: DungeonEntity, playerAt: GridPosition, rows?: string[]) {
    const grid = new EntityGrid();
    const store = {
        inventory: () => [],
        addMessage: () => undefined,
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        allyTacticFor: () => undefined,
    };
    const playerAdapter = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { ...playerAt },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 5),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
        lockInput: vi.fn(),
    };
    grid.add(playerAdapter as unknown as DungeonEntity);
    grid.add(keeper);
    const engine = new TurnEngine(
        store as never,
        grid,
        (rows ? tileMap(rows) : { getTileAt: () => null }) as never,
        playerAdapter as never,
        (rows ? shopState(rows) : {}) as never,
    );
    engine.setEnemies([keeper]);
    const internals = engine as unknown as {
        commitPlayerMove(from: GridPosition, to: GridPosition): Promise<void>;
        processEntity(
            entity: DungeonEntity,
            opts?: { deferMoveAnim?: (anim: Promise<void>) => void },
        ): Promise<void>;
        shopkeeperReturnStep(): { action: EntityAction } | null;
    };
    const commit = (from: GridPosition, to: GridPosition) => internals.commitPlayerMove(from, to);
    /** The keeper's turn: where he would step, or null for a turn he waits. */
    const returnStep = () => internals.shopkeeperReturnStep()?.action.targetPosition ?? null;
    return { engine, grid, player: playerAdapter, commit, internals, returnStep };
}

/** Let chained walk tweens (`queueReplicatedMoveAnim`) start. */
async function settle(): Promise<void> {
    for (let i = 0; i < 5; i++) await Promise.resolve();
}

/** A roster ally that thinks with the real ally AI. */
function makeAlly(pos: GridPosition, extra: Partial<DungeonEntity> = {}) {
    const moves: EntityAction[] = [];
    const ally: DungeonEntity = {
        id: 'ally-1',
        speciesName: 'Bulbasaur',
        pokemonId: '0001',
        position: { ...pos },
        direction: 'down',
        stats: createEntityStats('Bulbasaur', 10),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: true,
        statuses: [],
        waitForAction: context => Promise.resolve(EnemyAI.decide(ally, context)),
        executeAction: action => {
            moves.push(action);
            return Promise.resolve();
        },
        destroy: vi.fn(),
        ...extra,
    };
    return { ally, animated: moves };
}

describe('isCalmShopkeeper', () => {
    it('is the passive shopkeeper, and nobody else', () => {
        expect(isCalmShopkeeper({ isPassive: true })).toBe(true);
        // Provoked: the flag comes off when the shop turns hostile
        expect(isCalmShopkeeper({ isPassive: false })).toBe(false);
        expect(isCalmShopkeeper({})).toBe(false);
        // Never a member of the party, whatever the flag says
        expect(isCalmShopkeeper({ isPassive: true, isAlly: true })).toBe(false);
        expect(isCalmShopkeeper({ isPassive: true, isPlayer: true })).toBe(false);
    });
});

describe('leader input: walking into the shopkeeper', () => {
    function makeLeader(calm: boolean) {
        const grid = new EntityGrid();
        const player = {
            turnLocked: false,
            currentGridPosition: { x: 1, y: 1 },
            direction: 'down' as const,
            defaultMoveName: 'Tackle',
            sprite: undefined,
            tileOccupiedCheck: undefined as ((x: number, y: number) => boolean) | undefined,
        };
        const adapter = new PlayerEntityAdapter(player as never, 'Pikachu', '0025', 10);
        grid.add(adapter);
        grid.add(makeKeeper({ x: 2, y: 1 }, calm).keeper);
        adapter.wireEntityGrid(grid);
        return (x: number, y: number) => player.tileOccupiedCheck!(x, y);
    }

    it('a calm shopkeeper does not block — the step becomes a swap', () => {
        expect(makeLeader(true)(2, 1)).toBe(false);
    });

    it('a hostile shopkeeper is solid, as he was before', () => {
        expect(makeLeader(false)(2, 1)).toBe(true);
    });
});

describe('TurnEngine: the leader trades places with a calm shopkeeper', () => {
    it('swaps the two tiles, walks him into the one the leader left, and flags the intent', async () => {
        const { keeper, animated } = makeKeeper({ x: 6, y: 5 });
        const { engine, grid, player, commit } = makeEngine(keeper, { x: 5, y: 5 });

        await commit({ x: 5, y: 5 }, { x: 6, y: 5 });

        expect(player.position).toEqual({ x: 6, y: 5 });
        expect(keeper.position).toEqual({ x: 5, y: 5 });
        // One entity per tile, both indexed where they stand
        expect(grid.getAt({ x: 6, y: 5 })?.id).toBe('player');
        expect(grid.getAt({ x: 5, y: 5 })?.id).toBe(KECLEON_SHOPKEEPER_ID);
        expect(animated).toEqual([
            { type: 'move', direction: 'left', targetPosition: { x: 5, y: 5 } },
        ]);
        // He is replicated, so the move intent must carry swap:true …
        expect(engine.consumeLastMoveSwap()).toBe(true);
        // … once
        expect(engine.consumeLastMoveSwap()).toBe(false);
    });

    it('never swaps a hostile shopkeeper — the grid refuses the stacked step', async () => {
        const { keeper, animated } = makeKeeper({ x: 6, y: 5 }, false);
        const { engine, grid, player, commit } = makeEngine(keeper, { x: 5, y: 5 });
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

        await commit({ x: 5, y: 5 }, { x: 6, y: 5 });

        expect(player.position).toEqual({ x: 5, y: 5 });
        expect(keeper.position).toEqual({ x: 6, y: 5 });
        expect(grid.getAt({ x: 6, y: 5 })?.id).toBe(KECLEON_SHOPKEEPER_ID);
        expect(animated).toHaveLength(0);
        expect(engine.consumeLastMoveSwap()).toBe(false);
        error.mockRestore();
    });
});

/**
 * A corridor running into a room (owner 2026-10-05's case). The leader came
 * out of the corridor past the shopkeeper, so he now stands IN it, between
 * the leader and the ally following:
 *
 *   y0  # # # # # # #
 *   y1  . . . A K L .     A = ally (3,1), K = keeper (4,1), L = leader (5,1)
 *   y2  # # # # # # #
 */
const CORRIDOR = ['#######', '.......', '#######'];

describe('an ally walks past the calm shopkeeper too (owner 2026-10-05)', () => {
    function setup(calm = true) {
        const { keeper, animated: keeperMoves } = makeKeeper({ x: 4, y: 1 }, calm);
        const harness = makeEngine(keeper, { x: 5, y: 1 }, CORRIDOR);
        const { ally, animated: allyMoves } = makeAlly({ x: 3, y: 1 });
        harness.grid.add(ally);
        return { ...harness, keeper, keeperMoves, ally, allyMoves };
    }

    it('the ally AI steps into him instead of waiting behind him, and they trade', async () => {
        const { internals, grid, keeper, keeperMoves, ally, engine } = setup();
        const reported = vi.fn();
        engine.onShopkeeperSwapped = reported;

        await internals.processEntity(ally, { deferMoveAnim: () => undefined });

        expect(ally.position).toEqual({ x: 4, y: 1 });
        expect(keeper.position).toEqual({ x: 3, y: 1 });
        expect(grid.getAt({ x: 4, y: 1 })).toBe(ally);
        expect(grid.getAt({ x: 3, y: 1 })).toBe(keeper);
        expect(keeperMoves).toEqual([
            { type: 'move', direction: 'left', targetPosition: { x: 3, y: 1 } },
        ]);
        // MP: his half goes to the host — he stood on 4,1 and stands on 3,1
        expect(reported).toHaveBeenCalledExactlyOnceWith({ x: 4, y: 1 }, { x: 3, y: 1 });
    });

    it('a hostile shopkeeper still blocks the ally, as he did before', async () => {
        const { internals, keeper, ally, engine } = setup(false);
        const reported = vi.fn();
        engine.onShopkeeperSwapped = reported;

        expect(engine.canMoveTo(ally, { x: 4, y: 1 })).toBe(false);
        await internals.processEntity(ally, { deferMoveAnim: () => undefined });

        expect(ally.position).toEqual({ x: 3, y: 1 });
        expect(keeper.position).toEqual({ x: 4, y: 1 });
        expect(reported).not.toHaveBeenCalled();
    });

    it('never trades him onto a tile he cannot stand on', () => {
        const { keeper } = makeKeeper({ x: 4, y: 1 });
        // 3,1 is water: the ally swims, Kecleon does not
        const map = tileMap(CORRIDOR);
        const { engine } = makeEngine(keeper, { x: 5, y: 1 }, CORRIDOR);
        (engine as unknown as { dataManager: unknown }).dataManager = {
            getTileAt: (x: number, y: number) =>
                x === 3 && y === 1 ? { type: 1 } : map.getTileAt(x, y),
        };
        engine.setSecondaryTerrain('water');
        const swimmer = makeAlly({ x: 3, y: 1 }).ally;
        expect(engine.canMoveTo(swimmer, { x: 4, y: 1 })).toBe(false);
    });

    it('only a party ally walking itself trades — never an enemy, a mirror or a decoy', () => {
        const { engine } = setup();
        const at = { x: 4, y: 1 };
        const enemy = makeAlly({ x: 3, y: 1 }, { id: 'enemy-1', isAlly: false }).ally;
        const mirror = new RemotePeerEntity('bbb-peer', 'Vulpix', 10, { x: 3, y: 1 });
        const decoy = makeAlly({ x: 3, y: 1 }, { id: 'decoy-1', isDecoy: true }).ally;
        expect(engine.canMoveTo(makeAlly({ x: 3, y: 1 }).ally, at)).toBe(true);
        expect(engine.canMoveTo(enemy, at)).toBe(false);
        expect(engine.canMoveTo(mirror, at)).toBe(false);
        expect(engine.canMoveTo(decoy, at)).toBe(false);
    });
});

describe('the shopkeeper swap on other clients (MP)', () => {
    it('host: his swap step onto a teammate’s mirror parks the mirror on his old tile', () => {
        const { keeper } = makeKeeper({ x: 6, y: 5 });
        const { engine, grid } = makeEngine(keeper, { x: 1, y: 1 });
        // The teammate walked into him from 6,6; the host replays his half
        const mirror = new RemotePeerEntity('bbb-peer', 'Vulpix', 10, { x: 6, y: 6 });
        grid.add(mirror);

        engine.applyReplicatedEnemyMove(KECLEON_SHOPKEEPER_ID, { x: 6, y: 6 }, 'down');

        expect(keeper.position).toEqual({ x: 6, y: 6 });
        expect(mirror.position).toEqual({ x: 6, y: 5 });
        expect(grid.getAt({ x: 6, y: 6 })).toBe(keeper);
        expect(grid.getAt({ x: 6, y: 5 })).toBe(mirror);
    });

    it('mover: the host’s order for his half finds him already there — no second walk', async () => {
        const { keeper, animated } = makeKeeper({ x: 6, y: 5 });
        const { engine, commit } = makeEngine(keeper, { x: 5, y: 5 });
        await commit({ x: 5, y: 5 }, { x: 6, y: 5 });
        expect(animated).toHaveLength(1);

        engine.applyReplicatedEnemyMove(KECLEON_SHOPKEEPER_ID, { x: 5, y: 5 }, 'left');

        expect(keeper.position).toEqual({ x: 5, y: 5 });
        expect(animated).toHaveLength(1);
    });

    it('ally swap refused: the host re-asserts his tile and our ally trades straight back', async () => {
        const { keeper, animated: keeperMoves } = makeKeeper({ x: 4, y: 1 });
        const { internals, engine, grid } = makeEngine(keeper, { x: 5, y: 1 }, CORRIDOR);
        const { ally, animated: allyMoves } = makeAlly({ x: 3, y: 1 });
        grid.add(ally);
        await internals.processEntity(ally, { deferMoveAnim: () => undefined });
        expect(keeper.position).toEqual({ x: 3, y: 1 });

        // `shopkeeperSwap` refused → `enemyActed { swap }` back to 4,1, where
        // our ally now stands
        engine.applyReplicatedEnemyMove(KECLEON_SHOPKEEPER_ID, { x: 4, y: 1 }, 'right');

        expect(keeper.position).toEqual({ x: 4, y: 1 });
        expect(ally.position).toEqual({ x: 3, y: 1 });
        expect(grid.getAt({ x: 4, y: 1 })).toBe(keeper);
        expect(grid.getAt({ x: 3, y: 1 })).toBe(ally);
        // His walk back is chained behind the swap's (one sprite, one tween)
        await settle();
        expect(keeperMoves.at(-1)).toMatchObject({ targetPosition: { x: 4, y: 1 } });
        expect(allyMoves.at(-1)).toMatchObject({ targetPosition: { x: 3, y: 1 } });
    });

    it('mover: a refused walk past him trades the leader and him straight back', async () => {
        const { keeper, animated } = makeKeeper({ x: 6, y: 5 });
        const { engine, grid, player, commit } = makeEngine(keeper, { x: 5, y: 5 });
        await commit({ x: 5, y: 5 }, { x: 6, y: 5 });
        // The shop turned hostile while the intent was in flight: still his
        // tile to walk back to.
        (keeper as { isPassive?: boolean }).isPassive = false;

        expect(engine.swapBackShopkeeper({ x: 5, y: 5 })).toBe(true);

        expect(player.position).toEqual({ x: 5, y: 5 });
        expect(keeper.position).toEqual({ x: 6, y: 5 });
        expect(grid.getAt({ x: 5, y: 5 })?.id).toBe('player');
        expect(grid.getAt({ x: 6, y: 5 })?.id).toBe(KECLEON_SHOPKEEPER_ID);
        expect(animated.at(-1)).toMatchObject({ targetPosition: { x: 6, y: 5 } });
    });

    it('mover: nothing to trade back when somebody else holds the tile', () => {
        const { keeper } = makeKeeper({ x: 9, y: 9 });
        const { engine, player } = makeEngine(keeper, { x: 5, y: 5 });
        expect(engine.swapBackShopkeeper({ x: 6, y: 5 })).toBe(false);
        expect(player.position).toEqual({ x: 5, y: 5 });
    });
});

/**
 * Back to his post (owner 2026-10-05: "so he does not wander off from his
 * shop"). A shop in a room with a corridor off its right-hand ring tile:
 *
 *   y0  # # # # # # # #
 *   y1  # S S R . . . .    S = carpet, R = ring tile; his post is (3,1),
 *   y2  # S S R . # # #    the corridor mouth the owner found him blocking
 *   y3  # R R R . # # #
 *   y4  # # # # # # # #
 */
const SHOP = ['########', '#SSR....', '#SSR.###', '#RRR.###', '########'];
const POST = { x: 3, y: 1 };

describe('the shopkeeper returns to his post', () => {
    function setup(keeperAt: GridPosition, playerAt: GridPosition, calm = true) {
        const { keeper } = makeKeeper(keeperAt, calm);
        keeper.shopPost = { ...POST };
        return { keeper, ...makeEngine(keeper, playerAt, SHOP) };
    }

    it('holds still on the turn he was traded, and steps back on the next', async () => {
        const { keeper, commit, returnStep, grid } = setup(POST, { x: 4, y: 1 });
        // The leader walks west past him: leader onto the post, him onto 4,1
        await commit({ x: 4, y: 1 }, POST);
        expect(keeper.position).toEqual({ x: 4, y: 1 });

        // Same round: nobody has had a turn since the trade
        expect(returnStep()).toBeNull();
        // Post still taken by the leader, and he is off the carpet: he waits
        expect(returnStep()).toBeNull();

        // The leader moves on into the shop; the post is free
        const player = grid.getAt(POST)!;
        grid.moveEntity(player, POST, { x: 2, y: 1 });
        expect(returnStep()).toEqual(POST);
    });

    it('walks back from further off, one step a turn', () => {
        const { returnStep } = setup({ x: 7, y: 1 }, { x: 1, y: 3 });
        expect(returnStep()).toEqual({ x: 6, y: 1 });
    });

    it('on the carpet with his post taken, makes for the nearest free ring tile', () => {
        // Swapped onto the carpet by a leader leaving the shop: the leader
        // stands on his post and he must not stay in the shop's way out.
        // Four free ring tiles tie one step away; the sorted ring breaks it.
        const { returnStep } = setup({ x: 2, y: 2 }, POST);
        expect(returnStep()).toEqual({ x: 1, y: 3 });
    });

    it('stays put on his post', () => {
        const { returnStep } = setup(POST, { x: 6, y: 1 });
        expect(returnStep()).toBeNull();
    });

    it('a hostile shopkeeper is an enemy like any other — no walk home', () => {
        const { returnStep } = setup({ x: 6, y: 1 }, { x: 1, y: 3 }, false);
        expect(returnStep()).toBeNull();
    });

    it('a copy that never saw his spawn adopts the nearest ring tile as his post', () => {
        const { keeper } = makeKeeper({ x: 5, y: 1 });
        const { returnStep } = makeEngine(keeper, { x: 1, y: 3 }, SHOP);
        expect(returnStep()).toEqual({ x: 4, y: 1 });
        expect(keeper.shopPost).toEqual(POST);
    });
});
