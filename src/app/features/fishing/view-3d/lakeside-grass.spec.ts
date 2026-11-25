import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { CAMP_3D } from '../../home/config/camp-3d.config';
import { grassTuft } from '../../home/view-3d/camp/camp-3d-foliage-geometry';
import { graphicsPreset } from '../../../shared/lib/graphics/graphics-settings';
import { FISHING_3D as F } from '../config/fishing-3d.config';
import { lakeFootprint, lakeGrass, lakeLayout, lakeSightClear, lakeSightLines, landHeight } from './lake-layout';
import { LakesideGrass, lakeTuft } from './lakeside-grass';
import { shoreZ } from './lakeside-shaders';

/**
 * Whiscash Pond's near bank in the camp's grass (owner 2026-11-22, "need
 * to assess other places too"): the camp's three tuft variants on the
 * land's grass, none at Low or on the software row (as before), within
 * its triangle cap from Medium up, and the same bank every build.
 */

const PRESETS = ['software', 'low', 'medium', 'high', 'ultra'] as const;
const lines = lakeSightLines();
const layout = lakeLayout();
const tufts = lakeGrass(lines, layout);

describe('lakeGrass', () => {
    it('scatters most of its tufts, in every variant of the camp\'s', () => {
        expect(tufts.length).toBeGreaterThan(F.grass.tufts * 0.8);
        expect(tufts.length).toBeLessThanOrEqual(F.grass.tufts);
        for (let v = 0; v < CAMP_3D.grass.variants.length; v++) {
            expect(tufts.filter(t => t.variant === v).length / tufts.length, CAMP_3D.grass.variants[v].name).toBeCloseTo(F.grass.mix[v], 1);
        }
    });

    it('is the same bank every build, and moves no other piece of the shore', () => {
        expect(lakeGrass(lines, layout)).toEqual(tufts);
        expect(lakeLayout()).toEqual(layout);
    });

    it('stands each tuft on the land\'s grass, off the jetty\'s foot, clear of every standing piece and every sight line', () => {
        const taken = layout.filter(p => p.slot !== 'lake_jetty').map(p => lakeFootprint(p.slot, p.x, p.y, p.z, p.modelScale));
        for (const t of tufts) {
            expect(t.y).toBe(landHeight(t.x, t.z));
            expect(t.y).toBeGreaterThanOrEqual(F.grass.minHeight);
            expect(t.z - shoreZ(t.x)).toBeGreaterThanOrEqual(F.grass.inland[0]);
            expect(Math.abs(t.x)).toBeLessThanOrEqual(F.grass.spanX);
            expect(Math.hypot(t.x, t.z - shoreZ(0))).toBeGreaterThanOrEqual(F.dressing.jettyFootClearance);
            expect(taken.every(o => Math.hypot(o.x - t.x, o.z - t.z) >= o.r + F.grass.footprint)).toBe(true);
        }
        // The sight check on a sample (it walks every line): every tenth tuft.
        for (const t of tufts.filter((_, i) => i % 10 === 0)) {
            expect(lakeSightClear({ x: t.x, z: t.z, r: F.grass.footprint, y0: t.y, y1: t.y + F.grass.height }, lines)).toBe(true);
        }
    });
});

describe('LakesideGrass', () => {
    const grass = new LakesideGrass(tufts, new THREE.Color(0.3, 0.6, 0.2), false);

    it('is the camp\'s three tufts, one instanced draw each, on one grass material', () => {
        expect(grass.meshes.map(m => m.name)).toEqual(CAMP_3D.grass.variants.map(v => `lake-grass:${v.name}`));
        grass.meshes.forEach((mesh, v) => {
            const camp = grassTuft(9 + v, CAMP_3D.grass.variants[v]);
            expect(Array.from(mesh.geometry.getAttribute('sway').array)).toEqual(Array.from(camp.getAttribute('sway').array));
            expect(mesh.material).toBe(grass.meshes[0].material);
            expect([mesh.castShadow, mesh.frustumCulled]).toEqual([false, false]);
        });
        expect(grass.scattered).toBe(tufts.length);
    });

    it('draws none at Low and on the software row, its density\'s share from Medium up, within its cap', () => {
        let last = 0;
        for (const preset of PRESETS) {
            const settings = graphicsPreset(preset);
            grass.applyGraphics(settings);
            if (settings.foliageDensity < CAMP_3D.grass.fromDensity) {
                expect(grass.count, preset).toBe(0);
                expect(grass.meshes.some(m => m.visible), preset).toBe(false);
                continue;
            }
            expect(grass.count, preset).toBeGreaterThan(last);
            expect(grass.count, preset).toBeLessThanOrEqual(Math.ceil(tufts.length * settings.foliageDensity));
            expect(grass.triangles, preset).toBeLessThanOrEqual(F.grass.triangleBudget);
            last = grass.count;
        }
    });

    it('takes the lake\'s clock and stills under Reduce Motion', () => {
        grass.step(12.5);
        expect(grass.uniforms.uTime.value).toBe(12.5);
        expect(grass.uniforms.uWind.value).toBe(1);
        grass.setReducedMotion(true);
        expect(grass.uniforms.uWind.value).toBe(0);
        expect(new LakesideGrass(tufts, new THREE.Color(), true).uniforms.uWind.value).toBe(0);
        // No rim on the lake's ground.
        expect(grass.uniforms.uRim.value.getHex()).toBe(0);
    });

    it('frees what it built', () => {
        const parent = new THREE.Group();
        parent.add(grass.group);
        grass.dispose();
        expect(grass.group.parent).toBeNull();
    });
});

describe('lakeTuft', () => {
    it('turns a camp tuft\'s linear root-to-tip shading into display values, as the lake reads every color', () => {
        const camp = grassTuft(9);
        const before = Array.from((camp.getAttribute('color') as THREE.BufferAttribute).array);
        const lake = lakeTuft(grassTuft(9));
        const after = (lake.getAttribute('color') as THREE.BufferAttribute).array;
        const c = new THREE.Color();
        for (let i = 0; i < before.length; i += 3) {
            c.setRGB(before[i], before[i + 1], before[i + 2]).convertLinearToSRGB();
            expect(after[i]).toBeCloseTo(c.r, 5);
            expect(after[i + 1]).toBeCloseTo(c.g, 5);
        }
        // The root lifts toward the ground's own color, and the tip no longer overshoots it as far.
        const greens = Array.from(after).filter((_, i) => i % 3 === 1);
        expect(Math.min(...greens)).toBeGreaterThan(0.8);
        expect(Math.max(...greens)).toBeLessThan(1.05);
    });
});

