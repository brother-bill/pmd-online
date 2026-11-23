/**
 * The camp's GLSL value noise, in [0, 1], its own names so nothing in
 * three's chunks collides. The ground's grain (`camp-3d-ground.ts`), the bed
 * soil (`camp-3d-garden.ts`), the blade lawn's wind (`camp-3d-blade-grass.ts`)
 * and the field wind every other plant bends in (`stylize`'s `field`,
 * `camp-3d-materials.ts`) all read it, so a gust crossing the camp is one
 * field. Its own file, plain text, so the lake's chunk (which takes the
 * camp's materials) does not take the ground with it.
 */
export const CAMP_GROUND_NOISE_GLSL = /* glsl */ `
float campGroundHash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}
float campGroundNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = campGroundHash(i);
    float b = campGroundHash(i + vec2(1.0, 0.0));
    float c = campGroundHash(i + vec2(0.0, 1.0));
    float d = campGroundHash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
`;
