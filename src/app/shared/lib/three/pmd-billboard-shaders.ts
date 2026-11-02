/**
 * The PMD sprite billboard's GLSL (doc 44 §5), promoted from the spike with
 * `pmd-billboard.ts` by F3D-2.
 *
 * Screen-space and pixel-snapped (D7): `position.xy` is the quad corner, x in
 * [-0.5, 0.5] and y in [0, 1]. The anchor (the feet) is projected, the
 * frame's bottom-left corner is floored onto the drawing-buffer pixel grid,
 * and the quad is laid out in whole pixels — frame texels x an INTEGER
 * scale. Every texel covers an exact N x N block, so the art is as crisp as
 * it is in the 2D game. Depth comes from the anchor nudged `uDepthNudge`
 * towards the camera, so the whole sprite sorts as one flat card standing at
 * its feet and the jetty never cuts through its legs.
 *
 * `snappedFrameOrigin` in `pmd-billboard-math.ts` is this shader's CPU twin
 * (the hand anchor is placed with it); change one and change the other.
 *
 * The spike's second, world-space mode was the comparison D7 was judged by
 * and is gone with the decision.
 */
export const BILLBOARD_VERTEX = /* glsl */ `
uniform vec3 uAnchor;
uniform vec2 uFrameTexels;
uniform float uFeetTexels;
uniform float uPxPerTexel;
uniform vec2 uViewport;
uniform vec4 uUvRect;
uniform float uDepthNudge;
varying vec2 vUv;
void main() {
    vec2 corner = vec2(position.x + 0.5, position.y);
    vUv = vec2(mix(uUvRect.x, uUvRect.z, corner.x), mix(uUvRect.y, uUvRect.w, corner.y));
    vec4 clip = projectionMatrix * viewMatrix * vec4(uAnchor, 1.0);
    vec2 px = (clip.xy / clip.w * 0.5 + 0.5) * uViewport;
    vec2 origin = floor(px - vec2(0.5 * uFrameTexels.x, uFeetTexels) * uPxPerTexel + 0.5);
    vec2 p = origin + corner * uFrameTexels * uPxPerTexel;
    vec3 toCam = normalize(cameraPosition - uAnchor);
    vec4 depthClip = projectionMatrix * viewMatrix * vec4(uAnchor + toCam * uDepthNudge, 1.0);
    gl_Position = vec4((p / uViewport * 2.0 - 1.0) * depthClip.w, depthClip.z, depthClip.w);
}
`;

/**
 * Alpha-tested, not blended (doc 44 §5.3): the sprite writes depth and needs
 * no sorting.
 *
 * The rim light (§5.4, F3D-6) is drawn from the sprite's own alpha: an
 * opaque texel whose neighbour one texel along `uRimStep` (towards the sun
 * or moon, `rimTexelStep`) is empty, or outside this frame's cell, is on the
 * lit edge and gets `uRim` added. The neighbour is fetched at exactly one
 * texel's offset, so the rim is one texel wide at whatever integer scale the
 * sprite is drawn — pixel-exact, like the rest of it. `uRim` black is off.
 */
export const BILLBOARD_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uTint;
uniform vec3 uRim;
uniform vec2 uRimStep;
uniform vec2 uTexelUv;
uniform vec4 uUvRect;
varying vec2 vUv;
void main() {
    vec4 c = texture2D(uMap, vUv);
    if (c.a < 0.5) discard;
    vec3 col = c.rgb * uTint;
    vec2 n = vUv + uRimStep * uTexelUv;
    float inside = step(uUvRect.x, n.x) * step(n.x, uUvRect.z) * step(uUvRect.y, n.y) * step(n.y, uUvRect.w);
    float open = 1.0 - inside * step(0.5, texture2D(uMap, n).a);
    col += uRim * open;
#ifdef PMD_LINEAR_OUTPUT
    // Under a post chain whose OutputPass encodes sRGB, hand it the
    // sprite's own colours in linear so they come out unconverted.
    col = sRGBTransferEOTF(vec4(col, 1.0)).rgb;
#endif
    gl_FragColor = vec4(col, 1.0);
}
`;
