import { vi } from 'vitest';

// EventBus wraps a Phaser emitter and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppEvents, EventBus, type EventMap } from '../../../../shared/events';
import { BALANCE } from '../../../../shared/config/balance.config';
import { POKE_MONEY_ITEM_ID, SEALED_KEY_ITEM_ID, getItemDef } from '../../../../shared/config/item-registry';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import type { GridPosition } from '../../../../shared/types/grid';
import { DungeonStateManager } from '../dungeon-state';
import { createEntityStats } from './entity-stats-factory';
import { EntityGrid } from './entity-grid';
import type { DungeonEntity } from './entity-types';
import { TurnEngine } from './turn-engine';
import { WILD_PICKUP_CATEGORIES, wildMayPickUp, wildTakesFloorItem } from './wild-pickup';

/**
 * A wild Pokémon picks up the floor item it steps onto and holds it, and the
 * item comes back down where it faints (owner 2026-12-19, epic #85, the
 * Explorers of Sky way: `TryNonLeaderItemPickUp`). Allies pick nothing up.
 * The rule is `wild-pickup.ts`; the engine runs it as a queued step lands,
 * through the same drain the floor's traps spring in.
 */

type Side = 'player' | 'ally' | 'foe';

function body(id: string, x: number, side: Side, heldItem: string | null = null): DungeonEntity {
    const stats = createEntityStats('Rattata', 10);
    stats.ability = 'Run Away';
    delete stats.secondAbility;
    return {
        id,
        pokemonId: '0019',
        speciesName: 'Rattata',
        position: { x, y: 5 },
        direction: 'left',
        stats,
        moves: ['Tackle'],
        statuses: [],
        heldItem,
        isPlayer: side === 'player',
        isAlly: side === 'ally',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

interface EngineInternals {
    running: boolean;
    queueTrapStep(entity: DungeonEntity, pos: GridPosition): void;
    drainTrapSteps(): Promise<void>;
    dropCarriedItem(defeated: DungeonEntity, at: GridPosition): void;
}

/** A real TurnEngine over an open floor: every tile walkable, all one hall. */
function makeEngine(others: DungeonEntity[]) {
    const leader = body('player', 1, 'player');
    const state = new DungeonStateManager();
    const grid = new EntityGrid();
    grid.add(leader);
    for (const other of others) grid.add(other);
    const logged: LogLine[] = [];
    const store = {
        addMessage: (key: string | LogLine, params?: LogParams) => void logged.push(toLogLine(key, params)),
        syncEntities: vi.fn(),
    };
    const engine = new TurnEngine(store as never, grid, { getTileAt: () => ({ type: 2 }) } as never, leader as never, state);
    const internals = engine as unknown as EngineInternals;
    internals.running = true;
    /** `body` finishes a step onto its own tile: queued at the commit, drained after the walk. */
    const land = async (stepper: DungeonEntity) => {
        internals.queueTrapStep(stepper, stepper.position);
        await internals.drainTrapSteps();
    };
    return { engine, internals, state, logged, keys: () => logged.map(line => line.key), land };
}

function listen<K extends keyof EventMap>(name: K): EventMap[K][] {
    const seen: EventMap[K][] = [];
    const on = (data: EventMap[K]) => void seen.push(data);
    beforeEach(() => void EventBus.on(name, on));
    afterEach(() => {
        EventBus.off(name, on);
        seen.length = 0;
    });
    return seen;
}

afterEach(() => resetGameplayRng());

describe('wildTakesFloorItem: which floor items a wild takes', () => {
    const item = (itemKey: string, extra: Partial<{ count: number; shopPrice: number; missionId: string; pickedUp: boolean }> = {}) =>
        ({ itemKey, count: 1, pickedUp: false, ...extra });

    it('one ordinary item of a category a Pokémon carries', () => {
        expect(wildTakesFloorItem(item('oran_berry'))).toBe(true);
        expect(wildTakesFloorItem(item('power_band'))).toBe(true);
        for (const key of ['oran_berry', 'power_band']) {
            expect(WILD_PICKUP_CATEGORIES).toContain(getItemDef(key)?.category);
        }
    });

    it('never a stack, a Poké pile, a ware, a mission item, a Key or a looted tile', () => {
        expect(wildTakesFloorItem(item('iron_thorn', { count: 3 }))).toBe(false);
        expect(wildTakesFloorItem(item(POKE_MONEY_ITEM_ID))).toBe(false);
        expect(wildTakesFloorItem(item('oran_berry', { shopPrice: 50 }))).toBe(false);
        expect(wildTakesFloorItem(item('oran_berry', { missionId: 'm-1' }))).toBe(false);
        expect(wildTakesFloorItem(item(SEALED_KEY_ITEM_ID))).toBe(false);
        expect(wildTakesFloorItem(item('oran_berry', { pickedUp: true }))).toBe(false);
        expect(wildTakesFloorItem(item('no_such_item'))).toBe(false);
        expect(wildTakesFloorItem(undefined)).toBe(false);
    });
});

describe('wildMayPickUp: which bodies pick up', () => {
    it('a standing wild with empty hands', () => {
        expect(wildMayPickUp(body('enemy-0', 3, 'foe'))).toBe(true);
    });

    it('never the leader, an ally, full hands, a boss, a shopkeeper, a decoy or a fainted wild', () => {
        expect(wildMayPickUp(body('player', 1, 'player'))).toBe(false);
        expect(wildMayPickUp(body('ally-1', 2, 'ally'))).toBe(false);
        expect(wildMayPickUp(body('enemy-0', 3, 'foe', 'oran_berry'))).toBe(false);
        expect(wildMayPickUp({ ...body('enemy-0', 3, 'foe'), isBoss: true })).toBe(false);
        expect(wildMayPickUp({ ...body('enemy-0', 3, 'foe'), isPassive: true })).toBe(false);
        expect(wildMayPickUp({ ...body('enemy-0', 3, 'foe'), isDecoy: true })).toBe(false);
        const down = body('enemy-0', 3, 'foe');
        down.stats.hp = 0;
        expect(wildMayPickUp(down)).toBe(false);
    });
});

describe('a wild steps onto a floor item', () => {
    const consumed = listen(AppEvents.FLOOR_ITEMS_CONSUMED);
    const dropped = listen(AppEvents.ITEM_DROPPED);

    it('picks it up and holds it, with a log line and a pickup the party claims', async () => {
        const wild = body('enemy-0', 3, 'foe');
        const { state, keys, logged, land } = makeEngine([wild]);
        state.setItemAt(3, 5, 'oran_berry');

        await land(wild);

        expect(wild.heldItem).toBe('oran_berry');
        expect(state.getItemLocations()).toEqual([]);
        expect(keys()).toEqual(['dungeon.log.item.wild-picked-up']);
        expect(logged[0].params).toMatchObject({ item: expect.anything() });
        // `pickup`: the scene plays the sound and claims the tile, sound and all.
        expect(consumed).toEqual([{ tiles: [{ x: 3, y: 5, itemKey: 'oran_berry', count: 1 }], byWild: true, cause: 'pickup' }]);
    });

    it('a held item works for it at once: a Power Band adds its Attack', async () => {
        const wild = body('enemy-0', 3, 'foe');
        const atk = wild.stats.atk;
        const { state, land } = makeEngine([wild]);
        state.setItemAt(3, 5, 'power_band');

        await land(wild);

        expect(wild.heldItem).toBe('power_band');
        expect(wild.stats.atk).toBe(atk + (getItemDef('power_band')?.held?.atk ?? 0));
    });

    it('out of the leader\'s sight it still takes it, saying nothing and quietly', async () => {
        const far = 1 + BALANCE.zTargetSight + 5;
        const wild = body('enemy-0', far, 'foe');
        const { state, keys, land } = makeEngine([wild]);
        state.setItemAt(far, 5, 'oran_berry');

        await land(wild);

        expect(wild.heldItem).toBe('oran_berry');
        expect(state.getItemLocations()).toEqual([]);
        expect(keys()).toEqual([]);
        expect(consumed).toEqual([{ tiles: [{ x: far, y: 5, itemKey: 'oran_berry', count: 1 }], byWild: true, cause: 'unseen-pickup' }]);
    });

    it('drops it where it faints, so the team can win it back', async () => {
        const wild = body('enemy-0', 3, 'foe');
        const { state, internals, keys, land } = makeEngine([wild]);
        state.setItemAt(3, 5, 'oran_berry');
        await land(wild);

        internals.dropCarriedItem(wild, { x: 3, y: 5 });

        expect(wild.heldItem).toBeNull();
        expect(state.getItemLocations()).toMatchObject([{ x: 3, y: 5, itemKey: 'oran_berry' }]);
        // The floor's own loot, back on the floor: nobody's goods (doc 100 §4.8).
        expect(dropped).toEqual([{ x: 3, y: 5, itemKey: 'oran_berry', spawned: true }]);
        expect(keys()).toEqual(['dungeon.log.item.wild-picked-up', 'dungeon.log.item.dropped-carried']);
    });

    it('in a party, a teammate’s item it carried off comes back down as a player’s goods', async () => {
        const wild = body('enemy-0', 3, 'foe');
        const { engine, state, internals, land } = makeEngine([wild]);
        engine.floorItemIsGoods = at => at.x === 3;
        state.setItemAt(3, 5, 'oran_berry');
        await land(wild);
        internals.dropCarriedItem(wild, { x: 3, y: 5 });
        expect(dropped).toEqual([{ x: 3, y: 5, itemKey: 'oran_berry' }]);
    });

    it('never takes an item that lies on this player’s floor alone', async () => {
        const wild = body('enemy-0', 3, 'foe');
        const { state, land } = makeEngine([wild]);
        state.setItemAt(3, 5, 'oran_berry');
        state.markOwnItem(3, 5);
        await land(wild);
        expect(wild.heldItem).toBeNull();
        expect(consumed).toEqual([]);
    });

    it('full hands leave it on the floor', async () => {
        const wild = body('enemy-0', 3, 'foe', 'pecha_berry');
        const { state, keys, land } = makeEngine([wild]);
        state.setItemAt(3, 5, 'oran_berry');

        await land(wild);

        expect(wild.heldItem).toBe('pecha_berry');
        expect(state.getItemLocations()).toMatchObject([{ x: 3, y: 5, itemKey: 'oran_berry' }]);
        expect(keys()).toEqual([]);
        expect(consumed).toEqual([]);
    });

    it('an ally walks past it (owner: no ally pickup)', async () => {
        const ally = body('ally-1', 3, 'ally');
        const { state, keys, land } = makeEngine([ally]);
        state.setItemAt(3, 5, 'oran_berry');

        await land(ally);

        expect(ally.heldItem).toBeNull();
        expect(state.getItemLocations()).toMatchObject([{ x: 3, y: 5, itemKey: 'oran_berry' }]);
        expect(keys()).toEqual([]);
    });

    it('a party floor\'s puppet picks nothing up: the floor host does, and its claim retires the tile', async () => {
        const wild = body('enemy-0', 3, 'foe');
        const { engine, state, land } = makeEngine([wild]);
        engine.puppetEnemyPhase = () => true;
        state.setItemAt(3, 5, 'oran_berry');

        await land(wild);

        expect(wild.heldItem).toBeNull();
        expect(state.getItemLocations()).toHaveLength(1);
        expect(consumed).toEqual([]);
    });

    it('draws nothing from the seeded stream', async () => {
        let draws = 0;
        setGameplayRng(() => (draws++, 0.5));
        const wild = body('enemy-0', 3, 'foe');
        const { state, land } = makeEngine([wild]);
        state.setItemAt(3, 5, 'oran_berry');

        await land(wild);

        expect(wild.heldItem).toBe('oran_berry');
        expect(draws).toBe(0);
    });
});
