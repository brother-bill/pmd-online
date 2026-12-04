import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity } from './entity-types';

/**
 * The trap spring's timing hook (`TurnEngine.onTrapSpring`, doc 30 §1.2).
 *
 * What is held here is the contract the scene's animation leans on and the
 * party's lockstep needs:
 *  - the spring is asked for BEFORE the effect is applied, and the effect
 *    waits for the beat it hands back;
 *  - the await is bounded and counted like every other animation await, so
 *    a beat that never ends costs the bound, not the run;
 *  - with no hook (every headless spec, the combat golden) and with a hook
 *    that declines (a tile out of sight) a spring costs nothing at all.
 *
 * The beat itself (pop, burst, reduced motion) is `trap-spring-animation.spec.ts`.
 */

function makeEngine(): { engine: TurnEngine; applyTrapEffect: ReturnType<typeof vi.fn>; order: string[] } {
    const order: string[] = [];
    const store = {
        inventory: () => [],
        addMessage: () => undefined,
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        syncEntities: vi.fn(),
        turnNumber: () => 0,
        phase: () => 'enemy',
        setPhase: () => undefined,
    };
    const playerAdapter = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 10),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [],
    };
    const engine = new TurnEngine(
        store as never,
        new EntityGrid(),
        { getTileAt: () => null } as never,
        playerAdapter as never,
        {} as never,
    );
    // The effect itself is the trap handler's business (trap-effects.spec.ts);
    // here only WHEN it runs matters.
    const applyTrapEffect = vi.fn(() => {
        order.push('effect');
        return {};
    });
    (engine as never as { trapHandler: { applyTrapEffect: typeof applyTrapEffect } }).trapHandler = {
        applyTrapEffect,
    };
    return { engine, applyTrapEffect, order };
}

function resolveTrap(engine: TurnEngine, trapType = 'Mud', pos = { x: 4, y: 2 }): Promise<boolean> {
    const stepper = (engine as never as { playerAdapter: DungeonEntity }).playerAdapter;
    return (
        engine as never as {
            resolveTrap(entity: DungeonEntity, trapType: string, pos: { x: number; y: number }): Promise<boolean>;
        }
    ).resolveTrap(stepper, trapType, pos);
}

describe('trap spring: the timing hook', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('asks for the spring with the tile, the trap and the stepper, before the effect', async () => {
        const { engine, order } = makeEngine();
        const onTrapSpring = vi.fn(() => {
            order.push('spring');
            return Promise.resolve();
        });
        engine.onTrapSpring = onTrapSpring;

        await resolveTrap(engine, 'Slumber', { x: 7, y: 3 });

        expect(onTrapSpring).toHaveBeenCalledWith({ at: { x: 7, y: 3 }, trapType: 'Slumber', entityId: 'player' });
        expect(order).toEqual(['spring', 'effect']);
    });

    it('holds the effect until the beat is over', async () => {
        const { engine, applyTrapEffect } = makeEngine();
        let endBeat!: () => void;
        engine.onTrapSpring = () => new Promise<void>(resolve => (endBeat = resolve));

        const pending = resolveTrap(engine);
        await vi.advanceTimersByTimeAsync(300);
        expect(applyTrapEffect).not.toHaveBeenCalled();

        endBeat();
        await pending;
        expect(applyTrapEffect).toHaveBeenCalledOnce();
        expect(engine.getPacingReport()).toMatchObject({ awaits: 1, stalls: 0 });
    });

    it('a beat that never ends is cut at the bound and counted as a trap-spring stall', async () => {
        const { engine, applyTrapEffect } = makeEngine();
        engine.onTrapSpring = () => new Promise<void>(() => undefined);

        const pending = resolveTrap(engine);
        const bound = engine.getPacingReport().boundMs;
        await vi.advanceTimersByTimeAsync(bound - 1);
        expect(applyTrapEffect).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(1);
        await pending;
        expect(applyTrapEffect).toHaveBeenCalledOnce();
        expect(engine.getPacingReport().stallsByLabel).toEqual({ 'trap-spring': 1 });
    });

    it('costs nothing with no hook: the effect lands without an await', async () => {
        const { engine, applyTrapEffect } = makeEngine();

        await resolveTrap(engine);

        expect(applyTrapEffect).toHaveBeenCalledOnce();
        expect(engine.getPacingReport().awaits).toBe(0);
    });

    it('costs nothing when the scene declines (a spring out of sight)', async () => {
        const { engine, applyTrapEffect } = makeEngine();
        engine.onTrapSpring = () => undefined;

        await resolveTrap(engine);

        expect(applyTrapEffect).toHaveBeenCalledOnce();
        expect(engine.getPacingReport().awaits).toBe(0);
    });

    it('reports the resolved trap to the party only after the beat', async () => {
        const { engine, order } = makeEngine();
        engine.onTrapSpring = () => {
            order.push('spring');
            return Promise.resolve();
        };
        engine.onTrapResolved = () => order.push('report');

        await resolveTrap(engine);

        // Teammates replay the spring off the report, so it reaches them as
        // the effect lands on the stepper's screen, not a beat early.
        expect(order).toEqual(['spring', 'effect', 'report']);
    });
});
