import { describe, expect, it } from 'vitest';

import type { LiveRenderer } from '../../../../shared/lib/graphics/graphics-settings';
import { gpuName, PerformanceSampler } from './performance-sampler';

/** A renderer with three's own counting rules: every pass resets first while `autoReset` is on. */
function fakeRenderer(gpu = 'Mali-G78') {
    const render = { calls: 0, triangles: 0 };
    let asked = 0;
    const renderer = {
        info: {
            autoReset: true,
            render,
            reset: () => {
                render.calls = 0;
                render.triangles = 0;
            },
        },
        domElement: { width: 1280, height: 720 },
        getContext: () => {
            asked += 1;
            return { getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 1 }), getParameter: () => gpu } as unknown as WebGLRenderingContext;
        },
    } satisfies LiveRenderer;
    const pass = (calls: number, triangles: number) => {
        if (renderer.info.autoReset) renderer.info.reset();
        render.calls += calls;
        render.triangles += triangles;
    };
    return { renderer, pass, asked: () => asked };
}

const NONE: ReadonlySet<LiveRenderer> = new Set();

describe('PerformanceSampler', () => {
    it('reads nothing before two frames, then the rate and frame time of a 2D scene, with no 3D view', () => {
        const sampler = new PerformanceSampler();
        expect(sampler.read()).toBeNull();
        sampler.frame(0, NONE);
        expect(sampler.read()).toBeNull();
        for (let i = 1; i <= 100; i += 1) sampler.frame(i * 20, NONE);
        const reading = sampler.read()!;
        expect(reading.fps).toBeCloseTo(50);
        expect(reading.frameMs).toBeCloseTo(20);
        expect(reading.lowFps).toBeCloseTo(50);
        expect(reading.view).toBeNull();
    });

    it('smooths the rate over the last second, and the 1% low remembers one slow frame for five', () => {
        const sampler = new PerformanceSampler();
        let now = 0;
        const run = (frames: number, ms: number) => {
            for (let i = 0; i < frames; i += 1) sampler.frame((now += ms), NONE);
        };
        run(100, 10);
        run(1, 200);
        run(200, 10);
        expect(sampler.read()!.fps).toBeCloseTo(100);
        // 300 frames: the slowest three are the hitch and two ordinary ones.
        expect(sampler.read()!.lowFps).toBeCloseTo(1000 / ((200 + 10 + 10) / 3));
        run(500, 10);
        expect(sampler.read()!.lowFps).toBeCloseTo(100);
    });

    it('counts every pass of a frame, per drawn frame, and hands the counters back on stop', () => {
        const { renderer, pass } = fakeRenderer();
        const live = new Set<LiveRenderer>([renderer]);
        const sampler = new PerformanceSampler();
        pass(7, 700);
        sampler.frame(0, live);
        expect(renderer.info.autoReset).toBe(false);
        for (let i = 1; i <= 10; i += 1) {
            pass(10, 1000); // the shadow map
            pass(30, 5000); // the picture
            pass(2, 4); // a full-screen pass
            sampler.frame(i * 16, live);
        }
        expect(sampler.read()!.view).toEqual({ triangles: 6004, drawCalls: 42, width: 1280, height: 720, gpu: 'Mali-G78' });
        // A refresh no frame landed in keeps the last counts, never a 0.
        expect(sampler.read()!.view!.triangles).toBe(6004);
        sampler.stop();
        expect(renderer.info.autoReset).toBe(true);
        expect(sampler.read()).toBeNull();
    });

    it('under a frame rate cap, counts the frames the view drew', () => {
        const { renderer, pass } = fakeRenderer();
        const live = new Set<LiveRenderer>([renderer]);
        const sampler = new PerformanceSampler();
        for (let i = 0; i <= 120; i += 1) {
            if (i % 2) pass(5, 500);
            sampler.frame(i * 10, live);
        }
        const reading = sampler.read()!;
        expect(reading.fps).toBeCloseTo(50);
        expect(reading.view).toMatchObject({ drawCalls: 5, triangles: 500 });
    });

    it('says there is no 3D view once it is gone, or has stopped drawing', () => {
        const { renderer, pass } = fakeRenderer();
        const live = new Set<LiveRenderer>([renderer]);
        const sampler = new PerformanceSampler();
        let now = 0;
        const step = (draw: boolean) => {
            if (draw) pass(5, 500);
            sampler.frame((now += 16), live);
        };
        for (let i = 0; i < 20; i += 1) step(true);
        expect(sampler.read()!.view).not.toBeNull();
        for (let i = 0; i < 100; i += 1) step(false);
        expect(sampler.read()!.view).toBeNull();
        for (let i = 0; i < 20; i += 1) step(true);
        expect(sampler.read()!.view).not.toBeNull();
        live.clear();
        for (let i = 0; i < 3; i += 1) step(false);
        expect(sampler.read()!.view).toBeNull();
    });

    it('forgets the gap of a hidden page, and asks the context for its card once', () => {
        const { renderer, pass, asked } = fakeRenderer();
        const live = new Set<LiveRenderer>([renderer]);
        const sampler = new PerformanceSampler();
        for (let i = 0; i < 5; i += 1) {
            pass(1, 1);
            sampler.frame(i * 16, live);
        }
        sampler.read();
        sampler.restart();
        for (let i = 0; i < 5; i += 1) {
            pass(1, 1);
            sampler.frame(60_000 + i * 16, live);
        }
        expect(sampler.read()!.lowFps).toBeCloseTo(62.5);
        expect(asked()).toBe(1);
    });
});

describe('gpuName', () => {
    it('takes the card out of an ANGLE string, and leaves any other string alone', () => {
        expect(gpuName('ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 (0x00002484) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('NVIDIA GeForce RTX 3070');
        expect(gpuName('ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)')).toBe('ANGLE Metal Renderer: Apple M1');
        expect(gpuName('Mali-G78')).toBe('Mali-G78');
        expect(gpuName('')).toBe('');
    });
});
