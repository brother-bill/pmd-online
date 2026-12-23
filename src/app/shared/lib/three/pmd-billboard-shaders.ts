import { ACTOR_LIGHT_GLSL } from './pmd-actor-light';

/**
 * The PMD sprite billboard's GLSL (doc 44 §5), promoted from the spike with
 * `pmd-billboard.ts` by F3D-2.
 *
 * Screen-space, at its true size: `position.xy` is the quad corner, x in
 * [-0.5, 0.5] and y in [0, 1]. The anchor (the feet) is projected and the
 * quad laid out round it, frame texels x the perspective size of a texel
 * there, neither rounded: the sprite grows, shrinks and moves exactly as the
 * floor under it does (owner 2026-12-21: rounded to whole pixels it "slid
 * away from its position" as the camera came near or zoomed). The fragment
 * shader keeps the texels' edges sharp at the sizes in between. Depth comes from the anchor nudged `uDepthNudge`
 * towards the camera, so the whole sprite sorts as one flat card standing at
 * its feet and the jetty never cuts through its legs.
 *
 * **Upright depth (opt-in, `uUpright`).** A flat card's depth is the view
 * plane's, and the view plane leans back with the camera's pitch: a tall
 * sprite's head sorted as if it stood a body's height BEHIND its feet, so
 * a wall the feet stood in front of cut its top off (owner playtest
 * 2026-11-21, the room's back wall and the camp's house front). With
 * `uUpright.w` set, each corner's depth is where its sight line meets an
 * upright plane through the nudged feet facing `uUpright.xyz` (the set's
 * front), taken only where that is NEARER than the flat depth. Depth is
 * affine on screen for any plane, so the four corners give it exactly:
 * the bottom corners keep the flat depth, the top corners come forward,
 * and no pixel is ever farther than the flat card was. Whatever stands
 * behind the feet's line (a wall, the house) can then never cover the
 * sprite, and whatever stands in front of it still does.
 *
 * `frameOrigin` in `pmd-billboard-math.ts` is this shader's CPU twin
 * (the hand anchor is placed with it); change one and change the other.
 *
 * The spike's second, world-space mode was the comparison D7 was judged by
 * and is gone with the decision.
 */
// (GLSL notes, kept out of the shipped string:)
// Where this corner stands in the world: the anchor, plus its offset on
// screen at the anchor's depth along the camera's right and up (the card
// stands in the view plane there). The sun's shadow map and the upright
// depth both read it.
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
uniform vec4 uUpright;
uniform vec3 uSunStep;
varying vec2 vUv;
void main() {
    vec2 corner = vec2(position.x + 0.5, position.y);
    vUv = vec2(mix(uUvRect.x, uUvRect.z, corner.x), mix(uUvRect.y, uUvRect.w, corner.y));
    vec4 clip = projectionMatrix * viewMatrix * vec4(uAnchor, 1.0);
    vec2 px = (clip.xy / clip.w * 0.5 + 0.5) * uViewport;
    vec2 origin = px - vec2(0.5 * uFrameTexels.x, uFeetTexels) * uPxPerTexel;
    vec2 p = origin + corner * uFrameTexels * uPxPerTexel;
    vec3 toCam = normalize(cameraPosition - uAnchor);
    vec3 nudged = uAnchor + toCam * uDepthNudge;
    vec4 depthClip = projectionMatrix * viewMatrix * vec4(nudged, 1.0);
    float cardWorldPerPx = 2.0 * clip.w / (projectionMatrix[1][1] * uViewport.y);
    vec3 cardRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 cardUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec2 cardOffset = (p - px) * cardWorldPerPx;
    vec3 cardPoint = uAnchor + cardRight * cardOffset.x + cardUp * cardOffset.y;
    float depthNdc = depthClip.z / depthClip.w;
    vec3 ray = cardPoint - cameraPosition;
    float rn = dot(ray, uUpright.xyz);
    if (uUpright.w > 0.5 && rn < -1e-4) {
        vec4 hit = projectionMatrix * viewMatrix * vec4(cameraPosition + ray * (dot(nudged - cameraPosition, uUpright.xyz) / rn), 1.0);
        if (hit.w > 0.0) depthNdc = max(min(depthNdc, hit.z / hit.w), -1.0);
    }
    gl_Position = vec4((p / uViewport * 2.0 - 1.0) * depthClip.w, depthNdc * depthClip.w, depthClip.w);
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
    vec4 cardWorld = vec4(cardPoint + uSunStep, 1.0);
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
 * texel's offset, so the rim is one texel wide at whatever size the sprite is
 * drawn. `uRim` black is off.
 *
 * Unlit (the lake), the sprite's display colours times `uTint`, plus the
 * rim, are what reach the screen. Lit (`PMD_LIT`, a view that hands the
 * billboard its lights: the camp and the home), it is a card in the scene
 * (`card-lighting.ts`): the sprite's colours decoded to linear are its
 * albedo, times the Lambert light a standing card takes at its leaned
 * normal (`uLight`, worked out on the CPU from the scene's own lights),
 * plus the one shadow-casting light's share (`uSunLight`) times the sun's
 * shadow map where the renderer has one, plus the rim as light. The light
 * goes through a soft shoulder first and the finished color is held to its
 * cap (`pmd-actor-light.ts`, `uLightCap`): a sprite's texels are authored
 * display colors, and uncapped, the day room's light took a bright sprite
 * over the bloom threshold whole (owner capture 2026-11-27). Either way
 * it ends in three's tone mapping and colour-space chunks, so the exposure
 * and the output encoding are the renderer's, as they are for every model:
 * ACES straight to the screen, or linear into a post chain whose output
 * pass tone-maps and encodes, with no flag to keep in step.
 */
// (GLSL notes, kept out of the shipped string:)
// `pmdSprite`: the texel under this pixel, blended with the next only over the
// one pixel their seam runs through, so a texel is flat and its edge sharp at
// any size. Outside its frame's cell a sheet is empty.
// The display colours, written out as linear so the colour-space chunk
// hands them to the screen unchanged.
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
${ACTOR_LIGHT_GLSL}
vec4 pmdTexel(vec2 uv) {
    if (uv.x < uUvRect.x || uv.x > uUvRect.z || uv.y < uUvRect.y || uv.y > uUvRect.w) return vec4(0.0);
    vec4 t = texture2D(uMap, uv);
    return vec4(t.rgb * t.a, t.a);
}
vec4 pmdSprite(vec2 uv) {
    vec2 at = uv / uTexelUv;
    vec2 seam = floor(at + 0.5);
    vec2 across = clamp((at - seam) / max(fwidth(at), vec2(1e-4)) + 0.5, 0.0, 1.0);
    vec2 low = (seam - 0.5) * uTexelUv;
    vec2 high = (seam + 0.5) * uTexelUv;
    vec4 mixed = mix(
        mix(pmdTexel(low), pmdTexel(vec2(high.x, low.y)), across.x),
        mix(pmdTexel(vec2(low.x, high.y)), pmdTexel(high), across.x),
        across.y);
    return vec4(mixed.rgb / max(mixed.a, 1e-4), mixed.a);
}
void main() {
    vec4 c = pmdSprite(vUv);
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
    vec3 col = pmdActorHold(albedo * pmdActorLight(uLight + uSunLight * sunShade) + uRim * open);
#else
    vec3 col = sRGBTransferEOTF(vec4(c.rgb * uTint + uRim * open, 1.0)).rgb;
#endif
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
`;
