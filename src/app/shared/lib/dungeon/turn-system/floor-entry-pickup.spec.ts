import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { TUTORIAL_FLOOR } from '../../../../features/story/config/tutorial.config';
import { AppEvents, EventBus } from '../../../events';
import { DungeonStateManager } from '../dungeon-state';
import { createEntityStats } from './entity-stats-factory';
import { EntityGrid } from './entity-grid';
import type { DungeonEntity } from './entity-types';
import { TurnEngine } from './turn-engine';

/**
 * Pickup on floor entry (`applyFloorEntryPickup`), and the tutorial's switch
 * for it. Owner playtest 2026-10-17: on B1F a Meowth partner took the
 * authored Apple before the leader's first step ("Meowth picked up a
 * Apple!"), so the leader could never pick it up, and the belly tip, which
 * fires on the leader's pickup, never came. Meowth, Munchlax and Phanpy
 * are all partner candidates with Pickup.
 */
function makeEngine(partner: string) {
    const state = new DungeonStateManager();
    TUTORIAL_FLOOR.items.forEach((itemId, i) => state.setItemAt(2 + i, 1, itemId));
    const grid = new EntityGrid();
    const leader = {
        id: 'player', speciesName: 'Charmander', position: { x: 0, y: 0 }, direction: 'down' as const,
        stats: createEntityStats('Charmander', 5), moves: ['Scratch'], isPlayer: true, isAlly: false, statuses: [],
    };
    const ally = {
        id: 'partner', speciesName: partner, position: { x: 1, y: 1 }, direction: 'down' as const,
        stats: createEntityStats(partner, 5), moves: ['Scratch'], isPlayer: false, isAlly: true, statuses: [],
        heldItem: null as string | null,
    };
    grid.add(leader as unknown as DungeonEntity);
    grid.add(ally as unknown as DungeonEntity);
    const store = { addMessage: vi.fn(), syncEntities: vi.fn() };
    const engine = new TurnEngine(store as never, grid, { getTileAt: () => ({ type: 2 }) } as never, leader as never, state);
    const enterFloor = () => (engine as unknown as { applyFloorEntryPickup(): void }).applyFloorEntryPickup();
    return { engine, state, ally, enterFloor };
}

describe('Pickup on floor entry', () => {
    it.each(['Meowth', 'Munchlax', 'Phanpy'])('a %s partner holds Pickup', partner => {
        expect(createEntityStats(partner, 5).ability).toBe('Pickup');
    });

    it('takes the nearest floor item into an empty-handed ally by default', () => {
        const { state, ally, enterFloor } = makeEngine('Meowth');
        enterFloor();
        expect(ally.heldItem).toBe('apple_red');
        expect(state.getItemLocations().map(item => item.itemKey)).toEqual(['oran_berry', 'reviver_seed']);
    });

    it('is one pickup event (and one pickup sound) for the whole floor entry', () => {
        const { engine, state, enterFloor } = makeEngine('Meowth');
        const second = {
            id: 'ally-2', speciesName: 'Munchlax', position: { x: 4, y: 1 }, direction: 'down' as const,
            stats: createEntityStats('Munchlax', 5), moves: ['Scratch'], isPlayer: false, isAlly: true,
            statuses: [], heldItem: null as string | null,
        };
        (engine as unknown as { entityGrid: EntityGrid }).entityGrid.add(second as unknown as DungeonEntity);
        const events: { tiles: { itemKey: string }[]; cause: string }[] = [];
        EventBus.on(AppEvents.FLOOR_ITEMS_CONSUMED, data => void events.push(data));

        enterFloor();
        expect(events).toHaveLength(1);
        expect(events[0].cause).toBe('pickup');
        expect(events[0].tiles.map(tile => tile.itemKey)).toEqual(['apple_red', 'reviver_seed']);
        expect(state.getItemLocations().map(item => item.itemKey)).toEqual(['oran_berry']);
    });

    it('leaves every authored item on the floor once the tutorial switches it off', () => {
        const { engine, state, ally, enterFloor } = makeEngine('Meowth');
        engine.setFloorEntryPickupDisabled(true);
        enterFloor();
        expect(ally.heldItem).toBeNull();
        expect(state.getItemLocations().map(item => item.itemKey)).toEqual([...TUTORIAL_FLOOR.items]);
    });
});
