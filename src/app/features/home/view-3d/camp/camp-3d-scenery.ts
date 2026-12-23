import * as THREE from 'three';

import { CAMP_3D } from '../../config/camp-3d.config';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { SCENERY_FOOTPRINT, type CampSceneryPiece, type SceneryBox, type SceneryRank } from '../../config/camp-scenery.config';
import { LEADER_WORLD, SCENERY_RUNS } from '../../config/model-scale.config';
import { MODEL_REGISTRY, sceneryModelId, type ModelId, type SceneryKind } from '../../../../shared/config/model-registry';
import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { MODEL_FILE } from '../../../../shared/lib/three/pmd-model-library';
import type { FoliageBound } from './camp-3d-camera-clear';
import type { FoliageKeepOut, FoliageStandIn } from './camp-3d-foliage-ground';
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
 * - **One draw a kind.** Every piece of a kind stands as an instance of
 *   one `InstancedMesh` per mesh of its model, over the library's own
 *   geometry and material, so the Forest's 30 pieces are 15 draws (one a
 *   kind, a Tripo file being one mesh), not 30. A hidden piece leaves its
 *   kind's instances, and a kind with none shown draws nothing.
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
    /** The piece's own multiplier on the slot's size (its height's, for a run's panel). */
    readonly scale: number;
    /**
     * A run's panel (`SCENERY_RUNS`, a rail fence): its multiplier on each of
     * the model's own axes, the length (`x`) apart from the height and depth
     * (`scale`). Absent: `scale` on all three.
     */
    readonly axes?: { readonly x: number; readonly y: number; readonly z: number };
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

/**
 * A piece as it is laid before it meets the ground: one placement, or for a
 * run (`SCENERY_RUNS`, a rail fence) one placement a panel. A run keeps the
 * piece's length (`scale` times the slot's) and lays it as whole panels end
 * to end along its own x, each at the uniform size that stands it at its
 * class's target height (`MODEL_SCALE_CLASSES`), stretched along x by what
 * whole panels leave over: a long fence is more panels, never a taller one
 * (owner 2026-11-24: "some fences are hugely tall compared to the pokemon
 * sprites"). The panels' ids are the piece's with `:<n>` after it.
 */
export function sceneryPanels(piece: CampSceneryPiece): { readonly id: string; readonly dx: number; readonly scale: number; readonly axes?: { readonly x: number; readonly y: number; readonly z: number } }[] {
    const scale = piece.scale ?? 1;
    const run = SCENERY_RUNS[piece.kind];
    if (!run) return [{ id: piece.id, dx: 0, scale }];
    const row = MODEL_REGISTRY[sceneryModelId(piece.kind)];
    const foot = SCENERY_FOOTPRINT[piece.kind];
    // A unit-cube file stands its base `yOffset` under its centre: twice it is its height at scale 1.
    const height = 2 * row.yOffset;
    const panel = (run.heightL * LEADER_WORLD) / height;
    const length = 2 * foot.hx * row.scale * scale;
    const count = Math.max(1, Math.round(scale / panel));
    const along = scale / count;
    const step = length / count;
    return Array.from({ length: count }, (_, i) => ({
        id: `${piece.id}:${i}`,
        dx: -length / 2 + step * (i + 0.5),
        scale: panel,
        axes: { x: along, y: panel, z: panel },
    }));
}

/** A terrain's authored pieces on its ground. */
export function campSceneryPlacements(pieces: readonly CampSceneryPiece[], world: CampWorld): SceneryPlacement[] {
    return pieces.flatMap(piece => sceneryPanels(piece).map(panel => {
        const slot = sceneryModelId(piece.kind);
        const row = MODEL_REGISTRY[slot];
        const foot = SCENERY_FOOTPRINT[piece.kind];
        const { scale } = panel;
        const across = panel.axes?.x ?? scale;
        const yaw = (piece.yaw * Math.PI) / 180;
        // The camp's own mapping; the height is the world's, which carries on past the painting.
        const centre = world.field.toWorld(piece.x, piece.y);
        // A run's panel, `dx` along the piece's own x (three.js turns +x toward -z for a positive yaw).
        const at = { x: centre.x + panel.dx * Math.cos(yaw), z: centre.z - panel.dx * Math.sin(yaw) };
        const placed = {
            id: panel.id,
            kind: piece.kind,
            slot,
            rank: piece.rank,
            x: at.x,
            z: at.z,
            yaw,
            scale,
            ...(panel.axes ? { axes: panel.axes } : {}),
            hx: foot.hx * row.scale * across,
            hz: foot.hz * row.scale * scale,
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
    }));
}

/**
 * Rocks for the forest to stand on each solid piece's box (`CampFoliage`'s
 * stand-ins) while its model is a placeholder: as wide as the box's narrow
 * side, one centred on a squat box (a snow lump) and a row of them along a
 * long one (a fence), so no length of a box is an invisible wall. World units.
 */
export function sceneryStandIns(placements: readonly SceneryPlacement[], worldPerPx: number): FoliageStandIn[] {
    // A run's panels share their piece's box: its stand-ins once.
    const seen = new Set<SceneryBox>();
    return placements.flatMap(p => {
        if (!p.solid || seen.has(p.solid)) return [];
        seen.add(p.solid);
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
    /** Pieces whose kind's model is in, shown or not. */
    readonly models: number;
    /** Kinds whose model is in: each draws once per mesh of its model, however many pieces stand it. */
    readonly kinds: number;
}

/** One kind's pieces and the model they all draw: one instanced mesh per mesh of it. */
interface KindDraw {
    readonly slot: ModelId;
    readonly pieces: readonly SceneryPlacement[];
    readonly group: THREE.Group;
    /** The library's clone, never in the scene: the file the instances draw (`releaseUnused` reads it). */
    model: THREE.Object3D | null;
    /** One a mesh of the model, each with that mesh's matrix in the model. */
    meshes: { readonly mesh: THREE.InstancedMesh; readonly local: THREE.Matrix4 }[];
    /**
     * The same meshes drawn see-through, for the pieces the editor's
     * cursor is behind (`setSeeThrough`): made the first time one of the
     * kind fades, in copies of the model's materials, and never before.
     */
    faded: { readonly mesh: THREE.InstancedMesh; readonly local: THREE.Matrix4 }[] | null;
    /** A setting has shown one of its pieces, so its model was asked for. */
    asked: boolean;
}

const pieceMatrix = new THREE.Matrix4();
const instanceMatrix = new THREE.Matrix4();
const piecePosition = new THREE.Vector3();
const pieceTurn = new THREE.Quaternion();
const pieceScale = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class CampScenery {
    readonly group = new THREE.Group();
    /** Each kind's draw, by kind. */
    private readonly kinds = new Map<SceneryKind, KindDraw>();
    /** The pieces a setting shows now, by id. */
    private readonly shown = new Set<string>();
    /** The pieces drawn see-through now (`setSeeThrough`), by id. */
    private readonly seeThrough = new Set<string>();
    private disposed = false;

    constructor(
        private readonly placements: readonly SceneryPlacement[],
        private readonly models: Camp3dModelSource,
        /** A model came to stand, or a setting hid or showed one: the keep-out changed. */
        private readonly onChange: () => void = () => undefined,
    ) {
        this.group.name = 'camp-3d-scenery';
        for (const p of placements) {
            let draw = this.kinds.get(p.kind);
            if (!draw) {
                const group = new THREE.Group();
                group.name = `camp-3d-scenery:${p.kind}`;
                draw = { slot: p.slot, pieces: [], group, model: null, meshes: [], faded: null, asked: false };
                this.kinds.set(p.kind, draw);
                this.group.add(group);
            }
            (draw.pieces as SceneryPlacement[]).push(p);
        }
    }

    /** Show each piece by its rank at a setting, asking for a kind's model the first time one of its pieces shows. */
    applyGraphics(settings: Pick<GraphicsSettings, 'coverShare' | 'foliageDensity'>): void {
        this.shown.clear();
        for (const p of this.placements) if (sceneryShown(p.rank, settings)) this.shown.add(p.id);
        for (const draw of this.kinds.values()) {
            this.place(draw);
            if (!draw.asked && draw.pieces.some(p => this.shown.has(p.id))) {
                draw.asked = true;
                void this.ask(draw);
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

    /** Each shown piece whose model stands: what the editor's sight lines are tested against (`Camp3dEditor`). */
    standingPieces(): readonly SceneryPlacement[] {
        return this.shownStanding();
    }

    /**
     * Draw exactly these pieces, by id, see-through
     * (`HOME_3D.seeThrough.opacity`) and every other one opaque: the
     * scenery between the lens and the editor's cursor (doc 77 §2.5). A
     * kind none of whose pieces ever faded has no see-through meshes at all.
     */
    setSeeThrough(ids: ReadonlySet<string>): void {
        if (this.disposed) return;
        const changed = new Set<SceneryKind>();
        for (const p of this.placements) if (this.seeThrough.has(p.id) !== ids.has(p.id)) changed.add(p.kind);
        if (changed.size === 0) return;
        this.seeThrough.clear();
        for (const p of this.placements) if (ids.has(p.id)) this.seeThrough.add(p.id);
        for (const kind of changed) {
            const draw = this.kinds.get(kind);
            if (draw) this.place(draw);
        }
    }

    /** The pieces drawn see-through now, by id: for a spec and the probe. */
    seenThrough(): string[] {
        return this.placements.filter(p => this.seeThrough.has(p.id) && this.shown.has(p.id)).map(p => p.id);
    }

    /** The see-through meshes: blended, so GTAO's normal pass must not see them. */
    hiddenFromAo(): readonly THREE.Object3D[] {
        return [...this.kinds.values()].flatMap(draw => (draw.faded ?? []).map(entry => entry.mesh));
    }

    /** The models standing, one a kind: what the library must not free (`releaseUnused`). */
    modelObjects(): readonly THREE.Object3D[] {
        return [...this.kinds.values()].flatMap(draw => (draw.model ? [draw.model] : []));
    }

    counts(): CampSceneryCounts {
        const standing = [...this.kinds.values()].filter(draw => draw.model);
        return {
            placed: this.placements.length,
            shown: this.shown.size,
            models: standing.reduce((sum, draw) => sum + draw.pieces.length, 0),
            kinds: standing.length,
        };
    }

    /** Ask again for every kind asked for so far (the video tier changed); each model stays until its new file is in. */
    reloadModels(): Promise<void> {
        if (this.disposed) return Promise.resolve();
        return Promise.all([...this.kinds.values()].filter(draw => draw.asked).map(draw => this.ask(draw))).then(() => undefined);
    }

    /** Take every model out (the library frees its files) and free the instance buffers. */
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.group.removeFromParent();
        for (const draw of this.kinds.values()) {
            for (const { mesh } of draw.meshes) mesh.dispose();
            freeFaded(draw);
            draw.group.clear();
            draw.meshes = [];
            draw.model = null;
        }
        this.kinds.clear();
        this.shown.clear();
        this.seeThrough.clear();
    }

    private shownStanding(): SceneryPlacement[] {
        return this.placements.filter(p => this.shown.has(p.id) && this.kinds.get(p.kind)?.model);
    }

    /**
     * Write each shown piece of a kind into its instances: the piece's
     * place, turn and scale over the mesh's own; a see-through one into the
     * kind's see-through meshes instead (`setSeeThrough`).
     */
    private place(draw: KindDraw): void {
        const fades = draw.meshes.length > 0 && draw.pieces.some(p => this.shown.has(p.id) && this.seeThrough.has(p.id));
        const faded = fades ? (draw.faded ??= fadedMeshes(draw)) : draw.faded;
        let n = 0;
        let f = 0;
        for (const p of draw.pieces) {
            if (!this.shown.has(p.id)) continue;
            pieceTurn.setFromAxisAngle(UP, p.yaw);
            pieceMatrix.compose(piecePosition.set(p.x, p.y, p.z), pieceTurn, p.axes ? pieceScale.set(p.axes.x, p.axes.y, p.axes.z) : pieceScale.setScalar(p.scale));
            const through = faded !== null && this.seeThrough.has(p.id);
            const index = through ? f++ : n++;
            for (const { mesh, local } of through ? faded : draw.meshes) mesh.setMatrixAt(index, instanceMatrix.multiplyMatrices(pieceMatrix, local));
        }
        for (const [meshes, count] of [[draw.meshes, n], [faded ?? [], f]] as const) {
            for (const { mesh } of meshes) {
                mesh.count = count;
                mesh.visible = count > 0;
                mesh.instanceMatrix.needsUpdate = true;
                if (count > 0) mesh.computeBoundingSphere();
            }
        }
    }

    /** A kind's model, if its slot has one; nothing at all for a placeholder. */
    private ask(draw: KindDraw): Promise<void> {
        const placeholder = new THREE.Object3D();
        return this.models.load(draw.slot, placeholder).then(
            model => {
                if (this.disposed || model === placeholder) return;
                const file: unknown = model.userData[MODEL_FILE];
                if (draw.model && file !== undefined && file === draw.model.userData[MODEL_FILE]) return;
                model.updateMatrixWorld(true);
                const root = model.matrixWorld.clone().invert();
                const meshes: KindDraw['meshes'] = [];
                model.traverse(child => {
                    const source = child as THREE.Mesh;
                    if (!source.isMesh) return;
                    // The library's geometry and material, shared with every other placement of the file.
                    const mesh = new THREE.InstancedMesh(source.geometry, source.material, draw.pieces.length);
                    mesh.name = `camp-3d-model:${draw.slot}`;
                    mesh.castShadow = true;
                    mesh.receiveShadow = true;
                    meshes.push({ mesh, local: root.clone().multiply(source.matrixWorld) });
                });
                for (const { mesh } of draw.meshes) mesh.dispose();
                // A new file: its see-through copies are made again when a piece next fades.
                freeFaded(draw);
                draw.group.clear();
                for (const { mesh } of meshes) draw.group.add(mesh);
                draw.meshes = meshes;
                draw.model = model;
                this.place(draw);
                this.onChange();
            },
            () => undefined,
        );
    }
}

/**
 * A kind's see-through meshes: each of its meshes again, on the library's
 * geometry, in a copy of its material drawn at `HOME_3D.seeThrough.opacity`
 * with its cut scaled to match (the room's see-through rule), casting
 * nothing. Added to the kind's group, drawing nothing until `place` gives
 * them a piece.
 */
function fadedMeshes(draw: KindDraw): NonNullable<KindDraw['faded']> {
    const opacity = HOME_3D.seeThrough.opacity;
    const copy = (material: THREE.Material): THREE.Material => {
        const own = material.clone();
        own.transparent = true;
        own.opacity = material.opacity * opacity;
        own.alphaTest = material.alphaTest * opacity;
        own.depthWrite = false;
        own.alphaToCoverage = false;
        return own;
    };
    return draw.meshes.map(({ mesh, local }) => {
        const material = Array.isArray(mesh.material) ? mesh.material.map(copy) : copy(mesh.material);
        const faded = new THREE.InstancedMesh(mesh.geometry, material, draw.pieces.length);
        faded.name = `${mesh.name}:see-through`;
        faded.count = 0;
        faded.visible = false;
        draw.group.add(faded);
        return { mesh: faded, local };
    });
}

/** Free a kind's see-through meshes and their material copies; the geometry is the library's. */
function freeFaded(draw: KindDraw): void {
    for (const { mesh } of draw.faded ?? []) {
        for (const material of [mesh.material].flat()) material.dispose();
        mesh.removeFromParent();
        mesh.dispose();
    }
    draw.faded = null;
}
