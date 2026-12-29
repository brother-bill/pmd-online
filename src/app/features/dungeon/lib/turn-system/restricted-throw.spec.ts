import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { AppEvents, EventBus, type EventMap } from '../../../../shared/events';
import { TerrainType, Tile } from '../../../../shared/lib/floor-generator';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';
import type { GridPosition } from '../../../../shared/types/grid';
import { DungeonStateManager } from '../dungeon-state';
import { DungeonTurnStore } from './dungeon-turn.store';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction } from './entity-types';
import { TurnEngine } from './turn-engine';

/**
 * A restricted account's throws (doc 100 §4.4), on the real engine, store and
 * floor: one that would hand a teammate player an item is refused before the
 * item or the turn is spent. A throw at anything else is as it was, and so is
 * a Reviver Seed for a fallen teammate.
 *
 * One room, x and y 1 to 7. The leader at (2, 4) faces right.
 */
const SIZE = 10;
const MATE: GridPosition = { x: 4, y: 4 };

function body(id: string, at: GridPosition, over: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats('Rattata', 20);
    stats.ability = '';
    stats.secondAbility = undefined;
    return {
        id, speciesName: 'Rattata', pokemonId: '0019', position: { ...at }, direction: 'right', stats,
        moves: ['Tackle'], isPlayer: false, isAlly: false, statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        lockInput: () => undefined, setConfusionRedirect: () => undefined, tickIdleWait: () => false,
        beginChainedAttack: () => undefined, destroy: () => undefined,
        ...over,
    } as unknown as DungeonEntity;
}

function floor(bag: string, target: DungeonEntity | null, closed = true) {
    EventBus.removeAllListeners();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.addToInventory(bag, 1);
    const tiles = Array.from({ length: SIZE }, (_c, x) => Array.from({ length: SIZE }, (_r, y) => {
        const tile = new Tile();
        const open = x >= 1 && x <= 7 && y >= 1 && y <= 7;
        tile.terrain_flags.terrain_type = open ? TerrainType.TERRAIN_NORMAL : TerrainType.TERRAIN_WALL;
        tile.room_index = open ? 0 : 0xff;
        return tile;
    }));
    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
    const leader = body('player', { x: 2, y: 4 }, { isPlayer: true });
    const grid = new EntityGrid();
    for (const entity of target ? [leader, target] : [leader]) grid.add(entity);
    const engine = new TurnEngine(store, grid, {
        getTileAt: (x: number, y: number) => {
            const tile = tiles[x]?.[y];
            return tile ? { type: tile.terrain_flags.terrain_type === TerrainType.TERRAIN_NORMAL ? 2 : 0, roomIndex: tile.room_index } : null;
        },
    } as never, leader as never, state);
    engine.goodsClosed = () => closed;
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
    const drops: EventMap[typeof AppEvents.ITEM_DROPPED][] = [];
    const hits: EventMap[typeof AppEvents.PEER_ITEM_HIT][] = [];
    const revives: EventMap[typeof AppEvents.PEER_REVIVE_REQUEST][] = [];
    EventBus.on(AppEvents.ITEM_DROPPED, drop => void drops.push(drop));
    EventBus.on(AppEvents.PEER_ITEM_HIT, hit => void hits.push(hit));
    EventBus.on(AppEvents.PEER_REVIVE_REQUEST, revive => void revives.push(revive));
    const committed: string[] = [];
    engine.onPlayerActionCommitted = action => void committed.push(action.type);
    return {
        store, leader, engine, drops, hits, revives, committed,
        keys: () => store.messages().map(message => message.key),
        held: () => store.inventory().find(slot => slot.itemKey === bag)?.count ?? 0,
        async throwIt(over: Partial<EntityAction> = {}): Promise<void> {
            const actions: EntityAction[] = [{ type: 'throwItem', itemKey: bag, ...over }];
            leader.waitForAction = () => {
                const next = actions.shift();
                if (next) return Promise.resolve(next);
                engine.stop();
                return Promise.resolve({ type: 'wait' });
            };
            await engine.run();
        },
    };
}

const mate = () => body('peer-bbb', MATE, { isRemotePeer: true });

afterEach(() => {
    vi.restoreAllMocks();
    EventBus.removeAllListeners();
});

describe('a throw at a teammate player while the account is restricted', () => {
    it.each([
        ['an Apple, which they would catch', 'apple_red'],
        ['an Oran Berry, which would heal them', 'oran_berry'],
    ])('%s is refused: one line, the item kept, no turn spent', async (_what, itemKey) => {
        const f = floor(itemKey, mate());
        await f.throwIt();
        expect(f.keys().filter(key => key === 'dungeon.log.mp.restricted-throw')).toHaveLength(1);
        expect(f.held()).toBe(1);
        expect(f.drops).toEqual([]);
        expect(f.hits).toEqual([]);
        expect(f.committed).not.toContain('throwItem');
    });

    it('asks about the way the throw is aimed, and leaves the leader facing as it was', async () => {
        const f = floor('apple_red', mate());
        f.leader.direction = 'up';
        await f.throwIt({ direction: 'right' });
        expect(f.keys()).toContain('dungeon.log.mp.restricted-throw');
        expect(f.leader.direction).toBe('up');
    });

    it('goes through once the restriction is over', async () => {
        const f = floor('apple_red', mate(), false);
        await f.throwIt();
        expect(f.keys()).not.toContain('dungeon.log.mp.restricted-throw');
        expect(f.held()).toBe(0);
        expect(f.drops[0]).toMatchObject({ catcherEntityId: 'peer-bbb' });
    });
});

describe('what a restricted account still throws', () => {
    it('an item with nobody in the way', async () => {
        const f = floor('apple_red', null);
        await f.throwIt();
        expect(f.held()).toBe(0);
        expect(f.drops).toHaveLength(1);
        expect(f.drops[0].catcherEntityId).toBeUndefined();
    });

    it('an item at its own partner, who shares the bag', async () => {
        const f = floor('apple_red', body('ally-1', MATE, { isAlly: true }));
        await f.throwIt();
        expect(f.keys()).toContain('dungeon.log.item.throw-caught');
        expect(f.held()).toBe(1);
    });

    it('a Reviver Seed at a fallen teammate: a rescue, not a gift', async () => {
        const f = floor('reviver_seed', null);
        f.store.setDownedTeammates([{ peerId: 'bbb', name: 'Bob', ...MATE }] as never);
        await f.throwIt();
        expect(f.keys()).not.toContain('dungeon.log.mp.restricted-throw');
        expect(f.revives).toEqual([{ peerId: 'bbb', itemKey: 'reviver_seed', thrown: true }]);
    });

    it('a confused throw: it passes the teammate by, and lands as nobody’s catch', async () => {
        const f = floor('apple_red', mate());
        f.leader.statuses = [{ type: 'confusion', turnsLeft: 5 }] as never;
        // Confusion happens to send it at the teammate.
        vi.spyOn(f.engine, 'confusedThrowDirection').mockReturnValue('right');
        await f.throwIt();
        expect(f.keys()).not.toContain('dungeon.log.item.throw-passed');
        expect(f.hits).toEqual([]);
        expect(f.drops).toHaveLength(1);
        expect(f.drops[0].catcherEntityId).toBeUndefined();
    });
});
