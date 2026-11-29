import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import { AppEvents, EventBus } from '../../../../shared/events';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';

/**
 * `debugClearEnemies` — the `__pmdTestApi.clearEnemies` hook (doc 11).
 *
 * Small, but worth locking: the point of the hook is that it is the KILL
 * path, not a second teardown. A version that only emptied `this.enemies`
 * would look identical from the store and leave every cleared Pokemon in the
 * spatial index — still blocking tiles, still answering `entityAtScan`, and
 * still holding a sprite — which is precisely the kind of ghost the probes
 * that use this hook would then blame on the ally AI.
 */

function makeEnemy(id: string, x: number): DungeonEntity {
    const stats = createEntityStats('Rattata', 5);
    return {
        id,
        speciesName: 'Rattata',
        pokemonId: '0019',
        position: { x, y: 3 },
        direction: 'down',
        stats,
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: vi.fn(),
    } as unknown as DungeonEntity;
}

function makeEngine(enemies: DungeonEntity[], tileType = 0) {
    const store = {
        inventory: () => [],
        addMessage: () => undefined,
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        syncEntities: vi.fn(),
    };
    const grid = new EntityGrid();
    for (const enemy of enemies) grid.add(enemy);

    const playerAdapter = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 3 },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 5),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
        lockInput: vi.fn(),
        holdPrompt: vi.fn(() => releasePrompt),
    };
    const releasePrompt = vi.fn();

    const engine = new TurnEngine(
        store as never,
        grid,
        // No tiles by default; `tileType` lays one floor everywhere.
        { getTileAt: () => (tileType ? { type: tileType } : null) } as never,
        playerAdapter as never,
        {} as never,
    );
    engine.setEnemies(enemies);
    return { engine, grid, store, playerAdapter, releasePrompt };
}

describe('debugClearEnemies (the clearEnemies debug hook, doc 11)', () => {
    it('takes every wild Pokemon off the floor and says how many', () => {
        const enemies = [makeEnemy('enemy-0', 4), makeEnemy('enemy-1', 6)];
        const { engine } = makeEngine(enemies);

        expect(engine.getAllEnemies()).toHaveLength(2);
        expect(engine.debugClearEnemies()).toBe(2);
        expect(engine.getAllEnemies()).toEqual([]);
    });

    it('goes through the kill path — grid, sprite and all', () => {
        const enemy = makeEnemy('enemy-0', 4);
        const { engine, grid } = makeEngine([enemy]);

        expect(grid.getAt({ x: 4, y: 3 })).toBe(enemy);
        engine.debugClearEnemies();

        // The tile is free again, not merely unlisted.
        expect(grid.getAt({ x: 4, y: 3 })).toBeUndefined();
        expect(enemy.destroy).toHaveBeenCalled();
    });

    it('is a no-op on a floor that already has nothing on it', () => {
        const { engine } = makeEngine([]);
        expect(engine.debugClearEnemies()).toBe(0);
    });
});

describe('debugClearEnemies(keep) — the combat probe keeps its target (doc 55 §6.1)', () => {
    it('spares the ids it is told to keep, and counts only what it took', () => {
        const enemies = [makeEnemy('enemy-0', 4), makeEnemy('enemy-1', 6), makeEnemy('enemy-2', 8)];
        const { engine, grid } = makeEngine(enemies);

        expect(engine.debugClearEnemies(['enemy-1'])).toBe(2);
        expect(engine.getAllEnemies().map(e => e.id)).toEqual(['enemy-1']);
        expect(grid.getAt({ x: 6, y: 3 })).toBe(enemies[1]);
        expect(enemies[1].destroy).not.toHaveBeenCalled();
    });
});

describe('debugStageEnemy (the stageEnemy debug hook, doc 55 §6.1)', () => {
    it('moves the enemy on the grid and announces it as a move, like a warp', () => {
        const enemy = makeEnemy('enemy-0', 4);
        const { engine, grid } = makeEngine([enemy], 2);
        const acted = vi.fn();
        engine.onEnemyActed = acted;

        expect(engine.debugStageEnemy('enemy-0', { x: 2, y: 4 })).toBe(true);
        expect(enemy.position).toEqual({ x: 2, y: 4 });
        expect(grid.getAt({ x: 2, y: 4 })).toBe(enemy);
        expect(grid.getAt({ x: 4, y: 3 })).toBeUndefined();
        // The announcement is what carries the move to a puppet's copy.
        expect(acted).toHaveBeenCalledWith(enemy, {
            type: 'move',
            direction: 'down',
            targetPosition: { x: 2, y: 4 },
        });
    });

    it('refuses on a puppet, where a local move would be a desync of its own', () => {
        const enemy = makeEnemy('enemy-0', 4);
        const { engine } = makeEngine([enemy], 2);
        engine.puppetEnemyPhase = () => true;

        expect(engine.debugStageEnemy('enemy-0', { x: 2, y: 4 })).toBe(false);
        expect(enemy.position).toEqual({ x: 4, y: 3 });
    });

    it('refuses a wall, an occupied tile and an id that is not on the floor', () => {
        const walled = makeEngine([makeEnemy('enemy-0', 4)]);
        expect(walled.engine.debugStageEnemy('enemy-0', { x: 2, y: 4 })).toBe(false);

        const { engine } = makeEngine([makeEnemy('enemy-0', 4), makeEnemy('enemy-1', 6)], 2);
        expect(engine.debugStageEnemy('enemy-0', { x: 6, y: 3 })).toBe(false);
        expect(engine.debugStageEnemy('enemy-9', { x: 2, y: 4 })).toBe(false);
    });
});

describe('debugDefeatAllEnemies (Dev tools → Defeat every enemy, R79)', () => {
    /** The engine as it stands mid-floor: `running` is what `start()` sets. */
    function liveEngine(enemies: DungeonEntity[]) {
        const made = makeEngine(enemies);
        (made.engine as unknown as { running: boolean }).running = true;
        return made;
    }

    it('fells every enemy through defeatEntity, credited to the leader', async () => {
        const enemies = [makeEnemy('enemy-0', 4), makeEnemy('enemy-1', 6)];
        const { engine, playerAdapter } = liveEngine(enemies);
        const defeat = vi.spyOn(engine, 'defeatEntity');

        expect(await engine.debugDefeatAllEnemies()).toBe(2);
        expect(defeat.mock.calls.map(([who, killer]) => [who.id, killer])).toEqual([
            ['enemy-0', playerAdapter],
            ['enemy-1', playerAdapter],
        ]);
        expect(enemies.every(e => e.stats.hp === 0)).toBe(true);
        expect(engine.getAllEnemies()).toEqual([]);
    });

    it('announces each KO as a landed blow does, so a host\'s kills replicate', async () => {
        const { engine } = liveEngine([makeEnemy('enemy-0', 4)]);
        const seen: unknown[] = [];
        const listener = (data: unknown) => seen.push(data);
        EventBus.on(AppEvents.ENTITY_DEFEATED, listener);
        await engine.debugDefeatAllEnemies();
        expect(seen).toEqual([{ entityId: 'enemy-0', defeatedBy: 'player' }]);
    });

    it('holds the leader\'s prompt for the whole sequence and lets it go after', async () => {
        const { engine, playerAdapter, releasePrompt } = liveEngine([makeEnemy('enemy-0', 4)]);
        vi.spyOn(engine, 'defeatEntity').mockImplementation(async () => {
            expect(playerAdapter.holdPrompt).toHaveBeenCalledOnce();
            expect(releasePrompt).not.toHaveBeenCalled();
        });
        await engine.debugDefeatAllEnemies();
        expect(releasePrompt).toHaveBeenCalledOnce();
    });

    it('spares the calm shopkeeper, who is nobody\'s opponent', async () => {
        const keeper = Object.assign(makeEnemy('kecleon', 8), { isPassive: true });
        const { engine } = liveEngine([makeEnemy('enemy-0', 4), keeper]);
        expect(engine.debugDefeatTargets().map(e => e.id)).toEqual(['enemy-0']);
        expect(await engine.debugDefeatAllEnemies()).toBe(1);
        expect(engine.getAllEnemies()).toEqual([keeper]);
    });

    it('stops once the run ends (a boss falling clears the room)', async () => {
        const { engine } = liveEngine([makeEnemy('enemy-0', 4), makeEnemy('enemy-1', 6)]);
        const defeat = vi.spyOn(engine, 'defeatEntity').mockImplementation(async () => {
            (engine as unknown as { running: boolean }).running = false;
        });
        expect(await engine.debugDefeatAllEnemies()).toBe(1);
        expect(defeat).toHaveBeenCalledOnce();
    });

    it('fells whatever the fight stands up next, round after round, while `next` says something is coming', async () => {
        const { engine, grid, releasePrompt } = liveEngine([makeEnemy('phase-0', 4)]);
        // A fight of three phases: each emptied board stands the next one up, after a load.
        let phase = 0;
        const next = vi.fn(() => {
            if (phase >= 2) return null;
            phase++;
            return Promise.resolve().then(() => {
                const enemy = makeEnemy(`phase-${phase}`, 4 + phase);
                grid.add(enemy);
                engine.setEnemies([enemy]);
            });
        });
        const seen: string[] = [];
        const listener = (data: { entityId: string }) => seen.push(data.entityId);
        EventBus.on(AppEvents.ENTITY_DEFEATED, listener);
        try {
            expect(await engine.debugDefeatAllEnemies({ next })).toBe(3);
        } finally {
            EventBus.off(AppEvents.ENTITY_DEFEATED, listener);
        }
        expect(seen).toEqual(['phase-0', 'phase-1', 'phase-2']);
        expect(next).toHaveBeenCalledTimes(3);
        expect(engine.getAllEnemies()).toEqual([]);
        expect(releasePrompt).toHaveBeenCalledOnce();
    });

    it('stops asking `next` once the run has ended, and stops a fight that never ends at its bound', async () => {
        const ended = liveEngine([makeEnemy('enemy-0', 4)]);
        vi.spyOn(ended.engine, 'defeatEntity').mockImplementation(async () => {
            (ended.engine as unknown as { running: boolean }).running = false;
        });
        const never = vi.fn(() => Promise.resolve());
        await ended.engine.debugDefeatAllEnemies({ next: never });
        expect(never).not.toHaveBeenCalled();

        // A `next` that always promises someone and never stands anyone.
        const empty = liveEngine([makeEnemy('enemy-0', 4)]);
        const forever = vi.fn(() => Promise.resolve());
        expect(await empty.engine.debugDefeatAllEnemies({ next: forever })).toBe(1);
        expect(forever).toHaveBeenCalledOnce();
    });

    it('does nothing on a puppet, or with the engine stopped', async () => {
        const puppet = liveEngine([makeEnemy('enemy-0', 4)]);
        puppet.engine.puppetEnemyPhase = () => true;
        expect(await puppet.engine.debugDefeatAllEnemies()).toBe(0);
        expect(puppet.engine.getAllEnemies()).toHaveLength(1);

        const stopped = makeEngine([makeEnemy('enemy-0', 4)]);
        expect(stopped.engine.debugDefeatTargets()).toEqual([]);
        expect(await stopped.engine.debugDefeatAllEnemies()).toBe(0);
        expect(stopped.engine.getAllEnemies()).toHaveLength(1);
    });
});
