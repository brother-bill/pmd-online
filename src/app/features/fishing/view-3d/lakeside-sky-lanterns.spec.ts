import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { FISHING_3D } from '../config/fishing-3d.config';
import { LakesideSkyLanterns, paintSkyLantern, skyLanternPose } from './lakeside-sky-lanterns';

/**
 * The festival's lanterns in the sky over the lake (owner, R14 point 30):
 * out over the water and the far bank, rising and coming round, fading at
 * each end, brighter at night, and still under reduced motion.
 */

const S = FISHING_3D.skyLanterns;
const [lx, , lz] = FISHING_3D.leaderAnchor;

describe('the lake’s sky lanterns', () => {
    it('stand out over the lake, in front of the leader, between the water and the sky’s band', () => {
        for (let i = 0; i < S.count; i++) {
            for (const t of [0, 13, 97, 600]) {
                const pose = skyLanternPose(i, t, false);
                const out = Math.hypot(pose.x - lx, pose.z - lz);
                expect(out).toBeGreaterThan(S.distance[0] - S.swayAmp - 0.01);
                expect(out).toBeLessThan(S.distance[1] + S.swayAmp + 0.01);
                // Out over the lake (-z), never behind the camera.
                expect(pose.z).toBeLessThan(lz);
                expect(pose.y).toBeGreaterThanOrEqual(S.lowY);
                expect(pose.y).toBeLessThan(S.highY);
                expect(pose.fade).toBeGreaterThanOrEqual(0);
                expect(pose.fade).toBeLessThanOrEqual(1);
            }
        }
    });

    it('rise, fade out at the top and come round faded in from the bottom', () => {
        const heights = Array.from({ length: 600 }, (_, t) => skyLanternPose(0, t, false));
        const rises = heights.filter((pose, t) => t > 0 && pose.y > heights[t - 1].y).length;
        expect(rises).toBeGreaterThan(590);
        // Somewhere in ten minutes it wraps, and it is invisible where it does.
        const wrap = heights.findIndex((pose, t) => t > 0 && pose.y < heights[t - 1].y);
        expect(wrap).toBeGreaterThan(0);
        expect(heights[wrap - 1].fade).toBeLessThan(0.1);
        expect(heights[wrap].fade).toBeLessThan(0.1);
    });

    it('under reduced motion: still where seeded, the candle steady', () => {
        for (let i = 0; i < S.count; i++) {
            expect(skyLanternPose(i, 500, true)).toEqual(skyLanternPose(i, 0, true));
            expect(skyLanternPose(i, 500, true).flame).toBe(0.5);
        }
    });

    it('are the same sky on every screen: seeded, not rolled', () => {
        expect(skyLanternPose(5, 42, false)).toEqual(skyLanternPose(5, 42, false));
    });

    it('paint a lantern with a flame at its base and a cap at its top', () => {
        const texture = paintSkyLantern();
        const { data, width, height } = texture.image as { data: Uint8Array; width: number; height: number };
        const alpha = (x: number, y: number) => data[(y * width + x) * 4 + 3];
        // Row 0 is the bottom: the flame in the middle of the open base.
        expect(alpha(3, 0)).toBe(255);
        expect(alpha(0, 0)).toBe(0);
        // Wider at the top than at the base.
        const span = (y: number) => Array.from({ length: width }, (_, x) => alpha(x, y)).filter(a => a > 0).length;
        expect(span(height - 2)).toBeGreaterThan(span(1));
        expect(texture.magFilter).toBe(THREE.NearestFilter);
        texture.dispose();
    });

    it('write every lantern each frame, the glow stronger at night, in two draw calls', () => {
        const sky = new LakesideSkyLanterns();
        expect(sky.group.children).toHaveLength(2);
        const [glow, paper] = sky.group.children as THREE.Points[];
        sky.update(30, 0, true, 1080, 45);
        const colors = () => (glow.geometry.getAttribute('aColor') as THREE.BufferAttribute).array as Float32Array;
        const dayGlow = colors()[0];
        sky.update(30, 1, true, 1080, 45);
        const nightGlow = colors()[0];
        expect(nightGlow).toBeGreaterThan(dayGlow * 2);
        const positions = (paper.geometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
        const pose = skyLanternPose(3, 30, true);
        expect([positions[9], positions[10], positions[11]].map(v => Math.round(v * 1000) / 1000)).toEqual(
            [pose.x, pose.y, pose.z].map(v => Math.round(v * 1000) / 1000),
        );
        expect(sky.count).toBe(S.count);
        const parent = new THREE.Group();
        parent.add(sky.group);
        sky.dispose();
        expect(parent.children).toHaveLength(0);
    });
});
