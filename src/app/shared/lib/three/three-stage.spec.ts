import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

import { LIVE_RENDERERS } from '../graphics/graphics-settings';
import type { ThreeQuality } from './three-quality.service';
import { ThreeStage, type ThreeStageOptions } from './three-stage';

/** The GPU fake: what the stage asks of a `WebGLRenderer`, recorded. */
function fakeRenderer() {
    const pixelRatio = { value: 1 };
    const css = { width: 1, height: 1 };
    const renderer = {
        outputColorSpace: '' as string,
        render: vi.fn<(scene: THREE.Scene, camera: THREE.Camera) => void>(),
        dispose: vi.fn(),
        forceContextLoss: vi.fn(),
        renderLists: { dispose: vi.fn() },
        setPixelRatio: vi.fn((ratio: number) => { pixelRatio.value = ratio; }),
        setSize: vi.fn((width: number, height: number) => { css.width = width; css.height = height; }),
        getDrawingBufferSize: (target: THREE.Vector2) =>
            target.set(Math.floor(css.width * pixelRatio.value), Math.floor(css.height * pixelRatio.value)),
        info: { render: { calls: 7 } },
    };
    return renderer;
}

type FakeRenderer = ReturnType<typeof fakeRenderer>;

/** The headless seam: the real loop, bench and sizing over the fake. */
class HeadlessStage extends ThreeStage {
    /** Field initialisers run after `super()`, so the next fake is handed over on the class. */
    static next: FakeRenderer = fakeRenderer();

    protected override createRenderer(): THREE.WebGLRenderer {
        return HeadlessStage.next as unknown as THREE.WebGLRenderer;
    }

    get gpu(): FakeRenderer {
        return this.renderer as unknown as FakeRenderer;
    }
}

const CAPS: Readonly<Record<ThreeQuality, number>> = { full: 2, light: 1 };

function options(overrides: Partial<ThreeStageOptions> = {}): ThreeStageOptions {
    return {
        camera: new THREE.PerspectiveCamera(),
        draw: vi.fn(),
        onFrameError: vi.fn(),
        onContextLost: vi.fn(),
        maxDevicePixelRatio: CAPS,
        quality: 'full',
        ...overrides,
    };
}

function stage(overrides: Partial<ThreeStageOptions> = {}, canvas = document.createElement('canvas')): HeadlessStage {
    HeadlessStage.next = fakeRenderer();
    return new HeadlessStage(canvas, options(overrides));
}

describe('ThreeStage — the GPU boundary', () => {
    it('renders through the protected seam, in sRGB', () => {
        const subject = stage();
        try {
            expect(subject.gpu).toBe(HeadlessStage.next);
            expect(subject.gpu.outputColorSpace).toBe(THREE.SRGBColorSpace);
        } finally {
            subject.dispose();
        }
    });

    it("prefers an owner's own seam over its own", () => {
        const owners = fakeRenderer();
        const createRenderer = vi.fn(() => owners as unknown as THREE.WebGLRenderer);
        const canvas = document.createElement('canvas');
        const subject = stage({ createRenderer }, canvas);
        try {
            expect(createRenderer).toHaveBeenCalledExactlyOnceWith(canvas);
            expect(subject.renderer).toBe(owners);
        } finally {
            subject.dispose();
        }
    });

    it('frees the context and takes no listener when the renderer cannot be set up', () => {
        const failure = new Error('no sRGB');
        const broken = fakeRenderer();
        Object.defineProperty(broken, 'outputColorSpace', { set: () => { throw failure; } });
        const canvas = document.createElement('canvas');
        const listen = vi.spyOn(canvas, 'addEventListener');
        expect(() => new ThreeStage(canvas, options({ createRenderer: () => broken as unknown as THREE.WebGLRenderer }))).toThrow(failure);
        expect(broken.dispose).toHaveBeenCalledOnce();
        expect(broken.renderLists.dispose).toHaveBeenCalledOnce();
        expect(broken.forceContextLoss).toHaveBeenCalledOnce();
        expect(listen).not.toHaveBeenCalled();
    });
});

describe('ThreeStage — the frame loop', () => {
    let callbacks: FrameRequestCallback[];
    let raf: MockInstance<typeof requestAnimationFrame>;
    let cancel: MockInstance<typeof cancelAnimationFrame>;
    let clock: MockInstance<typeof performance.now>;

    beforeEach(() => {
        callbacks = [];
        raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(frame => {
            callbacks.push(frame);
            return callbacks.length;
        });
        cancel = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);
        clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
    });

    afterEach(() => {
        raf.mockRestore();
        cancel.mockRestore();
        clock.mockRestore();
    });

    it('draws, then renders the scene through the camera, and asks for the next frame after', () => {
        const order: string[] = [];
        const camera = new THREE.PerspectiveCamera();
        const draw = vi.fn(() => { order.push('draw'); });
        const subject = stage({ camera, draw });
        subject.gpu.render.mockImplementation(() => { order.push('render'); });
        try {
            subject.start();
            subject.start();
            expect(callbacks).toHaveLength(1);
            callbacks[0]!(1016);
            expect(order).toEqual(['draw', 'render']);
            expect(subject.gpu.render).toHaveBeenCalledExactlyOnceWith(subject.scene, camera);
            expect(draw).toHaveBeenCalledExactlyOnceWith(0.016, 1016);
            expect(subject.frameCount()).toBe(1);
            expect(callbacks).toHaveLength(2);
        } finally {
            subject.dispose();
        }
    });

    it('draws at once when asked, due or not, in place of the frame that was coming', () => {
        const draw = vi.fn();
        const subject = stage({ draw, frameDue: () => false });
        try {
            subject.redraw();
            expect(draw).not.toHaveBeenCalled();
            subject.start();
            subject.redraw();
            expect(draw).toHaveBeenCalledOnce();
            expect(cancel).toHaveBeenCalledWith(1);
            expect(callbacks).toHaveLength(2);
        } finally {
            subject.dispose();
        }
    });

    it('clamps a long gap to 0.1 s and a clock that ran backwards to 0', () => {
        const draw = vi.fn();
        const subject = stage({ draw });
        try {
            subject.start();
            callbacks[0]!(6000);
            callbacks[1]!(5000);
            expect(draw.mock.calls.map(([dt]) => dt)).toEqual([0.1, 0]);
        } finally {
            subject.dispose();
        }
    });

    it('skips draw, render and the count on a frame not due, and the next drawn frame takes its seconds', () => {
        const draw = vi.fn();
        const due = [true, false, true];
        const frameDue = vi.fn((_nowMs: number) => due.shift() ?? true);
        const subject = stage({ draw, frameDue });
        try {
            subject.start();
            callbacks[0]!(1016);
            callbacks[1]!(1032);
            // An early frame still asks for the next one.
            expect(callbacks).toHaveLength(3);
            callbacks[2]!(1048);
            expect(frameDue.mock.calls.map(([now]) => now)).toEqual([1016, 1032, 1048]);
            expect(draw.mock.calls.map(([dt, now]) => [dt, now])).toEqual([[0.016, 1016], [0.032, 1048]]);
            expect(subject.gpu.render).toHaveBeenCalledTimes(2);
            expect(subject.frameCount()).toBe(2);
        } finally {
            subject.dispose();
        }
    });

    it("hands the frame's render to the owner's own after draw (a post chain), and renders nothing itself", () => {
        const order: string[] = [];
        const draw = vi.fn(() => order.push('draw'));
        const render = vi.fn((_dt: number) => order.push('render'));
        const subject = stage({ draw, render });
        try {
            subject.start();
            callbacks[0]!(1016);
            expect(order).toEqual(['draw', 'render']);
            expect(render).toHaveBeenCalledExactlyOnceWith(0.016);
            expect(subject.gpu.render).not.toHaveBeenCalled();
            expect(subject.frameCount()).toBe(1);
        } finally {
            subject.dispose();
        }
    });

    it('hands a throw from frameDue to onFrameError like one from draw', () => {
        const failure = new Error('gate threw');
        const onFrameError = vi.fn();
        const draw = vi.fn();
        const subject = stage({ draw, frameDue: () => { throw failure; }, onFrameError });
        try {
            subject.start();
            expect(() => callbacks[0]!(1016)).not.toThrow();
            expect(onFrameError).toHaveBeenCalledExactlyOnceWith(failure);
            expect(draw).not.toHaveBeenCalled();
            expect(callbacks).toHaveLength(1);
        } finally {
            subject.dispose();
        }
    });

    it('hands a throw to onFrameError once, counts no frame and asks for no further one', () => {
        const failure = new Error('frame threw');
        let fail = false;
        const onFrameError = vi.fn();
        const subject = stage({ draw: () => { if (fail) throw failure; }, onFrameError });
        try {
            subject.start();
            callbacks[0]!(1016);
            fail = true;
            expect(() => callbacks[1]!(1032)).not.toThrow();
            expect(onFrameError).toHaveBeenCalledExactlyOnceWith(failure);
            expect(callbacks).toHaveLength(2);
            expect(subject.frameCount()).toBe(1);
            expect(subject.gpu.render).toHaveBeenCalledOnce();
        } finally {
            subject.dispose();
        }
    });

    it('stops on dispose: the frame is cancelled, a late one draws nothing, and start does nothing', () => {
        const draw = vi.fn();
        const subject = stage({ draw });
        subject.start();
        subject.dispose();
        expect(cancel).toHaveBeenCalledWith(1);
        callbacks[0]!(1016);
        subject.start();
        expect(draw).not.toHaveBeenCalled();
        expect(callbacks).toHaveLength(1);
    });
});

describe('ThreeStage — benches', () => {
    async function sample(
        check: (subject: HeadlessStage, next: (ms: number) => void) => Promise<void>,
        overrides: Partial<ThreeStageOptions> = {},
    ) {
        vi.useFakeTimers();
        let now = 0;
        let callback: FrameRequestCallback | undefined;
        const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
        const raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(frame => {
            callback = frame;
            return 1;
        });
        const cancel = vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined);
        const subject = stage(overrides);
        subject.resize(640, 360, 1);
        try {
            subject.start();
            await check(subject, ms => {
                now += ms;
                // Expire windows before delivering the next rendered frame.
                vi.advanceTimersByTime(ms);
                callback!(now);
            });
        } finally {
            subject.dispose();
            raf.mockRestore();
            cancel.mockRestore();
            clock.mockRestore();
            vi.useRealTimers();
        }
    }

    it('keeps several windows open at once, each counting its own frames', async () => {
        await sample(async (subject, next) => {
            const longDone = vi.fn();
            const shortDone = vi.fn();
            const long = subject.bench(2000).then(longDone);
            next(100);
            const short = subject.bench(300).then(shortDone);
            next(100);
            next(100);
            next(100);
            await Promise.resolve();
            expect(shortDone).toHaveBeenCalledExactlyOnceWith({
                frames: 2, fps: 6.7, bufferPx: { width: 640, height: 360 }, drawCalls: 7,
            });
            expect(longDone).not.toHaveBeenCalled();
            next(1600);
            await Promise.all([long, short]);
            expect(longDone).toHaveBeenCalledExactlyOnceWith({
                frames: 4, fps: 2, bufferPx: { width: 640, height: 360 }, drawCalls: 7,
            });
            expect(vi.getTimerCount()).toBe(0);
        });
    });

    it('counts only the frames that were due', async () => {
        let tick = 0;
        await sample(async (subject, next) => {
            const done = subject.bench(400);
            for (let i = 0; i < 4; i++) next(100);
            expect(await done).toMatchObject({ frames: 2, fps: 5 });
            expect(subject.frameCount()).toBe(2);
        }, { frameDue: () => tick++ % 2 === 0 });
    });

    it('settles every open window with null on dispose, and a bench after it is null at once', async () => {
        await sample(async (subject, next) => {
            const completed = subject.bench(100);
            next(50);
            next(50);
            const result = await completed;
            expect(result?.frames).toBe(1);
            const auto = subject.bench(2000);
            const probe = subject.bench(300);
            next(50);
            subject.dispose();
            subject.dispose();
            expect(await Promise.all([auto, probe])).toEqual([null, null]);
            expect(await subject.bench(300)).toBeNull();
            expect(vi.getTimerCount()).toBe(0);
            expect(await completed).toBe(result);
        });
    });
});

describe('ThreeStage — size and the density cap per quality', () => {
    it('caps the pixel ratio at the quality\'s ceiling, sizes in CSS px and reads the buffer into the viewport', () => {
        const subject = stage();
        try {
            expect(subject.resize(1920, 1080, 3)).toEqual({ width: 1920, height: 1080, dpr: 3, cssWidth: 640, cssHeight: 360 });
            expect(subject.gpu.setPixelRatio).toHaveBeenLastCalledWith(2);
            expect(subject.gpu.setSize).toHaveBeenLastCalledWith(640, 360, false);
            expect(subject.viewport.toArray()).toEqual([1280, 720]);
            // Under the cap, the device's own density.
            subject.resize(1000, 500, 1.5);
            expect(subject.gpu.setPixelRatio).toHaveBeenLastCalledWith(1.5);
        } finally {
            subject.dispose();
        }
    });

    it('re-sizes at the new cap when the quality changes, and not when it stays', () => {
        const subject = stage();
        try {
            subject.resize(1920, 1080, 3);
            subject.setQuality('light');
            expect(subject.quality).toBe('light');
            expect(subject.gpu.setPixelRatio).toHaveBeenLastCalledWith(1);
            expect(subject.viewport.toArray()).toEqual([640, 360]);
            subject.setQuality('light');
            expect(subject.gpu.setPixelRatio).toHaveBeenCalledTimes(2);
            subject.setQuality('full');
            expect(subject.gpu.setPixelRatio).toHaveBeenLastCalledWith(2);
        } finally {
            subject.dispose();
        }
    });

    it('starts at the quality it was given, and a quality before any size waits for the first', () => {
        const subject = stage({ quality: 'light' });
        try {
            subject.setQuality('full');
            expect(subject.gpu.setPixelRatio).not.toHaveBeenCalled();
            subject.resize(800, 600, 2);
            expect(subject.gpu.setPixelRatio).toHaveBeenLastCalledWith(2);
        } finally {
            subject.dispose();
        }
    });

    it("draws at the owner's pixel-ratio rule over any cap, and `refit` re-reads it at the last size", () => {
        let scale = 1;
        const rule = vi.fn((dpr: number) => Math.min(dpr, 2) * scale);
        const subject = stage({ pixelRatio: rule });
        try {
            expect(subject.refit()).toBeNull();
            subject.resize(1920, 1080, 3);
            expect(rule).toHaveBeenLastCalledWith(3, 'full', 640 * 360);
            expect(subject.gpu.setPixelRatio).toHaveBeenLastCalledWith(2);
            // The rule's inputs move (a new preset's render scale): the buffer follows on refit.
            scale = 0.75;
            expect(subject.refit()).toEqual({ width: 1920, height: 1080, dpr: 3, cssWidth: 640, cssHeight: 360 });
            expect(subject.gpu.setPixelRatio).toHaveBeenLastCalledWith(1.5);
            expect(subject.viewport.toArray()).toEqual([960, 540]);
            // A rule that answers nonsense draws at 1, never at 0 or NaN.
            scale = Number.NaN;
            subject.refit();
            expect(subject.gpu.setPixelRatio).toHaveBeenLastCalledWith(1);
        } finally {
            subject.dispose();
        }
    });

    it('draws at the device density with neither a cap nor a rule', () => {
        const subject = stage({ maxDevicePixelRatio: undefined });
        try {
            subject.resize(1920, 1080, 3);
            expect(subject.gpu.setPixelRatio).toHaveBeenLastCalledWith(3);
        } finally {
            subject.dispose();
        }
    });

    it('treats a missing or sub-1 density as 1, and sizes nothing for an empty box or after dispose', () => {
        const subject = stage();
        expect(subject.resize(800, 600, Number.NaN)?.dpr).toBe(1);
        expect(subject.resize(800, 600, 0.5)?.cssWidth).toBe(800);
        expect(subject.resize(0, 600, 2)).toBeNull();
        expect(subject.resize(800, -1, 2)).toBeNull();
        expect(subject.size?.width).toBe(800);
        subject.dispose();
        expect(subject.resize(800, 600, 2)).toBeNull();
        expect(subject.gpu.setSize).toHaveBeenCalledTimes(2);
    });
});

describe('ThreeStage — context loss and dispose', () => {
    it('prevents the lost context\'s default and tells the owner; after dispose it listens no more', () => {
        const onContextLost = vi.fn();
        const canvas = document.createElement('canvas');
        const subject = stage({ onContextLost }, canvas);
        const lost = new Event('webglcontextlost', { cancelable: true });
        canvas.dispatchEvent(lost);
        expect(lost.defaultPrevented).toBe(true);
        expect(onContextLost).toHaveBeenCalledOnce();
        subject.dispose();
        canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
        expect(onContextLost).toHaveBeenCalledOnce();
    });

    it('frees the renderer, its render lists, the context and the scene, once', () => {
        const subject = stage();
        subject.scene.add(new THREE.Object3D());
        expect(subject.isDisposed).toBe(false);
        subject.dispose();
        subject.dispose();
        expect(subject.isDisposed).toBe(true);
        expect(subject.gpu.dispose).toHaveBeenCalledOnce();
        expect(subject.gpu.renderLists.dispose).toHaveBeenCalledOnce();
        expect(subject.gpu.forceContextLoss).toHaveBeenCalledOnce();
        expect(subject.scene.children).toEqual([]);
    });

    it("is one of the live renderers the performance overlay reads, from its build to its disposal", () => {
        const subject = stage();
        expect(LIVE_RENDERERS.has(subject.renderer)).toBe(true);
        subject.dispose();
        expect(LIVE_RENDERERS.has(subject.renderer)).toBe(false);
    });

    it('disposes a headless renderer that carries no render lists', () => {
        const bare: Partial<FakeRenderer> = fakeRenderer();
        delete bare.renderLists;
        const subject = new ThreeStage(document.createElement('canvas'), options({ createRenderer: () => bare as unknown as THREE.WebGLRenderer }));
        expect(() => subject.dispose()).not.toThrow();
        expect(bare.forceContextLoss).toHaveBeenCalledOnce();
    });
});
