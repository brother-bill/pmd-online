import type * as THREE from 'three';

import type { OrbitPose } from './pmd-orbit-camera';

/**
 * Where an orbit pose (`PmdOrbitCamera.step`) puts the lens: `dist` from
 * `pivot`, `polar` radians from straight down, `az` radians round from +z.
 * Written into `out` (a camera's `position`, say), which is returned.
 */
export function orbitPosition<T extends THREE.Vector3>(pose: Readonly<OrbitPose>, pivot: THREE.Vector3Like, out: T): T {
    const sp = Math.sin(pose.polar);
    out.set(
        pivot.x + pose.dist * sp * Math.sin(pose.az),
        pivot.y + pose.dist * Math.cos(pose.polar),
        pivot.z + pose.dist * sp * Math.cos(pose.az),
    );
    return out;
}

/**
 * How near the lens starts to draw, seen from `dist` off: a tenth of the way,
 * where nothing is looked at. Depth is told apart ever coarser with distance,
 * the finer the further out it starts: from 5 cm the layers of a framed
 * picture, some half a millimeter apart, are one and flicker (owner
 * 2026-12-26).
 */
export function nearFor(dist: number, least: number): number {
    return Math.max(least, dist / 10);
}

/** Put a camera on the orbit, aimed straight at the pivot. */
export function placeOrbitCamera(camera: THREE.Camera, pivot: THREE.Vector3, pose: Readonly<OrbitPose>): void {
    orbitPosition(pose, pivot, camera.position);
    camera.lookAt(pivot);
    camera.updateMatrixWorld();
}
