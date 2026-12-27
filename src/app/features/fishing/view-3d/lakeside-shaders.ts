/**
 * GLSL for the Lakeside 3D view's sky and water (doc 44 §6-§7), ported from
 * the spike and given its art pass by F3D-6: a low sun's glow band for dawn
 * and dusk, the far bank's dark band in the reflection, and a stepped,
 * pixel-gridded shore line. Written for three's ShaderMaterial (GLSL1 spelling;
 * three rewrites it for WebGL2), and deliberately cheap: no render targets,
 * no planar reflection pass, no depth texture. Everything the water
 * "reflects" is the sky gradient evaluated analytically, which is the single
 * biggest reason this can hold a frame rate on a phone.
 *
 * Colour is authored in display (sRGB) values and written straight out: the
 * scene turns three's colour management off so a PMD sprite's pixels reach
 * the screen unconverted (doc 44 §5.3).
 *
 * The waves, the sky gradient and the ripples are the shared water
 * (`shared/lib/three/water-shaders.ts`, which the camp's pond draws too);
 * what stays here is the lake's own: its shore, its far bank and its
 * stepped foam.
 */

import { SKY_GRADIENT_GLSL, WATER_RIPPLES_GLSL, WATER_WAVES_GLSL } from '../../../shared/lib/three/water-shaders';

export const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
    vDir = position;
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = clip.xyww; // pinned to the far plane
}
`;

export const SKY_FRAGMENT = /* glsl */ `
${SKY_GRADIENT_GLSL}
uniform float uNight;
uniform float uTwinkle;
uniform float uTime;
varying vec3 vDir;
float hash3(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
void main() {
    vec3 d = normalize(vDir);
    vec3 col = skyGradient(d);
    float sd = dot(d, uLightDir);
    // Disc plus a soft halo. The disc edge is a smoothstep over a fixed band
    // rather than a hard step, so it does not crawl as the camera orbits.
    col += uLightColor * smoothstep(1.0 - uDiscSize, 1.0 - uDiscSize * 0.6, sd);
    col += uLightColor * 0.22 * pow(max(sd, 0.0), 48.0);
    // Stars: one hashed cell per ~1 degree, lit when the hash clears 0.996.
    // Twinkle is slow and shallow (never a flash) and off under reduced motion.
    if (uNight > 0.01 && d.y > 0.0) {
        vec3 p = d * 160.0;
        vec3 cell = floor(p);
        float h = hash3(cell);
        float s = step(0.996, h) * smoothstep(0.45, 0.1, length(fract(p) - 0.5));
        s *= 0.8 + 0.2 * sin(uTime * 0.8 + h * 60.0) * uTwinkle;
        col += vec3(s) * uNight * smoothstep(0.0, 0.25, d.y);
    }
    gl_FragColor = vec4(col, 1.0);
}
`;

/**
 * The jetty's contact (#4819, `FISHING_3D.contact.deckShade`): how much the
 * water or the sand at world `xz` is shaded by the deck over it. Full under
 * the deck's footprint (`uDeckRect`: min x, min z, max x, max z), easing to
 * nothing `uDeckShade.x` past its edge, at most `uDeckShade.y`. The water
 * and the land both call it, so the shade meets itself across the shore.
 * `uArmsRect` is the shared pier's two arms, one rectangle across the
 * jetty's end, or a place far off the lake while they are down; the nearer
 * edge of the two counts, so the joint is not shaded twice.
 */
export const DECK_SHADE_GLSL = /* glsl */ `
uniform vec4 uDeckRect;
uniform vec4 uArmsRect;
uniform vec2 uDeckShade;
float deckShade(vec2 xz) {
    vec2 outside = max(uDeckRect.xy - xz, xz - uDeckRect.zw);
    vec2 arms = max(uArmsRect.xy - xz, xz - uArmsRect.zw);
    float d = min(max(outside.x, outside.y), max(arms.x, arms.y));
    return (1.0 - smoothstep(0.0, uDeckShade.x, d)) * uDeckShade.y;
}
`;

export const WATER_VERTEX = /* glsl */ `
${WATER_WAVES_GLSL}
varying vec3 vWorld;
void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    world.y += waves(world.xz).x;
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const WATER_FRAGMENT = /* glsl */ `
${WATER_WAVES_GLSL}
${SKY_GRADIENT_GLSL}
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uFoam;
uniform float uShininess;
uniform float uSpecular;
uniform float uSpecularFloor;
uniform float uSpecularMax;
uniform float uRipple;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3 uBank;
uniform float uTexels;
varying vec3 vWorld;
${DECK_SHADE_GLSL}
${WATER_RIPPLES_GLSL}// Same curve as the JS shoreZ below, which the land mesh uses.
float shoreZ(float x) {
    return 1.5 + 2.5 * sin(x * 0.07) + 1.2 * sin(x * 0.19 + 1.3);
}
void main() {
    vec3 w = waves(vWorld.xz);
    float dist = length(cameraPosition - vWorld);
    // Ripples fade out with distance: past ~60 units they alias into
    // sparkle, which is exactly the flicker 2.3.1 asks us not to make.
    // LAKE_LIGHT (D9's quality step) has none: six noise taps a fragment.
#ifdef LAKE_LIGHT
    vec2 rg = vec2(0.0);
#else
    vec2 rg = rippleGrad(vWorld.xz) * uRipple * (1.0 - smoothstep(25.0, 70.0, dist));
#endif
    vec3 n = normalize(vec3(-(w.y + rg.x), 1.0, -(w.z + rg.y)));
    vec3 v = normalize(cameraPosition - vWorld);
    float fres = 0.02 + 0.98 * pow(clamp(1.0 - dot(n, v), 0.0, 1.0), 5.0);
    vec3 r = reflect(-v, n);
    r.y = abs(r.y);

    float toShore = shoreZ(vWorld.x) - vWorld.z;
    vec3 body = mix(uShallow, uDeep, smoothstep(0.0, 9.0, toShore));
    // What the water mirrors: the sky, and just above the horizon the far
    // bank's hills and treeline, as a dark band (no reflection pass: the
    // bank is a known height, so it is a function of the ray like the sky).
    // LAKE_LIGHT skips the sky lookup: grazing water takes the horizon, flat.
#ifdef LAKE_LIGHT
    vec3 refl = uHorizon;
#else
    vec3 refl = skyGradient(r);
#endif
    refl = mix(refl, uBank, (1.0 - smoothstep(0.015, 0.075, r.y)) * 0.8);
    vec3 col = mix(body, refl, fres * 0.85);
    // The sun's glint, weighted by the same Fresnel as the mirrored sky:
    // whole on the grazing water of the glitter path, a small share on the
    // steep water at the jetty, where the near ripples would otherwise catch
    // the sun as a blown-out blob. Capped, so it never clips to a sheet.
    float glint = pow(max(dot(r, uLightDir), 0.0), uShininess) * uSpecular;
    glint *= mix(uSpecularFloor, 1.0, smoothstep(0.1, 0.6, fres));
    col += uLightColor * min(glint, uSpecularMax);
    // The shore line, stepped like a PMD tile edge: the distance to the
    // beach is read on the pixel-art grid (uTexels to the unit), so the
    // shallow band and the broken foam line both break on whole texels,
    // matching the sand they lap.
    vec2 cell = floor(vWorld.xz * uTexels) / uTexels;
    float cellShore = shoreZ(cell.x) - cell.y;
    float band = 1.0 - step(1.4, cellShore + (hash2(cell) - 0.5) * 0.3);
    col = mix(col, mix(uShallow, uFoam, 0.35), band * 0.35);
    float foam = (1.0 - step(0.5, cellShore)) * step(0.5, vnoise(cell * 2.5 + uTime * 0.3));
    col = mix(col, uFoam, foam * 0.6);
    // Under and beside the jetty, the deck takes the sky's light off the water.
    col *= 1.0 - deckShade(vWorld.xz);

    col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar, dist));
    gl_FragColor = vec4(col, 1.0);
}
`;

/** JS twin of the GLSL `shoreZ`: the beach line the land and foam share. */
export function shoreZ(x: number): number {
    return 1.5 + 2.5 * Math.sin(x * 0.07) + 1.2 * Math.sin(x * 0.19 + 1.3);
}
