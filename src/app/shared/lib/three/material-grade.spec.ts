import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import {
    FURNITURE_MATERIAL_GRADES,
    type FurnitureMaterialGrade,
} from '../../config/furniture-material-grades.config';
import { FURNITURE_PALETTE } from '../../config/furniture-palette.config';
import { deltaE, hexToRgb, rgbToLab, type Lab } from '../color/cielab';
import {
    applyMaterialGrade,
    compileMaterialGrade,
    gradeLab,
    gradeModel,
    materialGradeFor,
    materialGradeKey,
    materialGradeOf,
    MATERIAL_GRADE_KEY,
    partColor,
    remapLab,
} from './material-grade';

const lab = (hex: string): Lab => rgbToLab(hexToRgb(hex));

/** `table`'s one wood onto Orchard Oak, and `bed`'s: a wood beside a red blanket it must leave. */
const TABLE: FurnitureMaterialGrade = {
    remaps: [{ source: { hex: '#b1460f', share: 1 }, shades: [], toleranceDeltaE: 24, target: 'orchardOak' }],
    keep: [],
};
const BED: FurnitureMaterialGrade = {
    remaps: [{ source: { hex: '#aa571f', share: 0.42 }, shades: [], toleranceDeltaE: 20, target: 'orchardOak' }],
    keep: [{ hex: '#d6181b', share: 0.38 }, { hex: '#f6d6c7', share: 0.16 }, { hex: '#ebb376', share: 0.04 }],
};
/** A gray stone source (C* under `minChroma`) moved by translation. */
const STONE: FurnitureMaterialGrade = {
    remaps: [{ source: { hex: '#b4b4b3', share: 0.3 }, shades: [{ hex: '#949595', share: 0.23 }], toleranceDeltaE: 20, target: 'riverStone' }],
    keep: [{ hex: '#c33b2c', share: 0.2 }],
};

/** What three hands `onBeforeCompile` for a lit glTF material. */
function standardShader(): THREE.WebGLProgramParametersWithUniforms {
    return {
        fragmentShader: THREE.ShaderLib.physical.fragmentShader,
        vertexShader: THREE.ShaderLib.physical.vertexShader,
        uniforms: {},
    } as unknown as THREE.WebGLProgramParametersWithUniforms;
}

function compileOf(material: THREE.Material): THREE.WebGLProgramParametersWithUniforms {
    const shader = standardShader();
    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    return shader;
}

describe('gradeLab', () => {
    it('lands a lone source on its palette entry exactly', () => {
        for (const grade of [TABLE, BED]) {
            const moved = gradeLab(lab(grade.remaps[0].source.hex), compileMaterialGrade(grade));
            expect(deltaE(moved, FURNITURE_PALETTE[grade.remaps[0].target].lab)).toBeLessThan(0.5);
        }
    });

    it("lands a part with shades by its share-weighted mean, its tones either side of the entry", () => {
        const part = partColor(STONE.remaps[0]);
        const [light, dark] = [lab('#b4b4b3'), lab('#949595')];
        expect(part.L).toBeCloseTo((light.L * 0.3 + dark.L * 0.23) / 0.53, 5);
        const stone = compileMaterialGrade(STONE);
        expect(deltaE(gradeLab(part, stone), FURNITURE_PALETTE.riverStone.lab)).toBeLessThan(0.5);
        const target = FURNITURE_PALETTE.riverStone.lab.L;
        expect(gradeLab(light, stone).L).toBeGreaterThan(target);
        expect(gradeLab(dark, stone).L).toBeLessThan(target);
    });

    it("keeps a texel's shading: a texel darker than the source by L* 10 lands L* 10 under the target", () => {
        const source = lab('#b1460f');
        const shaded = gradeLab({ ...source, L: source.L - 10 }, compileMaterialGrade(TABLE));
        expect(shaded.L).toBeCloseTo(FURNITURE_PALETTE.orchardOak.lab.L - 10, 0);
    });

    it('leaves a color the model keeps, and a color past the tolerance', () => {
        const bed = compileMaterialGrade(BED);
        for (const kept of BED.keep) expect(deltaE(gradeLab(lab(kept.hex), bed), lab(kept.hex))).toBeLessThan(1);
        const far = lab('#2050d0');
        expect(gradeLab(far, compileMaterialGrade(TABLE))).toEqual(far);
    });

    it("moves a source's shades by the source's own shift, keeping the step between them", () => {
        const stone = compileMaterialGrade(STONE);
        const [light, dark] = [lab('#b4b4b3'), lab('#949595')];
        const step = light.L - dark.L;
        expect(gradeLab(light, stone).L - gradeLab(dark, stone).L).toBeCloseTo(step, 0);
        expect(deltaE(gradeLab(lab('#c33b2c'), stone), lab('#c33b2c'))).toBeLessThan(1);
    });

    it('moves a texel halfway between a source and a kept color part of the way', () => {
        // A tolerance wide enough that the halfway texel is past no outer bound: the split alone decides.
        const bed = compileMaterialGrade({ ...BED, remaps: [{ ...BED.remaps[0], toleranceDeltaE: 30 }] });
        const [wood, blanket] = [lab('#aa571f'), lab('#d6181b')];
        const halfway = { L: (wood.L + blanket.L) / 2, a: (wood.a + blanket.a) / 2, b: (wood.b + blanket.b) / 2 };
        const moved = deltaE(gradeLab(halfway, bed), halfway);
        const full = deltaE(wood, FURNITURE_PALETTE.orchardOak.lab);
        expect(moved).toBeGreaterThan(0.2 * full);
        expect(moved).toBeLessThan(0.8 * full);
    });
});

describe('applyMaterialGrade', () => {
    it('injects the grade after the map sample and the vertex colors, and its functions after common', () => {
        const material = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
        expect(applyMaterialGrade(material, compileMaterialGrade(BED))).toBe(true);
        const shader = compileOf(material);
        const text = shader.fragmentShader;
        const call = text.indexOf('diffuseColor.rgb = pmdMaterialGrade( diffuseColor.rgb );');
        expect(call).toBeGreaterThan(text.indexOf('#include <map_fragment>'));
        expect(call).toBeGreaterThan(text.indexOf('#include <color_fragment>'));
        expect(call).toBeLessThan(text.indexOf('#include <alphamap_fragment>'));
        expect(text.indexOf('vec3 pmdMaterialGrade( vec3 rgb )')).toBeGreaterThan(text.indexOf('#include <common>'));
        expect(text.indexOf('vec3 pmdMaterialGrade( vec3 rgb )')).toBeLessThan(text.indexOf('void main()'));
        expect(text).toContain('#define PMD_GRADE_REMAPS 1');
        expect(text).toContain('#define PMD_GRADE_CENTERS 4');
        expect(Object.keys(shader.uniforms)).toEqual(
            expect.arrayContaining(['pmdGradeCenter', 'pmdGradeOwner', 'pmdGradeAb', 'pmdGradeShift', 'pmdGradeReach']),
        );
        expect(shader.uniforms['pmdGradeReach'].value).toEqual([20]);
        // The vertex shader is three's own.
        expect(shader.vertexShader).toBe(THREE.ShaderLib.physical.vertexShader);
    });

    it('patches an unlit material too (the audit albedo pass, KHR_materials_unlit)', () => {
        const material = new THREE.MeshBasicMaterial();
        applyMaterialGrade(material, compileMaterialGrade(TABLE));
        const shader = { fragmentShader: THREE.ShaderLib.basic.fragmentShader, vertexShader: '', uniforms: {} };
        material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
        expect(shader.fragmentShader).toContain('pmdMaterialGrade( diffuseColor.rgb )');
    });

    it('gives a graded program its own cache key, and grades of another shape another', () => {
        const plain = new THREE.MeshStandardMaterial();
        const table = new THREE.MeshStandardMaterial();
        const bed = new THREE.MeshStandardMaterial();
        applyMaterialGrade(table, compileMaterialGrade(TABLE));
        // Five colors to compare with: padded to eight, where TABLE's one pads to four.
        applyMaterialGrade(bed, compileMaterialGrade({ ...BED, keep: [...BED.keep, { hex: '#202020', share: 0.02 }] }));
        const keys = [plain, table, bed].map(material => material.customProgramCacheKey());
        expect(new Set(keys).size).toBe(3);
        expect(table.customProgramCacheKey()).toContain(MATERIAL_GRADE_KEY);
        expect(table.customProgramCacheKey()).toContain(materialGradeKey(compileMaterialGrade(TABLE)));
        expect(plain.customProgramCacheKey()).not.toContain(MATERIAL_GRADE_KEY);
    });

    it('lets two grades of one shape share a program, each with its own numbers', () => {
        const other: FurnitureMaterialGrade = {
            remaps: [{ source: { hex: '#cd4c1c', share: 1 }, shades: [], toleranceDeltaE: 18, target: 'hearthWalnut' }],
            keep: [],
        };
        const [a, b] = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()];
        applyMaterialGrade(a, compileMaterialGrade(TABLE));
        applyMaterialGrade(b, compileMaterialGrade(other));
        expect(a.customProgramCacheKey()).toBe(b.customProgramCacheKey());
        const [sa, sb] = [compileOf(a), compileOf(b)];
        expect(sa.fragmentShader).toBe(sb.fragmentShader);
        expect(sa.uniforms['pmdGradeShift'].value).not.toEqual(sb.uniforms['pmdGradeShift'].value);
        expect(sa.uniforms['pmdGradeReach'].value).toEqual([24]);
        expect(sb.uniforms['pmdGradeReach'].value).toEqual([18]);
    });

    it('keeps a hook the material already had, and grades a material once', () => {
        const material = new THREE.MeshStandardMaterial();
        material.onBeforeCompile = shader => {
            shader.fragmentShader = `// earlier\n${shader.fragmentShader}`;
        };
        material.customProgramCacheKey = () => 'earlier';
        const grade = compileMaterialGrade(TABLE);
        expect(applyMaterialGrade(material, grade)).toBe(true);
        expect(applyMaterialGrade(material, compileMaterialGrade(BED))).toBe(false);
        const text = compileOf(material).fragmentShader;
        expect(text.startsWith('// earlier')).toBe(true);
        expect(text.split('vec3 pmdMaterialGrade( vec3 rgb )').length).toBe(2);
        expect(material.customProgramCacheKey()).toBe(`earlier|${materialGradeKey(grade)}`);
        expect(materialGradeOf(material)).toBe(grade);
    });

    it("keeps the grade on a clone (a view's fade or ghost copy)", () => {
        const material = new THREE.MeshStandardMaterial();
        const grade = compileMaterialGrade(BED);
        applyMaterialGrade(material, grade);
        const copy = material.clone();
        expect(copy).not.toBe(material);
        expect(materialGradeOf(copy)).toBe(grade);
        expect(copy.customProgramCacheKey()).toBe(material.customProgramCacheKey());
        expect(compileOf(copy).fragmentShader).toContain('pmdMaterialGrade( diffuseColor.rgb )');
        expect(materialGradeOf(copy.clone())).toBe(grade);
    });

    it('leaves a program without the lines it follows whole', () => {
        const material = new THREE.ShaderMaterial({ fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }' });
        applyMaterialGrade(material, compileMaterialGrade(TABLE));
        const shader = { fragmentShader: material.fragmentShader, vertexShader: '', uniforms: {} };
        material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
        expect(shader.fragmentShader).toBe(material.fragmentShader);
        expect(shader.uniforms).toEqual({});
    });
});

describe('gradeModel and materialGradeFor', () => {
    it('grades each material of a model once, shared or not', () => {
        const shared = new THREE.MeshStandardMaterial();
        const root = new THREE.Group();
        root.add(
            new THREE.Mesh(new THREE.BoxGeometry(), shared),
            new THREE.Mesh(new THREE.BoxGeometry(), shared),
            new THREE.Mesh(new THREE.BoxGeometry(), [new THREE.MeshStandardMaterial(), shared]),
        );
        expect(gradeModel(root, compileMaterialGrade(TABLE))).toBe(2);
    });

    it('leaves a model with no grade untouched: no row, no compile, no hook', () => {
        expect(materialGradeFor('forest-tree')).toBeNull();
        expect(materialGradeFor('lake_signboard')).toBeNull();
        expect(materialGradeFor('chest')).toBeNull();
        expect(materialGradeFor('toString')).toBeNull();
        const material = new THREE.MeshStandardMaterial();
        const before = material.customProgramCacheKey();
        expect(materialGradeOf(material)).toBeNull();
        expect(material.onBeforeCompile).toBe(THREE.Material.prototype.onBeforeCompile);
        expect(material.customProgramCacheKey()).toBe(before);
    });

    it('compiles every shipped grade, each part landing on its target', () => {
        const misses = Object.entries(FURNITURE_MATERIAL_GRADES).flatMap(([id, row]) => {
            const grade = materialGradeFor(id);
            if (!grade) return [`${id}: no grade`];
            expect(materialGradeFor(id)).toBe(grade);
            return row.remaps.flatMap((remap, r) => {
                const target = FURNITURE_PALETTE[remap.target].lab;
                // The part's color, moved at full weight, is the entry.
                const part = deltaE(remapLab(partColor(remap), grade.remaps[r]), target) > 0.5 ? [`${id}: part`] : [];
                // A lone source is itself a texel the grade moves all the way.
                const lone = remap.shades.length === 0 && deltaE(gradeLab(lab(remap.source.hex), grade), target) > 0.5 ? [`${id}: source`] : [];
                return [...part, ...lone];
            });
        });
        expect(misses).toEqual([]);
    });

    it('reads another table when given one (the audit before capture passes none)', () => {
        expect(materialGradeFor('table', {})).toBeNull();
        expect(materialGradeFor('table', { table: TABLE })?.remaps).toHaveLength(1);
    });
});
