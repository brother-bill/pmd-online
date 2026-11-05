import * as THREE from 'three';

import { CAMP_3D } from '../../shared/config/camp-3d.config';
import { SCENERY_FOOTPRINT, type CampSceneryPiece, type SceneryBox, type SceneryRank } from '../../shared/config/camp-scenery.config';
import { MODEL_REGISTRY, sceneryModelId, type ModelId, type SceneryKind } from '../../shared/config/model-registry';
import type { GraphicsSettings } from '../../shared/lib/graphics/graphics-settings';
import { MODEL_FILE } from '../../shared/lib/three/pmd-model-library';
import type { FoliageBound } from './camp-3d-camera-clear';
import type { FoliageKeepOut, FoliageStandIn } from './camp-3d-foliage';
import type { Camp3dModelSource } from './camp-3d-props';
import type { CampWorld } from './camp-world';

/**
 * The camp's authored landscaping in 3D (#3519): each piece of
 * `CAMP_SCENERY` stood on its `scenery_<kind>` model slot.
 *
 * - **A placeholder slot draws nothing and asks for nothing.** The piece's
 *   placeholder is an empty object, so until the operator ships a slot the
 *   camp is exactly what it was, draw for draw. A piece is asked for only
 *   once a setting shows it (`applyGraphics`), so a row that hides it never
 *   fetches its file.
 * - **A model that stands takes its ground from the forest**
 *   (`keepOut`, `CampFoliage.setKeepOut`): the procedural trees, bushes,
 *   rocks, ferns and flowers under its footprint go, so the two never
 *   stand in each other, and the camera's arm keeps clear of it (`bounds`).
 * - **Shown by preset** (`sceneryShown`): the hero pieces and the dressing
 *   from Low up, the detail where the grass grows (Medium up), and none on
 *   the software row: 13 heroes took SwiftShader from 17.4 to 8.5 fps
 *   (doc 67 §5.1). A hidden piece gives its ground back.
 * - It stands on the ground under its base, at the lowest point there, sunk
 *   a little (`CAMP_3D.scenery.sink`), so a slope never shows daylight
 *   under it. Not solid: a piece stands where the 2D walker never is
 *   (`camp-3d-scenery.spec.ts`).
 */

/** One authored piece, worked out on the camp's ground: THREE-free, for the spec. */
export interface SceneryPlacement {
    readonly id: string;
    readonly kind: SceneryKind;
    readonly slot: ModelId;
    readonly rank: SceneryRank;
    /** The model's centre on the ground, world units; `y` the height it stands at. */
    readonly x: number;
    readonly y: number;
    readonly z: number;
    /** Radians about up. */
    readonly yaw: number;
    /** The piece's own multiplier on the slot's size. */
    readonly scale: number;
    /** Half the footprint's width (along its own x) and depth, world units. */
    readonly hx: number;
    readonly hz: number;
    /** Its height, world units. */
    readonly height: number;
    /** The 2D map's collider it stands on, painting px (a painted solid prop); absent, off the walk. */
    readonly solid?: SceneryBox;
    /** A ground decal the walker crosses: its walked face's height over the ground, world units. */
    readonly walkOver?: number;
}


/** Points over a placement's footprint at `share` of its half-extents, turned by its yaw: the centre, the rim and between. */
export function footprintPoints(p: Pick<SceneryPlacement, 'x' | 'z' | 'yaw' | 'hx' | 'hz'>, share = 1, rings = 2): { x: number; z: number }[] {
    const points = [{ x: p.x, z: p.z }];
    const cos = Math.cos(p.yaw);
    const sin = Math.sin(p.yaw);
    for (let ring = 1; ring <= rings; ring++) {
        const k = (share * ring) / rings;
        for (let i = 0; i < 16; i++) {
            const a = (i / 16) * Math.PI * 2;
            // A rectangle's rim, walked by angle (the square's edge, not a circle's).
            const u = Math.cos(a);
            const v = Math.sin(a);
            const m = Math.max(Math.abs(u), Math.abs(v));
            const lx = (u / m) * p.hx * k;
            const lz = (v / m) * p.hz * k;
            // three.js turns +x toward -z for a positive yaw about up.
            points.push({ x: p.x + lx * cos + lz * sin, z: p.z - lx * sin + lz * cos });
        }
    }
    return points;
}

/** A terrain's authored pieces on its ground. */
export function campSceneryPlacements(pieces: readonly CampSceneryPiece[], world: CampWorld): SceneryPlacement[] {
    return pieces.map(piece => {
        const slot = sceneryModelId(piece.kind);
        const row = MODEL_REGISTRY[slot];
        const foot = SCENERY_FOOTPRINT[piece.kind];
        const scale = piece.scale ?? 1;
        const size = row.scale * scale;
        // The camp's own mapping; the height is the world's, which carries on past the painting.
        const at = world.field.toWorld(piece.x, piece.y);
        const placed = {
            id: piece.id,
            kind: piece.kind,
            slot,
            rank: piece.rank,
            x: at.x,
            z: at.z,
            yaw: (piece.yaw * Math.PI) / 180,
            scale,
            hx: foot.hx * size,
            hz: foot.hz * size,
            // A unit-cube file stands its base `yOffset` under its centre: twice it is its height.
            height: 2 * row.yOffset * scale,
        };
        // A walk-over piece lies on the ground the walker stands on (uncut by a river); any other on the drawn ground.
        const groundAt = foot.walkOver ? world.walkHeightAt : world.heightAt;
        const under = footprintPoints(placed, foot.base).map(point => groundAt(point.x, point.z));
        const { sink, decalLift } = CAMP_3D.scenery;
        const extra = piece.solid ? { solid: piece.solid } : {};
        if (foot.walkOver) {
            // A decal: its walked face on the highest ground under it, a hair over, so the walker's feet stand on it.
            const face = Math.max(...under) + decalLift;
            return { ...placed, ...extra, y: face - placed.height * foot.walkOver.surface, walkOver: decalLift };
        }
        const ground = Math.min(...under);
        return { ...placed, ...extra, y: ground - Math.min(sink.max, placed.height * sink.share) };
    });
}

/**
 * Rocks for the forest to stand on each solid piece's box (`CampFoliage`'s
 * stand-ins) while its model is a placeholder: as wide as the box's narrow
 * side, one centred on a squat box (a snow lump) and a row of them along a
 * long one (a fence), so no length of a box is an invisible wall. World units.
 */
export function sceneryStandIns(placements: readonly SceneryPlacement[], worldPerPx: number): FoliageStandIn[] {
    return placements.flatMap(p => {
        if (!p.solid) return [];
        const { x, y, w, h } = p.solid;
        const narrow = Math.min(w, h);
        const count = Math.max(1, Math.round(Math.max(w, h) / narrow));
        return Array.from({ length: count }, (_, i) => {
            const t = (i + 0.5) / count;
            return {
                x: (w >= h ? x + w * t : x + w / 2) * worldPerPx,
                z: (w >= h ? y + h / 2 : y + h * t) * worldPerPx,
                r: (narrow / 2) * worldPerPx,
            };
        });
    });
}

/**
 * Does a setting draw a piece of this rank? The software row (the only one
 * with less than the full cover share) draws none: its frame budget is
 * already spent on the forest (doc 67 §9.2).
 */
export function sceneryShown(rank: SceneryRank, settings: Pick<GraphicsSettings, 'coverShare' | 'foliageDensity'>): boolean {
    if (settings.coverShare < 1) return false;
    return rank !== 'detail' || settings.foliageDensity >= CAMP_3D.scenery.detailFromDensity;
}

export interface CampSceneryCounts {
    /** Pieces authored on this camp. */
    readonly placed: number;
    /** Pieces the setting draws, standing or not. */
    readonly shown: number;
    /** Pieces standing as their model. */
    readonly models: number;
}

export class CampScenery {
    readonly group = new THREE.Group();
    /** Each piece's holder: placed, turned and scaled; its model, once in, is its child. */
    private readonly holders = new Map<string, THREE.Group>();
    /** The model standing in each piece, by piece id. */
    private readonly standing = new Map<string, THREE.Object3D>();
    /** Pieces a setting has shown, so asked for: a hidden one's file is never fetched. */
    private readonly asked = new Set<string>();
    private disposed = false;

    constructor(
        private readonly placements: readonly SceneryPlacement[],
        private readonly models: Camp3dModelSource,
        /** A model came to stand, or a setting hid or showed one: the keep-out changed. */
        private readonly onChange: () => void = () => undefined,
    ) {
        this.group.name = 'camp-3d-scenery';
        for (const p of placements) {
            const holder = new THREE.Group();
            holder.name = `camp-3d-scenery:${p.id}`;
            holder.position.set(p.x, p.y, p.z);
            holder.rotation.y = p.yaw;
            holder.scale.setScalar(p.scale);
            holder.userData['scenery'] = p.id;
            this.holders.set(p.id, holder);
            this.group.add(holder);
        }
    }

    /** Show each piece by its rank at a setting, asking for a piece's model the first time it shows. */
    applyGraphics(settings: Pick<GraphicsSettings, 'coverShare' | 'foliageDensity'>): void {
        for (const p of this.placements) {
            const holder = this.holders.get(p.id);
            if (!holder) continue;
            holder.visible = sceneryShown(p.rank, settings);
            if (holder.visible && !this.asked.has(p.id)) {
                this.asked.add(p.id);
                void this.ask(p);
            }
        }
    }

    /** The ground each shown, standing model has taken from the forest. */
    keepOut(): FoliageKeepOut[] {
        const { keepOutPad } = CAMP_3D.scenery;
        return this.shownStanding().map(p => ({ x: p.x, z: p.z, r: Math.hypot(p.hx, p.hz) + keepOutPad }));
    }

    /** Each shown, standing model as an upright cylinder, for the camera's arm (`clearArm`). */
    bounds(): FoliageBound[] {
        return this.shownStanding().map(p => ({ x: p.x, z: p.z, r: Math.max(p.hx, p.hz), y0: p.y, y1: p.y + p.height }));
    }

    /** The models standing: what the library must not free (`releaseUnused`). */
    modelObjects(): readonly THREE.Object3D[] {
        return [...this.standing.values()];
    }

    counts(): CampSceneryCounts {
        return {
            placed: this.placements.length,
            shown: [...this.holders.values()].filter(holder => holder.visible).length,
            models: this.standing.size,
        };
    }

    /** Ask again for every piece asked for so far (the video tier changed); each model stays until its new file is in. */
    reloadModels(): Promise<void> {
        if (this.disposed) return Promise.resolve();
        return Promise.all(this.placements.filter(p => this.asked.has(p.id)).map(p => this.ask(p))).then(() => undefined);
    }

    /** Take every model out (the library frees them) and drop the holders. */
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.group.removeFromParent();
        for (const holder of this.holders.values()) holder.clear();
        this.holders.clear();
        this.standing.clear();
    }

    private shownStanding(): SceneryPlacement[] {
        return this.placements.filter(p => this.standing.has(p.id) && this.holders.get(p.id)?.visible === true);
    }

    /** A piece's model, if its slot has one; nothing at all for a placeholder. */
    private ask(p: SceneryPlacement): Promise<void> {
        const placeholder = new THREE.Object3D();
        return this.models.load(p.slot, placeholder).then(
            model => {
                const holder = this.holders.get(p.id);
                if (this.disposed || !holder || model === placeholder) return;
                const current = this.standing.get(p.id);
                const file: unknown = model.userData[MODEL_FILE];
                if (current && file !== undefined && file === current.userData[MODEL_FILE]) return;
                model.name = `camp-3d-model:${p.slot}`;
                model.traverse(child => {
                    if (!(child as THREE.Mesh).isMesh) return;
                    child.castShadow = true;
                    child.receiveShadow = true;
                });
                current?.removeFromParent();
                holder.add(model);
                this.standing.set(p.id, model);
                this.onChange();
            },
            () => undefined,
        );
    }
}
