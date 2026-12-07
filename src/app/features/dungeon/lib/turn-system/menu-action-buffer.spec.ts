import { describe, expect, it, vi } from 'vitest';
import { PlayerEntityAdapter } from './player-entity-adapter';
import { DungeonActionService } from '../../services/dungeon-action.service';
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
    const actionService = new DungeonActionService();
    const actions$ = { next: (action: EntityAction) => actionService.submitAction(action) };
    const player = {
        turnLocked: false,
        currentGridPosition: { x: 1, y: 1 },
        direction: 'down' as const,
        onTurnActionDecided: undefined as ((a: EntityAction) => void) | undefined,
        onTurnActionComplete: undefined as (() => void) | undefined,
        defaultMoveName: 'Tackle',
        useMove: vi.fn(),
        releaseStaleActionLock: vi.fn(() => false),
        sprite: undefined,
    };
    const adapter = new PlayerEntityAdapter(
        player as never,
        'Pikachu',
        '0025',
        10,
        actionService,
    );
    const ctx = { addMessage: vi.fn() } as unknown as TurnEngineContext;
    return { adapter, actions$, actionService, player, ctx };
}

describe('menu actions across an MP world tick', () => {
    it('a pick made while a prompt is OPEN resolves it as usual', async () => {
        const { adapter, actions$, ctx } = makeAdapter();
        const pending = adapter.waitForAction(ctx);
        actions$.next({ type: 'useItem', itemKey: 'apple' });
        await expect(pending).resolves.toMatchObject({ type: 'useItem', itemKey: 'apple' });
    });

    it('between prompts the channel still accepts actions, but no prompt is open', async () => {
        // `__pmdTestApi.playerPromptReady()` reads the first and
        // `playerPromptOpen()` the second. e2e tutorial-skip read "ready"
        // here, while the leader's own action resolved, and pressed into a
        // turn it never saw (2026-10-17); its probes now wait on "open".
        const { adapter, actions$, ctx } = makeAdapter();
        const pending = adapter.waitForAction(ctx);
        expect([adapter.acceptsActions, adapter.promptOpen]).toEqual([true, true]);
        actions$.next({ type: 'wait' });
        await pending;
        expect([adapter.acceptsActions, adapter.promptOpen]).toEqual([true, false]);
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

    it('a speed sub-round prompt takes a parked ATTACK: it is the turn\'s one act', async () => {
        const { adapter, actions$, ctx } = makeAdapter();
        const consumed = adapter.waitForAction(ctx);
        adapter.tickIdleWait();
        await consumed;

        actions$.next({ type: 'attack', moveName: 'Thunderbolt' });

        // Owner 2026-12-06: move twice, act once. The engine promotes this
        // to the main round, so it is not left parked behind a step.
        await expect(adapter.waitForAction(ctx, true)).resolves.toMatchObject({
            type: 'attack',
            moveName: 'Thunderbolt',
        });
    });

    it('a speed sub-round prompt takes the attack KEY too, not just the menu', async () => {
        // Discord "Agility breaks basic attacks": the swing played, the
        // prompt threw the decision away, and the turn never came.
        const { adapter, player, ctx } = makeAdapter();
        const pending = adapter.waitForAction(ctx, true);
        player.onTurnActionDecided?.({ type: 'attack', direction: 'down' });
        await expect(pending).resolves.toMatchObject({ type: 'attack', direction: 'down' });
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

/**
 * The buffered action, visible and cancellable (co-op ticket 2026-10-06).
 * The slot is `DungeonActionService.buffered`; the prompt takes from it and
 * the HUD cancels from it, each in one synchronous call.
 */
describe('the buffered action: cancel, drop, and the locks around it', () => {
    /** A prompt consumed by a world tick, so the next pick parks. */
    async function parked(pick: EntityAction) {
        const made = makeAdapter();
        const consumed = made.adapter.waitForAction(made.ctx);
        made.adapter.tickIdleWait();
        await consumed;
        made.actions$.next(pick);
        expect(made.actionService.buffered()).toEqual(pick);
        return made;
    }

    async function settles(pending: Promise<unknown>): Promise<boolean> {
        let done = false;
        void pending.then(() => (done = true));
        await Promise.resolve();
        await Promise.resolve();
        return done;
    }

    it('a cancel BEFORE the prompt opens wins: the prompt opens empty and logs nothing itself', async () => {
        const { adapter, actionService, ctx, player } = await parked({ type: 'attack', moveName: 'Tackle' });
        expect(actionService.cancelBuffered()).toEqual({ type: 'attack', moveName: 'Tackle' });
        const prompt = adapter.waitForAction(ctx);
        expect(await settles(prompt)).toBe(false);
        expect(adapter.promptOpen).toBe(true);
        expect(player.turnLocked).toBe(false);
        expect(player.useMove).not.toHaveBeenCalled();
        expect(ctx.addMessage).not.toHaveBeenCalled();
    });

    it('the prompt opening FIRST wins: the action runs, and a cancel that frame finds nothing', async () => {
        const { adapter, actionService, ctx, player } = await parked({ type: 'attack', moveName: 'Tackle' });
        const prompt = adapter.waitForAction(ctx);
        // The same frame: the HUD's cancel lands after the prompt took it.
        expect(actionService.cancelBuffered()).toBeNull();
        await expect(prompt).resolves.toMatchObject({ type: 'attack', moveName: 'Tackle' });
        expect(player.useMove).toHaveBeenCalledOnce();
    });

    it('a pick the engine says is no longer possible is dropped with ITS line, and the prompt opens', async () => {
        const { adapter, actionService, ctx } = await parked({ type: 'useItem', itemKey: 'apple' });
        const line = { key: 'dungeon.log.buffer.dropped-item', params: { item: 'Apple' } };
        adapter.setBufferedActionCheck(action => (action.itemKey === 'apple' ? line : null));
        const prompt = adapter.waitForAction(ctx);
        expect(await settles(prompt)).toBe(false);
        expect(ctx.addMessage).toHaveBeenCalledWith(line);
        expect(actionService.buffered()).toBeNull();
        expect(adapter.promptOpen).toBe(true);
    });

    it('a buffered swing the floor cannot answer is dropped with a line, not swung', async () => {
        const { adapter, ctx, player } = await parked({ type: 'attack', moveName: 'Tackle' });
        adapter.setSwingGate(() => 'refuse');
        const prompt = adapter.waitForAction(ctx);
        expect(await settles(prompt)).toBe(false);
        expect(player.useMove).not.toHaveBeenCalled();
        expect(ctx.addMessage).toHaveBeenCalledWith({ key: 'dungeon.log.buffer.dropped-refused' });
    });

    it('every prompt frees a stale swing lock before it unlocks input', async () => {
        const { adapter, ctx, player } = makeAdapter();
        void adapter.waitForAction(ctx);
        expect(player.releaseStaleActionLock).toHaveBeenCalledOnce();
        expect(player.turnLocked).toBe(false);
    });

    it('releaseInputLocks unlocks an open prompt something else locked, and commits nothing', async () => {
        const { adapter, ctx, player } = makeAdapter();
        const prompt = adapter.waitForAction(ctx);
        // A cutscene outro locks the walker while the engine waits on it.
        player.turnLocked = true;
        expect(adapter.releaseInputLocks()).toEqual({ walker: false, turnLock: true });
        expect(player.turnLocked).toBe(false);
        expect(adapter.promptOpen).toBe(true);
        expect(await settles(prompt)).toBe(false);
    });

    it('dropBufferedAction takes the pick away without running it', async () => {
        const { adapter, actionService, ctx } = await parked({ type: 'wait' });
        expect(adapter.dropBufferedAction()).toEqual({ type: 'wait' });
        expect(actionService.buffered()).toBeNull();
        expect(await settles(adapter.waitForAction(ctx))).toBe(false);
    });
});


describe('owned reversible prompt holds', () => {
    it('blocks actual Angular, keyboard and world-tick commits, then resumes the same prompt on cancellation', async () => {
        const { adapter, actions$, ctx, player } = makeAdapter();
        const result = vi.fn(); const prompt = adapter.waitForAction(ctx).then(result);
        const release = adapter.holdPrompt(); expect(release).toBeTypeOf('function');
        expect(adapter.promptOpen).toBe(true); expect(player.turnLocked).toBe(true);
        actions$.next({ type: 'useItem', itemKey: 'oran_berry' });
        player.onTurnActionDecided?.({ type: 'wait' }); expect(adapter.tickIdleWait()).toBe(false);
        await Promise.resolve(); expect(result).not.toHaveBeenCalled(); expect(adapter.promptOpen).toBe(true);
        release!(); expect(player.turnLocked).toBe(false);
        actions$.next({ type: 'useItem', itemKey: 'apple' }); await prompt;
        expect(result).toHaveBeenCalledExactlyOnceWith({ type: 'useItem', itemKey: 'apple' });
    });
    it('refuses between-turn capture and old releases cannot unlock or consume a replacement prompt', async () => {
        const { adapter, actions$, ctx, player } = makeAdapter();
        expect(adapter.holdPrompt()).toBeUndefined();
        void adapter.waitForAction(ctx); const old = adapter.holdPrompt()!;
        adapter.lockInput(); old(); expect(player.turnLocked).toBe(true); expect(adapter.promptOpen).toBe(false);
        const result = vi.fn(); const next = adapter.waitForAction(ctx).then(result);
        const release = adapter.holdPrompt()!; old();
        actions$.next({ type: 'wait' }); await Promise.resolve(); expect(result).not.toHaveBeenCalled();
        release(); player.onTurnActionDecided?.({ type: 'wait' }); await next;
        expect(result).toHaveBeenCalledOnce();
    });
});
