import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { pushLog } from '../../../../../testing/log-text';
import type { EntityAction } from './entity-types';

/**
 * `TurnEngine.loopDiagnostics` (e2e tutorial-skip, 2026-10-17). The leader's
 * prompt stopped coming back mid-fight on the tutorial floor, with no dialog
 * open and nothing in the store to say why. The loop now records the stage
 * it last passed and every unbounded await it is inside, so a round that
 * never ends names what it is waiting on. The real run loop drives this;
 * only input, animation and rendering are fake.
 */
function fixture() {
    let phase = 'idle';
    let turns = 0;
    const store = {
        dungeonActive: () => turns < 1,
        turnNumber: () => turns,
        advanceTurn: () => {
            turns++;
        },
        belly: () => 100,
        depleteBelly: vi.fn(),
        currentWeather: () => null,
        tickWeather: vi.fn(() => null),
        inventory: () => [],
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: (next: string) => {
            phase = next;
        },
        phase: () => phase,
        addMessage: pushLog([]),
    };
    let promptOpen = false;
    const leader = {
        id: 'player',
        speciesName: 'Charmander',
        pokemonId: '0004',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats('Charmander', 5),
        moves: ['Scratch'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
        setConfusionRedirect: vi.fn(),
        get promptOpen() {
            return promptOpen;
        },
        acceptsActions: true,
        waitForAction: () => {
            promptOpen = true;
            return Promise.resolve<EntityAction>({ type: 'wait' }).finally(() => {
                promptOpen = false;
            });
        },
        executeAction: () => Promise.resolve(),
        tickIdleWait: () => false,
        lockInput: vi.fn(),
    };
    /** The partner's turn: its decision never comes back. */
    const partner = {
        id: 'ally-pikachu',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 2, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 5),
        moves: ['Thunder Shock'],
        isPlayer: false,
        isAlly: true,
        statuses: [],
        waitForAction: () => new Promise<EntityAction>(() => undefined),
        executeAction: () => Promise.resolve(),
    };
    const grid = new EntityGrid();
    grid.add(partner as never);
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => null } as never,
        leader as never,
        {
            getStairLocations: () => [],
            getItemLocations: () => [],
            getTrapLocations: () => [],
            getBuriedItemLocations: () => [],
        } as never,
    );
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
    return { engine };
}

describe('TurnEngine.loopDiagnostics', () => {
    it('names the await a round is stuck in, and that no prompt is open', async () => {
        const { engine } = fixture();

        void engine.run();
        await vi.waitFor(() =>
            expect(engine.loopDiagnostics().awaiting.map(entry => entry.label)).toContain('ally-turn:ally-pikachu'),
        );

        const report = engine.loopDiagnostics();
        expect(report).toMatchObject({
            running: true,
            phase: 'enemy',
            promptOpen: false,
            stage: { label: 'enemy-phase' },
            allies: [{ id: 'ally-pikachu', species: 'Pikachu' }],
            leader: { id: 'player', species: 'Charmander' },
        });
        expect(report.awaiting.every(entry => entry.ms >= 0)).toBe(true);
        engine.halt();
    });

    it('tracks an await without delaying it: a finished one leaves the list', async () => {
        const { engine } = fixture();
        const tracked = (engine as unknown as {
            tracked<T>(label: string, work: Promise<T>): Promise<T>;
        }).tracked.bind(engine);
        let settle!: () => void;
        const work = new Promise<void>(resolve => (settle = resolve));

        // The same promise back: the awaiting code takes no extra microtask.
        expect(tracked('faint:wild-1', work)).toBe(work);
        expect(engine.loopDiagnostics().awaiting.map(entry => entry.label)).toEqual(['faint:wild-1']);
        settle();
        await work;
        await Promise.resolve();
        expect(engine.loopDiagnostics().awaiting).toEqual([]);

        // A rejected await leaves too, and the rejection still reaches its caller.
        const failing = Promise.reject(new Error('tween torn down'));
        await expect(tracked('damage-flash', failing)).rejects.toThrow('tween torn down');
        await Promise.resolve();
        expect(engine.loopDiagnostics().awaiting).toEqual([]);
    });
});
