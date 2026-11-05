import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { campBiome } from '../../shared/config/camp-biome.config';
import { graphicsPreset } from '../../shared/lib/graphics/graphics-settings';
import { CampSnowfall, snowfallShare } from './camp-3d-snowfall';

/** The Snow's falling snow (doc 67 §14.5): one draw, thinned by the setting, stilled by reduced motion. */
describe('CampSnowfall', () => {
    const config = campBiome('snow').snowfall!;

    it('draws none on the software row, a share on Low and all of it from Medium up', () => {
        const rows = ['software', 'low', 'medium', 'high', 'ultra'] as const;
        expect(rows.map(row => snowfallShare(config, graphicsPreset(row)))).toEqual([0, config.lowShare, 1, 1, 1]);
        const snow = new CampSnowfall(config);
        snow.applyGraphics(graphicsPreset('software'));
        expect(snow.count).toBe(0);
        expect(snow.points.visible).toBe(false);
        snow.applyGraphics(graphicsPreset('low'));
        expect(snow.count).toBe(Math.floor(config.count * config.lowShare));
        snow.applyGraphics(graphicsPreset('high'));
        expect(snow.count).toBe(config.count);
        snow.dispose();
    });

    it('is one draw of points, never culled, with no depth write or shadow', () => {
        const snow = new CampSnowfall(config);
        expect(snow.points).toBeInstanceOf(THREE.Points);
        expect(snow.points.geometry.getAttribute('position').count).toBe(config.count);
        expect(snow.points.frustumCulled).toBe(false);
        expect(snow.points.material.depthWrite).toBe(false);
        expect(snow.points.castShadow).toBe(false);
        snow.dispose();
    });

    it('follows the pivot on the clock it is given (reduced motion gives 0), dims with the night tint and sizes to the viewport', () => {
        const snow = new CampSnowfall(config);
        const u = snow.points.material.uniforms;
        snow.step(new THREE.Vector3(3, 1, 4), 12.5);
        expect((u['uCentre'].value as THREE.Vector3).toArray()).toEqual([3, 1, 4]);
        expect(u['uTime'].value).toBe(12.5);
        snow.step(new THREE.Vector3(3, 1, 4), 0);
        expect(u['uTime'].value).toBe(0);
        snow.setTint(new THREE.Color(0.5, 0.5, 0.5));
        const lit = new THREE.Color(config.colour);
        expect((u['uColor'].value as THREE.Color).r).toBeCloseTo(lit.r * 0.5, 6);
        snow.setViewport(540, 35);
        expect(u['uPxPerWorld'].value).toBeCloseTo(540 / (2 * Math.tan((35 * Math.PI) / 360)), 6);
        snow.dispose();
    });
});
