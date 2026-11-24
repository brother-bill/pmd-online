/**
 * Measure the structure models on the CDN (every `house_<structure>` row of
 * `MODEL_REGISTRY`) and store how wide and how deep each one stands.
 *
 * The camp stands a house model with its FRONT on the door line and its
 * body behind it, and the plot's walker collides with that body
 * (`houseColliderBoxes`, owner playtest 2026-11-21: the walker walked into
 * the 3D house before the door's prompt). Both read one table,
 * `src/app/features/home/config/house-model-bounds.generated.ts`: each
 * model's half extent across x and z in FILE units (`models:tiers` outputs
 * a unit cube centered on the origin; the row's `scale` makes it world
 * units). The widest of the three tiers is kept, so the collider holds
 * whichever tier the player's video preset loads. No spec fetches the CDN.
 *
 * Run (from apps/pmd-online):
 *   pnpm run measure:house-models            # report only
 *   pnpm run measure:house-models -- --write # and rewrite the table
 *   pnpm run measure:house-models -- --dir /tmp/glbs   # local files instead
 *
 * Env: ASSET_BASE_URL (default https://assets.tahatime.com), the tree read
 * without `--dir` (`scripts/assets/asset-base.ts`).
 *
 * The files are asked for with a fresh `?v=`: a bare URL can come back as
 * the CDN's copy from before the last upload.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MODEL_REGISTRY, modelFilePath, type ModelRow, type ModelTier } from '../src/app/shared/config/model-registry.ts';
import { HOUSES } from '../src/app/shared/config/home/house-registry.ts';
import { assetBase } from './assets/asset-base.ts';

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(APP_ROOT, 'src/app/features/home/config/house-model-bounds.generated.ts');
const TIERS: readonly ModelTier[] = ['phone', 'desktop', 'high'];

type Vec3 = [number, number, number];
type Mat4 = number[];

interface GltfNode {
    children?: number[];
    mesh?: number;
    translation?: Vec3;
    rotation?: [number, number, number, number];
    scale?: Vec3;
    matrix?: Mat4;
}

interface Gltf {
    nodes: GltfNode[];
    meshes: { primitives: { attributes: { POSITION: number } }[] }[];
    accessors: { min?: number[]; max?: number[] }[];
    scenes: { nodes: number[] }[];
    scene?: number;
}

/** A GLB's JSON chunk: the accessors' own min and max are all a bounding box needs. */
function readGltf(bytes: Uint8Array): Gltf {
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
function bounds(gltf: Gltf): { min: Vec3; max: Vec3 } {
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

/** Rounded UP, so the stored extent still holds every vertex. */
const ceil3 = (value: number): number => Math.ceil(value * 1000 - 1e-6) / 1000;

/** A model from `dir` when one is given, else from the asset tree at `base`. */
async function fileBytes(dir: string | null, base: string, path: string, bust: string): Promise<Uint8Array> {
    if (dir) return new Uint8Array(readFileSync(join(dir, path.slice(path.lastIndexOf('/') + 1))));
    const response = await fetch(`${base}/${path}?v=${bust}`);
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
}

function render(rows: Record<string, { x: number; z: number }>, measured: string): string {
    const lines = [
        '// AUTO-GENERATED by scripts/measure-house-models.ts from the CDN\'s structure models.',
        '// Do not edit: run `pnpm run measure:house-models -- --write` after a re-export.',
        '',
        '/** When the files below were measured. */',
        `export const HOUSE_MODEL_BOUNDS_MEASURED = '${measured}';`,
        '',
        '/**',
        ' * Each structure model\'s half extent across x (its width) and z (its',
        ' * depth), in FILE units, the widest of its tiers: the row\'s `scale` makes',
        ' * it world units (`house-model-footprint.ts`).',
        ' */',
        'export const HOUSE_MODEL_HALF_EXTENTS: Readonly<Record<string, { readonly x: number; readonly z: number }>> = {',
        ...Object.entries(rows).map(([id, row]) => `    ${id}: { x: ${row.x}, z: ${row.z} },`),
        '};',
    ];
    return `${lines.join('\n')}\n`;
}

async function main(): Promise<void> {
    const args = process.argv.slice(2);
    const write = args.includes('--write');
    const dirIndex = args.indexOf('--dir');
    const dir = dirIndex >= 0 ? args[dirIndex + 1] : null;
    // The asset tree (`ASSET_BASE_URL`), named only by a run that reads it.
    const base = dir ? '' : assetBase({ script: 'measure-house-models' });
    const bust = Date.now().toString(36);
    const registry = MODEL_REGISTRY as Readonly<Record<string, ModelRow>>;
    const rows: Record<string, { x: number; z: number }> = {};
    for (const house of HOUSES) {
        const id = `house_${house.id}`;
        const row = registry[id];
        if (!row || row.status !== 'shipped') {
            console.log(`${id}: no shipped row`);
            continue;
        }
        let x = 0;
        let z = 0;
        for (const tier of row.tiered ? TIERS : [TIERS[1]]) {
            const box = bounds(readGltf(await fileBytes(dir, base, modelFilePath(row, tier), bust)));
            x = Math.max(x, -box.min[0], box.max[0]);
            z = Math.max(z, -box.min[2], box.max[2]);
            console.log(`${id}.${tier}: x ${box.min[0].toFixed(3)}..${box.max[0].toFixed(3)}, z ${box.min[2].toFixed(3)}..${box.max[2].toFixed(3)}`);
        }
        rows[id] = { x: ceil3(x), z: ceil3(z) };
        const px = 32 * row.scale;
        console.log(`  → ${(rows[id].x * 2 * px).toFixed(0)} px wide, ${(rows[id].z * 2 * px).toFixed(0)} px deep at scale ${row.scale}`);
    }
    if (write) {
        writeFileSync(OUT, render(rows, new Date().toISOString().slice(0, 10)));
        console.log(`wrote ${OUT}`);
    }
}

await main();
