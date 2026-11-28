import { mulberry32 } from '@singularity/pmd-contracts';
import * as THREE from 'three';

import { CAMP_3D_VFX } from '../../config/camp-3d-vfx.config';
import { stageGradeDefines, stageGradeUniforms } from '../../../../shared/lib/three/stage-grade';
import { CampFlame, FIRE_COLOURS } from './camp-3d-flame';
import type { CampFireClock, CampFireParticles } from './camp-3d-fire-host';
import { CampSmokeColumn } from './camp-3d-smoke';
import type { CampTimeBlend } from './camp-time-of-day';

export { FIRE_COLOURS } from './camp-3d-flame';
export { campPieceFlames } from './camp-3d-piece-flames';
export { campChimneySmoke } from './camp-3d-chimney-smoke';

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
 * - **a thin smoke column** (`CampSmokeColumn`, `camp-3d-smoke.ts`, the
 *   campfire smoke ticket) over the flame: narrow at the fire, widening and
 *   fraying as it rises, leaning with the camp's gust and lit by the time of
 *   day, its foot orange from the fire after dusk. It replaced 16 soft
 *   point puffs at a tenth of an alpha, which barely read, at the same one
 *   draw.
 *
 * The same chunk stands the smoke on the camp house's chimney
 * (`campChimneySmoke`, `camp-3d-chimney-smoke.ts`), the same column of its
 * own `chimney` kind, wherever the house's model has a flue.
 *
 * All of it animates off the fire's one time uniform (`CampFireClock`),
 * and the smoke's wind off the same seconds (`step`). Reduced motion holds
 * the flame in one still shape, and the embers and smoke, which would hang
 * frozen in the air, are not drawn.
 */

// (GLSL notes, kept out of the shipped string:)
// An ember's size on screen is its size over its distance from the lens,
// and that distance is held at `embers.nearest`: an ember drifting right
// past the lens divided by next to nothing, and came out as the largest
// point the GPU draws (a thousand px or so), additive and over the bloom's
// threshold, for the one frame it was there.
const FIRE_VERTEX = /* glsl */ `
attribute float seed;
uniform float uTime, uSize, uRise, uSpeed, uSpread, uPx;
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
    gl_PointSize = uSize * uPx / max(-mv.z, ${CAMP_3D_VFX.fire.embers.nearest.toFixed(2)});
}
`;

const vec = (rgb: readonly number[]) => rgb.map(v => v.toFixed(3)).join(', ');
const EMBER = vec(FIRE_COLOURS.ember);
const EMBER_GAIN = FIRE_COLOURS.emberGain.toFixed(3);

const FIRE_FRAGMENT = /* glsl */ `
uniform float uTime, uGain;
varying float vLife, vSeed;
void main() {
    float d = length(gl_PointCoord - 0.5);
    vec3 c = vec3(${EMBER}) * ${EMBER_GAIN};
    float a = smoothstep(0.5, 0.1, d) * (1.0 - vLife) * step(0.15, fract(vSeed * 13.0 + uTime * 3.0));
    gl_FragColor = vec4(c * uGain, a);
    #include <tonemapping_fragment>
}
`;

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
    readonly embers: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
    readonly smoke: CampSmokeColumn;

    constructor(seed: number, clock: CampFireClock) {
        const config = CAMP_3D_VFX.fire;
        const k = config.scale;
        const { flame, embers, smoke } = config;
        this.flame = new CampFlame({ kind: flame.kind, size: flame.size * k, seed, time: clock.time });
        this.flame.mesh.name = 'camp-3d-fire-flames';
        const material = new THREE.ShaderMaterial({
            uniforms: {
                uTime: clock.time,
                uSize: { value: embers.size * k },
                uRise: { value: embers.rise * k },
                uSpeed: { value: embers.speed },
                uSpread: { value: embers.spread * k },
                uPx: clock.px,
                uGain: { value: 1 },
                ...stageGradeUniforms(),
            },
            // The time of day's grade, as an additive glow takes it: no curve, no lift offset (stage-grade.ts).
            defines: stageGradeDefines({ noCurve: true, additive: true }),
            vertexShader: FIRE_VERTEX,
            fragmentShader: FIRE_FRAGMENT,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        });
        this.embers = new THREE.Points(discPoints(embers.count, embers.radius * k, seed + 1), material);
        this.embers.name = 'camp-3d-fire-embers';
        this.embers.frustumCulled = false;
        this.embers.renderOrder = 5;
        this.smoke = new CampSmokeColumn({ kind: smoke.kind, height: smoke.height * k, seed: seed + 2, time: clock.time });
        this.smoke.mesh.name = 'camp-3d-fire-smoke';
        this.smoke.mesh.position.y = smoke.lift * k;
    }

    get layers(): readonly THREE.Object3D[] {
        return [this.flame.mesh, this.embers, this.smoke.mesh];
    }

    /** The flame while lit; the embers and smoke too, unless motion is held. */
    show(alive: boolean, still: boolean): void {
        this.flame.mesh.visible = alive;
        this.embers.visible = alive && !still;
        this.smoke.mesh.visible = alive && !still;
    }

    setTimeOfDay(blend: CampTimeBlend): void {
        this.smoke.setTimeOfDay(blend);
    }

    step(seconds: number): void {
        this.smoke.step(seconds);
    }

    dispose(): void {
        this.flame.dispose();
        this.embers.geometry.dispose();
        this.embers.material.dispose();
        this.embers.removeFromParent();
        this.smoke.dispose();
    }
}

/** A fire's flame and particles, seeded so each fire licks out of step, on the fire's own clock (`CampFire.addParticles`). */
export function campFireParticles(seed: number, clock: CampFireClock): CampFireParticles {
    return new CampFireParticleSets(seed, clock);
}
