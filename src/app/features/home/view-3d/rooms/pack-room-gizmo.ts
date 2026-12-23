import * as THREE from 'three';

/**
 * The handles on a chosen piece, as 3D programs draw them (owner 2026-12-21):
 * an arrow along each axis, a small square in each plane, and a ring round it
 * to turn it. Always the same size on screen and drawn over everything. Every
 * piece has them all, a picture too (owner 2026-12-22); one that may only be
 * looked at, just the ring.
 *
 * Handles are hit where they are drawn, on screen, so a finger gets a wider
 * reach than a mouse; what a drag of one means is told by `handleDrag`.
 */
export type GizmoAxis = 'x' | 'y' | 'z';
export type GizmoHandle = GizmoAxis | 'xy' | 'xz' | 'zy' | 'turn';
export type GizmoKind = 'free' | 'turn';

export interface GizmoPoint {
    readonly x: number;
    readonly y: number;
}

/** Red, green and blue for x, y and z, as everywhere; and the one a pointer is on. */
const COLORS: Readonly<Record<GizmoAxis, number>> = { x: 0xe8404a, y: 0x4cb43c, z: 0x2f7dee };
const TURN = 0xffc93c;
const LIT = 0xffffff;
const EDGE = 0x10131f;

const HANDLES: Readonly<Record<GizmoKind, readonly GizmoHandle[]>> = {
    free: ['x', 'y', 'z', 'xz', 'xy', 'zy', 'turn'],
    turn: ['turn'],
};
const AXES: Readonly<Record<GizmoAxis, THREE.Vector3>> = {
    x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1),
};
/** The ring's and the plane squares' places, in arrow lengths. */
const RING = 1.12;
const SQUARE = { from: 0.24, to: 0.5 } as const;
/** An arrow this near to pointing at the lens has no length to take hold of; a plane this near to its edge no width. */
const END_ON = 0.97;
const EDGE_ON = 0.1;
/** An arrow's length on screen by the view's smaller side, CSS px. */
const SIZE = { share: 0.13, least: 56, most: 150 } as const;

export function isAxis(handle: GizmoHandle): handle is GizmoAxis {
    return handle.length === 1;
}

/** How long an arrow is on screen in a view of this size, CSS px. */
export function gizmoSize(width: number, height: number): number {
    return THREE.MathUtils.clamp(Math.min(width, height) * SIZE.share, SIZE.least, SIZE.most);
}

export class PackRoomGizmo {
    readonly group = new THREE.Group();
    private readonly parts = new Map<GizmoHandle, { readonly group: THREE.Group; readonly paint: THREE.MeshBasicMaterial; readonly color: number }>();
    private readonly made: { dispose(): void }[] = [];
    private shown: GizmoHandle[] = [];
    /** Each axis's way round: toward the lens. */
    private readonly signs = new THREE.Vector3(1, 1, 1);
    private readonly at = new THREE.Vector3();
    private unit = 1;

    constructor() {
        this.group.name = 'pack-room-handles';
        const shaft = new THREE.CylinderGeometry(0.022, 0.022, 0.8, 10).translate(0, 0.4, 0);
        const head = new THREE.ConeGeometry(0.075, 0.2, 18).translate(0, 0.9, 0);
        const shaftEdge = new THREE.CylinderGeometry(0.04, 0.04, 0.83, 10).translate(0, 0.4, 0);
        const headEdge = new THREE.ConeGeometry(0.105, 0.27, 18).translate(0, 0.905, 0);
        const wide = SQUARE.to - SQUARE.from;
        const middle = (SQUARE.from + SQUARE.to) / 2;
        const square = new THREE.PlaneGeometry(wide, wide).translate(middle, middle, 0);
        const squareEdge = new THREE.PlaneGeometry(wide + 0.045, wide + 0.045).translate(middle, middle, 0);
        const ring = new THREE.TorusGeometry(RING, 0.02, 8, 72).rotateX(Math.PI / 2);
        const ringEdge = new THREE.TorusGeometry(RING, 0.038, 8, 72).rotateX(Math.PI / 2);
        this.made.push(shaft, head, shaftEdge, headEdge, square, squareEdge, ring, ringEdge);
        const turnOf: Readonly<Record<string, readonly [number, number, number]>> = {
            x: [0, 0, -Math.PI / 2], y: [0, 0, 0], z: [Math.PI / 2, 0, 0],
            xy: [0, 0, 0], xz: [Math.PI / 2, 0, 0], zy: [0, -Math.PI / 2, 0], turn: [0, 0, 0],
        };
        for (const handle of HANDLES.free) {
            const axis = isAxis(handle);
            const color = handle === 'turn' ? TURN : axis ? COLORS[handle] : COLORS[handle === 'xz' ? 'y' : handle === 'xy' ? 'z' : 'x'];
            const paint = this.paint(color, axis || handle === 'turn' ? 1 : 0.8);
            const edge = this.paint(EDGE, 0.75);
            const group = new THREE.Group();
            group.rotation.set(...turnOf[handle]);
            const add = (geometry: THREE.BufferGeometry, material: THREE.Material, order: number): void => {
                const mesh = new THREE.Mesh(geometry, material);
                mesh.renderOrder = order;
                mesh.frustumCulled = false;
                group.add(mesh);
            };
            if (axis) {
                add(shaftEdge, edge, 1002);
                add(headEdge, edge, 1002);
                add(shaft, paint, 1003);
                add(head, paint, 1003);
            } else if (handle === 'turn') {
                add(ringEdge, edge, 1000);
                add(ring, paint, 1001);
            } else {
                add(squareEdge, edge, 1004);
                add(square, paint, 1005);
            }
            // Flipped by its holder, so a turn above does not mix the axes.
            const holder = new THREE.Group();
            holder.add(group);
            this.group.add(holder);
            this.parts.set(handle, { group: holder, paint, color });
        }
    }

    /** Stand the handles at a place (their parent's space and the world's), arrows `size` CSS px long, for this lens. */
    place(at: THREE.Vector3, offset: THREE.Vector3, kind: GizmoKind, lens: THREE.PerspectiveCamera, size: number, viewHeight: number, lit: GizmoHandle | null): void {
        this.at.copy(at).add(offset);
        const toLens = new THREE.Vector3().subVectors(lens.position, this.at);
        const forward = lens.getWorldDirection(new THREE.Vector3());
        const deep = Math.max(0.1, -toLens.dot(forward));
        this.unit = (size * 2 * deep * Math.tan(THREE.MathUtils.degToRad(lens.fov) / 2)) / Math.max(1, viewHeight);
        toLens.normalize();
        this.signs.set(toLens.x < 0 ? -1 : 1, 1, toLens.z < 0 ? -1 : 1);
        this.shown = HANDLES[kind].filter(handle => {
            if (isAxis(handle)) return Math.abs(toLens.dot(AXES[handle])) < END_ON;
            if (handle === 'turn') return Math.abs(toLens.y) > EDGE_ON;
            return Math.abs(toLens[handle === 'xz' ? 'y' : handle === 'xy' ? 'z' : 'x']) > EDGE_ON * 2;
        });
        this.group.position.copy(at);
        this.group.scale.setScalar(this.unit);
        for (const [handle, { group, paint, color }] of this.parts) {
            group.visible = this.shown.includes(handle);
            group.scale.copy(this.signs);
            paint.color.set(handle === lit ? LIT : color);
        }
    }

    /** Which way an arrow points, along its axis. */
    signOf(axis: GizmoAxis): number {
        return this.signs[axis];
    }

    /** The handle a point of the view is on, within `reach` CSS px of it, or null. */
    hit(point: GizmoPoint, reach: number, onScreen: (at: THREE.Vector3) => GizmoPoint): GizmoHandle | null {
        if (!this.group.parent) return null;
        const place = (x: number, y: number, z: number): GizmoPoint =>
            onScreen(new THREE.Vector3(x * this.signs.x, y * this.signs.y, z * this.signs.z).multiplyScalar(this.unit).add(this.at));
        const { from, to } = SQUARE;
        for (const handle of this.shown) {
            if (isAxis(handle) || handle === 'turn') continue;
            const corner = (a: number, b: number): GizmoPoint => (handle === 'xz' ? place(a, 0, b) : handle === 'xy' ? place(a, b, 0) : place(0, b, a));
            if (inQuad(point, [corner(from, from), corner(to, from), corner(to, to), corner(from, to)])) return handle;
        }
        let best: GizmoHandle | null = null;
        let least = reach;
        const offer = (handle: GizmoHandle, far: number): void => {
            if (far < least) [best, least] = [handle, far];
        };
        for (const handle of this.shown) {
            if (isAxis(handle)) {
                const along = AXES[handle];
                offer(handle, toSegment(point, place(along.x * 0.12, along.y * 0.12, along.z * 0.12), place(along.x, along.y, along.z)));
            } else if (handle === 'turn') {
                const round = Array.from({ length: 49 }, (_, i) => (i / 48) * Math.PI * 2).map(angle => place(Math.cos(angle) * RING, 0, Math.sin(angle) * RING));
                // An arrow in front of the ring is taken first.
                for (let i = 1; i < round.length; i++) offer(handle, toSegment(point, round[i - 1], round[i]) + 2);
            }
        }
        return best;
    }

    /** How far the handles reach round their middle, world units: what floats over the piece stays clear of them. */
    reach(): { readonly up: number; readonly round: number } {
        const has = (handle: GizmoHandle): boolean => this.shown.includes(handle);
        return { up: has('y') ? this.unit * 1.05 : 0, round: has('turn') ? this.unit * RING : 0 };
    }

    dispose(): void {
        this.group.removeFromParent();
        for (const each of this.made) each.dispose();
    }

    private paint(color: number, opacity: number): THREE.MeshBasicMaterial {
        const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide });
        this.made.push(material);
        return material;
    }
}

/** What a drag of a handle has come to since it began: a step in meters, or a turn in degrees. */
export interface GizmoDrag {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly turn: number;
}

/** Where a ray crosses what a handle moves on: along its axis, in its plane, or round the ring (radians in `x`). Null where it does not. */
export function handleSpot(handle: GizmoHandle, at: THREE.Vector3, ray: THREE.Ray): THREE.Vector3 | null {
    if (isAxis(handle)) {
        const axis = AXES[handle];
        const between = new THREE.Vector3().subVectors(at, ray.origin);
        const lean = axis.dot(ray.direction);
        const apart = 1 - lean * lean;
        if (apart < 1e-3) return null;
        // The point of the axis nearest the ray.
        return axis.clone().multiplyScalar((lean * between.dot(ray.direction) - between.dot(axis)) / apart);
    }
    const normal = AXES[handle === 'xy' ? 'z' : handle === 'zy' ? 'x' : 'y'];
    const hit = ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(normal, at), new THREE.Vector3());
    if (!hit) return null;
    hit.sub(at);
    return handle === 'turn' ? new THREE.Vector3(Math.atan2(hit.x, hit.z), 0, 0) : hit;
}

/** What moving from one spot of a handle to another asks for. */
export function handleDrag(handle: GizmoHandle, from: THREE.Vector3, to: THREE.Vector3): GizmoDrag {
    if (handle !== 'turn') return { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z, turn: 0 };
    const round = to.x - from.x;
    return { x: 0, y: 0, z: 0, turn: THREE.MathUtils.radToDeg(Math.atan2(Math.sin(round), Math.cos(round))) };
}

function toSegment(point: GizmoPoint, a: GizmoPoint, b: GizmoPoint): number {
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const long = dx * dx + dy * dy;
    const share = long > 0 ? THREE.MathUtils.clamp(((point.x - a.x) * dx + (point.y - a.y) * dy) / long, 0, 1) : 0;
    return Math.hypot(point.x - a.x - dx * share, point.y - a.y - dy * share);
}

/** Is a point inside a four-sided shape, whichever way round its corners go? */
function inQuad(point: GizmoPoint, corners: readonly GizmoPoint[]): boolean {
    let side = 0;
    for (let i = 0; i < corners.length; i++) {
        const [a, b] = [corners[i], corners[(i + 1) % corners.length]];
        const turn = Math.sign((b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x));
        if (turn && side && turn !== side) return false;
        side ||= turn;
    }
    return side !== 0;
}
