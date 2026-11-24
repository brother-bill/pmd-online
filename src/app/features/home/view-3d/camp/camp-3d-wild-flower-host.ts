import * as THREE from 'three';

import type { PlotFacts } from '../../services/plot-scene-source';
import { CAMP_3D } from '../../config/camp-3d.config';
import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import type { CampBiomeHedge } from '../../config/camp-biome.config';
import { hedgeSpecimens, type FoliageKeepOut } from './camp-3d-foliage';
import { HEDGE_DEPTH, SHRUB_REACH } from './camp-3d-foliage-geometry';

/**
 * The camp's wild flowers as the scene holds them (`CAMP_3D.wildFlowers`):
 * the flower MODELS a biome row lists, a few single plants. Their scatter,
 * their draws and their fit live in a chunk of their own
 * (`camp-3d-wild-flowers.ts`), asked for the first time a setting shows
 * them, so Low and the software row neither download it nor fetch a model.
 */

/** Does a setting draw the wild flowers? From `CAMP_3D.wildFlowers.fromDensity` of foliage density up. */
export function campWildFlowersShown(settings: Pick<GraphicsSettings, 'foliageDensity'>): boolean {
    return settings.foliageDensity >= CAMP_3D.wildFlowers.fromDensity;
}

/**
 * Where no wild flower stands (operator review, 2026-11-23: bellflowers
 * stood on the plot-sale signs and on the road sign by the walker's
 * arrival): a circle of `CAMP_3D.wildFlowers.stationClear` round every walk-up
 * and arrival point of the map (`PlotFacts.stations`), the road sign, each
 * friend-plot slot's sign and Sudowoodo's stand, and round each way off's
 * trigger that far past its corners; and `hedgeClear` past the reach of
 * a hedge row's whole depth (`cover.hedges`, the Garden's: `HEDGE_DEPTH`
 * off its line, which every plant of `hedgePlants` stands inside) and each
 * specimen shrub's reach in the meadows behind them, so a
 * bed's singles stand beside a hedge or a shrub, never in it. World units; `worldPerPx`
 * the field's.
 */
export function campFlowerKeepOut(
    facts: Pick<PlotFacts, 'stations' | 'sign' | 'lotSigns' | 'wares' | 'exits'>,
    worldPerPx: number,
    hedges: readonly CampBiomeHedge[] = [],
): FoliageKeepOut[] {
    const r = CAMP_3D.wildFlowers.stationClear;
    const points = [...(facts.stations ?? []), ...(facts.sign ? [facts.sign] : []), ...(facts.lotSigns ?? []), ...(facts.wares ? [facts.wares] : [])];
    const out: FoliageKeepOut[] = points.map(point => ({ x: point.x * worldPerPx, z: point.y * worldPerPx, r }));
    for (const { trigger } of facts.exits ?? []) {
        const half = Math.hypot(trigger.w, trigger.h) / 2;
        out.push({ x: (trigger.x + trigger.w / 2) * worldPerPx, z: (trigger.y + trigger.h / 2) * worldPerPx, r: half * worldPerPx + r });
    }
    // Each row's whole depth (`HEDGE_DEPTH`), as circles along its line half that depth apart.
    for (const { points, scale } of hedges) {
        const depth = HEDGE_DEPTH * scale;
        for (let i = 1; i < points.length; i++) {
            const [ax, az] = points[i - 1];
            const [bx, bz] = points[i];
            const n = Math.max(1, Math.ceil((Math.hypot(bx - ax, bz - az) * worldPerPx) / (depth / 2)));
            for (let k = 0; k <= n; k++) {
                out.push({ x: (ax + ((bx - ax) * k) / n) * worldPerPx, z: (az + ((bz - az) * k) / n) * worldPerPx, r: depth * 1.1 + CAMP_3D.wildFlowers.hedgeClear });
            }
        }
    }
    for (const { x, z, s, kind } of hedgeSpecimens(hedges, worldPerPx)) {
        out.push({ x, z, r: SHRUB_REACH[kind] * s + CAMP_3D.wildFlowers.hedgeClear });
    }
    return out;
}

/** What the scene asks of the wild flowers once their chunk has landed (`CampWildFlowers`). */
export interface CampWildFlowerDraws {
    readonly group: THREE.Group;
    /** Every instanced draw: none is a shadow caster, and the AO pass sees none. */
    readonly meshes: readonly THREE.Mesh[];
    /** Settles once every kind's model has landed or failed. */
    readonly ready: Promise<void>;
    /** Plants drawn now. */
    readonly count: number;
    /** Their triangles, off the files that landed. */
    readonly triangles: number;
    applyGraphics(settings: Pick<GraphicsSettings, 'foliageDensity'>): void;
    setKeepOut(circles: readonly FoliageKeepOut[]): void;
    /** The library's models the draws were built from: what stands, for `PmdModelLibrary.releaseUnused`. */
    modelObjects(): readonly THREE.Object3D[];
    dispose(): void;
}

/**
 * The wild flowers before and after their chunk lands: nothing drawn and
 * nothing asked for until a setting shows them, then the chunk's draws,
 * given every setting and keep-out asked of this meanwhile. A chunk that
 * fails to arrive is asked for again by the next setting that shows them.
 */
export class CampLazyWildFlowers {
    readonly group = new THREE.Group();
    private flowers: CampWildFlowerDraws | null = null;
    private loading: Promise<void> | null = null;
    private settings: Pick<GraphicsSettings, 'foliageDensity'> | null = null;
    private keepOut: readonly FoliageKeepOut[] = [];
    private disposed = false;

    constructor(private readonly load: () => Promise<CampWildFlowerDraws>) {
        this.group.name = 'camp-3d-wild-flowers';
    }

    /** Settles once the chunk and every model have landed or failed; at once while none was asked for. */
    get ready(): Promise<void> {
        return this.loading ?? Promise.resolve();
    }

    get meshes(): readonly THREE.Mesh[] {
        return this.flowers?.meshes ?? [];
    }

    get count(): number {
        return this.flowers?.count ?? 0;
    }

    get triangles(): number {
        return this.flowers?.triangles ?? 0;
    }

    modelObjects(): readonly THREE.Object3D[] {
        return this.flowers?.modelObjects() ?? [];
    }

    applyGraphics(settings: Pick<GraphicsSettings, 'foliageDensity'>): void {
        this.settings = settings;
        if (this.flowers) this.flowers.applyGraphics(settings);
        else if (!this.loading && !this.disposed && campWildFlowersShown(settings)) this.loading = this.land();
    }

    /** The ground standing scenery models have taken (`CampScenery.keepOut`): no flower there. */
    setKeepOut(circles: readonly FoliageKeepOut[]): void {
        this.keepOut = circles;
        this.flowers?.setKeepOut(circles);
    }

    dispose(): void {
        this.disposed = true;
        this.group.removeFromParent();
        this.flowers?.dispose();
        this.flowers = null;
    }

    private land(): Promise<void> {
        return this.load().then(
            flowers => {
                if (this.disposed) {
                    flowers.dispose();
                    return undefined;
                }
                this.flowers = flowers;
                flowers.setKeepOut(this.keepOut);
                if (this.settings) flowers.applyGraphics(this.settings);
                this.group.add(flowers.group);
                return flowers.ready;
            },
            // No chunk, no flowers: the next setting that shows them asks again.
            () => {
                this.loading = null;
            },
        );
    }
}
