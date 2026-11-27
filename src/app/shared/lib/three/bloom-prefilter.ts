/**
 * What the stage sets' bloom reads (`stage-post.ts`), made safe: the high
 * pass in front of `UnrealBloomPass`'s blur, with three's own threshold
 * and one step before it. Free of three.js, so its spec is.
 *
 * Owner capture 2026-11-27 (the camp in 3D at High, 1920x1080): about once
 * every 15 to 20 frames a soft white orb stood somewhere for ONE frame, 10
 * px wide once, 80 px once, 600 px and blown out once; the room showed one
 * of 250 px. That is an HDR firefly. The scene is drawn into a half-float
 * target, where one sample can hold any value, and three's high pass
 * (`LuminosityHighPassShader`) hands whatever clears the threshold to the
 * blur as it is. The blur runs five mips, each wider, so a pixel a
 * thousand times too bright comes out as a glow whose width follows how
 * hot the pixel was: the same texel that would have been one white dot
 * without bloom.
 *
 * Engines guard the bloom's input for this, whatever wrote the pixel, and
 * so does this pass, in order:
 *
 * 1. **Not a finite color blooms nothing.** A NaN or an Inf in any channel
 *    (or a value past what a half float holds) makes the texel black. A
 *    NaN that reaches the blur comes out as a grey block over most of the
 *    screen (owner playtest 2026-11-15, `shader-pow-base.spec.ts`).
 * 2. **No negative light.** Each channel is held at 0 or more.
 * 3. **The luminance is held to `maxLuminance`**, the color scaled as a
 *    whole, so its hue is kept. The view's number
 *    (`StagePostNumbers.bloom.maxLuminance`): above the brightest value
 *    the view writes on purpose, so no highlight it means to draw changes,
 *    and a few times the threshold, so a rogue pixel blooms as the
 *    brightest real highlight does and never wider.
 *
 * Only the bloom's INPUT is held. The picture's own pixel goes to the
 * output pass untouched, so a real highlight over the cap is as bright as
 * it was; its glow alone is the cap's.
 *
 * `bloomPrefilterColor` is the same arithmetic on the CPU, for the spec.
 */

/** The largest value a half float holds: past it a texel reads back as Inf. */
export const BLOOM_FINITE_MAX = 65504;

/** Rec. 709 luminance weights (as `luminance` in `card-lighting.ts` and three's own `luminance`). */
const LUMA = [0.2126, 0.7152, 0.0722] as const;

/** The uniform the cap rides in, beside three's own on the high pass. */
export const BLOOM_MAX_UNIFORM = 'pmdBloomMax';

/** The uniforms of three's high pass this one keeps reading, by name (`LuminosityHighPassShader.uniforms`). */
export const BLOOM_HIGH_PASS_UNIFORMS = ['tDiffuse', 'luminosityThreshold', 'smoothWidth', 'defaultColor', 'defaultOpacity'] as const;

/** An RGB triple, linear. */
export type BloomRgb = readonly [number, number, number];

/**
 * A color as the bloom may read it (the file's note): black unless every
 * channel is a finite number a half float holds, no channel under 0, and
 * its luminance at most `maxLuminance` with its hue kept.
 */
export function bloomPrefilterColor(rgb: BloomRgb, maxLuminance: number): [number, number, number] {
    if (!rgb.every(channel => Number.isFinite(channel) && Math.abs(channel) <= BLOOM_FINITE_MAX)) return [0, 0, 0];
    const r = Math.max(rgb[0], 0), g = Math.max(rgb[1], 0), b = Math.max(rgb[2], 0);
    const luma = LUMA[0] * r + LUMA[1] * g + LUMA[2] * b;
    if (!(luma > maxLuminance)) return [r, g, b];
    const k = maxLuminance / luma;
    return [r * k, g * k, b * k];
}

// (GLSL notes, kept out of the shipped string:)
// `isnan` and `isinf` first: a compiler may fold a self-comparison away,
// and ANGLE writes these two as bit tests. The range test after them is
// the same question asked the other way (a NaN fails every comparison, an
// Inf the bound), for a driver whose `isnan` is the one folded away.
// The divide is safe: it runs only where the luminance is over the cap,
// and the cap is positive.
export const BLOOM_PREFILTER_GLSL = /* glsl */ `
uniform float ${BLOOM_MAX_UNIFORM};
float pmdBloomLuma(vec3 c) {
    return dot(c, vec3(${LUMA.join(', ')}));
}
vec3 pmdBloomSafe(vec3 c) {
    if (any(isnan(c)) || any(isinf(c))) return vec3(0.0);
    vec3 size = abs(c);
    if (!(size.r <= ${BLOOM_FINITE_MAX}.0 && size.g <= ${BLOOM_FINITE_MAX}.0 && size.b <= ${BLOOM_FINITE_MAX}.0)) return vec3(0.0);
    c = max(c, vec3(0.0));
    float l = pmdBloomLuma(c);
    return l > ${BLOOM_MAX_UNIFORM} ? c * (${BLOOM_MAX_UNIFORM} / l) : c;
}
`;

/**
 * The high pass's fragment shader, in place of three's
 * (`LuminosityHighPassShader.fragmentShader`): the same threshold, the same
 * soft step and the same mix toward `defaultColor`, on the texel made safe
 * first. Its vertex shader and its other uniforms stay three's.
 */
export const BLOOM_HIGH_PASS_FRAGMENT = /* glsl */ `
uniform sampler2D tDiffuse;
uniform vec3 defaultColor;
uniform float defaultOpacity;
uniform float luminosityThreshold;
uniform float smoothWidth;
varying vec2 vUv;
${BLOOM_PREFILTER_GLSL}
void main() {
    vec4 texel = texture2D(tDiffuse, vUv);
    texel.rgb = pmdBloomSafe(texel.rgb);
    float v = pmdBloomLuma(texel.rgb);
    vec4 outputColor = vec4(defaultColor.rgb, defaultOpacity);
    float alpha = smoothstep(luminosityThreshold, luminosityThreshold + smoothWidth, v);
    gl_FragColor = mix(outputColor, texel, alpha);
}
`;
