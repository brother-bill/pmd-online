/**
 * A GLB's bounding box without three.js: the JSON chunk's node tree and each
 * POSITION accessor's own `min` / `max`, which the glTF spec requires, so no
 * vertex is ever read. Shared by the measure scripts that turn a model's
 * extent into a generated table (`measure-house-models.ts`,
 * `measure-furniture-models.ts`), and by their specs, which build a tiny GLB
 * in memory instead of fetching the CDN. No host is written here: a caller
 * passes the asset tree's base, `assetBase()` (`../assets/asset-base.ts`).
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type Vec3 = [number, number, number];
type Mat4 = number[];

export interface GltfNode {
    children?: number[];
    mesh?: number;
    translation?: Vec3;
    rotation?: [number, number, number, number];
    scale?: Vec3;
    matrix?: Mat4;
}

export interface Gltf {
    nodes: GltfNode[];
    meshes: { primitives: { attributes: { POSITION: number } }[] }[];
    accessors: { min?: number[]; max?: number[] }[];
    scenes: { nodes: number[] }[];
    scene?: number;
}

/** An axis-aligned box in the file's own units. */
export interface Box3 {
    min: Vec3;
    max: Vec3;
}

/** A GLB's JSON chunk: the accessors' own min and max are all a bounding box needs. */
export function readGltf(bytes: Uint8Array): Gltf {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB');
    const jsonLength = view.getUint32(12, true);
    return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength))) as Gltf;
}

/** Column-major, as glTF writes them. */
function multiply(a: Mat4, b: Mat4): Mat4 {
    const out = new Array<number>(16).fill(0);
    for (let col = 0; col < 4; col++) {
        for (let row = 0; row < 4; row++) {
            let sum = 0;
            for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[col * 4 + k];
            out[col * 4 + row] = sum;
        }
    }
    return out;
}

function localMatrix(node: GltfNode): Mat4 {
    if (node.matrix) return node.matrix;
    const [tx, ty, tz] = node.translation ?? [0, 0, 0];
    const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1];
    const [sx, sy, sz] = node.scale ?? [1, 1, 1];
    return [
        (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
        2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
        2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
        tx, ty, tz, 1,
    ];
}

/** The file's bounding box: every mesh's accessor box, through its node's world matrix. */
export function gltfBounds(gltf: Gltf): Box3 {
    const min: Vec3 = [Infinity, Infinity, Infinity];
    const max: Vec3 = [-Infinity, -Infinity, -Infinity];
    const visit = (index: number, parent: Mat4): void => {
        const node = gltf.nodes[index];
        const m = multiply(parent, localMatrix(node));
        if (node.mesh !== undefined) {
            for (const primitive of gltf.meshes[node.mesh].primitives) {
                const accessor = gltf.accessors[primitive.attributes.POSITION];
                if (!accessor.min || !accessor.max) throw new Error('a POSITION accessor without min/max');
                for (const x of [accessor.min[0], accessor.max[0]]) {
                    for (const y of [accessor.min[1], accessor.max[1]]) {
                        for (const z of [accessor.min[2], accessor.max[2]]) {
                            const p = [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
                            for (let k = 0; k < 3; k++) {
                                min[k] = Math.min(min[k], p[k]);
                                max[k] = Math.max(max[k], p[k]);
                            }
                        }
                    }
                }
            }
        }
        for (const child of node.children ?? []) visit(child, m);
    };
    const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    for (const root of gltf.scenes[gltf.scene ?? 0].nodes) visit(root, identity);
    return { min, max };
}

/** A GLB file's bounding box, straight from its bytes. */
export function glbBounds(bytes: Uint8Array): Box3 {
    return gltfBounds(readGltf(bytes));
}

/** The smallest box holding every box given (a model's tiers, say). */
export function unionBoxes(boxes: readonly Box3[]): Box3 {
    const min: Vec3 = [Infinity, Infinity, Infinity];
    const max: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (const box of boxes) {
        for (let k = 0; k < 3; k++) {
            min[k] = Math.min(min[k], box.min[k]);
            max[k] = Math.max(max[k], box.max[k]);
        }
    }
    return { min, max };
}

/** Rounded UP to a thousandth, so a stored upper bound still holds every vertex. */
export const ceil3 = (value: number): number => Math.ceil(value * 1000 - 1e-6) / 1000;

/** Rounded DOWN to a thousandth, so a stored lower bound still holds every vertex. */
export const floor3 = (value: number): number => {
    const out = -ceil3(-value);
    return out === 0 ? 0 : out; // never a -0 in a generated table
};

/**
 * A model file's bytes: from `dir` (by its file name) when given, else from
 * the asset tree at `base` (`assetBase()`) with a cache-busting `?v=`.
 */
export async function fileBytes(dir: string | null, base: string, path: string, bust: string): Promise<Uint8Array> {
    if (dir) return new Uint8Array(readFileSync(join(dir, path.slice(path.lastIndexOf('/') + 1))));
    const response = await fetch(`${base}/${path}?v=${bust}`);
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
}

/**
 * Compares a freshly measured table with the one on disk and, with `write`,
 * rewrites it. `render(measured)` renders the table stamped with a date; the
 * file's own date is read back with `measuredPattern` (one capture group), so
 * a run that measures the same numbers reports "no change" and leaves the
 * file byte for byte as it was, date included.
 */
export function reportTable(
    out: string,
    render: (measured: string) => string,
    measuredPattern: RegExp,
    write: boolean,
    today: string = new Date().toISOString().slice(0, 10),
): 'unchanged' | 'changed' {
    const current = existsSync(out) ? readFileSync(out, 'utf8') : null;
    const stamped = current?.match(measuredPattern)?.[1];
    if (current !== null && stamped !== undefined && render(stamped) === current) {
        console.log(`no change: ${out}`);
        return 'unchanged';
    }
    if (write) {
        writeFileSync(out, render(today));
        console.log(`wrote ${out}`);
    } else {
        console.log(`would change: ${out} (run with --write to rewrite it)`);
    }
    return 'changed';
}
