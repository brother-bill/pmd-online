import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { COLOR_PARS_ANCHOR, guardVertexColor, VERTEX_COLOR_GUARD_GLSL, VERTEX_COLOR_MAX } from './varying-domain';

/**
 * A vertex color read inside its range (owner capture 2026-11-27): under
 * the post chain's MSAA a sample on a sliver is shaded at the pixel's
 * center, past the triangle, where an interpolated color is extrapolated
 * many times over.
 */
describe('guardVertexColor', () => {
    const lambert = THREE.ShaderLib.lambert.fragmentShader;

    it('hangs off where three declares the fragment\'s vColor, so a three bump that moves it fails here', () => {
        expect(lambert).toContain(COLOR_PARS_ANCHOR);
        expect(THREE.ShaderChunk.color_pars_fragment).toContain('varying vec4 vColor;');
        // What the guard stands in front of: three's own read of it.
        expect(lambert).toContain('#include <color_fragment>');
        expect(THREE.ShaderChunk.color_fragment).toContain('diffuseColor *= vColor;');
    });

    it('sends every later read of vColor through its clamp, three\'s own chunk and a view\'s patch alike', () => {
        const guarded = guardVertexColor(lambert);
        const declared = guarded.indexOf(COLOR_PARS_ANCHOR);
        const clamp = guarded.indexOf(`vec4 pmdVertexColor() { return clamp( vColor, 0.0, ${VERTEX_COLOR_MAX.toFixed(1)} ); }`);
        const define = guarded.indexOf('#define vColor pmdVertexColor()');
        expect(clamp).toBeGreaterThan(declared);
        // The function reads the varying itself: the define that renames it comes after.
        expect(define).toBeGreaterThan(clamp);
        expect(guarded.indexOf('#include <color_fragment>')).toBeGreaterThan(define);
        // Three's anchors are all still there for the patches that hang off them.
        expect(guarded).toContain('#include <color_fragment>');
        expect(guarded).toContain('#include <common>');
    });

    it('only where the material has vertex colors, and only once', () => {
        expect(VERTEX_COLOR_GUARD_GLSL).toContain('#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )');
        const once = guardVertexColor(lambert);
        expect(guardVertexColor(once)).toBe(once);
        expect(once.match(/#define vColor/g)).toHaveLength(1);
    });

    it('caps over every color a view writes, and far under what an extrapolation yields', () => {
        expect(VERTEX_COLOR_MAX).toBeGreaterThan(1.1 * 1.2);
        expect(VERTEX_COLOR_MAX).toBeLessThanOrEqual(2);
    });
});
