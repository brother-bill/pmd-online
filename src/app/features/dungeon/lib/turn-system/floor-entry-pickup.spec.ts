import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, describe, expect, it } from 'vitest';
import { POKE_MONEY_ITEM_ID } from '../../../../shared/config/item-registry';
import { TUTORIAL_FLOOR } from '../../../story/config/tutorial.config';
import { AppEvents, EventBus, type EventMap } from '../../../../shared/events';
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

/**
 * What the find is once it is in the hand: saved, with its stat bonus, and
 * never something a walk-over has its own rules for (a ware, a Poké pile, a
 * request's item).
 */
describe('what Pickup finds', () => {
    const NEAR = { x: 1, y: 2 };
    const FAR = { x: 6, y: 6 };
    const off: (() => void)[] = [];
    afterEach(() => off.splice(0).forEach(stop => stop()));

    /** The order these events went out in, with the item each named. */
    function heard(): string[] {
        const log: string[] = [];
        const given = (data: EventMap[typeof AppEvents.ITEM_GIVEN]) => void log.push(`given ${data.targetId} ${data.itemKey}`);
        const taken = (data: EventMap[typeof AppEvents.ITEM_TAKEN]) => void log.push(`taken ${data.targetId} ${data.itemKey}`);
        const consumed = (data: EventMap[typeof AppEvents.FLOOR_ITEMS_CONSUMED]) =>
            void log.push(...data.tiles.map(tile => `claimed ${tile.holderId ?? 'bag'} ${tile.itemKey}`));
        EventBus.on(AppEvents.ITEM_GIVEN, given);
        EventBus.on(AppEvents.ITEM_TAKEN, taken);
        EventBus.on(AppEvents.FLOOR_ITEMS_CONSUMED, consumed);
        off.push(
            () => EventBus.off(AppEvents.ITEM_GIVEN, given),
            () => EventBus.off(AppEvents.ITEM_TAKEN, taken),
            () => EventBus.off(AppEvents.FLOOR_ITEMS_CONSUMED, consumed),
        );
        return log;
    }

    /** Meowth on a floor holding only what `lay` puts there, with a bag that takes anything. */
    function floorWith(lay: (state: DungeonStateManager) => void) {
        const made = makeEngine('Meowth');
        made.state.getItemLocations().forEach(({ x, y }) => made.state.pickUpItem(x, y));
        lay(made.state);
        const bag: string[] = [];
        Object.assign((made.engine as unknown as { store: object }).store, {
            hasRoomFor: () => true,
            addToInventory: (itemKey: string) => bag.push(itemKey) > 0,
        });
        const take = () => (made.engine as unknown as { takeHeldItem(id: string): void }).takeHeldItem('partner');
        return { ...made, bag, take, lying: () => made.state.getItemLocations().map(item => item.itemKey) };
    }

    it('is saved to the holder before the party is asked for the tile', () => {
        const { enterFloor } = floorWith(state => state.setItemAt(NEAR.x, NEAR.y, 'oran_berry'));
        const log = heard();
        enterFloor();
        // A claim can be refused on the spot, and the emptied hand is saved last.
        expect(log).toEqual(['given partner oran_berry', 'claimed partner oran_berry']);
    });

    it('a Zinc Band adds its bonus, and taking it leaves the stats as they were', () => {
        const { ally, bag, enterFloor, take } = floorWith(state => state.setItemAt(NEAR.x, NEAR.y, 'zinc_band'));
        const before = structuredClone(ally.stats);
        enterFloor();
        expect(ally.heldItem).toBe('zinc_band');
        expect(ally.stats.spDef).toBe(before.spDef + 10);
        take();
        expect(bag).toEqual(['zinc_band']);
        const { spDef, atk, def, spAtk } = before;
        expect(ally.stats).toMatchObject({ spDef, atk, def, spAtk });
    });

    it.each<[string, (state: DungeonStateManager) => void]>([
        ['a ware of Kecleon\'s', state => state.setShopItemAt(NEAR.x, NEAR.y, 'reviver_seed', 1, 800)],
        ['a Poké pile', state => state.setItemAt(NEAR.x, NEAR.y, POKE_MONEY_ITEM_ID, 40)],
        ['a party request\'s item', state => state.setItemAt(NEAR.x, NEAR.y, 'reviver_seed', 1, 'find-seed')],
        ['a solo request\'s item', state => {
            state.setItemAt(NEAR.x, NEAR.y, 'reviver_seed');
            state.markRequestItem(NEAR.x, NEAR.y);
        }],
    ])('leaves %s on the floor, and takes what lies past it', (_what, lay) => {
        const alone = floorWith(lay);
        const only = alone.lying();
        alone.enterFloor();
        expect(alone.ally.heldItem).toBeNull();
        expect(alone.lying()).toEqual(only);

        const { ally, lying, enterFloor } = floorWith(state => {
            lay(state);
            state.setItemAt(FAR.x, FAR.y, 'oran_berry');
        });
        enterFloor();
        expect(ally.heldItem).toBe('oran_berry');
        expect(lying()).toEqual(only);
    });

    it('goes out of the hand, bonus and all, when the party refuses it', () => {
        const { engine, ally, bag, enterFloor } = floorWith(state => state.setItemAt(NEAR.x, NEAR.y, 'zinc_band'));
        const { spDef } = ally.stats;
        enterFloor();
        const log = heard();
        expect(engine.losePickupFind('partner', 'zinc_band')).toBe(true);
        expect(ally.heldItem).toBeNull();
        expect(ally.stats.spDef).toBe(spDef);
        expect(bag).toEqual([]);
        expect(log).toEqual(['taken partner zinc_band']);
    });

    it('is not taken out of a hand that has let go of it since', () => {
        const { engine, ally, enterFloor } = floorWith(state => state.setItemAt(NEAR.x, NEAR.y, 'zinc_band'));
        enterFloor();
        ally.heldItem = 'oran_berry';
        expect(engine.losePickupFind('partner', 'zinc_band')).toBe(false);
        expect(ally.heldItem).toBe('oran_berry');
    });
});
