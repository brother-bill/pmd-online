import * as THREE from 'three';

import type { MeshBox } from './pack-room';

/**
 * A way through a wall the pack built whole. Where two rooms are joined, a
 * window of the wall between them comes out, the wall under it is cut away,
 * and a frame in the window's own paint finishes the opening. The rest of the
 * wall stays, with all that hangs on it.
 */

/** No doorway is narrower than this, frame included, meters. */
const NARROWEST = 1.4;
/** The frame's own width, and how far it stands out of the wall on each side. */
export const FRAME = 0.1;
const PROUD = 0.03;
const SILL = 0.012;

const AXES = ['x', 'y', 'z'] as const;

/** The opening a window makes through its wall: from the floor to the window's top, right through the wall's thickness. */
export function doorwayOf(window: MeshBox, wall: MeshBox): THREE.Box3 {
    const box = new THREE.Box3().copy(window as THREE.Box3);
    const along = doorwayAxis(wall);
    const through = along === 'x' ? 'z' : 'x';
    const middle = (box.min[along] + box.max[along]) / 2;
    const half = Math.max(NARROWEST, box.max[along] - box.min[along]) / 2;
    box.min[along] = middle - half;
    box.max[along] = middle + half;
    box.min.y = 0;
    box.min[through] = wall.min[through];
    box.max[through] = wall.max[through];
    return box;
}

/** The way a wall runs. */
function doorwayAxis(wall: MeshBox): 'x' | 'z' {
    return wall.max.x - wall.min.x > wall.max.z - wall.min.z ? 'x' : 'z';
}

type Corner = readonly number[];
/** Position, normal and texture place of one corner, in a row. */
const PARTS = [['position', 3], ['normal', 3], ['uv', 2]] as const;

/** The shape less all of it that is inside the box. Its cut edge is left open: the frame covers it. */
export function cutAway(geometry: THREE.BufferGeometry, box: THREE.Box3): THREE.BufferGeometry {
    const index = geometry.getIndex();
    const attributes = PARTS.map(([name, size]) => ({ attribute: geometry.getAttribute(name), size }));
    const corner = (i: number): Corner => attributes.flatMap(({ attribute, size }) => Array.from({ length: size }, (_, k) => attribute.getComponent(i, k)));
    const kept: Corner[] = [];
    const count = index ? index.count : geometry.getAttribute('position').count;
    for (let i = 0; i + 2 < count; i += 3) {
        const triangle = [0, 1, 2].map(k => corner(index ? index.getX(i + k) : i + k));
        // Peel off what is outside each face of the box; what is left at the end is inside all six.
        let inside: Corner[] = triangle;
        const outside: Corner[][] = [];
        for (const [axis, name] of AXES.entries()) {
            for (const [limit, side] of [[box.min[name], -1], [box.max[name], 1]] as const) {
                const beyond = (at: Corner): number => (at[axis] - limit) * side;
                outside.push(clip(inside, beyond));
                inside = clip(inside, at => -beyond(at));
            }
        }
        for (const face of inside.length < 3 ? [triangle] : outside) {
            for (let k = 1; k + 1 < face.length; k++) kept.push(face[0], face[k], face[k + 1]);
        }
    }
    return build(kept);
}

/** The part of a flat face where `keep` is not negative. */
function clip(face: readonly Corner[], keep: (at: Corner) => number): Corner[] {
    const out: Corner[] = [];
    face.forEach((from, i) => {
        const to = face[(i + 1) % face.length];
        const [a, b] = [keep(from), keep(to)];
        if (a >= 0) out.push(from);
        if ((a > 0 && b < 0) || (a < 0 && b > 0)) out.push(from.map((value, k) => value + ((to[k] - value) * a) / (a - b)));
    });
    return out;
}

function build(corners: readonly Corner[]): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    let at = 0;
    for (const [name, size] of PARTS) {
        const from = at;
        geometry.setAttribute(name, new THREE.Float32BufferAttribute(corners.flatMap(corner => corner.slice(from, from + size)), size));
        at += size;
    }
    return geometry.setIndex(corners.map((_, i) => i));
}

/** The frame round an opening: two posts, a head and a sill, all painted as one spot of the pack's picture. */
export function doorwayFrame(box: THREE.Box3, paint: { readonly u: number; readonly v: number }, bare = false): THREE.BufferGeometry[] {
    const size = box.getSize(new THREE.Vector3());
    const along = size.x > size.z ? 'x' : 'z';
    const through = along === 'x' ? 'z' : 'x';
    const piece = (from: number, to: number, low: number, high: number): THREE.BufferGeometry => {
        const block = new THREE.Box3();
        block.min.set(0, low, 0);
        block.max.set(0, high, 0);
        block.min[along] = from;
        block.max[along] = to;
        block.min[through] = box.min[through] - PROUD;
        block.max[through] = box.max[through] + PROUD;
        const { x, y, z } = block.getSize(new THREE.Vector3());
        const middle = block.getCenter(new THREE.Vector3());
        const geometry = new THREE.BoxGeometry(x, y, z).translate(middle.x, middle.y, middle.z);
        const uv = geometry.getAttribute('uv');
        for (let i = 0; i < uv.count; i++) uv.setXY(i, paint.u, paint.v);
        return geometry;
    };
    const [from, to] = [box.min[along], box.max[along]];
    const sill = piece(from, to, -0.05, SILL);
    if (bare) return [sill];
    return [
        piece(from, from + FRAME, 0, box.max.y),
        piece(to - FRAME, to, 0, box.max.y),
        piece(from, to, box.max.y - FRAME, box.max.y),
        sill,
    ];
}
