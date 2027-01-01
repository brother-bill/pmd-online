import * as THREE from 'three';

import type { Home3dDecalRelief } from '../shared/home-3d-decal';
import type { CampHeightfield } from './camp-heightfield';

/**
 * The camp's ground as a floor piece lies on it (#4720 fault 1): the DRAWN
 * ground inside the camp, not the smoother field between its vertices.
 * `buildCampGround` puts a vertex on every heightmap texel corner across the
 * camp (lines `texelPx` painting px apart from the camp's origin, at the
 * field's height there), splits each cell a → b → a+1, b → b+1 → a+1, and
 * shades with three's area-weighted vertex normals, interpolated over each
 * triangle. This answers the same three things from the field alone:
 *
 *  - `linesX` / `linesZ`: those grid lines, so a rug laid over them bends
 *    where the ground bends and nowhere else;
 *  - `heightAt`: the mesh's own triangles (`campGroundMeshHeight`'s rule), so
 *    a rug at its lift is at that lift everywhere, never under a ridge;
 *  - `normalAt`: the mesh's vertex normals (`computeVertexNormals`' sum of
 *    the six faces round a vertex), interpolated as the ground's fragment
 *    gets them, so the sun and the moon meet a rug at the ground's angle.
 *
 * Inside the camp only, which is where a yard is: past its edge the drawn
 * ground's lines are coarser and its height is the world's eased hills.
 */
export function campDecalRelief(field: CampHeightfield): Home3dDecalRelief {
    const step = field.texelPx * field.worldPerPx;
    const heights = new Map<number, number>();
    // Keyed by (i, j) packed into one number: the camp's grid is a few hundred lines a side.
    const key = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);
    const vertex = (i: number, j: number): number => {
        const k = key(i, j);
        let h = heights.get(k);
        if (h === undefined) {
            h = field.heightAt(i * field.texelPx, j * field.texelPx);
            heights.set(k, h);
        }
        return h;
    };
    const point = (i: number, j: number, out: THREE.Vector3) => out.set(i * step, vertex(i, j), j * step);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const cb = new THREE.Vector3();
    const ab = new THREE.Vector3();
    /** Add one face's unnormalised normal (three's: (C − B) × (A − B)). */
    const face = (sum: THREE.Vector3, ia: number, ja: number, ib: number, jb: number, ic: number, jc: number) => {
        point(ia, ja, a);
        point(ib, jb, b);
        point(ic, jc, c);
        cb.subVectors(c, b);
        ab.subVectors(a, b);
        sum.add(cb.cross(ab));
    };
    const normals = new Map<number, THREE.Vector3>();
    const vertexNormal = (i: number, j: number): THREE.Vector3 => {
        const k = key(i, j);
        let n = normals.get(k);
        if (n) return n;
        n = new THREE.Vector3();
        // The six faces round (i, j): cell (i, j) holds it as a, (i-1, j) as a+1, (i, j-1) as b, (i-1, j-1) as b+1.
        face(n, i, j, i, j + 1, i + 1, j);
        face(n, i - 1, j, i - 1, j + 1, i, j);
        face(n, i - 1, j + 1, i, j + 1, i, j);
        face(n, i, j - 1, i, j, i + 1, j - 1);
        face(n, i, j, i + 1, j, i + 1, j - 1);
        face(n, i - 1, j, i, j, i, j - 1);
        n.normalize();
        normals.set(k, n);
        return n;
    };
    /** The cell and the place in it: u east, v south, both 0..1. */
    const cell = (x: number, z: number) => {
        const i = Math.floor(x / step);
        const j = Math.floor(z / step);
        return { i, j, u: x / step - i, v: z / step - j };
    };
    const lines = (lo: number, hi: number): number[] => {
        const out: number[] = [];
        // Strictly inside, a hair's width from either edge, so an edge on a line is not doubled.
        const eps = step * 1e-6;
        for (let k = Math.floor(lo / step) + 1; k * step < hi - eps; k++) if (k * step > lo + eps) out.push(k * step);
        return out;
    };
    return {
        linesX: lines,
        linesZ: lines,
        heightAt: (x, z) => {
            const { i, j, u, v } = cell(x, z);
            const h00 = vertex(i, j);
            const h10 = vertex(i + 1, j);
            const h01 = vertex(i, j + 1);
            const h11 = vertex(i + 1, j + 1);
            return u + v <= 1 ? h00 + (h10 - h00) * u + (h01 - h00) * v : h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
        },
        normalAt: (x, z, out) => {
            const { i, j, u, v } = cell(x, z);
            out.set(0, 0, 0);
            if (u + v <= 1) {
                out.addScaledVector(vertexNormal(i, j), 1 - u - v)
                    .addScaledVector(vertexNormal(i + 1, j), u)
                    .addScaledVector(vertexNormal(i, j + 1), v);
            } else {
                out.addScaledVector(vertexNormal(i + 1, j + 1), u + v - 1)
                    .addScaledVector(vertexNormal(i, j + 1), 1 - u)
                    .addScaledVector(vertexNormal(i + 1, j), 1 - v);
            }
            return out.normalize();
        },
    };
}
