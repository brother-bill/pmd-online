import * as THREE from 'three';

import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_GROUND_NOISE_GLSL } from './camp-noise-glsl';
import { guardVertexColor } from '../../../../shared/lib/three/varying-domain';

/**
 * The foliage's materials (ticket #3338): Lambert with vertex colour, plus
 * the slice's WIND in the vertex shader and a soft RIM (back) light in the
 * fragment, both injected through `onBeforeCompile` so the lights, fog,
 * shadows and instancing stay three's own.
 *
 * **Every material here is OPAQUE.** Leaf cards cut out with `alphaTest`
 * (and alpha-to-coverage, which MSAA smooths): no `transparent`, so no
 * back-to-front sort and no see-through trees (owner, 2026-11-02).
 *
 * The wind, per vertex (`sway` from the builders; `instancePos` the
 * instance's translation, so trees sway out of step):
 *
 *     w  = sway × amp × uWind × gust;   gust = .65 + .35 sin(t·.55 + x·.06 + z·.04)
 *     dx = (sin(t·1.7 + ph)·.6 + sin(t·4.1 + ph·2.3 + y·3)·.2) · w
 *     dz = (cos(t·1.3 + ph·1.4)·.45 + cos(t·3.3 + x·3)·.15) · w
 *     dy = −|sin(t·1.7 + ph)| · w · .12;   ph = dot(instancePos.xz, (.23, .17))
 *
 * Or, `wind: 'field'`, the blade lawn's (`CAMP_3D.blades.wind`): value noise
 * scrolling across the camp, read at the instance's root, so a gust crosses
 * a meadow's flowers, ferns and bushes as it crosses the grass round them.
 * Each vertex is pushed DOWN WIND (world axes, whatever the instance's turn)
 * by `sway × amp × uWind × (gust² · bend + flutter)` of the instance's
 * scale, and drops a little as it bends. `uWind` 0 (Reduce Motion) holds
 * every one still, as it holds the blades.
 *
 * And the camera's FADE (owner playtest 2026-11-04: the lens inside a
 * conifer turned the frame flat green). Still opaque: a fragment is kept or
 * discarded against a screen-space dither, never blended. It goes from
 * `fade.nearFrom` to `fade.nearTo` units off the lens, and inside the
 * capsule from the lens to `uFocus` (the leader) bar its last
 * `fade.focusGap` units, so a trunk or canopy between the two never hides
 * him (`CAMP_3D.cameraClear`). `uFadeOn` 0 turns it off (a spec's scene,
 * a baked impostor). A lens standing IN a plant takes the whole of it, and any
 * other rooted within `fade.rootFrom` to `rootTo` of it, away.
 */

/** The uniforms every foliage material of ONE scene shares: its clock, its wind and its rim colour. */
export interface FoliageUniforms {
    readonly uTime: THREE.IUniform<number>;
    /** 0 stills every plant (reduced motion), 1 is the slice's breeze. */
    readonly uWind: THREE.IUniform<number>;
    /** The time of day's rim colour times its strength. */
    readonly uRim: THREE.IUniform<THREE.Color>;
    /** The point the camera must keep in sight (the leader), world units. */
    readonly uFocus: THREE.IUniform<THREE.Vector3>;
    /**
     * 1 fades what crowds the lens or hides the focus; 0 draws every plant
     * whole. Up to 2, the lens is in a plant: whole plants rooted by it go too.
     */
    readonly uFadeOn: THREE.IUniform<number>;
    /**
     * The lawn growing in after the reveal (`Camp3dScene`'s staging): x and
     * y are the ground point it grows out from (world x, z), z how far it
     * has grown, w the band over which a plant rises from nothing to whole.
     * A plant past z + w is not drawn; the default stands everything whole.
     */
    readonly uGrow: THREE.IUniform<THREE.Vector4>;
}

/** `uGrow` with everything grown: what a scene draws until its lawn lands, and from then once the ring has passed. */
export const LAWN_GROWN = 1e9;

export function foliageUniforms(): FoliageUniforms {
    return {
        uTime: { value: 0 },
        uWind: { value: 1 },
        uRim: { value: new THREE.Color(0xffc890) },
        uFocus: { value: new THREE.Vector3() },
        uFadeOn: { value: 0 },
        uGrow: { value: new THREE.Vector4(0, 0, LAWN_GROWN, 1) },
    };
}

const FADE_VERTEX_PARS = /* glsl */ `
varying vec4 vFadeWorld;
`;

/** After project_vertex: the fragment's world point, wind included, and how far along the ground its plant is rooted from the lens. */
const FADE_VERTEX = /* glsl */ `
vec4 fadeAt = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
    fadeAt = instanceMatrix * fadeAt;
#endif
vFadeWorld.xyz = (modelMatrix * fadeAt).xyz;
vec4 fadeRoot = vec4(0.0, 0.0, 0.0, 1.0);
#ifdef USE_INSTANCING
    fadeRoot = instanceMatrix * fadeRoot;
#endif
vFadeWorld.w = distance((modelMatrix * fadeRoot).xz, cameraPosition.xz);
`;

const FADE_FRAGMENT_PARS = /* glsl */ `
varying vec4 vFadeWorld;
uniform vec3 uFocus;
uniform float uFadeOn;
`;

/**
 * First thing in main: keep or discard against interleaved-gradient noise,
 * while `gate` holds (a material of its own may gate it further).
 */
function fadeFragment(gate = 'uFadeOn > 0.5'): string {
    const { nearFrom, nearTo, radius, focusGap, rootFrom, rootTo } = CAMP_3D.cameraClear.fade;
    const f = (n: number) => n.toFixed(3);
    return /* glsl */ `
#include <clipping_planes_fragment>
if (${gate}) {
    float fadeKeep = smoothstep(${f(nearTo)}, ${f(nearFrom)}, distance(vFadeWorld.xyz, cameraPosition));
    vec3 fadeSeg = uFocus - cameraPosition;
    float fadeLen = max(length(fadeSeg), 1e-3);
    float fadeH = clamp(dot(vFadeWorld.xyz - cameraPosition, fadeSeg) / (fadeLen * fadeLen), 0.0, 1.0);
    float fadeOff = distance(vFadeWorld.xyz, cameraPosition + fadeSeg * fadeH);
    float fadeIn = (1.0 - smoothstep(${f(radius * 0.55)}, ${f(radius)}, fadeOff))
        * smoothstep(${f(focusGap * 0.6)}, ${f(focusGap)}, (1.0 - fadeH) * fadeLen);
    fadeKeep = min(fadeKeep, 1.0 - max(fadeIn, (uFadeOn - 1.0) * (1.0 - smoothstep(${f(rootFrom)}, ${f(rootTo)}, vFadeWorld.w))));
    float fadeNoise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (fadeKeep < 0.999 && fadeKeep <= fadeNoise) discard;
}
`;
}

const WIND_PARS = /* glsl */ `
attribute float sway;
uniform float uTime, uWind, uAmp;
`;

/** The camp's gust (`CAMP_3D.wind.gust`), shared with the flowers' sway on the CPU (`campWindGust`). */
const GUST = CAMP_3D.wind.gust;

const WIND_VERTEX = /* glsl */ `
vec3 windBase = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
#ifdef USE_INSTANCING
    windBase += instanceMatrix[3].xyz;
#endif
float windPhase = dot(windBase.xz, vec2(0.23, 0.17));
float gust = ${GUST.base.toFixed(2)} + ${GUST.swing.toFixed(2)} * sin(uTime * ${GUST.rate.toFixed(2)} + windBase.x * ${GUST.x.toFixed(2)} + windBase.z * ${GUST.z.toFixed(2)});
float windW = sway * uAmp * uWind * gust;
transformed.x += (sin(uTime * 1.7 + windPhase) * 0.6 + sin(uTime * 4.1 + windPhase * 2.3 + position.y * 3.0) * 0.2) * windW;
transformed.z += (cos(uTime * 1.3 + windPhase * 1.4) * 0.45 + cos(uTime * 3.3 + position.x * 3.0) * 0.15) * windW;
transformed.y -= abs(sin(uTime * 1.7 + windPhase)) * windW * 0.12;
`;

const FIELD_WIND_PARS = /* glsl */ `
attribute float sway;
uniform float uTime, uWind, uAmp;
${CAMP_GROUND_NOISE_GLSL}`;

/** The lawn's wind (`CAMP_3D.blades.wind`), written into the shader. */
const FIELD = CAMP_3D.blades.wind;

// (GLSL notes, kept out of the shipped string:)
// windFrame is the instance's turn R times its scale s; its transpose over
// s is R undone, so `windLocal` is the world's down-wind axis in the
// plant's own frame, and a push of p there moves a vertex p·s world units
// down wind: a plant built one unit tall bends by p of its height.
const FIELD_WIND_VERTEX = /* glsl */ `
mat3 windFrame = mat3(modelMatrix);
vec3 windRoot = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
#ifdef USE_INSTANCING
    windFrame = windFrame * mat3(instanceMatrix);
    windRoot = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
#endif
vec2 windDir = vec2(${FIELD.dir[0].toFixed(4)}, ${FIELD.dir[1].toFixed(4)});
float windGust = campGroundNoise(windRoot.xz * ${FIELD.scale.toFixed(4)} - windDir * (uTime * ${FIELD.speed.toFixed(4)}));
float windPush = sway * uAmp * uWind * (windGust * windGust * ${FIELD.bend.toFixed(4)}
    + sin(uTime * 2.3 + dot(windRoot.xz, vec2(4.7, 6.1))) * ${FIELD.flutter.toFixed(4)});
float windScale = max(length(windFrame[0]), 1e-4);
vec3 windLocal = transpose(windFrame) * vec3(windDir.x, 0.0, windDir.y) / windScale;
transformed += windLocal * windPush;
transformed.y -= 0.4 * windPush * windPush;
`;

const RIM_PARS = /* glsl */ `
uniform vec3 uRim;
uniform float uRimK;
`;

// (GLSL notes, kept out of the shipped string:)
// The rim is light through the leaves' edge, so it answers the sun (or the
// moon) as the blades' back-light does (#4819's fidelity pass, doc 67
// §14.11): whole where the light stands behind the plant from the lens,
// `rimFront` of it where it stands in front, and dimmed in the sun's shadow
// by the share of the key that reaches the fragment. `directLight` is the
// light loop's last directional light, the camp's one, its colour already
// shadowed. Until then the rim lit every silhouette alike, in shade and
// with the sun at the lens's back, which no model beside a tree shows.
const RIM_FRAGMENT = /* glsl */ `
float rimFres = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), ${CAMP_3D.look.rimPower.toFixed(2)});
float rimSun = 1.0;
#if NUM_DIR_LIGHTS > 0
rimSun = mix(${CAMP_3D.look.rimFront.toFixed(3)}, 1.0, max(dot(-normalize(vViewPosition), directLight.direction), 0.0))
    * clamp(dot(directLight.color, vec3(1.0)) / max(dot(directionalLights[NUM_DIR_LIGHTS - 1].color, vec3(1.0)), 1e-4), 0.0, 1.0);
#endif
outgoingLight += uRim * uRimK * rimFres * rimSun * diffuseColor.rgb;
#include <opaque_fragment>
`;

/**
 * The camera's fade for a card that is not `stylize`d (the forest's
 * billboards, `camp-3d-foliage.ts`): the varying's declarations, and the
 * fragment test gated by `uFadeOn` and the card's own `gate` uniform. The
 * vertex shader sets `vFadeWorld` itself, to the card's world point.
 */
export const CARD_FADE = {
    vertexPars: FADE_VERTEX_PARS,
    fragmentPars: FADE_FRAGMENT_PARS,
    fragment: (gate: string) => fadeFragment(`uFadeOn > 0.5 && ${gate} > 0.5`),
} as const;

export interface StylizeOptions {
    /** Wind amplitude (`CAMP_3D.wind`). */
    readonly amp: number;
    /** Which wind: `sway`, each instance on its own sines (the default), or `field`, the lawn's scrolling gusts. */
    readonly wind?: 'sway' | 'field';
    /** Rim strength; 0 leaves the fragment shader alone. */
    readonly rim?: number;
    /** Names the program, so materials that differ only in uniforms share none by accident. */
    readonly key: string;
}

/** Give a Lambert material the wind, the rim light and the camera's fade. */
export function stylize<M extends THREE.MeshLambertMaterial>(material: M, uniforms: FoliageUniforms, options: StylizeOptions): M {
    const rim = options.rim ?? 0;
    const field = options.wind === 'field';
    material.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, uniforms, { uAmp: { value: options.amp }, uRimK: { value: rim } });
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `#include <common>\n${field ? FIELD_WIND_PARS : WIND_PARS}${FADE_VERTEX_PARS}`)
            .replace('#include <begin_vertex>', `#include <begin_vertex>\n${field ? FIELD_WIND_VERTEX : WIND_VERTEX}`)
            .replace('#include <project_vertex>', `#include <project_vertex>\n${FADE_VERTEX}`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${FADE_FRAGMENT_PARS}${rim > 0 ? RIM_PARS : ''}`)
            .replace('#include <clipping_planes_fragment>', fadeFragment());
        // A card the wind turns edge-on is a sliver under the post chain's MSAA: its vertex
        // color, read past its vertices there, lit one sample many times over (`varying-domain.ts`).
        shader.fragmentShader = guardVertexColor(shader.fragmentShader);
        if (rim > 0) shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', RIM_FRAGMENT);
    };
    material.customProgramCacheKey = () => `camp-foliage-${options.key}-${options.amp}-${rim}${field ? '-field' : ''}`;
    return material;
}

export interface FoliageMaterials {
    /** Oak canopies: leaf cards cut out of the leaf texture. */
    readonly leaves: THREE.MeshLambertMaterial;
    /** Bushes, hedges and shrubs: their cards cut out of the sprigs, in the lawn's field wind. */
    readonly bush: THREE.MeshLambertMaterial;
    readonly conifer: THREE.MeshLambertMaterial;
    readonly bark: THREE.MeshLambertMaterial;
    /** Flowers and ferns, in the lawn's field wind. */
    readonly plants: THREE.MeshLambertMaterial;
    readonly rock: THREE.MeshLambertMaterial;
    readonly all: readonly THREE.MeshLambertMaterial[];
    dispose(): void;
}

/** `bushTexture`: the bushes' and shrubs' sprigs (`leafClusterTexture(size, 'sprig')`); absent, the trees' own. */
export function foliageMaterials(uniforms: FoliageUniforms, leafTexture: THREE.Texture, bushTexture: THREE.Texture = leafTexture): FoliageMaterials {
    const { wind } = CAMP_3D;
    const cards = (map: THREE.Texture) => new THREE.MeshLambertMaterial({
        vertexColors: true,
        map,
        alphaTest: CAMP_3D.forest.alphaTest,
        alphaToCoverage: true,
        side: THREE.DoubleSide,
    });
    const leaves = stylize(cards(leafTexture), uniforms, { amp: wind.leaves, rim: wind.rim.leaves, key: 'leaves' });
    const bush = stylize(cards(bushTexture), uniforms, { amp: wind.field.bushes, rim: wind.rim.leaves, key: 'bush', wind: 'field' });
    const conifer = stylize(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), uniforms, {
        amp: wind.conifer, rim: wind.rim.conifer, key: 'conifer',
    });
    const bark = stylize(new THREE.MeshLambertMaterial({ vertexColors: true }), uniforms, { amp: wind.bark, key: 'bark' });
    const plants = stylize(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), uniforms, {
        amp: wind.field.plants, rim: wind.rim.plants, key: 'plants', wind: 'field',
    });
    const rock = new THREE.MeshLambertMaterial({ vertexColors: true });
    const all = [leaves, bush, conifer, bark, plants, rock];
    return {
        leaves, bush, conifer, bark, plants, rock, all,
        dispose: () => {
            for (const material of all) material.dispose();
        },
    };
}

/** The grass tufts' material (the lake's near bank, `LakesideGrass`): the forest's wind and rim, on its own so the grass can be built apart. */
export function grassMaterial(uniforms: FoliageUniforms): THREE.MeshLambertMaterial {
    return stylize(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), uniforms, {
        amp: CAMP_3D.wind.grass, rim: CAMP_3D.wind.rim.grass, key: 'grass',
    });
}

/**
 * The rim on the camp's standing cards (the yard's card pieces, the
 * pickups, the road sign): one scene's colour and texel step, shared by
 * reference, aimed at the sun or moon every draw (`aimBillboardRim`). Black
 * is none.
 */
export interface CardRimUniforms {
    readonly uCardRim: THREE.IUniform<THREE.Color>;
    readonly uCardRimStep: THREE.IUniform<THREE.Vector2>;
}

export function cardRimUniforms(): CardRimUniforms {
    return { uCardRim: { value: new THREE.Color(0, 0, 0) }, uCardRimStep: { value: new THREE.Vector2(0, 1) } };
}

const CARD_RIM_PARS = /* glsl */ `
uniform vec3 uCardRim;
uniform vec2 uCardRimStep;
uniform float uCardFlip;
`;

/**
 * The billboards' rim (`BILLBOARD_FRAGMENT`) on a lit card: an opaque texel
 * whose neighbour one texel towards the light is cut out is on the lit
 * edge, and takes `uCardRim` as light, times its albedo. `uCardFlip` is -1
 * on a card drawn mirrored (its picture's x runs right to left on screen).
 * Only with a picture: a plain stand-in has no edge to light.
 */
const CARD_RIM_FRAGMENT = /* glsl */ `
#ifdef USE_MAP
    vec2 cardRimAt = vMapUv + uCardRimStep * vec2(uCardFlip, 1.0) / vec2(textureSize(map, 0));
    float cardRimOpen = 1.0 - step(0.5, texture2D(map, cardRimAt).a);
    outgoingLight += uCardRim * cardRimOpen * diffuseColor.rgb;
#endif
#include <opaque_fragment>
`;

/**
 * Give a standing card's Lambert material the camp's rim (`CardRimUniforms`).
 * Uniforms only, so the light moving costs nothing; one program for every
 * card. `flip`: the card's own mirroring, its mesh's `scale.x` sign.
 */
export function rimCard<M extends THREE.MeshLambertMaterial>(material: M, uniforms: CardRimUniforms, flip: number): M {
    const cardFlip = { value: flip < 0 ? -1 : 1 };
    material.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, uniforms, { uCardFlip: cardFlip });
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>\n${CARD_RIM_PARS}`)
            .replace('#include <opaque_fragment>', CARD_RIM_FRAGMENT);
    };
    material.customProgramCacheKey = () => 'camp-card-rim';
    return material;
}
