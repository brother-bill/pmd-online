import * as THREE from 'three';

import type { ModelId } from '../../../shared/config/model-registry';
import { MODEL_FILE } from '../../../shared/lib/three/pmd-model-library';
import type { LakePlacement } from './lake-layout';
import type { LakeFootprint } from './lakeside-contacts';

/** Where the dressing's models come from: the lake's `PmdModelLibrary`, or a spec's own. */
export interface LakeModelSource {
    load(id: string, placeholder: THREE.Object3D): Promise<THREE.Object3D>;
}

/**
 * The procedural pieces a slot stands while it has no model (doc 44 §13),
 * by the name a placement gives (`LakePlacement.placeholder`): each an
 * object whose meshes are drawn, at their place in it, once per piece. The
 * dressing owns them from here and frees them with itself.
 */
export type LakePlaceholders = Readonly<Record<string, THREE.Object3D>>;

/** A mesh drawn once per piece, with its matrix in the object it came from. */
interface Instanced {
    readonly mesh: THREE.InstancedMesh;
    readonly local: THREE.Matrix4;
}

/** The pieces of one slot that share a placeholder: the unit `lakeSceneryCount` thins, as it thinned each procedural mesh. */
interface Batch {
    readonly placeholder: string | null;
    /** Every piece it could stand, with the pier's arms up or down: what its instances have room for. */
    readonly all: readonly LakePlacement[];
    /** Those that stand now (`LakePlacement.arms`). */
    pieces: readonly LakePlacement[];
    /** The placeholder's meshes, one instance a shown piece; empty for a slot with none. */
    readonly stand: readonly Instanced[];
    /** How many of `pieces` the setting shows: the first so many. */
    shown: number;
}

/** One slot: its batches, and the model they all draw once it is in. */
interface SlotDraw {
    readonly slot: ModelId;
    readonly batches: readonly Batch[];
    readonly group: THREE.Group;
    /** The library's clone, never in the scene: the file the instances draw (`releaseUnused` reads it). */
    model: THREE.Object3D | null;
    modelMeshes: Instanced[];
}

/** How the dressing stands now, for the probe and the specs. */
export interface LakeDressingCounts {
    /** Pieces laid out. */
    readonly placed: number;
    /** Pieces the setting draws, whether as a model, a placeholder or (a lake slot with no stand-in) nothing yet. */
    readonly shown: number;
    /** Slots whose model is in. */
    readonly models: number;
    /** Shown pieces drawn as their model. */
    readonly modelPieces: number;
}

const pieceMatrix = new THREE.Matrix4();
const instanceMatrix = new THREE.Matrix4();
const piecePosition = new THREE.Vector3();
const pieceTurn = new THREE.Quaternion();
const pieceScale = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** The deck's top: a piece standing at this height inside the jetty's width stands on the deck (`FISHING_3D.leaderAnchor`). */
const DECK_TOP = 0.45;

/**
 * The lake's near scenery (doc 44 §13): `lakeLayout()`'s pieces, one slot
 * at a time, each drawn as its model from `PmdModelLibrary` once that is in
 * and as its procedural placeholder until then (or for good, on a miss).
 * Every slot is instanced: one draw per mesh of whatever it stands, however
 * many pieces, so the shore costs what it did before the models.
 *
 * A model's colours are made the lake's (`lakeModelLook`): the lake is
 * pixels in, pixels out (§5.3), so a file's sRGB textures and linear factors
 * are read as the display values they were painted as.
 */
export class LakesideDressing {
    readonly group = new THREE.Group();
    private readonly slots = new Map<ModelId, SlotDraw>();
    private readonly placeholders: LakePlaceholders;
    private readonly asked = new Set<ModelId>();
    private armsUp = false;
    /** Every ask so far, answered or not (`settled`). */
    private pending: Promise<void> = Promise.resolve();
    private disposed = false;
    /** Bumped whenever a piece is shown, hidden or swapped for its model: when the footprints change. */
    private placed = 0;
    /** Each model's or placeholder's own base box, measured once (its pieces stand it at their scale and turn). */
    private readonly boxes = new WeakMap<THREE.Object3D, THREE.Box3>();

    constructor(
        placements: readonly LakePlacement[],
        private readonly models: LakeModelSource,
        placeholders: LakePlaceholders,
    ) {
        this.group.name = 'lake-dressing';
        this.placeholders = placeholders;
        const bySlot = new Map<ModelId, Map<string | null, LakePlacement[]>>();
        for (const piece of placements) {
            let batches = bySlot.get(piece.slot);
            if (!batches) bySlot.set(piece.slot, (batches = new Map()));
            let pieces = batches.get(piece.placeholder);
            if (!pieces) batches.set(piece.placeholder, (pieces = []));
            pieces.push(piece);
        }
        for (const [slot, batches] of bySlot) {
            const group = new THREE.Group();
            group.name = `lake-dressing:${slot}`;
            const draw: SlotDraw = {
                slot,
                group,
                model: null,
                modelMeshes: [],
                batches: [...batches].map(([placeholder, pieces]): Batch => {
                    const template = placeholder === null ? undefined : placeholders[placeholder];
                    const stand = template ? instancesOf(template, pieces.length, `lake-placeholder:${placeholder}`) : [];
                    for (const { mesh } of stand) group.add(mesh);
                    const standing = pieces.filter(piece => piece.arms !== 'up');
                    return { placeholder, all: pieces, pieces: standing, stand, shown: standing.length };
                }),
            };
            this.slots.set(slot, draw);
            this.group.add(group);
        }
    }

    /**
     * Draw the setting's share of each thinned batch (`count(full)` of its
     * pieces, the first so many, as each procedural mesh was thinned) and
     * every piece of the set, asking for a slot's model the first time.
     */
    applyShare(count: (full: number) => number): void {
        if (this.disposed) return;
        for (const draw of this.slots.values()) {
            for (const batch of draw.batches) batch.shown = batch.pieces[0]?.thinned ? count(batch.pieces.length) : batch.pieces.length;
            this.stand(draw);
        }
    }

    /**
     * Stand the pieces of the shared pier's arms, or put back those that
     * stand without them (`LakePlacement.arms`). The dressing starts with
     * the arms down. Nothing else is touched, and no slot that has its
     * model is asked for again.
     */
    setArms(up: boolean): void {
        if (this.disposed || up === this.armsUp) return;
        this.armsUp = up;
        const absent = up ? 'down' : 'up';
        for (const draw of this.slots.values()) {
            const moved = draw.batches.filter(batch => batch.all.some(piece => piece.arms));
            if (moved.length === 0) continue;
            for (const batch of moved) {
                batch.pieces = batch.all.filter(piece => piece.arms !== absent);
                batch.shown = batch.pieces.length;
            }
            this.stand(draw);
        }
    }

    /** Ask again for every slot asked for so far (the model tier changed); each model stays until its new file is in. */
    reloadModels(): Promise<void> {
        if (this.disposed) return Promise.resolve();
        return Promise.all([...this.asked].map(slot => this.ask(this.slots.get(slot)!))).then(() => undefined);
    }

    /** The models standing, one a slot: what the library must not free (`releaseUnused`). */
    modelObjects(): THREE.Object3D[] {
        return [...this.slots.values()].flatMap(draw => (draw.model ? [draw.model] : []));
    }

    /** Settled once every slot asked for has answered: its model, or its placeholder for good. */
    settled(): Promise<void> {
        return this.pending;
    }

    /** Changes whenever `footprints` would answer differently. */
    get version(): number {
        return this.placed;
    }

    /**
     * Every shown piece's base, world units, as it stands now: its model's
     * box at the piece's scale and turn, or its placeholder's. A piece with
     * nothing drawn yet (a lake slot waiting for its file) has none. What
     * the contact shadows are laid under (`lakeContactBlobs`).
     */
    footprints(): LakeFootprint[] {
        const out: LakeFootprint[] = [];
        for (const draw of this.slots.values()) {
            for (const batch of draw.batches) {
                const template = draw.model ?? (batch.placeholder === null ? undefined : this.placeholders[batch.placeholder]);
                if (!template) continue;
                const box = this.boxOf(template);
                if (box.isEmpty()) continue;
                for (let i = 0; i < batch.shown; i++) {
                    const p = batch.pieces[i];
                    // A model stands at the piece's scale; a placeholder at its own built size.
                    const k = draw.model ? p.modelScale : 1;
                    const cx = ((box.min.x + box.max.x) / 2) * k;
                    const cz = ((box.min.z + box.max.z) / 2) * k;
                    const cos = Math.cos(p.yaw);
                    const sin = Math.sin(p.yaw);
                    out.push({
                        x: p.x + cx * cos + cz * sin,
                        y: p.y,
                        z: p.z - cx * sin + cz * cos,
                        w: (box.max.x - box.min.x) * k,
                        d: (box.max.z - box.min.z) * k,
                        yaw: p.yaw,
                        onDeck: Math.abs(p.y - DECK_TOP) < 0.02,
                    });
                }
            }
        }
        return out;
    }

    counts(): LakeDressingCounts {
        let placed = 0;
        let shown = 0;
        let modelPieces = 0;
        let models = 0;
        for (const draw of this.slots.values()) {
            const n = draw.batches.reduce((sum, batch) => sum + batch.shown, 0);
            placed += draw.batches.reduce((sum, batch) => sum + batch.pieces.length, 0);
            shown += n;
            if (draw.model) {
                models++;
                modelPieces += n;
            }
        }
        return { placed, shown, models, modelPieces };
    }

    /**
     * Take every piece out and free what the dressing made: the instance
     * buffers and the placeholders. The models' geometry and materials are
     * the library's, freed with it.
     */
    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.group.removeFromParent();
        for (const draw of this.slots.values()) {
            for (const { mesh } of draw.modelMeshes) mesh.dispose();
            for (const batch of draw.batches) for (const { mesh } of batch.stand) mesh.dispose();
            draw.group.clear();
            draw.modelMeshes = [];
            draw.model = null;
        }
        this.slots.clear();
        const geometries = new Set<THREE.BufferGeometry>();
        const materials = new Set<THREE.Material>();
        for (const template of Object.values(this.placeholders)) {
            template.traverse(child => {
                const mesh = child as THREE.Mesh;
                if (!mesh.isMesh) return;
                geometries.add(mesh.geometry);
                for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) materials.add(material);
            });
        }
        for (const geometry of geometries) geometry.dispose();
        for (const material of materials) material.dispose();
    }

    /** Write a slot's shown pieces, and ask for its model the first time it shows one. */
    private stand(draw: SlotDraw): void {
        this.place(draw);
        if (this.asked.has(draw.slot) || !draw.batches.some(batch => batch.shown > 0)) return;
        this.asked.add(draw.slot);
        void this.ask(draw);
    }

    /**
     * Write a slot's shown pieces into its instances: its model's meshes,
     * each piece at its place, turn and model scale; or, with no model, each
     * batch's placeholder at the piece's place and turn, at its own size.
     */
    private place(draw: SlotDraw): void {
        this.placed++;
        const modelled = draw.model !== null;
        let n = 0;
        for (const batch of draw.batches) {
            for (let i = 0; i < batch.shown; i++) {
                const p = batch.pieces[i];
                pieceTurn.setFromAxisAngle(UP, p.yaw);
                if (modelled) {
                    pieceMatrix.compose(piecePosition.set(p.x, p.y, p.z), pieceTurn, pieceScale.setScalar(p.modelScale));
                    for (const { mesh, local } of draw.modelMeshes) mesh.setMatrixAt(n, instanceMatrix.multiplyMatrices(pieceMatrix, local));
                    n++;
                } else {
                    pieceMatrix.compose(piecePosition.set(p.x, p.y, p.z), pieceTurn, pieceScale.setScalar(1));
                    for (const { mesh, local } of batch.stand) mesh.setMatrixAt(i, instanceMatrix.multiplyMatrices(pieceMatrix, local));
                }
            }
            for (const { mesh } of batch.stand) settle(mesh, modelled ? 0 : batch.shown);
        }
        for (const { mesh } of draw.modelMeshes) settle(mesh, n);
    }

    /** `root`'s box in its own space, the base a piece stands at its scale: measured once. */
    private boxOf(root: THREE.Object3D): THREE.Box3 {
        let box = this.boxes.get(root);
        if (!box) {
            root.updateMatrixWorld(true);
            box = new THREE.Box3().setFromObject(root);
            // In the root's own space: a model is never in the scene, a placeholder sits at the origin.
            box.applyMatrix4(root.matrixWorld.clone().invert());
            this.boxes.set(root, box);
        }
        return box;
    }

    /** A slot's model, if its row has one; nothing at all for a placeholder row. */
    private ask(draw: SlotDraw): Promise<void> {
        const placeholder = new THREE.Object3D();
        const asked = this.models.load(draw.slot, placeholder).then(
            model => {
                if (this.disposed || model === placeholder) return;
                const file: unknown = model.userData[MODEL_FILE];
                if (draw.model && file !== undefined && file === draw.model.userData[MODEL_FILE]) return;
                lakeModelLook(model);
                const total = draw.batches.reduce((sum, batch) => sum + batch.all.length, 0);
                const meshes = instancesOf(model, total, `lake-model:${draw.slot}`);
                // Marked as the model's, as the library marks its clone: what a model-wide pass reads (doc 79's `modelMaterials`).
                for (const { mesh } of meshes) mesh.userData[MODEL_FILE] = file;
                for (const { mesh } of draw.modelMeshes) {
                    mesh.removeFromParent();
                    mesh.dispose();
                }
                for (const { mesh } of meshes) draw.group.add(mesh);
                draw.modelMeshes = meshes;
                draw.model = model;
                this.place(draw);
            },
            () => undefined,
        );
        this.pending = Promise.all([this.pending, asked]).then(() => undefined);
        return asked;
    }
}

/** Count instances of a mesh, shown or hidden. */
function settle(mesh: THREE.InstancedMesh, count: number): void {
    mesh.count = count;
    mesh.visible = count > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (count > 0) mesh.computeBoundingSphere();
}

/** Every mesh under `root` as an instanced mesh of `capacity` on its own geometry and material, with its matrix in `root`. */
function instancesOf(root: THREE.Object3D, capacity: number, name: string): Instanced[] {
    root.updateMatrixWorld(true);
    const inverse = root.matrixWorld.clone().invert();
    const out: Instanced[] = [];
    root.traverse(child => {
        const source = child as THREE.Mesh;
        if (!source.isMesh) return;
        const mesh = new THREE.InstancedMesh(source.geometry, source.material, capacity);
        mesh.name = name;
        mesh.count = 0;
        mesh.visible = false;
        out.push({ mesh, local: inverse.clone().multiply(source.matrixWorld) });
    });
    return out;
}

/**
 * The define that has a graded material's grade decode its color before the
 * grade and encode it after (`MATERIAL_GRADE_DISPLAY` in
 * `shared/lib/three/material-grade.ts`, which is its own chunk, so the name
 * is restated here; `lakeside-dressing.spec.ts` holds the two equal).
 */
export const LAKE_GRADE_DISPLAY = 'PMD_GRADE_DISPLAY';

/** Materials whose colours `lakeModelLook` has already read as display values: once a material, however many clones share it. */
const LAKE_LOOK = new WeakSet<THREE.Material>();

/**
 * A model in the lake's colour pipeline (doc 44 §5.3): pixels in, pixels
 * out, with the colour-management switch untouched. The lake renders to
 * linear output with no encode, so each texture is read as stored
 * (`NoColorSpace`: an sRGB texture is not decoded first), and each linear
 * colour factor is turned into the display value it stands for. A file
 * then shows the colours it was painted in, as the lake's own pixel
 * textures do, whether the switch is on or off. A model the library graded
 * (#4820) has its grade read the same display values (`LAKE_GRADE_DISPLAY`),
 * so it lands on the palette entry it lands on in the room and the camp.
 */
export function lakeModelLook(root: THREE.Object3D): void {
    root.traverse(child => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh) return;
        for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
            if (LAKE_LOOK.has(material)) continue;
            LAKE_LOOK.add(material);
            for (const value of Object.values(material)) {
                const texture = value as Partial<THREE.Texture> | null;
                if (texture?.isTexture && texture.colorSpace !== THREE.NoColorSpace) {
                    texture.colorSpace = THREE.NoColorSpace;
                    texture.needsUpdate = true;
                }
            }
            for (const key of ['color', 'emissive', 'sheenColor', 'specularColor'] as const) {
                const colour = (material as unknown as Partial<Record<typeof key, THREE.Color>>)[key];
                if (colour instanceof THREE.Color) colour.convertLinearToSRGB();
            }
            // A graded model's grade (#4820) reads its texels as display values here, not linear ones (`MATERIAL_GRADE_DISPLAY`).
            material.defines = { ...material.defines, [LAKE_GRADE_DISPLAY]: '' };
            material.needsUpdate = true;
        }
    });
}
