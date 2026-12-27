import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_BIOMES, campBiome, WINTER_BIOME } from '../../config/camp-biome.config';
import { luminance } from '../../../../shared/lib/three/card-lighting';
import {
    gradeColour,
    STAGE_GRADE,
    STAGE_GRADE_ADDITIVE,
    STAGE_GRADE_NO_CURVE,
    STAGE_GRADE_UNIFORM,
} from '../../../../shared/lib/three/stage-grade';
import { stageGradeOf } from '../../../../shared/lib/three/stage-look';
import { CampFlame } from './camp-3d-flame';
import { CampLightColumn } from './camp-3d-light-column';
import { CampLook } from './camp-3d-look';
import { foliageUniforms } from './camp-3d-materials';
import { CampPieceFlames } from './camp-3d-piece-flames';
import { CampSmokeColumn } from './camp-3d-smoke';
import { CampSnowfall } from './camp-3d-snowfall';
import { campFireParticles } from './camp-3d-vfx';
import { CAMP_TIMES } from './camp-time-of-day';

/**
 * The camp's time-of-day grade (doc 79 §13, `stage-grade.ts`): each biome
 * row's grade, and every unlit program the camp draws taking it. The
 * scene's own walk (`camp-3d-scene.spec.ts`, "grades every program") sees
 * the sky, the pond and the billboards; the fire, the smoke and the snow
 * are lazy chunks there, so they are built here.
 */
describe('the camp\'s time-of-day grade', () => {
    const biomes = Object.entries(CAMP_BIOMES).map(([id, biome]) => ({ id, times: biome!.look.times }));

    it('gives every biome row its grade: day near neutral, golden hour warm and richer, the night gray and never warm', () => {
        expect(biomes.map(({ id }) => id).sort()).toEqual(['cavestop', 'cliff', 'forest', 'spring']);
        const gray = new THREE.Color(0.4, 0.4, 0.4);
        for (const { id, times } of biomes) {
            for (const time of CAMP_TIMES) expect(times[time].grade, `${id} ${time}`).toBeDefined();
            const day = gradeColour(gray, stageGradeOf(times.day.grade));
            const golden = gradeColour(gray, stageGradeOf(times.golden.grade));
            const night = gradeColour(gray, stageGradeOf(times.night.grade));
            expect(Math.abs(day.r - day.b), `${id} day`).toBeLessThan(0.05);
            expect(golden.r, `${id} golden`).toBeGreaterThan(golden.b);
            expect(night.b, `${id} night`).toBeGreaterThanOrEqual(night.r);
            expect(times.golden.grade.saturation, id).toBeGreaterThanOrEqual(times.day.grade.saturation);
            expect(times.night.grade.saturation, id).toBeLessThan(times.day.grade.saturation);
            // A hue, never a brightness: the exposure keeps the brightness.
            for (const time of CAMP_TIMES) {
                const grade = stageGradeOf({ ...times[time].grade, lift: 0 });
                expect(luminance(gradeColour(gray, grade)), `${id} ${time}`).toBeCloseTo(0.4, 6);
            }
        }
    });

    it('blends the grade with the rows on the look\'s own blend', () => {
        const look = new CampLook(new THREE.Scene(), foliageUniforms());
        look.setTime({ day: 0, golden: 0.5, night: 0.5 });
        const { golden, night } = CAMP_3D.look.times;
        expect(look.rig.grade.saturationOffset).toBeCloseTo((golden.grade.saturation + night.grade.saturation) / 2 - 1, 12);
        look.dispose();
    });

    it('hands the grade to every unlit program the camp draws: the snow, the fire, the embers, the smoke and the light column', () => {
        const time = { value: 0 };
        const fire = campFireParticles(7, { time, px: { value: 500 } });
        const layer = (name: string) => fire.layers.find(node => node.name === name) as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
        const pieces = new CampPieceFlames();
        const column = new CampLightColumn(campBiome('spring').lightColumn!, new THREE.Vector3());
        const smoke = new CampSmokeColumn({ kind: 'campfire', height: 2, seed: 1, time });
        const flame = new CampFlame({ kind: 'torch', size: 0.2, seed: 1, time });
        const snow = new CampSnowfall(WINTER_BIOME.snowfall!);
        const cases: [string, THREE.ShaderMaterial, Record<string, string>][] = [
            ['flame', flame.mesh.material, { [STAGE_GRADE_NO_CURVE]: '' }],
            ['fire flame', layer('camp-3d-fire-flames').material, { [STAGE_GRADE_NO_CURVE]: '' }],
            ['embers', layer('camp-3d-fire-embers').material, { [STAGE_GRADE_NO_CURVE]: '', [STAGE_GRADE_ADDITIVE]: '' }],
            ['piece flames', pieces.mesh.material, { [STAGE_GRADE_NO_CURVE]: '' }],
            ['light column', column.mesh.material, { [STAGE_GRADE_NO_CURVE]: '', [STAGE_GRADE_ADDITIVE]: '' }],
            ['snow', snow.points.material, { [STAGE_GRADE_NO_CURVE]: '' }],
            // The smoke always took the curve: it takes the grade with it, no define.
            ['smoke', smoke.mesh.material, {}],
        ];
        for (const [name, material, defines] of cases) {
            expect(material.fragmentShader, name).toContain('#include <tonemapping_fragment>');
            expect(material.uniforms[STAGE_GRADE_UNIFORM]?.value, name).toBe(STAGE_GRADE);
            expect(material.toneMapped, name).toBe(true);
            expect(material.defines ?? {}, name).toEqual(defines);
        }
        for (const thing of [fire, pieces, column, smoke, flame, snow]) thing.dispose();
    });
});
