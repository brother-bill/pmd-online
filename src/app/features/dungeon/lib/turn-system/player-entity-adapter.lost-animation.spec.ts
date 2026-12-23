import { describe, expect, it, vi } from 'vitest';
import { PlayerEntityAdapter } from './player-entity-adapter';
import type { EntityAction, TurnEngineContext } from './entity-types';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

/**
 * The leader's armed animation is waited on once (player report 2026-12-22).
 *
 * A prompt arms it and `executeAction` waits for it. The engine's bound gives
 * up on one that never ends, but only a new prompt used to disarm it, and a
 * co-op guest with world rounds queued gets no prompt: every one of those
 * rounds calls `executeAction` again.
 */
describe('PlayerEntityAdapter: an animation that never reports its end', () => {
    const engine = { addMessage: vi.fn() } as unknown as TurnEngineContext;
    const swing: EntityAction = { type: 'attack', direction: 'down' };

    function commitSwing() {
        const body = {
            currentGridPosition: { x: 1, y: 1 },
            direction: 'down',
            turnLocked: false,
            releaseStaleActionLock: () => false,
        } as {
            onTurnActionDecided?: (action: EntityAction) => void;
            onTurnActionComplete?: (action: EntityAction) => void;
        };
        const adapter = new PlayerEntityAdapter(body as never, 'Pikachu', '0025', 10);
        const decided = adapter.waitForAction(engine);
        body.onTurnActionDecided?.(swing);
        return { adapter, body, decided };
    }

    async function settles(wait: Promise<void>): Promise<boolean> {
        let done = false;
        void wait.then(() => { done = true; });
        for (let i = 0; i < 5; i++) await Promise.resolve();
        return done;
    }

    it('holds the turn that swung, and no action after it', async () => {
        const { adapter, decided } = commitSwing();
        await decided;
        expect(await settles(adapter.executeAction(swing, engine))).toBe(false);
        // The world rounds behind it, with no prompt in between.
        const tick: EntityAction = { type: 'wait', synthetic: true };
        expect(await settles(adapter.executeAction(tick, engine))).toBe(true);
        expect(await settles(adapter.executeAction(tick, engine))).toBe(true);
    });

    it('still waits for one that does end', async () => {
        const { adapter, body, decided } = commitSwing();
        await decided;
        const wait = adapter.executeAction(swing, engine);
        expect(await settles(wait)).toBe(false);
        body.onTurnActionComplete?.(swing);
        expect(await settles(wait)).toBe(true);
    });
});
