import { describe, expect, it } from 'vitest';

import { SKY_GRADIENT_GLSL, WATER_RIPPLES_GLSL, WATER_WAVES_GLSL } from '../../../shared/lib/three/water-shaders';
import { SKY_FRAGMENT, WATER_FRAGMENT, WATER_VERTEX } from './lakeside-shaders';

/**
 * The lake draws the shared water (`shared/lib/three/water-shaders.ts`,
 * ticket #3338), built from its chunks rather than a copy of them, which
 * the camp's pond draws too.
 */

describe('Lakeside shaders', () => {
    it('are what the lake draws with', () => {
        expect(WATER_VERTEX).toContain(WATER_WAVES_GLSL);
        expect(WATER_FRAGMENT).toContain(WATER_WAVES_GLSL);
        expect(WATER_FRAGMENT).toContain(SKY_GRADIENT_GLSL);
        expect(WATER_FRAGMENT).toContain(WATER_RIPPLES_GLSL);
        expect(SKY_FRAGMENT).toContain(SKY_GRADIENT_GLSL);
        // Exactly once each: a second copy would be a redefinition.
        expect(WATER_FRAGMENT.split('vec3 waves(vec2 p)')).toHaveLength(2);
        expect(WATER_FRAGMENT.split('vec2 rippleGrad(vec2 p)')).toHaveLength(2);
    });
});
