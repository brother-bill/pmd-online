import { signal } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import { ThreeAutoQuality, type BenchableScene } from './three-auto-quality';
import type { ThreeQuality, ThreeQualityBench, ThreeQualityMode } from './three-quality.service';

const CONFIG = { warmupMs: 1_000, sampleMs: 2_000, minFps: 30 };

function setting(mode: ThreeQualityMode = 'auto', picked: ThreeQuality | null = null) {
    const modeSig = signal(mode);
    const pickedSig = signal(picked);
    return {
        mode: modeSig.asReadonly(),
        autoPicked: pickedSig.asReadonly(),
        recordAuto: vi.fn((q: ThreeQuality) => pickedSig.set(q)),
        setMode: (m: ThreeQualityMode) => modeSig.set(m),
    };
}

function scene(bench: ThreeQualityBench | null): { bench: Mock<BenchableScene['bench']> } {
    return { bench: vi.fn<BenchableScene['bench']>(() => Promise.resolve(bench)) };
}

describe('ThreeAutoQuality', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('benches after the warm-up and records the verdict', async () => {
        const s = setting();
        const auto = new ThreeAutoQuality(s, CONFIG);
        const view = scene({ fps: 20, frames: 40 });
        auto.measure(() => view);
        expect(view.bench).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(CONFIG.warmupMs);
        expect(view.bench).toHaveBeenCalledWith(CONFIG.sampleMs);
        expect(s.recordAuto).toHaveBeenCalledWith('light');
    });

    it('measures once at a time, and not at all when pinned or already decided', async () => {
        const view = scene({ fps: 60, frames: 120 });
        const auto = new ThreeAutoQuality(setting(), CONFIG);
        auto.measure(() => view);
        auto.measure(() => view);
        await vi.advanceTimersByTimeAsync(CONFIG.warmupMs);
        expect(view.bench).toHaveBeenCalledOnce();

        new ThreeAutoQuality(setting('full'), CONFIG).measure(() => view);
        new ThreeAutoQuality(setting('auto', 'full'), CONFIG).measure(() => view);
        await vi.advanceTimersByTimeAsync(CONFIG.warmupMs);
        expect(view.bench).toHaveBeenCalledOnce();
    });

    it('drops the warm-up when cancelled, when the scene goes, or when the player pins a choice', async () => {
        const view = scene({ fps: 60, frames: 120 });
        const cancelled = new ThreeAutoQuality(setting(), CONFIG);
        cancelled.measure(() => view);
        cancelled.cancel();

        let current: BenchableScene | null = view;
        new ThreeAutoQuality(setting(), CONFIG).measure(() => current);
        current = null;

        const pinned = setting();
        new ThreeAutoQuality(pinned, CONFIG).measure(() => view);
        pinned.setMode('light');

        await vi.advanceTimersByTimeAsync(CONFIG.warmupMs);
        expect(view.bench).not.toHaveBeenCalled();
    });
});
