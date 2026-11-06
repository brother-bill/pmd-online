import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';

import { BALANCE } from '../../../shared/config/balance.config';
import type { LoopStep } from '../../../shared/lib/rendering/phaser-park';
import { ClubScene } from './club.scene';

/**
 * The club behind a running song (owner report 2026-11-06: a hot phone). On
 * the low-effects path the room is DRAWN one frame in
 * `lowEffectsClubDrawEvery` and still updated every frame; a desktop, or the
 * floor with no song up, keeps every frame drawn.
 */
interface DrawRateSeams {
    followDrawRate(): void;
}

function club(opts: { running: boolean; low: boolean }) {
    const step = vi.fn<LoopStep>();
    const game = { loop: { callback: step as LoopStep }, headlessStep: vi.fn<LoopStep>() };
    const running = signal(opts.running);
    const low = signal(opts.low);
    const scene = Object.create(ClubScene.prototype) as DrawRateSeams & Record<string, unknown>;
    Object.assign(scene, { game, rhythm: { running }, effects: { low }, drawThrottled: false });
    const frames = (n: number) => {
        for (let i = 0; i < n; i++) game.loop.callback(i * 16, 16);
    };
    return { scene, game, step, running, low, frames };
}

describe('ClubScene: the room behind a running song', () => {
    const every = BALANCE.stadiumRender.lowEffectsClubDrawEvery;

    it('on the low-effects path, draws one frame in `every` and updates the rest headless', () => {
        const { scene, game, step, frames } = club({ running: true, low: true });
        scene.followDrawRate();
        frames(every * 4);
        expect(step).toHaveBeenCalledTimes(4);
        expect(game.headlessStep).toHaveBeenCalledTimes(every * 4 - 4);
    });

    it('draws every frame on a desktop, and on any device with no song up', () => {
        for (const opts of [
            { running: true, low: false },
            { running: false, low: true },
        ]) {
            const { scene, game, step } = club(opts);
            scene.followDrawRate();
            expect(game.loop.callback).toBe(step);
        }
    });

    it('gives every frame back when the song ends, and throttles again for the next', () => {
        const { scene, game, step, running } = club({ running: true, low: true });
        scene.followDrawRate();
        expect(game.loop.callback).not.toBe(step);
        running.set(false);
        scene.followDrawRate();
        expect(game.loop.callback).toBe(step);

        running.set(true);
        scene.followDrawRate();
        expect(game.loop.callback).not.toBe(step);
    });
});
