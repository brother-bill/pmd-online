import * as THREE from 'three';

import { getFurnitureDef } from '../../../../shared/config/furniture-registry';
import {
    furnitureLightFalloff,
    furnitureLightFlicker,
    furniturePointLight,
    pickNearestLights,
    type FurniturePointLight,
} from '../../lib/furniture-light-3d';
import { HOME_3D_WORLD_PER_PX, type Home3dDefLookup, type Home3dPiece } from './home-3d-layout';
import { gradeMaterial } from '../../../../shared/lib/three/stage-grade';

/** The soft patch's coverage at (`u`, `v`), each -1..1 across the patch: 1 at its middle, 0 at and past the rim. */
export function home3dSoftPatchFalloff(u: number, v: number): number {
    return Math.pow(1 - Math.min(1, Math.hypot(u, v)), 1.6);
}

/**
 * A soft round patch: white in the middle, clear at the rim. The lamps' glow
 * decal (`Home3dLamps`), as its `alphaMap`.
 *
 * The falloff is baked into the COLOR channels, not only alpha: three.js
 * reads an alpha map's green channel (`alphamap_fragment`), as
 * `contactShadowTexture` already does. Written into alpha alone, green was
 * 255 everywhere and every patch drew as a hard square (operator screenshots
 * 2026-11-19: the Forest campfire's glow on the software preset, a
 * straight-edged gold quad over the yard).
 */
export function home3dSoftPatchTexture(): THREE.DataTexture {
    const size = 32;
    const data = new Uint8Array(size * size * 4);
    // The rim on the edge texels' centers, so every edge texel is clear and
    // the sampler's clamp to the edge draws nothing past the patch.
    const across = (texel: number) => ((texel + 0.5) / size * 2 - 1) * (size / (size - 1));
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const value = Math.round(255 * home3dSoftPatchFalloff(across(x), across(y)));
            const i = (y * size + x) * 4;
            data[i] = data[i + 1] = data[i + 2] = value;
            data[i + 3] = value;
        }
    }
    const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
}

/** One piece that gives light, where its light sits (world units), and what light. */
export interface Home3dLampSource {
    /** The piece's instance id: its flicker's seed, and the pick's tie-break. */
    readonly id: string;
    readonly x: number;
    /** The light's height: the piece's base plus its `lift`. */
    readonly y: number;
    readonly z: number;
    readonly light: FurniturePointLight;
    /** The ground under the piece, where its glow decal lies: absent, the room's floor (0). */
    readonly ground?: number;
}

/** How a lamp's glow decal lies: `glowOfReach` of its light's reach across, at `glowAlpha`, `glowLift` over its ground. */
export interface Home3dLampGlow {
    readonly glowOfReach: number;
    readonly glowAlpha: number;
    readonly glowLift: number;
}

/**
 * How the lamps reach what is round them: `lights`, the point-light pool (the
 * `full` quality), or `glow`, one decal on the floor under each lamp (the
 * `light` quality and the phone model tier), with no point light at all.
 */
export type Home3dLampMode = 'lights' | 'glow';

/** A wall piece's light stands this far into the room off its face, so it lights the room and not the wall's inside. */
const WALL_LAMP_OFFSET = 0.08;

/**
 * The room's pieces that give light (`FurnitureDef.emissive`), each where
 * its light sits: up its drawn height by the row's `lift`, as the 2D pool
 * is. Nothing else is read: a piece without `emissive` gives no light.
 */
export function home3dLampSources(pieces: readonly Home3dPiece[], defs: Home3dDefLookup = getFurnitureDef): Home3dLampSource[] {
    const out: Home3dLampSource[] = [];
    for (const piece of pieces) {
        const emissive = defs(piece.furnitureId)?.emissive;
        if (!emissive) continue;
        const height = piece.kind === 'box' ? piece.height : piece.kind === 'floor' ? 0 : piece.h;
        const base = piece.kind === 'wall' ? piece.y - piece.h / 2 : piece.y;
        const light = furniturePointLight(emissive, HOME_3D_WORLD_PER_PX, height);
        const z = piece.kind === 'wall' ? piece.z + WALL_LAMP_OFFSET : piece.z;
        out.push({ id: piece.instanceId, x: piece.x, y: base + light.lift, z, light });
    }
    return out;
}

/** What the lamps are doing now: for a spec and the probe. */
export interface Home3dLampState {
    readonly mode: Home3dLampMode;
    /** The hour's strength, 0 (noon) to 1. */
    readonly strength: number;
    /** The pool's lights handed to a lamp this frame, by lamp id, at their intensity now. */
    readonly lights: readonly { readonly id: string; readonly intensity: number }[];
    /** The glow decals drawn this frame (one draw call for all of them). */
    readonly glows: number;
    /** The pool's lights in the scene's light count now (`setActive`): what every lit program is compiled for. */
    readonly pool: number;
}

/**
 * A view's furniture light (the camp's, `Camp3dLights`): the pieces that
 * give light, lighting what is round them as the hour darkens.
 *
 * - On `lights` a FIXED pool of point lights, in the
 *   scene from construction to dispose. Three.js compiles every lit program
 *   for the number of point lights in the scene, so the count never
 *   changes: a pool light with no lamp, and every one at noon, is at
 *   intensity 0. The lamps nearest the camera's pivot take them.
 * - On `glow` the pool is hidden (one recompile, at the quality switch) and
 *   each of the nearest `glowMax` lamps lays a soft decal on the ground: one
 *   instanced mesh, one draw call, its gradient made here at runtime.
 *
 * A flame flickers (`furnitureLightFlicker`); Reduce Motion holds it steady.
 *
 * The camp (`camp-3d-lights.ts`) holds a pool as large as its largest
 * tier's and `setActive`s the tier's share: the rest are hidden, so they
 * are out of the light count, which moves only when the setting does. Its
 * glow lies on each piece's own ground (`Home3dLampSource.ground`), and an
 * actor beside a glowing piece takes its colour (`glowTintAt`).
 */
export class Home3dLamps {
    readonly group = new THREE.Group();
    private readonly pool: THREE.PointLight[] = [];
    private readonly glow: THREE.InstancedMesh;
    private readonly glowMap: THREE.DataTexture;
    private sources: readonly Home3dLampSource[] = [];
    /** This frame's pick, nearest the pivot first (scratch). */
    private readonly picked: Home3dLampSource[] = [];
    private mode: Home3dLampMode = 'lights';
    /** The pool's lights in use on `lights` (`setActive`); the rest are hidden. */
    private active: number;
    private strength = 0;
    private glowCount = 0;
    /** Each glow's level this frame (strength × flicker), in `picked` order: what `glowTintAt` reads. */
    private readonly glowLevels: number[] = [];
    private readonly matrix = new THREE.Matrix4();
    private readonly at = new THREE.Vector3();
    private readonly size = new THREE.Vector3();
    private readonly flat = new THREE.Quaternion();
    private readonly colour = new THREE.Color();
    private disposed = false;

    constructor(
        poolSize: number,
        private readonly glowMax: number,
        private readonly glowLook: Home3dLampGlow,
    ) {
        this.active = poolSize;
        this.group.name = 'home-3d-lamps';
        for (let i = 0; i < poolSize; i++) {
            const light = new THREE.PointLight(0xffffff, 0);
            light.name = `home-3d-lamp-light:${i}`;
            this.pool.push(light);
            this.group.add(light);
        }
        this.glowMap = home3dSoftPatchTexture();
        const geometry = new THREE.PlaneGeometry(1, 1);
        geometry.rotateX(-Math.PI / 2);
        // Additive, so it takes the time of day's grade without the lift's
        // offset (`stage-grade.ts`).
        const material = gradeMaterial(new THREE.MeshBasicMaterial({
            color: 0xffffff,
            alphaMap: this.glowMap,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        }), { additive: true });
        this.glow = new THREE.InstancedMesh(geometry, material, Math.max(1, glowMax));
        this.glow.name = 'home-3d-lamp-glow';
        // Its instances move with the room; a bounding sphere from the first frame's would cull the rest.
        this.glow.frustumCulled = false;
        this.glow.renderOrder = 2;
        for (let i = 0; i < this.glow.instanceMatrix.count; i++) this.glow.setColorAt(i, this.colour.set(0x000000));
        this.glow.count = 0;
        this.glow.visible = false;
        this.group.add(this.glow);
    }

    /** The room's lamps (`home3dLampSources`), again after the room changes. */
    setSources(sources: readonly Home3dLampSource[]): void {
        this.sources = sources;
    }

    /** `lights` or `glow`; true when the scene's light count changed (every lit program recompiles once). */
    setMode(mode: Home3dLampMode): boolean {
        if (this.disposed || mode === this.mode) return false;
        const before = this.lightsShown();
        this.mode = mode;
        this.showPool();
        return this.lightsShown() !== before;
    }

    /**
     * How many of the pool's lights a `lights` frame may hand out, 0 to the
     * pool's size; the rest are hidden, out of the scene's light count. A
     * setting's, never a frame's: true when the light count changed.
     */
    setActive(count: number): boolean {
        if (this.disposed) return false;
        const next = Math.max(0, Math.min(this.pool.length, Math.floor(Number.isFinite(count) ? count : 0)));
        if (next === this.active) return false;
        const before = this.lightsShown();
        this.active = next;
        this.showPool();
        return this.lightsShown() !== before;
    }

    /** The glow's one mesh: not a surface, so an AO pass must not see it. */
    get glowMesh(): THREE.InstancedMesh {
        return this.glow;
    }

    /**
     * The tint an actor standing at (`x`, `z`) takes from the glows this
     * frame, into `out`: white, plus each glowing lamp's colour by its
     * level, `gain` and how near it stands (`furnitureLightFalloff` over the
     * light's reach), each channel at most `1 + gain`. White on `lights`,
     * where the pool's lights light the actor themselves, and by day.
     */
    glowTintAt(x: number, z: number, gain: number, out: THREE.Color): THREE.Color {
        out.setRGB(1, 1, 1);
        if (this.mode !== 'glow' || this.glowCount === 0 || !(gain > 0)) return out;
        let r = 0;
        let g = 0;
        let b = 0;
        for (let i = 0; i < this.glowCount; i++) {
            const lamp = this.picked[i];
            const near = furnitureLightFalloff(Math.hypot(lamp.x - x, lamp.z - z), lamp.light.distance);
            if (near <= 0) continue;
            const level = this.glowLevels[i] * near;
            this.colour.set(lamp.light.color);
            r += this.colour.r * level;
            g += this.colour.g * level;
            b += this.colour.b * level;
        }
        return out.setRGB(1 + gain * Math.min(1, r), 1 + gain * Math.min(1, g), 1 + gain * Math.min(1, b));
    }

    /** How dark it is for the lamps, 0 (none of their light) to 1. */
    setStrength(strength: number): void {
        this.strength = Number.isFinite(strength) ? Math.min(1, Math.max(0, strength)) : 0;
    }

    /** This frame's lights: pick the lamps nearest `focus`, then set the pool or the glow. */
    step(nowMs: number, reducedMotion: boolean, focus: { readonly x: number; readonly z: number }): void {
        if (this.disposed) return;
        const lights = this.mode === 'lights';
        const lit = this.strength > 0 && this.sources.length > 0;
        if (lit) pickNearestLights(this.sources, focus, lights ? this.active : this.glowMax, this.picked);
        else this.picked.length = 0;
        for (let i = 0; i < this.pool.length; i++) {
            const light = this.pool[i];
            const lamp = lights ? this.picked[i] : undefined;
            if (!lamp) {
                light.intensity = 0;
                continue;
            }
            const { x, y, z, light: def } = lamp;
            light.position.set(x, y, z);
            light.color.set(def.color);
            light.distance = def.distance;
            light.decay = def.decay;
            light.intensity = def.intensity * this.strength * furnitureLightFlicker(def, lamp.id, nowMs, reducedMotion);
        }
        this.glowCount = lights ? 0 : this.picked.length;
        this.glowLevels.length = this.glowCount;
        this.glow.visible = this.glowCount > 0;
        if (!this.glow.visible) return;
        const { glowOfReach, glowAlpha, glowLift } = this.glowLook;
        for (let i = 0; i < this.glowCount; i++) {
            const lamp = this.picked[i];
            const across = lamp.light.distance * glowOfReach;
            this.matrix.compose(this.at.set(lamp.x, (lamp.ground ?? 0) + glowLift, lamp.z), this.flat, this.size.set(across, 1, across));
            this.glow.setMatrixAt(i, this.matrix);
            const level = this.strength * furnitureLightFlicker(lamp.light, lamp.id, nowMs, reducedMotion);
            this.glowLevels[i] = level;
            this.glow.setColorAt(i, this.colour.set(lamp.light.color).multiplyScalar(glowAlpha * level));
        }
        this.glow.count = this.glowCount;
        this.glow.instanceMatrix.needsUpdate = true;
        if (this.glow.instanceColor) this.glow.instanceColor.needsUpdate = true;
    }

    state(): Home3dLampState {
        const lights: { id: string; intensity: number }[] = [];
        if (this.mode === 'lights') {
            this.pool.forEach((light, i) => {
                const lamp = this.picked[i];
                if (lamp && light.intensity > 0) lights.push({ id: lamp.id, intensity: light.intensity });
            });
        }
        return { mode: this.mode, strength: this.strength, lights, glows: this.glowCount, pool: this.lightsShown() };
    }

    /** The pool's lights, in pool order: for a spec. */
    poolLights(): readonly THREE.PointLight[] {
        return this.pool;
    }

    /** On `lights` the first `active` of the pool show; on `glow` none. Hidden, not removed or zeroed: the pool is still the pool when it comes back. */
    private showPool(): void {
        this.pool.forEach((light, i) => {
            light.visible = this.mode === 'lights' && i < this.active;
        });
    }

    /** The pool's lights in the scene's light count now. */
    private lightsShown(): number {
        return this.mode === 'lights' ? this.active : 0;
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.group.removeFromParent();
        this.glow.geometry.dispose();
        (this.glow.material as THREE.Material).dispose();
        this.glow.dispose();
        this.glowMap.dispose();
        for (const light of this.pool) light.dispose();
        this.sources = [];
        this.picked.length = 0;
        this.glowLevels.length = 0;
    }
}
