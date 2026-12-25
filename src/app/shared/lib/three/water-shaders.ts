/**
 * The stylized water every 3D view shares (doc 44 §6-§7): the Lakeside's
 * waves, ripples and sky reflection, moved here from
 * `features/fishing/view-3d/lakeside-shaders.ts` so the camp's pond (ticket
 * #3338) draws the same water instead of a second copy of it.
 *
 * GLSL chunks for three's ShaderMaterial (GLSL1 spelling; three rewrites it
 * for WebGL2), each declaring the uniforms it reads, plus the JS twin of
 * the wave height for anything that floats. Deliberately cheap: no render
 * targets, no reflection pass, no depth texture. What the water "reflects"
 * is the sky gradient evaluated analytically.
 *
 * Colour-agnostic: the lake writes display values straight out (its scene
 * turns colour management off), the camp tone-maps and converts. A chunk
 * never decides that.
 */

/**
 * Three summed directional sines: height and its analytic gradient
 * (`waves(p)` is `vec3(height, d/dx, d/dz)`). Shared by a water's vertex
 * shader (displacement) and fragment shader (normal), and mirrored in JS by
 * `waveHeight` for the bobber.
 */
export const WATER_WAVES_GLSL = /* glsl */ `
uniform float uTime;
uniform float uWaveAmp;
vec3 waves(vec2 p) {
    vec3 r = vec3(0.0);
    vec2 d; float f; float ph;
    d = vec2(0.8, 0.6);  f = 0.35; ph = dot(d, p) * f + uTime * 0.9; r += vec3(sin(ph), cos(ph) * f * d) * 0.10;
    d = vec2(-0.4, 0.9); f = 0.60; ph = dot(d, p) * f + uTime * 1.3; r += vec3(sin(ph), cos(ph) * f * d) * 0.06;
    d = vec2(0.2, -1.0); f = 1.10; ph = dot(d, p) * f + uTime * 1.7; r += vec3(sin(ph), cos(ph) * f * d) * 0.03;
    return r * uWaveAmp;
}
`;

/** JS twin of the GLSL `waves().x`, for things that float on the water. */
export function waveHeight(x: number, z: number, time: number, amp: number): number {
    const w = (dx: number, dz: number, f: number, speed: number, a: number) =>
        Math.sin((dx * x + dz * z) * f + time * speed) * a;
    return (w(0.8, 0.6, 0.35, 0.9, 0.1) + w(-0.4, 0.9, 0.6, 1.3, 0.06) + w(0.2, -1, 1.1, 1.7, 0.03)) * amp;
}

/**
 * The sky gradient, shared by a sky dome and the water's reflection so the
 * two always agree — at night as well as by day. At dawn and dusk the band
 * of sky around a low sun warms (`uGlow`), hugging the horizon, and the
 * water reflects that too.
 */
export const SKY_GRADIENT_GLSL = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uFogColor;
uniform vec3 uLightDir;
uniform vec3 uLightColor;
uniform float uDiscSize;
uniform float uGlow;
vec3 skyGradient(vec3 d) {
    float t = pow(clamp(d.y, 0.0, 1.0), 0.45);
    vec3 up = mix(uHorizon, uZenith, t);
    vec2 flatD = normalize(d.xz + vec2(1e-5));
    vec2 flatL = normalize(uLightDir.xz + vec2(1e-5));
    float around = pow(max(dot(flatD, flatL), 0.0), 3.0);
    up += uLightColor * uGlow * around * (1.0 - smoothstep(0.0, 0.35, d.y));
    return d.y >= 0.0 ? up : mix(uHorizon, uFogColor, clamp(-d.y * 4.0, 0.0, 1.0));
}
`;

/**
 * Value noise and the ripple gradient built on it (reads `uTime`, so it
 * comes after `WATER_WAVES_GLSL`): the small moving detail on top of the
 * waves, by forward differences, 3 noise taps per layer, 2 layers.
 */
// (GLSL notes, kept out of the shipped string:)
// `hash2` stays exact in whole numbers: a hash that scales up its rounding
// gave the two sides of a cell different corners on some graphics cards, and
// every cell's edge showed as a thin straight line on the water.
// Ripple gradient by forward differences: 3 noise taps per layer, 2 layers.
export const WATER_RIPPLES_GLSL = /* glsl */ `
float hash2(vec2 p) {
    p = mod(p, 289.0);
    float h = mod((34.0 * p.x + 1.0) * p.x + p.y, 289.0);
    return mod((34.0 * h + 10.0) * h, 289.0) / 289.0;
}
float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x),
               mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x), u.y);
}
vec2 rippleGrad(vec2 p) {
    const float e = 0.08;
    vec2 a = p * 1.7 + vec2(uTime * 0.35, uTime * 0.21);
    vec2 b = p * 3.1 - vec2(uTime * 0.27, -uTime * 0.4);
    float na = vnoise(a); float nb = vnoise(b);
    vec2 ga = vec2(vnoise(a + vec2(e, 0.0)) - na, vnoise(a + vec2(0.0, e)) - na) / e;
    vec2 gb = vec2(vnoise(b + vec2(e, 0.0)) - nb, vnoise(b + vec2(0.0, e)) - nb) / e;
    return ga * 0.06 + gb * 0.035;
}
`;

/**
 * The surface normal a water draws with: the waves' gradient plus the
 * ripples', the ripples faded out with distance (past ~60 units they alias
 * into sparkle, which is the flicker WCAG 2.3.1 asks us not to make).
 */
export const WATER_NORMAL_GLSL = /* glsl */ `
uniform float uRipple;
vec3 waterNormal(vec3 world, float dist) {
    vec3 w = waves(world.xz);
    vec2 rg = rippleGrad(world.xz) * uRipple * (1.0 - smoothstep(25.0, 70.0, dist));
    return normalize(vec3(-(w.y + rg.x), 1.0, -(w.z + rg.y)));
}
`;
