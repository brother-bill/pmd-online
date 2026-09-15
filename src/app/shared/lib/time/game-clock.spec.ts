import { describe, expect, it } from 'vitest';
import type Phaser from 'phaser';
import { keepGameClockRealTime } from './game-clock';

/**
 * The bug this file locks: below 60fps, an UNFOCUSED game ran in slow motion
 * — the whole simulation, because the clamp is on the delta handed to every
 * scene, physics step, tween and timer. On the GitHub runner (software
 * rendering, ~7fps) the hub walker covered 3px per 220ms of held key instead
 * of 35, and the two Landing walk specs failed on distance alone.
 *
 * Phaser's real `TimeStep` can't boot under jsdom (the bundle needs a canvas),
 * so what is exercised here is its `smoothDelta`/`step` pair reproduced
 * VERBATIM in behaviour from `phaser/src/core/TimeStep.js` @3.90.0 — the same
 * approach `scope-phaser-keyboard.spec.ts` takes with `KeyboardManager`. The
 * assertions are on the OUTCOME the game reads: `loop.delta`, the number of
 * milliseconds the world is told have passed.
 */

/** Phaser's TimeStep, reduced to the clock the game reads. */
class VendorTimeStep {
    // ─── vendor defaults (Phaser.Core.TimeStep constructor) ───
    smoothStep = true;
    deltaSmoothingMax = 10;
    panicMax = 120;
    inFocus = true;
    minFps = 5;
    /** 1000 / fps.min — the spike guard's threshold, derived once, like the vendor. */
    _min = 1000 / this.minFps;
    /** 1000 / fps.target (60). */
    readonly _target = 1000 / 60;
    _coolDown = 0;
    deltaHistory: number[] = [];
    deltaIndex = 0;
    delta = 0;
    rawDelta = 0;
    time = 0;
    lastTime = 0;

    constructor() {
        for (let i = 0; i < this.deltaSmoothingMax; i++) this.deltaHistory[i] = this._target;
        // `TimeStep.start()` resets the delta, which is what puts a freshly
        // booted loop into its 120-frame cool-down.
        this.resetDelta();
    }

    blur(): void {
        this.inFocus = false;
    }

    focus(): void {
        this.inFocus = true;
        this.resetDelta();
    }

    resetDelta(): void {
        for (let i = 0; i < this.deltaSmoothingMax; i++) {
            this.deltaHistory[i] = Math.min(this._target, this.deltaHistory[i]);
        }
        this.delta = 0;
        this.deltaIndex = 0;
        this._coolDown = this.panicMax;
    }

    private smoothDelta(delta: number): number {
        const idx = this.deltaIndex;
        const history = this.deltaHistory;
        const max = this.deltaSmoothingMax;

        if (this._coolDown > 0 || !this.inFocus) {
            this._coolDown--;
            delta = Math.min(delta, this._target);
        }

        if (delta > this._min) {
            delta = history[idx];
            delta = Math.min(delta, this._min);
        }

        history[idx] = delta;
        this.deltaIndex++;
        if (this.deltaIndex >= max) this.deltaIndex = 0;

        let avg = 0;
        for (let i = 0; i < max; i++) avg += history[i];
        return avg / max;
    }

    /** One rAF tick, `frameMs` of wall time after the last one. */
    step(frameMs: number): void {
        const time = this.lastTime + frameMs;
        const delta = Math.max(0, time - this.lastTime);
        this.rawDelta = delta;
        this.time += delta;
        this.delta = this.smoothStep ? this.smoothDelta(delta) : delta;
        this.lastTime = time;
    }
}

/** A game whose only part under test is its loop. */
function gameWith(loop: VendorTimeStep): Phaser.Game {
    return { loop } as unknown as Phaser.Game;
}

/**
 * Run `frames` frames of `frameMs` each and report what fraction of the wall
 * time the world was told about. 1 means the sim tracks real time; 0.14 means
 * a player holding a key covers a seventh of the ground they should.
 */
function simTimeRatio(loop: VendorTimeStep, frameMs: number, frames = 30): number {
    let simMs = 0;
    for (let i = 0; i < frames; i++) {
        loop.step(frameMs);
        simMs += loop.delta;
    }
    return simMs / (frameMs * frames);
}

/** The runner's profile: software rendering at ~7fps. */
const SLOW_FRAME_MS = 140;

/**
 * The profile that latched the clock: ~3fps, i.e. a frame LONGER than the
 * vendor's 200ms spike threshold. The deploy of 2026-09-15 reported
 * `{fps: 4, rawDelta: 317}` from a GitHub runner.
 */
const CRAWLING_FRAME_MS = 317;

describe('game-clock', () => {
    it('reproduces the bug: unfocused and slow, the world barely moves', () => {
        const loop = new VendorTimeStep();
        simTimeRatio(loop, SLOW_FRAME_MS); // spend the boot cool-down
        loop.blur();

        // 16.67ms of world per 140ms frame — an eighth of real time, which is
        // the 3px-per-220ms-burst the CI trail recorded.
        expect(simTimeRatio(loop, SLOW_FRAME_MS)).toBeLessThan(0.2);
    });

    it('keeps the clock real once patched, unfocused or not', () => {
        const loop = new VendorTimeStep();
        keepGameClockRealTime(gameWith(loop));
        loop.blur();

        // Within the smoothing window the average catches up to the truth.
        simTimeRatio(loop, SLOW_FRAME_MS, loop.deltaSmoothingMax);
        expect(simTimeRatio(loop, SLOW_FRAME_MS)).toBeCloseTo(1, 2);
    });

    it('spends the boot cool-down instead of playing the first 120 frames slow', () => {
        const patched = new VendorTimeStep();
        keepGameClockRealTime(gameWith(patched));
        const vendor = new VendorTimeStep();

        // Both start behind: `resetDelta` pre-fills the smoothing history with
        // one 60fps frame, so the ten-frame average has to climb to the truth.
        // That window is the same for both and is not what this is about.
        simTimeRatio(patched, SLOW_FRAME_MS, patched.deltaSmoothingMax);
        simTimeRatio(vendor, SLOW_FRAME_MS, vendor.deltaSmoothingMax);

        // What differs is everything after it. The vendor's cool-down is 120
        // FRAMES, which at 7fps is the first seventeen seconds of play — the
        // walk out of the opening scene, in other words.
        expect(simTimeRatio(vendor, SLOW_FRAME_MS, 60)).toBeLessThan(0.3);
        expect(simTimeRatio(patched, SLOW_FRAME_MS, 60)).toBeCloseTo(1, 2);
    });

    it('still refuses to fast-forward a frame the browser sat on', () => {
        const loop = new VendorTimeStep();
        keepGameClockRealTime(gameWith(loop));
        simTimeRatio(loop, 16, 20);

        // A tab restored after 30 seconds: the guard below the clamp is the
        // one that matters, and it still fires — at a threshold a renderer
        // cannot reach by being slow, rather than one it reaches at 5fps.
        loop.step(30_000);
        expect(loop.delta).toBeLessThanOrEqual(loop._min);
        expect(loop._min).toBe(1000);
    });

    it('reproduces the latch: below fps.min the spike guard never lets go', () => {
        const loop = new VendorTimeStep();
        // Focused, cool-down spent — neither earlier fix is even in play here.
        loop.panicMax = 0;
        loop.resetDelta();

        // Every frame is over `_min` (200ms), so every frame is REPLACED by
        // the smoothing history and the replacement is written back. Nothing
        // real ever enters the history, so it stays at the 60fps frame
        // `resetDelta` seeded it with — for good. Run it long enough that a
        // recovering clock would obviously have recovered.
        expect(simTimeRatio(loop, CRAWLING_FRAME_MS, 300)).toBeLessThan(0.1);
        expect(loop.inFocus).toBe(true);
    });

    it('lets a slow computer be slow, not slow-motion', () => {
        const loop = new VendorTimeStep();
        keepGameClockRealTime(gameWith(loop));

        simTimeRatio(loop, CRAWLING_FRAME_MS, loop.deltaSmoothingMax);
        expect(simTimeRatio(loop, CRAWLING_FRAME_MS, 300)).toBeCloseTo(1, 2);
    });

    it('a hidden tab is still the browser pausing us, not this patch', () => {
        const loop = new VendorTimeStep();
        const restore = keepGameClockRealTime(gameWith(loop));
        // `Game.onHidden` → `loop.pause()`; nothing this patch replaces is on
        // that path, and `focus()` still works for the resume side.
        loop.focus();
        expect(loop.inFocus).toBe(true);

        restore();
        loop.blur();
        expect(loop.inFocus).toBe(false);
    });
});
