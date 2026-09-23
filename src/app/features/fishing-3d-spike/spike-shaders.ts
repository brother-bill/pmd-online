/**
 * GLSL for the `?fishing3d=1` spike (doc 44 §6-§7). THROWAWAY — see
 * spike-logic.ts. Written for three's ShaderMaterial (GLSL1 spelling; three
 * rewrites it for WebGL2), and deliberately cheap: no render targets, no
 * planar reflection pass, no depth texture. Everything the water "reflects"
 * is the sky gradient evaluated analytically, which is the single biggest
 * reason this can hold a frame rate on a phone.
 *
 * Colour is authored in display (sRGB) values and written straight out:
 * the spike turns three's colour management off so a PMD sprite's pixels
 * reach the screen unconverted (doc 44 §5.3).
 */

/**
 * Three summed directional sines: height and its analytic gradient.
 * Shared by the water's vertex shader (displacement) and fragment shader
 * (normal), and mirrored in JS by `waveHeight` for the bobber.
 */
const WAVES = /* glsl */ `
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
 * The sky gradient, shared by the dome and the water's reflection so the
 * two always agree — at night as well as by day.
 */
const SKY = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uFogColor;
uniform vec3 uLightDir;
uniform vec3 uLightColor;
uniform float uDiscSize;
vec3 skyGradient(vec3 d) {
    float t = pow(clamp(d.y, 0.0, 1.0), 0.45);
    vec3 up = mix(uHorizon, uZenith, t);
    return d.y >= 0.0 ? up : mix(uHorizon, uFogColor, clamp(-d.y * 4.0, 0.0, 1.0));
}
`;

export const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
    vDir = position;
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = clip.xyww; // pinned to the far plane
}
`;

export const SKY_FRAGMENT = /* glsl */ `
${SKY}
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

export const WATER_VERTEX = /* glsl */ `
${WAVES}
varying vec3 vWorld;
void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    world.y += waves(world.xz).x;
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const WATER_FRAGMENT = /* glsl */ `
${WAVES}
${SKY}
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uFoam;
uniform float uShininess;
uniform float uSpecular;
uniform float uRipple;
uniform float uFogNear;
uniform float uFogFar;
varying vec3 vWorld;

float hash2(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}
float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x),
               mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x), u.y);
}
// Ripple gradient by forward differences: 3 noise taps per layer, 2 layers.
vec2 rippleGrad(vec2 p) {
    const float e = 0.08;
    vec2 a = p * 1.7 + vec2(uTime * 0.35, uTime * 0.21);
    vec2 b = p * 3.1 - vec2(uTime * 0.27, -uTime * 0.4);
    float na = vnoise(a); float nb = vnoise(b);
    vec2 ga = vec2(vnoise(a + vec2(e, 0.0)) - na, vnoise(a + vec2(0.0, e)) - na) / e;
    vec2 gb = vec2(vnoise(b + vec2(e, 0.0)) - nb, vnoise(b + vec2(0.0, e)) - nb) / e;
    return ga * 0.06 + gb * 0.035;
}
// Same curve as SHORE_Z in fishing-3d-spike.ts.
float shoreZ(float x) {
    return 1.5 + 2.5 * sin(x * 0.07) + 1.2 * sin(x * 0.19 + 1.3);
}
void main() {
    vec3 w = waves(vWorld.xz);
    float dist = length(cameraPosition - vWorld);
    // Ripples fade out with distance: past ~60 units they alias into
    // sparkle, which is exactly the flicker 2.3.1 asks us not to make.
    vec2 rg = rippleGrad(vWorld.xz) * uRipple * (1.0 - smoothstep(25.0, 70.0, dist));
    vec3 n = normalize(vec3(-(w.y + rg.x), 1.0, -(w.z + rg.y)));
    vec3 v = normalize(cameraPosition - vWorld);
    float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
    vec3 r = reflect(-v, n);
    r.y = abs(r.y);

    float toShore = shoreZ(vWorld.x) - vWorld.z;
    vec3 body = mix(uShallow, uDeep, smoothstep(0.0, 9.0, toShore));
    vec3 col = mix(body, skyGradient(r), fres * 0.85);
    col += uLightColor * pow(max(dot(r, uLightDir), 0.0), uShininess) * uSpecular;
    // A thin broken foam line where the water meets the beach.
    float foam = (1.0 - smoothstep(0.0, 0.7, toShore)) * step(0.45, vnoise(vWorld.xz * 2.5 + uTime * 0.3));
    col = mix(col, uFoam, foam * 0.6);

    col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar, dist));
    gl_FragColor = vec4(col, 1.0);
}
`;

/**
 * The PMD sprite billboard (doc 44 §5).
 *
 * `position.xy` is the quad corner: x in [-0.5, 0.5], y in [0, 1]. Two modes:
 *
 * - SNAPPED (uSnap = 1): the anchor is projected, the frame's bottom-left
 *   corner is floored onto the drawing-buffer pixel grid, and the quad is laid
 *   out in whole pixels — frame texels x an INTEGER scale. Every texel covers
 *   an exact N x N block, so the art is as crisp as it is in the 2D game.
 *   Depth comes from the anchor nudged towards the camera, so the whole
 *   sprite sorts as one flat card at its feet.
 * - WORLD (uSnap = 0): a cylindrical (yaw-only) billboard in world units —
 *   what a naive three.js Sprite would give. Kept only to be compared with.
 */
export const BILLBOARD_VERTEX = /* glsl */ `
uniform vec3 uAnchor;
uniform vec2 uFrameTexels;
uniform float uFeetTexels;
uniform float uPxPerTexel;
uniform vec2 uViewport;
uniform vec4 uUvRect;
uniform float uSnap;
uniform float uWorldPerTexel;
uniform vec3 uCamRight;
varying vec2 vUv;
void main() {
    vec2 corner = vec2(position.x + 0.5, position.y);
    vUv = vec2(mix(uUvRect.x, uUvRect.z, corner.x), mix(uUvRect.y, uUvRect.w, corner.y));
    vec3 toCam = normalize(cameraPosition - uAnchor);
    if (uSnap > 0.5) {
        vec4 clip = projectionMatrix * viewMatrix * vec4(uAnchor, 1.0);
        vec2 px = (clip.xy / clip.w * 0.5 + 0.5) * uViewport;
        vec2 origin = floor(px - vec2(0.5 * uFrameTexels.x, uFeetTexels) * uPxPerTexel + 0.5);
        vec2 p = origin + corner * uFrameTexels * uPxPerTexel;
        vec4 depthClip = projectionMatrix * viewMatrix * vec4(uAnchor + toCam * 0.35, 1.0);
        gl_Position = vec4((p / uViewport * 2.0 - 1.0) * depthClip.w, depthClip.z, depthClip.w);
    } else {
        vec2 t = vec2(position.x * uFrameTexels.x, position.y * uFrameTexels.y - uFeetTexels) * uWorldPerTexel;
        vec3 world = uAnchor + uCamRight * t.x + vec3(0.0, t.y, 0.0);
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
    }
}
`;

export const BILLBOARD_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uTint;
varying vec2 vUv;
void main() {
    vec4 c = texture2D(uMap, vUv);
    if (c.a < 0.5) discard;
    gl_FragColor = vec4(c.rgb * uTint, 1.0);
}
`;
