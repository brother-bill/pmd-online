import { describe, expect, it } from 'vitest';

import { GRAPHICS } from '../../config/graphics.config';
import {
    DEFAULT_GRAPHICS_LIMITS, GRAPHICS_MODES, GRAPHICS_PRESET_ORDER, GraphicsFpsWatchdog, GraphicsFrameCap, GraphicsFrameProbe,
    detectGraphicsDevice, graphicsForQuality, graphicsPixelRatio, graphicsPreset, guessGraphicsPreset, parseGraphicsLimits,
    parseGraphicsSettings, probeGraphicsPreset, readGpuRenderer, stepDownGraphicsPreset, tierForTextureSize, withGraphicsControl,
} from './graphics-settings';

/**
 * The video settings (#3531): the camp vertical slice's preset table, value
 * for value, and Auto's guess and probe.
 */

describe('graphics presets', () => {
    it('are the slice\'s table', () => {
        const row = (preset: Parameters<typeof graphicsPreset>[0]) => {
            const s = graphicsPreset(preset);
            return [s.modelTier, s.textureSize, s.shadowMapSize, s.ambientOcclusion, s.bloom, s.foliageDensity, s.drawDistance, s.renderScale, s.impostorFrom];
        };
        expect(row('low')).toEqual(['phone', 512, 0, false, false, 0.35, 45, 0.75, 22]);
        expect(row('medium')).toEqual(['phone', 512, 1024, false, true, 0.6, 65, 1, 30]);
        expect(row('high')).toEqual(['desktop', 1024, 2048, true, true, 0.85, 90, 1, 40]);
        expect(row('ultra')).toEqual(['high', 2048, 4096, true, true, 1, 130, 1.5, 70]);
        expect(GRAPHICS_PRESET_ORDER).toEqual(['low', 'medium', 'high', 'ultra']);
    });

    it('bridge today\'s two-step quality: Full is High, Light is Low', () => {
        expect(graphicsForQuality('full')).toBe(graphicsPreset('high'));
        expect(graphicsForQuality('light')).toBe(graphicsPreset('low'));
    });

    it('scale the device pixel ratio, clamped to 2 first', () => {
        expect(graphicsPixelRatio(graphicsPreset('high'), 3)).toBe(2);
        expect(graphicsPixelRatio(graphicsPreset('ultra'), 3)).toBe(3);
        expect(graphicsPixelRatio(graphicsPreset('low'), 1)).toBe(0.75);
        expect(graphicsPixelRatio(graphicsPreset('high'), Number.NaN)).toBe(1);
        expect(GRAPHICS.maxDevicePixelRatio).toBe(2);
    });
});

describe('Auto', () => {
    it('guesses from the GPU string and the memory', () => {
        expect(guessGraphicsPreset({ gpu: 'Google SwiftShader', mobile: false })).toBe('low');
        expect(guessGraphicsPreset({ gpu: 'llvmpipe (LLVM 15.0.7, 256 bits)', mobile: false })).toBe('low');
        expect(guessGraphicsPreset({ gpu: 'Mali-G78', memoryGb: 8, mobile: true })).toBe('medium');
        expect(guessGraphicsPreset({ gpu: 'Adreno (TM) 610', memoryGb: 4, mobile: true })).toBe('low');
        expect(guessGraphicsPreset({ gpu: '', memoryGb: 4, mobile: true })).toBe('low');
        expect(guessGraphicsPreset({ gpu: 'Apple GPU', memoryGb: 6, mobile: false })).toBe('medium');
        expect(guessGraphicsPreset({ gpu: 'Intel(R) UHD Graphics 620', mobile: false })).toBe('medium');
        expect(guessGraphicsPreset({ gpu: 'NVIDIA GeForce RTX 3070', memoryGb: 8, mobile: false })).toBe('ultra');
        expect(guessGraphicsPreset({ gpu: 'NVIDIA GeForce RTX 3070', memoryGb: 4, mobile: false })).toBe('high');
        expect(guessGraphicsPreset({ gpu: 'NVIDIA GeForce GTX 1060', memoryGb: 8, mobile: false })).toBe('high');
        expect(guessGraphicsPreset({ gpu: 'NVIDIA GeForce GTX 1660', memoryGb: 8, mobile: false })).toBe('ultra');
        // A browser that hides its memory counts as 8 GB.
        expect(guessGraphicsPreset({ gpu: 'AMD Radeon RX 6600', mobile: false })).toBe('ultra');
        expect(guessGraphicsPreset({ gpu: 'ANGLE (Unknown)', mobile: false })).toBe('high');
    });

    it('steps once after its probe: down under 38 fps, up over 58 on 8 GB, never past the ends', () => {
        expect(probeGraphicsPreset('high', 30, {})).toBe('medium');
        expect(probeGraphicsPreset('low', 10, {})).toBe('low');
        expect(probeGraphicsPreset('high', 60, { memoryGb: 8 })).toBe('ultra');
        expect(probeGraphicsPreset('high', 60, { memoryGb: 4 })).toBe('high');
        expect(probeGraphicsPreset('ultra', 120, { memoryGb: 16 })).toBe('ultra');
        expect(probeGraphicsPreset('medium', 45, { memoryGb: 8 })).toBe('medium');
    });

    it('reads the unmasked GPU string, or nothing where it is hidden', () => {
        const UNMASKED = 0x9246;
        const gl = (ext: unknown, value: unknown) =>
            ({ getExtension: () => ext, getParameter: () => value }) as unknown as Pick<WebGLRenderingContext, 'getExtension' | 'getParameter'>;
        expect(readGpuRenderer(gl({ UNMASKED_RENDERER_WEBGL: UNMASKED }, 'Mali-G78'))).toBe('Mali-G78');
        expect(readGpuRenderer(gl(null, 'ignored'))).toBe('');
        expect(readGpuRenderer(gl({ UNMASKED_RENDERER_WEBGL: UNMASKED }, null))).toBe('');
    });
});

describe('the caps beside the preset', () => {
    it('clamp the device pixel ratio to the player\'s cap before the render scale', () => {
        expect(graphicsPixelRatio(graphicsPreset('high'), 3, 1)).toBe(1);
        expect(graphicsPixelRatio(graphicsPreset('ultra'), 3, 1.5)).toBe(2.25);
        expect(graphicsPixelRatio(graphicsPreset('low'), 1, 2)).toBe(0.75);
        expect(DEFAULT_GRAPHICS_LIMITS).toEqual({ devicePixelRatioCap: 2, fpsCap: 0 });
    });

    it('read back as one of their choices, else the default', () => {
        expect(parseGraphicsLimits({ devicePixelRatioCap: 1.5, fpsCap: 30 })).toEqual({ devicePixelRatioCap: 1.5, fpsCap: 30 });
        expect(parseGraphicsLimits({ devicePixelRatioCap: 7, fpsCap: 144 })).toEqual(DEFAULT_GRAPHICS_LIMITS);
        expect(parseGraphicsLimits('nonsense')).toEqual(DEFAULT_GRAPHICS_LIMITS);
        expect(GRAPHICS.controls.fpsCaps).toEqual([30, 60, 0]);
    });
});

describe('Custom: one Advanced control off a preset', () => {
    it('lists every preset as a point of the controls, so a preset can always be shown', () => {
        for (const preset of GRAPHICS_PRESET_ORDER) {
            const row = graphicsPreset(preset);
            expect(GRAPHICS.controls.textureSizes.map(t => t.size), preset).toContain(row.textureSize);
            expect(GRAPHICS.controls.shadowMapSizes, preset).toContain(row.shadowMapSize);
            for (const control of ['foliageDensity', 'drawDistance', 'renderScale'] as const) {
                const range = GRAPHICS.controls[control];
                expect(row[control], `${preset} ${control}`).toBeGreaterThanOrEqual(range.min);
                expect(row[control], `${preset} ${control}`).toBeLessThanOrEqual(range.max);
                expect(withGraphicsControl(row, control, row[control])[control], `${preset} ${control} sits on a step`).toBe(row[control]);
            }
        }
        expect(GRAPHICS_MODES).toEqual(['auto', 'low', 'medium', 'high', 'ultra', 'custom']);
    });

    it('moves the model tier with the texture size', () => {
        const high = graphicsPreset('high');
        expect(withGraphicsControl(high, 'textureSize', 512)).toMatchObject({ textureSize: 512, modelTier: 'phone' });
        expect(withGraphicsControl(high, 'textureSize', 2048)).toMatchObject({ textureSize: 2048, modelTier: 'high' });
        expect(withGraphicsControl(high, 'textureSize', 900)).toMatchObject({ textureSize: 1024, modelTier: 'desktop' });
        expect(tierForTextureSize(4096)).toEqual({ size: 2048, tier: 'high' });
    });

    it('holds each value to its control: the nearest shadow map, a range clamped and on its step', () => {
        const high = graphicsPreset('high');
        expect(withGraphicsControl(high, 'shadowMapSize', 3000).shadowMapSize).toBe(2048);
        expect(withGraphicsControl(high, 'shadowMapSize', 65536).shadowMapSize).toBe(4096);
        expect(withGraphicsControl(high, 'foliageDensity', 0.01).foliageDensity).toBe(0.35);
        expect(withGraphicsControl(high, 'foliageDensity', 0.72).foliageDensity).toBe(0.7);
        expect(withGraphicsControl(high, 'renderScale', 3).renderScale).toBe(1.5);
        expect(withGraphicsControl(high, 'renderScale', 0.5).renderScale).toBe(0.5);
        expect(withGraphicsControl(high, 'renderScale', Number.NaN).renderScale).toBe(1);
        expect(withGraphicsControl(high, 'ambientOcclusion', false)).toEqual({ ...high, ambientOcclusion: false });
        expect(withGraphicsControl(high, 'bloom', false).bloom).toBe(false);
    });

    it('pulls the impostor distance in to a shorter draw distance, never out', () => {
        const ultra = graphicsPreset('ultra');
        expect(withGraphicsControl(ultra, 'drawDistance', 50)).toMatchObject({ drawDistance: 50, impostorFrom: 50 });
        expect(withGraphicsControl(graphicsPreset('low'), 'drawDistance', 130)).toMatchObject({ drawDistance: 130, impostorFrom: 22 });
    });

    it('reads a stored row back held to the controls, the fallback\'s value for anything unreadable', () => {
        const high = graphicsPreset('high');
        expect(parseGraphicsSettings({ ...graphicsPreset('ultra') }, high)).toEqual(graphicsPreset('ultra'));
        expect(parseGraphicsSettings({ shadowMapSize: 65536, foliageDensity: 'lots', bloom: 'yes', textureSize: 512 }, high))
            .toEqual({ ...high, shadowMapSize: 4096, textureSize: 512, modelTier: 'phone' });
        expect(parseGraphicsSettings(null, high)).toBeNull();
        expect(parseGraphicsSettings([1, 2], high)).toBeNull();
    });

    it('steps one preset down, and stays at Low', () => {
        expect(stepDownGraphicsPreset('ultra')).toBe('high');
        expect(stepDownGraphicsPreset('medium')).toBe('low');
        expect(stepDownGraphicsPreset('low')).toBe('low');
    });
});

describe('Auto\'s inputs', () => {
    it('reads the memory and the kind of device off navigator, and a phone-sized screen counts as a phone', () => {
        const desktop = { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', deviceMemory: 16 };
        expect(detectGraphicsDevice('NVIDIA GeForce RTX 4070', desktop, false)).toEqual({ gpu: 'NVIDIA GeForce RTX 4070', memoryGb: 16, mobile: false });
        expect(detectGraphicsDevice('', desktop, true).mobile).toBe(true);
        expect(detectGraphicsDevice('', { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile' }, false))
            .toEqual({ gpu: '', mobile: true });
        expect(detectGraphicsDevice('', { userAgentData: { mobile: true } }, false).mobile).toBe(true);
        expect(detectGraphicsDevice('', { deviceMemory: 'eight' }, false)).toEqual({ gpu: '', mobile: false });
        expect(detectGraphicsDevice('', undefined, false)).toEqual({ gpu: '', mobile: false });
    });

    it('a small screen with a desktop GPU string still guesses as a phone', () => {
        const device = detectGraphicsDevice('Intel(R) Iris(R) Xe Graphics', { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', deviceMemory: 4 }, true);
        expect(guessGraphicsPreset(device)).toBe('low');
    });

    it('takes every software renderer the graphics notice knows as Low', () => {
        for (const gpu of ['Google SwiftShader', 'llvmpipe', 'softpipe', 'Microsoft Basic Render Driver']) {
            expect(guessGraphicsPreset({ gpu, mobile: false }), gpu).toBe('low');
        }
    });
});

describe('GraphicsFrameProbe', () => {
    it('times frames 20 to 80 of what it is fed, and answers once', () => {
        const probe = new GraphicsFrameProbe();
        const answers: number[] = [];
        for (let n = 1; n <= 100; n++) {
            // A long first frame (the build) is outside the window.
            const fps = probe.frame(n === 1 ? 0 : 2000 + n * 25);
            if (fps !== null) answers.push(fps);
        }
        expect(answers).toHaveLength(1);
        expect(answers[0]).toBeCloseTo(40, 6);
        expect(probe.finished).toBe(true);
        expect(GRAPHICS.probe).toMatchObject({ fromFrame: 20, toFrame: 80 });
    });
});

describe('GraphicsFpsWatchdog', () => {
    const feed = (dog: GraphicsFpsWatchdog, from: number, ms: number, step: number): { fired: number[]; at: number } => {
        const fired: number[] = [];
        let at = from;
        for (; at < from + ms; at += step) if (dog.frame(at)) fired.push(at);
        return { fired, at };
    };

    it('fires once the view has held under 45 fps for ten seconds, then starts over', () => {
        const dog = new GraphicsFpsWatchdog();
        const { fired } = feed(dog, 0, 25_000, 1000 / 30);
        expect(fired).toHaveLength(2);
        expect(fired[0]).toBeGreaterThanOrEqual(GRAPHICS.watchdog.forMs);
        expect(fired[0]).toBeLessThan(GRAPHICS.watchdog.forMs + 1100);
        expect(fired[1] - fired[0]).toBeGreaterThanOrEqual(GRAPHICS.watchdog.forMs);
        expect(GRAPHICS.watchdog).toMatchObject({ belowFps: 45, forMs: 10_000 });
    });

    it('never fires at 60 fps, and one smooth second resets the count', () => {
        const dog = new GraphicsFpsWatchdog();
        expect(feed(dog, 0, 30_000, 1000 / 60).fired).toEqual([]);
        const slow = feed(dog, 30_000, 8_000, 1000 / 30);
        const smooth = feed(dog, slow.at, 1_500, 1000 / 60);
        expect(feed(dog, smooth.at, 8_000, 1000 / 30).fired).toEqual([]);
    });

    it('starts again after a gap (a hidden tab) rather than counting it as slowness', () => {
        const dog = new GraphicsFpsWatchdog();
        const first = feed(dog, 0, 6_000, 1000 / 30);
        // A five-second gap, then six more slow seconds: neither stretch is ten on its own.
        expect(feed(dog, first.at + 5_000, 6_000, 1000 / 30).fired).toEqual([]);
    });

    it('sleeps under an fps cap at or below its threshold', () => {
        expect(GraphicsFpsWatchdog.watches(0)).toBe(true);
        expect(GraphicsFpsWatchdog.watches(60)).toBe(true);
        expect(GraphicsFpsWatchdog.watches(30)).toBe(false);
        expect(GraphicsFpsWatchdog.watches(45)).toBe(false);
    });
});

describe('GraphicsFrameCap', () => {
    const drawn = (cap: GraphicsFrameCap, hz: number, seconds: number, jitterMs = 0): number => {
        let count = 0;
        for (let n = 0; n < hz * seconds; n++) {
            const at = (n * 1000) / hz + (n % 2 ? jitterMs : -jitterMs);
            if (cap.due(at)) count += 1;
        }
        return count;
    };

    it('draws every tick with no cap', () => {
        expect(drawn(new GraphicsFrameCap(0), 60, 2)).toBe(120);
    });

    it('holds a 30 cap on 60 Hz and 144 Hz displays, and a 60 cap on 60 Hz with jitter', () => {
        expect(drawn(new GraphicsFrameCap(30), 60, 2)).toBe(60);
        expect(Math.abs(drawn(new GraphicsFrameCap(30), 144, 2) - 60)).toBeLessThanOrEqual(2);
        expect(drawn(new GraphicsFrameCap(60), 60, 2, 1.5)).toBe(120);
        expect(Math.abs(drawn(new GraphicsFrameCap(60), 120, 2) - 120)).toBeLessThanOrEqual(2);
    });

    it('starts the count again after falling behind, rather than drawing a burst', () => {
        const cap = new GraphicsFrameCap(30);
        expect(cap.due(0)).toBe(true);
        expect(cap.due(500)).toBe(true);
        expect(cap.due(510)).toBe(false);
        expect(cap.due(533.4)).toBe(true);
        cap.setFps(0);
        expect(cap.due(534)).toBe(true);
    });
});
