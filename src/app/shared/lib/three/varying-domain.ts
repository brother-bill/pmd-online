/**
 * A varying read inside the range its vertices span. Free of three.js.
 *
 * The post chain's target is multisampled (`CAMP_3D.post.msaaSamples`). A
 * pixel a triangle's edge only partly covers is still shaded once, at its
 * center, and when the center is off the triangle every varying there is
 * EXTRAPOLATED past the triangle's own vertices. Across a face seen at a
 * fair angle that is a hair (a uv of 1.01: the light column's NaN,
 * `shader-pow-base.spec.ts`). Across a sliver it is not: a blade or a leaf
 * card turned edge-on to the lens, or a terrain triangle on a crest, is a
 * fraction of a pixel wide on screen, so the half pixel to the center is
 * many times its width, and a varying that runs 0 to 1 across it reads
 * tens or hundreds there. A vertex color then lights the sample tens or
 * hundreds of times too bright (or as far below black), in a half-float
 * target that keeps it. One sample in four is enough for the bloom to
 * spread it (owner capture 2026-11-27, `bloom-prefilter.ts`).
 *
 * How often and how hot follow from the same number: the thinner the
 * sliver, the less often a sample lands on it and the further off the
 * value, which is the capture's picture, a glint now and then and a burst
 * rarely. Wind turns thousands of cards through edge-on every second.
 *
 * So a fragment shader reads such a varying clamped to what its vertices
 * can hold. Inside a triangle that changes nothing: interpolation never
 * leaves the range.
 */

/**
 * The most a vertex color reads, per channel: over every color the views
 * write (a palette color times a shade of at most 1.1, times an instance
 * tint of at most about 1.2), and under anything an extrapolation worth
 * guarding against yields.
 */
export const VERTEX_COLOR_MAX = 2;

/** Where three declares the fragment's `vColor`: the guard follows it. */
export const COLOR_PARS_ANCHOR = '#include <color_pars_fragment>';

/** The name the guard reads `vColor` through: there once, a shader is guarded. */
const GUARD = 'pmdVertexColor';

// (GLSL notes, kept out of the shipped string:)
// The function reads the varying, and the define after it sends every
// later `vColor` in the program through the function: three's own
// `color_fragment` and a view's patch alike, whichever anchors they hang
// off.
export const VERTEX_COLOR_GUARD_GLSL = /* glsl */ `
#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
vec4 ${GUARD}() { return clamp( vColor, 0.0, ${VERTEX_COLOR_MAX.toFixed(1)} ); }
#define vColor ${GUARD}()
#endif
`;

/**
 * A built-in material's fragment shader with its vertex color read inside
 * its range (`onBeforeCompile`'s `shader.fragmentShader`). Idempotent.
 */
export function guardVertexColor(fragmentShader: string): string {
    if (fragmentShader.includes(GUARD)) return fragmentShader;
    return fragmentShader.replace(COLOR_PARS_ANCHOR, `${COLOR_PARS_ANCHOR}\n${VERTEX_COLOR_GUARD_GLSL}`);
}
