import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { DungeonStateManager } from '../dungeon-state';
import { isCatchableThrow, isSupportiveEffect } from './item-throw-path';
import { ItemUseHandler } from './item-use-handler';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { getItemDef, ITEM_REGISTRY, WATERING_CAN_ID } from '../../../../shared/config/item-registry';
import { EventBus, AppEvents } from '../../../../shared/events';
import type { EventMap } from '../../../../shared/events/event-types';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import type { DungeonTurnStore } from './dungeon-turn.store';
import { logLine, toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * Thrown food between teammates (owner report 2026-09-25): "I threw an Apple
 * to my friend — it should go in their bag, not get eaten."
 *
 * Before this, an item that does nothing on hit (an Apple, a Gummi) that
 * struck a teammate took the "bounced off" branch: it left the thrower's bag
 * and went NOWHERE — no floor item, no catch. The rule now is PMD's: a
 * teammate CATCHES it.
 *
 * The two halves are tested apart because they run on two clients:
 *  - the THROWER (`ItemUseHandler.throwItem`) spends it once and puts it on
 *    the floor at the catcher's feet with the catcher named — the same
 *    replicated drop a miss makes, so it can never be lost;
 *  - the CATCHER (`TurnEngine.catchThrownItem`) picks it up through the
 *    ordinary pickup, whose `ITEM_PICKED_UP` is the host claim that keeps
 *    it in exactly one bag. The wire in between is floor-sim.spec.ts and
 *    floor-sync.service.spec.ts.
 */

const THROWER_AT = { x: 5, y: 5 };
const MATE_AT = { x: 7, y: 5 };

function entity(overrides: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id: 'player',
        speciesName: 'Piplup',
        pokemonId: '0393',
        position: { ...THROWER_AT },
        direction: 'right',
        stats: createEntityStats('Piplup', 10),
        moves: ['Pound'],
        isPlayer: true,
        isAlly: false,
        isBoss: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    } as DungeonEntity;
}

/** A remote teammate's mirror: the cosmetic copy presence keeps in step. */
const peerMirror = () =>
    entity({ id: 'peer-bbb', speciesName: 'Chikorita', position: { ...MATE_AT }, isRemotePeer: true });

function throwWorld(itemKeys: string[], target: DungeonEntity | undefined, occupied: string[] = []) {
    const counts = new Map(itemKeys.map(key => [key, 1]));
    const restoreBelly = vi.fn();
    const store = {
        inventory: () => [...counts].map(([itemKey, count]) => ({ itemKey, count })),
        downedTeammates: () => [],
        removeFromInventory: vi.fn((key: string) => {
            counts.set(key, (counts.get(key) ?? 0) - 1);
        }),
        restoreBelly,
    } as unknown as DungeonTurnStore;
    const placed: { x: number; y: number; itemKey: string }[] = [];
    const handler = new ItemUseHandler(store, undefined, undefined, {
        getTileStateAt: (x, y) =>
            occupied.includes(`${x},${y}`) ? { hasItem: { pickedUp: false } } : undefined,
        setItemAt: (x, y, itemKey) => void placed.push({ x, y, itemKey }),
    });
    const logged: LogLine[] = [];
    const context = {
        isWalkable: (p: GridPosition) => p.x >= 0 && p.x < 12,
        getEntityAt: (p: GridPosition) =>
            target && p.x === target.position.x && p.y === target.position.y ? target : undefined,
        getAllEnemies: () => [],
        addMessage: (key: string | LogLine, params?: LogParams) =>
            void logged.push(toLogLine(key, params)),
    } as unknown as TurnEngineContext;
    const drops: EventMap[typeof AppEvents.ITEM_DROPPED][] = [];
    const hits: EventMap[typeof AppEvents.PEER_ITEM_HIT][] = [];
    const onDrop = (d: EventMap[typeof AppEvents.ITEM_DROPPED]) => void drops.push(d);
    const onHit = (d: EventMap[typeof AppEvents.PEER_ITEM_HIT]) => void hits.push(d);
    EventBus.on(AppEvents.ITEM_DROPPED, onDrop);
    EventBus.on(AppEvents.PEER_ITEM_HIT, onHit);
    return {
        handler,
        context,
        store,
        restoreBelly,
        placed,
        drops,
        hits,
        count: (key: string) => counts.get(key) ?? 0,
        keys: () => logged.map(line => line.key),
        stop: () => {
            EventBus.off(AppEvents.ITEM_DROPPED, onDrop);
            EventBus.off(AppEvents.PEER_ITEM_HIT, onHit);
        },
    };
}

describe('the thrower: an Apple thrown at a teammate is handed over, once', () => {
    it('to a REMOTE teammate: spent once, lands at their feet with them named, eaten by nobody', async () => {
        const world = throwWorld(['apple_red'], peerMirror());
        try {
            expect(await world.handler.throwItem('apple_red', entity(), world.context)).toBe(true);
            expect(world.count('apple_red')).toBe(0);
            expect(world.store.removeFromInventory).toHaveBeenCalledOnce();
            expect(world.placed).toEqual([{ ...MATE_AT, itemKey: 'apple_red' }]);
            // It left OUR bag, so a co-op refund may pay it back (#6482)
            expect(world.drops).toEqual([
                { ...MATE_AT, itemKey: 'apple_red', catcherEntityId: 'peer-bbb', fromBag: true },
            ]);
            // Not an effect intent — nobody's belly moves on the hit
            expect(world.hits).toEqual([]);
            expect(world.restoreBelly).not.toHaveBeenCalled();
            expect(world.keys()).toEqual(['dungeon.log.item.threw', 'dungeon.log.item.throw-passed']);
        } finally {
            world.stop();
        }
    });

    it('an item that cannot change hands is nobody’s catch: it lands, and is not said to have been passed', async () => {
        const world = throwWorld([WATERING_CAN_ID], peerMirror());
        try {
            await world.handler.throwItem(WATERING_CAN_ID, entity(), world.context);
            expect(world.count(WATERING_CAN_ID)).toBe(0);
            expect(world.drops).toEqual([{ ...MATE_AT, itemKey: WATERING_CAN_ID, fromBag: true }]);
            expect(world.keys()).toEqual(['dungeon.log.item.threw', 'dungeon.log.item.throw-landed']);
        } finally {
            world.stop();
        }
    });

    it('never lands ON an item the teammate is standing on — it backtracks, like a miss', async () => {
        const world = throwWorld(['big_apple'], peerMirror(), [`${MATE_AT.x},${MATE_AT.y}`]);
        try {
            await world.handler.throwItem('big_apple', entity(), world.context);
            expect(world.placed).toEqual([{ x: 6, y: 5, itemKey: 'big_apple' }]);
            expect(world.drops[0].catcherEntityId).toBe('peer-bbb');
        } finally {
            world.stop();
        }
    });

    it('to a LOCAL ally: the bag is shared, so the catch costs only the turn', async () => {
        const ally = entity({ id: 'ally-1', speciesName: 'Chikorita', position: { ...MATE_AT }, isPlayer: false, isAlly: true });
        const world = throwWorld(['apple_red'], ally);
        try {
            expect(await world.handler.throwItem('apple_red', entity(), world.context)).toBe(true);
            expect(world.count('apple_red')).toBe(1);
            expect(world.store.removeFromInventory).not.toHaveBeenCalled();
            expect(world.placed).toEqual([]);
            expect(world.drops).toEqual([]);
            expect(world.restoreBelly).not.toHaveBeenCalled();
            expect(world.keys()).toEqual(['dungeon.log.item.threw', 'dungeon.log.item.throw-caught']);
        } finally {
            world.stop();
        }
    });

    it('a miss still just lands, with nobody named', async () => {
        const world = throwWorld(['apple_red'], undefined);
        try {
            await world.handler.throwItem('apple_red', entity(), world.context);
            expect(world.count('apple_red')).toBe(0);
            expect(world.drops).toEqual([{ x: 11, y: 5, itemKey: 'apple_red', fromBag: true }]);
        } finally {
            world.stop();
        }
    });

    it('an enemy does not catch: the hostile side of a plain throw is unchanged', async () => {
        const foe = entity({ id: 'enemy-1', speciesName: 'Rattata', position: { ...MATE_AT }, isPlayer: false });
        const world = throwWorld(['apple_red'], foe);
        try {
            await world.handler.throwItem('apple_red', entity(), world.context);
            expect(world.count('apple_red')).toBe(0);
            expect(world.drops).toEqual([]);
            expect(world.keys()).toEqual(['dungeon.log.item.threw']);
        } finally {
            world.stop();
        }
    });

    it('straight ammunition still bounces off a teammate, and a supportive berry still goes off on them', async () => {
        const stick = throwWorld(['stick'], peerMirror());
        try {
            await stick.handler.throwItem('stick', entity(), stick.context);
            expect(stick.drops).toEqual([]);
            expect(stick.hits).toEqual([]);
            expect(stick.keys()).toContain('dungeon.log.item.throw-bounced');
        } finally {
            stick.stop();
        }
        const berry = throwWorld(['oran_berry'], peerMirror());
        try {
            await berry.handler.throwItem('oran_berry', entity(), berry.context);
            expect(berry.drops).toEqual([]);
            // The hit carries the berry out of OUR bag, so a co-op refund may pay it back (#6482)
            expect(berry.hits).toEqual([{ peerEntityId: 'peer-bbb', itemKey: 'oran_berry', fromBag: true }]);
            expect(berry.count('oran_berry')).toBe(0);
        } finally {
            berry.stop();
        }
    });

    it('a lobbed rock goes over a teammate and lands at the end of its range', async () => {
        const rock = throwWorld(['gravelerock'], peerMirror());
        try {
            await rock.handler.throwItem('gravelerock', entity(), rock.context);
            expect(rock.hits).toEqual([]);
            expect(rock.keys()).not.toContain('dungeon.log.item.throw-bounced');
            expect(rock.placed).toEqual([{ x: THROWER_AT.x + 5, y: THROWER_AT.y, itemKey: 'gravelerock' }]);
        } finally {
            rock.stop();
        }
    });
});

describe('which items a teammate catches', () => {
    it('food is caught, never applied on hit', () => {
        const food = Object.values(ITEM_REGISTRY).filter(def => def.category === 'food');
        expect(food.length).toBeGreaterThan(0);
        for (const def of food) expect(isCatchableThrow(def)).toBe(true);
        expect(isSupportiveEffect('heal-belly')).toBe(false);
    });

    it('ammunition and on-hit berries/seeds are not caught', () => {
        for (const id of ['gravelerock', 'iron_thorn', 'blast_seed', 'oran_berry', 'sleep_seed']) {
            expect(isCatchableThrow(getItemDef(id)!)).toBe(false);
        }
    });

    it('a stale or forged itemHitPeer naming an Apple is not eaten on arrival', async () => {
        const world = throwWorld([], undefined);
        try {
            const me = entity();
            expect(await world.handler.applyPeerThrownItem('apple_red', me, world.context)).toBe(false);
            expect(await world.handler.applyPeerThrownItem('big_apple', me, world.context)).toBe(false);
            expect(world.restoreBelly).not.toHaveBeenCalled();
        } finally {
            world.stop();
        }
    });
});

// ─── the catcher ───

/** A 12×3 corridor, walkable along y = 1. */
function corridor(): DungeonStateManager {
    const tiles: Tile[][] = [];
    for (let x = 0; x < 12; x++) {
        tiles[x] = [];
        for (let y = 0; y < 3; y++) {
            const tile = new Tile();
            tile.terrain_flags.terrain_type =
                y === 1 ? TerrainType.TERRAIN_NORMAL : TerrainType.TERRAIN_WALL;
            tile.room_index = y === 1 ? 0 : 0xff;
            tiles[x][y] = tile;
        }
    }
    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
    return state;
}

function catcher(bagRoom: boolean) {
    const state = corridor();
    const bag = new Map<string, number>();
    const store = {
        floorNumber: () => 2,
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => [...bag].map(([itemKey, count]) => ({ itemKey, count })),
        looseCount: (key: string) => bag.get(key) ?? 0,
        inventorySlots: () => bag.size,
        bagCap: () => 16,
        removeFromInventory: vi.fn(),
        allyTactic: () => 'normal' as const,
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        terrainData: () => null,
        restoreBelly: vi.fn(),
        addToInventory: vi.fn((key: string, count = 1) => {
            if (!bagRoom) return false;
            bag.set(key, (bag.get(key) ?? 0) + count);
            return true;
        }),
    };
    const player = {
        id: 'player',
        speciesName: 'Chikorita',
        pokemonId: '0152',
        position: { x: 3, y: 1 },
        direction: 'left' as const,
        stats: createEntityStats('Chikorita', 10),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
    };
    const engine = new TurnEngine(
        store as never,
        new EntityGrid(),
        { getTileAt: () => ({ type: 2, roomIndex: 0 }) } as never,
        player as never,
        state as never,
    );
    const pickups: EventMap[typeof AppEvents.ITEM_PICKED_UP][] = [];
    const onPickup = (d: EventMap[typeof AppEvents.ITEM_PICKED_UP]) => void pickups.push(d);
    EventBus.on(AppEvents.ITEM_PICKED_UP, onPickup);
    return {
        engine,
        state,
        store,
        player,
        bag,
        pickups,
        keys: () => store.addMessage.mock.calls.map(([key]) => key),
        stop: () => EventBus.off(AppEvents.ITEM_PICKED_UP, onPickup),
    };
}

describe('the catcher: a thrown Apple goes in the bag, once, and is not eaten', () => {
    const AT = { x: 3, y: 1 };

    it('picks it up through the ordinary pickup, which is the host claim', () => {
        const c = catcher(true);
        try {
            // The replicated drop has already put it on our floor
            c.state.setItemAt(AT.x, AT.y, 'apple_red', 1);
            expect(c.engine.catchThrownItem(AT, 'apple_red')).toBe(true);
            expect(c.bag.get('apple_red')).toBe(1);
            expect(c.state.getTileStateAt(AT.x, AT.y)?.hasItem?.pickedUp).toBe(true);
            // ONE claim — `ITEM_PICKED_UP` is what the scene turns into it
            expect(c.pickups).toEqual([{ ...AT, itemKey: 'apple_red', count: 1 }]);
            expect(c.store.restoreBelly).not.toHaveBeenCalled();
            expect(c.keys()).toEqual(['dungeon.log.item.throw-caught']);
            // A second delivery of the same catch finds nothing to take
            expect(c.engine.catchThrownItem(AT, 'apple_red')).toBe(false);
            expect(c.bag.get('apple_red')).toBe(1);
            expect(c.pickups).toHaveLength(1);
        } finally {
            c.stop();
        }
    });

    it('with a full bag it stays on the floor for anyone, and claims nothing', () => {
        const c = catcher(false);
        try {
            c.state.setItemAt(AT.x, AT.y, 'apple_red', 1);
            expect(c.engine.catchThrownItem(AT, 'apple_red')).toBe(false);
            expect(c.state.getTileStateAt(AT.x, AT.y)?.hasItem).toMatchObject({
                itemKey: 'apple_red',
                pickedUp: false,
            });
            expect(c.pickups).toEqual([]);
            expect(c.keys()).toEqual(['dungeon.log.item.catch-bag-full']);
        } finally {
            c.stop();
        }
    });

    it('past the day’s limit it stays on the floor, says why, and claims nothing', () => {
        const c = catcher(true);
        try {
            c.state.setItemAt(AT.x, AT.y, 'apple_red', 1);
            const refusal = logLine('dungeon.log.mp.goods-limit', { item: 'Apple', max: 50 });
            c.engine.floorItemRefusal = () => refusal;
            expect(c.engine.catchThrownItem(AT, 'apple_red')).toBe(false);
            expect(c.state.getTileStateAt(AT.x, AT.y)?.hasItem?.pickedUp).toBe(false);
            expect(c.bag.size).toBe(0);
            expect(c.pickups).toEqual([]);
            expect(c.store.addMessage).toHaveBeenCalledOnce();
            expect(c.store.addMessage.mock.calls[0][0]).toEqual(refusal);
        } finally {
            c.stop();
        }
    });

    it('catches nothing that is not there: already taken, replaced, or a shop ware', () => {
        const c = catcher(true);
        try {
            // Nothing on the tile (a teammate's claim retired it first)
            expect(c.engine.catchThrownItem(AT, 'apple_red')).toBe(false);
            // A different item lies there now
            c.state.setItemAt(AT.x, AT.y, 'oran_berry', 1);
            expect(c.engine.catchThrownItem(AT, 'apple_red')).toBe(false);
            // Kecleon's carpet is bought, never caught
            c.state.setShopItemAt(AT.x, AT.y, 'apple_red', 1, 40);
            expect(c.engine.catchThrownItem(AT, 'apple_red')).toBe(false);
            expect(c.bag.size).toBe(0);
            expect(c.pickups).toEqual([]);
        } finally {
            c.stop();
        }
    });

    it('a fainted catcher catches nothing — the item waits on the floor', () => {
        const c = catcher(true);
        try {
            c.state.setItemAt(AT.x, AT.y, 'apple_red', 1);
            c.player.stats.hp = 0;
            expect(c.engine.catchThrownItem(AT, 'apple_red')).toBe(false);
            expect(c.state.getTileStateAt(AT.x, AT.y)?.hasItem?.pickedUp).toBe(false);
            expect(c.pickups).toEqual([]);
        } finally {
            c.stop();
        }
    });
});
