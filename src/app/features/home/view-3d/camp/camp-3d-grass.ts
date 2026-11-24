import * as THREE from 'three';

import { CAMP_3D } from '../../config/camp-3d.config';
import { WARES_STALL_BOX, WARES_STALL_MODEL_DY } from '../../config/wares-stall';
import type { PlotFacts } from '../../services/plot-scene-source';
import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import type { CampWorld, WorldRect } from './camp-world';

/**
 * What the camp's lawn shares, whatever grows it: where grass may grow and
 * when a setting draws it. The lawn itself is the blades
 * (`camp-3d-blade-grass.ts`, `CampBladeGrass`, owner 2026-11-23), a chunk
 * of their own behind `CampLazyLawn`; every camp with grass grows them, and
 * the Snow grows none. The tufts that were the lawn before (#3303 step 7)
 * went on 2026-11-23, unreachable on every camp and preset; the lake's near
 * bank still grows tufts of its own (`lakeside-grass.ts`, on
 * `CAMP_3D.grass.variants`).
 *
 * - **Where.** Grass ground only (`grassGround`): never the yard's dirt or
 *   the path (`CampWorld.dirtWeight`), never the pond or a pool, inside the
 *   camp never the tree bank, which is the forest's, never past a drop; and
 *   never in a keep-out (`campCoverKeepOut`: the yard's grid, each way off's
 *   trigger, and Sudowoodo's stall).
 * - **When.** `campGrassShown`: from `CAMP_3D.grass.fromDensity` of cover
 *   up (Full, and Medium and Ultra). Light draws none.
 */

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

/** What the scene draws as its lawn: the blades (`CampBladeGrass`), through `CampLazyLawn`. */
export interface CampLawn {
    /** `camp-3d-grass`. */
    readonly group: THREE.Group;
    /** Its draws, each kept from the AO pass. */
    readonly meshes: readonly THREE.Mesh[];
    /** Draw at a setting: its share, or none below `CAMP_3D.grass.fromDensity`. */
    applyGraphics(settings: Pick<GraphicsSettings, 'foliageDensity'>): void;
    /** Blades drawn now. */
    readonly count: number;
    /** Triangles drawn now. */
    readonly triangles: number;
    /**
     * What the scene counts of it beside its blades, spread into
     * `Camp3dCounts`: the ground cover's plants drawn now (`CampCoveredLawn`),
     * where the lawn grows any; never in `count`.
     */
    readonly cover?: { readonly groundCover: number };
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
 * A camp with no grass (the Snow) has no loader: its group stays empty and
 * nothing is ever asked for.
 */
export class CampLazyLawn implements CampLawn {
    readonly group = new THREE.Group();
    /** The lawn once its chunk has landed, or null. */
    lawn: CampLawn | null = null;
    private loading: Promise<void> | null = null;
    /** The last setting asked: set before any load starts, so a lawn that lands has one. */
    private settings?: Pick<GraphicsSettings, 'foliageDensity'>;
    private disposed = false;

    constructor(private readonly load: (() => Promise<CampLawn>) | null) {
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
        else if (this.load && !this.loading && !this.disposed && campGrassShown(settings)) {
            this.loading = this.load().then(
                lawn => {
                    if (this.disposed) {
                        lawn.dispose();
                        return;
                    }
                    this.lawn = lawn;
                    lawn.applyGraphics(this.settings!);
                    for (const mesh of lawn.meshes) this.group.add(mesh);
                },
                // No chunk, no lawn: the next setting that draws grass asks again.
                () => {
                    this.loading = null;
                },
            );
        }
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
}
