import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { FloorConditionType } from './floor-condition-type';

/**
 * Ice Spinner and Steel Roller end the terrain (main series; no Mystery
 * Dungeon game has either move), on the cast-level floor path the terrain moves lay it on
 * (`checkFloorConditionMove`, reached through `applyWeatherMove` the way a
 * replayed cast reaches it). Doc 83a's reference row records the reading.
 */
function engine(conditions: FloorConditionType[]) {
    const state = { conditions: conditions.map(type => ({ type, remainingTurns: 5 as number | null })) };
    const store = {
        currentWeather: () => null,
        setWeather: vi.fn(),
        clearWeather: vi.fn(),
        addMessage: vi.fn(),
        floorConditions: () => state.conditions,
        setFloorCondition: vi.fn(),
        clearFloorCondition: vi.fn((type: FloorConditionType) => {
            state.conditions = state.conditions.filter(condition => condition.type !== type);
        }),
    };
    const player = {
        id: 'player', speciesName: 'Cetoddle', position: { x: 1, y: 1 }, direction: 'down',
        stats: createEntityStats('Cetoddle', 10), moves: ['Ice Spinner'], isPlayer: true, statuses: [],
    };
    const turnEngine = new TurnEngine(
        store as never, new EntityGrid(), { getTileAt: () => null } as never, player as never,
        { getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [], getBuriedItemLocations: () => [] } as never,
    );
    return { turnEngine, store, state };
}

describe.each(['Ice Spinner', 'Steel Roller'])('%s ends the terrain', move => {
    it('takes the terrain off the floor and says so, and leaves every other condition standing', () => {
        const { turnEngine, store, state } = engine(['gravity', 'psychicTerrain']);
        turnEngine.applyWeatherMove(move);
        expect(store.clearFloorCondition).toHaveBeenCalledWith('psychicTerrain');
        expect(state.conditions.map(condition => condition.type)).toEqual(['gravity']);
        expect(store.addMessage).toHaveBeenCalledWith('dungeon.log.weather.condition.ended', expect.anything());
        expect(store.setFloorCondition).not.toHaveBeenCalled();
    });

    it('does nothing and says nothing on a floor with no terrain', () => {
        const { turnEngine, store } = engine(['gravity']);
        turnEngine.applyWeatherMove(move);
        expect(store.clearFloorCondition).not.toHaveBeenCalled();
        expect(store.addMessage).not.toHaveBeenCalled();
    });
});
