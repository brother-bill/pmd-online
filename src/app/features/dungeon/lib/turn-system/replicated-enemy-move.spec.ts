import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { RemotePeerEntity } from './remote-peer-entity';
import type { DungeonEntity, EntityAction } from './entity-types';

/**
 * MP puppet replay of host-ordered enemy steps (doc 10 §2).
 *
 * The bug this locks: `applyReplicatedEnemyMove` used to `await` the walk
 * tween, and FloorSyncService blocks its ordered queue — reducer application
 * included — on whatever a replay hands back. So a puppet applied ONE enemy
 * step per walk animation while the host had committed the whole round's
 * mover batch in a single synchronous pass. `scripts/mp-two-clients.mjs`
 * measured it on 2026-09-21: four `enemyActed` moves broadcast inside 2ms,
 * applied by the peer over the following 1.2s, three enemies a tile stale on
 * its screen for most of every round. The drift back-stop could not repair it
 * because the shared state it compares against was stuck behind the same
 * queue.
 *
 * So the things worth locking are: the grid commits for EVERY step in the
 * batch before any tween finishes, nothing is handed back for the ordered
 * queue to wait on, and a stale teammate mirror does not get to veto the
 * host's step.
 */

/** An enemy whose walk tween never settles on its own — the caller must not wait. */
function makeEnemy(id: string, x: number, y: number) {
    const settle: (() => void)[] = [];
    const moves: EntityAction[] = [];
    const enemy = {
        id,
        speciesName: 'Rattata',
        pokemonId: '0019',
        position: { x, y },
        direction: 'down' as const,
        stats: createEntityStats('Rattata', 5),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: (action: EntityAction) => {
            moves.push(action);
            return new Promise<void>(resolve => settle.push(resolve));
        },
        destroy: vi.fn(),
    };
    return {
        entity: enemy as unknown as DungeonEntity,
        /** Actions whose animation has actually been started. */
        animated: moves,
        finishNextTween: () => settle.shift()?.(),
    };
}

function makeEngine(enemies: DungeonEntity[]) {
    const grid = new EntityGrid();
    for (const enemy of enemies) grid.add(enemy);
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
        position: { x: 0, y: 0 },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 5),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
        lockInput: vi.fn(),
    };
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => null } as never,
        playerAdapter as never,
        {} as never,
    );
    engine.puppetEnemyPhase = () => true;
    engine.setEnemies(enemies);
    return { engine, grid, store };
}

describe('replicated enemy moves (MP puppet, doc 10 §2)', () => {
    it('commits the whole batch to the grid without waiting for a single tween', () => {
        const a = makeEnemy('enemy-0', 5, 5);
        const b = makeEnemy('enemy-1', 8, 5);
        const c = makeEnemy('enemy-2', 11, 5);
        const { engine, grid } = makeEngine([a.entity, b.entity, c.entity]);

        // Exactly what a drain of one round's enemyActed events does.
        engine.applyReplicatedEnemyMove('enemy-0', { x: 5, y: 6 }, 'down');
        engine.applyReplicatedEnemyMove('enemy-1', { x: 9, y: 5 }, 'right');
        engine.applyReplicatedEnemyMove('enemy-2', { x: 11, y: 4 }, 'up');

        // Synchronously — no tween has settled, no await has happened.
        expect(a.entity.position).toEqual({ x: 5, y: 6 });
        expect(b.entity.position).toEqual({ x: 9, y: 5 });
        expect(c.entity.position).toEqual({ x: 11, y: 4 });
        expect(grid.getAt({ x: 5, y: 6 })).toBe(a.entity);
        expect(grid.getAt({ x: 9, y: 5 })).toBe(b.entity);
        expect(grid.getAt({ x: 11, y: 4 })).toBe(c.entity);
        // ...and the tiles they left are free for the next step's occupancy check
        expect(grid.getAt({ x: 5, y: 5 })).toBeUndefined();
        expect(grid.getAt({ x: 8, y: 5 })).toBeUndefined();
        expect(grid.getAt({ x: 11, y: 5 })).toBeUndefined();
    });

    it('hands the ordered queue nothing to block on', () => {
        const a = makeEnemy('enemy-0', 5, 5);
        const { engine } = makeEngine([a.entity]);
        // FloorSyncService's waitForEffect stalls the drain on any promise it
        // is given (`if (!effect) return`), so a move must return undefined.
        expect(engine.applyReplicatedEnemyMove('enemy-0', { x: 5, y: 6 }, 'down'))
            .toBeUndefined();
    });

    it('chains one enemy’s tweens so a second step cannot race the first', async () => {
        const a = makeEnemy('enemy-0', 5, 5);
        const { engine } = makeEngine([a.entity]);

        engine.applyReplicatedEnemyMove('enemy-0', { x: 5, y: 6 }, 'down');
        engine.applyReplicatedEnemyMove('enemy-0', { x: 5, y: 7 }, 'down');

        // Both steps are on the grid; only the first is animating — two
        // tweens on one sprite fight, and the loser drags it back a tile.
        expect(a.entity.position).toEqual({ x: 5, y: 7 });
        expect(a.animated).toHaveLength(1);
        expect(a.animated[0].targetPosition).toEqual({ x: 5, y: 6 });

        a.finishNextTween();
        await Promise.resolve();
        await Promise.resolve();
        expect(a.animated).toHaveLength(2);
        expect(a.animated[1].targetPosition).toEqual({ x: 5, y: 7 });
    });

    it('takes the tile off a stale teammate mirror instead of dropping the step', () => {
        const a = makeEnemy('enemy-0', 5, 5);
        const mirror = new RemotePeerEntity('peer-xyz', 'Piplup', 5, { x: 5, y: 6 });
        const { engine, grid } = makeEngine([a.entity]);
        grid.add(mirror);

        engine.applyReplicatedEnemyMove('enemy-0', { x: 5, y: 6 }, 'down');

        // The host said this enemy stands here, and a 100ms presence sample
        // of somebody else's position does not get to veto that.
        expect(a.entity.position).toEqual({ x: 5, y: 6 });
        expect(grid.getAt({ x: 5, y: 6 })).toBe(a.entity);
        // ...and the mirror is parked on the tile the enemy vacated, still
        // indexed — an un-indexed marker is a ghost nothing can see.
        expect(mirror.position).toEqual({ x: 5, y: 5 });
        expect(grid.getAt({ x: 5, y: 5 })).toBe(mirror);
        expect(grid.isIndexed(mirror)).toBe(true);
    });

    it('leaves a real body alone and animates nothing it did not commit', () => {
        const a = makeEnemy('enemy-0', 5, 5);
        const blocker = makeEnemy('enemy-1', 5, 6);
        const { engine, grid } = makeEngine([a.entity, blocker.entity]);

        engine.applyReplicatedEnemyMove('enemy-0', { x: 5, y: 6 }, 'down');

        // Two bodies on one tile is the corruption EntityGrid refuses; the
        // drift back-stop lands this step once the tile frees. Crucially the
        // sprite does NOT walk there either — grid and screen stay agreed.
        expect(a.entity.position).toEqual({ x: 5, y: 5 });
        expect(grid.getAt({ x: 5, y: 6 })).toBe(blocker.entity);
        expect(a.animated).toHaveLength(0);
    });

    it('drops the chain between floors — enemy ids restart at enemy-0', () => {
        const stale = makeEnemy('enemy-0', 5, 5);
        const { engine } = makeEngine([stale.entity]);
        engine.applyReplicatedEnemyMove('enemy-0', { x: 5, y: 6 }, 'down'); // never settles

        const fresh = makeEnemy('enemy-0', 2, 2);
        engine.setEnemies([fresh.entity]);
        engine.applyReplicatedEnemyMove('enemy-0', { x: 3, y: 2 }, 'right');

        // The new floor's enemy-0 animates now, not after a destroyed
        // sprite's tween from the last floor finally gives up.
        expect(fresh.animated).toHaveLength(1);
        expect(fresh.entity.position).toEqual({ x: 3, y: 2 });
    });
});
