import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';

/**
 * Leader-down state machine (doc 03 §4, doc 11 §2 test target), revised
 * 2026-07-28: Reviver Seed intercept → otherwise the run ENDS (endReason
 * 'defeat', engine stopped). Living allies no longer inherit the lead — the
 * leader falling IS the run, per the classic PMD rule.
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
        addMessage: pushLog(messages),
        // A seed revive refills the Belly (EoS), so the intercept reads these.
        maxBelly: () => 100,
        restoreBelly: vi.fn(),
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

describe('leader down → collapse state machine (doc 03 §4)', () => {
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
        expect(store.messages.join('\n')).toContain('sent back');
    });

    it('ends the run even with a healthy ally standing — no lead cascade', async () => {
        const ally = makeAlly('ally-1', 12);
        const { engine, store, playerAdapter } = makeEngine({ allies: [ally] });
        (engine as never as { running: boolean }).running = true;

        const survived = await (
            engine as never as { handlePlayerDown(): Promise<boolean> }
        ).handlePlayerDown();

        expect(survived).toBe(false);
        expect(store.setEndReason).toHaveBeenCalledWith('defeat');
        // The player keeps their own body — no promotion, no stat/move swap
        expect(playerAdapter.stats.hp).toBe(0);
        expect(playerAdapter.moves).toEqual(['Tackle']);
        expect(store.messages.join('\n')).not.toContain('took the lead');
    });

    it('collapses with a fainted ally on the field too', async () => {
        const downed = makeAlly('ally-down', 0);
        const { engine, store } = makeEngine({ allies: [downed] });
        (engine as never as { running: boolean }).running = true;

        const survived = await (
            engine as never as { handlePlayerDown(): Promise<boolean> }
        ).handlePlayerDown();

        expect(survived).toBe(false);
        expect(store.setEndReason).toHaveBeenCalledWith('defeat');
    });

    it('lets a Reviver Seed intercept before the collapse', async () => {
        const { engine, store, playerAdapter } = makeEngine({
            inventory: [{ itemKey: 'reviver_seed', count: 1 }],
        });

        const survived = await (
            engine as never as { handlePlayerDown(): Promise<boolean> }
        ).handlePlayerDown();

        expect(survived).toBe(true);
        expect(store.removeFromInventory).toHaveBeenCalledWith('reviver_seed', 1, { used: true });
        expect(playerAdapter.stats.hp).toBe(playerAdapter.stats.maxHp);
        expect(store.setEndReason).not.toHaveBeenCalled();
        expect(store.messages.join('\n')).toContain('Reviver Seed activated');
    });

    it('finds a Reviver Seed after a long bag and consumes exactly one before collapse', async () => {
        const inventory = [
            ...Array.from({ length: 7 }, (_, i) => ({ itemKey: `filler-${i}`, count: 1 })),
            { itemKey: 'reviver_seed', count: 2 },
        ];
        const { engine, store, playerAdapter } = makeEngine({ inventory });

        const survived = await (
            engine as never as { handlePlayerDown(): Promise<boolean> }
        ).handlePlayerDown();

        expect(survived).toBe(true);
        expect(store.removeFromInventory).toHaveBeenCalledExactlyOnceWith('reviver_seed', 1, { used: true });
        expect(store.inventoryItems).toEqual([
            ...Array.from({ length: 7 }, (_, i) => ({ itemKey: `filler-${i}`, count: 1 })),
            { itemKey: 'reviver_seed', count: 1 },
        ]);
        expect(playerAdapter.stats.hp).toBe(playerAdapter.stats.maxHp);
        expect(store.setEndReason).not.toHaveBeenCalled();
    });
});
