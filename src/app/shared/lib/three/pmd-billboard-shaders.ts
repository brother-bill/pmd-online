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
#include <common>
#include <shadowmap_pars_vertex>
uniform vec3 uAnchor;
uniform vec2 uFrameTexels;
uniform float uFeetTexels;
uniform float uPxPerTexel;
uniform vec2 uViewport;
uniform vec4 uUvRect;
uniform float uDepthNudge;
uniform vec3 uCardNormal;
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
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
    // Where this corner stands in the world, for the sun's shadow map: the
    // anchor, plus its offset on screen at the anchor's depth along the
    // camera's right and up (the card stands in the view plane there).
    float cardWorldPerPx = 2.0 * clip.w / (projectionMatrix[1][1] * uViewport.y);
    vec3 cardRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 cardUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec2 cardOffset = (p - px) * cardWorldPerPx;
    vec4 cardWorld = vec4(uAnchor + cardRight * cardOffset.x + cardUp * cardOffset.y, 1.0);
    vDirectionalShadowCoord[ 0 ] = directionalShadowMatrix[ 0 ] * (cardWorld + vec4(uCardNormal * directionalLightShadows[ 0 ].shadowNormalBias, 0.0));
#endif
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
 *
 * Unlit (the lake), the sprite's display colours times `uTint`, plus the
 * rim, are what reach the screen. Lit (`PMD_LIT`, a view that hands the
 * billboard its lights: the camp and the home), it is a card in the scene
 * (`card-lighting.ts`): the sprite's colours decoded to linear are its
 * albedo, times the Lambert light a standing card takes at its leaned
 * normal (`uLight`, worked out on the CPU from the scene's own lights),
 * plus the one shadow-casting light's share (`uSunLight`) times the sun's
 * shadow map where the renderer has one, plus the rim as light. Either way
 * it ends in three's tone mapping and colour-space chunks, so the exposure
 * and the output encoding are the renderer's, as they are for every model:
 * ACES straight to the screen, or linear into a post chain whose output
 * pass tone-maps and encodes, with no flag to keep in step.
 */
export const BILLBOARD_FRAGMENT = /* glsl */ `
#include <common>
#include <packing>
#include <shadowmap_pars_fragment>
uniform sampler2D uMap;
uniform vec3 uTint;
uniform vec3 uRim;
uniform vec2 uRimStep;
uniform vec2 uTexelUv;
uniform vec4 uUvRect;
uniform vec3 uLight;
uniform vec3 uSunLight;
varying vec2 vUv;
void main() {
    vec4 c = texture2D(uMap, vUv);
    if (c.a < 0.5) discard;
    vec2 n = vUv + uRimStep * uTexelUv;
    float inside = step(uUvRect.x, n.x) * step(n.x, uUvRect.z) * step(uUvRect.y, n.y) * step(n.y, uUvRect.w);
    float open = 1.0 - inside * step(0.5, texture2D(uMap, n).a);
#ifdef PMD_LIT
    float sunShade = 1.0;
    #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
        DirectionalLightShadow cardShadow = directionalLightShadows[ 0 ];
        sunShade = getShadow( directionalShadowMap[ 0 ], cardShadow.shadowMapSize, cardShadow.shadowIntensity, cardShadow.shadowBias, cardShadow.shadowRadius, vDirectionalShadowCoord[ 0 ] );
    #endif
    vec3 albedo = sRGBTransferEOTF(vec4(c.rgb * uTint, 1.0)).rgb;
    vec3 col = albedo * (uLight + uSunLight * sunShade) + uRim * open;
#else
    // The display colours, written out as linear so the colour-space chunk
    // hands them to the screen unchanged.
    vec3 col = sRGBTransferEOTF(vec4(c.rgb * uTint + uRim * open, 1.0)).rgb;
#endif
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
`;
