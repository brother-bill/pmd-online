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
import { BALANCE } from '../../../config/balance.config';

/**
 * Natural walking regen (doc 01, classic PMD): 1 HP every
 * naturalRegenEveryTurns turns for the player and allies, paused by an
 * empty belly, poison/burn, damaging weather, and attack turns.
 */

function makeEngine(
    opts: { belly?: number; weather?: string | null; allyTactic?: 'normal' | 'retreat' } = {},
) {
    const store = {
        belly: () => opts.belly ?? 100,
        currentWeather: () => opts.weather ?? null,
        inventory: () => [],
        allyTactic: () => opts.allyTactic ?? 'normal',
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
    };
    const grid = new EntityGrid();
    const playerStats = createEntityStats('Pikachu', 10);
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
        statuses: [] as { type: string; turnsLeft: number }[],
    };
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => null } as never,
        playerAdapter as never,
        {} as never,
    );
    const tick = () =>
        (engine as never as { applyNaturalRegen(): void }).applyNaturalRegen();
    return { engine, playerAdapter, grid, tick };
}

function makeAlly(id = 'ally-1') {
    return {
        id,
        speciesName: 'Bulbasaur',
        pokemonId: '0001',
        position: { x: 2, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats('Bulbasaur', 10),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: true,
        statuses: [] as { type: string; turnsLeft: number }[],
    };
}

describe('natural walking regen (classic 1 HP / 4 turns)', () => {
    it('heals 1 HP after naturalRegenEveryTurns clean turns, then restarts', () => {
        const { playerAdapter, tick } = makeEngine();
        playerAdapter.stats.hp = playerAdapter.stats.maxHp - 3;
        const start = playerAdapter.stats.hp;
        for (let i = 0; i < BALANCE.naturalRegenEveryTurns - 1; i++) tick();
        expect(playerAdapter.stats.hp).toBe(start); // still charging
        tick();
        expect(playerAdapter.stats.hp).toBe(start + 1);
        for (let i = 0; i < BALANCE.naturalRegenEveryTurns; i++) tick();
        expect(playerAdapter.stats.hp).toBe(start + 2);
    });

    it('never overheals past max HP and idles at full', () => {
        const { playerAdapter, tick } = makeEngine();
        playerAdapter.stats.hp = playerAdapter.stats.maxHp;
        for (let i = 0; i < BALANCE.naturalRegenEveryTurns * 2; i++) tick();
        expect(playerAdapter.stats.hp).toBe(playerAdapter.stats.maxHp);
    });

    it('pauses on an empty belly', () => {
        const { playerAdapter, tick } = makeEngine({ belly: 0 });
        playerAdapter.stats.hp = 5;
        for (let i = 0; i < BALANCE.naturalRegenEveryTurns * 2; i++) tick();
        expect(playerAdapter.stats.hp).toBe(5);
    });

    it('pauses while poisoned', () => {
        const { playerAdapter, tick } = makeEngine();
        playerAdapter.stats.hp = 5;
        playerAdapter.statuses = [{ type: 'poison', turnsLeft: -1 }];
        for (let i = 0; i < BALANCE.naturalRegenEveryTurns * 2; i++) tick();
        expect(playerAdapter.stats.hp).toBe(5);
    });

    it('pauses in damaging weather unless type-immune', () => {
        const { playerAdapter, tick } = makeEngine({ weather: 'sandstorm' });
        playerAdapter.stats.hp = 5;
        for (let i = 0; i < BALANCE.naturalRegenEveryTurns * 2; i++) tick();
        expect(playerAdapter.stats.hp).toBe(5); // Pikachu isn't immune

        playerAdapter.stats.types = ['Rock'];
        for (let i = 0; i < BALANCE.naturalRegenEveryTurns; i++) tick();
        expect(playerAdapter.stats.hp).toBe(6); // Rock shrugs off sandstorm
    });

    it('allies heal on the same schedule as the player', () => {
        const { grid, tick } = makeEngine();
        const ally = makeAlly();
        grid.add(ally as never);
        ally.stats.hp = 5;
        for (let i = 0; i < BALANCE.naturalRegenEveryTurns - 1; i++) tick();
        expect(ally.stats.hp).toBe(5); // still charging
        tick();
        expect(ally.stats.hp).toBe(6);
    });

    it('a player attack pauses only the player, not the allies', () => {
        const { engine, playerAdapter, grid, tick } = makeEngine();
        const ally = makeAlly();
        grid.add(ally as never);
        playerAdapter.stats.hp = 5;
        ally.stats.hp = 5;
        const priv = engine as never as { playerAttackedThisTurn: boolean };
        priv.playerAttackedThisTurn = true;
        for (let i = 0; i < BALANCE.naturalRegenEveryTurns; i++) tick();
        expect(playerAdapter.stats.hp).toBe(5); // paused every turn
        expect(ally.stats.hp).toBe(6); // ally unaffected
    });

    it('attack turns pause the counter without resetting it', () => {
        const { engine, playerAdapter, tick } = makeEngine();
        playerAdapter.stats.hp = 5;
        const priv = engine as never as { playerAttackedThisTurn: boolean };
        for (let i = 0; i < BALANCE.naturalRegenEveryTurns - 1; i++) tick();
        priv.playerAttackedThisTurn = true;
        tick(); // paused — would have healed this turn
        expect(playerAdapter.stats.hp).toBe(5);
        priv.playerAttackedThisTurn = false;
        tick(); // counter kept its progress: heals now
        expect(playerAdapter.stats.hp).toBe(6);
    });
});

describe('engine-as-context contract (ally tactic)', () => {
    it('the ENGINE exposes getAllyTactic — the ally phase passes the engine itself as context', () => {
        // Regression (2026-07-22): getAllyTactic lived only on the
        // withClaimedPositions wrapper, so the ally phase's optional-chained
        // call read undefined and the 'fall back' tactic never fired.
        const { engine } = makeEngine({ allyTactic: 'retreat' });
        const context = engine as unknown as { getAllyTactic?: () => string };
        expect(context.getAllyTactic?.()).toBe('retreat');
    });
});
