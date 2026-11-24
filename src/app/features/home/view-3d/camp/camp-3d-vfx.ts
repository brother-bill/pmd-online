import * as THREE from 'three';

import { CAMP_3D_VFX } from '../../config/camp-3d-vfx.config';
import type { CampFireClock, CampFireParticles } from './camp-3d-fire-host';

/**
 * The camp's 3D effects chunk: asked for by `Camp3dScene.loadVfx` the first
 * time a setting lights a standing fire (Medium and up), never on Low or the
 * software row, and kept out of the camp chunk (`camp-3d-chunk.spec.ts`).
 * The fire's light, glow and flicker stay in the camp chunk
 * (`camp-3d-fire-host.ts`), so its light is in the scene's light count from
 * the first frame; this is what joins a standing fire when it lands.
 *
 * A fire's particles (`campFireParticles`, owner 2026-11-04), every number
 * in `CAMP_3D_VFX.fire`: flame points rising off the logs, embers that
 * climb higher, and a few soft smoke puffs.
 *
 * The flames are ALPHA-blended, not added (owner 2026-11-04: at Medium the
 * fire read as a white-hot blob under bloom). Forty-odd additive points
 * over one small disc summed far past 1 in every channel, and the tone
 * map and bloom turned the sum white. Blended, the overlap converges on
 * the flame's own color, a warm yellow at the root to orange and a deep
 * red at the tips, mildly over 1 (`FLAME_GAIN`) so the bloom still
 * catches it orange. Only the tiny embers stay additive.
 *
 * All of it animates in the vertex shader off the fire's one time uniform
 * (`CampFireClock`). Reduced motion holds the flames in one still shape, and
 * the embers and smoke, which would hang frozen in the air, are not drawn.
 */

const FIRE_VERTEX = /* glsl */ `
attribute float seed;
uniform float uTime, uSize, uRise, uSpeed, uSpread, uPx;
uniform int uMode;
varying float vLife, vSeed;
void main() {
    float life = fract(uTime * uSpeed * (0.75 + 0.5 * seed) + seed * 7.13);
    vLife = life;
    vSeed = seed;
    vec3 p = position;
    float a = seed * 40.0 + uTime * (1.0 + seed);
    if (uMode == 0) p.xz *= 1.0 - life * 0.75;
    p.x += sin(a) * uSpread * life;
    p.z += cos(a * 1.3) * uSpread * life;
    p.y += life * uRise;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = uMode == 0 ? (1.0 - life * 0.55) : uMode == 2 ? (0.5 + life * 1.6) : 1.0;
    gl_PointSize = uSize * size * uPx / -mv.z;
}
`;

/**
 * The flame's colours, linear RGB: a warm yellow root, an orange body and
 * a deep red tip, never white. Over 1 only by `FLAME_GAIN`, so the bloom
 * (threshold `CAMP_3D.post.bloom.threshold`) picks the flame up in its own
 * hue. Exported for the spec, which holds them to a fire's hue.
 */
export const FIRE_COLOURS = {
    root: [1.0, 0.62, 0.16],
    body: [1.0, 0.36, 0.05],
    tip: [0.62, 0.1, 0.02],
    flameGain: 1.25,
    ember: [1.0, 0.45, 0.08],
    emberGain: 2.0,
} as const;

const vec = (rgb: readonly number[]) => rgb.map(v => v.toFixed(3)).join(', ');
const FLAME_ROOT = vec(FIRE_COLOURS.root);
const FLAME_BODY = vec(FIRE_COLOURS.body);
const FLAME_TIP = vec(FIRE_COLOURS.tip);
const FLAME_GAIN = FIRE_COLOURS.flameGain.toFixed(3);
const EMBER = vec(FIRE_COLOURS.ember);
const EMBER_GAIN = FIRE_COLOURS.emberGain.toFixed(3);

const FIRE_FRAGMENT = /* glsl */ `
uniform int uMode;
uniform float uTime, uGain;
varying float vLife, vSeed;
void main() {
    float d = length(gl_PointCoord - 0.5);
    float soft = smoothstep(0.5, 0.0, d);
    vec3 c;
    float a;
    if (uMode == 0) {
        vec3 root = vec3(${FLAME_ROOT});
        vec3 body = vec3(${FLAME_BODY});
        vec3 tip = vec3(${FLAME_TIP});
        c = mix(mix(root, body, smoothstep(0.0, 0.35, vLife)), tip, smoothstep(0.35, 0.9, vLife)) * ${FLAME_GAIN};
        a = smoothstep(0.5, 0.15, d) * (1.0 - vLife) * 0.85;
    } else if (uMode == 1) {
        c = vec3(${EMBER}) * ${EMBER_GAIN};
        a = smoothstep(0.5, 0.1, d) * (1.0 - vLife) * step(0.15, fract(vSeed * 13.0 + uTime * 3.0));
    } else {
        c = vec3(0.66, 0.66, 0.7);
        a = soft * 0.1 * smoothstep(0.0, 0.15, vLife) * (1.0 - vLife);
    }
    gl_FragColor = vec4(c * uGain, a);
}
`;

type FireMode = 0 | 1 | 2;

/** A seeded spread of points on a disc: the same fire every visit, never the gameplay RNG. */
function discPoints(count: number, radius: number, seed: number): THREE.BufferGeometry {
    let state = seed >>> 0;
    const next = (): number => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
        const angle = next() * Math.PI * 2;
        const r = Math.sqrt(next()) * radius;
        positions.set([Math.cos(angle) * r, 0, Math.sin(angle) * r], i * 3);
        seeds[i] = next();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 1));
    return geometry;
}

/** A fire's flames, embers and smoke, on the fire's clock. */
class CampFireParticleSets implements CampFireParticles {
    readonly points: THREE.Points[] = [];

    constructor(seed: number, private readonly clock: CampFireClock) {
        const config = CAMP_3D_VFX.fire;
        const k = config.scale;
        const { flames, embers, smoke } = config;
        this.addPoints(0, discPoints(flames.count, flames.radius * k, seed), flames.size * k, flames.rise * k, flames.speed, flames.spread * k, THREE.NormalBlending, 0);
        this.addPoints(1, discPoints(embers.count, embers.radius * k, seed + 1), embers.size * k, embers.rise * k, embers.speed, embers.spread * k, THREE.AdditiveBlending, 0);
        this.addPoints(2, discPoints(smoke.count, smoke.radius * k, seed + 2), smoke.size * k, smoke.rise * k, smoke.speed, smoke.spread * k, THREE.NormalBlending, smoke.lift * k);
    }

    /** The flames while lit; the embers and smoke too, unless motion is held. */
    show(alive: boolean, still: boolean): void {
        this.points.forEach((points, mode) => {
            points.visible = alive && (mode === 0 || !still);
        });
    }

    dispose(): void {
        for (const points of this.points) {
            points.geometry.dispose();
            (points.material as THREE.Material).dispose();
            points.removeFromParent();
        }
        this.points.length = 0;
    }

    private addPoints(
        mode: FireMode, geometry: THREE.BufferGeometry, size: number, rise: number, speed: number, spread: number,
        blending: THREE.Blending, lift: number,
    ): void {
        const material = new THREE.ShaderMaterial({
            uniforms: {
                uTime: this.clock.time,
                uSize: { value: size },
                uRise: { value: rise },
                uSpeed: { value: speed },
                uSpread: { value: spread },
                uPx: this.clock.px,
                uMode: { value: mode },
                uGain: { value: 1 },
            },
            vertexShader: FIRE_VERTEX,
            fragmentShader: FIRE_FRAGMENT,
            transparent: true,
            depthWrite: false,
            blending,
        });
        const points = new THREE.Points(geometry, material);
        points.name = `camp-3d-fire-${['flames', 'embers', 'smoke'][mode]}`;
        points.position.y = lift;
        points.frustumCulled = false;
        points.renderOrder = 5;
        this.points.push(points);
    }
}

/** A fire's particles, seeded so each fire flickers out of step, on the fire's own clock (`CampFire.addParticles`). */
export function campFireParticles(seed: number, clock: CampFireClock): CampFireParticles {
    return new CampFireParticleSets(seed, clock);
}
