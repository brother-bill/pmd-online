import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { BILLBOARD_FRAGMENT } from '../../../shared/lib/three/pmd-billboard-shaders';
import { FISHING_3D as F } from '../config/fishing-3d.config';
import { LAKE_SPRITE_LINEAR_LINE, lakeBillboardLook } from './lakeside-billboard';
import { lakeFoam, lakeSpriteLight } from './lakeside-scene';

/**
 * The lake's sprites in the lake's light (#4819). The fisher, a catch and
 * the flyers are unlit billboards: they take the light a round object takes
 * from the palette's own lights, and their colours reach the screen as
 * painted (pixels in, pixels out, doc 44 §5.3), never decoded on the way.
 */

const luminance = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

/** A Lambert surface's light at the stop, facing `normalY` up (1 the deck, 0 a side): the lake's hemisphere and sun, as three lights it. */
function surfaceLight(stop: keyof typeof F.palettes, normalY: number): number {
    const p = F.palettes[stop];
    const mix = (normalY + 1) / 2;
    const fill = p.hemiSky.map((sky, i) => (sky * mix + p.hemiGround[i] * (1 - mix)) * p.hemiIntensity);
    const dir = new THREE.Vector3(...p.lightDir).normalize();
    const sun = p.lightColor.map(c => c * p.sunIntensity * Math.max(0, dir.y * normalY));
    return luminance(new THREE.Color(fill[0] + sun[0], fill[1] + sun[1], fill[2] + sun[2]));
}

describe('lake sprites', () => {
    it('take a round object’s light at every stop: over a shaded side’s and about the deck’s, and dimming with them', () => {
        for (const stop of ['day', 'dawn', 'dusk', 'night'] as const) {
            const sprite = luminance(lakeSpriteLight(F.palettes[stop]));
            expect(sprite, stop).toBeGreaterThan(surfaceLight(stop, 0));
            // A low sun lights a round thing's flank more than the flat deck: at dusk a touch over it, never far.
            expect(sprite, stop).toBeLessThan(surfaceLight(stop, 1) * 1.1);
        }
        // The fisher dims from day to night as the deck does, to within a tenth of the ratio.
        const sprite = luminance(lakeSpriteLight(F.palettes.night)) / luminance(lakeSpriteLight(F.palettes.day));
        const deck = surfaceLight('night', 1) / surfaceLight('day', 1);
        expect(Math.abs(sprite / deck - 1)).toBeLessThan(0.1);
    });

    it('draw their art as painted: the lake swaps the shared shader’s decode for the display line', () => {
        // The line the lake replaces is the shared billboard's: a change there fails here rather than in a capture.
        expect(BILLBOARD_FRAGMENT).toContain(LAKE_SPRITE_LINEAR_LINE);
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.ShaderMaterial({ fragmentShader: BILLBOARD_FRAGMENT }));
        expect(lakeBillboardLook(mesh)).toBe(true);
        const shader = (mesh.material as THREE.ShaderMaterial).fragmentShader;
        expect(shader).not.toContain(LAKE_SPRITE_LINEAR_LINE);
        expect(shader).toContain('vec3 col = c.rgb * uTint + uRim * open;');
        // The lit path (a view with lights) is left as it is.
        expect(shader).toContain('vec3 albedo = sRGBTransferEOTF(vec4(c.rgb * uTint, 1.0)).rgb;');
        expect(lakeBillboardLook(mesh)).toBe(false);
    });

    it('lights the shore foam as the sand: the day as authored, and each stop held to the sand it laps', () => {
        expect(lakeFoam(F.palettes.day).toArray()).toEqual([...F.water.foam]);
        for (const stop of ['dawn', 'dusk', 'night'] as const) {
            const foam = luminance(lakeFoam(F.palettes[stop])) / luminance(lakeFoam(F.palettes.day));
            const sand = surfaceLight(stop, 1) / surfaceLight('day', 1);
            expect(Math.abs(foam / sand - 1), stop).toBeLessThan(0.05);
        }
        // After dark the foam is a moonlit white, not the old glow over a dark beach.
        expect(luminance(lakeFoam(F.palettes.night))).toBeLessThan(0.3);
    });
});
