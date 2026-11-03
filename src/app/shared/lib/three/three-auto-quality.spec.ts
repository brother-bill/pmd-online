import { signal } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import { ThreeAutoQuality, autoVerdict, type BenchableScene } from './three-auto-quality';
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

    it('records Light at once on a software rasteriser, without a bench at Full', async () => {
        const s = setting();
        const view = { ...scene({ fps: 60, frames: 120 }), gpuRenderer: () => 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)' };
        new ThreeAutoQuality(s, CONFIG).measure(() => view);
        expect(s.recordAuto).toHaveBeenCalledWith('light');
        await vi.advanceTimersByTimeAsync(CONFIG.warmupMs);
        expect(view.bench).not.toHaveBeenCalled();

        // A real GPU, or one the browser hides, is benched as before.
        const hardware = setting();
        const gpu = { ...scene({ fps: 60, frames: 120 }), gpuRenderer: () => 'ANGLE (NVIDIA GeForce RTX 3070)' };
        new ThreeAutoQuality(hardware, CONFIG).measure(() => gpu);
        await vi.advanceTimersByTimeAsync(CONFIG.warmupMs);
        expect(gpu.bench).toHaveBeenCalledOnce();
        expect(hardware.recordAuto).toHaveBeenCalledWith('full');
    });

    it('steps down when a visible page drew no frame in the window, and keeps Full when the page was hidden', async () => {
        const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
        try {
            const slow = setting();
            new ThreeAutoQuality(slow, CONFIG).measure(() => scene({ fps: 0, frames: 0 }));
            await vi.advanceTimersByTimeAsync(CONFIG.warmupMs);
            expect(slow.recordAuto).toHaveBeenCalledWith('light');

            // The tab went to the background during the window: no frames is no measurement.
            const away = setting();
            let finish: (bench: ThreeQualityBench) => void = () => undefined;
            const view = { bench: vi.fn<BenchableScene['bench']>(() => new Promise(resolve => { finish = resolve; })) };
            new ThreeAutoQuality(away, CONFIG).measure(() => view);
            await vi.advanceTimersByTimeAsync(CONFIG.warmupMs);
            visibility.mockReturnValue('hidden');
            document.dispatchEvent(new Event('visibilitychange'));
            visibility.mockReturnValue('visible');
            finish({ fps: 0, frames: 0 });
            await vi.advanceTimersByTimeAsync(0);
            expect(away.recordAuto).toHaveBeenCalledWith('full');
        } finally {
            visibility.mockRestore();
        }
    });
});

describe('autoVerdict', () => {
    it('is autoThreeQuality once a frame was drawn, hidden or not', () => {
        expect(autoVerdict({ fps: 0.5, frames: 1 }, 30, false)).toBe('light');
        expect(autoVerdict({ fps: 60, frames: 120 }, 30, true)).toBe('full');
    });

    it('reads no frame on a visible page as too slow, and on a hidden one as no measurement', () => {
        expect(autoVerdict({ fps: 0, frames: 0 }, 30, false)).toBe('light');
        expect(autoVerdict({ fps: 0, frames: 0 }, 30, true)).toBe('full');
    });
});
