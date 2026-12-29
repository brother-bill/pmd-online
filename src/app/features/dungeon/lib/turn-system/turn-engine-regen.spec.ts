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
import { EXPEDITION_REGEN } from './natural-regen';
import { BALANCE } from '../../../../shared/config/balance.config';
import { DEFAULT_ALLY_TACTIC } from './ally-tactics';
import type { AllyTactic } from './ally-tactics';

/**
 * Natural walking regen (doc 01) at the flat rate, the engine's default and
 * the Pit's: 1 HP every naturalRegenEveryTurns turns for the player and
 * allies (`natural-regen.spec.ts` has the share of max HP), paused by an
 * empty belly, poison/burn and attack turns. Damaging weather does NOT pause
 * it (#5509): its chip runs beside regen, `weather-regen-balance.spec.ts`.
 */

function makeEngine(
    opts: { belly?: number; weather?: string | null; allyTactic?: AllyTactic } = {},
) {
    const store = {
        belly: () => opts.belly ?? 100,
        currentWeather: () => opts.weather ?? null,
        inventory: () => [],
        allyTacticFor: () => opts.allyTactic ?? DEFAULT_ALLY_TACTIC,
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

describe('natural walking regen, the flat rate', () => {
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

    it('keeps healing in damaging weather (EoS: the weather never pauses regen)', () => {
        const { playerAdapter, tick } = makeEngine({ weather: 'sandstorm' });
        playerAdapter.stats.hp = 5;
        for (let i = 0; i < BALANCE.naturalRegenEveryTurns; i++) tick();
        expect(playerAdapter.stats.hp).toBe(6); // Pikachu isn't immune, and heals anyway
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

describe('natural walking regen, a share of max HP (owner 2026-12-29)', () => {
    /** Turns from 1 HP to full. */
    function turnsToFull(maxHp: number, arrange?: (made: ReturnType<typeof makeEngine>) => void): number {
        const made = makeEngine();
        made.engine.setNaturalRegenRule(EXPEDITION_REGEN);
        Object.assign(made.playerAdapter.stats, { maxHp, hp: 1 });
        arrange?.(made);
        for (let turn = 1; turn <= 5000; turn++) {
            made.tick();
            if (made.playerAdapter.stats.hp >= maxHp) return turn;
        }
        return Infinity;
    }

    it('a strong body is full in about 200 turns, a weak one no later than before', () => {
        expect(turnsToFull(281)).toBe(200);
        expect(turnsToFull(145)).toBe(199);
        // Under 34 max HP the flat rate is the faster
        expect(turnsToFull(23)).toBe(22 * BALANCE.naturalRegenEveryTurns);
    });

    it('Quick Healer still doubles it, weak or strong', () => {
        const quick = (made: ReturnType<typeof makeEngine>) => {
            made.playerAdapter.stats.iqSkills = ['Quick Healer'];
        };
        expect(turnsToFull(281, quick)).toBe(100);
        expect(turnsToFull(23, quick)).toBe(11 * BALANCE.naturalRegenEveryTurns);
    });

    it('a pause keeps the part of an HP already healed', () => {
        const { engine, playerAdapter, tick } = makeEngine();
        engine.setNaturalRegenRule(EXPEDITION_REGEN);
        Object.assign(playerAdapter.stats, { maxHp: 100, hp: 50 });
        const priv = engine as never as { playerAttackedThisTurn: boolean };
        tick();
        priv.playerAttackedThisTurn = true;
        for (let i = 0; i < 10; i++) tick();
        expect(playerAdapter.stats.hp).toBe(50);
        priv.playerAttackedThisTurn = false;
        tick();
        expect(playerAdapter.stats.hp).toBe(51);
    });
});

describe('engine-as-context contract (ally tactic)', () => {
    it('the ENGINE exposes getAllyTactic — the ally phase passes the engine itself as context', () => {
        // Regression (2026-07-22): getAllyTactic lived only on the
        // withClaimedPositions wrapper, so the ally phase's optional-chained
        // call read undefined and the 'fall back' tactic never fired.
        // Tactics are PER-ALLY since doc 30 §1.5, so it takes an entity id —
        // the contract this locks is unchanged: the ENGINE answers it.
        const { engine } = makeEngine({ allyTactic: 'get-away' });
        const context = engine as unknown as {
            getAllyTactic?: (entityId: string) => string;
        };
        expect(context.getAllyTactic?.('ally-1')).toBe('get-away');
    });
});

/**
 * Reinforcement cadence ("Something is stirring...").
 *
 * The bug this guards: the spawn check used the run-wide `turnNumber`, which
 * never resets between floors — so arriving on a new floor at turn 34 fired a
 * reinforcement two steps later. PMD gives each floor its own timer.
 */
describe('reinforcement cadence is per floor, not per run', () => {
    function spawnerEngine() {
        const { engine } = makeEngine();
        const loads: string[] = [];
        const loader = {
            loadPokemon: (_s: unknown, id: string) => {
                loads.push(id);
                return Promise.resolve(null);
            },
        };
        const pool = [
            { id: '0010', name: 'Caterpie' },
            { id: '0019', name: 'Rattata' },
        ];
        const setCtx = () =>
            (
                engine as never as {
                    setSpawnerContext(
                        s: unknown,
                        t: unknown,
                        l: unknown,
                        p: unknown,
                        o?: unknown,
                    ): void;
                }
            ).setSpawnerContext({} as never, [] as never, loader as never, pool as never);
        const floorTurns = () =>
            (engine as never as { turnsOnFloor: number }).turnsOnFloor;
        return { engine, setCtx, floorTurns, loads };
    }

    it('restarts the floor clock whenever a floor is built', () => {
        const { engine, setCtx, floorTurns } = spawnerEngine();
        setCtx();
        (engine as never as { turnsOnFloor: number }).turnsOnFloor = 34;
        expect(floorTurns()).toBe(34);

        // Entering the next floor re-arms the spawner context...
        setCtx();
        // ...which must put the reinforcement clock back to zero, or the new
        // floor inherits the previous floor's countdown.
        expect(floorTurns()).toBe(0);
    });

    it('prewarms the floor spawn pool so a reinforcement is a cache hit', () => {
        // The stall players saw WAS this load: it used to happen inside the
        // world phase, on the first appearance of a species.
        const { setCtx, loads } = spawnerEngine();
        setCtx();
        // The Substitute first: what a spawn wears when its own art is late.
        expect(loads).toEqual(['0000', '0010', '0019']);
    });

    it('survives a prewarm failure — it is an optimisation, not a gate', () => {
        const { engine } = makeEngine();
        const loader = { loadPokemon: () => Promise.reject(new Error('CDN down')) };
        expect(() =>
            (
                engine as never as {
                    setSpawnerContext(s: unknown, t: unknown, l: unknown, p: unknown): void;
                }
            ).setSpawnerContext({} as never, [] as never, loader as never, [
                { id: '0010', name: 'Caterpie' },
            ] as never),
        ).not.toThrow();
    });
});
