import { mulberry32 } from '@singularity/pmd-contracts';
import * as THREE from 'three';

import { CAMP_3D_VFX } from '../../config/camp-3d-vfx.config';
import { CampFlame, FIRE_COLOURS } from './camp-3d-flame';
import type { CampFireClock, CampFireParticles } from './camp-3d-fire-host';

export { FIRE_COLOURS } from './camp-3d-flame';

/**
 * The camp's 3D effects chunk: asked for by `Camp3dScene.loadVfx` the first
 * time a setting lights a standing fire (Medium and up), never on Low or the
 * software row, and kept out of the camp chunk (`camp-3d-chunk.spec.ts`).
 * The fire's light, glow and flicker stay in the camp chunk
 * (`camp-3d-fire-host.ts`), so its light is in the scene's light count from
 * the first frame; this is what joins a standing fire when it lands.
 *
 * A fire's layers (`campFireParticles`), one draw each, every number in
 * `CAMP_3D_VFX`:
 *
 * - **the flame** (`CampFlame`, `camp-3d-flame.ts`, the campfire flame
 *   ticket): a few lens-facing tongues drawn by a noise shader, a warm root,
 *   an orange body and dark tips. It replaced 46 alpha-blended point sprites
 *   the owner turned down as a blob, at the same one draw.
 * - **embers** that climb higher, the only additive layer: tiny points that
 *   never stack (owner 2026-11-04: at Medium an added fire read as a
 *   white-hot blob under bloom).
 * - **a few soft smoke puffs**.
 *
 * All of it animates off the fire's one time uniform (`CampFireClock`).
 * Reduced motion holds the flame in one still shape, and the embers and
 * smoke, which would hang frozen in the air, are not drawn.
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
    p.x += sin(a) * uSpread * life;
    p.z += cos(a * 1.3) * uSpread * life;
    p.y += life * uRise;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float size = uMode == 2 ? (0.5 + life * 1.6) : 1.0;
    gl_PointSize = uSize * size * uPx / -mv.z;
}
`;

const vec = (rgb: readonly number[]) => rgb.map(v => v.toFixed(3)).join(', ');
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
    if (uMode == 1) {
        c = vec3(${EMBER}) * ${EMBER_GAIN};
        a = smoothstep(0.5, 0.1, d) * (1.0 - vLife) * step(0.15, fract(vSeed * 13.0 + uTime * 3.0));
    } else {
        c = vec3(0.66, 0.66, 0.7);
        a = soft * 0.1 * smoothstep(0.0, 0.15, vLife) * (1.0 - vLife);
    }
    gl_FragColor = vec4(c * uGain, a);
}
`;

/** The point layers: the embers (1) and the smoke (2). */
type FireMode = 1 | 2;

/** A seeded spread of points on a disc: the same fire every visit, never the gameplay RNG. */
function discPoints(count: number, radius: number, seed: number): THREE.BufferGeometry {
    const next = mulberry32(seed);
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

/** A fire's flame, embers and smoke, on the fire's clock: one draw each. */
class CampFireParticleSets implements CampFireParticles {
    readonly flame: CampFlame;
    private readonly points: THREE.Points[] = [];

    constructor(seed: number, private readonly clock: CampFireClock) {
        const config = CAMP_3D_VFX.fire;
        const k = config.scale;
        const { flame, embers, smoke } = config;
        this.flame = new CampFlame({ kind: flame.kind, size: flame.size * k, seed, time: clock.time });
        this.flame.mesh.name = 'camp-3d-fire-flames';
        this.addPoints(1, discPoints(embers.count, embers.radius * k, seed + 1), embers.size * k, embers.rise * k, embers.speed, embers.spread * k, THREE.AdditiveBlending, 0);
        this.addPoints(2, discPoints(smoke.count, smoke.radius * k, seed + 2), smoke.size * k, smoke.rise * k, smoke.speed, smoke.spread * k, THREE.NormalBlending, smoke.lift * k);
    }

    get layers(): readonly THREE.Object3D[] {
        return [this.flame.mesh, ...this.points];
    }

    /** The flame while lit; the embers and smoke too, unless motion is held. */
    show(alive: boolean, still: boolean): void {
        this.flame.mesh.visible = alive;
        for (const points of this.points) points.visible = alive && !still;
    }

    dispose(): void {
        this.flame.dispose();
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
        points.name = `camp-3d-fire-${mode === 1 ? 'embers' : 'smoke'}`;
        points.position.y = lift;
        points.frustumCulled = false;
        points.renderOrder = 5;
        this.points.push(points);
    }
}

/** A fire's flame and particles, seeded so each fire licks out of step, on the fire's own clock (`CampFire.addParticles`). */
export function campFireParticles(seed: number, clock: CampFireClock): CampFireParticles {
    return new CampFireParticleSets(seed, clock);
}
