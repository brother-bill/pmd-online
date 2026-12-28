import * as THREE from 'three';

/** A slow look round it: a turn in this many seconds. */
const TURN_S = 12;
/** A drag turns it this much, radians a CSS px; a button this much. */
const DRAG = 0.012;
const STEP = Math.PI / 4;
/** It is looked down on a little, and tipped no further than this, radians. */
const TIP = { rest: 0.22, most: 1.1 } as const;
/** How far before the lens it hangs, meters: nearer than anything of a room. */
const AWAY = 2;
/**
 * How much of the view's smaller side it may take, whichever way it is
 * turned, and how large a thing must be to get all of that, meters across: a
 * cup is shown larger than it is, and still as something small.
 */
const SHARE = { most: 0.42, least: 0.2, full: 0.9 } as const;
/** Where in the view its middle is, -1 to 1: over the card, clear of the walker and of the row of buttons along the top. */
const PLACE = { wide: { x: 0.44, y: 0.2 }, tall: { x: 0, y: 0.34 } } as const;
/** Over the room, whatever is in it. */
const ORDER = 1100;

/**
 * A piece of the shop taken up to be looked at (owner 2026-12-24): a copy of
 * it hangs before the lens and turns by itself until a hand turns it, any way
 * they like. The piece itself stays where it stands.
 */
export class PieceInspect {
    readonly group = new THREE.Group();
    /** The piece on show, by its id in the room. */
    shown: string | null = null;
    private readonly spin = new THREE.Group();
    private readonly plate: THREE.Sprite;
    private yaw = 0;
    private tip: number = TIP.rest;
    private radius = 1;
    private held = false;
    /** Turned by hand: it stays as it was left. */
    private left = false;

    constructor() {
        this.group.name = 'pack-room-inspect';
        this.plate = plate();
        this.group.add(this.plate, this.spin);
    }

    /** Hang a piece up, its middle at the copy's own 0; or nothing. */
    show(id: string | null, copy: THREE.Object3D | null): void {
        this.shown = id;
        this.spin.clear();
        this.yaw = 0;
        this.tip = TIP.rest;
        this.held = this.left = false;
        if (!copy) return;
        // Measured by itself: before the lens it would be as large as the last piece was shown, and this one's scale off by that.
        this.radius = middled(copy);
        this.spin.add(copy);
    }

    /** How large it is shown: its reach from the middle, as a part of the view's smaller side. */
    get share(): number {
        return inspectShare(this.radius);
    }

    /** Taken hold of, or let go. */
    hold(on: boolean): void {
        this.held = on;
        if (on) this.left = true;
    }

    drag(dx: number, dy: number): void {
        this.yaw += dx * DRAG;
        this.tip = THREE.MathUtils.clamp(this.tip + dy * DRAG, -TIP.most, TIP.most);
    }

    turn(way: 1 | -1): void {
        this.left = true;
        this.yaw += way * STEP;
    }

    /** Hang it before the lens as it stands now; `origin` is where the set is. */
    step(dt: number, lens: THREE.PerspectiveCamera, origin: THREE.Vector3, still: boolean): void {
        if (!this.held && !this.left && !still) this.yaw += (dt * Math.PI * 2) / TURN_S;
        const half = Math.tan(THREE.MathUtils.degToRad(lens.fov) / 2) * AWAY;
        const place = lens.aspect > 1 ? PLACE.wide : PLACE.tall;
        this.group.position.set(place.x * half * lens.aspect, place.y * half, -AWAY).applyQuaternion(lens.quaternion).add(lens.position).sub(origin);
        this.group.quaternion.copy(lens.quaternion);
        // The near side of a ball before the lens looks larger than its middle: `reach` allows for that.
        const reach = this.share * half * Math.min(1, lens.aspect);
        this.group.scale.setScalar(reach / Math.sqrt(1 + (reach / AWAY) ** 2) / this.radius);
        this.spin.rotation.set(this.tip, this.yaw, 0);
        this.plate.position.set(0, 0, -this.radius);
        this.plate.scale.setScalar(this.radius * 2.6);
        this.group.updateMatrixWorld(true);
    }

    /** Is a ray on it? A ball round it is easier to take hold of than its legs. */
    isHit(ray: THREE.Ray): boolean {
        if (this.shown === null) return false;
        const at = this.group.getWorldPosition(new THREE.Vector3());
        return ray.distanceToPoint(at) < this.radius * this.group.scale.x;
    }

    dispose(): void {
        this.spin.clear();
        this.plate.material.map?.dispose();
        this.plate.material.dispose();
    }
}

/** The part of the view's smaller side a thing of this radius takes, side to side. */
export function inspectShare(radius: number): number {
    return THREE.MathUtils.clamp(SHARE.most * Math.sqrt((radius * 2) / SHARE.full), SHARE.least, SHARE.most);
}

/** Bring a thing's own middle to 0, wherever the pack has it, and answer how far it reaches from there. */
export function middled(copy: THREE.Object3D): number {
    copy.updateMatrixWorld(true);
    const box = new THREE.Box3();
    const at = new THREE.Vector3();
    const each = (visit: (point: THREE.Vector3) => void): void => copy.traverse(object => {
        const { isMesh, geometry, matrixWorld } = object as THREE.Mesh;
        const spots = isMesh ? geometry.getAttribute('position') : null;
        for (let i = 0; spots && i < spots.count; i++) visit(at.fromBufferAttribute(spots, i).applyMatrix4(matrixWorld));
    });
    each(point => box.expandByPoint(point));
    if (box.isEmpty()) return 0.05;
    const middle = box.getCenter(new THREE.Vector3());
    let far = 0;
    each(point => (far = Math.max(far, point.distanceTo(middle))));
    copy.position.sub(middle);
    return Math.max(0.05, far);
}

/** A soft dark round behind it, which tells it from the room. */
function plate(): THREE.Sprite {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d');
    if (context) {
        const shade = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        shade.addColorStop(0, 'rgba(10, 16, 40, 0.82)');
        shade.addColorStop(0.6, 'rgba(10, 16, 40, 0.66)');
        shade.addColorStop(1, 'rgba(10, 16, 40, 0)');
        context.fillStyle = shade;
        context.fillRect(0, 0, size, size);
    }
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), depthWrite: false, transparent: true }));
    sprite.renderOrder = ORDER;
    return sprite;
}

/** Drawn over the room and in front of the plate, its own parts sorted by depth among themselves. */
export function overRoom(copy: THREE.Object3D): void {
    copy.traverse(object => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.renderOrder = ORDER + 1;
        mesh.castShadow = mesh.receiveShadow = false;
        mesh.frustumCulled = false;
    });
}
