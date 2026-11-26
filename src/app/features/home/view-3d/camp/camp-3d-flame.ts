import { mulberry32 } from '@singularity/pmd-contracts';
import * as THREE from 'three';

import { CAMP_3D_VFX, type CampFlameKind } from '../../config/camp-3d-vfx.config';
import { stageGradeDefines, stageGradeUniforms } from '../../../../shared/lib/three/stage-grade';

/**
 * A flame that reads as fire (the campfire flame ticket, after the owner
 * turned down the point-sprite blob: "flame animations", never low-poly or a
 * blob). Part of the camp's effects chunk (`camp-3d-vfx.ts`), and reusable:
 * a flame takes a KIND (`CAMP_3D_VFX.flame.kinds`: a campfire's ring of
 * tongues, a torch's pair, a lantern's one calm tongue) and a SIZE (its
 * height, world units), so a torch or a lantern stands the same flame
 * smaller.
 *
 * ONE draw, whatever the kind: a mesh of a few cards, one per tongue, each
 * turned to the lens in the vertex shader (a view-space billboard, so a
 * tongue is never seen edge-on at any camera stop and keeps its full height
 * under the camp's pitch). Each card's fragment shader draws its tongue:
 *
 * - **the silhouette**: a teardrop (round root, widest low, a point at the
 *   top) eaten by value noise that scrolls UP the card, harder the higher it
 *   goes, so the upper half splits into licking tongues and the odd wisp
 *   breaks off and rises; the whole tongue sways side to side, more at the
 *   tip;
 * - **the edge**: crisp, one screen pixel of antialiasing (`fwidth`), not a
 *   soft falloff;
 * - **the layers**: a warm yellow core low in the tongue, an orange body, a
 *   darker red rim, and tips that darken to deep red as they thin
 *   (`FIRE_COLOURS`);
 * - **the flicker**: each tongue's height breathes on two sines of its own,
 *   and its brightness a little.
 *
 * The colors are `FIRE_COLOURS`, never white (owner 2026-11-04: under bloom
 * an added fire read as a white-hot blob). The tongues are ALPHA-blended and
 * nearly opaque inside, so where two overlap the nearer one's color shows,
 * never a sum; the brightest pixel is `root · flameGain`, which the bloom
 * catches in the fire's own hue.
 *
 * Time is the fire's clock uniform only (`CampFireClock.time`, stepped from
 * `CampFire.step`'s rAF seconds, so a frozen capture clock freezes it);
 * reduced motion holds that clock at 0, which is one still shape.
 */

/**
 * The flame's colors, linear RGB: a warm yellow root, an orange body and a
 * deep red tip, never white, and the embers'. Over 1 only by `flameGain`, so
 * the bloom (threshold `CAMP_3D.post.bloom.threshold`) picks the flame up in
 * its own hue. Exported for the spec, which holds them to a fire's hue.
 */
export const FIRE_COLOURS = {
    root: [1.0, 0.5, 0.08],
    body: [1.0, 0.22, 0.02],
    tip: [0.45, 0.05, 0.01],
    flameGain: 1.25,
    bodyGain: 0.75,
    tipGain: 0.7,
    ember: [1.0, 0.45, 0.08],
    emberGain: 2.0,
} as const;

const vec = (rgb: readonly number[]) => rgb.map(v => v.toFixed(3)).join(', ');

const FLAME_VERTEX = /* glsl */ `
attribute vec2 corner;
attribute vec4 card;
uniform float uTime, uFlicker, uNear;
varying vec2 vUv;
varying float vSeed, vHeat;
void main() {
    float s = card.z;
    float flick = 1.0 + uFlicker * (0.6 * sin(uTime * (8.3 + 2.1 * s) + s * 31.0) + 0.4 * sin(uTime * (15.7 + 3.3 * s) + s * 17.0));
    // The card's place is in VIEW space: beside and behind the flame's root,
    // so the ring always flanks the middle tongue, whatever the camera stop.
    vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    // In front of an upright picture of the wood, when one stands for the model (uNear).
    mv.xyz += position + vec3(0.0, 0.0, uNear);
    mv.xy += vec2(corner.x * card.x, corner.y * card.y * flick);
    gl_Position = projectionMatrix * mv;
    vUv = corner;
    vSeed = s;
    vHeat = card.w;
}
`;

/**
 * The tongue's fragment shader under `head`: the declarations of `uTime`,
 * `uSpeed`, `uLick`, `uErosion` and `uGain` (uniforms for one flame; for the
 * yard's small flames, one instanced draw, the shape's are per-instance
 * varyings `#define`d to those names, `camp-3d-piece-flames.ts`), and
 * `vUv`, `vSeed`, `vHeat`.
 */
export const flameFragment = (head: string) => /* glsl */ `
${head}
float flameHash(vec2 p) {
    p = fract(p * vec2(127.13, 311.71));
    p += dot(p, p + 41.37);
    return fract(p.x * p.y);
}
float flameNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(flameHash(i), flameHash(i + vec2(1.0, 0.0)), u.x),
               mix(flameHash(i + vec2(0.0, 1.0)), flameHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float flameFbm(vec2 p) {
    return 0.5 * flameNoise(p) + 0.3 * flameNoise(p * 2.03 + 17.1) + 0.2 * flameNoise(p * 4.01 + 31.7);
}
void main() {
    float t = uTime * uSpeed;
    float y = vUv.y;
    // The lick: the tongue sways side to side, most at the tip.
    float sway = flameFbm(vec2(vSeed * 9.1, y * 1.2 - t * 0.55)) * 2.0 - 1.0;
    float x = vUv.x - sway * uLick * y * y;
    // The teardrop: a flattened root, widest low, narrowing to a point.
    float low = clamp((0.14 - y) / 0.14, 0.0, 1.0);
    float w = 0.85 * sqrt(max(0.0, 1.0 - low * low * low)) * pow(max(0.0, 1.0 - y), 0.9);
    // Noise scrolling up the card eats the silhouette, harder the higher:
    // the upper tongue splits into licks and the odd wisp breaks off.
    float n = flameFbm(vec2(x * 3.1 + vSeed * 5.3, y * 2.4 - t * 1.7));
    float f = w - abs(x) - (n - 0.3) * uErosion * (0.06 + y * y * 1.9);
    float aa = max(fwidth(f), 1e-4);
    // A ragged root that melts into the logs rather than a rounded bottom.
    float root = smoothstep(0.0, 0.12, y + (flameNoise(vec2(x * 6.0 + vSeed * 3.0, t * 2.0)) - 0.5) * 0.1);
    float alpha = smoothstep(0.0, aa * 1.5, f) * root;
    if (alpha < 0.01) discard;
    // The layers: a warm core low in the tongue, the body, a darker rim and deep red tips.
    float core = vHeat * (1.0 - smoothstep(0.55, 1.0, length(vec2(x / 0.42, (y - 0.2) / 0.3)) + (n - 0.5) * 0.5));
    float tip = smoothstep(0.45, 0.95, y + (0.15 - min(f, 0.15)) * 1.8 * smoothstep(0.2, 0.5, y));
    float rim = 1.0 - smoothstep(0.0, 0.05, f);
    vec3 hot = vec3(${vec(FIRE_COLOURS.root.map(v => v * FIRE_COLOURS.flameGain))});
    vec3 body = vec3(${vec(FIRE_COLOURS.body.map(v => v * FIRE_COLOURS.bodyGain))});
    vec3 deep = vec3(${vec(FIRE_COLOURS.tip.map(v => v * FIRE_COLOURS.tipGain))});
    vec3 c = mix(body, hot, core);
    c = mix(c, deep, max(tip, rim * 0.6 * smoothstep(0.15, 0.9, y)));
    float glow = 0.94 + 0.06 * sin(uTime * (11.0 + vSeed * 4.0) + vSeed * 23.0);
    gl_FragColor = vec4(c * glow * uGain, alpha * mix(0.97, 0.85, tip));
    // The time of day's grade, without the curve it never took on Low (stage-grade.ts).
    #include <tonemapping_fragment>
}
`;

/** One tongue's card: where its root stands (around the flame's base), its half-width and height, its seed, and how much hot core it shows. */
export interface FlameTongue {
    readonly x: number;
    readonly z: number;
    readonly halfWidth: number;
    readonly height: number;
    readonly seed: number;
    /** 1 for the middle tongue; the ring's show less of the yellow core, so the fire is hottest at its heart. */
    readonly heat: number;
}

/**
 * A flame's tongues (THREE-free, for a spec): the kind's count, seeded so
 * each flame licks out of step. The middle tongue is the tallest; the rest
 * flank it left and right in turn, each pair wider out, shorter and further
 * behind (`x` across the view, `z` towards the lens, both world units), and
 * they come back far to near, so the middle tongue is drawn LAST, in front.
 */
export function flameTongues(kind: CampFlameKind, size: number, seed: number): FlameTongue[] {
    const row = CAMP_3D_VFX.flame.kinds[kind];
    const random = mulberry32(seed);
    const around = row.tongues - 1;
    const pairs = Math.ceil(around / 2);
    const ring: FlameTongue[] = [];
    for (let i = 0; i < around; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const out = (Math.floor(i / 2) + 1) / pairs;
        const height = size * (row.side[1] - (row.side[1] - row.side[0]) * (out - 1 / pairs) - 0.08 * random());
        ring.push({
            x: side * row.spread * size * (0.45 + 0.55 * out) * (0.85 + 0.3 * random()),
            z: -size * CAMP_3D_VFX.flame.ringDepth * out,
            halfWidth: height * row.width * (0.85 + 0.3 * random()),
            height,
            seed: random(),
            heat: CAMP_3D_VFX.flame.sideHeat,
        });
    }
    ring.sort((a, b) => a.z - b.z);
    return [...ring, { x: 0, z: 0, halfWidth: size * row.width, height: size, seed: random(), heat: 1 }];
}

/** The tongues' cards as one geometry: four corners each, the card's view-space place as every corner's position. */
function flameGeometry(tongues: readonly FlameTongue[]): THREE.BufferGeometry {
    const positions = new Float32Array(tongues.length * 4 * 3);
    const corners = new Float32Array(tongues.length * 4 * 2);
    const cards = new Float32Array(tongues.length * 4 * 4);
    const indices: number[] = [];
    tongues.forEach((tongue, i) => {
        [[-1, 0], [1, 0], [1, 1], [-1, 1]].forEach(([cx, cy], k) => {
            const v = i * 4 + k;
            positions.set([tongue.x, 0, tongue.z], v * 3);
            corners.set([cx, cy], v * 2);
            cards.set([tongue.halfWidth, tongue.height, tongue.seed, tongue.heat], v * 4);
        });
        const v = i * 4;
        indices.push(v, v + 1, v + 2, v, v + 2, v + 3);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('corner', new THREE.BufferAttribute(corners, 2));
    geometry.setAttribute('card', new THREE.BufferAttribute(cards, 4));
    geometry.setIndex(indices);
    return geometry;
}

export interface CampFlameOptions {
    readonly kind: CampFlameKind;
    /** The tallest tongue's height, world units. */
    readonly size: number;
    /** Each flame its own tongues and phase: the same flame every visit, never the gameplay RNG. */
    readonly seed: number;
    /** The clock it licks by, seconds: the owner's uniform, shared (`CampFireClock.time`). */
    readonly time: { value: number };
}

/**
 * A flame, one draw: its mesh's origin is the flame's root. It casts no
 * shadow (`userData.castsNoShadow`, which the camp's shadow pass honors) and
 * is not a surface, so GTAO's normal pass must not see it either.
 */
export class CampFlame {
    readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

    constructor(options: CampFlameOptions) {
        const row = CAMP_3D_VFX.flame.kinds[options.kind];
        const material = new THREE.ShaderMaterial({
            uniforms: {
                uTime: options.time,
                uSpeed: { value: row.speed },
                uLick: { value: row.lick },
                uErosion: { value: row.erosion },
                uFlicker: { value: row.flicker },
                uNear: { value: 0 },
                uGain: { value: 1 },
                ...stageGradeUniforms(),
            },
            defines: stageGradeDefines({ noCurve: true }),
            vertexShader: FLAME_VERTEX,
            fragmentShader: flameFragment('uniform float uTime, uSpeed, uLick, uErosion, uGain;\nvarying vec2 vUv;\nvarying float vSeed, vHeat;'),
            transparent: true,
            depthWrite: false,
            blending: THREE.NormalBlending,
        });
        this.mesh = new THREE.Mesh(flameGeometry(flameTongues(options.kind, options.size, options.seed)), material);
        this.mesh.name = `camp-3d-flame-${options.kind}`;
        // The cards open out in the vertex shader, off their anchors' bounds.
        this.mesh.frustumCulled = false;
        this.mesh.castShadow = false;
        this.mesh.receiveShadow = false;
        this.mesh.userData['castsNoShadow'] = true;
        // After the fire's additive glow (6): the glow lights what is behind
        // the flame, and the flame keeps its own colors in front of it rather
        // than being washed towards white by it.
        this.mesh.renderOrder = CAMP_3D_VFX.flame.renderOrder;
    }

    dispose(): void {
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
        this.mesh.removeFromParent();
    }
}
