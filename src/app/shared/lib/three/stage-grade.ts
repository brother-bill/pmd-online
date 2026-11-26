import * as THREE from 'three';

/**
 * The time-of-day grade, in the tone curve (parent #4819, doc 79 §13): the
 * rig's ACES, then a per-row TINT, SATURATION and LIFT, laid on the picture
 * as the last step before the sRGB encode. It lives in three's own
 * `tonemapping_pars_fragment`, as its `CustomToneMapping`, so every program
 * that includes `tonemapping_fragment` takes it: lit and unlit materials,
 * the sky, the actors' billboards, the particles and the glows, and the
 * post chain's `OutputPass`, which is where the curve runs at High and
 * Ultra. Low has no post chain, and each program grades itself there, by the
 * same function. A grade never builds a program: it rides in one uniform.
 *
 * - **The uniform** is one struct, `pmdGrade` (`STAGE_GRADE`), shared by
 *   every program. `installStageGrade` adds it to each built-in material's
 *   uniforms in `THREE.ShaderLib`: three clones those per program, and a
 *   uniform whose value is a plain object is cloned by reference, so every
 *   built-in program reads the one object. A `ShaderMaterial` spreads
 *   `stageGradeUniforms()` into its own uniforms, and the post chain puts
 *   it on its `OutputPass`. The view that draws writes it before each frame
 *   (`StageLightRig.applyTo`), so the camp and the room each draw under
 *   their own.
 * - **Each member is its OFFSET from no grade** (`tintOffset` = tint − 1,
 *   `saturationOffset` = saturation − 1, `lift`), so a program that never
 *   received the value (zeros) draws plain ACES rather than black.
 * - **Two defines** say how a material takes it. `PMD_GRADE_NO_CURVE`: an
 *   unlit layer authored in display values (the snow, the fire, the glows)
 *   takes the grade without ACES or exposure, as it took no curve before.
 *   `PMD_GRADE_ADDITIVE`: an additive layer takes the tint, the saturation
 *   and the lift's scale but not its offset, which would add the lift once
 *   per layer over everything behind it. Both are linear, so they commute
 *   with the blend: a graded layer over a graded frame is the graded sum.
 *   `stageGradeDefines` sets them.
 *
 * `gradeColour` is the same arithmetic on the CPU (`acesFilmic` in
 * `card-lighting.ts` ends in it), for the specs.
 */

/** One row's grade, as a config writes it. Colours are sRGB hex. */
export interface StageGradeRow {
    /**
     * Multiplies the curve's output: white is none. It is a HUE: the colour
     * is held to a luminance of 1 before it multiplies (`blendStageGrade`),
     * so a grade moves the colour and never the brightness, which is the
     * rows' exposure. 0xc8d4ff and 0x6470a0 are the same cool tint.
     */
    readonly tint: number;
    /** 1 keeps the colour, 0 is grey, above 1 is richer (about the Rec. 709 luminance). */
    readonly saturation: number;
    /** The colour black is drawn as: black is none. Everything above it is scaled into the rest. */
    readonly lift: number;
}

/** No grade: plain ACES. */
export const NEUTRAL_GRADE: StageGradeRow = { tint: 0xffffff, saturation: 1, lift: 0x000000 };

/** A grade as the shader reads it: linear colours (working space), and each member as its offset from none. */
export interface StageGradeValue {
    readonly tintOffset: THREE.Color;
    saturationOffset: number;
    readonly lift: THREE.Color;
}

export function stageGradeValue(): StageGradeValue {
    return { tintOffset: new THREE.Color(0, 0, 0), saturationOffset: 0, lift: new THREE.Color(0, 0, 0) };
}

/**
 * The one grade every program reads (a plain object, so three's
 * `cloneUniforms` keeps it by reference). Written by the view that draws,
 * before it draws (`setStageGrade`).
 */
export const STAGE_GRADE: StageGradeValue = stageGradeValue();

/** The uniform's name in GLSL, and in every material's uniforms. */
export const STAGE_GRADE_UNIFORM = 'pmdGrade';

/** The defines a material takes the grade by (see the file's note). */
export const STAGE_GRADE_NO_CURVE = 'PMD_GRADE_NO_CURVE';
export const STAGE_GRADE_ADDITIVE = 'PMD_GRADE_ADDITIVE';

/** Rec. 709 luminance weights, the saturation's grey axis (as `luminance` in `card-lighting.ts`). */
const LUMA = [0.2126, 0.7152, 0.0722] as const;

/** The stub three ships for `CustomToneMapping`, which `installStageGrade` replaces. */
export const CUSTOM_TONE_MAPPING_STUB = 'vec3 CustomToneMapping( vec3 color ) { return color; }';

/**
 * The graded curve, in `tonemapping_pars_fragment` after three's own
 * operators (so `ACESFilmicToneMapping` is defined above it).
 */
export const STAGE_GRADE_GLSL = /* glsl */ `
struct PmdGrade {
	vec3 tintOffset;
	float saturationOffset;
	vec3 lift;
};
uniform PmdGrade ${STAGE_GRADE_UNIFORM};

vec3 pmdStageGrade( vec3 color ) {
	color *= vec3( 1.0 ) + ${STAGE_GRADE_UNIFORM}.tintOffset;
	float pmdGradeLuma = dot( color, vec3( ${LUMA.join(', ')} ) );
	color = max( mix( vec3( pmdGradeLuma ), color, 1.0 + ${STAGE_GRADE_UNIFORM}.saturationOffset ), vec3( 0.0 ) );
	color *= vec3( 1.0 ) - ${STAGE_GRADE_UNIFORM}.lift;
#ifndef ${STAGE_GRADE_ADDITIVE}
	color += ${STAGE_GRADE_UNIFORM}.lift;
#endif
	return color;
}

vec3 CustomToneMapping( vec3 color ) {
#ifndef ${STAGE_GRADE_NO_CURVE}
	color = ACESFilmicToneMapping( color );
#endif
	return saturate( pmdStageGrade( color ) );
}
`;

/** The uniform as a material holds it. One object, shared. */
const GRADE_UNIFORM: THREE.IUniform<StageGradeValue> = { value: STAGE_GRADE };

/**
 * Put the graded curve into three's tone mapping chunk and the grade's
 * uniform onto every built-in material. Idempotent (it reads what is
 * there, never a flag of its own), and global by nature: `THREE.ShaderChunk`
 * and `THREE.ShaderLib` are one object per page. Call it
 * before the first program builds (every `StageLightRig` does, and every
 * `stageGradeUniforms`). Programs that do not use `CustomToneMapping` (the
 * lake, the Colosseum: plain ACES) are untouched: they declare an unused
 * uniform and never call the function.
 */
export function installStageGrade(): void {
    const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
    if (!chunk.includes('pmdStageGrade')) {
        if (!chunk.includes(CUSTOM_TONE_MAPPING_STUB)) throw new Error('stage-grade: three\'s CustomToneMapping stub moved; re-check tonemapping_pars_fragment');
        THREE.ShaderChunk.tonemapping_pars_fragment = chunk.replace(CUSTOM_TONE_MAPPING_STUB, STAGE_GRADE_GLSL);
    }
    for (const shader of Object.values(THREE.ShaderLib)) {
        (shader.uniforms as Record<string, THREE.IUniform>)[STAGE_GRADE_UNIFORM] = GRADE_UNIFORM;
    }
}

/** The grade's uniform, for a `ShaderMaterial`'s own uniforms (spread it in). Installs the curve. */
export function stageGradeUniforms(): { readonly [STAGE_GRADE_UNIFORM]: THREE.IUniform<StageGradeValue> } {
    installStageGrade();
    return { [STAGE_GRADE_UNIFORM]: GRADE_UNIFORM };
}

/** How a material takes the grade: through the curve (the default), or without it, and with or without the lift's offset. */
export interface StageGradeHow {
    /** Unlit, authored in display values: the grade without ACES or exposure. */
    readonly noCurve?: boolean;
    /** Additive: no lift offset. */
    readonly additive?: boolean;
}

/** The defines for `how`, to spread into a material's `defines`. */
export function stageGradeDefines(how: StageGradeHow): Record<string, string> {
    const defines: Record<string, string> = {};
    if (how.noCurve) defines[STAGE_GRADE_NO_CURVE] = '';
    if (how.additive) defines[STAGE_GRADE_ADDITIVE] = '';
    return defines;
}

/**
 * Have a built-in material take the grade `how` says: tone-mapped (so its
 * program includes the curve), with the defines. For an unlit layer that
 * was kept out of the curve (`toneMapped: false`) and should still take the
 * time of day: `{ noCurve: true }` keeps its colours off ACES.
 */
export function gradeMaterial<M extends THREE.Material>(material: M, how: StageGradeHow): M {
    installStageGrade();
    material.toneMapped = true;
    material.defines = { ...(material.defines ?? {}), ...stageGradeDefines(how) };
    material.needsUpdate = true;
    return material;
}

/**
 * A row's grade, mixed by a blend: tint and lift in sRGB (as the rig's
 * colours), saturation linearly. The mixed tint is then held to a luminance
 * of 1 (a hue, `StageGradeRow.tint`).
 */
export function blendStageGrade<T extends string>(
    order: readonly T[],
    grades: Readonly<Record<T, StageGradeRow>>,
    blend: Readonly<Record<T, number>>,
    out: StageGradeValue,
): StageGradeValue {
    let tr = 0, tg = 0, tb = 0, lr = 0, lg = 0, lb = 0, saturation = 0;
    for (const t of order) {
        const w = blend[t];
        const { tint, lift } = grades[t];
        tr += (((tint >> 16) & 255) / 255) * w;
        tg += (((tint >> 8) & 255) / 255) * w;
        tb += ((tint & 255) / 255) * w;
        lr += (((lift >> 16) & 255) / 255) * w;
        lg += (((lift >> 8) & 255) / 255) * w;
        lb += ((lift & 255) / 255) * w;
        saturation += grades[t].saturation * w;
    }
    // A hue, never a brightness: the tint is held to a luminance of 1 (the rows' exposure is the brightness).
    const tint = out.tintOffset.setRGB(tr, tg, tb, THREE.SRGBColorSpace);
    const luma = LUMA[0] * tint.r + LUMA[1] * tint.g + LUMA[2] * tint.b;
    if (luma > 1e-4) tint.multiplyScalar(1 / luma);
    else tint.setRGB(1, 1, 1);
    tint.r -= 1;
    tint.g -= 1;
    tint.b -= 1;
    out.lift.setRGB(lr, lg, lb, THREE.SRGBColorSpace);
    out.saturationOffset = saturation - 1;
    return out;
}

/** One row's grade as the shader reads it. */
export function stageGradeOf(row: StageGradeRow, out = stageGradeValue()): StageGradeValue {
    return blendStageGrade(['row'], { row }, { row: 1 }, out);
}

/** Copy a grade into the shared uniform (`STAGE_GRADE`): every frame, so it never installs (the rig did). */
export function setStageGrade(grade: StageGradeValue): void {
    STAGE_GRADE.tintOffset.copy(grade.tintOffset);
    STAGE_GRADE.saturationOffset = grade.saturationOffset;
    STAGE_GRADE.lift.copy(grade.lift);
}

/**
 * `pmdStageGrade` on the CPU, on a colour already through the curve (linear,
 * 0..1), into `out`: what the shader does after ACES. `additive` drops the
 * lift's offset, as `PMD_GRADE_ADDITIVE` does. Clamped to 0..1, as
 * `CustomToneMapping` returns.
 */
export function gradeColour(colour: THREE.Color, grade: StageGradeValue, out = new THREE.Color(), additive = false): THREE.Color {
    const { tintOffset, lift } = grade;
    let r = colour.r * (1 + tintOffset.r);
    let g = colour.g * (1 + tintOffset.g);
    let b = colour.b * (1 + tintOffset.b);
    const luma = LUMA[0] * r + LUMA[1] * g + LUMA[2] * b;
    const s = 1 + grade.saturationOffset;
    r = Math.max(0, luma + (r - luma) * s);
    g = Math.max(0, luma + (g - luma) * s);
    b = Math.max(0, luma + (b - luma) * s);
    r *= 1 - lift.r;
    g *= 1 - lift.g;
    b *= 1 - lift.b;
    if (!additive) {
        r += lift.r;
        g += lift.g;
        b += lift.b;
    }
    const clamp = (v: number) => THREE.MathUtils.clamp(v, 0, 1);
    return out.setRGB(clamp(r), clamp(g), clamp(b));
}
