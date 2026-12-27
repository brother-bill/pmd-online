import * as THREE from 'three';

import { alongSurface } from './pack-room-set';
import { SHAPE_CELL, levelsOf, type PieceShape } from './pack-room-shop-ways';

/** A piece taking up less of the floor than this is as good as its box, square meters. */
const PLAIN = 0.8;

/** Is a piece so large that its box says too much of it: a kitchen round a corner, a tree? */
export function needsShape([w, , d]: readonly [number, number, number]): boolean {
    return w * d >= PLAIN;
}

/**
 * What a piece fills, seen from above, read off its surfaces: `root` has its
 * middle at 0 (`PackPieces.single`), and stands `y` over the floor.
 */
export function shapeOf(root: THREE.Object3D, [w, h, d]: readonly [number, number, number], y: number): PieceShape {
    const [cols, rows] = [Math.max(1, Math.ceil(w / SHAPE_CELL)), Math.max(1, Math.ceil(d / SHAPE_CELL))];
    const levels = new Uint8Array(cols * rows);
    const cell = (value: number, count: number): number => THREE.MathUtils.clamp(Math.floor(value / SHAPE_CELL + count / 2), 0, count - 1);
    const at = new THREE.Vector3();
    root.updateMatrixWorld(true);
    root.traverse(object => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        const shape = new THREE.BufferGeometry().setIndex(mesh.geometry.getIndex());
        shape.setAttribute('position', mesh.geometry.getAttribute('position'));
        const size = mesh.matrixWorld.getMaxScaleOnAxis();
        alongSurface(shape, SHAPE_CELL / size, (px, py, pz) => {
            at.set(px, py, pz).applyMatrix4(mesh.matrixWorld);
            const up = at.y + h / 2 + y;
            levels[cell(at.z, rows) * cols + cell(at.x, cols)] |= levelsOf(up, up);
        });
    });
    fillIn(levels, cols, rows);
    return { cols, rows, levels };
}

/** A cupboard is hollow, and nothing goes into it: what has some of it on all four sides is its own. */
function fillIn(levels: Uint8Array, cols: number, rows: number): void {
    const sides = Array.from({ length: 4 }, () => new Uint8Array(levels.length));
    const run = (into: Uint8Array, count: number, long: number, cell: (line: number, i: number) => number): void => {
        for (let line = 0; line < count; line++) for (let i = 0, bits = 0; i < long; i++) into[cell(line, i)] = bits |= levels[cell(line, i)];
    };
    run(sides[0], rows, cols, (row, i) => row * cols + i);
    run(sides[1], rows, cols, (row, i) => row * cols + cols - 1 - i);
    run(sides[2], cols, rows, (col, i) => i * cols + col);
    run(sides[3], cols, rows, (col, i) => (rows - 1 - i) * cols + col);
    for (let i = 0; i < levels.length; i++) levels[i] |= sides[0][i] & sides[1][i] & sides[2][i] & sides[3][i];
}
