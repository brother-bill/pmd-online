/**
 * The billboard GLSL from the `?fishing3d=1` spike (doc 44 §5), parked here
 * with `pmd-billboard.ts` and `spike-logic.ts` for F3D-2, which promotes all
 * three to `shared/lib/three/`. The sky and water shaders moved to
 * `features/fishing-3d/lakeside-shaders.ts` with F3D-1; the spike's entry
 * point and its `main.ts` flag are gone.
 */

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
