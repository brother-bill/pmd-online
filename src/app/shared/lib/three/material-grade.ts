import * as THREE from 'three';

import {
    FURNITURE_MATERIAL_GRADES,
    MATERIAL_GRADE_SHAPE,
    type FurnitureColorRemap,
    type FurnitureMaterialGrade,
} from '../../config/furniture-material-grades.config';
import { FURNITURE_PALETTE } from '../../config/furniture-palette.config';
import { hexToRgb, rgbToLab, type Lab } from '../color/cielab';

/**
 * A furniture model's color grade at load time (#4820 part 2): the remaps
 * of `FURNITURE_MATERIAL_GRADES` injected into each of its materials'
 * programs through `onBeforeCompile`, after the map sample and the vertex
 * colors (`#include <color_fragment>`), on the surface's own color before
 * any light. The texel is taken to CIELAB, and the texels that belong to a
 * remapped cluster are moved toward the palette entry:
 *
 * - L\* by the part's difference (`partColor`: the source, or the
 *   share-weighted mean of the source and its shades), so a texel's shading
 *   and the grain around the cluster keep their contrast;
 * - a\*b\* turned by the hue difference and scaled by the chroma ratio (a
 *   gray part is translated instead, `MATERIAL_GRADE_SHAPE.minChroma`), so
 *   the part's color lands on the target exactly and each tone keeps its
 *   offset from it.
 *
 * Which texels move is a soft nearest-centre split, the one the audit's
 * k-means drew: a texel's weight is how much nearer it is to the remap's
 * colors than to every other color the model has (`keep`, and the other
 * remaps), eased to nothing past the remap's `toleranceDeltaE`.
 *
 * The numbers ride in uniforms, so every grade with the same shape (how
 * many remaps, how many colors) shares one program: a room of twenty
 * graded pieces compiles a handful of programs, not twenty. The program
 * key names that shape and the grade's version.
 *
 * `gradeLab` is the same arithmetic on the CPU, for the specs.
 */

/** A grade turned into its shader's numbers. */
export interface CompiledMaterialGrade {
    /** Every color the grade compares a texel with: each remap's source and shades, then the keep colors. */
    readonly centers: readonly Lab[];
    /** Per center, the remap it belongs to, or -1 for a color that stays. */
    readonly owners: readonly number[];
    readonly remaps: readonly CompiledRemap[];
    /** The program shape: `r<remaps>c<centers>`, centers padded to a multiple of four. */
    readonly shape: string;
}

export interface CompiledRemap {
    /** a\*b\* → M·(a\*, b\*) + t, M column-major as GLSL's `mat2(m.xy, m.zw)`. */
    readonly ab: readonly [number, number, number, number];
    /** (ΔL\*, t.a, t.b). */
    readonly shift: readonly [number, number, number];
    readonly toleranceDeltaE: number;
}

/** The program key's prefix; a bump re-keys every graded program. */
export const MATERIAL_GRADE_KEY = 'pmd-material-grade-v1'; // gitleaks:allow a shader program key, not a secret

/** Centers are padded to a multiple of this, so near shapes share a program; a pad center is never near anything. */
const CENTER_PAD = 4;
const FAR_LAB: Lab = { L: 1e4, a: 0, b: 0 };

const hexLab = (hex: string): Lab => rgbToLab(hexToRgb(hex));

/** A grade's config row → its shader's numbers. Pure. */
export function compileMaterialGrade(grade: FurnitureMaterialGrade): CompiledMaterialGrade {
    const centers: Lab[] = [];
    const owners: number[] = [];
    const remaps = grade.remaps.map((remap, index): CompiledRemap => {
        for (const color of [remap.source, ...remap.shades]) {
            centers.push(hexLab(color.hex));
            owners.push(index);
        }
        return compileRemap(partColor(remap), FURNITURE_PALETTE[remap.target].lab, remap.toleranceDeltaE);
    });
    for (const color of grade.keep) {
        centers.push(hexLab(color.hex));
        owners.push(-1);
    }
    while (centers.length % CENTER_PAD !== 0) {
        centers.push(FAR_LAB);
        owners.push(-1);
    }
    return { centers, owners, remaps, shape: `r${remaps.length}c${centers.length}` };
}

/**
 * The color a remap moves onto its target: the share-weighted mean of the
 * source and its shades in Lab (the source itself when it has none). Moving
 * the part's own middle there, rather than its darkest or lightest tone,
 * keeps every tone of it near the entry.
 */
export function partColor(remap: FurnitureColorRemap): Lab {
    const colors = [remap.source, ...remap.shades];
    const total = colors.reduce((sum, color) => sum + color.share, 0);
    if (colors.length === 1 || total <= 0) return hexLab(remap.source.hex);
    const sum = colors.reduce(
        (acc, color) => {
            const lab = hexLab(color.hex);
            return { L: acc.L + lab.L * color.share, a: acc.a + lab.a * color.share, b: acc.b + lab.b * color.share };
        },
        { L: 0, a: 0, b: 0 },
    );
    return { L: sum.L / total, a: sum.a / total, b: sum.b / total };
}

function compileRemap(source: Lab, target: Lab, toleranceDeltaE: number): CompiledRemap {
    const chroma = Math.hypot(source.a, source.b);
    let m: [number, number, number, number] = [1, 0, 0, 1];
    if (chroma >= MATERIAL_GRADE_SHAPE.minChroma) {
        const turn = Math.atan2(target.b, target.a) - Math.atan2(source.b, source.a);
        const scale = Math.min(MATERIAL_GRADE_SHAPE.maxChromaScale, Math.hypot(target.a, target.b) / chroma);
        const cos = Math.cos(turn) * scale;
        const sin = Math.sin(turn) * scale;
        // Columns (cos, sin) and (-sin, cos): a turn by `turn`, times `scale`.
        m = [cos, sin, -sin, cos];
    }
    // t puts the source on the target exactly, whatever M did to it.
    const ta = target.a - (m[0] * source.a + m[2] * source.b);
    const tb = target.b - (m[1] * source.a + m[3] * source.b);
    return { ab: m, shift: [target.L - source.L, ta, tb], toleranceDeltaE };
}

const smoothstep = (edge0: number, edge1: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
};

/** The grade's move of one Lab color, as the shader does it. */
export function gradeLab(lab: Lab, grade: CompiledMaterialGrade): Lab {
    const count = grade.remaps.length;
    const near = new Array<number>(count).fill(1e4);
    const rival = new Array<number>(count).fill(1e4);
    grade.centers.forEach((center, i) => {
        const d = Math.hypot(lab.L - center.L, lab.a - center.a, lab.b - center.b);
        for (let r = 0; r < count; r++) {
            if (grade.owners[i] === r) near[r] = Math.min(near[r], d);
            else rival[r] = Math.min(rival[r], d);
        }
    });
    let dL = 0;
    let da = 0;
    let db = 0;
    let total = 0;
    grade.remaps.forEach((remap, r) => {
        const w = remapWeight(near[r], rival[r], remap.toleranceDeltaE);
        const to = remapLab(lab, remap);
        dL += w * (to.L - lab.L);
        da += w * (to.a - lab.a);
        db += w * (to.b - lab.b);
        total += w;
    });
    const norm = Math.max(1, total);
    return { L: Math.min(100, Math.max(0, lab.L + dL / norm)), a: lab.a + da / norm, b: lab.b + db / norm };
}

/** Where one remap moves a color at full weight (L\* unclamped). */
export function remapLab(lab: Lab, remap: CompiledRemap): Lab {
    const [m0, m1, m2, m3] = remap.ab;
    return {
        L: lab.L + remap.shift[0],
        a: m0 * lab.a + m2 * lab.b + remap.shift[1],
        b: m1 * lab.a + m3 * lab.b + remap.shift[2],
    };
}

function remapWeight(near: number, rival: number, tolerance: number): number {
    const a = (near * near) ** (MATERIAL_GRADE_SHAPE.sharpness / 2);
    const b = (rival * rival) ** (MATERIAL_GRADE_SHAPE.sharpness / 2);
    const split = b / Math.max(a + b, 1e-6);
    return split * (1 - smoothstep(MATERIAL_GRADE_SHAPE.falloffStart * tolerance, tolerance, near));
}

const glslFloat = (value: number): string => (Number.isInteger(value) ? `${value}.0` : `${value}`);

/** Declarations and functions, after `#include <common>`. */
function gradeHeader(grade: CompiledMaterialGrade): string {
    const remaps = grade.remaps.length;
    const centers = grade.centers.length;
    return /* glsl */ `
#define PMD_GRADE_REMAPS ${remaps}
#define PMD_GRADE_CENTERS ${centers}
uniform vec3 pmdGradeCenter[ PMD_GRADE_CENTERS ];
uniform float pmdGradeOwner[ PMD_GRADE_CENTERS ];
uniform vec4 pmdGradeAb[ PMD_GRADE_REMAPS ];
uniform vec3 pmdGradeShift[ PMD_GRADE_REMAPS ];
uniform float pmdGradeReach[ PMD_GRADE_REMAPS ];

float pmdLabF( float t ) {
    return t > 0.008856452 ? pow( max( t, 0.0 ), 1.0 / 3.0 ) : ( 903.2963 * t + 16.0 ) / 116.0;
}
float pmdLabFInverse( float t ) {
    float cube = t * t * t;
    return cube > 0.008856452 ? cube : ( 116.0 * t - 16.0 ) / 903.2963;
}
// Linear sRGB (D65) to CIELAB, as cielab.ts does it.
vec3 pmdLinearToLab( vec3 rgb ) {
    vec3 c = max( rgb, vec3( 0.0 ) );
    float x = dot( vec3( 0.4124564, 0.3575761, 0.1804375 ), c ) / 0.95047;
    float y = dot( vec3( 0.2126729, 0.7151522, 0.072175 ), c );
    float z = dot( vec3( 0.0193339, 0.119192, 0.9503041 ), c ) / 1.08883;
    float fx = pmdLabF( x );
    float fy = pmdLabF( y );
    float fz = pmdLabF( z );
    return vec3( 116.0 * fy - 16.0, 500.0 * ( fx - fy ), 200.0 * ( fy - fz ) );
}
vec3 pmdLabToLinear( vec3 lab ) {
    float fy = ( lab.x + 16.0 ) / 116.0;
    float fx = fy + lab.y / 500.0;
    float fz = fy - lab.z / 200.0;
    float x = pmdLabFInverse( fx ) * 0.95047;
    float y = lab.x > 8.0 ? fy * fy * fy : lab.x / 903.2963;
    float z = pmdLabFInverse( fz ) * 1.08883;
    return clamp( vec3(
        3.2404542 * x - 1.5371385 * y - 0.4985314 * z,
        -0.969266 * x + 1.8760108 * y + 0.041556 * z,
        0.0556434 * x - 0.2040259 * y + 1.0572252 * z
    ), 0.0, 1.0 );
}
// The sRGB transfer both ways, for a material whose texels are display values (the lake, PMD_GRADE_DISPLAY).
vec3 pmdDisplayToLinear( vec3 c ) {
    c = clamp( c, 0.0, 1.0 );
    return mix( pow( max( c * 0.9478672986 + vec3( 0.0521327014 ), vec3( 0.0 ) ), vec3( 2.4 ) ), c * 0.0773993808, vec3( lessThanEqual( c, vec3( 0.04045 ) ) ) );
}
vec3 pmdLinearToDisplay( vec3 c ) {
    c = clamp( c, 0.0, 1.0 );
    return mix( pow( max( c, vec3( 0.0 ) ), vec3( 0.4166667 ) ) * 1.055 - vec3( 0.055 ), c * 12.92, vec3( lessThanEqual( c, vec3( 0.0031308 ) ) ) );
}
vec3 pmdMaterialGrade( vec3 rgb ) {
    vec3 lab = pmdLinearToLab( rgb );
    float near[ PMD_GRADE_REMAPS ];
    float rival[ PMD_GRADE_REMAPS ];
    for ( int r = 0; r < PMD_GRADE_REMAPS; r ++ ) {
        near[ r ] = 1e4;
        rival[ r ] = 1e4;
    }
    for ( int i = 0; i < PMD_GRADE_CENTERS; i ++ ) {
        float d = distance( lab, pmdGradeCenter[ i ] );
        for ( int r = 0; r < PMD_GRADE_REMAPS; r ++ ) {
            if ( abs( pmdGradeOwner[ i ] - float( r ) ) < 0.5 ) near[ r ] = min( near[ r ], d );
            else rival[ r ] = min( rival[ r ], d );
        }
    }
    vec3 moved = vec3( 0.0 );
    float total = 0.0;
    for ( int r = 0; r < PMD_GRADE_REMAPS; r ++ ) {
        float a = pow( max( near[ r ], 0.0 ), ${glslFloat(MATERIAL_GRADE_SHAPE.sharpness)} );
        float b = pow( max( rival[ r ], 0.0 ), ${glslFloat(MATERIAL_GRADE_SHAPE.sharpness)} );
        float w = b / max( a + b, 1e-6 );
        w *= 1.0 - smoothstep( ${glslFloat(MATERIAL_GRADE_SHAPE.falloffStart)} * pmdGradeReach[ r ], pmdGradeReach[ r ], near[ r ] );
        vec4 m = pmdGradeAb[ r ];
        vec3 to = vec3( lab.x + pmdGradeShift[ r ].x, mat2( m.xy, m.zw ) * lab.yz + pmdGradeShift[ r ].yz );
        moved += w * ( to - lab );
        total += w;
    }
    lab += moved / max( 1.0, total );
    return pmdLabToLinear( vec3( clamp( lab.x, 0.0, 100.0 ), lab.yz ) );
}
`;
}

/** The line it follows: the map sample and the vertex colors are in `diffuseColor` by then. */
const AFTER_COLOR = '#include <color_fragment>';
const AFTER_COMMON = '#include <common>';
/**
 * A material that defines this reads its texels as DISPLAY values: the
 * lake's pixels-in, pixels-out pipeline (doc 44 §5.3), whose models'
 * textures are `NoColorSpace` and whose color factors are display values
 * (`lakeModelLook`). The grade's centers are linear CIELAB, so the color
 * is decoded before the grade and encoded after it, and a texel lands on
 * the same palette entry as it does in the room and the camp. Without it,
 * a display value read as linear sits far lighter in CIELAB than the
 * cluster it belongs to, and the grade misses it.
 */
export const MATERIAL_GRADE_DISPLAY = 'PMD_GRADE_DISPLAY';
const GRADE_LINE = `
#ifdef ${MATERIAL_GRADE_DISPLAY}
	diffuseColor.rgb = pmdLinearToDisplay( pmdMaterialGrade( pmdDisplayToLinear( diffuseColor.rgb ) ) );
#else
	diffuseColor.rgb = pmdMaterialGrade( diffuseColor.rgb );
#endif`;

/** Each graded material's grade, for `materialGradeOf` (the audit's albedo stand-in reads it). */
const graded = new WeakMap<THREE.Material, CompiledMaterialGrade>();

/** The grade a material carries, or null. */
export function materialGradeOf(material: THREE.Material): CompiledMaterialGrade | null {
    return graded.get(material) ?? null;
}

/** The program key a graded material adds to whatever key it already had. */
export function materialGradeKey(grade: CompiledMaterialGrade): string {
    return `${MATERIAL_GRADE_KEY}:${grade.shape}`;
}

/**
 * Grade one material: the shader patch, its uniforms and its program key.
 * Keeps any `onBeforeCompile` it already has. A material already graded is
 * left as it is (false). A clone of it (a view's fade or ghost copy) is
 * graded the same, since three's `Material.copy` copies neither the hook
 * nor the key.
 */
export function applyMaterialGrade(material: THREE.Material, grade: CompiledMaterialGrade): boolean {
    if (graded.has(material) || grade.remaps.length === 0) return false;
    graded.set(material, grade);
    const uniforms = {
        pmdGradeCenter: { value: grade.centers.map(c => new THREE.Vector3(c.L, c.a, c.b)) },
        pmdGradeOwner: { value: [...grade.owners] },
        pmdGradeAb: { value: grade.remaps.map(r => new THREE.Vector4(...r.ab)) },
        pmdGradeShift: { value: grade.remaps.map(r => new THREE.Vector3(...r.shift)) },
        pmdGradeReach: { value: grade.remaps.map(r => r.toleranceDeltaE) },
    };
    const before = material.onBeforeCompile.bind(material);
    const cacheKey = material.customProgramCacheKey.bind(material);
    const clone = material.clone.bind(material);
    material.onBeforeCompile = (shader, renderer) => {
        before(shader, renderer);
        patchGradeShader(shader, grade, uniforms);
    };
    const key = materialGradeKey(grade);
    material.customProgramCacheKey = () => `${cacheKey()}|${key}`;
    material.clone = () => {
        const copy = clone();
        applyMaterialGrade(copy, grade);
        return copy;
    };
    material.needsUpdate = true;
    return true;
}

/** The text half of the patch: what `onBeforeCompile` does to a program's shader. Exported for the spec. */
export function patchGradeShader(
    shader: Pick<THREE.WebGLProgramParametersWithUniforms, 'fragmentShader' | 'uniforms'>,
    grade: CompiledMaterialGrade,
    uniforms: Record<string, THREE.IUniform>,
): void {
    // A program without either line (a custom shader) is left whole rather than half patched.
    if (!shader.fragmentShader.includes(AFTER_COLOR) || !shader.fragmentShader.includes(AFTER_COMMON)) return;
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
        .replace(AFTER_COMMON, `${AFTER_COMMON}\n${gradeHeader(grade)}`)
        .replace(AFTER_COLOR, `${AFTER_COLOR}${GRADE_LINE}`);
}

/** Every material under `root`, each once. */
function materialsUnder(root: THREE.Object3D): Set<THREE.Material> {
    const materials = new Set<THREE.Material>();
    root.traverse(child => {
        const mesh = child as Partial<THREE.Mesh>;
        const own = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        for (const material of own) materials.add(material);
    });
    return materials;
}

/** Grade every material of a model; how many were graded. */
export function gradeModel(root: THREE.Object3D, grade: CompiledMaterialGrade): number {
    let count = 0;
    for (const material of materialsUnder(root)) if (applyMaterialGrade(material, grade)) count++;
    return count;
}

const compiledById = new Map<string, CompiledMaterialGrade | null>();

/**
 * A model id's compiled grade from `grades` (the shipped table by default),
 * or null for a model with none (every keep row, the lake, the scenery).
 */
export function materialGradeFor(
    id: string,
    grades: Readonly<Record<string, FurnitureMaterialGrade>> = FURNITURE_MATERIAL_GRADES,
): CompiledMaterialGrade | null {
    const row = Object.prototype.hasOwnProperty.call(grades, id) ? grades[id] : undefined;
    if (!row) return null;
    if (grades !== FURNITURE_MATERIAL_GRADES) return compileMaterialGrade(row);
    let compiled = compiledById.get(id);
    if (compiled === undefined) {
        compiled = compileMaterialGrade(row);
        compiledById.set(id, compiled);
    }
    return compiled;
}
