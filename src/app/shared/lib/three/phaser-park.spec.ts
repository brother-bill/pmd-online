import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';

import { type LoopStep, PhaserLoopPark, type SimulableGame } from './phaser-park';

/** A Phaser game reduced to what the park touches: a loop that can sleep and step. */
function fakeGame() {
    const step: LoopStep = vi.fn();
    const loop = { callback: step, sleep: vi.fn(), wake: vi.fn() };
    const game = { loop, headlessStep: vi.fn<LoopStep>() };
    return { game, loop, step };
}

describe('PhaserLoopPark', () => {
    it('sleeps the game loop and wakes that same loop, once', () => {
        const loop = { sleep: vi.fn(), wake: vi.fn() };
        const park = new PhaserLoopPark();
        park.park({ loop });
        expect(loop.sleep).toHaveBeenCalledOnce();
        park.wake();
        park.wake();
        expect(loop.wake).toHaveBeenCalledOnce();
    });

    it('does nothing without a game, or a game with no loop', () => {
        const park = new PhaserLoopPark();
        park.park(undefined);
        park.park({});
        park.simulate(undefined);
        park.simulate(null);
        park.simulate({ headlessStep: vi.fn() });
        expect(() => park.wake()).not.toThrow();
    });

    it('a real Phaser game is a simulable one', () => {
        // Compile-time: the slice matches Phaser 4's own Game and TimeStep typings.
        const asSimulable = (game: Phaser.Game): SimulableGame => game;
        expect(asSimulable).toBeTypeOf('function');
    });

    describe('simulate', () => {
        it('steps the loop with headlessStep, bound to the game, without sleeping it', () => {
            const { game, loop, step } = fakeGame();
            const park = new PhaserLoopPark();
            park.simulate(game);

            expect(loop.callback).not.toBe(step);
            expect(loop.sleep).not.toHaveBeenCalled();
            loop.callback(1000, 16);
            expect(game.headlessStep).toHaveBeenCalledExactlyOnceWith(1000, 16);
            expect(game.headlessStep.mock.contexts[0]).toBe(game);
            expect(step).not.toHaveBeenCalled();
        });

        it('wake restores exactly the callback it replaced, once', () => {
            const { game, loop, step } = fakeGame();
            const park = new PhaserLoopPark();
            park.simulate(game);
            park.wake();
            expect(loop.callback).toBe(step);

            // A second wake must not put back anything, even if the loop moved on.
            const later: LoopStep = vi.fn();
            loop.callback = later;
            park.wake();
            expect(loop.callback).toBe(later);
            expect(loop.wake).not.toHaveBeenCalled();
        });

        it('simulating twice keeps the first swap, so wake still restores the original', () => {
            const { game, loop, step } = fakeGame();
            const park = new PhaserLoopPark();
            park.simulate(game);
            const swapped = loop.callback;
            park.simulate(game);
            expect(loop.callback).toBe(swapped);
            park.wake();
            expect(loop.callback).toBe(step);
        });

        it('restores the game it touched, never whichever game is current at wake', () => {
            const first = fakeGame();
            const second = fakeGame();
            const park = new PhaserLoopPark();
            park.simulate(first.game);
            park.simulate(second.game);
            expect(second.loop.callback).toBe(second.step);
            park.wake();
            expect(first.loop.callback).toBe(first.step);
            expect(second.loop.callback).toBe(second.step);
        });

        it('two parks simulating one loop: the outer waking LAST still restores the game step', () => {
            // The Colosseum's 3D view holds the loop, a reset takes a second
            // hold, the view wakes as its scene shuts down, and the reset
            // wakes last. It used to put back the `headlessStep` it found,
            // and Phaser never drew again on that page.
            const { game, loop, step } = fakeGame();
            const view = new PhaserLoopPark();
            const reset = new PhaserLoopPark();
            view.simulate(game);
            reset.simulate(game);
            view.wake();
            // The reset still holds it: nothing draws yet.
            expect(loop.callback).not.toBe(step);
            loop.callback(1000, 16);
            expect(game.headlessStep).toHaveBeenCalledOnce();
            reset.wake();
            expect(loop.callback).toBe(step);
        });

        it('two parks simulating one loop: waking in the order taken restores it too', () => {
            const { game, loop, step } = fakeGame();
            const first = new PhaserLoopPark();
            const second = new PhaserLoopPark();
            first.simulate(game);
            second.simulate(game);
            second.wake();
            expect(loop.callback).not.toBe(step);
            first.wake();
            expect(loop.callback).toBe(step);
            // And a fresh hold afterwards saves the real step again.
            first.simulate(game);
            first.wake();
            expect(loop.callback).toBe(step);
        });

        it('wake without a prior park or simulate leaves the loop alone', () => {
            const { loop, step } = fakeGame();
            new PhaserLoopPark().wake();
            expect(loop.callback).toBe(step);
            expect(loop.wake).not.toHaveBeenCalled();
        });
    });

    describe('park and simulate are never both held', () => {
        it('simulate while parked does nothing; wake only wakes the loop', () => {
            const { game, loop, step } = fakeGame();
            const park = new PhaserLoopPark();
            park.park(game);
            park.simulate(game);
            expect(loop.callback).toBe(step);
            park.wake();
            expect(loop.wake).toHaveBeenCalledOnce();
            expect(loop.callback).toBe(step);
        });

        it('park while simulating does nothing; wake only restores the callback', () => {
            const { game, loop, step } = fakeGame();
            const park = new PhaserLoopPark();
            park.simulate(game);
            park.park(game);
            expect(loop.sleep).not.toHaveBeenCalled();
            park.wake();
            expect(loop.callback).toBe(step);
            expect(loop.wake).not.toHaveBeenCalled();
        });

        it('after wake, either one can be taken again', () => {
            const { game, loop, step } = fakeGame();
            const park = new PhaserLoopPark();
            park.park(game);
            park.wake();
            park.simulate(game);
            expect(loop.callback).not.toBe(step);
            park.wake();
            park.park(game);
            expect(loop.sleep).toHaveBeenCalledTimes(2);
            expect(loop.callback).toBe(step);
        });
    });

    describe('throttle', () => {
        it('draws one frame in `every` and steps the rest headless, every frame still updating', () => {
            const { game, loop, step } = fakeGame();
            const park = new PhaserLoopPark();
            park.throttle(game, 3);
            for (let frame = 0; frame < 9; frame++) loop.callback(1000 + frame * 16, 16);
            expect(step).toHaveBeenCalledTimes(3);
            expect(game.headlessStep).toHaveBeenCalledTimes(6);
            expect(game.headlessStep.mock.contexts[0]).toBe(game);
            expect(loop.sleep).not.toHaveBeenCalled();
        });

        it('wake puts the real step back, once', () => {
            const { game, loop, step } = fakeGame();
            const park = new PhaserLoopPark();
            park.throttle(game, 3);
            park.wake();
            park.wake();
            expect(loop.callback).toBe(step);
        });

        it('leaves a simulated loop alone, and is no throttle under 2', () => {
            const { game, loop, step } = fakeGame();
            const view = new PhaserLoopPark();
            view.simulate(game);
            const simulated = loop.callback;
            const club = new PhaserLoopPark();
            club.throttle(game, 3);
            expect(loop.callback).toBe(simulated);
            club.wake();
            view.wake();
            expect(loop.callback).toBe(step);

            club.throttle(game, 1);
            expect(loop.callback).toBe(step);
        });

        it('hands a simulate taken over it the real step when it wakes first', () => {
            const { game, loop, step } = fakeGame();
            const club = new PhaserLoopPark();
            club.throttle(game, 3);
            const view = new PhaserLoopPark();
            view.simulate(game);
            club.wake();
            view.wake();
            expect(loop.callback).toBe(step);
        });
    });
});
