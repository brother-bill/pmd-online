import * as THREE from 'three';

/** Thinner than this in any direction, a part of a model is drawn on it: the lines of a plan, a label, meters. */
const THIN = 0.012;

/**
 * A piece's shape without what only lies on its surface, for the ring round
 * it: a ring goes round every part of a shape, and a sheet covered in raised
 * lines was a sheet covered in rings. The shape itself where nothing is left.
 */
export function bulkOf(shape: THREE.BufferGeometry): THREE.BufferGeometry {
    const position = shape.getAttribute('position');
    const index = shape.getIndex();
    const count = index ? index.count : position.count;
    const at = (i: number): number => (index ? index.getX(i) : i);
    // Corners in one place are one: a flat face has corners of its own.
    const places = new Map<string, number>();
    const place = Array.from({ length: position.count }, (_, i) => {
        const key = [position.getX(i), position.getY(i), position.getZ(i)].map(value => Math.round(value * 1e4)).join();
        const known = places.get(key);
        if (known === undefined) places.set(key, places.size);
        return known ?? places.size - 1;
    });
    const part = Array.from({ length: places.size }, (_, i) => i);
    const root = (i: number): number => {
        while (part[i] !== i) i = part[i] = part[part[i]];
        return i;
    };
    for (let i = 0; i + 2 < count; i += 3) {
        part[root(place[at(i + 1)])] = root(place[at(i)]);
        part[root(place[at(i + 2)])] = root(place[at(i)]);
    }
    const boxes = new Map<number, THREE.Box3>();
    const corner = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
        const its = root(place[i]);
        const box = boxes.get(its) ?? new THREE.Box3();
        boxes.set(its, box.expandByPoint(corner.fromBufferAttribute(position, i)));
    }
    const thick = new Set([...boxes].filter(([, box]) => Math.min(...box.getSize(corner).toArray()) >= THIN).map(([its]) => its));
    const kept: number[] = [];
    for (let i = 0; i + 2 < count; i += 3) if (thick.has(root(place[at(i)]))) kept.push(at(i), at(i + 1), at(i + 2));
    return kept.length ? shape.clone().setIndex(kept) : shape;
}
