import * as THREE from 'three';

import type { Home3dCursorRect } from './home-3d-layout';
import { home3dOpaqueAt } from './home-3d-pick';

/** Where on the footprint a sight line is drawn to: its centre and four corners this far in. */
const CORNER_INSET = 0.15;
const FOOTPRINT_SPOTS: readonly (readonly [number, number])[] = [
    [0.5, 0.5],
    [CORNER_INSET, CORNER_INSET],
    [1 - CORNER_INSET, CORNER_INSET],
    [CORNER_INSET, 1 - CORNER_INSET],
    [1 - CORNER_INSET, 1 - CORNER_INSET],
];
/** A sight line stops this short of its point, so the point's own surface is never in the way. */
const SHORT_OF = 1e-3;

/**
 * Which standing pieces are in the way of the editor's cursor (the
 * see-through occluders): a sight line from the lens to the footprint's
 * centre and corners — and to the middle and top of whatever stands at the
 * cursor, the ghost or the piece it is on — that passes through a piece's
 * PICTURE first (`home3dOpaqueAt`, the pick's own test: a line through the
 * gap between a chair's legs is not blocked) names that piece.
 *
 * What stands ON the footprint is the cursor's subject, never in its way:
 * the caller lists it in `subjects`. Scratch objects only, so the frame
 * that runs this allocates nothing but the hit records three.js makes.
 */
export class Home3dOccluders {
    private readonly raycaster = new THREE.Raycaster();
    private readonly hits: THREE.Intersection[] = [];
    private readonly box = new THREE.Box3();
    private readonly direction = new THREE.Vector3();
    private readonly origin = new THREE.Vector3();
    private readonly boxHit = new THREE.Vector3();
    private readonly targets = Array.from({ length: 9 }, () => new THREE.Vector3());
    /** How many of `targets` the last `find` laid out, from `origin`: what `hides` reads. */
    private count = 0;

    /**
     * Fill `out` with the instance ids of `standing` (`Home3dRoom.standingPieces`)
     * that hide part of `rect` — on the floor, or on the wall's face at `wallZ` —
     * or of the `subjectMeshes`, from `camera`.
     */
    find(
        camera: THREE.Camera,
        rect: Home3dCursorRect,
        wallZ: number,
        standing: ReadonlyMap<string, THREE.Mesh>,
        subjects: ReadonlySet<string>,
        subjectMeshes: readonly (THREE.Object3D | null | undefined)[],
        out: Set<string>,
    ): void {
        out.clear();
        const count = this.aimAt(rect, wallZ, subjectMeshes);
        this.count = count;
        const origin = camera.getWorldPosition(this.origin);
        for (const [instanceId, mesh] of standing) {
            if (subjects.has(instanceId) || !mesh.visible) continue;
            mesh.updateWorldMatrix(true, false);
            for (let i = 0; i < count; i++) {
                if (this.blocks(mesh, origin, this.targets[i])) {
                    out.add(instanceId);
                    break;
                }
            }
        }
    }

    /**
     * Does `object` (the yard's house) hide any of the sight lines the last
     * `find` drew? Its world box is the occluder: a house is boxy, a line
     * just past a roof's slope fades it a frame early at worst, and the
     * frame never walks a model's triangles. Call it after `find`.
     */
    hides(object: THREE.Object3D): boolean {
        if (this.box.setFromObject(object).isEmpty()) return false;
        for (let i = 0; i < this.count; i++) {
            const distance = this.direction.subVectors(this.targets[i], this.origin).length();
            const at = this.raycaster.ray.set(this.origin, this.direction.normalize()).intersectBox(this.box, this.boxHit);
            if (at && at.distanceTo(this.origin) < distance - SHORT_OF) return true;
        }
        return false;
    }

    /** Lay out this frame's sight-line ends; returns how many there are. */
    private aimAt(rect: Home3dCursorRect, wallZ: number, subjectMeshes: readonly (THREE.Object3D | null | undefined)[]): number {
        let count = 0;
        for (const [fu, fv] of FOOTPRINT_SPOTS) {
            const u = rect.u0 + (rect.u1 - rect.u0) * fu;
            const v = rect.v0 + (rect.v1 - rect.v0) * fv;
            const target = this.targets[count++];
            if (rect.surface === 'floor') target.set(u, 0, v);
            else target.set(u, v, wallZ);
        }
        for (const mesh of subjectMeshes) {
            if (!mesh || count + 2 > this.targets.length) continue;
            mesh.updateWorldMatrix(true, false);
            this.box.setFromObject(mesh);
            if (this.box.isEmpty()) continue;
            const centre = this.box.getCenter(this.targets[count++]);
            this.targets[count++].set(centre.x, this.box.max.y, centre.z);
        }
        return count;
    }

    private blocks(mesh: THREE.Mesh, origin: THREE.Vector3, target: THREE.Vector3): boolean {
        const distance = this.direction.subVectors(target, origin).length();
        if (distance <= SHORT_OF) return false;
        this.raycaster.set(origin, this.direction.normalize());
        this.raycaster.far = distance - SHORT_OF;
        const hits = this.hits;
        hits.length = 0;
        this.raycaster.intersectObject(mesh, false, hits);
        const blocked = hits.some(hit => home3dOpaqueAt(hit));
        hits.length = 0;
        return blocked;
    }
}
