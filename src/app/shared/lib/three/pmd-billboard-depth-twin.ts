import * as THREE from 'three';

import { PMD_BILLBOARD_DEPTH_NUDGE } from './pmd-billboard';

/*
 * `BILLBOARD_VERTEX`'s depth, worked on the CPU (owner playtest 2026-11-21):
 * specs only, so the shipped 3D chunks never carry it. Change the shader's
 * depth and change this with it.
 */

const twinRight = new THREE.Vector3();
const twinUp = new THREE.Vector3();
const twinBack = new THREE.Vector3();
const twinNudged = new THREE.Vector3();
const twinPoint = new THREE.Vector3();
const twinSight = new THREE.Vector3();
const twinHit = new THREE.Vector3();

/**
 * The depth (NDC z) `BILLBOARD_VERTEX` writes for the card corner `offset`
 * world units along the camera's right and up from the anchor, with
 * `nudge` and, when given, upright depth facing `upright` — the shader's
 * CPU twin, so a spec can put a wall behind a card and compare. Change one
 * and change the other.
 */
export function billboardCornerDepth(
    camera: THREE.PerspectiveCamera,
    anchor: THREE.Vector3,
    offset: { readonly x: number; readonly y: number },
    nudge = PMD_BILLBOARD_DEPTH_NUDGE,
    upright?: THREE.Vector3,
): number {
    camera.updateMatrixWorld();
    const eye = camera.position;
    const toCamera = twinNudged.copy(eye).sub(anchor).normalize();
    const nudged = toCamera.multiplyScalar(nudge).add(anchor);
    let depth = twinPoint.copy(nudged).project(camera).z;
    if (!upright) return depth;
    camera.matrixWorld.extractBasis(twinRight, twinUp, twinBack);
    const point = twinPoint.copy(anchor).addScaledVector(twinRight, offset.x).addScaledVector(twinUp, offset.y);
    const sight = twinSight.copy(point).sub(eye);
    const across = sight.dot(upright);
    if (across >= -1e-4) return depth;
    const reach = twinHit.copy(nudged).sub(eye).dot(upright) / across;
    const hit = twinHit.copy(eye).addScaledVector(sight, reach);
    const w = hit.clone().applyMatrix4(camera.matrixWorldInverse).z;
    if (w >= 0) return depth;
    const ndc = hit.project(camera).z;
    depth = Math.max(Math.min(depth, ndc), -1);
    return depth;
}

