import * as THREE from 'three';

import { FISHING_3D } from '../config/fishing-3d.config';
import { waveHeight } from '../../../shared/lib/three/water-shaders';
import type { Vec3 } from './lake-reel';
import { BITE_MARK_SIZE, TACKLE_COLOURS, biteMarkTexture, rodGeometry, splashRingGeometry } from './lakeside-tackle';

/**
 * Every other angler's rod, line, bobber, "!" and splash rings on the
 * shared pier (doc 108 §8), each kind one draw however many anglers there
 * are: yours are `LakesideTackle`'s. `LakesideAnglers` lays them each frame
 * (`begin`, a `push` an angler, `end`).
 *
 * The rings are drawn additively, their fade in the instance's own color,
 * so one material draws every ring at its own strength.
 */

const R = FISHING_3D.reel;
/** Segments a line is drawn in. */
const LINE_SEGMENTS = 10;
/** Splash rings at once; past it the oldest gives way. */
const MAX_RINGS = 64;
const RING_ALPHA = 0.75;

interface Ring {
    readonly x: number;
    readonly z: number;
    readonly bornMs: number;
    readonly scale: number;
}

/** One angler's tackle this frame. */
export interface PierTackleFrame {
    readonly hand: Vec3;
    readonly tip: Vec3;
    readonly bobber: Vec3;
    readonly sag: number;
    /** Where the bite's "!" stands, or null without one. */
    readonly mark: Vec3 | null;
}

export class LakesidePierTackle {
    readonly group = new THREE.Group();
    private readonly rods: THREE.InstancedMesh;
    private readonly bobbers: THREE.InstancedMesh;
    private readonly marks: THREE.InstancedMesh;
    private readonly splashes: THREE.InstancedMesh;
    private readonly lines: THREE.LineSegments;
    private readonly linePositions: THREE.BufferAttribute;
    private readonly rings: Ring[] = [];
    private readonly freed: { dispose(): void }[] = [];
    private laid = 0;
    private marked = 0;

    private readonly matrix = new THREE.Matrix4();
    private readonly at = new THREE.Vector3();
    private readonly along = new THREE.Vector3();
    private readonly turn = new THREE.Quaternion();
    private readonly scale = new THREE.Vector3();
    private readonly shade = new THREE.Color();

    /** `capacity`: the most anglers one frame can hold. */
    constructor(private readonly capacity: number) {
        this.group.name = 'lake-pier-tackle';
        this.rods = this.batch('rods', rodGeometry(), new THREE.MeshLambertMaterial({ color: TACKLE_COLOURS.rod }), capacity);
        this.bobbers = this.batch('bobbers', bobberGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), capacity);
        const mark = biteMarkTexture();
        if (mark) this.freed.push(mark);
        this.marks = this.batch(
            'marks',
            new THREE.PlaneGeometry(BITE_MARK_SIZE, BITE_MARK_SIZE),
            new THREE.MeshBasicMaterial({ map: mark, depthTest: false, transparent: true }),
            capacity,
        );
        this.splashes = this.batch(
            'splashes',
            splashRingGeometry().rotateX(-Math.PI / 2),
            new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }),
            MAX_RINGS,
        );

        const geometry = new THREE.BufferGeometry();
        this.linePositions = new THREE.BufferAttribute(new Float32Array(capacity * LINE_SEGMENTS * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute('position', this.linePositions);
        const material = new THREE.LineBasicMaterial({ color: TACKLE_COLOURS.line });
        this.lines = new THREE.LineSegments(geometry, material);
        this.lines.name = 'lake-pier-lines';
        this.lines.frustumCulled = false;
        this.lines.visible = false;
        this.freed.push(geometry, material);
        this.group.add(this.lines);
    }

    /** A splash ring on the water at `at` (world x and z), widening from now. */
    ring(at: readonly [number, number], scale: number, nowMs: number): void {
        if (this.rings.length >= MAX_RINGS) this.rings.shift();
        this.rings.push({ x: at[0], z: at[1], bornMs: nowMs, scale });
    }

    /** Rings still widening. */
    get ringCount(): number {
        return this.rings.length;
    }

    begin(): void {
        this.laid = 0;
        this.marked = 0;
    }

    /** One angler's tackle; `facing` is the camera's turn, which the "!" takes. */
    push(frame: PierTackleFrame, facing: THREE.Quaternion): void {
        if (this.laid >= this.capacity) return;
        const { hand, tip, bobber } = frame;
        this.along.set(tip.x - hand.x, tip.y - hand.y, tip.z - hand.z);
        this.scale.set(1, this.along.length(), 1);
        this.turn.setFromUnitVectors(UP, this.along.normalize());
        this.rods.setMatrixAt(this.laid, this.matrix.compose(this.at.copy(hand), this.turn, this.scale));
        this.bobbers.setMatrixAt(this.laid, this.matrix.makeTranslation(bobber.x, bobber.y, bobber.z));
        this.pushLine(tip, bobber, frame.sag);
        this.laid++;
        if (frame.mark) {
            this.marks.setMatrixAt(this.marked++, this.matrix.compose(this.at.copy(frame.mark), facing, ONE));
        }
    }

    /** Draw what was pushed, and the rings as they are at `nowMs` on this frame's swell. */
    end(nowMs: number, waveAmp: number): void {
        settle(this.rods, this.laid);
        settle(this.bobbers, this.laid);
        settle(this.marks, this.marked);
        this.lines.geometry.setDrawRange(0, this.laid * LINE_SEGMENTS * 2);
        this.lines.visible = this.laid > 0;
        this.linePositions.needsUpdate = true;

        for (let i = this.rings.length - 1; i >= 0; i--) if (nowMs - this.rings[i].bornMs >= R.ringMs) this.rings.splice(i, 1);
        this.rings.forEach((ring, i) => {
            const k = Math.max(0, (nowMs - ring.bornMs) / R.ringMs);
            this.scale.setScalar(R.ringRadius * ring.scale * (0.25 + 0.75 * k));
            this.at.set(ring.x, waveHeight(ring.x, ring.z, nowMs / 1000, waveAmp) + 0.03, ring.z);
            this.splashes.setMatrixAt(i, this.matrix.compose(this.at, LEVEL, this.scale));
            this.splashes.setColorAt(i, this.shade.copy(TACKLE_COLOURS.ring).multiplyScalar(RING_ALPHA * (1 - k)));
        });
        if (this.splashes.instanceColor) this.splashes.instanceColor.needsUpdate = true;
        settle(this.splashes, this.rings.length);
    }

    dispose(): void {
        this.group.removeFromParent();
        for (const mesh of [this.rods, this.bobbers, this.marks, this.splashes]) mesh.dispose();
        for (const thing of this.freed) thing.dispose();
        this.rings.length = 0;
    }

    private batch(name: string, geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number): THREE.InstancedMesh {
        const mesh = new THREE.InstancedMesh(geometry, material, capacity);
        mesh.name = `lake-pier-${name}`;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        // They span the pier and the shore: one bounding sphere would cull all of them or none.
        mesh.frustumCulled = false;
        mesh.count = 0;
        mesh.visible = false;
        this.freed.push(geometry, material);
        this.group.add(mesh);
        return mesh;
    }

    private pushLine(from: Vec3, to: Vec3, sag: number): void {
        let v = this.laid * LINE_SEGMENTS * 2;
        const point = (t: number): void => {
            this.linePositions.setXYZ(
                v++,
                from.x + (to.x - from.x) * t,
                from.y + (to.y - from.y) * t - 4 * sag * t * (1 - t),
                from.z + (to.z - from.z) * t,
            );
        };
        for (let i = 0; i < LINE_SEGMENTS; i++) {
            point(i / LINE_SEGMENTS);
            point((i + 1) / LINE_SEGMENTS);
        }
    }
}

const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
const LEVEL = new THREE.Quaternion();

function settle(mesh: THREE.InstancedMesh, count: number): void {
    mesh.count = count;
    mesh.visible = count > 0;
    mesh.instanceMatrix.needsUpdate = true;
}

/** The bobber as your own is drawn, red over white, in one geometry: each triangle wears its half's color. */
function bobberGeometry(): THREE.BufferGeometry {
    const sphere = new THREE.SphereGeometry(0.12, 12, 12);
    const geometry = sphere.toNonIndexed();
    sphere.dispose();
    const position = geometry.getAttribute('position');
    const colors = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i += 3) {
        const top = position.getY(i) + position.getY(i + 1) + position.getY(i + 2) > 0;
        for (let corner = i; corner < i + 3; corner++) {
            (top ? TACKLE_COLOURS.bobberTop : TACKLE_COLOURS.bobberBottom).toArray(colors, corner * 3);
        }
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geometry;
}
