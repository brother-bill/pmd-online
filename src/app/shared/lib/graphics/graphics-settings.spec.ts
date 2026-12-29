import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';

import { GraphicsSettingsService } from '../../../core/services/graphics/graphics-settings.service';
import { GRAPHICS } from '../../config/graphics.config';
import {
    AUTO_MAX_PRESET, ambienceQualityOfPreset, capAutoGraphicsPreset, DEFAULT_GRAPHICS_LIMITS, GRAPHICS_MODES, GRAPHICS_PRESET_ORDER, GraphicsFpsWatchdog, GraphicsFrameCap, GraphicsFrameProbe,
    detectGraphicsDevice, graphicsPixelRatio, graphicsPreset, guessGraphicsPreset, isGraphicsMode, isGraphicsPreset,
    isSoftwareGraphicsDevice, parseGraphicsLimits, parseGraphicsSettings, probeGraphicsPreset, readGpuRenderer, stepDownGraphicsPreset,
    tierForTextureSize, withGraphicsControl,
} from './graphics-settings';
import type { GraphicsQuality } from './graphics-settings';
import type { ZoneAmbienceQuality } from '../zone-ambience/zone-ambience-contract';

/**
 * The video settings (#3531): the camp vertical slice's preset table, value
 * for value, and Auto's guess and probe.
 */

describe('ambienceQualityOfPreset: the 2D zone ambience\'s two steps', () => {
    it.each([['software', 'light'], ['low', 'light'], ['medium', 'full'], ['high', 'full'], ['ultra', 'full'], [null, 'full']] as const)(
        '%s draws %s', (preset, quality) => expect(ambienceQualityOfPreset(preset)).toBe(quality));

    it('speaks the zone ambience contract\'s own two steps, string for string', () => {
        expectTypeOf<GraphicsQuality>().toEqualTypeOf<ZoneAmbienceQuality>();
    });

    it('covers every preset the table has', () => {
        for (const preset of Object.keys(GRAPHICS.presets) as (keyof typeof GRAPHICS.presets)[]) {
            expect(['full', 'light']).toContain(ambienceQualityOfPreset(preset));
        }
    });
});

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

    it('leave the four player presets exactly as they were: the software row\'s levers are all at "no change"', () => {
        for (const preset of GRAPHICS_PRESET_ORDER) {
            expect(graphicsPreset(preset), preset).toMatchObject({ groundStepScale: 1, coverShare: 1, farTreeShare: 1, maxPixels: 0, plainLight: false });
        }
    });

    it('put the software row below Low: Low\'s controls, with fewer mesh trees and the three levers pulled', () => {
        const low = graphicsPreset('low');
        const software = graphicsPreset('software');
        // Every Advanced control at Low's value, so Custom from it starts where the sliders can show.
        for (const control of ['textureSize', 'shadowMapSize', 'ambientOcclusion', 'bloom', 'foliageDensity', 'drawDistance', 'renderScale'] as const) {
            expect(software[control], control).toBe(low[control]);
        }
        expect(software.impostorFrom).toBeLessThan(low.impostorFrom);
        expect(software.groundStepScale).toBeGreaterThan(1);
        expect(software.groundStepScale).toBeLessThanOrEqual(GRAPHICS.maxGroundStepScale);
        expect(software.coverShare).toBeGreaterThan(0);
        expect(software.coverShare).toBeLessThan(1);
        expect(software.farTreeShare).toBeGreaterThan(0);
        expect(software.farTreeShare).toBeLessThan(1);
        // The far forest thins; the ring round the camp stays.
        expect(software.thinTreesFrom).toBeGreaterThan(software.impostorFrom);
        expect(software.thinTreesFrom).toBeLessThan(software.drawDistance);
        expect(software.maxPixels).toBeGreaterThan(0);
        expect(software.plainLight).toBe(true);
        // A verdict, never a choice.
        expect(GRAPHICS_PRESET_ORDER).not.toContain('software');
        expect(isGraphicsPreset('software')).toBe(true);
        expect(isGraphicsMode('software')).toBe(false);
    });

    it('scale the device pixel ratio, clamped to 2 first', () => {
        expect(graphicsPixelRatio(graphicsPreset('high'), 3)).toBe(2);
        expect(graphicsPixelRatio(graphicsPreset('ultra'), 3)).toBe(3);
        expect(graphicsPixelRatio(graphicsPreset('low'), 1)).toBe(0.75);
        expect(graphicsPixelRatio(graphicsPreset('high'), Number.NaN)).toBe(1);
        expect(GRAPHICS.maxDevicePixelRatio).toBe(2);
    });

    it('draw no more pixels than the software row allows, however large the window; every other row draws them all', () => {
        const software = graphicsPreset('software');
        const pixels = (width: number, height: number) => width * height * graphicsPixelRatio(software, 1, 2, width * height) ** 2;
        expect(pixels(1920, 919)).toBeCloseTo(software.maxPixels, 3);
        expect(pixels(3840, 2160)).toBeCloseTo(software.maxPixels, 3);
        // A window it was tuned at is drawn as before.
        expect(graphicsPixelRatio(software, 1, 2, 960 * 540)).toBe(software.renderScale);
        for (const preset of GRAPHICS_PRESET_ORDER) {
            const row = graphicsPreset(preset);
            expect(graphicsPixelRatio(row, 1, 2, 3840 * 2160), preset).toBe(row.renderScale);
        }
    });

    it('draw as sharp as the player says once they move the software row\'s render scale, on the next visit too', () => {
        const sharper = withGraphicsControl(graphicsPreset('software'), 'renderScale', 1);
        expect(graphicsPixelRatio(sharper, 1, 2, 1920 * 919)).toBe(1);
        expect(parseGraphicsSettings({ ...sharper }, graphicsPreset('high'))).toEqual(sharper);
    });
});

describe('Auto', () => {
    it('knows a software rasteriser by its GPU string, and nothing else for one', () => {
        for (const gpu of [
            'Google SwiftShader',
            'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
            'llvmpipe (LLVM 15.0.7, 256 bits)',
            'softpipe',
            'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)',
        ]) {
            expect(isSoftwareGraphicsDevice({ gpu }), gpu).toBe(true);
        }
        for (const gpu of ['', 'Mali-G78', 'Apple GPU', 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'NVIDIA GeForce RTX 3070']) {
            expect(isSoftwareGraphicsDevice({ gpu }), gpu).toBe(false);
        }
    });

    it('guesses from the GPU string and the memory', () => {
        expect(guessGraphicsPreset({ gpu: 'Google SwiftShader', mobile: false })).toBe('software');
        expect(guessGraphicsPreset({ gpu: 'llvmpipe (LLVM 15.0.7, 256 bits)', mobile: false })).toBe('software');
        // A software rasteriser on a phone-sized screen is still one.
        expect(guessGraphicsPreset({ gpu: 'Google SwiftShader', memoryGb: 2, mobile: true })).toBe('software');
        expect(guessGraphicsPreset({ gpu: 'Mali-G78', memoryGb: 8, mobile: true })).toBe('medium');
        expect(guessGraphicsPreset({ gpu: 'Adreno (TM) 610', memoryGb: 4, mobile: true })).toBe('low');
        expect(guessGraphicsPreset({ gpu: '', memoryGb: 4, mobile: true })).toBe('low');
        expect(guessGraphicsPreset({ gpu: 'Apple GPU', memoryGb: 6, mobile: false })).toBe('medium');
        expect(guessGraphicsPreset({ gpu: 'Intel(R) UHD Graphics 620', mobile: false })).toBe('medium');
        // Every GPU the ladder would put at High or Ultra is Medium: Auto's ceiling (owner, 2026-12-06).
        expect(guessGraphicsPreset({ gpu: 'NVIDIA GeForce RTX 3070', memoryGb: 8, mobile: false })).toBe('medium');
        expect(guessGraphicsPreset({ gpu: 'NVIDIA GeForce RTX 3070', memoryGb: 4, mobile: false })).toBe('medium');
        expect(guessGraphicsPreset({ gpu: 'NVIDIA GeForce GTX 1060', memoryGb: 8, mobile: false })).toBe('medium');
        expect(guessGraphicsPreset({ gpu: 'NVIDIA GeForce GTX 1660', memoryGb: 8, mobile: false })).toBe('medium');
        // A browser that hides its memory counts as 8 GB.
        expect(guessGraphicsPreset({ gpu: 'AMD Radeon RX 6600', mobile: false })).toBe('medium');
        expect(guessGraphicsPreset({ gpu: 'ANGLE (Unknown)', mobile: false })).toBe('medium');
    });

    it('never guesses above Medium, on the strongest device it can be told about', () => {
        expect(AUTO_MAX_PRESET).toBe('medium');
        for (const gpu of ['NVIDIA GeForce RTX 4090', 'AMD Radeon RX 7900 XTX', 'Apple M3 Max', 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4090 Direct3D11 vs_5_0 ps_5_0, D3D11)', '']) {
            expect(guessGraphicsPreset({ gpu, memoryGb: 64, mobile: false }), gpu).toBe('medium');
        }
    });

    it('steps once after its probe: down under 38 fps, up over 58 on 8 GB, never past the ends or above Medium', () => {
        expect(probeGraphicsPreset('high', 30, {})).toBe('medium');
        expect(probeGraphicsPreset('low', 10, {})).toBe('low');
        expect(probeGraphicsPreset('low', 60, { memoryGb: 8 })).toBe('medium');
        expect(probeGraphicsPreset('low', 60, { memoryGb: 4 })).toBe('low');
        expect(probeGraphicsPreset('medium', 45, { memoryGb: 8 })).toBe('medium');
        // Never to or from the software row: a slow Low stays Low, and software stays itself.
        expect(probeGraphicsPreset('low', 5, { memoryGb: 2 })).toBe('low');
        expect(probeGraphicsPreset('software', 5, {})).toBe('software');
        expect(probeGraphicsPreset('software', 120, { memoryGb: 16 })).toBe('software');
    });

    it('never steps up past Medium, however fast a strong device draws', () => {
        expect(probeGraphicsPreset('medium', 240, { memoryGb: 64 })).toBe('medium');
        // A guess from above the ceiling (an earlier build's) comes down to it, fast or not.
        expect(probeGraphicsPreset('high', 60, { memoryGb: 8 })).toBe('medium');
        expect(probeGraphicsPreset('high', 60, { memoryGb: 4 })).toBe('medium');
        expect(probeGraphicsPreset('ultra', 120, { memoryGb: 16 })).toBe('medium');
        expect(probeGraphicsPreset('ultra', 30, { memoryGb: 16 })).toBe('medium');
    });

    it('holds a preset to Auto\'s ceiling: High and Ultra come down to Medium, the rest stay', () => {
        expect(capAutoGraphicsPreset('ultra')).toBe('medium');
        expect(capAutoGraphicsPreset('high')).toBe('medium');
        expect(capAutoGraphicsPreset('medium')).toBe('medium');
        expect(capAutoGraphicsPreset('low')).toBe('low');
        expect(capAutoGraphicsPreset('software')).toBe('software');
    });

    it('the watch steps down to Low and no further, and never moves the software row', () => {
        expect(stepDownGraphicsPreset('medium')).toBe('low');
        expect(stepDownGraphicsPreset('low')).toBe('low');
        expect(stepDownGraphicsPreset('software')).toBe('software');
    });

    it('reads the unmasked GPU string; where it is hidden, the plain RENDERER only when it names a software rasteriser', () => {
        const UNMASKED = 0x9246;
        const RENDERER = 0x1f01;
        const gl = (ext: unknown, value: unknown) =>
            ({ getExtension: () => ext, getParameter: () => value }) as unknown as Pick<WebGLRenderingContext, 'getExtension' | 'getParameter'>;
        expect(readGpuRenderer(gl({ UNMASKED_RENDERER_WEBGL: UNMASKED }, 'Mali-G78'))).toBe('Mali-G78');
        expect(readGpuRenderer(gl(null, 'ignored'))).toBe('');
        expect(readGpuRenderer(gl({ UNMASKED_RENDERER_WEBGL: UNMASKED }, null))).toBe('');
        // The extension hidden: a masked string that says nothing reads as hidden, as before…
        expect(readGpuRenderer(gl(null, 'WebKit WebGL'))).toBe('');
        // …and one naming a software rasteriser is read, asked for by RENDERER.
        const asked: unknown[] = [];
        const masked = {
            getExtension: () => null,
            getParameter: (p: unknown) => {
                asked.push(p);
                return 'llvmpipe (LLVM 15.0.7, 256 bits)';
            },
        } as unknown as Pick<WebGLRenderingContext, 'getExtension' | 'getParameter'>;
        expect(readGpuRenderer(masked)).toBe('llvmpipe (LLVM 15.0.7, 256 bits)');
        expect(asked).toEqual([RENDERER]);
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
        // The software row's levers read back, held to their ranges; a record from before them is the fallback's.
        expect(parseGraphicsSettings({ ...graphicsPreset('software') }, high)).toEqual(graphicsPreset('software'));
        expect(parseGraphicsSettings({ groundStepScale: 40, coverShare: -1, thinTreesFrom: -5, farTreeShare: 'x' }, high))
            .toEqual({ ...high, groundStepScale: GRAPHICS.maxGroundStepScale, coverShare: 0, thinTreesFrom: 0, farTreeShare: 1 });
        expect(parseGraphicsSettings({ groundStepScale: 0.2 }, high)).toEqual({ ...high, groundStepScale: 1 });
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

    it('takes every software renderer the graphics notice knows as the software row, below Low', () => {
        // The last is Chromium's own name for its software GL, under `--disable-gpu`.
        for (const gpu of [
            'Google SwiftShader', 'llvmpipe', 'softpipe', 'Microsoft Basic Render Driver',
            'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)',
        ]) {
            expect(guessGraphicsPreset({ gpu, mobile: false }), gpu).toBe('software');
        }
    });
});

describe('an iPhone whose browser hides its memory (owner, 2026-12-24)', () => {
    const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
    const CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/137.0.7151.79 Mobile/15E148 Safari/604.1';
    const IPAD = 'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
    const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15';
    const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Mobile Safari/537.36';
    const FIREFOX_WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:139.0) Gecko/20100101 Firefox/139.0';

    afterEach(() => {
        vi.unstubAllGlobals();
        TestBed.resetTestingModule();
    });

    it.each([['Safari', SAFARI], ['Chrome', CHROME]])('starts at Low in %s, without bloom, before and after its GPU is told', (_, userAgent) => {
        for (const gpu of ['', 'Apple GPU']) {
            const guess = guessGraphicsPreset(detectGraphicsDevice(gpu, { userAgent }, true));
            expect(guess, gpu).toBe('low');
            expect(graphicsPreset(guess).bloom).toBe(false);
        }
    });

    it('stays at Low when its first frames are fast', () => {
        const device = detectGraphicsDevice('Apple GPU', { userAgent: SAFARI }, true);
        expect(probeGraphicsPreset(guessGraphicsPreset(device), 60, device)).toBe('low');
    });

    it('is believed if its browser ever tells the memory', () => {
        const device = detectGraphicsDevice('Apple GPU', { userAgent: SAFARI, deviceMemory: 8 }, true);
        expect(device.memoryGb).toBe(8);
        expect(guessGraphicsPreset(device)).toBe('medium');
    });

    it.each([
        ['an iPad', IPAD, 'Apple GPU', false],
        ['an iPad asking for the desktop site, or a Mac', MAC, 'Apple GPU', false],
        ['an Android phone', ANDROID, 'Adreno (TM) 740', true],
        ['a computer', FIREFOX_WINDOWS, 'NVIDIA GeForce RTX 3070', false],
    ])('leaves %s that hides its memory at Medium', (_, userAgent, gpu, phoneScreen) => {
        const device = detectGraphicsDevice(gpu, { userAgent }, phoneScreen);
        expect(device).not.toHaveProperty('memoryGb');
        expect(guessGraphicsPreset(device)).toBe('medium');
    });

    it('keeps a quality the player picked, through Auto\'s guess and probe and on the next visit', () => {
        vi.stubGlobal('navigator', { userAgent: SAFARI });
        const service = TestBed.inject(GraphicsSettingsService);
        expect(service.preset()).toBe('low');
        for (const picked of ['medium', 'high', 'ultra'] as const) {
            service.setMode(picked);
            const device = service.device('Apple GPU');
            service.recordAutoGuess(device);
            service.recordAutoProbe(60, device);
            expect(service.settings(), picked).toEqual(graphicsPreset(picked));
        }
        TestBed.resetTestingModule();
        expect(TestBed.inject(GraphicsSettingsService).preset()).toBe('ultra');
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
