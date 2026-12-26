import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_3D_MIST, CAMP_ATMOSPHERES, campAtmosphere } from '../../config/camp-3d-atmosphere.config';
import { CAMP_3D_VFX } from '../../config/camp-3d-vfx.config';
import { CAMP_BIOMES } from '../../config/camp-biome.config';
import { GRAPHICS } from '../../../../shared/config/graphics.config';
import { acesFilmic, distanceAttenuation, luminance } from '../../../../shared/lib/three/card-lighting';
import { placeOrbitCamera } from '../../../../shared/lib/three/orbit-placement';
import { StageSetCamera } from '../../../../shared/lib/three/stage-set-camera';
import { CampLook, fogRange, sunDirection } from './camp-3d-look';
import { CAMP_TIMES, campTimeAtMinute, type CampTimeBlend, type CampTimeOfDay } from './camp-time-of-day';
import { foliageUniforms } from './camp-3d-materials';
import RECORDED from '../../../../../testing/fixtures/camp-3d-look-recorded.json';

/** The camp's light, sky and air (ticket #3338): the slice's values per time of day. */

// These tests assert colour-managed blends, three's default. No 3D view turns
// colour management off any more (doc 44 §5.3), so they need no pin;
// `lakeside-colour-management.spec.ts` fails a source file that writes it.

describe('sunDirection', () => {
    it('puts the sun at the screen\'s upper left for the camp\'s camera, which looks from +z', () => {
        for (const time of CAMP_TIMES) {
            const t = CAMP_3D.look.times[time];
            const dir = sunDirection(t.elevationDeg, t.azimuthDeg);
            expect(dir.length()).toBeCloseTo(1, 9);
            expect(dir.y).toBeCloseTo(Math.sin(THREE.MathUtils.degToRad(t.elevationDeg)), 9);
            // Left (-x) and far (-z): shadows fall to the lower right, as in the concept.
            expect(dir.x, time).toBeLessThan(0);
            expect(dir.z, time).toBeLessThan(0);
        }
    });

    it('turns the slice\'s azimuths by the difference between the two cameras', () => {
        expect(CAMP_3D.look.sunAzimuthOffsetDeg).toBe(45);
        const dir = sunDirection(0, 45);
        expect(dir.x).toBeCloseTo(0, 9);
        expect(dir.z).toBeCloseTo(1, 9);
    });
});

describe('fogRange', () => {
    it('opens at min(26, draw × 0.42) and closes at draw × 1.1', () => {
        expect(fogRange(45)).toEqual({ near: 45 * 0.42, far: 45 * 1.1 });
        expect(fogRange(130)).toEqual({ near: 26, far: 130 * 1.1 });
    });
});

describe('CampLook', () => {
    it('lights the scene for each time of day: sun, fill, fog = haze, rim', () => {
        const scene = new THREE.Scene();
        const uniforms = foliageUniforms();
        const look = new CampLook(scene, uniforms);
        expect(look.time).toBe('golden');
        expect(scene.fog).toBe(look.fog);
        expect(scene.children).toEqual(expect.arrayContaining([look.hemi, look.sun, look.sky]));
        for (const time of CAMP_TIMES) {
            const t = CAMP_3D.look.times[time];
            look.setTime(time);
            expect(look.sun.color.getHex()).toBe(new THREE.Color(t.sun).getHex());
            expect(look.sun.intensity).toBe(t.sunIntensity);
            expect(look.hemi.color.getHex()).toBe(new THREE.Color(t.hemiSky).getHex());
            expect(look.hemi.groundColor.getHex()).toBe(new THREE.Color(t.hemiGround).getHex());
            expect(look.hemi.intensity).toBe(t.hemiIntensity);
            expect(look.fog.color.getHex()).toBe(new THREE.Color(campAtmosphere('forest')[time].haze).getHex());
            expect(look.haze).toBe(look.fog.color);
            expect(look.horizon.getHex()).toBe(new THREE.Color(t.horizon).getHex());
            expect(look.exposure).toBeCloseTo(t.exposure, 9);
            expect(look.nightShare).toBe(time === 'night' ? 1 : 0);
            expect(look.time).toBe(time);
            // The row's grade, for the curve: the actors are lit, and the grade is every program's.
            expect(look.rig.grade.lift.getHex()).toBe(t.grade.lift);
            expect(look.rig.grade.saturationOffset).toBeCloseTo(t.grade.saturation - 1, 12);
            const dir = sunDirection(t.elevationDeg, t.azimuthDeg);
            expect(look.sunDir.distanceTo(dir)).toBeLessThan(1e-9);
        }
        look.setTime('golden');
        expect(uniforms.uRim.value.getHex()).toBe(new THREE.Color(CAMP_3D.look.times.golden.rim).getHex());
        look.dispose();
    });

    it('blends the rows: colours in sRGB, numbers linearly, the light\'s direction between the two', () => {
        const look = new CampLook(new THREE.Scene(), foliageUniforms());
        const { golden, night } = CAMP_3D.look.times;
        look.setTime({ day: 0, golden: 0.5, night: 0.5 });
        // The nearest of a tie is the earlier row: the billboards stay baked under golden hour.
        expect(look.time).toBe('golden');
        expect(look.sun.intensity).toBeCloseTo((golden.sunIntensity + night.sunIntensity) / 2, 9);
        expect(look.exposure).toBeCloseTo((golden.exposure + night.exposure) / 2, 9);
        // Half way in sRGB is darker than half way in linear light: dusk reads as deep as it looks.
        const [r, g, b] = [16, 8, 0].map(shift => (((golden.horizon >> shift) & 255) + ((night.horizon >> shift) & 255)) / 2 / 255);
        const half = new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
        expect(look.horizon.r).toBeCloseTo(half.r, 6);
        expect(look.horizon.g).toBeCloseTo(half.g, 6);
        expect(look.horizon.b).toBeCloseTo(half.b, 6);
        const linearHalf = new THREE.Color(golden.horizon).lerp(new THREE.Color(night.horizon), 0.5);
        expect(look.horizon.r).toBeLessThan(linearHalf.r);
        expect(look.sunDir.length()).toBeCloseTo(1, 9);
        const toGolden = look.sunDir.angleTo(sunDirection(golden.elevationDeg, golden.azimuthDeg));
        const toNight = look.sunDir.angleTo(sunDirection(night.elevationDeg, night.azimuthDeg));
        expect(toGolden).toBeCloseTo(toNight, 6);
        expect(toGolden).toBeGreaterThan(0.01);
        look.dispose();
    });

    it('makes the night\'s light a moon: cool and high, its shadow softer and fainter, its rim on the foliage', () => {
        const uniforms = foliageUniforms();
        const look = new CampLook(new THREE.Scene(), uniforms);
        const { shadow, times } = CAMP_3D.look;
        look.setTime('night');
        expect(look.sun.color.b).toBeGreaterThan(look.sun.color.r);
        expect(times.night.elevationDeg).toBeGreaterThan(times.golden.elevationDeg);
        expect(look.sun.shadow.radius).toBe(shadow.moon.radius);
        expect(look.sun.shadow.intensity).toBe(shadow.moon.intensity);
        expect(shadow.moon.radius).toBeGreaterThan(shadow.radius);
        expect(shadow.moon.intensity).toBeLessThan(shadow.intensity);
        const rim = uniforms.uRim.value;
        expect(rim.b).toBeGreaterThan(rim.r);
        expect(rim.b).toBeCloseTo(new THREE.Color(times.night.rim).b * times.night.rimStrength / times.golden.rimStrength, 6);
        // Half way into the night, half the moon's softness.
        look.setTime({ day: 0, golden: 0.5, night: 0.5 });
        expect(look.sun.shadow.radius).toBeCloseTo((shadow.radius + shadow.moon.radius) / 2, 9);
        look.dispose();
    });

    it('measures the mean light a round tree takes: half the sky and ground, a quarter of the sun', () => {
        const look = new CampLook(new THREE.Scene(), foliageUniforms());
        look.setTime('day');
        const day = look.meanLight();
        const t = CAMP_3D.look.times.day;
        const expected = new THREE.Color(t.hemiSky).add(new THREE.Color(t.hemiGround)).multiplyScalar(0.5 * t.hemiIntensity)
            .add(new THREE.Color(t.sun).multiplyScalar(0.25 * t.sunIntensity));
        expect(day.r).toBeCloseTo(expected.r, 6);
        look.setTime('night');
        // Under a third of the day's: the night's floor (below) lifted it from a fifth.
        expect(look.meanLight().r).toBeLessThan(day.r / 3);
        look.dispose();
    });

    it('carries the slice\'s shadow settings, and a map only when asked', () => {
        const look = new CampLook(new THREE.Scene(), foliageUniforms());
        const { shadow } = look.sun;
        expect([shadow.bias, shadow.normalBias]).toEqual([-0.0004, 0.04]);
        // Golden hour's sun: the slice's PCF radius and darkness.
        expect([shadow.radius, shadow.intensity]).toEqual([4, 0.72]);
        const camera = shadow.camera as THREE.OrthographicCamera;
        expect([camera.left, camera.right, camera.top, camera.bottom]).toEqual([-22, 22, 22, -22]);
        expect(look.sun.castShadow).toBe(false);
        expect(look.setShadowMap(2048)).toBe(true);
        expect(look.sun.castShadow).toBe(true);
        expect(shadow.mapSize.x).toBe(2048);
        expect(look.setShadowMap(2048)).toBe(false);
        look.setShadowMap(0);
        expect(look.sun.castShadow).toBe(false);
        look.dispose();
    });

    it('keeps the sun on the pivot and the dome round the lens', () => {
        const look = new CampLook(new THREE.Scene(), foliageUniforms());
        const camera = new THREE.PerspectiveCamera();
        camera.position.set(3, 9, 20);
        look.follow({ x: 4, y: 0.5, z: 6 }, camera);
        // In steps (`followInSteps`), so within one of the pivot.
        expect(look.sun.target.position.distanceTo(new THREE.Vector3(4, 0.5, 6))).toBeLessThan(1);
        expect(look.sun.position.clone().sub(look.sun.target.position).normalize().dot(look.sunDir)).toBeCloseTo(1, 9);
        expect(look.sky.position.toArray()).toEqual([3, 9, 20]);
        expect(look.sky.material.depthWrite).toBe(false);
        look.dispose();
    });
});

/**
 * The night's floor (2026-11-20). Measured on 2026-11-19 from operator
 * screenshots of the Forest camp at 01:30, software preset: the 2D camp's
 * house averaged 87/255 under the night tint, the 3D house model 15/255, a
 * near-black silhouette, and the yard's pieces beside it could not be seen.
 * Phones land on Low (no shadow map, no bloom), so the moon and the fill
 * alone have to make the night readable.
 *
 * Nothing renders here. A surface is shaded by three's Lambert, term for
 * term, from the look's REAL lights: the hemisphere by the normal plus the
 * moon by `max(n·l, 0)`, both times a mid-gray albedo over π, through ACES
 * at the row's exposure, its luminance sRGB-encoded as the canvas holds it
 * (0..255, the screenshots' measure). The house is the mean of two faces:
 * its roof (an upward normal) and its front wall (a normal facing the
 * camera, at each of the camp camera's azimuth stops). That model puts the
 * house the screenshots measured at 17 by night and 101 at noon (measured
 * 15 and 92), so its numbers stand in for theirs.
 */
describe('CampLook — the night\'s floor (2026-11-20)', () => {
    /** sRGB 0.5, linear. */
    const MID_GRAY = new THREE.Color().setRGB(0.5, 0.5, 0.5, THREE.SRGBColorSpace).r;
    /** A near-white albedo, the snow's: sRGB 0.9, linear. */
    const NEAR_WHITE = new THREE.Color().setRGB(0.9, 0.9, 0.9, THREE.SRGBColorSpace).r;
    /**
     * The floors at deep night, 0..255. `house` is the ticket's target band:
     * near the 2D night's 87, never under 60, and never as bright as 90, so
     * the night stays darker than the 2D camp's own and than dusk.
     */
    const FLOOR = { roof: 80, wall: 38, house: { min: 60, max: 90 }, shadowedHouse: 45 } as const;
    const UP = new THREE.Vector3(0, 1, 0);
    const AT = new THREE.Vector3(0, 0.4, 0);

    /** The irradiance (linear, before the albedo) a normal takes: the fill, plus the key times `keyShare` where it faces it. */
    function irradiance(look: CampLook, normal: THREE.Vector3, keyShare = 1): THREE.Color {
        const { hemi, sun } = look;
        const fill = hemi.groundColor.clone().lerp(hemi.color, 0.5 * normal.dot(UP) + 0.5).multiplyScalar(hemi.intensity);
        return fill.add(sun.color.clone().multiplyScalar(sun.intensity * keyShare * Math.max(0, normal.dot(look.sunDir))));
    }

    /** What that surface shows on screen, 0..255. */
    function shown(look: CampLook, light: THREE.Color, albedo = MID_GRAY): number {
        const linear = light.clone().multiplyScalar(albedo / Math.PI);
        const mapped = luminance(acesFilmic(linear, look.exposure, look.rig.grade));
        return THREE.ColorManagement.fromWorkingColorSpace(new THREE.Color(mapped, mapped, mapped), THREE.SRGBColorSpace).r * 255;
    }

    /** The camp camera's normal toward the lens at azimuth stop `az`. */
    function wallNormal(az: number): THREE.Vector3 {
        const stage = new StageSetCamera({ reducedMotion: true, config: CAMP_3D.camera });
        const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 200);
        placeOrbitCamera(camera, AT, { ...stage.step(0, null), az });
        return camera.position.clone().sub(AT).normalize();
    }
    const walls = CAMP_3D.camera.stops.map(wallNormal);

    /** The house's faces at this look's blend: its roof, its darkest wall over the stops, and their mean. */
    function house(look: CampLook, keyShare = 1, albedo = MID_GRAY): { roof: number; wall: number; house: number } {
        const roof = shown(look, irradiance(look, UP, keyShare), albedo);
        const wall = Math.min(...walls.map(n => shown(look, irradiance(look, n, keyShare), albedo)));
        return { roof, wall, house: (roof + wall) / 2 };
    }

    const biomes = Object.entries(CAMP_BIOMES).map(([id, biome]) => ({ id, look: biome!.look }));
    const presets = Object.entries(GRAPHICS.presets);

    it('holds every camp\'s lit surfaces at deep night at or above the floor, on every preset', () => {
        expect(biomes.map(({ id }) => id).sort()).toEqual(['cavestop', 'cliff', 'forest', 'spring']);
        expect(presets.map(([name]) => name)).toEqual(expect.arrayContaining(['software', 'low', 'high', 'ultra']));
        for (const { id, look: rows } of biomes) {
            const look = new CampLook(new THREE.Scene(), foliageUniforms(), rows);
            look.setTime('night');
            for (const [name, preset] of presets) {
                look.setShadowMap(preset.shadowMapSize);
                // A lit surface takes the whole moon on every preset; a shadow map only darkens what it occludes.
                const lit = house(look);
                const at = `${id} ${name}: roof ${lit.roof.toFixed(1)}, wall ${lit.wall.toFixed(1)}, house ${lit.house.toFixed(1)}`;
                expect(lit.roof, at).toBeGreaterThanOrEqual(FLOOR.roof);
                expect(lit.wall, at).toBeGreaterThanOrEqual(FLOOR.wall);
                expect(lit.house, at).toBeGreaterThanOrEqual(FLOOR.house.min);
                expect(lit.house, at).toBeLessThan(FLOOR.house.max);
                if (!look.sun.castShadow) continue;
                // In the moon's shadow (Medium and up) the house may be darker, never black.
                const shadowed = house(look, 1 - look.sun.shadow.intensity);
                expect(shadowed.house, `${at}, shadowed ${shadowed.house.toFixed(1)}`).toBeGreaterThanOrEqual(FLOOR.shadowedHouse);
                expect(shadowed.house, at).toBeLessThan(lit.house);
            }
            look.dispose();
        }
    });

    it('keeps the night a night: blue, and darker than dusk and golden hour in every camp', () => {
        for (const { id, look: rows } of biomes) {
            const look = new CampLook(new THREE.Scene(), foliageUniforms(), rows);
            look.setTime('night');
            const night = house(look).house;
            const moonlight = irradiance(look, UP);
            expect(moonlight.b, id).toBeGreaterThan(moonlight.r * 1.5);
            look.setTime(CAMP_3D.timeCurve.dusk);
            const dusk = house(look).house;
            look.setTime('golden');
            const golden = house(look).house;
            expect(dusk, `${id} dusk ${dusk.toFixed(1)} over night ${night.toFixed(1)}`).toBeGreaterThan(night + 3);
            expect(golden, `${id} golden ${golden.toFixed(1)} over dusk ${dusk.toFixed(1)}`).toBeGreaterThan(dusk);
            look.dispose();
        }
    });

    it('falls from golden hour to deep night on the town\'s clock with no jump', () => {
        for (const { id, look: rows } of biomes) {
            const look = new CampLook(new THREE.Scene(), foliageUniforms(), rows);
            look.setTime(campTimeAtMinute(16 * 60));
            const start = house(look).house;
            let previous = start;
            let biggestStep = 0;
            let biggestRise = 0;
            // 16:00 (the evening keyframe, golden hour) to 21:00 (the night's), a minute a step.
            for (let minute = 16 * 60 + 1; minute <= 21 * 60; minute++) {
                look.setTime(campTimeAtMinute(minute));
                const now = house(look).house;
                biggestStep = Math.max(biggestStep, Math.abs(now - previous));
                biggestRise = Math.max(biggestRise, now - previous);
                previous = now;
            }
            // No minute moves the house by a whole level of 255, and it never brightens by
            // more than a few hundredths of one: the moon climbing (24° to 56°) as it blends
            // in lights the roof a little more just before the night is whole.
            expect(biggestStep, id).toBeLessThan(1);
            expect(biggestRise, id).toBeLessThan(0.1);
            // The Snow's golden hour is held down (its exposure), so its fall is the shortest.
            expect(start - previous, id).toBeGreaterThan(5);
            look.dispose();
        }
    });

    it('never blows out: a near-white surface under the moon stays under golden hour and under the bloom\'s threshold', () => {
        const { threshold } = CAMP_3D.post.bloom;
        for (const { id, look: rows } of biomes) {
            const look = new CampLook(new THREE.Scene(), foliageUniforms(), rows);
            look.setTime('golden');
            const golden = house(look, 1, NEAR_WHITE).roof;
            look.setTime('night');
            const night = house(look, 1, NEAR_WHITE).roof;
            expect(night, `${id} night ${night.toFixed(1)} under golden ${golden.toFixed(1)}`).toBeLessThan(golden);
            // Bloom (Medium and up) takes the linear colour before the tone map.
            const linear = irradiance(look, UP).multiplyScalar(NEAR_WHITE / Math.PI);
            expect(Math.max(linear.r, linear.g, linear.b) * look.exposure, id).toBeLessThan(threshold);
            look.dispose();
        }
    });

    it('keeps the campfire\'s pool warm and distinct: at its ring it lights the ground at least as much as the whole night', () => {
        const { fire } = CAMP_3D_VFX;
        const k = fire.scale;
        const ring = 1.35 * k;
        const light = new THREE.Color(fire.light.colour).multiplyScalar(fire.light.intensity * fire.timeFactor.night);
        // The ground at the ring, under the flame's light lifted on the logs.
        const lift = fire.light.lift * k;
        const distance = Math.hypot(ring, lift);
        const fireOnGround = light.clone().multiplyScalar(distanceAttenuation(distance, fire.light.distance * k, fire.light.decay) * (lift / distance));
        expect(fireOnGround.r).toBeGreaterThan(fireOnGround.b * 4);
        for (const { id, look: rows } of biomes) {
            const look = new CampLook(new THREE.Scene(), foliageUniforms(), rows);
            look.setTime('night');
            const night = irradiance(look, UP);
            expect(luminance(fireOnGround), `${id}: the fire ${luminance(fireOnGround).toFixed(2)}, the night ${luminance(night).toFixed(2)}`)
                .toBeGreaterThanOrEqual(luminance(night));
            look.dispose();
        }
    });
});

/**
 * No pixel changed when the light rig moved to `shared/lib/three/stage-look.ts`
 * (parent #4819, doc 79 §6). `camp-3d-look-recorded.json` holds every value
 * `CampLook` set, recorded on 2026-11-24 from the code BEFORE the move (`main`
 * at 6f97e2d34): every camp, each row wholly, a three-way mid-blend and the
 * town clock's dusk, with the fog at two draw distances and the sun followed
 * onto a pivot. The rig must reproduce them exactly, not to a tolerance: a
 * value that moved by one ulp means the arithmetic changed, and a light
 * re-graded on purpose re-records the fixture (`lookSnapshot`, below) in the
 * same PR that says why.
 *
 * Re-recorded once, on 2026-11-24, for the camp's haze
 * (`camp-3d-atmosphere.config.ts`): the fog took the haze's colour and its
 * distances by time of day, and the dome's below-horizon shade follows the
 * haze. A key-by-key comparison with the file before showed `fogColour`,
 * `fogRange` and `skyGround` moved and nothing else did (the day's
 * `fogRange` neither, its haze keeping the biome's distances).
 *
 * Edited once, on 2026-11-26, for the time-of-day grade (`stage-grade.ts`):
 * `CampLook.actorTint` is gone (the grade in the tone curve took its place),
 * so its key came out of every row and nothing else changed. The grade is
 * checked on its own (`camp-3d-grade.spec.ts`).
 *
 * Re-recorded on 2026-11-26 for #4819's look rows (doc 67 §14.12): six
 * camps' rows re-graded on purpose. A key-by-key comparison with the file
 * before showed the Forest unchanged, and in the others only the keys those
 * rows set moved (`hemiGround`, `exposure`, the Spring's golden and the
 * Canyon's night `sun`, the Canyon's night `hemiSky`) and `meanLight`,
 * which follows them. `camp-3d-look-rows.spec.ts` holds what they are for.
 */
describe('CampLook — the values recorded before the stage rig moved out', () => {
    const LOOK_SNAPSHOT_STATES: readonly { readonly name: string; readonly time: CampTimeOfDay | CampTimeBlend }[] = [
        { name: 'day', time: 'day' },
        { name: 'golden', time: 'golden' },
        { name: 'night', time: 'night' },
        { name: 'mid', time: { day: 0.2, golden: 0.5, night: 0.3 } },
        { name: 'dusk', time: CAMP_3D.timeCurve.dusk },
    ];

    const rgb = (c: THREE.Color) => [c.r, c.g, c.b];
    const xyz = (v: THREE.Vector3) => [v.x, v.y, v.z];

    /** One look at one blend, every number it set. */
    function snapshotOf(look: CampLook, uniforms: ReturnType<typeof foliageUniforms>): Record<string, unknown> {
        const sky = look.sky.material.uniforms;
        const camera = new THREE.PerspectiveCamera();
        camera.position.set(3, 9, 20);
        look.follow({ x: 4, y: 0.5, z: 6 }, camera);
        // Where the light stands for a target, without the camp's steps (`followInSteps`): what was recorded.
        look.rig.follow({ x: 4, y: 0.5, z: 6 }, CAMP_3D.look.sunDistance);
        const fog: number[] = [];
        for (const draw of [45, 130]) {
            look.setDrawDistance(draw);
            fog.push(look.fog.near, look.fog.far);
        }
        return {
            time: look.time,
            nightShare: look.nightShare,
            sun: rgb(look.sun.color),
            sunIntensity: look.sun.intensity,
            sunDir: xyz(look.sunDir),
            sunPosition: xyz(look.sun.position),
            hemiSky: rgb(look.hemi.color),
            hemiGround: rgb(look.hemi.groundColor),
            hemiIntensity: look.hemi.intensity,
            fogColour: rgb(look.fog.color),
            fogRange: fog,
            horizon: rgb(look.horizon),
            zenith: rgb(look.zenith),
            exposure: look.exposure,
            rimColour: rgb(look.rimColour),
            rimStrength: look.rimStrength,
            uRim: rgb(uniforms.uRim.value),
            shadow: [look.sun.shadow.radius, look.sun.shadow.intensity, look.sun.shadow.bias, look.sun.shadow.normalBias],
            skyZenith: rgb(sky['uZenith'].value),
            skyHorizon: rgb(sky['uHorizon'].value),
            skyGround: rgb(sky['uGround'].value),
            skySunDir: xyz(sky['uSunDir'].value),
            skyGlow: rgb(sky['uGlow'].value),
            meanLight: rgb(look.meanLight()),
        };
    }

    /** Every camp's look at every recorded blend. */
    function lookSnapshot(): Record<string, Record<string, Record<string, unknown>>> {
        const out: Record<string, Record<string, Record<string, unknown>>> = {};
        for (const [id, biome] of Object.entries(CAMP_BIOMES)) {
            const uniforms = foliageUniforms();
            const look = new CampLook(new THREE.Scene(), uniforms, biome!.look);
            const camera = look.sun.shadow.camera;
            const rows: Record<string, Record<string, unknown>> = {
                built: { box: [camera.left, camera.right, camera.top, camera.bottom, camera.near, camera.far], castShadow: look.sun.castShadow },
            };
            for (const state of LOOK_SNAPSHOT_STATES) {
                look.setTime(state.time);
                rows[state.name] = snapshotOf(look, uniforms);
            }
            look.dispose();
            out[id] = rows;
        }
        return out;
    }

    it('sets every light value it set before, for every camp and blend, bit for bit', () => {
        const now = lookSnapshot();
        expect(Object.keys(now).sort()).toEqual(Object.keys(RECORDED).sort());
        expect(JSON.parse(JSON.stringify(now))).toEqual(RECORDED);
    });

    it('records a real mid-blend and a real dusk, not a row twice', () => {
        const forest = RECORDED.forest;
        expect(forest.mid.time).toBe('golden');
        expect(forest.mid.nightShare).toBe(0.3);
        expect(forest.dusk.sunIntensity).not.toBe(forest.golden.sunIntensity);
        expect(forest.dusk.sunIntensity).not.toBe(forest.night.sunIntensity);
    });
});

/**
 * The camp's haze by time of day (2026-11-24, `camp-3d-atmosphere.config.ts`):
 * a fog colour apart from the horizon, warm amber at golden hour and cool
 * blue at night, the fog drawn in by time, the Spring's closest; the dome's
 * horizon band eased into the same colour; the mist's density for the post
 * chain. Every part a uniform or a light: no mesh, no material.
 */
describe('CampLook — the haze by time of day', () => {
    const camps = Object.entries(CAMP_BIOMES).map(([id, biome]) => ({ id, biome: biome! }));
    /** sRGB components, 0..1, of a hex colour. */
    const rgb = (hex: number) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map(c => c / 255);

    it('gives every camp a row', () => {
        expect(Object.keys(CAMP_ATMOSPHERES).sort()).toEqual(Object.keys(CAMP_BIOMES).sort());
        expect(campAtmosphere('no-such-camp')).toBe(campAtmosphere('forest'));
    });

    it('makes golden hour\'s haze a warm amber and the night\'s a cool blue, apart from the horizon', () => {
        for (const { id, biome } of camps) {
            const air = campAtmosphere(id);
            const [gr, gg, gb] = rgb(air.golden.haze);
            expect(gr, id).toBeGreaterThan(gb * 1.35);
            expect(gg, id).toBeGreaterThan(gb);
            // Warmer than the golden horizon it sits under.
            const [hr, , hb] = rgb(biome.look.times.golden.horizon);
            expect(gr / gb, id).toBeGreaterThan(hr / hb);
            const [nr, ng, nb] = rgb(air.night.haze);
            expect(nb, id).toBeGreaterThan(nr * 1.6);
            expect(nb, id).toBeGreaterThan(ng);
            for (const time of CAMP_TIMES) expect(air[time].haze, `${id} ${time}`).not.toBe(biome.look.times[time].horizon);
        }
    });

    it('lays the fog in the haze\'s colour at the haze\'s distances, drawn in at golden hour and night', () => {
        for (const { id, biome } of camps) {
            const look = new CampLook(new THREE.Scene(), foliageUniforms(), biome.look, id);
            look.setDrawDistance(90);
            const base = fogRange(90, biome.look.fog);
            const ranges = Object.fromEntries(CAMP_TIMES.map(time => {
                look.setTime(time);
                const air = campAtmosphere(id)[time];
                expect(look.fog.color.getHex(), `${id} ${time}`).toBe(new THREE.Color(air.haze).getHex());
                expect(look.fog.near).toBeCloseTo(base.near * air.near, 9);
                expect(look.fog.far).toBeCloseTo(base.far * air.far, 9);
                expect(look.mistDensity).toBe(air.mist);
                return [time, { near: look.fog.near, far: look.fog.far }];
            }));
            expect(ranges['golden'].far, id).toBeLessThan(ranges['day'].far);
            expect(ranges['night'].far, id).toBeLessThan(ranges['day'].far);
            look.dispose();
        }
    });

    it('draws the Spring\'s mist closest and thickest, at every time of day', () => {
        const spring = campAtmosphere('spring');
        const springFog = CAMP_BIOMES.spring!.look.fog;
        for (const time of CAMP_TIMES) {
            const springRange = fogRange(90, springFog);
            for (const { id, biome } of camps) {
                if (id === 'spring') continue;
                const air = campAtmosphere(id)[time];
                const range = fogRange(90, biome.look.fog);
                expect(springRange.far * spring[time].far, `${id} ${time}`).toBeLessThan(range.far * air.far);
                expect(springRange.near * spring[time].near, `${id} ${time}`).toBeLessThan(range.near * air.near);
                expect(spring[time].mist, `${id} ${time}`).toBeGreaterThan(air.mist);
            }
        }
    });

    it('eases the dome\'s horizon band into the haze: the haze object itself, its band, the ground below it', () => {
        const look = new CampLook(new THREE.Scene(), foliageUniforms());
        const u = look.sky.material.uniforms;
        expect(u['uHaze'].value).toBe(look.haze);
        for (const time of CAMP_TIMES) {
            look.setTime(time);
            expect(u['uHazeBand'].value).toBe(campAtmosphere('forest')[time].band);
            expect(u['uGround'].value.getHex()).toBe(look.haze.clone().multiplyScalar(CAMP_3D.look.sky.groundShade).getHex());
        }
        expect(look.sky.material.fragmentShader).toContain('mix(uHaze, c, smoothstep(0.0, uHazeBand, abs(d.y)))');
        look.dispose();
    });

    it('moves the haze with the town\'s clock and no jump, from golden hour to deep night', () => {
        for (const { id, biome } of camps) {
            const look = new CampLook(new THREE.Scene(), foliageUniforms(), biome.look, id);
            look.setDrawDistance(90);
            look.setTime(campTimeAtMinute(16 * 60));
            let previous = { haze: look.haze.clone(), far: look.fog.far, mist: look.mistDensity };
            for (let minute = 16 * 60 + 1; minute <= 21 * 60; minute++) {
                look.setTime(campTimeAtMinute(minute));
                const step = Math.max(...(['r', 'g', 'b'] as const).map(c => Math.abs(look.haze[c] - previous.haze[c])));
                expect(step, `${id} at ${minute}`).toBeLessThan(0.01);
                expect(Math.abs(look.fog.far - previous.far), `${id} at ${minute}`).toBeLessThan(0.5);
                expect(Math.abs(look.mistDensity - previous.mist), `${id} at ${minute}`).toBeLessThan(0.001);
                previous = { haze: look.haze.clone(), far: look.fog.far, mist: look.mistDensity };
            }
            look.dispose();
        }
    });

    it('adds no mesh or material for the haze: the scene holds the fill, the key and its target, and the dome', () => {
        const scene = new THREE.Scene();
        const look = new CampLook(scene, foliageUniforms());
        expect(scene.children).toHaveLength(4);
        expect(scene.fog).toBe(look.fog);
        expect(CAMP_3D_MIST.maxOpacity).toBeLessThan(1);
        look.dispose();
    });
});
