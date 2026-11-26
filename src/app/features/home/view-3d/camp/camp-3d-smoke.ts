import * as THREE from 'three';

import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_3D_VFX, type CampSmokeKind } from '../../config/camp-3d-vfx.config';
import { campWindGust } from '../../lib/flower-sway';
import { asCampTimeBlend, mixByTime, type CampTimeBlend, type CampTimeOfDay } from './camp-time-of-day';
import { stageGradeUniforms } from '../../../../shared/lib/three/stage-grade';

/**
 * A thin column of smoke (the campfire smoke ticket, after the fire's 16
 * soft puffs at a tenth of an alpha barely read). Part of the camp's
 * effects chunk (`camp-3d-vfx.ts`), and reusable: a column takes a KIND
 * (`CAMP_3D_VFX.smoke.kinds`: a campfire's, a chimney's) and a HEIGHT
 * (world units), so a chimney stands the same smoke on its flue
 * (`CampChimneySmoke`, `camp-3d-chimney-smoke.ts`).
 *
 * ONE draw: a ribbon of `segments` rows up the column, turned to the lens
 * in the vertex shader. Each row's centre is placed in the column's own
 * frame and taken into view space, and its two corners open out across the
 * ribbon's tangent there, so the ribbon faces the camera at every stop and
 * follows the column wherever the wind bends it. Its shape:
 *
 * - **narrow at the source, widening as it rises**: the half-width runs
 *   from the row's `base` to its `top`, shares of the height;
 * - **thinning as it rises**: the opacity fades in just over the source
 *   and out towards the top;
 * - **a broken edge**: value noise scrolling up the column at the smoke's
 *   own `rise` eats the edge, harder the higher it goes, and a second octave
 *   wanders it, so the column frays into wisps instead of a smooth cone;
 * - **the wind**: the top leans down the lawn's wind (`CAMP_3D.blades.wind.dir`)
 *   by the gust every plant shares (`campWindGust`, `CAMP_3D.wind.gust`),
 *   read where the column stands. The foot takes the gust of now, the top
 *   the gust of the moment its smoke left the fire (the height over the
 *   rise), so a gust bends the column from the bottom up. It also wanders a
 *   little side to side as it climbs.
 *
 * The light is the time of day's (`setTimeOfDay`, a blend of the three
 * rows of `CAMP_3D_VFX.smoke`): gray-white by day, warm at golden hour,
 * cool and faint at night. The fire lights the foot orange after dusk
 * (`foot.byTime`, times the kind's `footGlow`).
 *
 * Unlit and ALPHA-blended (never added: smoke dims what is behind it), out
 * of the depth buffer, the sun's shadow (`userData.castsNoShadow`) and the
 * AO pass. Time is the owner's clock uniform and `step`'s seconds only, so
 * a frozen capture clock freezes it. A smoke column has no still shape: its
 * owner hides it under reduced motion (`CampFire`'s rule).
 */

const SMOKE_VERTEX = /* glsl */ `
attribute vec2 corner;
uniform float uTime, uHeight, uBase, uTop, uLean, uMeander, uSeed;
uniform vec2 uDir, uGust;
varying vec2 vUv;
vec3 smokeCentre(float h) {
    float y = h * uHeight;
    vec2 across = vec2(-uDir.y, uDir.x);
    float bend = mix(uGust.x, uGust.y, h) * uLean * uHeight * pow(max(h, 0.0), 1.6);
    float wander = uMeander * uHeight * h * (0.6 * sin(y * 2.3 - uTime * 0.9 + uSeed * 17.0) + 0.4 * sin(y * 5.1 - uTime * 1.7 + uSeed * 5.0));
    vec2 xz = uDir * bend + across * wander;
    return vec3(xz.x, y, xz.y);
}
void main() {
    float h = corner.y;
    float h2 = h < 0.97 ? h + 0.03 : h - 0.03;
    vec4 mv = modelViewMatrix * vec4(smokeCentre(h), 1.0);
    vec4 mv2 = modelViewMatrix * vec4(smokeCentre(h2), 1.0);
    vec2 tangent = (mv2.xy - mv.xy) * sign(h2 - h);
    tangent = dot(tangent, tangent) > 1e-10 ? normalize(tangent) : vec2(0.0, 1.0);
    float halfWidth = mix(uBase, uTop, pow(max(h, 0.0), 0.75)) * uHeight;
    mv.xy += vec2(tangent.y, -tangent.x) * corner.x * halfWidth;
    gl_Position = projectionMatrix * mv;
    vUv = corner;
}
`;

const vec = (rgb: readonly number[]) => rgb.map(v => v.toFixed(3)).join(', ');

// (GLSL notes, kept out of the shipped string:)
// `flow` is world units along the column, scrolling up at the rise: the
// noise is carried with the smoke, so a wisp climbs as smoke does.
// The edge: the ribbon's half-width (|x| = 1) eaten by noise, more the
// higher, and wandered by a second octave, so it frays rather than tapers.
// The density: faded in over the source, thinned away to the top, and
// clumped along its length so the column reads as smoke, not a tube.
const SMOKE_FRAGMENT = /* glsl */ `
uniform float uTime, uHeight, uRise, uErosion, uAlpha, uSeed, uFoot;
uniform vec3 uColor;
varying vec2 vUv;
float smokeHash(vec2 p) {
    p = fract(p * vec2(127.13, 311.71));
    p += dot(p, p + 41.37);
    return fract(p.x * p.y);
}
float smokeNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(smokeHash(i), smokeHash(i + vec2(1.0, 0.0)), u.x),
               mix(smokeHash(i + vec2(0.0, 1.0)), smokeHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float smokeFbm(vec2 p) {
    return 0.5 * smokeNoise(p) + 0.3 * smokeNoise(p * 2.03 + 17.1) + 0.2 * smokeNoise(p * 4.01 + 31.7);
}
void main() {
    float h = clamp(vUv.y, 0.0, 1.0);
    float flow = h * uHeight - uTime * uRise;
    float wander = smokeFbm(vec2(vUv.x * 1.3 - uSeed * 3.0, flow * 3.1 + 11.0)) - 0.5;
    float x = vUv.x + wander * 0.9 * h;
    float n = smokeFbm(vec2(x * 1.7 + uSeed * 7.0, flow * 2.4));
    float edge = 1.0 - abs(x) - (n - 0.42) * uErosion * (0.35 + h);
    float body = smoothstep(0.0, 0.5, edge);
    float clump = 0.45 + 0.55 * smokeFbm(vec2(uSeed * 2.0, flow * 1.2 + 5.0));
    float rise = smoothstep(0.0, 0.07, h) * pow(max(1.0 - h, 0.0), 1.3);
    float foot = uFoot * (1.0 - smoothstep(0.0, ${CAMP_3D_VFX.smoke.foot.reach.toFixed(3)}, h));
    float a = body * clump * rise * uAlpha * (1.0 + foot);
    if (a < 0.004) discard;
    vec3 c = mix(uColor, vec3(${vec(CAMP_3D_VFX.smoke.foot.colour)}), foot);
    gl_FragColor = vec4(c, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
`;

/** A per-row RGB at this blend. */
function mixColour(table: Readonly<Record<CampTimeOfDay, readonly number[]>>, blend: CampTimeBlend): [number, number, number] {
    const channel = (i: number) => mixByTime({ day: table.day[i], golden: table.golden[i], night: table.night[i] }, blend);
    return [channel(0), channel(1), channel(2)];
}

/** The ribbon: `segments` rows of two corners, `corner` (side −1 or 1, height 0 to 1) at each; the place is the vertex shader's. */
function smokeGeometry(segments: number): THREE.BufferGeometry {
    const rows = segments + 1;
    const corners = new Float32Array(rows * 2 * 2);
    const indices: number[] = [];
    for (let i = 0; i < rows; i++) {
        const h = i / segments;
        corners.set([-1, h, 1, h], i * 4);
        if (i < segments) {
            const v = i * 2;
            indices.push(v, v + 1, v + 3, v, v + 3, v + 2);
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(rows * 2 * 3), 3));
    geometry.setAttribute('corner', new THREE.BufferAttribute(corners, 2));
    geometry.setIndex(indices);
    return geometry;
}

export interface CampSmokeOptions {
    readonly kind: CampSmokeKind;
    /** The column's height, world units: the smoke is gone by its top. */
    readonly height: number;
    /** Each column its own wisps and wander: the same smoke every visit, never the gameplay RNG. */
    readonly seed: number;
    /** The clock it climbs by, seconds: the owner's uniform, shared (`CampFireClock.time`). */
    readonly time: { value: number };
}

/** The lawn's wind direction (`CAMP_3D.blades.wind.dir`), unit length: the way the grass bends, so the smoke goes with it. */
function windDirection(): THREE.Vector2 {
    const [x, z] = CAMP_3D.blades.wind.dir;
    return new THREE.Vector2(x, z).normalize();
}

/**
 * A smoke column, one draw: its mesh's origin is the column's source. Its
 * owner adds the mesh where the smoke leaves (over a fire's flame, on a
 * chimney's stack), then calls `setTimeOfDay` and `step` each draw.
 */
export class CampSmokeColumn {
    readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    private readonly row: (typeof CAMP_3D_VFX.smoke.kinds)[CampSmokeKind];

    constructor(private readonly options: CampSmokeOptions) {
        this.row = CAMP_3D_VFX.smoke.kinds[options.kind];
        const material = new THREE.ShaderMaterial({
            uniforms: {
                uTime: options.time,
                uHeight: { value: options.height },
                uBase: { value: this.row.base },
                uTop: { value: this.row.top },
                uRise: { value: this.row.rise },
                uLean: { value: this.row.lean },
                uMeander: { value: this.row.meander },
                uErosion: { value: this.row.erosion },
                uSeed: { value: (options.seed * 0.618034) % 1 },
                uDir: { value: windDirection() },
                uGust: { value: new THREE.Vector2(CAMP_3D.wind.gust.base, CAMP_3D.wind.gust.base) },
                uColor: { value: new THREE.Color() },
                uAlpha: { value: 0 },
                uFoot: { value: 0 },
                ...stageGradeUniforms(),
            },
            vertexShader: SMOKE_VERTEX,
            fragmentShader: SMOKE_FRAGMENT,
            transparent: true,
            depthWrite: false,
            blending: THREE.NormalBlending,
            side: THREE.DoubleSide,
        });
        this.mesh = new THREE.Mesh(smokeGeometry(CAMP_3D_VFX.smoke.segments), material);
        this.mesh.name = `camp-3d-smoke-${options.kind}`;
        // The ribbon opens out in the vertex shader, off a geometry with no extent.
        this.mesh.frustumCulled = false;
        this.mesh.castShadow = false;
        this.mesh.receiveShadow = false;
        this.mesh.userData['castsNoShadow'] = true;
        // Before the fire's glow (6) and flame (7): the flame stands in front of the smoke it makes.
        this.mesh.renderOrder = CAMP_3D_VFX.smoke.renderOrder;
        this.setTimeOfDay(CAMP_3D.look.defaultTime);
    }

    /** The smoke's color (lifted by its kind's `pale`), opacity and fire-lit foot, mixed by the blend. */
    setTimeOfDay(time: CampTimeOfDay | CampTimeBlend): void {
        const blend = asCampTimeBlend(time);
        const { colour, alpha, foot } = CAMP_3D_VFX.smoke;
        const uniforms = this.mesh.material.uniforms;
        const pale = this.row.pale;
        const [r, g, b] = mixColour(colour, blend).map(c => c + (1 - c) * pale);
        (uniforms['uColor'].value as THREE.Color).setRGB(r, g, b);
        uniforms['uAlpha'].value = mixByTime(alpha, blend) * this.row.density;
        uniforms['uFoot'].value = mixByTime(foot.byTime, blend) * this.row.footGlow;
    }

    /**
     * The wind at `seconds` (the owner's clock, the same seconds its time
     * uniform holds): the camp's gust where the column stands, now at the
     * foot and as it was when the top's smoke left the source.
     */
    step(seconds: number): void {
        const e = this.mesh.matrixWorld.elements;
        const x = e[12];
        const z = e[14];
        const climb = this.options.height / this.row.rise;
        (this.mesh.material.uniforms['uGust'].value as THREE.Vector2).set(campWindGust(seconds, x, z), campWindGust(seconds - climb, x, z));
    }

    dispose(): void {
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
        this.mesh.removeFromParent();
    }
}
