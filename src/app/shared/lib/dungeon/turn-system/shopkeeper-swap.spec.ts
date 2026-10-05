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
import { KECLEON_SHOPKEEPER_ID } from '../../../config/kecleon-shop.config';
import type { DungeonEntity, EntityAction, GridPosition } from './entity-types';

/**
 * Walking into the Kecleon shopkeeper (owner 2026-10-05: "Sometimes they
 * block the path to a hallway, would be nice to be able to move past them").
 *
 * He stands on whichever ring tile around his carpet was free, corridor
 * mouths included, so a calm shopkeeper now trades places with the leader the
 * way a standing teammate does. A hostile one — after a theft, or after being
 * struck — is solid again: the step is refused at input, as into any enemy.
 * The multiplayer half (the host ordering his step) is in floor-sim.spec.ts.
 */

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

function makeEngine(keeper: DungeonEntity, playerAt: GridPosition) {
    const grid = new EntityGrid();
    const store = {
        inventory: () => [],
        addMessage: () => undefined,
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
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
        { getTileAt: () => null } as never,
        playerAdapter as never,
        {} as never,
    );
    engine.setEnemies([keeper]);
    const commit = (from: GridPosition, to: GridPosition) =>
        (
            engine as unknown as {
                commitPlayerMove(from: GridPosition, to: GridPosition): Promise<void>;
            }
        ).commitPlayerMove(from, to);
    return { engine, grid, player: playerAdapter, commit };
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

describe('TurnEngine: the shopkeeper swap on other clients (MP)', () => {
    it('host: a teammate’s ordered step onto him trades the mirror and the shopkeeper', () => {
        const { keeper, animated } = makeKeeper({ x: 6, y: 5 });
        const { engine, grid } = makeEngine(keeper, { x: 1, y: 1 });
        const mirror = new RemotePeerEntity('bbb-peer', 'Vulpix', 10, { x: 6, y: 6 });
        grid.add(mirror);

        expect(engine.swapPeerPastShopkeeper(mirror, { x: 6, y: 5 })).toBe(true);

        expect(mirror.position).toEqual({ x: 6, y: 5 });
        expect(keeper.position).toEqual({ x: 6, y: 6 });
        expect(grid.getAt({ x: 6, y: 5 })).toBe(mirror);
        expect(grid.getAt({ x: 6, y: 6 })).toBe(keeper);
        expect(animated[0]).toMatchObject({ type: 'move', targetPosition: { x: 6, y: 6 } });
    });

    it('host: leaves a hostile shopkeeper, and a non-adjacent mirror, where they are', () => {
        const hostile = makeKeeper({ x: 6, y: 5 }, false);
        const a = makeEngine(hostile.keeper, { x: 1, y: 1 });
        const near = new RemotePeerEntity('bbb-peer', 'Vulpix', 10, { x: 6, y: 6 });
        a.grid.add(near);
        expect(a.engine.swapPeerPastShopkeeper(near, { x: 6, y: 5 })).toBe(false);
        expect(hostile.keeper.position).toEqual({ x: 6, y: 5 });

        const calm = makeKeeper({ x: 6, y: 5 });
        const b = makeEngine(calm.keeper, { x: 1, y: 1 });
        const far = new RemotePeerEntity('bbb-peer', 'Vulpix', 10, { x: 6, y: 8 });
        b.grid.add(far);
        expect(b.engine.swapPeerPastShopkeeper(far, { x: 6, y: 5 })).toBe(false);
        expect(calm.keeper.position).toEqual({ x: 6, y: 5 });
        expect(far.position).toEqual({ x: 6, y: 8 });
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

    it('mover: a refused walk past him trades the two straight back', async () => {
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
