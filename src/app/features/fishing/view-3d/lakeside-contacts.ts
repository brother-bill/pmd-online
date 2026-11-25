import * as THREE from 'three';

import { FISHING_3D } from '../config/fishing-3d.config';
import { contactShadowTexture } from '../../../shared/lib/three/contact-shadows';
import { landHeight } from './lake-layout';

/**
 * The lake's contact shadows (#4819): the soft dark under each thing that
 * stands on the deck or the shore, so it sits ON it. The lake has no shadow
 * map at any preset, so before these nothing grounded a piece: the tackle
 * box, the bait bucket and the lantern floated on the deck, and the crate,
 * the bench and the bank's bushes on the sand and the grass.
 *
 * The blob is the room's and the camp's (`contactShadowTexture`, the same
 * falloff), but laid the lake's way, for two reasons the shared
 * `ContactShadows` does not cover:
 *
 * - the lake's camera is low (about 15 degrees above level), so a blob the
 *   size of a piece's base stays hidden under it, as doc 79 §4 measured in
 *   the camp; each blob here reaches `FISHING_3D.contact.spread` times the
 *   base, past the foot, where the lens sees it;
 * - the shore slopes, so a flat blob would sink into the land on one side
 *   and float on the other; each blob lies on the land's own slope there
 *   (`landNormal`).
 *
 * One instanced draw, unlit black through an alpha map, never writing
 * depth, fogged with the scene, casting nothing. The group's name ends in
 * `-contacts-group`, so doc 79's `contactShadows` switch finds it.
 */

/** One thing standing on the deck or the shore: where the middle of its base is, its base's size and turn. */
export interface LakeFootprint {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    /** Along x before the turn. */
    readonly w: number;
    /** Along z before the turn. */
    readonly d: number;
    readonly yaw: number;
    /** On the jetty's deck (flat) rather than the land. */
    readonly onDeck: boolean;
    /** A billboard's oval rather than a piece's base: its own size, never spread. */
    readonly actor?: boolean;
}

/** A blob as laid: its centre, size, turn and the normal of the ground under it. */
export interface LakeContactBlob {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly w: number;
    readonly d: number;
    readonly yaw: number;
    readonly normal: readonly [number, number, number];
}

/** The land's unit normal at (x, z), from `landHeight`'s slope. */
export function landNormal(x: number, z: number, out: THREE.Vector3 = new THREE.Vector3()): THREE.Vector3 {
    const e = 0.05;
    const dx = (landHeight(x + e, z) - landHeight(x - e, z)) / (2 * e);
    const dz = (landHeight(x, z + e) - landHeight(x, z - e)) / (2 * e);
    return out.set(-dx, 1, -dz).normalize();
}

/**
 * The blobs for `footprints`: each piece's base spread past its foot
 * (`spread`, but never more than `maxReach` past it on either side), an
 * actor's oval at its own size, lifted `lift` off the deck or the land
 * along the ground's normal. A piece standing in the water (its base under
 * `waterline`) gets none: the water is not a floor.
 */
export function lakeContactBlobs(footprints: readonly LakeFootprint[]): LakeContactBlob[] {
    const c = FISHING_3D.contact;
    const n = new THREE.Vector3();
    const out: LakeContactBlob[] = [];
    for (const f of footprints) {
        if (!(f.w > 0) || !(f.d > 0)) continue;
        if (!f.onDeck && f.y < c.waterline) continue;
        const w = f.actor ? f.w : Math.min(f.w * c.spread, f.w + 2 * c.maxReach);
        const d = f.actor ? f.d : Math.min(f.d * c.spread, f.d + 2 * c.maxReach);
        if (f.onDeck) n.set(0, 1, 0);
        else landNormal(f.x, f.z, n);
        const y = f.onDeck ? f.y : landHeight(f.x, f.z);
        out.push({ x: f.x + n.x * c.lift, y: y + n.y * c.lift, z: f.z + n.z * c.lift, w, d, yaw: f.yaw, normal: [n.x, n.y, n.z] });
    }
    return out;
}

const UP = new THREE.Vector3(0, 1, 0);
const matrix = new THREE.Matrix4();
const position = new THREE.Vector3();
const tilt = new THREE.Quaternion();
const turn = new THREE.Quaternion();
const scale = new THREE.Vector3();
const normal = new THREE.Vector3();

export class LakesideContacts {
    readonly group = new THREE.Group();
    private readonly geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    private readonly texture = contactShadowTexture();
    private readonly material: THREE.MeshBasicMaterial;
    private mesh: THREE.InstancedMesh;

    constructor() {
        this.group.name = 'lake-contacts-group';
        this.material = new THREE.MeshBasicMaterial({
            color: 0x000000,
            alphaMap: this.texture,
            transparent: true,
            opacity: FISHING_3D.contact.alpha,
            depthWrite: false,
            // On the land's own triangles, which the blob's flat quad only follows to a few hundredths.
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -4,
        });
        this.mesh = this.build(16);
    }

    /** Blobs laid now. */
    get count(): number {
        return this.mesh.count;
    }

    /** The one draw, for a spec. */
    get instanced(): THREE.InstancedMesh {
        return this.mesh;
    }

    set(blobs: readonly LakeContactBlob[]): void {
        if (blobs.length > this.mesh.instanceMatrix.count) {
            this.mesh.removeFromParent();
            this.mesh.dispose();
            this.mesh = this.build(blobs.length);
        }
        blobs.forEach((b, i) => {
            tilt.setFromUnitVectors(UP, normal.set(...b.normal));
            turn.setFromAxisAngle(UP, b.yaw);
            this.mesh.setMatrixAt(i, matrix.compose(position.set(b.x, b.y, b.z), tilt.multiply(turn), scale.set(b.w, 1, b.d)));
        });
        this.mesh.count = blobs.length;
        this.mesh.visible = blobs.length > 0;
        this.mesh.instanceMatrix.needsUpdate = true;
    }

    dispose(): void {
        this.group.removeFromParent();
        this.mesh.dispose();
        this.geometry.dispose();
        this.material.dispose();
        this.texture.dispose();
    }

    private build(capacity: number): THREE.InstancedMesh {
        const mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
        mesh.name = 'lake-contacts';
        mesh.count = 0;
        mesh.visible = false;
        // The blobs span the shore: one bounding sphere would cull them all or none.
        mesh.frustumCulled = false;
        mesh.renderOrder = 1;
        this.group.add(mesh);
        return mesh;
    }
}
