import * as THREE from 'three';

import { gradeColour, type StageGradeValue } from './stage-grade';

/**
 * How a flat picture standing in a 3D view is lit, so a card and a model
 * side by side read as one scene: the standing cards (Lambert, lit by the
 * scene) and the actors' billboards (a shader of their own, lit here on the
 * CPU from the same lights) share one normal and one sum of the lights.
 *
 * - **The lean.** A card is turned to the view plane every draw, so an
 *   upright normal would light it by where the camera stands against the
 *   sun. Its normal leans up by `CARD_NORMAL_LIFT` (`cardNormal`), and it
 *   is lit mostly by the sky, as the ground under its feet is, and only a
 *   little by the sun's side. A billboard takes the same normal.
 * - **Round, not flat** (`cardPhase`). One normal takes the sun or misses
 *   it whole: under the camp's sun, behind the set at the upper left, a
 *   card leaned 0.6 read 1.6 times as bright as a round model beside it,
 *   and one leaned 0.35 half as bright (measured 2026-11-19,
 *   `card-model-shading.spec.ts`). So a card takes a direct light as a
 *   ROUND model does, on average over the face the camera sees: the
 *   Lambert sphere's phase law, `(2 / 3π)(sin α + (π − α) cos α)` for the
 *   angle α between the light and the camera seen from the card, in place
 *   of `max(n·l, 0)`. Lit from the camera it is 2/3, side-lit 2/3π, from
 *   behind nothing, the way a ball's lit share falls. The lean then only
 *   picks how much sky a card takes from a hemisphere light.
 * - **The sum** (`cardLight`) is three's Lambert, term for term, but for
 *   that phase: an ambient light's colour, a hemisphere's mix of ground and
 *   sky by the leaned normal, and each directional and point light by its
 *   phase (a point's distance attenuation as three's
 *   `getDistanceAttenuation`), all times the albedo over π. The light of
 *   the one shadow-casting directional light is kept apart (`shadowed`),
 *   so a billboard can take the sun's shadow map on it alone, as three
 *   does. `roundCardShading` puts the same phase into a Lambert card's own
 *   program, so a standing card and a billboard are lit alike.
 * - Tone mapping, exposure and the time of day's grade are the renderer's
 *   for both: the billboard ends in three's own `tonemapping_fragment` and
 *   `colorspace_fragment`, and the grade is in that curve
 *   (`stage-grade.ts`). `acesFilmic` is its CPU twin.
 */

/**
 * How far a lit standing card's normal leans up from facing the camera: 0
 * is upright, 1 straight up. A card is turned to the view plane every draw
 * (`faceView`), so an upright normal would light it by where the camera
 * stands against the sun; leaning it up lights it most by the sky, as the
 * ground under its feet is, and only a little by the sun's side.
 */
export const CARD_NORMAL_LIFT = 0.6;

/** Lean a standing card's normals up by `CARD_NORMAL_LIFT`, keeping them on its facing side. */
export function liftCardNormals(geometry: THREE.BufferGeometry): void {
    const normals = geometry.getAttribute('normal');
    if (!normals) return;
    const lean = new THREE.Vector3(0, CARD_NORMAL_LIFT, 1 - CARD_NORMAL_LIFT).normalize();
    for (let i = 0; i < normals.count; i++) {
        normals.setXYZ(i, lean.x, lean.y, Math.sign(normals.getZ(i) || 1) * lean.z);
    }
    normals.needsUpdate = true;
}

const cameraBack = new THREE.Vector3();

/**
 * The world normal of a card facing `camera`'s view plane, leaned up as
 * `liftCardNormals` leans one: the camera's back direction on the ground,
 * plus `CARD_NORMAL_LIFT` of straight up. A camera looking straight down
 * leaves the lean pointing up.
 */
export function cardNormal(camera: THREE.Camera, out = new THREE.Vector3()): THREE.Vector3 {
    camera.updateMatrixWorld();
    cameraBack.setFromMatrixColumn(camera.matrixWorld, 2);
    cameraBack.y = 0;
    if (cameraBack.lengthSq() < 1e-10) return out.set(0, 1, 0);
    cameraBack.normalize();
    return out.set(cameraBack.x * (1 - CARD_NORMAL_LIFT), CARD_NORMAL_LIFT, cameraBack.z * (1 - CARD_NORMAL_LIFT)).normalize();
}

/** The Lambert multiplier on a card's linear albedo: what no shadow map reaches, and the one shadow caster's share. */
export interface CardLight {
    readonly unshadowed: THREE.Color;
    readonly shadowed: THREE.Color;
}

export function cardLightOf(): CardLight {
    return { unshadowed: new THREE.Color(0, 0, 0), shadowed: new THREE.Color(0, 0, 0) };
}

const toLight = new THREE.Vector3();
const lightAt = new THREE.Vector3();
const targetAt = new THREE.Vector3();
const term = new THREE.Color();

/** three's `getDistanceAttenuation`: inverse power falloff, windowed to zero at `cutoff` (0: no window). */
export function distanceAttenuation(distance: number, cutoff: number, decay: number): number {
    let falloff = 1 / Math.max(Math.pow(distance, decay), 0.01);
    if (cutoff > 0) falloff *= Math.pow(THREE.MathUtils.clamp(1 - Math.pow(distance / cutoff, 4), 0, 1), 2);
    return falloff;
}

/**
 * The Lambert sphere's phase law: the mean of `max(n·l, 0)` over the face
 * of a ball the camera sees (each point weighted by the area it shows),
 * for `cosAlpha` the cosine of the angle between the light and the camera
 * seen from it. 2/3 lit from the camera, 2/(3π) from the side, 0 from
 * straight behind. What a standing card takes from a direct light.
 */
export function cardPhase(cosAlpha: number): number {
    const alpha = Math.acos(THREE.MathUtils.clamp(cosAlpha, -1, 1));
    return (2 / (3 * Math.PI)) * (Math.sin(alpha) + (Math.PI - alpha) * Math.cos(alpha));
}

/**
 * The light a standing card with world normal `normal` at `at`, seen from
 * `view` (unit, towards the camera), takes from `lights`, already over π:
 * three's Lambert, but a direct light by `cardPhase` (the card read as a
 * round model), as `roundCardShading` draws it. Multiply a linear albedo
 * by `unshadowed + shadowed × shadow`. Only visible lights count; a
 * directional light that casts a shadow puts its share in `shadowed` (the
 * first such light, as three's shadow index 0).
 */
export function cardLight(lights: readonly THREE.Light[], at: THREE.Vector3, normal: THREE.Vector3, view: THREE.Vector3, out: CardLight): CardLight {
    out.unshadowed.setRGB(0, 0, 0);
    out.shadowed.setRGB(0, 0, 0);
    let shadowTaken = false;
    for (const light of lights) {
        if (!light.visible || light.intensity <= 0) continue;
        if ((light as THREE.AmbientLight).isAmbientLight) {
            out.unshadowed.add(term.copy(light.color).multiplyScalar(light.intensity));
        } else if ((light as THREE.HemisphereLight).isHemisphereLight) {
            const hemi = light as THREE.HemisphereLight;
            hemi.updateMatrixWorld();
            const up = toLight.setFromMatrixPosition(hemi.matrixWorld).normalize();
            const weight = 0.5 * normal.dot(up) + 0.5;
            out.unshadowed.add(term.copy(hemi.groundColor).lerp(hemi.color, weight).multiplyScalar(hemi.intensity));
        } else if ((light as THREE.DirectionalLight).isDirectionalLight) {
            const sun = light as THREE.DirectionalLight;
            sun.updateMatrixWorld();
            sun.target.updateMatrixWorld();
            toLight.setFromMatrixPosition(sun.matrixWorld).sub(targetAt.setFromMatrixPosition(sun.target.matrixWorld));
            if (toLight.lengthSq() < 1e-12) continue;
            term.copy(sun.color).multiplyScalar(sun.intensity * cardPhase(view.dot(toLight.normalize())));
            if (sun.castShadow && !shadowTaken) {
                shadowTaken = true;
                out.shadowed.add(term);
            } else {
                out.unshadowed.add(term);
            }
        } else if ((light as THREE.PointLight).isPointLight) {
            const point = light as THREE.PointLight;
            point.updateMatrixWorld();
            toLight.copy(lightAt.setFromMatrixPosition(point.matrixWorld)).sub(at);
            const distance = toLight.length();
            if (distance < 1e-6) continue;
            const phase = cardPhase(view.dot(toLight.divideScalar(distance)));
            out.unshadowed.add(term.copy(point.color).multiplyScalar(point.intensity * phase * distanceAttenuation(distance, point.distance, point.decay)));
        }
    }
    out.unshadowed.multiplyScalar(1 / Math.PI);
    out.shadowed.multiplyScalar(1 / Math.PI);
    return out;
}

/** Rec. 709 luminance of a linear colour. */
export function luminance(colour: THREE.Color): number {
    return 0.2126 * colour.r + 0.7152 * colour.g + 0.0722 * colour.b;
}

/**
 * The stage's tone curve on one linear colour, into `out`: three's
 * `ACESFilmicToneMapping` (its GLSL, term for term), exposure included,
 * then the time of day's grade (`stage-grade.ts`'s `gradeColour`, the CPU
 * twin of the graded `CustomToneMapping`) when one is given. What both a
 * card and a model are drawn through in the camp and the room; without a
 * grade, plain ACES.
 */
export function acesFilmic(colour: THREE.Color, exposure: number, grade: StageGradeValue | null = null, out = new THREE.Color()): THREE.Color {
    const k = exposure / 0.6;
    const r = colour.r * k, g = colour.g * k, b = colour.b * k;
    // ACESInputMat (column-major in the GLSL).
    const ir = 0.59719 * r + 0.35458 * g + 0.04823 * b;
    const ig = 0.076 * r + 0.90834 * g + 0.01566 * b;
    const ib = 0.0284 * r + 0.13383 * g + 0.83777 * b;
    const fit = (v: number) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
    const fr = fit(ir), fg = fit(ig), fb = fit(ib);
    const clamp = (v: number) => THREE.MathUtils.clamp(v, 0, 1);
    out.setRGB(
        clamp(1.60475 * fr - 0.53108 * fg - 0.07367 * fb),
        clamp(-0.10208 * fr + 1.10813 * fg - 0.00605 * fb),
        clamp(-0.00327 * fr - 0.07276 * fg + 1.07602 * fb),
    );
    return grade ? gradeColour(out, grade, out) : out;
}

/**
 * The share of a map's texel the crisp sampler takes from its neighbour
 * along one axis (`CRISP_CARD_FRAGMENT`'s CPU twin): `texel` is the
 * position in texels, `footprint` how many texels one screen pixel spans
 * there. Inside a texel the answer is its own colour (0); within half a
 * pixel of a seam it blends across it, so the seam is drawn where it is,
 * to a fraction of a pixel, and never jumps by a whole pixel as the card
 * turns. A pixel wider than a texel (minified) is plain bilinear.
 */
export function crispTexelPosition(texel: number, footprint: number): number {
    const seam = Math.floor(texel + 0.5);
    // Never wider than a texel: minified, the blend is plain bilinear.
    const width = THREE.MathUtils.clamp(footprint, 1e-5, 1);
    return seam + THREE.MathUtils.clamp((texel - seam) / width, -0.5, 0.5);
}

/**
 * Sampling a pixel-art card's picture without its edge crawling as the
 * card turns to the view (it is never pixel-snapped, as a billboard is):
 * four `texelFetch`es of the NEAREST-filtered map blended at
 * `crispTexelPosition`, alpha-weighted so a cut-out texel's colour never
 * bleeds into the edge. Inside a texel it is the nearest sample exactly;
 * at a seam it covers one pixel's blend, and the alpha cut lands on the
 * texel's true edge rather than on whichever pixel row a nearest sample
 * picked. With `coverage`, the cut is alpha-to-coverage, which a
 * multisampled target (the camp's post chain) smooths and a plain one
 * draws as the same cut.
 */
const CRISP_CARD_FRAGMENT = /* glsl */ `
#ifdef USE_MAP
    vec2 crispSize = vec2(textureSize(map, 0));
    vec2 crispPx = vMapUv * crispSize;
    vec2 crispSeam = floor(crispPx + 0.5);
    vec2 crispAt = crispSeam + clamp((crispPx - crispSeam) / clamp(fwidth(crispPx), vec2(1e-5), vec2(1.0)), -0.5, 0.5) - 0.5;
    vec2 crispBase = floor(crispAt);
    vec2 crispF = crispAt - crispBase;
    ivec2 crispMax = ivec2(crispSize) - 1;
    ivec2 crispI = ivec2(crispBase);
    vec4 crisp00 = texelFetch(map, clamp(crispI, ivec2(0), crispMax), 0);
    vec4 crisp10 = texelFetch(map, clamp(crispI + ivec2(1, 0), ivec2(0), crispMax), 0);
    vec4 crisp01 = texelFetch(map, clamp(crispI + ivec2(0, 1), ivec2(0), crispMax), 0);
    vec4 crisp11 = texelFetch(map, clamp(crispI + ivec2(1, 1), ivec2(0), crispMax), 0);
    vec4 crispW = vec4((1.0 - crispF.x) * (1.0 - crispF.y), crispF.x * (1.0 - crispF.y), (1.0 - crispF.x) * crispF.y, crispF.x * crispF.y);
    vec4 crispA = vec4(crisp00.a, crisp10.a, crisp01.a, crisp11.a) * crispW;
    float crispAlpha = crispA.x + crispA.y + crispA.z + crispA.w;
    vec3 crispRgb = (crisp00.rgb * crispA.x + crisp10.rgb * crispA.y + crisp01.rgb * crispA.z + crisp11.rgb * crispA.w) / max(crispAlpha, 1e-5);
    diffuseColor *= vec4(crispRgb, crispAlpha);
#endif
`;

/** The program key a crisp card adds to whatever key its material already had. */
const CRISP_KEY = 'pmd-crisp-card';
/** The program key a round-lit card adds. */
const ROUND_KEY = 'pmd-round-card';

/**
 * Add `patch` to a material's `onBeforeCompile`, after whatever it already
 * does (the camp's rim), and `key` to its program key. Once per key.
 */
export function patchProgram(material: THREE.Material, key: string, patch: (shader: THREE.WebGLProgramParametersWithUniforms) => void): boolean {
    if (material.userData[key]) return false;
    material.userData[key] = true;
    const before = material.onBeforeCompile.bind(material);
    const cacheKey = material.customProgramCacheKey.bind(material);
    material.onBeforeCompile = (shader, renderer) => {
        before(shader, renderer);
        patch(shader);
    };
    material.customProgramCacheKey = () => `${cacheKey()}|${key}`;
    return true;
}

/** three's own direct term in its Lambert program: the line `roundCardShading` swaps for the phase. */
export const LAMBERT_DIRECT_LINE = 'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );';

/** `cardPhase` in GLSL, and the line that uses it in its place. */
const CARD_PHASE_GLSL = /* glsl */ `
float pmdCardPhase( const in float cosAlpha ) {
    float alpha = acos( clamp( cosAlpha, -1.0, 1.0 ) );
    return ( 2.0 / ( 3.0 * PI ) ) * ( sin( alpha ) + ( PI - alpha ) * cos( alpha ) );
}
`;
const CARD_PHASE_LINE = 'float dotNL = pmdCardPhase( dot( directLight.direction, geometryViewDir ) );';

/**
 * Light a standing card's Lambert material as a round model (`cardPhase`):
 * its program's direct term is the phase law of the angle between the
 * light and the camera, in place of `max(n·l, 0)`, for every directional
 * and point light, shadow map included (three multiplies that into the
 * light's colour first). The hemisphere and ambient light are three's own,
 * on the card's leaned normal. Idempotent; keeps any patch it already has.
 */
export function roundCardShading<M extends THREE.MeshLambertMaterial>(material: M): M {
    patchProgram(material, ROUND_KEY, shader => {
        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <lights_lambert_pars_fragment>',
            CARD_PHASE_GLSL + THREE.ShaderChunk.lights_lambert_pars_fragment.replace(LAMBERT_DIRECT_LINE, CARD_PHASE_LINE),
        );
    });
    return material;
}

/** Is this material lit as a round card (`roundCardShading`)? */
export function isRoundCard(material: THREE.Material): boolean {
    return material.userData[ROUND_KEY] === true;
}

/** A standing card's whole treatment: lit round (`roundCardShading`) and sampled crisp (`crispCardEdges`). */
export function standingCard<M extends THREE.MeshLambertMaterial>(material: M, options: { readonly coverage?: boolean } = {}): M {
    return crispCardEdges(roundCardShading(material), options);
}

/**
 * Give a standing card's material the crisp sampler (`CRISP_CARD_FRAGMENT`)
 * in place of three's `map_fragment`, keeping any `onBeforeCompile` it
 * already has (the camp's rim) and its program key. Idempotent.
 */
export function crispCardEdges<M extends THREE.MeshLambertMaterial | THREE.MeshBasicMaterial>(material: M, options: { readonly coverage?: boolean } = {}): M {
    const fresh = patchProgram(material, CRISP_KEY, shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', CRISP_CARD_FRAGMENT);
    });
    if (fresh && options.coverage) material.alphaToCoverage = true;
    return material;
}

/** Is this material sampled crisp (`crispCardEdges`)? */
export function isCrispCard(material: THREE.Material): boolean {
    return material.userData[CRISP_KEY] === true;
}

/**
 * Every light `root` draws with now, into `out` (cleared first): the lights
 * of its visible subtrees, so a hidden lamp pool or a fire put out for the
 * tier lights nothing here either. One walk a draw, shared by every actor.
 */
export function collectLights(root: THREE.Object3D, out: THREE.Light[]): THREE.Light[] {
    out.length = 0;
    root.traverseVisible(object => {
        if ((object as THREE.Light).isLight) out.push(object as THREE.Light);
    });
    return out;
}
