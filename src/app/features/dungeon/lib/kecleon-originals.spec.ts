import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { BALANCE } from '../../../shared/config/balance.config';
import { KECLEON_SHOPKEEPER_ID } from '../../../shared/config/shops/kecleon-shop.config';
import { AppEvents, EventBus } from '../../../shared/events';
import { TerrainType, Tile } from '../../../shared/lib/floor-generator';
import { NEUTRAL_LOOT_KEY } from '../../../shared/lib/items/floor-loot-pool';
import type { GridPosition } from '../../../shared/types/grid';
import { DungeonStateManager } from './dungeon-state';
import { DungeonTurnStore } from './turn-system/dungeon-turn.store';
import { EntityGrid } from './turn-system/entity-grid';
import { createEntityStats } from './turn-system/entity-stats-factory';
import type { DungeonEntity, EntityAction } from './turn-system/entity-types';
import { TurnEngine } from './turn-system/turn-engine';

/**
 * Kecleon by the originals' rules (owner 2026-12-29), on the real engine,
 * store and floor state: a calm keeper cannot be attacked, only a theft turns
 * him, and a robbed floor sends Kecleon and stops Escape Orbs.
 *
 * One room, x and y 1 to 7, in rock. The carpet is (3..5, 3..5), the keeper
 * stands on its ring at (4, 6), and a ware worth 120 lies on (3, 3).
 */

const SIZE = 11;
const WARE: GridPosition = { x: 3, y: 3 };
const KEEPER: GridPosition = { x: 4, y: 6 };

function body(id: string, at: GridPosition, over: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats('Rattata', 20);
    stats.ability = '';
    stats.secondAbility = undefined;
    return {
        id, speciesName: 'Rattata', pokemonId: '0019', position: { ...at }, direction: 'down', stats,
        moves: ['Tackle', 'Swift'], isPlayer: false, isAlly: false, statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        lockInput: () => undefined, setConfusionRedirect: () => undefined, tickIdleWait: () => false,
        beginChainedAttack: () => undefined, destroy: () => undefined,
        ...over,
    } as unknown as DungeonEntity;
}

function shopFloor(opts: { bag?: string[]; leaderAt?: GridPosition; hostile?: boolean } = {}) {
    EventBus.removeAllListeners();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    for (const itemKey of opts.bag ?? []) store.addToInventory(itemKey, 1);

    const tiles = Array.from({ length: SIZE }, (_c, x) => Array.from({ length: SIZE }, (_r, y) => {
        const tile = new Tile();
        const open = x >= 1 && x <= 7 && y >= 1 && y <= 7;
        tile.terrain_flags.terrain_type = open ? TerrainType.TERRAIN_NORMAL : TerrainType.TERRAIN_WALL;
        tile.terrain_flags.f_in_kecleon_shop = x >= 3 && x <= 5 && y >= 3 && y <= 5;
        tile.room_index = open ? 0 : 0xff;
        return tile;
    }));
    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
    state.clearShopFloorItems();
    state.setShopItemAt(WARE.x, WARE.y, 'oran_berry', 1, 120);

    const leader = body('player', opts.leaderAt ?? { x: 4, y: 5 }, { isPlayer: true });
    const keeper = body(KECLEON_SHOPKEEPER_ID, KEEPER, { speciesName: 'Kecleon', isPassive: !opts.hostile });
    const grid = new EntityGrid();
    for (const entity of [leader, keeper]) grid.add(entity);
    const engine = new TurnEngine(store, grid, {
        getTileAt: (x: number, y: number) => {
            const tile = tiles[x]?.[y];
            return tile ? { type: tile.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL ? 2 : 0, roomIndex: tile.room_index } : null;
        },
    } as never, leader as never, state);
    engine.setEnemies([keeper]);
    if (opts.hostile) store.setShopHostile(true);
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();

    const thefts = vi.fn();
    EventBus.on(AppEvents.KECLEON_THEFT, thefts);
    const keys = () => store.messages().map(message => message.key);
    return {
        store, state, tiles, leader, keeper, engine, thefts, keys,
        /** Plays `actions`, then stops. */
        async play(...actions: EntityAction[]): Promise<void> {
            leader.waitForAction = () => {
                const next = actions.shift();
                if (next) return Promise.resolve(next);
                engine.stop();
                return Promise.resolve({ type: 'wait' });
            };
            await engine.run();
        },
        step(direction: EntityAction['direction'], to: GridPosition): EntityAction {
            return { type: 'move', direction, targetPosition: { ...to } };
        },
    };
}

afterEach(() => {
    vi.restoreAllMocks();
    EventBus.removeAllListeners();
});

describe('a calm Kecleon cannot be attacked', () => {
    it.each([
        ['the regular attack', { type: 'attack', direction: 'down' }],
        ['a move', { type: 'attack', moveName: 'Tackle', direction: 'down' }],
        ['a room move with nobody else in the room', { type: 'attack', moveName: 'Swift', direction: 'down' }],
        ['a throw', { type: 'throwItem', itemKey: 'gravelerock', direction: 'down' }],
    ] as [string, EntityAction][])('%s says one line and spends nothing', async (_what, action) => {
        const f = shopFloor({ bag: ['gravelerock'] });
        const hp = f.keeper.stats.hp;
        const committed = vi.fn();
        f.engine.onPlayerActionCommitted = committed;
        const turn = f.store.turnNumber();
        await f.play(action);
        expect(f.keys().filter(key => key === 'dungeon.log.shop.untouchable')).toHaveLength(1);
        expect(f.keeper.stats.hp).toBe(hp);
        expect(f.keeper.isPassive).toBe(true);
        expect(f.store.shopHostile()).toBe(false);
        expect(f.thefts).not.toHaveBeenCalled();
        // The turn is not lost: nothing was committed, and the bag is as it was.
        expect(committed).not.toHaveBeenCalledWith(expect.objectContaining({ type: action.type }));
        expect(f.store.inventory().find(slot => slot.itemKey === 'gravelerock')?.count).toBe(1);
        expect(f.store.turnNumber() - turn).toBeLessThanOrEqual(1); // the stopping wait's
    });

    it('a hostile one is hit as any foe is', async () => {
        const f = shopFloor({ hostile: true });
        f.keeper.waitForAction = () => Promise.resolve({ type: 'wait' });
        await f.play({ type: 'attack', direction: 'down' });
        expect(f.keys()).not.toContain('dungeon.log.shop.untouchable');
    });
});

describe('what is and is not a theft', () => {
    it('an Escape Orb with a held ware: he takes it back, and it is no theft', async () => {
        const f = shopFloor({ bag: ['escape_orb'], leaderAt: { x: 3, y: 4 } });
        await f.play(f.step('up', WARE), { type: 'useItem', itemKey: 'escape_orb' });
        expect(f.store.endReason()).toBe('escape');
        expect(f.keys()).toContain('dungeon.log.shop.reclaimed');
        expect(f.keys()).not.toContain('dungeon.log.shop.thief');
        expect(f.store.unpaidItems()).toEqual([]);
        expect(f.store.shopTheftValue()).toBe(0);
        expect(f.store.inventory().some(slot => slot.itemKey === 'oran_berry' && slot.count > 0)).toBe(false);
        expect(f.state.getTileStateAt(WARE.x, WARE.y)?.hasItem).toMatchObject({ itemKey: 'oran_berry', shopPrice: 120 });
    });

    it('a ware already used cannot go back, so it is still stolen', async () => {
        const f = shopFloor({ bag: ['escape_orb'], leaderAt: { x: 3, y: 4 } });
        await f.play(
            f.step('up', WARE),
            { type: 'useItem', itemKey: 'oran_berry' },
            { type: 'useItem', itemKey: 'escape_orb' },
        );
        expect(f.store.shopTheftValue()).toBe(120);
    });

    it('out through a wall broken beside the shop: theft, with no sheet', async () => {
        const f = shopFloor({ leaderAt: { x: 7, y: 4 } });
        f.store.addToInventory('oran_berry', 1);
        f.store.holdForPurchase({ itemKey: 'oran_berry', count: 1, price: 120, from: WARE });
        const sheet = vi.fn(() => Promise.resolve('put-back' as const));
        f.engine.onShopCheckoutPrompt = sheet;
        // Somebody broke the wall at (8, 4).
        f.tiles[8][4].terrain_flags.terrain_type = TerrainType.TERRAIN_NORMAL;
        expect(f.state.isShopWallAt(8, 4)).toBe(true);
        await f.play(f.step('right', { x: 8, y: 4 }));
        expect(sheet).not.toHaveBeenCalled();
        expect(f.thefts).toHaveBeenCalledExactlyOnceWith({ value: 120 });
        expect(f.store.shopHostile()).toBe(true);
    });

    it('the same walk with nothing owed is only a walk', async () => {
        const f = shopFloor({ leaderAt: { x: 7, y: 4 } });
        f.tiles[8][4].terrain_flags.terrain_type = TerrainType.TERRAIN_NORMAL;
        await f.play(f.step('right', { x: 8, y: 4 }));
        expect(f.thefts).not.toHaveBeenCalled();
        expect(f.store.shopHostile()).toBe(false);
    });

    it('only the walls of the shop’s own room count, and none without a shop', () => {
        const f = shopFloor();
        expect(f.state.isShopWallAt(0, 0)).toBe(true); // the room's corner
        expect(f.state.isShopWallAt(9, 4)).toBe(false); // rock behind the wall
        expect(f.state.isShopWallAt(7, 4)).toBe(false); // floor
        for (const column of f.tiles) for (const tile of column) tile.terrain_flags.f_in_kecleon_shop = false;
        f.state.processGenerationResult(f.tiles, NEUTRAL_LOOT_KEY);
        expect(f.state.isShopWallAt(8, 4)).toBe(false);
    });
});

describe('a robbed floor', () => {
    const waits = (count: number): EntityAction[] => Array.from({ length: count }, () => ({ type: 'wait' }));

    it('sends a Kecleon every few turns, and no ordinary Pokémon', async () => {
        const f = shopFloor({ hostile: true, leaderAt: { x: 1, y: 1 } });
        f.engine.setEnemies([]);
        const arrives = vi.fn(async () => {});
        f.engine.onKecleonPursuit = arrives;
        const turns = BALANCE.kecleonPursuit.intervalTurns * 4;
        await f.play(...waits(turns));
        expect(arrives.mock.calls.length).toBeGreaterThanOrEqual(4);
        expect(f.keys()).not.toContain('dungeon.log.floor.reinforcement');
    });

    it('stops at the cap, and never starts on a calm floor or a guest’s copy', async () => {
        const full = shopFloor({ hostile: true, leaderAt: { x: 1, y: 1 } });
        const hunters = Array.from({ length: BALANCE.kecleonPursuit.maxOnFloor }, (_, i) =>
            body(`kecleon-thief-hunter-${i}-1`, { x: 7, y: 7 }, { speciesName: 'Kecleon', isPassive: true }));
        full.engine.setEnemies(hunters);
        const calm = shopFloor({ leaderAt: { x: 1, y: 1 } });
        for (const f of [full, calm]) {
            const arrives = vi.fn(async () => {});
            f.engine.onKecleonPursuit = arrives;
            await f.play(...waits(7));
            expect(arrives).not.toHaveBeenCalled();
        }
    });

    it('stops the Escape Orb, and a floor resumed from a save keeps the rule', async () => {
        const f = shopFloor({ bag: ['escape_orb'] });
        f.store.resumeRunState(2, 80, f.store.inventory(), 10, 0, true);
        f.engine.setEnemies([]);
        await f.play({ type: 'useItem', itemKey: 'escape_orb' });
        expect(f.store.endReason()).toBeNull();
        expect(f.keys()).toContain('dungeon.log.shop.no-escape');
        expect(f.store.inventory().find(slot => slot.itemKey === 'escape_orb')?.count).toBe(1);
        // The next floor is a new one.
        f.store.resetForNewFloor();
        expect(f.store.shopHostile()).toBe(false);
    });

    it('leaves the stairs open', async () => {
        const f = shopFloor({ hostile: true, leaderAt: { x: 1, y: 1 } });
        f.engine.setEnemies([]);
        const advanced = vi.fn();
        EventBus.on(AppEvents.FLOOR_ADVANCED, advanced);
        f.tiles[2][1].spawn_or_visibility_flags.f_stairs = true;
        f.state.processGenerationResult(f.tiles, NEUTRAL_LOOT_KEY);
        await f.play(f.step('right', { x: 2, y: 1 }));
        expect(advanced).toHaveBeenCalledOnce();
    });
});
