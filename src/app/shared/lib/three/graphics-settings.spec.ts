import { describe, expect, it } from 'vitest';

import { GRAPHICS } from '../../config/graphics.config';
import {
    GRAPHICS_PRESET_ORDER, graphicsForQuality, graphicsPixelRatio, graphicsPreset, guessGraphicsPreset, probeGraphicsPreset,
    readGpuRenderer,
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
        // Chromium's own name for its software GL, under `--disable-gpu`.
        expect(guessGraphicsPreset({ gpu: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)', mobile: false })).toBe('low');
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
