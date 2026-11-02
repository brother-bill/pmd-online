import { describe, expect, it } from 'vitest';

import { SKY_GRADIENT_GLSL, WATER_NORMAL_GLSL, WATER_RIPPLES_GLSL, WATER_WAVES_GLSL, waveHeight } from './water-shaders';

/**
 * The shared water (ticket #3338): the Lakeside's waves, ripples and sky,
 * moved out of `lakeside-shaders.ts` so the camp's pond draws the same
 * water (`lakeside-shaders.spec.ts` holds the lake to these chunks).
 */

describe('shared water shaders', () => {
    it('declare what their functions read', () => {
        expect(WATER_WAVES_GLSL).toMatch(/uniform float uTime;[\s\S]*uniform float uWaveAmp;[\s\S]*vec3 waves\(vec2 p\)/);
        expect(SKY_GRADIENT_GLSL).toMatch(/vec3 skyGradient\(vec3 d\)/);
        expect(WATER_RIPPLES_GLSL).toMatch(/float vnoise\(vec2 p\)[\s\S]*vec2 rippleGrad\(vec2 p\)/);
        expect(WATER_NORMAL_GLSL).toMatch(/uniform float uRipple;[\s\S]*vec3 waterNormal\(vec3 world, float dist\)/);
    });

    it('float things on the same waves the shader draws', () => {
        expect(waveHeight(0, 0, 0, 1)).toBeCloseTo(0, 12);
        const at = (x: number, z: number, t: number) =>
            (Math.sin((0.8 * x + 0.6 * z) * 0.35 + t * 0.9) * 0.1
                + Math.sin((-0.4 * x + 0.9 * z) * 0.6 + t * 1.3) * 0.06
                + Math.sin((0.2 * x - 1 * z) * 1.1 + t * 1.7) * 0.03) * 0.5;
        expect(waveHeight(1.3, 2.7, 0.9, 0.5)).toBeCloseTo(at(1.3, 2.7, 0.9), 12);
        expect(Math.abs(waveHeight(5, -3, 12, 1))).toBeLessThanOrEqual(0.19);
    });
});
