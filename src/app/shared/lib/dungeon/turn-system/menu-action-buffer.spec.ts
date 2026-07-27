import { describe, expect, it, vi } from 'vitest';
import { Subject } from 'rxjs';
import { PlayerEntityAdapter } from './player-entity-adapter';
import type { EntityAction, TurnEngineContext } from './entity-types';

/**
 * Menu actions must survive an MP world tick (doc 10 §3, 2026-07-27).
 *
 * `waitForAction` subscribes to the action service for the life of ONE prompt.
 * A completed round resolves that prompt out from under the player via
 * `tickIdleWait()` — which unsubscribed. So a bag pick made in that window
 * (eating an Apple while a teammate's fight advanced the round) was posted to
 * a dead Subject and silently DROPPED. While starving with rounds flying past,
 * that reads as "the game is ignoring me".
 */

function makeAdapter() {
    const actions$ = new Subject<EntityAction>();
    const actionService = { actions$: actions$.asObservable() };
    const player = {
        turnLocked: false,
        currentGridPosition: { x: 1, y: 1 },
        direction: 'down' as const,
        onTurnActionDecided: undefined as ((a: EntityAction) => void) | undefined,
        onTurnActionComplete: undefined as (() => void) | undefined,
        defaultMoveName: 'Tackle',
        useMove: vi.fn(),
        sprite: undefined,
    };
    const adapter = new PlayerEntityAdapter(
        player as never,
        'Pikachu',
        '0025',
        10,
        actionService as never,
    );
    const ctx = {} as TurnEngineContext;
    return { adapter, actions$, player, ctx };
}

describe('menu actions across an MP world tick', () => {
    it('a pick made while a prompt is OPEN resolves it as usual', async () => {
        const { adapter, actions$, ctx } = makeAdapter();
        const pending = adapter.waitForAction(ctx);
        actions$.next({ type: 'useItem', itemKey: 'apple' });
        await expect(pending).resolves.toMatchObject({ type: 'useItem', itemKey: 'apple' });
    });

    it('a pick made while NO prompt is open is honoured at the next prompt', async () => {
        const { adapter, actions$, ctx } = makeAdapter();

        // Open a prompt, then let a completed round consume it — exactly what
        // a teammate's attack does to a free-roaming player
        const consumed = adapter.waitForAction(ctx);
        expect(adapter.tickIdleWait()).toBe(true);
        await expect(consumed).resolves.toMatchObject({ type: 'wait', synthetic: true });

        // The player's bag pick lands in the blackout window
        actions$.next({ type: 'useItem', itemKey: 'apple' });

        // …and the very next prompt honours it instead of losing it
        await expect(adapter.waitForAction(ctx)).resolves.toMatchObject({
            type: 'useItem',
            itemKey: 'apple',
        });
    });

    it('only the most recent parked pick is kept, and only once', async () => {
        const { adapter, actions$, ctx } = makeAdapter();
        const consumed = adapter.waitForAction(ctx);
        adapter.tickIdleWait();
        await consumed;

        actions$.next({ type: 'useItem', itemKey: 'apple' });
        actions$.next({ type: 'useItem', itemKey: 'oran_berry' });
        await expect(adapter.waitForAction(ctx)).resolves.toMatchObject({
            itemKey: 'oran_berry',
        });

        // The buffer is now empty — the next prompt waits for real input
        // rather than replaying the same item forever
        let resolved = false;
        void adapter.waitForAction(ctx).then(() => (resolved = true));
        await Promise.resolve();
        expect(resolved).toBe(false);
    });

    it('a speed sub-round (movement only) leaves a parked ATTACK for the full prompt', async () => {
        const { adapter, actions$, ctx } = makeAdapter();
        const consumed = adapter.waitForAction(ctx);
        adapter.tickIdleWait();
        await consumed;

        actions$.next({ type: 'attack', moveName: 'Thunderbolt' });

        // Movement-only prompt must not swallow (and drop) the attack
        let movementResolved = false;
        void adapter.waitForAction(ctx, true).then(() => (movementResolved = true));
        await Promise.resolve();
        expect(movementResolved).toBe(false);

        // The next full prompt gets it
        await expect(adapter.waitForAction(ctx)).resolves.toMatchObject({
            type: 'attack',
            moveName: 'Thunderbolt',
        });
    });

    it('a parked pick does not survive an input lock (floor change / run end)', async () => {
        const { adapter, actions$, ctx } = makeAdapter();
        const consumed = adapter.waitForAction(ctx);
        adapter.tickIdleWait();
        await consumed;

        actions$.next({ type: 'useItem', itemKey: 'apple' });
        adapter.lockInput();

        let resolved = false;
        void adapter.waitForAction(ctx).then(() => (resolved = true));
        await Promise.resolve();
        expect(resolved).toBe(false);
    });
});
