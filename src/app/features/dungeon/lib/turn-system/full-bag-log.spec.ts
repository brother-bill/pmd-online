import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { DungeonStateManager } from '../dungeon-state';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { GridPosition } from '../../../../shared/types/grid';
import { AppEvents, EventBus } from '../../../../shared/events';
import type { EventMap } from '../../../../shared/events/event-types';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/**
 * "The bag is full" lines say HOW full (ticket #1580): the step-over line
 * (`dungeon.log.bag.full-stepped-over`, both of its exits) and the thrown
 * catch (`dungeon.log.item.catch-bag-full`) carry `used`/`max` — bag SLOTS
 * and the cap, the `capacity.bag` count the menus show. The rows in all
 * three packs print `{{used}}/{{max}}`, so a call site that forgot them
 * would put the raw placeholders in the log.
 */

const AT: GridPosition = { x: 3, y: 1 };
const USED = 15;
const CAP = 16;

function corridor(): DungeonStateManager {
    const tiles: Tile[][] = [];
    for (let x = 0; x < 8; x++) {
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

/** A leader standing on a full bag: every add is refused. */
function fullBag() {
    const state = corridor();
    const store = {
        floorNumber: () => 2,
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => [{ itemKey: 'stick', count: 3 }],
        inventorySlots: () => USED,
        bagCap: () => CAP,
        allyTactic: () => 'normal' as const,
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        terrainData: () => null,
        addToInventory: vi.fn(() => false),
        removeInventorySlot: vi.fn(() => ({ itemKey: 'stick', count: 3 })),
    };
    const player = {
        id: 'player',
        speciesName: 'Chikorita',
        pokemonId: '0152',
        position: { ...AT },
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
    // The step-over is reached through a whole turn; its resolution is the
    // subject here, so it is called directly.
    const stepOver = (itemKey: string, count = 1) =>
        (
            engine as unknown as {
                handleFullBag(key: string, pos: GridPosition, count: number): Promise<void>;
            }
        ).handleFullBag(itemKey, AT, count);
    return { engine, state, store, stepOver };
}

describe('a full bag says how full it is', () => {
    it('leaving the item behind: the step-over line carries used/max', async () => {
        const f = fullBag();
        f.engine.onFullBagPrompt = async () => null;
        await f.stepOver('oran_berry');
        expect(f.store.addMessage).toHaveBeenCalledTimes(1);
        const [key, params] = f.store.addMessage.mock.calls[0] as unknown as [
            string,
            Record<string, unknown>,
        ];
        expect(key).toBe('dungeon.log.bag.full-stepped-over');
        expect(params).toMatchObject({ used: USED, max: CAP });
        expect(typeof params['item']).toBe('string');
    });

    it('a swap the freed slot cannot hold: the same line, the same counter', async () => {
        const f = fullBag();
        f.engine.onFullBagPrompt = async () => 0;
        await f.stepOver('stick', 5);
        // The dropped stack went back; nothing was traded
        expect(f.store.addToInventory).toHaveBeenLastCalledWith('stick', 3, { returned: true });
        expect(f.store.addMessage).toHaveBeenCalledWith(
            'dungeon.log.bag.full-stepped-over',
            expect.objectContaining({ used: USED, max: CAP }),
        );
    });

    it('a thrown item caught into a full bag: the catch line carries used/max', () => {
        const f = fullBag();
        f.state.setItemAt(AT.x, AT.y, 'apple_red', 1);
        expect(f.engine.catchThrownItem(AT, 'apple_red')).toBe(false);
        expect(f.store.addMessage).toHaveBeenCalledWith(
            'dungeon.log.item.catch-bag-full',
            expect.objectContaining({ used: USED, max: CAP }),
        );
    });

    it('every pack prints the counter on both rows', async () => {
        const { readFileSync, existsSync } = await import('node:fs');
        const { join } = await import('node:path');
        for (const lang of ['en', 'es', 'ja']) {
            const path = [`public/i18n/${lang}.json`, `apps/pmd-online/public/i18n/${lang}.json`]
                .map(p => join(process.cwd(), p))
                .find(existsSync);
            const pack = JSON.parse(readFileSync(path!, 'utf-8')) as {
                dungeon: { log: Record<string, Record<string, string>> };
            };
            for (const row of [
                pack.dungeon.log['bag']['full-stepped-over'],
                pack.dungeon.log['item']['catch-bag-full'],
            ]) {
                expect(row, lang).toContain('{{used}}/{{max}}');
            }
        }
    });
});

/**
 * The swap's dropped stack came out of OUR bag, so its `ITEM_DROPPED`
 * carries `fromBag` (#6482, doc 39 §3.1): a co-op refund for a drop the
 * floor host never got pays back only a marked one.
 */
describe('a full-bag swap marks its drop as from the bag', () => {
    it('the stack laid down for the tile item says fromBag', async () => {
        const f = fullBag();
        f.store.addToInventory.mockReturnValue(true);
        f.state.setItemAt(AT.x, AT.y, 'oran_berry', 1);
        f.engine.onFullBagPrompt = async () => 0;
        const drops: EventMap[typeof AppEvents.ITEM_DROPPED][] = [];
        const onDrop = (d: EventMap[typeof AppEvents.ITEM_DROPPED]) => void drops.push(d);
        EventBus.on(AppEvents.ITEM_DROPPED, onDrop);
        try {
            await f.stepOver('oran_berry');
        } finally {
            EventBus.off(AppEvents.ITEM_DROPPED, onDrop);
        }
        expect(drops).toEqual([{ ...AT, itemKey: 'stick', count: 3, fromBag: true }]);
    });
});
