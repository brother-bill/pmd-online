import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { PPTracker } from './pp-tracker';
import type { DungeonEntity, EntityAction } from './entity-types';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * Double Team raises evasion by one stage and nothing else (owner
 * 2026-12-14, after a player report: "double team gave me a haste effect").
 *
 * It used to also lift the caster's travel speed to Double for a while, by
 * name, in the turn engine after the cast. That is gone; the evasion step is
 * the resolver's (`stat-stages.ts`, EoS's `DoMoveDoubleTeam`). The cast here
 * is the leader's real one, `executeAttackStrike` through the resolver on a
 * pinned RNG, so what is fenced is what the engine does after it, too.
 */

function body(id: string, isPlayer: boolean, moves: string[]): DungeonEntity {
    return {
        id, isPlayer, isAlly: false, speciesName: 'Pikachu', pokemonId: '0025',
        position: { x: isPlayer ? 1 : 2, y: 1 },
        direction: isPlayer ? 'right' : 'left',
        stats: createEntityStats('Pikachu', 20),
        moves,
        statuses: [],
        waitForAction: async () => ({ type: 'wait' }),
        executeAction: vi.fn(() => Promise.resolve()),
        getAttackHitDelayMs: () => 0,
        playSpeedUpAnim: vi.fn(() => Promise.resolve()),
        destroy: vi.fn(),
    } as unknown as DungeonEntity;
}

function harness() {
    const player = body('player', true, ['Double Team', 'Thunder Shock']);
    const enemy = body('enemy-0', false, ['Tackle']);
    const grid = new EntityGrid();
    grid.add(player);
    grid.add(enemy);
    const addMessage = vi.fn();
    const store = {
        inventory: () => [], currentWeather: () => null, turnNumber: () => 1, belly: () => 100,
        phase: () => 'player', addMessage, addDamageTrace: vi.fn(),
        syncEntities: vi.fn(), setEndReason: vi.fn(), endDungeon: vi.fn(),
        allyTacticFor: () => 'normal' as const,
    };
    const engine = new TurnEngine(store as never, grid, {} as never, player as never, {} as never);
    vi.spyOn(engine, 'isWalkable').mockReturnValue(true);
    engine.setEnemies([enemy]);
    const internal = engine as unknown as {
        ppTracker: PPTracker;
        executeAttackStrike(action: EntityAction, deductPp: boolean): Promise<void>;
    };
    internal.ppTracker.initEntity(player.id, player.moves);
    internal.ppTracker.initEntity(enemy.id, enemy.moves);

    const cast = async (moveName: string) => {
        const pending = internal.executeAttackStrike({ type: 'attack', direction: 'right', moveName }, true);
        await vi.runAllTimersAsync();
        await pending;
    };
    return { player, cast, logged: () => JSON.stringify(addMessage.mock.calls) };
}

describe('Double Team', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        setGameplayRng(() => 0.5);
    });
    afterEach(() => {
        resetGameplayRng();
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it('raises evasion by one stage and leaves travel speed where it was', async () => {
        const h = harness();
        const evasion = h.player.stats.statStages.evasion;
        const speed = h.player.stats.travelSpeed ?? 1;

        await h.cast('Double Team');

        expect(h.player.stats.statStages.evasion).toBe(evasion + 1);
        expect(h.player.stats.travelSpeed ?? 1).toBe(speed);
        expect(h.player.stats.travelSpeedChanges ?? []).toEqual([]);
        expect(h.player.playSpeedUpAnim).not.toHaveBeenCalled();
        expect(h.logged()).not.toContain('speed');
    });

    it('stacks evasion on a second cast, still with no speed-up', async () => {
        const h = harness();
        const evasion = h.player.stats.statStages.evasion;

        await h.cast('Double Team');
        await h.cast('Double Team');

        expect(h.player.stats.statStages.evasion).toBe(evasion + 2);
        expect(h.player.stats.travelSpeed ?? 1).toBe(1);
        expect(h.player.stats.travelSpeedChanges ?? []).toEqual([]);
    });
});
