/**
 * The camp's GLSL value noise, in [0, 1], its own names so nothing in
 * three's chunks collides. The ground's grain (`camp-3d-ground.ts`), the bed
 * soil (`camp-3d-garden.ts`), the blade lawn's wind (`camp-3d-blade-grass.ts`)
 * and the field wind every other plant bends in (`stylize`'s `field`,
 * `camp-3d-materials.ts`) all read it, so a gust crossing the camp is one
 * field. Its own file, plain text, so the lake's chunk (which takes the
 * camp's materials) does not take the ground with it.
 *
 * A lattice corner's value comes from integers (`campGroundCorner`), so the
 * two cells beside an edge read exactly the same one. The float hash gave
 * them values a hair apart, and the ground's bump, which divides that step
 * by a few hundredths, drew it as straight seams: bare ground and snow
 * looked laid with tiles.
 */
export const CAMP_GROUND_NOISE_GLSL = /* glsl */ `
float campGroundCorner(ivec2 c) {
    uvec2 q = uvec2(c + 32768) * uvec2(1597334673u, 3812015801u);
    uint n = (q.x ^ q.y) * 1597334673u;
    return float(n >> 8) / 16777215.0;
}
float campGroundNoise(vec2 p) {
    ivec2 i = ivec2(floor(p));
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = campGroundCorner(i);
    float b = campGroundCorner(i + ivec2(1, 0));
    float c = campGroundCorner(i + ivec2(0, 1));
    float d = campGroundCorner(i + ivec2(1, 1));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
`;
