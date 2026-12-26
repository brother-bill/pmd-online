import { vi } from 'vitest';

// EventBus wraps a Phaser emitter and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppEvents, EventBus, type EventMap } from '../../../../shared/events';
import { BALANCE } from '../../../../shared/config/balance.config';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import type { GridPosition } from '../../../../shared/types/grid';
import { DungeonStateManager } from '../dungeon-state';
import { createEntityStats } from './entity-stats-factory';
import { EntityGrid } from './entity-grid';
import type { DungeonEntity } from './entity-types';
import { RemotePeerEntity } from './remote-peer-entity';
import { TurnEngine } from './turn-engine';
import { wallDropTile, type WallDropRules } from './wall-drop';

/**
 * What a body inside a wall lets go of comes down on the nearest free floor
 * tile the leader can walk to, however it let go: a wild Ghost that fell in
 * the rock used to leave its item there, where only another Ghost could go.
 */

type Side = 'player' | 'ally' | 'foe';

function body(id: string, at: GridPosition, side: Side, heldItem: string | null = null): DungeonEntity {
    const stats = createEntityStats('Gastly', 20);
    stats.ability = 'Levitate';
    delete stats.secondAbility;
    return {
        id,
        pokemonId: '0092',
        speciesName: 'Gastly',
        position: { ...at },
        direction: 'up',
        stats,
        moves: ['Lick'],
        statuses: [],
        heldItem,
        isPlayer: side === 'player',
        isAlly: side === 'ally',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

/**
 * `#` wall, `.` floor, `~` water, `>` the stairs. The left pocket (column 1)
 * is cut off by water; the room is on the right.
 */
const MAP = [
    '###########',
    '###########',
    '###########',
    '#.~#......#',
    '#.~#.....>#',
    '###########',
];
const TYPES: Record<string, number> = { '#': 0, '~': 1, '.': 2, '>': 2 };

interface Internals {
    scatterItem(itemKey: string, from: GridPosition, fromBag?: boolean, count?: number, spawned?: boolean): boolean;
    placeBagItem(itemKey: string): boolean;
}

function floor(leader: DungeonEntity, others: DungeonEntity[] = [], map = MAP, bag: { itemKey: string; count: number }[] = []) {
    const state = new DungeonStateManager();
    map.forEach((row, y) => [...row].forEach((tile, x) => {
        if (tile === '>') state.setStairsAt(x, y);
    }));
    const grid = new EntityGrid();
    for (const each of [leader, ...others]) grid.add(each);
    const logged: LogLine[] = [];
    const store = new Proxy({
        addMessage: (key: string | LogLine, params?: LogParams) => void logged.push(toLogLine(key, params)),
        inventory: () => bag,
        clientBoxes: () => [],
        unpaidItems: () => [],
        downedTeammates: () => [],
        floorConditions: () => [],
        floorNumber: () => 1,
        removeInventorySlot: (index: number) => bag.splice(index, 1)[0],
        removeFromInventory: (itemKey: string) => void bag.splice(bag.findIndex(slot => slot.itemKey === itemKey), 1),
    }, {
        get: (known, key) => (key in known ? known[key as keyof typeof known] : () => undefined),
    });
    const tiles = {
        getTileAt: (x: number, y: number) => {
            const tile = map[y]?.[x];
            return tile === undefined ? undefined : { type: TYPES[tile], impassable: false };
        },
    };
    const engine = new TurnEngine(store as never, grid, tiles as never, leader as never, state);
    engine.setEnemies(others.filter(o => !o.isAlly && !o.isPlayer) as never);
    return { engine, internals: engine as unknown as Internals, state, bag, keys: () => logged.map(line => line.key) };
}

const lying = (state: DungeonStateManager) => state.getItemLocations().map(({ x, y, itemKey, count }) => ({ x, y, itemKey, count }));

const dropped: EventMap[typeof AppEvents.ITEM_DROPPED][] = [];
const onDropped = (data: EventMap[typeof AppEvents.ITEM_DROPPED]) => void dropped.push(data);
const draws = vi.fn(() => 0.5);

beforeEach(() => {
    draws.mockClear();
    setGameplayRng(draws);
    EventBus.on(AppEvents.ITEM_DROPPED, onDropped);
});
afterEach(() => {
    EventBus.off(AppEvents.ITEM_DROPPED, onDropped);
    dropped.length = 0;
    resetGameplayRng();
});

const LEADER = { x: 6, y: 3 };
/** In the rock, one tile above the room. */
const IN_ROCK = { x: 6, y: 2 };

describe('a foe that falls inside a wall', () => {
    it('leaves what it held on the nearest floor tile nobody stands on, with no draw', () => {
        const foe = body('enemy-0', IN_ROCK, 'foe', 'oran_berry');
        const { engine, state, keys } = floor(body('player', LEADER, 'player'), [foe]);

        engine.removeEntity(foe);

        expect(lying(state)).toEqual([{ x: 5, y: 3, itemKey: 'oran_berry', count: 1 }]);
        expect(dropped).toEqual([{ x: 5, y: 3, itemKey: 'oran_berry', spawned: true }]);
        expect(keys()).toContain('dungeon.log.item.dropped-carried');
        expect(draws).not.toHaveBeenCalled();
    });

    it('never leaves it across water, however near', () => {
        // Beside the pocket at (1,3): the room starts three tiles away.
        const foe = body('enemy-0', { x: 1, y: 2 }, 'foe', 'oran_berry');
        const { engine, state } = floor(body('player', LEADER, 'player'), [foe]);
        engine.removeEntity(foe);
        expect(lying(state)).toEqual([{ x: 4, y: 3, itemKey: 'oran_berry', count: 1 }]);
    });

    it('its box and its Poké go the same way, each on a tile of its own', () => {
        const { internals, state } = floor(body('player', LEADER, 'player'));
        expect(internals.scatterItem('oran_berry', IN_ROCK, false, 1, true)).toBe(true);
        expect(internals.scatterItem('iron_thorn', IN_ROCK, false, 3, true)).toBe(true);
        expect(lying(state)).toEqual([
            { x: 5, y: 3, itemKey: 'oran_berry', count: 1 },
            { x: 7, y: 3, itemKey: 'iron_thorn', count: 3 },
        ]);
    });

    it('for a teammate player, the floor host lays it by the same rule', () => {
        const foe = body('enemy-0', IN_ROCK, 'foe', 'oran_berry');
        const { engine, state } = floor(body('player', LEADER, 'player'), [foe]);
        expect(engine.dropCarriedForPeer(foe.id)).toMatchObject({ at: { x: 5, y: 3 }, itemKey: 'oran_berry' });
        expect(lying(state)).toEqual([{ x: 5, y: 3, itemKey: 'oran_berry', count: 1 }]);
    });

    it('one that falls on open floor still leaves it where it fell', () => {
        const foe = body('enemy-0', { x: 8, y: 4 }, 'foe', 'oran_berry');
        const { engine, state } = floor(body('player', LEADER, 'player'), [foe]);
        engine.removeEntity(foe);
        expect(lying(state)).toEqual([{ x: 8, y: 4, itemKey: 'oran_berry', count: 1 }]);
    });

    it('on a floor with no stairs, the leader\'s own ground counts', () => {
        const map = MAP.map(row => row.replace('>', '.'));
        const foe = body('enemy-0', { x: 1, y: 2 }, 'foe', 'oran_berry');
        const { engine, state } = floor(body('player', LEADER, 'player'), [foe], map);
        engine.removeEntity(foe);
        expect(lying(state)).toEqual([{ x: 4, y: 3, itemKey: 'oran_berry', count: 1 }]);
    });

    it('with no free floor tile it is kept, on the nearest tile that has room', () => {
        const foe = body('enemy-0', IN_ROCK, 'foe', 'oran_berry');
        const { engine, internals, state } = floor(body('player', LEADER, 'player'), [foe]);
        for (let x = 4; x <= 9; x++) for (const y of [3, 4]) if (!(x === 9 && y === 4)) state.setItemAt(x, y, 'apple_red');

        engine.removeEntity(foe);
        expect(state.getTileStateAt(IN_ROCK.x, IN_ROCK.y)?.hasItem).toMatchObject({ itemKey: 'oran_berry', pickedUp: false });

        // A second one, with the wall tile taken too, is not lost either.
        expect(internals.scatterItem('plain_seed', IN_ROCK)).toBe(true);
        expect(lying(state).filter(item => item.itemKey === 'plain_seed')).toHaveLength(1);
        expect(lying(state).filter(item => item.itemKey === 'oran_berry')).toHaveLength(1);
    });
});

describe('Knock Off on a foe inside a wall', () => {
    it('knocks the item onto floor the leader can walk to', () => {
        const foe = body('enemy-0', IN_ROCK, 'foe', 'oran_berry');
        const user = body('player', LEADER, 'player');
        const { engine, state } = floor(user, [foe]);
        expect(engine.moveHeldItem('knock', user, foe)).toBe(true);
        expect(foe.heldItem).toBeNull();
        expect(lying(state)).toEqual([{ x: 5, y: 3, itemKey: 'oran_berry', count: 1 }]);
    });
});

describe('a Ghost leader inside a wall', () => {
    it('throws at the rock, and the item comes down on the floor', async () => {
        const { engine, state, bag, keys } = floor(body('player', IN_ROCK, 'player'), [], MAP, [{ itemKey: 'apple_red', count: 1 }]);
        await engine.debugThrowItem('apple_red', 'up');
        expect(bag).toEqual([]);
        expect(lying(state)).toEqual([{ x: 5, y: 3, itemKey: 'apple_red', count: 1 }]);
        expect(dropped).toEqual([{ x: 5, y: 3, itemKey: 'apple_red', fromBag: true }]);
        expect(keys()).toContain('dungeon.log.item.throw-landed');
    });

    it('does not lose a throw when its own wall tile already holds an item', async () => {
        const { engine, state } = floor(body('player', IN_ROCK, 'player'), [], MAP, [{ itemKey: 'apple_red', count: 1 }]);
        state.setItemAt(IN_ROCK.x, IN_ROCK.y, 'oran_berry');
        await engine.debugThrowItem('apple_red', 'up');
        expect(lying(state)).toContainEqual({ x: 5, y: 3, itemKey: 'apple_red', count: 1 });
    });

    it('places a stack on the floor, and does not say it lies at their feet', () => {
        const { internals, state, keys } = floor(body('player', IN_ROCK, 'player'), [], MAP, [{ itemKey: 'iron_thorn', count: 3 }]);
        expect(internals.placeBagItem('iron_thorn')).toBe(true);
        expect(lying(state)).toEqual([{ x: 5, y: 3, itemKey: 'iron_thorn', count: 3 }]);
        expect(dropped).toEqual([{ x: 5, y: 3, itemKey: 'iron_thorn', count: 3, fromBag: true }]);
        expect(keys()).toEqual(['dungeon.log.item.throw-landed']);
    });
});

describe('in a party', () => {
    /** Rock, and a room at each end: the near one is out of a throw's range of the dropper. */
    const LONG = [
        '#'.repeat(40),
        '#..>' + '#'.repeat(36),
        '#..#' + '.'.repeat(30) + '######',
        '#..' + '.'.repeat(31) + '######',
        '#'.repeat(40),
    ];

    it('a guest looks within the range the floor host takes a drop at', () => {
        const guest = body('player', { x: 33, y: 3 }, 'player');
        const { engine } = floor(guest, [], LONG);
        const far = { x: 33 - BALANCE.throwRange - 4, y: 1 };
        expect(engine.wallDropTile(far)).toEqual({ x: far.x - 1, y: 2 });
        engine.puppetEnemyPhase = () => true;
        const at = engine.wallDropTile(far)!;
        expect(guest.position.x - at.x).toBeLessThanOrEqual(BALANCE.throwRange);
        expect(at.y).toBeGreaterThan(1);
    });

    it('the host measures a teammate\'s own throw from the teammate', () => {
        const { engine } = floor(body('player', { x: 5, y: 3 }, 'player'), [], LONG);
        const mirror = new RemotePeerEntity('peer-b', 'Gastly', 20, { x: 36, y: 2 });
        expect(engine.wallDropTile(mirror.position, mirror)).toEqual({ x: 33, y: 2 });
    });
});

describe('wallDropTile, the rule', () => {
    const rules = (over: Partial<WallDropRules> = {}): WallDropRules => ({
        reachable: () => true, holds: () => true, taken: () => false, inReach: () => true, ...over,
    });

    it('prefers a tile nobody stands on, then takes one somebody does', () => {
        const at = { x: 3, y: 3 };
        expect(wallDropTile(at, rules({ taken: pos => pos.x === 3 && pos.y === 3 }))).not.toEqual(at);
        expect(wallDropTile(at, rules({ taken: () => true }))).toEqual(at);
    });

    it('is null only when nothing holds an item', () => {
        expect(wallDropTile({ x: 3, y: 3 }, rules({ reachable: () => false, inReach: () => false }))).toEqual({ x: 3, y: 3 });
        expect(wallDropTile({ x: 3, y: 3 }, rules({ holds: () => false }))).toBeNull();
    });
});
