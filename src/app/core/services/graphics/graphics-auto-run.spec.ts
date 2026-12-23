import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';

import { GRAPHICS } from '../../../shared/config/graphics.config';
import { DEFAULT_GRAPHICS_LIMITS, type GraphicsLimits, type GraphicsMode } from '../../../shared/lib/graphics/graphics-settings';
import { GraphicsAutoRun, type GraphicsAutoStore } from './graphics-auto-run';

/**
 * Auto for one 3D view's life (#3531): guess on the first drawn frame,
 * probe frames 20 to 80, then watch. The store is a fake that records what
 * it was told; `GraphicsSettingsService`'s own spec holds what it does with it.
 */

function fakeStore(mode: GraphicsMode = 'auto', wanted = true) {
    const state = { wanted };
    const store = {
        mode: signal<GraphicsMode>(mode),
        campLimits: signal<GraphicsLimits>(DEFAULT_GRAPHICS_LIMITS),
        autoWanted: vi.fn(() => state.wanted),
        device: vi.fn((gpu: string) => ({ gpu, mobile: false })),
        noteSoftwareRenderer: vi.fn(),
        recordAutoGuess: vi.fn(),
        recordAutoProbe: vi.fn((_fps: number) => {
            state.wanted = false;
        }),
        autoStepDown: vi.fn(() => ({ preset: 'medium' as const, tell: true })),
    };
    return { store: store as unknown as GraphicsAutoStore & typeof store, state };
}

function frames(run: GraphicsAutoRun, from: number, count: number, stepMs: number): number {
    let at = from;
    for (let n = 0; n < count; n++) run.frame((at += stepMs));
    return at;
}

describe('GraphicsAutoRun', () => {
    it('tells the store the device at begin, so a software rasteriser takes its row before the guess', () => {
        const { store } = fakeStore();
        const run = new GraphicsAutoRun(store, vi.fn());
        run.begin('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)');
        expect(store.noteSoftwareRenderer).toHaveBeenCalledWith({ gpu: expect.stringContaining('SwiftShader'), mobile: false });
        expect(store.noteSoftwareRenderer.mock.invocationCallOrder[0]).toBeLessThan(store.recordAutoGuess.mock.invocationCallOrder[0]);
    });

    it('guesses from the GPU at begin, then records the probe of frames 20 to 80 once', () => {
        const { store } = fakeStore();
        const run = new GraphicsAutoRun(store, vi.fn());
        run.begin('Adreno (TM) 740');
        expect(store.device).toHaveBeenCalledWith('Adreno (TM) 740');
        expect(store.recordAutoGuess).toHaveBeenCalledWith({ gpu: 'Adreno (TM) 740', mobile: false });
        const at = frames(run, 0, GRAPHICS.probe.toFrame - 1, 25);
        expect(store.recordAutoProbe).not.toHaveBeenCalled();
        frames(run, at, 1, 25);
        expect(store.recordAutoProbe).toHaveBeenCalledOnce();
        expect(store.recordAutoProbe.mock.calls[0][0]).toBeCloseTo(40, 6);
        frames(run, 3000, 200, 25);
        expect(store.recordAutoProbe).toHaveBeenCalledOnce();
    });

    it('with a verdict already on this device, probes nothing and goes straight to the watch', () => {
        const { store } = fakeStore('auto', false);
        const onStepDown = vi.fn();
        const run = new GraphicsAutoRun(store, onStepDown);
        run.begin('');
        expect(store.recordAutoGuess).not.toHaveBeenCalled();
        frames(run, 0, 30 * 12, 1000 / 30);
        expect(store.recordAutoProbe).not.toHaveBeenCalled();
        expect(store.autoStepDown).toHaveBeenCalledOnce();
        expect(onStepDown).toHaveBeenCalledWith({ preset: 'medium', tell: true });
    });

    it('does nothing at all on a chosen preset, and measures from the moment Auto is chosen', () => {
        const { store, state } = fakeStore('high', false);
        const run = new GraphicsAutoRun(store, vi.fn());
        run.begin('');
        let at = frames(run, 0, 30 * 30, 1000 / 30);
        expect(store.autoStepDown).not.toHaveBeenCalled();
        expect(store.recordAutoGuess).not.toHaveBeenCalled();
        // Settings → Video → Auto, with the view up.
        store.mode.set('auto');
        state.wanted = true;
        at = frames(run, at, 1, 16);
        expect(store.recordAutoGuess).toHaveBeenCalledOnce();
        frames(run, at, GRAPHICS.probe.toFrame, 16);
        expect(store.recordAutoProbe).toHaveBeenCalledOnce();
    });

    it('leaves the watch asleep under a 30 fps cap', () => {
        const { store } = fakeStore('auto', false);
        store.campLimits.set({ ...DEFAULT_GRAPHICS_LIMITS, fpsCap: 30 });
        const run = new GraphicsAutoRun(store, vi.fn());
        run.begin('');
        frames(run, 0, 30 * 40, 1000 / 30);
        expect(store.autoStepDown).not.toHaveBeenCalled();
    });

    it('stops with its view', () => {
        const { store } = fakeStore('auto', false);
        const run = new GraphicsAutoRun(store, vi.fn());
        run.begin('');
        run.stop();
        frames(run, 0, 30 * 30, 1000 / 30);
        expect(store.autoStepDown).not.toHaveBeenCalled();
    });
});
