import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import * as THREE from 'three';

import { CAMP_3D } from '../../config/camp-3d.config';
import type { CampBiomeGrass } from '../../config/camp-biome.config';
import { WARES_STALL_BOX, WARES_STALL_MODEL_DY } from '../../config/wares-stall';
import type { PlotFacts } from '../../services/plot-scene-source';
import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { clearOfKeepOut, compose, instanced, show } from './camp-3d-foliage';
import { grassTuft } from './camp-3d-foliage-geometry';
import { grassMaterial, type FoliageUniforms } from './camp-3d-materials';
import { fbm, smoothstep } from './camp-noise';
import type { CampWorld, WorldRect } from './camp-world';

/**
 * The camp's grass (ticket #3303 step 7; denser, owner 2026-11-21): one
 * `InstancedMesh` per tuft variant (`CAMP_3D.grass.variants`: a short
 * lawn, a low broad clump, and tall wisps in patches), the phone tier's
 * biggest saving and so draws of their own.
 *
 * - **Where.** Grass ground only (`grassGround`): never the yard's dirt or
 *   the path (`CampWorld.dirtWeight`), never the pond, and inside the camp
 *   never the tree bank, which is the forest's; and never in a keep-out
 *   (`campCoverKeepOut`: the yard's grid, each way off's trigger, and
 *   Sudowoodo's stall). Thicker in noise patches and round the camp's
 *   edge, as the slice grew it.
 * - **Which.** Scattered once, at full density, from a seed hashed from
 *   the camp (`hashString`, `mulberry32`), never the gameplay RNG: the same
 *   camp grows the same lawn on every device, and building it takes no
 *   number from a stream anything else reads. Each tuft draws its variant,
 *   turn, size, height and color jitter from the same stream, in the
 *   camp's mix, height and tint (`CampBiomeGrass`). A setting
 *   shows the first share of each variant, so a lower density is a thinner
 *   lawn, not a different one.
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
    /** Its `CAMP_3D.grass.variants` index. */
    readonly variant: number;
    /** Turn about its up axis, radians. */
    readonly turn: number;
    readonly scale: number;
    /** Height over width: `scale × stretch` tall. */
    readonly stretch: number;
    /** Its color's hue shift (turns) and lightness factor, over the ground's grass color. */
    readonly hue: number;
    readonly light: number;
}

export interface CampGrassOptions {
    /** What the scatter is seeded from: the camp (its terrain id). */
    readonly seed: string;
    /** Multiplies `CAMP_3D.grass.tufts`: a spec builds a sliver. */
    readonly share?: number;
    /** Ground nothing grows on (`campCoverKeepOut`). */
    readonly keepOut?: readonly WorldRect[];
    /** The camp's lawn: its variants' mix, height and tint (`CampBiomeGrass`); absent, the Forest's. */
    readonly look?: Omit<CampBiomeGrass, 'share'>;
}

/** Does a setting draw the grass? Full does; Light (`foliageDensity` 0.35) does not. */
export function campGrassShown(settings: Pick<GraphicsSettings, 'foliageDensity'>): boolean {
    return settings.foliageDensity >= CAMP_3D.grass.fromDensity;
}

/** Grass ground: off the yard's dirt and the path (`grassOffDirt`), and the rest of it (`grassGroundBesideDirt`). */
export function grassGround(world: CampWorld, x: number, z: number): boolean {
    return grassOffDirt(world, x, z) && grassGroundBesideDirt(world, x, z);
}

/** The costly part of grass ground: off the yard's dirt, the path and the trails (`CampWorld.dirtWeight`). */
export function grassOffDirt(world: Pick<CampWorld, 'dirtWeight'>, x: number, z: number): boolean {
    return world.dirtWeight(x, z) < 0.25;
}

/**
 * The cheap rest of it: out of the pond and every pool, in the camp off its
 * tree bank, and above any drop. Their edges follow the heightmap's own
 * texels (a pool's shore, a speck of bank one texel across), so no grid
 * coarser than a texel can stand in for them.
 */
export function grassGroundBesideDirt(world: Pick<CampWorld, 'pondField' | 'onBank' | 'fallAt'>, x: number, z: number): boolean {
    return world.pondField(x, z) > 1.12 && !world.onBank(x, z) && world.fallAt(x, z) === 0;
}

/** The keep-outs' margin round each box, painting px. */
const KEEP_OUT_PAD_PX = 6;

/**
 * Ground the camp's cover never grows on, world rects: the yard's grid,
 * each way off's trigger (the gate the road leaves by) and Sudowoodo's
 * stall (`WARES_STALL_BOX` off its keeper, who stands `WARES_STALL_MODEL_DY`
 * behind the stand's point), each `KEEP_OUT_PAD_PX` wider all round.
 */
export function campCoverKeepOut(facts: Pick<PlotFacts, 'exits' | 'wares'>, world: Pick<CampWorld, 'yard' | 'field'>): WorldRect[] {
    const k = world.field.worldPerPx;
    const pad = KEEP_OUT_PAD_PX * k;
    const rect = (x: number, y: number, w: number, h: number): WorldRect => ({ x0: x * k - pad, z0: y * k - pad, x1: (x + w) * k + pad, z1: (y + h) * k + pad });
    const out = (facts.exits ?? []).map(exit => rect(exit.trigger.x, exit.trigger.y, exit.trigger.w, exit.trigger.h));
    if (world.yard) out.push({ x0: world.yard.x0 - pad, z0: world.yard.z0 - pad, x1: world.yard.x1 + pad, z1: world.yard.z1 + pad });
    const at = facts.wares;
    if (at) out.push(rect(at.x + WARES_STALL_BOX.dx, at.y - WARES_STALL_MODEL_DY + WARES_STALL_BOX.dy, WARES_STALL_BOX.w, WARES_STALL_BOX.h));
    return out;
}

/**
 * The whole scatter, at full density: up to `max` tufts within
 * `CAMP_3D.grass.reach` of the camp's centre, in the camp's `look`'s mix
 * and height (absent, the variants' own shares and height).
 */
export function scatterCampGrass(
    world: CampWorld, seed: string, max: number, keepOut: readonly WorldRect[] = [], look: Omit<CampBiomeGrass, 'share'> = {},
): GrassTuftPlacement[] {
    const rng = mulberry32(hashString(`camp-3d-grass:${seed}`));
    const { reach, variants, jitter } = CAMP_3D.grass;
    const { centre } = world;
    const lawnShare = look.mix?.[0] ?? variants[0].share;
    const tallShare = look.mix?.[2] ?? variants[2].share;
    const height = look.height ?? 1;
    const out: GrassTuftPlacement[] = [];
    for (let i = 0; i < max * 6 && out.length < max; i++) {
        const a = rng() * Math.PI * 2;
        const rr = Math.sqrt(rng()) * reach;
        const x = centre.x + Math.cos(a) * rr;
        const z = centre.z + Math.sin(a) * rr;
        if (!grassGround(world, x, z) || !clearOfKeepOut(keepOut, x, z)) continue;
        const near = world.campDistance(x, z) < 3 ? 0.3 : 0;
        if (rng() >= 0.35 + 0.65 * smoothstep(-0.4, 0.4, fbm((x - centre.x) * 0.25, (z - centre.z) * 0.25, 2) + near)) continue;
        // The tall wisps gather in patches of their own noise: twice their share in one, none in the open.
        const patch = smoothstep(-0.2, 0.3, fbm((x - centre.x) * 0.14 + 31, (z - centre.z) * 0.14, 2));
        const pick = rng();
        const variant = pick < lawnShare ? 0 : pick < 1 - tallShare * 2 * patch ? 1 : 2;
        const tall = 1 + jitter.height * (rng() - 0.5) + 0.2 * patch;
        out.push({
            x, z, variant, turn: rng() * Math.PI * 2, scale: 0.8 + rng() * 0.6, stretch: (0.8 + rng() * 0.4) * tall * height,
            hue: jitter.hue * (rng() - 0.5), light: 1 + jitter.light * (rng() - 0.5),
        });
    }
    return out;
}

/**
 * What the scene draws as its lawn, either kind: the tufts (`CampGrass`) or
 * the blades (`CampBladeGrass`, a biome row's `grass.blades`).
 */
export interface CampLawn {
    /** `camp-3d-grass`. */
    readonly group: THREE.Group;
    /** Its draws, each kept from the AO pass. */
    readonly meshes: readonly THREE.Mesh[];
    /** Draw at a setting: its share, or none below `CAMP_3D.grass.fromDensity`. */
    applyGraphics(settings: Pick<GraphicsSettings, 'foliageDensity'>): void;
    /** Tufts or blades drawn now. */
    readonly count: number;
    /** Triangles drawn now. */
    readonly triangles: number;
    dispose(): void;
}

/**
 * A lawn whose builder is a chunk of its own (the blades,
 * `camp-3d-blade-grass.ts`, which would not fit the camp chunk's gzip cap,
 * `CAMP_3D.maxGzipBytes`): its group (`camp-3d-grass`) stands from the
 * start, empty. The chunk is asked for at the first setting that draws
 * grass (`campGrassShown`: never at Low or on the software row), and the
 * lawn's draws join the group when it lands, at the last setting asked.
 * Until then, or if the chunk never comes, it draws nothing; `ready`
 * settles when it has landed or failed, at once if nothing asked for it.
 */
export class CampLazyLawn implements CampLawn {
    readonly group = new THREE.Group();
    private lawn: CampLawn | null = null;
    private loading: Promise<void> | null = null;
    private settings: Pick<GraphicsSettings, 'foliageDensity'> | null = null;
    private disposed = false;

    constructor(private readonly load: () => Promise<CampLawn>) {
        this.group.name = 'camp-3d-grass';
    }

    get ready(): Promise<void> {
        return this.loading ?? Promise.resolve();
    }

    get meshes(): readonly THREE.Mesh[] {
        return this.lawn?.meshes ?? [];
    }

    applyGraphics(settings: Pick<GraphicsSettings, 'foliageDensity'>): void {
        this.settings = settings;
        if (this.lawn) this.lawn.applyGraphics(settings);
        else if (!this.loading && !this.disposed && campGrassShown(settings)) this.loading = this.land();
    }

    get count(): number {
        return this.lawn?.count ?? 0;
    }

    get triangles(): number {
        return this.lawn?.triangles ?? 0;
    }

    dispose(): void {
        this.disposed = true;
        this.group.removeFromParent();
        this.lawn?.dispose();
    }

    private land(): Promise<void> {
        return this.load().then(
            lawn => {
                if (this.disposed) {
                    lawn.dispose();
                    return;
                }
                this.lawn = lawn;
                if (this.settings) lawn.applyGraphics(this.settings);
                for (const mesh of lawn.meshes) this.group.add(mesh);
            },
            // No chunk, no lawn: the next setting that draws grass asks again.
            () => {
                this.loading = null;
            },
        );
    }
}

export class CampGrass implements CampLawn {
    /** `camp-3d-grass`: one instanced draw per variant, `camp-3d-grass:<name>`. */
    readonly group = new THREE.Group();
    readonly meshes: THREE.InstancedMesh[];
    private readonly material: THREE.MeshLambertMaterial;
    /** Tufts scattered per variant. */
    private readonly max: number[];

    constructor(world: CampWorld, uniforms: FoliageUniforms, options: CampGrassOptions) {
        // A camp with no grass (the Snow's share 0) scatters none, not one.
        const share = options.share ?? 1;
        const look = options.look ?? {};
        const tufts = scatterCampGrass(world, options.seed, share > 0 ? Math.max(1, Math.round(CAMP_3D.grass.tufts * share)) : 0, options.keepOut, look);
        this.material = grassMaterial(uniforms);
        this.group.name = 'camp-3d-grass';
        const { variants } = CAMP_3D.grass;
        this.max = variants.map(() => 0);
        this.meshes = variants.map((shape, v) => {
            const mesh = instanced(grassTuft(9 + v, shape), this.material, tufts.filter(t => t.variant === v).length, false, true);
            mesh.name = `camp-3d-grass:${shape.name}`;
            this.group.add(mesh);
            return mesh;
        });
        const colour = new THREE.Color();
        const tint = look.tint ? new THREE.Color(look.tint.colour) : null;
        const tintBy = look.tint?.amount ?? 0;
        for (const tuft of tufts) {
            const { x, z, scale, variant } = tuft;
            const i = this.max[variant]++;
            this.meshes[variant].setMatrixAt(i, compose(x, world.heightAt(x, z) - 0.02, z, tuft.turn, scale, scale * tuft.stretch));
            world.grassColour(x, z, colour);
            if (tint) colour.lerp(tint, tintBy);
            this.meshes[variant].setColorAt(i, colour.offsetHSL(tuft.hue, 0, 0).multiplyScalar(1.05 * tuft.light));
        }
    }

    /** Draw at a setting: each variant's share of its tufts, or none on Light. */
    applyGraphics(settings: Pick<GraphicsSettings, 'foliageDensity'>): void {
        const density = campGrassShown(settings) ? settings.foliageDensity : 0;
        this.meshes.forEach((mesh, v) => show(mesh, Math.floor(this.max[v] * density)));
    }

    /** Tufts drawn now, every variant. */
    get count(): number {
        return this.meshes.reduce((sum, mesh) => sum + mesh.count, 0);
    }

    /** Tufts scattered: what the densest setting draws. */
    get scattered(): number {
        return this.max.reduce((sum, n) => sum + n, 0);
    }

    /** Triangles drawn now. */
    get triangles(): number {
        return this.meshes.reduce((sum, mesh) => sum + mesh.count * (mesh.geometry.index!.count / 3), 0);
    }

    dispose(): void {
        this.group.removeFromParent();
        for (const mesh of this.meshes) {
            mesh.geometry.dispose();
            mesh.dispose();
        }
        this.material.dispose();
    }
}
