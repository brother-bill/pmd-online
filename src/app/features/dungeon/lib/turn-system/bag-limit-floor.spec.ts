import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { useBagLimits } from '../../../../../testing/bag-limits-switch';
import { bagLimitFor } from '../../../../shared/config/bag-limits.config';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import { AppEvents, EventBus } from '../../../../shared/events';
import type { EventMap } from '../../../../shared/events/event-types';
import type { LogLine, LogParams } from '../../../../shared/lib/log-line/log-line';
import { toLogLine } from '../../../../shared/lib/log-line/log-line';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import type { GridPosition } from '../../../../shared/types/grid';
import { DungeonStateManager } from '../dungeon-state';
import { DungeonTurnStore } from './dungeon-turn.store';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';
import { TurnEngine } from './turn-engine';

/**
 * A dungeon floor and an item at its bag limit (doc 104 §7), one block for
 * each way an item leaves a floor. At the limit it stays, with one line, no
 * question and nothing said to the party. Of a bigger pile the player takes
 * what fits, and the rest stays with the right count.
 *
 * The real engine, tile handler, floor state and run store; the party's half
 * is `scenes/bag-limit-party.spec.ts`.
 */
const SEED = 'reviver_seed';
const LIMIT = bagLimitFor(SEED)!;
const HERE: GridPosition = { x: 3, y: 3 };
const WALL: GridPosition = { x: 5, y: 5 };

type Picked = EventMap[typeof AppEvents.ITEM_PICKED_UP];
type Dropped = EventMap[typeof AppEvents.ITEM_DROPPED];
type Consumed = EventMap[typeof AppEvents.FLOOR_ITEMS_CONSUMED];
type Private = Record<string, (...args: unknown[]) => unknown>;

function floor(held = LIMIT, { species = 'Gastly', cap = 16 } = {}) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(cap);
    if (held > 0) store.addToInventory(SEED, held);
    const lines: LogLine[] = [];
    const say = (key: string | LogLine, params?: LogParams) => void lines.push(toLogLine(key, params));
    vi.spyOn(store, 'addMessage').mockImplementation(say as never);

    const state = new DungeonStateManager();
    const body = (id: string, name: string, position: GridPosition, isPlayer: boolean) => ({
        id, speciesName: name, position: { ...position }, direction: 'down' as const,
        stats: createEntityStats(name, 10), moves: ['Lick'], isPlayer, isAlly: !isPlayer,
        statuses: [], heldItem: null as string | null, heldItemSticky: false,
    });
    const leader = body('player', species, HERE, true);
    const ally = body('ally-1', species, { x: 3, y: 4 }, false);
    const grid = new EntityGrid();
    grid.add(leader as unknown as DungeonEntity);
    grid.add(ally as unknown as DungeonEntity);
    const engine = new TurnEngine(
        store, grid, { getTileAt: () => ({ type: 2, roomIndex: 0 }) } as never, leader as never, state,
    );
    const asked = vi.fn(async (): Promise<number | null> => 0);
    engine.onFullBagPrompt = asked;
    const picked: Picked[] = [];
    const dropped: Dropped[] = [];
    const consumed: Consumed[] = [];
    EventBus.on(AppEvents.ITEM_PICKED_UP, (e: Picked) => void picked.push(e));
    EventBus.on(AppEvents.ITEM_DROPPED, (e: Dropped) => void dropped.push(e));
    EventBus.on(AppEvents.FLOOR_ITEMS_CONSUMED, (e: Consumed) => void consumed.push(e));
    const inner = engine as unknown as Private & { tileHandler: { checkTile(...a: unknown[]): { type: string } } };
    const step = (who: unknown = leader, at = HERE) => inner.tileHandler.checkTile(who, at, engine).type;
    const lying = (at = HERE) => {
        const item = state.getTileStateAt(at.x, at.y)?.hasItem;
        return item && !item.pickedUp ? item.count : 0;
    };
    const bury = (count: number) => state.restoreBuriedItem(WALL.x, WALL.y, { itemKey: SEED, count });
    const buried = () => state.getBuriedItemAt(WALL.x, WALL.y)?.count ?? 0;
    const inBag = (key = SEED) => store.looseCount(key);
    const call = (method: string, ...args: unknown[]) => inner[method].apply(engine, args);
    const keys = () => lines.map(line => line.key);
    return {
        store, state, engine, leader, ally, asked, picked, dropped, consumed, lines, keys, step, lying, bury, buried, inBag, call,
    };
}

const AT_LIMIT = { key: 'dungeon.log.bag.at-limit', params: { item: 'Reviver Seed', max: LIMIT } };
const rest = (count: number) =>
    ({ key: 'dungeon.log.bag.left-rest', params: { item: 'Reviver Seed', max: LIMIT, count } });

describe('an item at its bag limit on a dungeon floor', () => {
    useBagLimits(true);

    describe('a step onto it', () => {
        it('leaves it there with one line, no question and no claim', () => {
            const f = floor();
            f.state.setItemAt(HERE.x, HERE.y, SEED);
            expect(f.step()).toBe('none');
            expect([f.lying(), f.inBag()]).toEqual([1, LIMIT]);
            expect(f.lines).toEqual([AT_LIMIT]);
            expect(f.asked).not.toHaveBeenCalled();
            expect(f.picked).toEqual([]);
        });

        it('says the limit even when the bag has no slot left either', () => {
            const f = floor(LIMIT, { cap: 1 });
            f.state.setItemAt(HERE.x, HERE.y, SEED);
            expect(f.step()).toBe('none');
            expect(f.lines).toEqual([AT_LIMIT]);
        });

        it('still offers the stairs under it', () => {
            const f = floor();
            f.state.setStairsAt(HERE.x, HERE.y);
            f.state.setItemAt(HERE.x, HERE.y, SEED);
            const result = (f.engine as unknown as { tileHandler: { checkTile(...a: unknown[]): unknown } })
                .tileHandler.checkTile(f.leader, HERE, f.engine);
            expect(result).toMatchObject({ type: 'none', stairs: { kind: 'plain' } });
        });

        it('takes what fits of a bigger pile, and the rest stays with its count', () => {
            const f = floor(LIMIT - 3);
            f.state.setItemAt(HERE.x, HERE.y, SEED, 8);
            expect(f.step()).toBe('item');
            expect([f.lying(), f.inBag()]).toEqual([5, LIMIT]);
            expect(f.keys()).toEqual(['dungeon.log.tile.item-picked-up', 'dungeon.log.bag.left-rest']);
            expect(f.lines[1]).toEqual(rest(5));
            expect(f.picked).toEqual([{ ...HERE, itemKey: SEED, count: 3, left: 5, missionId: undefined }]);
            // Stepped on again: nothing more fits.
            expect(f.step()).toBe('none');
            expect([f.lying(), f.inBag()]).toEqual([5, LIMIT]);
            expect(f.picked).toHaveLength(1);
        });

        it('takes a pile that just fits whole, with no word about a limit', () => {
            const f = floor(LIMIT - 3);
            f.state.setItemAt(HERE.x, HERE.y, SEED, 3);
            f.step();
            expect([f.lying(), f.inBag()]).toEqual([0, LIMIT]);
            expect(f.keys()).toEqual(['dungeon.log.tile.item-picked-up']);
            expect(f.picked[0]).not.toHaveProperty('left');
        });

        it('counts stuck copies, and a bag parked over the limit takes nothing', () => {
            const f = floor(0);
            f.store.resumeRunState(3, 80, [{ itemKey: SEED, count: LIMIT + 5, sticky: true }]);
            f.state.setItemAt(HERE.x, HERE.y, SEED);
            f.step();
            expect(f.lying()).toBe(1);
            expect(f.lines).toEqual([AT_LIMIT]);
        });

        it('remembers the tile was taken from, so a parked run does not lay the pile again', () => {
            const f = floor(LIMIT - 1);
            f.state.setItemAt(HERE.x, HERE.y, SEED, 4);
            f.step();
            expect(f.state.getLootedTiles()).toEqual([`${HERE.x},${HERE.y}`]);
        });
    });

    describe("a job's item", () => {
        it('is taken past the limit when it is the staged one', () => {
            const f = floor();
            f.state.setItemAt(HERE.x, HERE.y, SEED, 1, 'find');
            expect(f.step()).toBe('item');
            expect([f.lying(), f.inBag()]).toEqual([0, LIMIT + 1]);
        });

        it('is one copy of whatever an untagged job still looks for', () => {
            const f = floor();
            f.engine.jobWantsItem = key => key === SEED;
            f.state.setItemAt(HERE.x, HERE.y, SEED, 4);
            expect(f.step()).toBe('item');
            expect([f.lying(), f.inBag()]).toEqual([3, LIMIT + 1]);
        });
    });

    describe('a bag with no free slot, under the limit', () => {
        const full = () => {
            const f = floor(0, { cap: 1 });
            f.store.addToInventory('gravelerock', 6);
            return f;
        };

        it('still asks, and a swap for a pile over the limit lays the stack beside the rest', async () => {
            const f = full();
            f.state.setItemAt(HERE.x, HERE.y, SEED, LIMIT + 4);
            expect(f.step()).toBe('full-bag');
            await f.call('handleFullBag', SEED, HERE, LIMIT + 4);
            expect(f.asked).toHaveBeenCalledOnce();
            expect(f.store.inventory()).toEqual([{ itemKey: SEED, count: LIMIT }]);
            expect(f.lying()).toBe(4);
            expect(f.picked).toMatchObject([{ ...HERE, count: LIMIT, left: 4 }]);
            expect(f.dropped).toMatchObject([{ itemKey: 'gravelerock', count: 6, fromBag: true }]);
            const [{ x, y }] = f.dropped;
            expect({ x, y }).not.toEqual(HERE);
            expect(f.lying({ x, y })).toBe(6);
        });

        it('swaps nothing when no tile around is free for the stack', async () => {
            const f = full();
            for (let x = 2; x <= 4; x++) for (let y = 2; y <= 4; y++) f.state.setItemAt(x, y, 'apple_red');
            f.state.setItemAt(HERE.x, HERE.y, SEED, LIMIT + 4);
            await f.call('handleFullBag', SEED, HERE, LIMIT + 4);
            expect(f.store.inventory()).toEqual([{ itemKey: 'gravelerock', count: 6 }]);
            expect(f.lying()).toBe(LIMIT + 4);
            expect([f.picked, f.dropped]).toEqual([[], []]);
        });
    });

    describe('buried in a wall', () => {
        it('stays in the rock under a phasing leader at the limit, with the line', () => {
            const f = floor();
            f.bury(1);
            expect(f.step(f.leader, WALL)).toBe('none');
            expect([f.buried(), f.inBag()]).toEqual([1, LIMIT]);
            expect(f.lines).toEqual([AT_LIMIT]);
            expect(f.picked).toEqual([]);
        });

        it('gives the leader what fits, and keeps the rest in the rock', () => {
            const f = floor(LIMIT - 2);
            f.bury(5);
            expect(f.step(f.leader, WALL)).toBe('item');
            expect([f.buried(), f.lying(WALL), f.inBag()]).toEqual([3, 0, LIMIT]);
            expect(f.lines[1]).toEqual(rest(3));
            expect(f.picked).toEqual([{ ...WALL, itemKey: SEED, count: 2, left: 3 }]);
        });

        it('stays under a phasing ally at the limit, which says nothing', () => {
            const f = floor();
            f.bury(1);
            expect(f.step(f.ally, WALL)).toBe('none');
            expect([f.buried(), f.inBag()]).toEqual([1, LIMIT]);
            expect(f.lines).toEqual([]);
            expect(f.picked).toEqual([]);
        });

        it('gives an ally what fits', () => {
            const f = floor(LIMIT - 2);
            f.bury(5);
            expect(f.step(f.ally, WALL)).toBe('item');
            expect([f.buried(), f.inBag()]).toEqual([3, LIMIT]);
            expect(f.keys()).toEqual(['dungeon.log.tile.ally-picked-up', 'dungeon.log.bag.left-rest']);
            expect(f.picked).toEqual([{ ...WALL, itemKey: SEED, count: 2, left: 3 }]);
        });
    });

    describe("on Kecleon's carpet", () => {
        const shelf = (held: number, count: number, price = 900) => {
            const f = floor(held);
            f.state.setShopItemAt(HERE.x, HERE.y, SEED, count, price);
            return f;
        };

        it.each([[LIMIT, 1], [LIMIT - 1, 3]])('a ware the limit cannot take whole stays, unpaid for (%i held, %i on the tile)', (held, count) => {
            const f = shelf(held, count);
            expect(f.step()).toBe('none');
            expect([f.lying(), f.inBag()]).toEqual([count, held]);
            expect(f.store.unpaidItems()).toEqual([]);
            expect(f.lines).toEqual([{ key: 'dungeon.log.shop.at-limit', params: { item: 'Reviver Seed', max: LIMIT } }]);
            expect(f.picked).toEqual([]);
        });

        it('a ware that fits is held as before', () => {
            const f = shelf(LIMIT - 1, 1);
            expect(f.step()).toBe('item');
            expect(f.store.unpaidItems()).toMatchObject([{ itemKey: SEED, count: 1, price: 900 }]);
        });

        it('part of a stolen stack books its share, and the rest keeps its own', () => {
            const f = shelf(LIMIT - 1, 3);
            vi.spyOn(f.store, 'shopHostile').mockReturnValue(true);
            const book = vi.spyOn(f.store, 'bookStolenWare');
            f.step();
            expect(book).toHaveBeenCalledExactlyOnceWith(300);
            expect(f.state.getTileStateAt(HERE.x, HERE.y)?.hasItem).toMatchObject({ count: 2, shopPrice: 600 });
        });
    });

    describe('Trawl', () => {
        const trawl = async (held: number, count: number) => {
            const f = floor(held);
            f.state.setItemAt(6, 6, SEED, count);
            f.engine.onTrawlPick = async () => 0;
            Object.assign(f.engine, { running: true });
            await f.call('applyTrawl');
            expect(f.asked).not.toHaveBeenCalled();
            return f;
        };

        it('lays the kept item at the leader’s feet at the limit, and asks nothing', async () => {
            const f = await trawl(LIMIT, 1);
            expect([f.lying(), f.inBag()]).toEqual([1, LIMIT]);
            expect(f.keys()).toEqual(['dungeon.log.trawl.left-at-limit']);
            expect(f.picked).toEqual([]);
            expect(f.dropped).toEqual([{ ...HERE, itemKey: SEED, count: 1, spawned: true }]);
        });

        it('bags what fits of the kept pile and lays the rest', async () => {
            const f = await trawl(LIMIT - 2, 5);
            expect([f.lying(), f.inBag()]).toEqual([3, LIMIT]);
            expect(f.keys()).toEqual(['dungeon.log.trawl.kept', 'dungeon.log.trawl.left-at-limit']);
            expect(f.picked).toEqual([{ ...HERE, itemKey: SEED, count: 2 }]);
            expect(f.dropped).toEqual([{ ...HERE, itemKey: SEED, count: 3, spawned: true }]);
        });
    });

    describe('Pickup into the bag', () => {
        const pickup = (held: number, count: number) => {
            const f = floor(held);
            f.ally.speciesName = 'Zigzagoon';
            f.ally.stats = createEntityStats('Zigzagoon', 10);
            f.ally.heldItem = 'power_band';
            f.engine.setExclusiveBag({ bindings: [], member: who => ({ rosterId: who.id }) });
            f.store.addToInventory(exclusiveItemId('Merry Scarf'), 1);
            f.engine.syncExclusiveGrants();
            f.state.setItemAt(HERE.x + 1, HERE.y, SEED, count);
            let draws = 0;
            setGameplayRng(() => (draws++, 0));
            f.call('applyFloorEntryPickup');
            return { ...f, draws };
        };
        afterEach(() => resetGameplayRng());
        const near = { x: HERE.x + 1, y: HERE.y };

        it('leaves an item at its limit and draws nothing', () => {
            const f = pickup(LIMIT, 1);
            expect(f.draws).toBe(0);
            expect(f.consumed).toEqual([]);
            expect([f.lying(near), f.inBag()]).toEqual([1, LIMIT]);
            expect(f.lines).toEqual([]);
        });

        it('takes what fits, and tells the party what is left', () => {
            const f = pickup(LIMIT - 2, 5);
            expect(f.draws).toBe(1);
            expect([f.lying(near), f.inBag()]).toEqual([3, LIMIT]);
            expect(f.consumed).toMatchObject([{ cause: 'pickup', tiles: [{ ...near, itemKey: SEED, count: 2, left: 3 }] }]);
            expect(f.lines.at(-1)).toEqual(rest(3));
        });
    });

    describe('a held item', () => {
        it('at its limit stays on its holder when taken off', () => {
            const f = floor();
            f.ally.heldItem = SEED;
            f.call('takeHeldItem', 'ally-1');
            expect([f.ally.heldItem, f.inBag()]).toEqual([SEED, LIMIT]);
            expect(f.lines).toMatchObject([{ key: 'dungeon.log.item.take-at-limit', params: { item: 'Reviver Seed', max: LIMIT } }]);
        });

        it('at its limit stays on its holder when another is given for it', () => {
            const f = floor();
            f.store.addToInventory('power_band', 1);
            f.ally.heldItem = SEED;
            f.call('giveHeldItem', 'power_band', 'ally-1');
            expect([f.ally.heldItem, f.inBag(), f.inBag('power_band')]).toEqual([SEED, LIMIT, 1]);
            expect(f.lines).toMatchObject([{ key: 'dungeon.log.item.give-at-limit', params: { held: 'Reviver Seed', max: LIMIT } }]);
        });

        it('below its limit in a full bag still says the bag is full', () => {
            const f = floor(0, { cap: 1 });
            f.store.addToInventory('gravelerock', 1);
            f.ally.heldItem = SEED;
            f.call('takeHeldItem', 'ally-1');
            expect(f.keys()).toEqual(['dungeon.log.item.take-bag-full']);
        });
    });

    describe('a throw caught', () => {
        it('lands on the floor at the limit', () => {
            const f = floor();
            f.state.setItemAt(HERE.x, HERE.y, SEED);
            expect(f.engine.catchThrownItem(HERE, SEED, 1)).toBe(false);
            expect([f.lying(), f.inBag()]).toEqual([1, LIMIT]);
            expect(f.keys()).toEqual(['dungeon.log.item.catch-at-limit']);
            expect(f.picked).toEqual([]);
        });

        it('takes what fits of a stack', () => {
            const f = floor(LIMIT - 1);
            f.state.setItemAt(HERE.x, HERE.y, SEED, 3);
            expect(f.engine.catchThrownItem(HERE, SEED, 3)).toBe(true);
            expect([f.lying(), f.inBag()]).toEqual([2, LIMIT]);
            expect(f.picked).toEqual([{ ...HERE, itemKey: SEED, count: 1, left: 2 }]);
        });
    });
});

describe('with bag limits off nothing changes', () => {
    useBagLimits(false);

    it('a pile goes into the bag whole, and a full bag asks', () => {
        const f = floor(LIMIT);
        f.state.setItemAt(HERE.x, HERE.y, SEED, 8);
        expect(f.step()).toBe('item');
        expect(f.inBag()).toBe(LIMIT + 8);
        expect(f.picked[0]).toEqual({ ...HERE, itemKey: SEED, count: 8, missionId: undefined });
        const full = floor(0, { cap: 1 });
        full.store.addToInventory('gravelerock', 1);
        full.state.setItemAt(HERE.x, HERE.y, SEED);
        expect(full.step()).toBe('full-bag');
    });
});
