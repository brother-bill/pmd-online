import * as THREE from 'three';

import type { PlotPoint } from '../../services/camp-3d-walk.service';
import { CAMP_3D } from '../../config/camp-3d.config';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import type { Cell, RoomLayout } from '../../../../shared/lib/home-layout/placement';
import type { PlacementMode } from '../../../../shared/lib/home-snapshot/placement-pose';
import type { StageSetPoint } from '../../../../shared/lib/three/stage-set-camera';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { Home3dCursor, type Home3dCursorState, type Home3dGhostKind } from '../home/home-3d-cursor';
import { home3dFreePoint, home3dPiecesOn, home3dShell, type Home3dDefLookup } from '../home/home-3d-layout';
import { Home3dPicker, type Home3dPick, type Home3dViewRect } from '../home/home-3d-pick';
import type { Home3dTextureSource } from '../home/home-3d-room';
import { Home3dOccluders } from '../home/home-3d-see-through';
import { camp3dYardOffset, inScene, type Camp3dProps } from './camp-3d-props';
import type { CampScenery } from './camp-3d-scenery';
import type { CampHeightfield } from './camp-heightfield';

/**
 * What the walk's first paint never draws rides in this chunk rather than
 * the camp's, which asks for it right after that paint: the hover outline's
 * hull and ring (`ObjectOutline`, `Camp3dScene.outlineLayer`), and the dig
 * target, the watering and the emote particles
 * (`Camp3dScene.walkEffectsLayer`), and a click's wider hit on a way off
 * the camp (`camp3dExitAt`) with the ground march under every click
 * (`camp3dGroundAt`), and the pointing hand over what a click would use
 * (`Camp3dWalkHover`): none of them draws, and the curtain is still down
 * when this lands (`Camp3dScene.walkPick`).
 */
export { ObjectOutline } from '../../../../shared/lib/three/object-outline-rings';
export { camp3dExitAt } from './camp-3d-exit-hit';
export { camp3dGroundAt } from './camp-3d-walk-pick';
export { compileWalkLooks } from './camp-3d-walk-looks';
export { Camp3dWalkHover } from './camp-3d-walk-hover';
export { Camp3dDigOutline, Camp3dWater } from './camp-3d-effects';
export { EmoteParticles } from '../home/home-3d-emote-particles';

/** A rect on the plot, painting px: the flat yard square (`campYardSquare`). */
export interface Camp3dPlotRect extends PlotPoint {
    readonly w: number;
    readonly h: number;
}

/** What the editor layer reads of the scene it draws in (`Camp3dScene`). */
export interface Camp3dEditorHost {
    readonly scene: THREE.Scene;
    readonly camera: THREE.PerspectiveCamera;
    readonly field: CampHeightfield;
    /** What stands on the camp: one props for the view's life, restaged piece by piece (`Camp3dProps.restage`). */
    readonly props: Camp3dProps;
    readonly scenery: CampScenery;
    /** The flat yard square on the plot, whose scenery may go see-through; null for none. */
    readonly yardSquare: Camp3dPlotRect | null;
    /** The ghost's pictures, as the scene loads every other. */
    readonly textures: Home3dTextureSource;
    readonly defs?: Home3dDefLookup;
}

/** What the editor layer draws now: for a spec and the probe. */
export interface Camp3dEditorDrawn {
    readonly cursor: boolean;
    readonly cursorCrossed: boolean;
    readonly ghost: boolean;
    /** What the piece in hand is drawn as: its model wherever the camp stands one, else its picture. */
    readonly ghostKind: Home3dGhostKind;
    /** The highlighted piece, if the props draw it. */
    readonly highlighted: string | null;
    /** The yard pieces drawn see-through, by instance id. */
    readonly seeThrough: readonly string[];
    /** The scenery pieces drawn see-through, by placement id. */
    readonly scenerySeeThrough: readonly string[];
    readonly houseSeeThrough: boolean;
}

const NONE: ReadonlySet<string> = new Set();
/** The scenery's keys in the sight lines' one map, apart from the yard's instance ids. */
const SCENERY = 'scenery:';
/** A proxy box never goes flat: a zero scale has no inverse for the ray. */
const MIN_EXTENT = 1e-3;

/**
 * The yard editor over the 3D camp (doc 77 §2.2, A2): the room editor's
 * cursor, pick and see-through, on the camp's yard. Nothing here is a
 * second copy of the room's rules:
 *
 * - **Yard space.** The camp stands the yard's pieces at the room's own
 *   layout moved by `camp3dYardOffset`, on the flat yard square's ground
 *   (`campYardSquare`). So the room's cursor (`Home3dCursor`) stands in a
 *   group at that offset and height, and every ray goes the other way:
 *   a camera moved back by the offset (`yardCamera`) is handed to the
 *   room's `Home3dPicker` and `Home3dOccluders` unchanged.
 * - **Pieces.** The props' standing pieces by instance id
 *   (`Camp3dProps.editorStanding`): a picture is tested on its own
 *   geometry and alpha, a model on its world bounds (a model has no alpha
 *   to read). Each is seen in yard space through a proxy: the picture's own
 *   geometry and material at the moved matrix, or a box over the model's
 *   bounds. Proxies are never drawn.
 * - **Looks.** By the room's rules (`Camp3dProps.setPieceLooks`): the
 *   highlighted piece outlined by the scene (`home3dOutlineTarget`), what
 *   stands between the lens and the cursor see-through, a model fading in
 *   place and never swapped for its picture. What
 *   stands on the cursor's cells is its subject and never fades. The house
 *   fades by the same sight lines (`Home3dOccluders.hides`), and so does
 *   the scenery standing inside the yard square.
 *
 * Built on the editor's first call, so the walk never has one: with no
 * cursor and no highlight the camp draws exactly as it did.
 */
export class Camp3dEditor {
    private readonly picker = new Home3dPicker();
    private readonly occluders = new Home3dOccluders();
    /** The camp's camera, moved back by the yard's offset: what the room's pick and sight lines read. */
    private readonly yardCam = new THREE.PerspectiveCamera();
    private readonly offset = new THREE.Vector3();
    private readonly shift = new THREE.Matrix4();
    private readonly box = new THREE.Box3();
    private readonly boxCentre = new THREE.Vector3();
    private readonly boxSize = new THREE.Vector3();
    private readonly turn = new THREE.Quaternion();
    private readonly projected = new THREE.Vector3();
    private readonly cursorAt = new THREE.Vector3();
    /** One unit box, every bounds proxy's geometry; never drawn. */
    private readonly unitBox = new THREE.BoxGeometry(1, 1, 1);
    private readonly proxyMaterial = new THREE.MeshBasicMaterial();
    /**
     * Each picture's proxy in yard space (a piece's, the ghost's), and each
     * bounds proxy (a model's, the house's), by the object it stands for:
     * gone with it, since a proxy owns nothing.
     */
    private readonly pictureProxies = new WeakMap<THREE.Object3D, THREE.Mesh>();
    private readonly boundsProxies = new WeakMap<THREE.Object3D, THREE.Mesh>();
    /** Each scenery piece's proxy, by placement id. */
    private readonly sceneryProxies = new Map<string, THREE.Mesh>();
    /** This frame's standing proxies, by instance id (scenery under `SCENERY`): scratch. */
    private readonly standing = new Map<string, THREE.Mesh>();
    private readonly occluding = new Set<string>();
    private readonly faded = new Set<string>();
    private readonly sceneryFaded = new Set<string>();
    private cursor: Home3dCursor | null = null;
    private state: Home3dCursorState | null = null;
    private subjects: ReadonlySet<string> = NONE;
    private highlight: string | null = null;
    private disposed = false;

    constructor(private readonly host: Camp3dEditorHost) {
        this.yardCam.matrixAutoUpdate = false;
        this.yardCam.matrixWorldAutoUpdate = false;
    }

    /** Is the editor's cursor up? */
    get active(): boolean {
        return this.state !== null;
    }

    /** The selection highlight's piece as last set: the scene outlines it while the cursor is up. */
    get highlighted(): string | null {
        return this.highlight;
    }

    /** The editor's room on screen: the owner's yard, or null on a camp with none. */
    yard(): RoomLayout | null {
        return this.host.props.editorYard().layout;
    }

    /** The camera's distance that fits the yard in a framed area of `aspect` (`camp3dEditorDistance`). */
    fitDistance(aspect: number): number {
        return camp3dEditorDistance(this.yard() ?? { w: 0, h: 0 }, aspect);
    }

    /**
     * The editor's cursor and the piece in hand (`Home3dCursorState`, in
     * the yard's own room space), or null for none. While there is one,
     * every frame draws what stands in its way see-through; with none, the
     * walk's looks come back at once.
     */
    setCursor(state: Home3dCursorState | null): void {
        if (this.disposed) return;
        this.state = state;
        if (state && !this.cursor) {
            const yard = this.yard();
            if (!yard) {
                this.state = null;
                return;
            }
            // The piece in hand as the camp stands it, moved into the cursor's yard space: its model, never
            // its picture. The offset is the live scratch every frame lays the cursor at (`yardOffset`).
            this.cursor = new Home3dCursor(yard, this.host.textures, (item, piece) => this.host.props.ghostModel(item, piece, this.yardOffset()));
            this.host.scene.add(this.cursor.group);
        }
        this.cursor?.set(state);
        const yard = this.yard();
        this.subjects = !state || !yard ? NONE : this.subjectsOf(state, yard);
        if (!state) {
            this.faded.clear();
            this.sceneryFaded.clear();
            this.applyLooks();
            this.host.scenery.setSeeThrough(NONE);
            this.host.props.setHouseSeeThrough(() => false);
        }
    }

    /** The selection highlight: one yard piece, by instance id, or none. */
    setHighlight(instanceId: string | null): void {
        if (this.disposed) return;
        this.highlight = instanceId;
        this.applyLooks();
    }

    /** Where the camera follows while the cursor is up: the cursor's centre on the camp. Null without one. */
    followTarget(): StageSetPoint | null {
        const state = this.state;
        if (!state || !this.yard()) return null;
        const at = this.yardOffset();
        const { rect } = state;
        return { x: at.x + (rect.u0 + rect.u1) / 2, z: at.z + (rect.v0 + rect.v1) / 2 };
    }

    /**
     * One frame's editor, after the camera and the cards are placed for it:
     * the cursor stood at the yard's offset, its lines `HOME_3D.cursor.linePx`
     * CSS px wide at the cursor's distance on a canvas `cssHeight` px high,
     * the ghost turned to `yaw`, and the see-through worked out. A restaged
     * piece takes the looks under its id (`Camp3dProps.restage`).
     */
    frame(cssHeight: number, yaw: number): void {
        if (this.disposed) return;
        const state = this.state;
        const cursor = this.cursor;
        if (state && cursor) {
            const at = this.yardOffset();
            cursor.group.position.copy(at);
            const { rect } = state;
            this.cursorAt.set(at.x + (rect.u0 + rect.u1) / 2, at.y, at.z + (rect.v0 + rect.v1) / 2);
            const camera = this.host.camera;
            const distance = camera.position.distanceTo(this.cursorAt);
            const worldPerPx = (2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / Math.max(1, cssHeight);
            cursor.frame(worldPerPx, yaw);
            cursor.group.updateMatrixWorld(true);
            this.seeThrough(state, cursor);
        }
        this.applyLooks();
    }

    /**
     * The yard cell under a client point on the canvas at `rect`, snapped to
     * its cell or, under `free` placement (doc 73 §6), a float cell: the
     * room's pick (`Home3dPicker.pick`) on the yard. Null off the yard's plane.
     */
    pick(rect: Home3dViewRect, clientX: number, clientY: number, mode: PlacementMode = 'snap'): Cell | null {
        const yard = this.yard();
        if (this.disposed || !yard) return null;
        return this.picker.pick(this.yardCamera(), yard, rect, clientX, clientY, mode);
    }

    /** Where Free placement aims a piece from a client point: the `free` pick, offset as the room offsets it (`home3dFreePoint`). */
    pickFree(rect: Home3dViewRect, clientX: number, clientY: number): Cell | null {
        const yard = this.yard();
        const point = this.pick(rect, clientX, clientY, 'free');
        return point && yard ? home3dFreePoint(yard, point) : null;
    }

    /**
     * The standing yard piece under a client point, at its anchor cell
     * (`Home3dPicker.pickPiece`): a picture where its alpha is drawn, a model
     * within its bounds. Else `pick`'s cell, with no piece.
     */
    pickPiece(rect: Home3dViewRect, clientX: number, clientY: number, mode: PlacementMode = 'snap'): Home3dPick | null {
        const yard = this.yard();
        if (this.disposed || !yard) return null;
        const camera = this.yardCamera();
        const pieces = this.pieceProxies();
        return this.picker.pickPiece(camera, yard, rect, clientX, clientY, pieces, mode);
    }

    /** Where a yard cell's centre is on screen, client px: for the e2e seam's real click. */
    cellToClient(rect: Home3dViewRect, cell: Cell): { x: number; y: number } | null {
        const yard = this.yard();
        if (this.disposed || !yard) return null;
        return this.picker.project(this.yardCamera(), yard, rect, cell);
    }

    /**
     * Where a point in the yard's room space (`home3dPieceTop`, the name
     * chip's) is drawn on a `width` x `height` CSS px canvas, from the top
     * left, through the camera as it drew last, view offset and all. Null
     * behind the lens or past its far plane.
     */
    yardToCanvas(point: THREE.Vector3Like, width: number, height: number): { x: number; y: number } | null {
        if (this.disposed || !this.yard()) return null;
        const at = this.yardOffset();
        const camera = this.host.camera;
        camera.updateMatrixWorld();
        const ndc = this.projected.set(point.x + at.x, point.y + at.y, point.z + at.z).project(camera);
        if (!Number.isFinite(ndc.x) || !Number.isFinite(ndc.y) || !(ndc.z > -1 && ndc.z < 1)) return null;
        return { x: ((ndc.x + 1) / 2) * width, y: ((1 - ndc.y) / 2) * height };
    }

    /** The cursor's meshes: drawn over everything, so GTAO's normal pass must not see them. */
    hiddenFromAo(): readonly THREE.Object3D[] {
        return this.cursor ? [this.cursor.group] : [];
    }

    drawn(): Camp3dEditorDrawn {
        const props = this.host.props;
        const looks = props.pieceLooks();
        const standing = props.editorStanding();
        return {
            cursor: this.state !== null,
            cursorCrossed: this.cursor?.crossed ?? false,
            ghost: this.cursor?.ghostObject != null,
            ghostKind: this.cursor?.ghostKind ?? null,
            highlighted: looks.lit !== null && standing.has(looks.lit) ? looks.lit : null,
            seeThrough: looks.faded,
            scenerySeeThrough: this.host.scenery.seenThrough(),
            houseSeeThrough: props.houseSeeThrough,
        };
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.cursor?.dispose();
        this.cursor = null;
        this.sceneryProxies.clear();
        this.standing.clear();
        this.unitBox.dispose();
        this.proxyMaterial.dispose();
    }

    /** The looks on the props: the highlight, and this frame's see-through. */
    private applyLooks(): void {
        this.host.props.setPieceLooks(this.highlight, this.faded);
    }

    /** The pieces standing on the cursor's cells, and the one it snapped to: its subjects, never see-through. */
    private subjectsOf(state: Home3dCursorState, yard: RoomLayout): ReadonlySet<string> {
        if (!state.cells) return state.target ? new Set([state.target]) : NONE;
        const on = home3dPiecesOn(yard, state.cells, this.host.defs);
        if (state.target) on.add(state.target);
        return on;
    }

    /** This frame's see-through: whatever stands between the lens and the cursor, the room's sight lines in yard space. */
    private seeThrough(state: Home3dCursorState, cursor: Home3dCursor): void {
        const yard = this.yard();
        if (!yard) return;
        const camera = this.yardCamera();
        const standing = this.pieceProxies();
        this.addSceneryProxies(standing);
        const target = state.target ? standing.get(state.target) : undefined;
        // A picture's proxy is its own geometry; a model is seen as its bounds, as a placed one is.
        const picture = cursor.ghostMesh;
        const ghost = picture ? this.proxyOf(picture) : cursor.ghostObject && this.boundsProxy(cursor.ghostObject);
        this.occluders.find(camera, state.rect, home3dShell(yard).wallZ, standing, this.subjects, [ghost, target], this.occluding);
        this.faded.clear();
        this.sceneryFaded.clear();
        for (const id of this.occluding) {
            if (id.startsWith(SCENERY)) this.sceneryFaded.add(id.slice(SCENERY.length));
            else this.faded.add(id);
        }
        this.host.scenery.setSeeThrough(this.sceneryFaded);
        // The house, model or facade, by the same sight lines.
        this.host.props.setHouseSeeThrough(house => this.occluders.hides(this.boundsProxy(house)));
    }

    /** The props' standing pieces in yard space, by instance id: pictures as themselves, models as their bounds. */
    private pieceProxies(): Map<string, THREE.Mesh> {
        const standing = this.standing;
        standing.clear();
        for (const [id, object] of this.host.props.editorStanding()) {
            // A model is the props' only object that names the slot it came from.
            const model = object.userData['model'] !== undefined || !(object as THREE.Mesh).isMesh;
            standing.set(id, model ? this.boundsProxy(object) : this.proxyOf(object as THREE.Mesh));
        }
        return standing;
    }

    /**
     * The scenery standing inside the yard square, each as its upright box
     * (its footprint turned by its yaw, its height), under `SCENERY` keys:
     * a piece the lens looks through at the cursor fades.
     */
    private addSceneryProxies(standing: Map<string, THREE.Mesh>): void {
        const square = this.host.yardSquare;
        if (!square) return;
        const per = this.host.field.worldPerPx;
        const at = this.yardOffset();
        for (const p of this.host.scenery.standingPieces()) {
            if (p.x < square.x * per || p.x > (square.x + square.w) * per || p.z < square.y * per || p.z > (square.y + square.h) * per) continue;
            let proxy = this.sceneryProxies.get(p.id);
            if (!proxy) {
                proxy = this.newProxy(this.unitBox, this.proxyMaterial);
                this.sceneryProxies.set(p.id, proxy);
            }
            this.turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.yaw);
            proxy.matrix.compose(
                this.boxCentre.set(p.x - at.x, p.y + p.height / 2 - at.y, p.z - at.z),
                this.turn,
                this.boxSize.set(Math.max(MIN_EXTENT, 2 * p.hx), Math.max(MIN_EXTENT, p.height), Math.max(MIN_EXTENT, 2 * p.hz)),
            );
            proxy.matrixWorld.copy(proxy.matrix);
            standing.set(SCENERY + p.id, proxy);
        }
    }

    /** A picture in yard space: its own geometry and material (its alpha is what is hit), at its matrix moved back by the offset. */
    private proxyOf(source: THREE.Mesh): THREE.Mesh {
        let proxy = this.pictureProxies.get(source);
        if (!proxy) {
            proxy = this.newProxy(source.geometry, source.material);
            this.pictureProxies.set(source, proxy);
        }
        // A box's geometry is replaced once its picture is in.
        proxy.geometry = source.geometry;
        proxy.material = source.material;
        source.updateWorldMatrix(true, false);
        proxy.matrix.multiplyMatrices(this.shiftBack(), source.matrixWorld);
        proxy.matrixWorld.copy(proxy.matrix);
        proxy.visible = drawn(source, this.host.scene);
        return proxy;
    }

    /** An object in yard space as its world bounds (a model, the house): hit and seen through as a box. */
    private boundsProxy(source: THREE.Object3D): THREE.Mesh {
        let proxy = this.boundsProxies.get(source);
        if (!proxy) {
            proxy = this.newProxy(this.unitBox, this.proxyMaterial);
            this.boundsProxies.set(source, proxy);
        }
        // A faded piece's model fades in place; its bounds stand for it either way.
        this.box.setFromObject(source);
        proxy.visible = !this.box.isEmpty() && inScene(source, this.host.scene);
        if (proxy.visible) {
            const at = this.yardOffset();
            this.box.getCenter(this.boxCentre).sub(at);
            this.box.getSize(this.boxSize).max(MIN_SIZE);
            proxy.matrix.compose(this.boxCentre, IDENTITY, this.boxSize);
            proxy.matrixWorld.copy(proxy.matrix);
        }
        return proxy;
    }

    private newProxy(geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[]): THREE.Mesh {
        const proxy = new THREE.Mesh(geometry, material);
        proxy.matrixAutoUpdate = false;
        proxy.name = 'camp-3d-editor-proxy';
        return proxy;
    }

    /** The yard's offset on the camp: its grid's centre, at the flat yard square's ground. */
    private yardOffset(): THREE.Vector3 {
        const { layout, origin } = this.host.props.editorYard();
        if (!layout) return this.offset.set(0, 0, 0);
        const field = this.host.field;
        const { dx, dz } = camp3dYardOffset(layout, origin, field.worldPerPx);
        const ground = field.heightAt(origin.x + (layout.w * CELL_PX) / 2, origin.y + (layout.h * CELL_PX) / 2);
        return this.offset.set(dx, ground, dz);
    }

    /** Camp world → yard space. */
    private shiftBack(): THREE.Matrix4 {
        const at = this.yardOffset();
        return this.shift.makeTranslation(-at.x, -at.y, -at.z);
    }

    /** The camp's camera as it drew last, moved back by the yard's offset: the room's camera over the yard. */
    private yardCamera(): THREE.PerspectiveCamera {
        const camera = this.host.camera;
        camera.updateMatrixWorld();
        const yard = this.yardCam;
        yard.fov = camera.fov;
        yard.aspect = camera.aspect;
        yard.near = camera.near;
        yard.far = camera.far;
        yard.projectionMatrix.copy(camera.projectionMatrix);
        yard.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
        yard.matrixWorld.multiplyMatrices(this.shiftBack(), camera.matrixWorld);
        yard.matrixWorldInverse.copy(yard.matrixWorld).invert();
        return yard;
    }
}

const IDENTITY = new THREE.Quaternion();
const MIN_SIZE = new THREE.Vector3(MIN_EXTENT, MIN_EXTENT, MIN_EXTENT);


/** Is a picture drawn this frame: visible, its material shown, and standing in the scene? */
function drawn(mesh: THREE.Mesh, root: THREE.Object3D): boolean {
    const shown = [mesh.material].flat().some(material => material.visible);
    return mesh.visible && shown && inScene(mesh, root);
}

/**
 * The camera's distance while the yard editor is up (`CAMP_3D.editor`): the
 * nearest that holds the yard's four ground corners about its centre, the
 * margin clear, whichever way the camera is turned, in a framed area of `aspect` (the
 * canvas less the docked palette), held to the editor's clamps. Where even
 * the farthest cannot hold the yard's width (a phone held upright), the
 * camera follows the cursor along it.
 *
 * Closed form, not a search: with the lens `dist` from the pivot at the
 * stop's azimuth and the camp's pitch, a ground point `along` the view (+
 * towards the lens) and `across` it lies `pivotRise · cos + dist − along ·
 * sin` deep and `pivotRise · sin + along · cos` below the centre, so the
 * distance that puts it on the frame's edge is linear in what it must clear.
 * `camp-3d-scene.spec.ts` checks the answer through the camera itself. It
 * lives in the editor's chunk, not the camp's: only an editor standing
 * asks for it (`Camp3dScene.fitEditor`).
 */
export function camp3dEditorDistance(yard: { readonly w: number; readonly h: number }, aspect: number): number {
    const { minDistance, maxDistance } = CAMP_3D.editor;
    const { pitch } = CAMP_3D.camera;
    const { cameraFovDeg, pivotRise } = CAMP_3D.view;
    const reach = Math.tan((cameraFovDeg * Math.PI) / 360) * (1 - HOME_3D.frameMargin);
    const half = HOME_3D.cellWorld / 2;
    let fit = 0;
    // Turned any way round: a heading every 2.5 degrees of one quarter, which the other three mirror.
    for (let az = 0; az < Math.PI / 2; az += Math.PI / 72) {
        for (const x of [yard.w * half, -yard.w * half]) {
            for (const z of [yard.h * half, -yard.h * half]) {
                const along = x * Math.sin(az) + z * Math.cos(az);
                const clear = Math.max(Math.abs(pivotRise * Math.sin(pitch) + along * Math.cos(pitch)), Math.abs(x * Math.cos(az) - z * Math.sin(az)) / aspect);
                fit = Math.max(fit, clear / reach + (along * Math.sin(pitch) - pivotRise * Math.cos(pitch)));
            }
        }
    }
    return Math.min(maxDistance, Math.max(minDistance, fit));
}
