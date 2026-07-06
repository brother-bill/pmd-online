import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter; stub the package for jsdom.
vi.mock('phaser', () => ({
    Events: {
        EventEmitter: class {
            emit(): boolean {
                return true;
            }
            on(): this {
                return this;
            }
            off(): this {
                return this;
            }
        },
    },
}));

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';

/**
 * Faint-cascade → collapse state machine (doc 03 §4, doc 11 §2 test target):
 * leader down → living ally takes the lead; nobody left → Reviver Seed
 * intercept; no seed either → team collapse (endReason 'defeat', engine
 * stopped).
 */

function makeStore(inventoryItems: { itemKey: string; count: number }[] = []) {
    const messages: string[] = [];
    const store = {
        inventoryItems,
        messages,
        inventory: () => store.inventoryItems,
        removeFromInventory: vi.fn((itemKey: string, count = 1) => {
            store.inventoryItems = store.inventoryItems
                .map(i => (i.itemKey === itemKey ? { ...i, count: i.count - count } : i))
                .filter(i => i.count > 0);
        }),
        addMessage: (msg: string) => void messages.push(msg),
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        syncEntities: vi.fn(),
    };
    return store;
}

function makeAlly(id: string, hp: number): DungeonEntity {
    const stats = createEntityStats('Rattata', 8);
    stats.hp = hp;
    return {
        id,
        speciesName: 'Rattata',
        pokemonId: '0019',
        position: { x: 2, y: 1 },
        direction: 'down',
        stats,
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: true,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

function makeEngine(opts: { allies?: DungeonEntity[]; inventory?: { itemKey: string; count: number }[] }) {
    const store = makeStore(opts.inventory ?? []);
    const grid = new EntityGrid();
    const playerStats = createEntityStats('Pikachu', 10);
    playerStats.hp = 0; // the leader just went down
    const playerAdapter = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: playerStats,
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
        lockInput: vi.fn(),
    };
    for (const ally of opts.allies ?? []) grid.add(ally);

    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => null } as never,
        playerAdapter as never,
        {} as never,
    );
    return { engine, store, playerAdapter, grid };
}

describe('faint cascade → collapse state machine (doc 03 §4)', () => {
    it('collapses the team when the leader faints with no allies and no seed', async () => {
        const { engine, store, playerAdapter } = makeEngine({});
        (engine as never as { running: boolean }).running = true;

        const survived = await (
            engine as never as { handlePlayerDown(): Promise<boolean> }
        ).handlePlayerDown();

        expect(survived).toBe(false);
        expect(store.setEndReason).toHaveBeenCalledWith('defeat');
        expect(store.endDungeon).toHaveBeenCalled();
        expect((engine as never as { running: boolean }).running).toBe(false);
        expect(playerAdapter.stats.hp).toBe(0);
        expect(store.messages.join('\n')).toContain('team collapsed');
    });

    it('passes the lead to a living ally instead of collapsing', async () => {
        const ally = makeAlly('ally-1', 12);
        const { engine, store, playerAdapter } = makeEngine({ allies: [ally] });

        const survived = await (
            engine as never as { handlePlayerDown(): Promise<boolean> }
        ).handlePlayerDown();

        expect(survived).toBe(true);
        expect(store.setEndReason).not.toHaveBeenCalled();
        // The adapter now runs the successor's body
        expect(playerAdapter.stats.hp).toBe(12);
        expect(playerAdapter.moves).toEqual(ally.moves);
        expect(store.messages.join('\n')).toContain('took the lead');
    });

    it('skips fainted allies in the cascade', async () => {
        const downed = makeAlly('ally-down', 0);
        const { engine, store } = makeEngine({ allies: [downed] });
        (engine as never as { running: boolean }).running = true;

        const survived = await (
            engine as never as { handlePlayerDown(): Promise<boolean> }
        ).handlePlayerDown();

        expect(survived).toBe(false);
        expect(store.setEndReason).toHaveBeenCalledWith('defeat');
    });

    it('lets a Reviver Seed intercept before any cascade or collapse', async () => {
        const { engine, store, playerAdapter } = makeEngine({
            inventory: [{ itemKey: 'reviver_seed', count: 1 }],
        });

        const survived = await (
            engine as never as { handlePlayerDown(): Promise<boolean> }
        ).handlePlayerDown();

        expect(survived).toBe(true);
        expect(store.removeFromInventory).toHaveBeenCalledWith('reviver_seed');
        expect(playerAdapter.stats.hp).toBe(playerAdapter.stats.maxHp);
        expect(store.setEndReason).not.toHaveBeenCalled();
        expect(store.messages.join('\n')).toContain('Reviver Seed activated');
    });
});
