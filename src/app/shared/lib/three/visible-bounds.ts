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
