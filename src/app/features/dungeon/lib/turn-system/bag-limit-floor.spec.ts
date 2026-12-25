import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { useBagLimits } from '../../../../../testing/bag-limits-switch';
import { bagLimitFor } from '../../../../shared/config/bag-limits.config';
import { AppEvents, EventBus } from '../../../../shared/events';
import type { EventMap } from '../../../../shared/events/event-types';
import type { LogLine, LogParams } from '../../../../shared/lib/log-line/log-line';
import { toLogLine } from '../../../../shared/lib/log-line/log-line';
import type { GridPosition } from '../../../../shared/types/grid';
import { restoredRunBag } from '../../scenes/carry-bag';
import { DungeonStateManager } from '../dungeon-state';
import { DungeonTurnStore } from './dungeon-turn.store';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';
import { TurnEngine } from './turn-engine';

/**
 * A dungeon floor with bag limits on (doc 104 §7): a full stack is not a full
 * bag. The next copy opens another stack while a slot is free, and with none it
 * is the full-bag rule and question every item has.
 *
 * The real engine, tile handler, floor state and run store.
 */
const SEED = 'reviver_seed';
const LIMIT = bagLimitFor(SEED)!;
const HERE: GridPosition = { x: 3, y: 3 };

type Picked = EventMap[typeof AppEvents.ITEM_PICKED_UP];
type Dropped = EventMap[typeof AppEvents.ITEM_DROPPED];
type Private = Record<string, (...args: unknown[]) => unknown>;

function floor(held = LIMIT, cap = 16) {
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
    const leader = body('player', 'Gastly', HERE, true);
    const ally = body('ally-1', 'Gastly', { x: 3, y: 4 }, false);
    const grid = new EntityGrid();
    grid.add(leader as unknown as DungeonEntity);
    grid.add(ally as unknown as DungeonEntity);
    const engine = new TurnEngine(
        store, grid, { getTileAt: () => ({ type: 2, roomIndex: 0 }) } as never, leader as never, state,
    );
    const asked = vi.fn(async (): Promise<number | null> => null);
    engine.onFullBagPrompt = asked;
    const picked: Picked[] = [];
    const dropped: Dropped[] = [];
    EventBus.on(AppEvents.ITEM_PICKED_UP, (e: Picked) => void picked.push(e));
    EventBus.on(AppEvents.ITEM_DROPPED, (e: Dropped) => void dropped.push(e));
    const inner = engine as unknown as Private & { tileHandler: { checkTile(...a: unknown[]): { type: string } } };
    const step = (who: unknown = leader, at = HERE) => inner.tileHandler.checkTile(who, at, engine).type;
    const lying = (at = HERE) => {
        const item = state.getTileStateAt(at.x, at.y)?.hasItem;
        return item && !item.pickedUp ? item.count : 0;
    };
    const stacks = () => store.inventory().map(({ itemKey, count }) => [itemKey, count]);
    const call = (method: string, ...args: unknown[]) => inner[method].apply(engine, args);
    const keys = () => lines.map(line => line.key);
    return { store, state, asked, picked, dropped, lines, keys, step, lying, stacks, call };
}

describe('a dungeon floor with bag limits on', () => {
    useBagLimits(true);

    it('a step onto a copy past a full stack opens another stack, with no question', () => {
        const f = floor();
        f.state.setItemAt(HERE.x, HERE.y, SEED, 3);
        expect(f.step()).toBe('item');
        expect(f.stacks()).toEqual([[SEED, LIMIT], [SEED, 3]]);
        expect(f.lying()).toBe(0);
        expect(f.keys()).toEqual(['dungeon.log.tile.item-picked-up']);
        expect(f.picked).toMatchObject([{ ...HERE, itemKey: SEED, count: 3 }]);
        expect(f.asked).not.toHaveBeenCalled();
    });

    it('with no slot free it asks the full-bag question, and a swap makes the room', async () => {
        const f = floor(LIMIT, 2);
        f.store.addToInventory('gravelerock', 6);
        f.state.setItemAt(HERE.x, HERE.y, SEED);
        expect(f.step()).toBe('full-bag');
        f.asked.mockResolvedValueOnce(1);
        await f.call('handleFullBag', SEED, HERE, 1);
        expect(f.asked).toHaveBeenCalledOnce();
        expect(f.stacks()).toEqual([[SEED, LIMIT], [SEED, 1]]);
        expect(f.dropped).toMatchObject([{ itemKey: 'gravelerock', count: 6, fromBag: true }]);
        expect(f.picked).toMatchObject([{ itemKey: SEED, count: 1 }]);
    });

    it('a pile that does not all fit stays whole, and leaving it costs nothing', async () => {
        const f = floor(LIMIT - 2, 1);
        f.state.setItemAt(HERE.x, HERE.y, SEED, 5);
        expect(f.step()).toBe('full-bag');
        await f.call('handleFullBag', SEED, HERE, 5);
        expect([f.lying(), f.stacks()]).toEqual([5, [[SEED, LIMIT - 2]]]);
        expect(f.keys()).toEqual(['dungeon.log.bag.full-stepped-over']);
    });

    it('a bag from before the limits, over its slots, takes nothing and is asked nothing', async () => {
        const f = floor(0, 5);
        f.store.resumeRunState(3, 80, restoredRunBag([{ itemKey: SEED, count: 99 }]));
        const parked = f.stacks();
        expect(parked).toHaveLength(10);
        f.state.setItemAt(HERE.x, HERE.y, SEED);
        // Though the last stack, of 9, has room
        expect(f.step()).toBe('full-bag');
        await f.call('handleFullBag', SEED, HERE, 1);
        expect(f.asked).not.toHaveBeenCalled();
        expect([f.lying(), f.stacks()]).toEqual([1, parked]);
        expect(f.lines).toEqual([
            { key: 'dungeon.log.bag.full-stepped-over', params: { item: 'Reviver Seed', used: 10, max: 5 } },
        ]);
    });

    it("Kecleon's ware past a full stack is picked up while a slot is free, and refused as by any full bag", () => {
        const roomy = floor();
        roomy.state.setShopItemAt(HERE.x, HERE.y, SEED, 1, 200);
        expect(roomy.step()).toBe('item');
        expect(roomy.stacks()).toEqual([[SEED, LIMIT], [SEED, 1]]);
        const full = floor(LIMIT, 1);
        full.state.setShopItemAt(HERE.x, HERE.y, SEED, 1, 200);
        expect(full.step()).toBe('none');
        expect(full.keys()).toEqual(['dungeon.log.shop.bag-full']);
    });
});
