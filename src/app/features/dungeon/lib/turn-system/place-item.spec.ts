import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package comes from the ONE shared factory (real emitter
// semantics: this spec asserts on emitted events).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { DungeonTurnStore } from './dungeon-turn.store';
import { AppEvents, EventBus, type EventMap } from '../../../../shared/events';
import type { EntityAction } from './entity-types';
import type { TileState } from '../dungeon-state';
import { EGG_ITEM_ID } from '../../../../shared/config/item-registry';
import { placeRefusal, placeRefusalLogLine, placeSlotIndex } from './place-item';

/**
 * Place (Discord 2026-12-17, owner 2026-12-19): a bag item goes down on the
 * leader's own tile, so a co-op teammate can pick it up instead of it being
 * thrown at a wall. The rule is pure (`placeRefusal`); the engine half is
 * driven through the REAL run loop and the REAL run store, like the Take
 * spec, so the dispatch branch runs and not just the helper.
 */
describe('placeRefusal: when a bag item can go down underfoot', () => {
    const bag = [{ itemKey: 'apple_red', count: 1 }];

    it('places on a bare tile', () => {
        expect(placeRefusal({ itemKey: 'apple_red', inventory: bag, tile: undefined })).toBeNull();
        expect(placeRefusal({ itemKey: 'apple_red', inventory: bag, tile: {} })).toBeNull();
        // A picked-up item leaves no item behind on the tile.
        expect(placeRefusal({
            itemKey: 'apple_red', inventory: bag, tile: { hasItem: { pickedUp: true } },
        })).toBeNull();
    });

    it('refuses a tile that already holds an item, and the stairs', () => {
        expect(placeRefusal({ itemKey: 'apple_red', inventory: bag, tile: { hasItem: { pickedUp: false } } }))
            .toBe('occupied');
        expect(placeRefusal({ itemKey: 'apple_red', inventory: bag, tile: { hasStairs: {} } })).toBe('stairs');
    });

    it('refuses an item that is not in the bag loose, and the Egg', () => {
        expect(placeRefusal({ itemKey: 'apple_red', inventory: [], tile: {} })).toBe('missing');
        expect(placeRefusal({
            itemKey: 'apple_red', inventory: [{ itemKey: 'apple_red', count: 1, sticky: true }], tile: {},
        })).toBe('stuck');
        expect(placeRefusal({ itemKey: EGG_ITEM_ID, inventory: [{ itemKey: EGG_ITEM_ID, count: 1 }], tile: {} }))
            .toBe('kept');
    });

    it('lays down the first LOOSE stack, whole', () => {
        const inventory = [
            { itemKey: 'apple_red', count: 1, sticky: true },
            { itemKey: 'oran_berry', count: 2 },
            { itemKey: 'apple_red', count: 1 },
        ];
        expect(placeSlotIndex(inventory, 'apple_red')).toBe(2);
        expect(placeSlotIndex(inventory, 'max_elixir')).toBe(-1);
    });

    it('lays down the stack the player picked while it is still a loose stack of the item (#3095)', () => {
        const inventory = [
            { itemKey: 'apple_red', count: 1, sticky: true },
            { itemKey: 'apple_red', count: 2 },
            { itemKey: 'oran_berry', count: 2 },
            { itemKey: 'apple_red', count: 1 },
        ];
        expect(placeSlotIndex(inventory, 'apple_red', 3)).toBe(3);
        // A pick that no longer names a loose stack of it falls back to the first one.
        expect(placeSlotIndex(inventory, 'apple_red', 0)).toBe(1);
        expect(placeSlotIndex(inventory, 'apple_red', 2)).toBe(1);
        expect(placeSlotIndex(inventory, 'apple_red', 9)).toBe(1);
    });

    it('says each refusal in the log, the stuck and kept lines being Give\'s own', () => {
        expect(placeRefusalLogLine('occupied', 'apple_red'))
            .toEqual({ key: 'dungeon.log.item.place-occupied', params: { item: 'Apple' } });
        expect(placeRefusalLogLine('stairs', 'apple_red').key).toBe('dungeon.log.item.place-stairs');
        expect(placeRefusalLogLine('missing', 'apple_red').key).toBe('dungeon.log.item.place-missing');
        expect(placeRefusalLogLine('stuck', 'apple_red').key).toBe('dungeon.log.item.stuck-in-bag');
        expect(placeRefusalLogLine('kept', EGG_ITEM_ID).key).toBe('dungeon.log.egg.kept');
    });
});

type Dropped = EventMap[typeof AppEvents.ITEM_DROPPED];

function fixture(actions: EntityAction[]) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(16);

    const tiles = new Map<string, TileState>();
    const prompts: EntityAction[] = [];
    const player = {
        id: 'player',
        speciesName: 'Charmander',
        pokemonId: '0004',
        position: { x: 3, y: 4 },
        direction: 'down' as const,
        stats: createEntityStats('Charmander', 10),
        moves: ['Scratch'],
        isPlayer: true,
        isAlly: false,
        heldItem: null as string | null,
        statuses: [] as { type: string; turnsLeft: number }[],
        setConfusionRedirect: vi.fn(),
        executeAction: () => Promise.resolve(),
        tickIdleWait: () => false,
        lockInput: vi.fn(),
        waitForAction: (): Promise<EntityAction> => {
            const next = actions.shift();
            if (!next) {
                engine.stop();
                return Promise.resolve({ type: 'wait' });
            }
            prompts.push(next);
            return Promise.resolve(next);
        },
    };
    const engine: TurnEngine = new TurnEngine(
        store,
        new EntityGrid(),
        { getTileAt: () => null } as never,
        player as never,
        {
            getStairLocations: () => [],
            getItemLocations: () => [],
            getTrapLocations: () => [],
            getBuriedItemLocations: () => [],
            getTileStateAt: (x: number, y: number) => tiles.get(`${x},${y}`),
            setItemAt: (x: number, y: number, itemKey: string, count = 1) => {
                const state = tiles.get(`${x},${y}`) ?? {};
                state.hasItem = { itemKey, count, pickedUp: false };
                tiles.set(`${x},${y}`, state);
            },
        } as never,
    );
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
    const committed: EntityAction[] = [];
    engine.onPlayerActionCommitted = action => void committed.push(action);
    return { engine, store, tiles, committed, prompts };
}

async function runCollecting(engine: TurnEngine): Promise<Dropped[]> {
    const dropped: Dropped[] = [];
    const onDropped = (data: Dropped) => void dropped.push(data);
    EventBus.on(AppEvents.ITEM_DROPPED, onDropped);
    try {
        await engine.run();
    } finally {
        EventBus.off(AppEvents.ITEM_DROPPED, onDropped);
    }
    return dropped;
}

function count(store: InstanceType<typeof DungeonTurnStore>, itemKey: string): number {
    return store.inventory().reduce((n, i) => (i.itemKey === itemKey ? n + i.count : n), 0);
}

describe('placing a bag item in a dungeon (Discord 2026-12-17)', () => {
    it('puts the whole stack on the leader\'s tile, spends the turn and announces the drop for the party', async () => {
        const { engine, store, tiles, committed } = fixture([{ type: 'placeItem', itemKey: 'oran_berry' }]);
        store.addToInventory('oran_berry', 3);
        const turnBefore = store.turnNumber();

        const dropped = await runCollecting(engine);

        expect(count(store, 'oran_berry')).toBe(0);
        expect(tiles.get('3,4')?.hasItem).toEqual({ itemKey: 'oran_berry', count: 3, pickedUp: false });
        // `fromBag` is what makes a drop the floor host never got a refund.
        expect(dropped).toEqual([{ x: 3, y: 4, itemKey: 'oran_berry', count: 3, fromBag: true }]);
        expect(store.messages().some(m => m.key === 'dungeon.log.item.placed-many')).toBe(true);
        // One turn: committed (so a party floor mirrors it) and counted.
        expect(committed[0]).toEqual({ type: 'placeItem', itemKey: 'oran_berry' });
        expect(store.turnNumber()).toBeGreaterThan(turnBefore);
    });

    it('puts down the stack the bag pick named, and leaves the pick spent (#3095)', async () => {
        const { engine, store, tiles } = fixture([{ type: 'placeItem', itemKey: 'power_band', bagIndex: 2 }]);
        store.addToInventory('power_band', 1);
        store.addToInventory('apple_red', 1);
        store.addToInventory('power_band', 1);

        await runCollecting(engine);

        expect(tiles.get('3,4')?.hasItem).toEqual({ itemKey: 'power_band', count: 1, pickedUp: false });
        // The SECOND band went, as picked; with no pick the first would have.
        expect(store.inventory()).toEqual([
            { itemKey: 'power_band', count: 1 },
            { itemKey: 'apple_red', count: 1 },
        ]);
        expect(store.peekChosenStack('power_band')).toBeUndefined();
    });

    it('says a single item by name', async () => {
        const { engine, store } = fixture([{ type: 'placeItem', itemKey: 'apple_red' }]);
        store.addToInventory('apple_red', 1);
        await runCollecting(engine);
        expect(store.messages().find(m => m.key === 'dungeon.log.item.placed')?.params).toEqual({ item: 'Apple' });
    });

    it('refuses a tile that already holds an item, for free: nothing moves, nothing commits, the leader is asked again', async () => {
        const { engine, store, tiles, committed, prompts } = fixture([
            { type: 'placeItem', itemKey: 'apple_red' },
            { type: 'wait' },
        ]);
        store.addToInventory('apple_red', 1);
        tiles.set('3,4', { hasItem: { itemKey: 'oran_berry', count: 1, pickedUp: false } });

        const dropped = await runCollecting(engine);

        expect(dropped).toEqual([]);
        expect(count(store, 'apple_red')).toBe(1);
        expect(tiles.get('3,4')?.hasItem?.itemKey).toBe('oran_berry');
        expect(store.messages().some(m => m.key === 'dungeon.log.item.place-occupied')).toBe(true);
        // The refused place was never committed; the wait after it was.
        expect(prompts.map(a => a.type)).toEqual(['placeItem', 'wait']);
        expect(committed.map(a => a.type)).toEqual(['wait']);
    });

    it('refuses the stairs the same way', async () => {
        const { engine, store, tiles, committed } = fixture([{ type: 'placeItem', itemKey: 'apple_red' }]);
        store.addToInventory('apple_red', 1);
        tiles.set('3,4', { hasStairs: { direction: 'down', hidden: false, seen: true } } as TileState);

        const dropped = await runCollecting(engine);

        expect(dropped).toEqual([]);
        expect(count(store, 'apple_red')).toBe(1);
        expect(store.messages().some(m => m.key === 'dungeon.log.item.place-stairs')).toBe(true);
        expect(committed.filter(a => a.type === 'placeItem')).toEqual([]);
    });

    it("on Kecleon's carpet, a ware still owed for goes back on his shelf: a turn, and no party drop", async () => {
        const { engine, store, tiles, committed } = fixture([{ type: 'placeItem', itemKey: 'oran_berry' }]);
        Object.assign((engine as unknown as { dungeonState: object }).dungeonState, {
            isShopTileAt: () => true,
            setShopItemAt: (x: number, y: number, itemKey: string, count: number, shopPrice: number) =>
                void tiles.set(`${x},${y}`, { hasItem: { itemKey, count, pickedUp: false, shopPrice } }),
        });
        const settled = vi.fn();
        engine.onShopDebtSettled = settled;
        store.addToInventory('oran_berry', 1);
        store.holdForPurchase({ itemKey: 'oran_berry', count: 1, price: 120, from: { x: 4, y: 4 } });

        const dropped = await runCollecting(engine);

        expect(store.unpaidItems()).toEqual([]);
        expect(count(store, 'oran_berry')).toBe(0);
        expect(tiles.get('4,4')?.hasItem).toMatchObject({ itemKey: 'oran_berry', shopPrice: 120 });
        expect(tiles.get('3,4')?.hasItem).toBeUndefined();
        // The host hears a put-back, not a `dropItem` (`shopReturn`)
        expect(dropped).toEqual([{ x: 4, y: 4, itemKey: 'oran_berry', count: 1, shopReturn: true }]);
        expect(settled).toHaveBeenCalledWith('returned', [expect.objectContaining({ from: { x: 4, y: 4 } })]);
        expect(committed[0]).toEqual({ type: 'placeItem', itemKey: 'oran_berry' });
    });
});
