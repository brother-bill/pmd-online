import * as THREE from 'three';

const geometryBox = new THREE.Box3();

/**
 * Grow `box` by what of `object` is drawn: every visible mesh's geometry
 * bounds, in world space as it stands this frame (its world matrix brought
 * up to date on the way down). A hidden object and everything under it is
 * left out, as the renderer leaves it out: a piece's placeholder once its
 * model stands, a model still waiting to show, a mesh whose material is
 * hidden. Returns `box`.
 *
 * Call it after anything that moves the object this frame (a card turned
 * to the view, a rocking bell). Its parents' world matrices are brought
 * up to date first.
 */
export function expandByVisibleObject(box: THREE.Box3, object: THREE.Object3D): THREE.Box3 {
    object.updateWorldMatrix(true, false);
    expandBelow(box, object);
    return box;
}

/** A mesh whose material is hidden draws nothing (a room's picture behind its model), though it still takes a pick. */
function drawsGeometry(mesh: THREE.Mesh): boolean {
    const material = mesh.material;
    return Array.isArray(material) ? material.some(m => m.visible) : material.visible;
}

function expandBelow(box: THREE.Box3, object: THREE.Object3D): void {
    if (!object.visible) return;
    object.updateWorldMatrix(false, false);
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry && drawsGeometry(mesh)) {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        if (mesh.geometry.boundingBox) box.union(geometryBox.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld));
    }
    for (const child of object.children) expandBelow(box, child);
}

/** A box on screen: its edges, in whatever px the projection returns. */
export interface ScreenBox {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}

/** A world point on a canvas, or null for a point behind the lens. */
export type ScreenProjection = (point: THREE.Vector3) => { readonly x: number; readonly y: number } | null;

/**
 * Past this many vertices a mesh is measured by its geometry's bounding box
 * (eight corners) instead of vertex by vertex, so a dense model costs a
 * frame no more than a box does. Every room model is far under it.
 */
export const SCREEN_BOX_VERTEX_LIMIT = 8192;

const vertex = new THREE.Vector3();
const instanceWorld = new THREE.Matrix4();
const instanceMatrix = new THREE.Matrix4();

/**
 * The box on screen of what `objects` draw, through `project`: every
 * visible mesh's own vertices, in world space as they stand this frame, so
 * the box's top is the drawn silhouette's top (a low table's top edge, a
 * lamp's crown), not its world bounding box's back corner nor a picture's
 * nominal height. Hidden objects are left out as `expandByVisibleObject`
 * leaves them out. A mesh over `SCREEN_BOX_VERTEX_LIMIT` vertices is
 * measured by its bounding box's corners. Null when nothing drawn lands on
 * screen.
 */
export function visibleScreenBox(objects: readonly THREE.Object3D[], project: ScreenProjection): ScreenBox | null {
    const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    const take = (point: THREE.Vector3): void => {
        const at = project(point);
        if (!at) return;
        box.left = Math.min(box.left, at.x);
        box.right = Math.max(box.right, at.x);
        box.top = Math.min(box.top, at.y);
        box.bottom = Math.max(box.bottom, at.y);
    };
    for (const object of objects) {
        object.updateWorldMatrix(true, false);
        screenBelow(object, take);
    }
    return box.left <= box.right ? box : null;
}

function screenBelow(object: THREE.Object3D, take: (point: THREE.Vector3) => void): void {
    if (!object.visible) return;
    object.updateWorldMatrix(false, false);
    const mesh = object as THREE.Mesh;
    const position = mesh.isMesh && mesh.geometry && drawsGeometry(mesh) ? mesh.geometry.getAttribute('position') : undefined;
    if (position) {
        const instanced = (mesh as THREE.InstancedMesh).isInstancedMesh ? (mesh as THREE.InstancedMesh) : null;
        const copies = instanced ? instanced.count : 1;
        for (let copy = 0; copy < copies; copy++) {
            let world = mesh.matrixWorld;
            if (instanced) {
                instanced.getMatrixAt(copy, instanceMatrix);
                world = instanceWorld.multiplyMatrices(mesh.matrixWorld, instanceMatrix);
            }
            if (position.count > SCREEN_BOX_VERTEX_LIMIT) {
                if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
                const bounds = mesh.geometry.boundingBox;
                if (!bounds) continue;
                for (let corner = 0; corner < 8; corner++) {
                    take(vertex.set(
                        corner & 1 ? bounds.max.x : bounds.min.x,
                        corner & 2 ? bounds.max.y : bounds.min.y,
                        corner & 4 ? bounds.max.z : bounds.min.z,
                    ).applyMatrix4(world));
                }
                continue;
            }
            for (let i = 0; i < position.count; i++) take(vertex.fromBufferAttribute(position, i).applyMatrix4(world));
        }
    }
    for (const child of object.children) screenBelow(child, take);
}

const ndc = new THREE.Vector3();

/**
 * Where a world point is drawn on a `width` x `height` CSS px canvas, from
 * the top left, through `camera` as it stands (its matrices current): the
 * projection `visibleScreenBox` takes. Null behind the lens or past its far
 * plane.
 */
export function canvasPointOf(
    point: THREE.Vector3Like,
    camera: THREE.Camera,
    width: number,
    height: number,
): { x: number; y: number } | null {
    ndc.set(point.x, point.y, point.z).project(camera);
    if (!Number.isFinite(ndc.x) || !Number.isFinite(ndc.y) || ndc.z < -1 || ndc.z > 1) return null;
    return { x: ((ndc.x + 1) / 2) * width, y: ((1 - ndc.y) / 2) * height };
}
