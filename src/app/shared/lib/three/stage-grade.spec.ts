import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { acesFilmic, luminance } from './card-lighting';
import {
    CUSTOM_TONE_MAPPING_STUB,
    gradeColour,
    gradeMaterial,
    installStageGrade,
    NEUTRAL_GRADE,
    setStageGrade,
    STAGE_GRADE,
    STAGE_GRADE_ADDITIVE,
    STAGE_GRADE_NO_CURVE,
    STAGE_GRADE_UNIFORM,
    stageGradeUniforms,
    stageGradeValue,
    type StageGradeRow,
} from './stage-grade';
import { blendStageGrade, StageLightRig, stageGradeOf, type StageLightRow } from './stage-look';

/** The colour an sRGB hex decodes to, linear. */
const linearOf = (hex: number) => new THREE.Color(hex);

describe('the time-of-day grade in the tone curve (stage-grade.ts)', () => {
    it('replaces three\'s CustomToneMapping stub with ACES and the grade, once however often it is installed', () => {
        installStageGrade();
        installStageGrade();
        const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
        expect(chunk).not.toContain(CUSTOM_TONE_MAPPING_STUB);
        expect(chunk.match(/vec3 CustomToneMapping\(/g)).toHaveLength(1);
        expect(chunk).toContain('vec3 CustomToneMapping(vec3 c){');
        expect(chunk.match(/uniform PmdGrade pmdGrade;/g)).toHaveLength(1);
        // After three's own operators, so the curve it calls is defined above it.
        expect(chunk.indexOf('vec3 ACESFilmicToneMapping(')).toBeLessThan(chunk.indexOf('vec3 CustomToneMapping('));
        expect(chunk).toContain(`#ifndef ${STAGE_GRADE_NO_CURVE}\nc=ACESFilmicToneMapping(c);`);
        expect(chunk).toContain(`#ifndef ${STAGE_GRADE_ADDITIVE}\nc+=pmdGrade.lift;`);
    });

    it('hands every built-in material the ONE grade, by reference through three\'s per-program clone', () => {
        installStageGrade();
        for (const [name, shader] of Object.entries(THREE.ShaderLib)) {
            const cloned = THREE.UniformsUtils.clone(shader.uniforms) as Record<string, THREE.IUniform>;
            expect(cloned[STAGE_GRADE_UNIFORM]?.value, name).toBe(STAGE_GRADE);
        }
        // A ShaderMaterial spreads the same uniform, and its clone keeps it.
        const material = new THREE.ShaderMaterial({ uniforms: { ...stageGradeUniforms() } });
        expect(material.uniforms[STAGE_GRADE_UNIFORM]!.value).toBe(STAGE_GRADE);
        expect(material.clone().uniforms[STAGE_GRADE_UNIFORM]!.value).toBe(STAGE_GRADE);
    });

    it('draws plain ACES where the value is all zeros (a program that never received it), and for the neutral row', () => {
        const colour = new THREE.Color(0.3, 0.55, 0.12);
        expect(gradeColour(colour, stageGradeValue()).toArray()).toEqual(colour.toArray());
        const neutral = stageGradeOf(NEUTRAL_GRADE);
        expect(neutral.tintOffset.toArray().map(v => Math.abs(v) < 1e-12)).toEqual([true, true, true]);
        expect(neutral.saturationOffset).toBe(0);
        expect(neutral.lift.toArray()).toEqual([0, 0, 0]);
    });

    it('holds a tint to luminance 1: it moves the hue, never the brightness the exposure sets', () => {
        const grade = stageGradeOf({ tint: 0x8c9ad0, saturation: 1, lift: 0x000000 });
        const pale = stageGradeOf({ tint: 0xc4d0f8, saturation: 1, lift: 0x000000 });
        const gray = new THREE.Color(0.4, 0.4, 0.4);
        expect(luminance(gradeColour(gray, grade))).toBeCloseTo(0.4, 6);
        // Cool: blue up, red down.
        const graded = gradeColour(gray, grade);
        expect(graded.b).toBeGreaterThan(0.4);
        expect(graded.r).toBeLessThan(0.4);
        // A paler hex of the same hue is a weaker cool, never a brighter one.
        expect(gradeColour(gray, pale).b - 0.4).toBeLessThan(graded.b - 0.4);
        expect(luminance(gradeColour(gray, pale))).toBeCloseTo(0.4, 6);
    });

    it('turns the saturation about the luminance, and draws black as the lift (but adds no lift to an additive layer)', () => {
        const colour = new THREE.Color(0.6, 0.2, 0.1);
        const gray = gradeColour(colour, stageGradeOf({ tint: 0xffffff, saturation: 0, lift: 0x000000 }));
        expect(gray.r).toBeCloseTo(luminance(colour), 6);
        expect(gray.g).toBeCloseTo(gray.r, 6);
        const richer = gradeColour(colour, stageGradeOf({ tint: 0xffffff, saturation: 1.2, lift: 0x000000 }));
        expect(richer.r - richer.b).toBeGreaterThan(colour.r - colour.b);
        expect(luminance(richer)).toBeCloseTo(luminance(colour), 6);

        const lift = stageGradeOf({ tint: 0xffffff, saturation: 1, lift: 0x101828 });
        const black = gradeColour(new THREE.Color(0, 0, 0), lift);
        expect(black.getHex()).toBe(0x101828);
        // White stays white: everything above the lift is scaled into the rest.
        expect(gradeColour(new THREE.Color(1, 1, 1), lift).toArray().map(v => v.toFixed(6))).toEqual(['1.000000', '1.000000', '1.000000']);
        // Additive: no lift over what is behind it, the scale alone.
        expect(gradeColour(new THREE.Color(0, 0, 0), lift, new THREE.Color(), true).toArray()).toEqual([0, 0, 0]);
        const glow = gradeColour(new THREE.Color(0.5, 0.5, 0.5), lift, new THREE.Color(), true);
        expect(glow.r).toBeCloseTo(0.5 * (1 - linearOf(0x101828).r), 6);
    });

    it('commutes with a normal blend: a graded layer over a graded frame is the grade of the blend', () => {
        const grade = stageGradeOf({ tint: 0xc4d0ff, saturation: 0.8, lift: 0x070b18 });
        const layer = new THREE.Color(0.7, 0.4, 0.2);
        const behind = new THREE.Color(0.1, 0.3, 0.5);
        const a = 0.35;
        const blendedThenGraded = gradeColour(behind.clone().lerp(layer, a), grade);
        const gradedThenBlended = gradeColour(behind, grade).lerp(gradeColour(layer, grade), a);
        blendedThenGraded.toArray().forEach((v, i) => expect(v).toBeCloseTo(gradedThenBlended.toArray()[i]!, 6));
        // And an additive layer graded without the lift's offset adds what the graded sum adds.
        const sum = gradeColour(behind.clone().add(new THREE.Color(0.2, 0.1, 0.05)), grade);
        const added = gradeColour(behind, grade).add(gradeColour(new THREE.Color(0.2, 0.1, 0.05), grade, new THREE.Color(), true));
        sum.toArray().forEach((v, i) => expect(v).toBeCloseTo(added.toArray()[i]!, 6));
    });

    it('blends rows as the rig blends colours: tint and lift in sRGB, saturation linearly', () => {
        const rows: Record<'a' | 'b', StageGradeRow> = {
            a: { tint: 0xffffff, saturation: 1, lift: 0x000000 },
            b: { tint: 0xffffff, saturation: 0.6, lift: 0x202020 },
        };
        const half = blendStageGrade(['a', 'b'], rows, { a: 0.5, b: 0.5 }, stageGradeValue());
        expect(half.saturationOffset).toBeCloseTo(-0.2, 12);
        expect(half.lift.getHex()).toBe(0x101010);
        const whole = blendStageGrade(['a', 'b'], rows, { a: 0, b: 1 }, stageGradeValue());
        expect(whole.lift.getHex()).toBe(0x202020);
    });

    it('is the end of the CPU twin of the curve (`acesFilmic` with a grade)', () => {
        const linear = new THREE.Color(0.2, 0.15, 0.1);
        const grade = stageGradeOf({ tint: 0xffe6cc, saturation: 1.08, lift: 0x0c0705 });
        const plain = acesFilmic(linear, 1.1);
        expect(acesFilmic(linear, 1.1, grade).toArray()).toEqual(gradeColour(plain, grade).toArray());
        expect(acesFilmic(linear, 1.1, null).toArray()).toEqual(plain.toArray());
    });

    it('takes a built-in material into the grade off the curve by its defines', () => {
        const glow = gradeMaterial(new THREE.MeshBasicMaterial({ toneMapped: false, blending: THREE.AdditiveBlending }), { noCurve: true, additive: true });
        expect(glow.toneMapped).toBe(true);
        expect(glow.defines).toEqual({ [STAGE_GRADE_NO_CURVE]: '', [STAGE_GRADE_ADDITIVE]: '' });
        const lit = gradeMaterial(new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending }), { additive: true });
        expect(lit.defines).toEqual({ [STAGE_GRADE_ADDITIVE]: '' });
    });
});

describe('StageLightRig — the grade with the rows', () => {
    const row = (grade?: StageGradeRow): StageLightRow => ({
        key: 0xffffff, keyIntensity: 1, keyFrom: { x: 0, y: 1, z: 0 },
        fillSky: 0xffffff, fillGround: 0x808080, fillIntensity: 1, exposure: 1.1,
        ...(grade ? { grade } : {}),
    });

    it('blends each row\'s grade (none is neutral), sets the graded curve and writes the uniform every program reads', () => {
        const night: StageGradeRow = { tint: 0xc4d0ff, saturation: 0.8, lift: 0x070b18 };
        const rig = new StageLightRig(new THREE.Scene(), { day: row(), night: row(night) }, { order: ['day', 'night'], initial: { day: 1, night: 0 } });
        expect(rig.grade.saturationOffset).toBe(0);
        rig.setBlend({ day: 0, night: 1 });
        expect(rig.grade.saturationOffset).toBeCloseTo(-0.2, 12);
        expect(rig.grade.lift.getHex()).toBe(0x070b18);

        const renderer = { toneMapping: THREE.NoToneMapping as THREE.ToneMapping, toneMappingExposure: 1 };
        rig.applyTo(renderer);
        expect(renderer.toneMapping).toBe(THREE.CustomToneMapping);
        expect(renderer.toneMappingExposure).toBe(1.1);
        expect(STAGE_GRADE.saturationOffset).toBeCloseTo(-0.2, 12);
        expect(STAGE_GRADE.lift.getHex()).toBe(0x070b18);

        // Each draw writes the grade and the exposure, never the curve: a look probe's switch holds.
        setStageGrade(stageGradeValue());
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        rig.applyGrade(renderer);
        expect(renderer.toneMapping).toBe(THREE.ACESFilmicToneMapping);
        expect(STAGE_GRADE.lift.getHex()).toBe(0x070b18);
        rig.dispose();
    });
});
