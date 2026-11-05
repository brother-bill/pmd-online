import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import * as THREE from 'three';

import { CAMP_3D } from '../../shared/config/camp-3d.config';
import type { GraphicsSettings } from '../../shared/lib/graphics/graphics-settings';
import { compose, instanced, show } from './camp-3d-foliage';
import { grassTuft } from './camp-3d-foliage-geometry';
import { grassMaterial, type FoliageUniforms } from './camp-3d-materials';
import { fbm, smoothstep } from './camp-noise';
import type { CampWorld } from './camp-world';

/**
 * The camp's grass (ticket #3303 step 7): ONE `InstancedMesh` of 12-blade
 * tufts, the phone tier's biggest saving and so a draw of its own.
 *
 * - **Where.** Grass ground only (`grassGround`): never the yard's dirt or
 *   the path (`CampWorld.dirtWeight`), never the pond, and inside the camp
 *   never the tree bank, which is the forest's. Thicker in noise patches
 *   and round the camp's edge, as the slice grew it.
 * - **Which.** Scattered once, at full density, from a seed hashed from
 *   the camp (`hashString`, `mulberry32`), never the gameplay RNG: the same
 *   camp grows the same lawn on every device, and building it takes no
 *   number from a stream anything else reads. A setting shows the first
 *   share of it, so a lower density is a thinner lawn, not a different one.
 * - **When.** `campGrassShown`: from `CAMP_3D.grass.fromDensity` of cover
 *   up (Full, and Medium and Ultra). Light draws none.
 *
 * It casts no shadow (a blade would speckle the shadow map), takes the
 * sun's, and is hidden from the AO pass like every other card.
 */

/** One tuft, where the scatter put it. */
export interface GrassTuftPlacement {
    readonly x: number;
    readonly z: number;
    /** Turn about its up axis, radians. */
    readonly turn: number;
    readonly scale: number;
    /** Height over width: `scale × stretch` tall. */
    readonly stretch: number;
}

export interface CampGrassOptions {
    /** What the scatter is seeded from: the camp (its terrain id). */
    readonly seed: string;
    /** Multiplies `CAMP_3D.grass.tufts`: a spec builds a sliver. */
    readonly share?: number;
}

/** Does a setting draw the grass? Full does; Light (`foliageDensity` 0.35) does not. */
export function campGrassShown(settings: Pick<GraphicsSettings, 'foliageDensity'>): boolean {
    return settings.foliageDensity >= CAMP_3D.grass.fromDensity;
}

/** Grass ground: off the yard's dirt and the path, out of the pond, in the camp off its tree bank, and above any drop. */
export function grassGround(world: CampWorld, x: number, z: number): boolean {
    return world.dirtWeight(x, z) < 0.25 && world.pondField(x, z) > 1.12 && !world.onBank(x, z) && world.fallAt(x, z) === 0;
}

/** The whole scatter, at full density: up to `max` tufts within `CAMP_3D.grass.reach` of the camp's centre. */
export function scatterCampGrass(world: CampWorld, seed: string, max: number): GrassTuftPlacement[] {
    const rng = mulberry32(hashString(`camp-3d-grass:${seed}`));
    const { reach } = CAMP_3D.grass;
    const { centre } = world;
    const out: GrassTuftPlacement[] = [];
    for (let i = 0; i < max * 6 && out.length < max; i++) {
        const a = rng() * Math.PI * 2;
        const rr = Math.sqrt(rng()) * reach;
        const x = centre.x + Math.cos(a) * rr;
        const z = centre.z + Math.sin(a) * rr;
        if (!grassGround(world, x, z)) continue;
        const near = world.campDistance(x, z) < 3 ? 0.3 : 0;
        if (rng() >= 0.35 + 0.65 * smoothstep(-0.4, 0.4, fbm((x - centre.x) * 0.25, (z - centre.z) * 0.25, 2) + near)) continue;
        out.push({ x, z, turn: rng() * Math.PI * 2, scale: 0.8 + rng() * 0.7, stretch: 0.8 + rng() * 0.5 });
    }
    return out;
}

export class CampGrass {
    readonly mesh: THREE.InstancedMesh;
    private readonly material: THREE.MeshLambertMaterial;
    private readonly max: number;

    constructor(world: CampWorld, uniforms: FoliageUniforms, options: CampGrassOptions) {
        // A camp with no grass (the Snow's share 0) scatters none, not one.
        const share = options.share ?? 1;
        const tufts = scatterCampGrass(world, options.seed, share > 0 ? Math.max(1, Math.round(CAMP_3D.grass.tufts * share)) : 0);
        this.material = grassMaterial(uniforms);
        this.mesh = instanced(grassTuft(9), this.material, tufts.length, false, true);
        this.mesh.name = 'camp-3d-grass';
        const colour = new THREE.Color();
        tufts.forEach((tuft, i) => {
            const { x, z, scale } = tuft;
            this.mesh.setMatrixAt(i, compose(x, world.heightAt(x, z) - 0.02, z, tuft.turn, scale, scale * tuft.stretch));
            this.mesh.setColorAt(i, world.grassColour(x, z, colour).multiplyScalar(1.05));
        });
        this.max = tufts.length;
    }

    /** Draw at a setting: its share of the tufts, or none on Light. */
    applyGraphics(settings: Pick<GraphicsSettings, 'foliageDensity'>): void {
        show(this.mesh, campGrassShown(settings) ? Math.floor(this.max * settings.foliageDensity) : 0);
    }

    /** Tufts drawn now. */
    get count(): number {
        return this.mesh.count;
    }

    /** Tufts scattered: what the densest setting draws. */
    get scattered(): number {
        return this.max;
    }

    dispose(): void {
        this.mesh.removeFromParent();
        this.mesh.geometry.dispose();
        this.mesh.dispose();
        this.material.dispose();
    }
}
