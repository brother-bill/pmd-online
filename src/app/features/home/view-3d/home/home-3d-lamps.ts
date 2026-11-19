import * as THREE from 'three';

import { getFurnitureDef } from '../../../../shared/config/furniture-registry';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import {
    furnitureLightFlicker,
    furniturePointLight,
    pickNearestLights,
    type FurniturePointLight,
} from '../../lib/furniture-light-3d';
import { home3dSoftPatchTexture } from './home-3d-diorama';
import { HOME_3D_WORLD_PER_PX, type Home3dDefLookup, type Home3dPiece } from './home-3d-layout';

/** One piece that gives light, where its light sits (world units), and what light. */
export interface Home3dLampSource {
    /** The piece's instance id: its flicker's seed, and the pick's tie-break. */
    readonly id: string;
    readonly x: number;
    /** The light's height: the piece's base plus its `lift`. */
    readonly y: number;
    readonly z: number;
    readonly light: FurniturePointLight;
}

/**
 * How a room's lamps reach the room: `lights`, the point-light pool (the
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
}

/**
 * A room's furniture light (the home room 3D light ticket): the pieces that
 * give light, lighting what is round them as the hour darkens.
 *
 * - On `lights` a FIXED pool of `HOME_3D.lamps.pool` point lights, in the
 *   scene from construction to dispose. Three.js compiles every lit program
 *   for the number of point lights in the scene, so the count never
 *   changes: a pool light with no lamp, and every one at noon, is at
 *   intensity 0. The lamps nearest the camera's pivot take them.
 * - On `glow` the pool is hidden (one recompile, at the quality switch) and
 *   each of the nearest `glowMax` lamps lays a soft decal on the floor: one
 *   instanced mesh, one draw call, its gradient made here at runtime.
 *
 * A flame flickers (`furnitureLightFlicker`); Reduce Motion holds it steady.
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
    private strength = 0;
    private glowCount = 0;
    private readonly matrix = new THREE.Matrix4();
    private readonly at = new THREE.Vector3();
    private readonly size = new THREE.Vector3();
    private readonly flat = new THREE.Quaternion();
    private readonly colour = new THREE.Color();
    private disposed = false;

    constructor(poolSize: number = HOME_3D.lamps.pool, private readonly glowMax: number = HOME_3D.lamps.glowMax) {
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
        const material = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            alphaMap: this.glowMap,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        });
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

    setMode(mode: Home3dLampMode): void {
        if (this.disposed || mode === this.mode) return;
        this.mode = mode;
        // Hidden, not removed or zeroed: the pool is still the pool when it comes back.
        for (const light of this.pool) light.visible = mode === 'lights';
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
        if (lit) pickNearestLights(this.sources, focus, lights ? this.pool.length : this.glowMax, this.picked);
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
        this.glow.visible = this.glowCount > 0;
        if (!this.glow.visible) return;
        const { glowOfReach, glowAlpha, glowLift } = HOME_3D.lamps;
        for (let i = 0; i < this.glowCount; i++) {
            const lamp = this.picked[i];
            const across = lamp.light.distance * glowOfReach;
            this.matrix.compose(this.at.set(lamp.x, glowLift, lamp.z), this.flat, this.size.set(across, 1, across));
            this.glow.setMatrixAt(i, this.matrix);
            const level = glowAlpha * this.strength * furnitureLightFlicker(lamp.light, lamp.id, nowMs, reducedMotion);
            this.glow.setColorAt(i, this.colour.set(lamp.light.color).multiplyScalar(level));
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
        return { mode: this.mode, strength: this.strength, lights, glows: this.glowCount };
    }

    /** The pool's lights, in pool order: for a spec. */
    poolLights(): readonly THREE.PointLight[] {
        return this.pool;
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
    }
}
