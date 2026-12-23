/**
 * Measure the flower models on the CDN and store what the pose rule needs.
 *
 * For every species it reads the phone-tier bloom file
 * (`models/flower_<species>_bloom.phone.glb`, the tier a pose must hold on
 * first) and records, for each head node (`head`, `head_2`, ...): its pivot,
 * the x range and the (y, z) convex hull of every vertex under it (petals
 * and its center, if any), and the stem's tip under it. That is
 * `src/app/features/home/config/flower-model-bounds.generated.ts`, the one
 * table `flower-pose.config.spec.ts` holds the pose rows to. The spec never
 * fetches the CDN.
 *
 * It also prints, per species, what the current pose row does wrong on the
 * file (`flowerPoseFaults`), the pose it would pick instead, and what looks
 * wrong in the file itself (a pivot away from the base of its petals, flower
 * parts left in the stem mesh), for the operator's re-export list.
 *
 * Each head's (x, y) hull is stored too, for the camp's sway: a head leans
 * across X about its pivot (`flowerSwayFaults`), and the script prints
 * where the current lean rows (`FLOWER_LEAN_ROWS`) differ from the widest
 * range each head allows. The shared sprout, which has no head and leans
 * as a whole, is measured whole (`FLOWER_SPROUT_BOUNDS`).
 *
 * Run (from apps/pmd-online):
 *   pnpm run measure:flower-models            # report only
 *   pnpm run measure:flower-models -- --write # and rewrite the table
 *   pnpm run measure:flower-models -- --dir /tmp/glbs   # local files instead
 *   pnpm run measure:flower-models -- --pack --dir <dir> # the pack flowers' (uncompressed) files and rows
 *
 * Env: ASSET_BASE_URL (default https://assets.tahatime.com), the tree read
 * without `--dir` (`scripts/assets/asset-base.ts`).
 *
 * The manifest and the files are asked for with a fresh `?v=`: a bare URL
 * can come back as the CDN's copy from before the last upload.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { FLOWER_SPECIES, type FlowerSpecies } from '../src/app/shared/config/flower-genetics.ts';
import {
    FLOWER_CLUSTER_SPECIES,
    FLOWER_POSE_CLUSTER,
    FLOWER_POSE_DEFAULT,
    flowerPoseFor,
} from '../src/app/features/home/config/flower-pose.config.ts';
import {
    FLOWER_FIT_TOLERANCE,
    FLOWER_HANG_REACH,
    FLOWER_STEM_TIP_RADIUS,
    flowerPoseFaults,
    headHangs,
    type FlowerHeadBounds,
    type FlowerModelBounds,
    type FlowerPose,
    type FlowerPlantBounds,
} from '../src/app/features/home/lib/flower-pose-fit.ts';
import { FLOWER_LEAN_DEFAULT, FLOWER_LEAN_ROWS, PACK_LEAN_ROWS, flowerLeanRange } from '../src/app/features/home/config/flower-sway.config.ts';
import { flowerSwayFaults, sproutSwayFaults, widestLeanRange } from '../src/app/features/home/lib/flower-sway.ts';
import { assetBase } from './assets/asset-base.ts';

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(APP_ROOT, 'src/app/features/home/config/flower-model-bounds.generated.ts');
const HEAD_NAME = /^head(_\d+)?$/;

type Vec3 = [number, number, number];
type Mat4 = number[];

interface GltfNode {
    name?: string;
    children?: number[];
    mesh?: number;
    translation?: Vec3;
    rotation?: [number, number, number, number];
    scale?: Vec3;
    matrix?: Mat4;
}

interface Gltf {
    nodes: GltfNode[];
    meshes: { name?: string; primitives: { attributes: { POSITION: number }; material?: number }[] }[];
    accessors: { bufferView: number; byteOffset?: number; count: number; componentType: number; type: string }[];
    bufferViews: { byteOffset?: number; byteStride?: number }[];
    materials?: { name?: string }[];
    scenes: { nodes: number[] }[];
    scene?: number;
}

/** A GLB's JSON and binary chunk. */
function readGlb(bytes: Uint8Array): { json: Gltf; bin: DataView } {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB');
    const jsonLength = view.getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength))) as Gltf;
    const binStart = 20 + jsonLength + 8;
    const binLength = view.getUint32(20 + jsonLength, true);
    return { json, bin: new DataView(bytes.buffer, bytes.byteOffset + binStart, binLength) };
}

function identity(): Mat4 {
    return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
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

function transform(m: Mat4, [x, y, z]: Vec3): Vec3 {
    return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
}

function isIdentityish(node: GltfNode): boolean {
    const [x, y, z] = node.rotation ?? [0, 0, 0, 1];
    const [sx, sy, sz] = node.scale ?? [1, 1, 1];
    return !node.matrix && Math.hypot(x, y, z) < 1e-6 && [sx, sy, sz].every(s => Math.abs(s - 1) < 1e-6);
}

function meshPositions(gltf: Gltf, bin: DataView, meshIndex: number): { material: string; points: Vec3[] }[] {
    return gltf.meshes[meshIndex].primitives.map(primitive => {
        const accessor = gltf.accessors[primitive.attributes.POSITION];
        if (accessor.componentType !== 5126 || accessor.type !== 'VEC3') throw new Error('positions are not float VEC3 (quantized?)');
        const bufferView = gltf.bufferViews[accessor.bufferView];
        const stride = bufferView.byteStride ?? 12;
        const base = (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
        const points: Vec3[] = [];
        for (let i = 0; i < accessor.count; i++) {
            const offset = base + i * stride;
            points.push([bin.getFloat32(offset, true), bin.getFloat32(offset + 4, true), bin.getFloat32(offset + 8, true)]);
        }
        const material = primitive.material === undefined ? '' : (gltf.materials?.[primitive.material]?.name ?? '');
        return { material, points };
    });
}

/** Every mesh under `index`, its points in `index`'s parent frame times `matrix`. */
function collect(gltf: Gltf, bin: DataView, index: number, matrix: Mat4, out: { node: string; material: string; points: Vec3[] }[]): void {
    const node = gltf.nodes[index];
    const here = multiply(matrix, localMatrix(node));
    if (node.mesh !== undefined) {
        for (const part of meshPositions(gltf, bin, node.mesh)) {
            out.push({ node: node.name ?? '', material: part.material, points: part.points.map(p => transform(here, p)) });
        }
    }
    for (const child of node.children ?? []) collect(gltf, bin, child, here, out);
}

/** Andrew's monotone chain over (y, z). */
function hull(points: readonly (readonly [number, number])[]): [number, number][] {
    const sorted = [...new Map(points.map(p => [`${p[0]},${p[1]}`, [p[0], p[1]] as [number, number]])).values()]
        .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (sorted.length < 3) return sorted;
    const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower: [number, number][] = [];
    for (const p of sorted) {
        while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
        lower.push(p);
    }
    const upper: [number, number][] = [];
    for (const p of [...sorted].reverse()) {
        while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
        upper.push(p);
    }
    return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

const r3 = (value: number): number => Math.round(value * 1000) / 1000;

/** Rounded OUTWARD from the hull's middle, so the stored hull still holds every vertex. */
function roundOutward(points: [number, number][]): [number, number][] {
    const cy = points.reduce((sum, p) => sum + p[0], 0) / points.length;
    const cz = points.reduce((sum, p) => sum + p[1], 0) / points.length;
    const away = (value: number, middle: number) => (value >= middle ? Math.ceil(value * 1000) : Math.floor(value * 1000)) / 1000;
    return points.map(([y, z]) => [away(y, cy), away(z, cz)]);
}

interface Measured {
    readonly bounds: FlowerModelBounds;
    /** What looks wrong in the file, for the operator. */
    readonly fileFaults: string[];
    readonly tree: string;
}

function measure(species: FlowerSpecies, file: string, bytes: Uint8Array): Measured {
    const { json, bin } = readGlb(bytes);
    const roots = json.scenes[json.scene ?? 0].nodes;
    const root = roots.map(i => json.nodes[i]).find(node => node.name === `flower_${species}`) ?? json.nodes[roots[0]];
    const fileFaults: string[] = [];
    if (root.name !== `flower_${species}`) fileFaults.push(`root is "${root.name}", not flower_${species}`);
    if (!isIdentityish(root) || (root.translation ?? [0, 0, 0]).some(v => Math.abs(v) > 1e-6)) fileFaults.push('the root carries a transform');
    const children = (root.children ?? []).map(i => ({ index: i, node: json.nodes[i] }));
    const headNodes = children.filter(child => HEAD_NAME.test(child.node.name ?? ''));
    const tree = children
        .map(({ node }) => `${node.name}${(node.children ?? []).length ? `[${(node.children ?? []).map(i => json.nodes[i].name).join(',')}]` : ''}`)
        .join(' ');
    if (!headNodes.length) fileFaults.push('no head node under the root');

    const stem: { node: string; material: string; points: Vec3[] }[] = [];
    for (const child of children) if (!HEAD_NAME.test(child.node.name ?? '')) collect(json, bin, child.index, identity(), stem);
    const stemPoints = stem.flatMap(part => part.points);

    const heads: FlowerHeadBounds[] = headNodes.map(({ node }) => {
        const name = node.name ?? 'head';
        if (!isIdentityish(node)) fileFaults.push(`${name} carries a rotation or scale; the pose assumes none`);
        const parts: { node: string; material: string; points: Vec3[] }[] = [];
        for (const child of node.children ?? []) collect(json, bin, child, identity(), parts);
        for (const part of parts) {
            const expected = part.node === 'petals' ? ['petals'] : ['stem', 'pad'];
            if (!expected.includes(part.material)) {
                fileFaults.push(`${name}/${part.node} has material "${part.material}", not ${expected.join(' or ')}`);
            }
        }
        const points = parts.flatMap(part => part.points);
        const pivot = (node.translation ?? [0, 0, 0]).map(r3) as unknown as Vec3;
        const xs = points.map(p => p[0]);
        const ys = points.map(p => p[1]);
        const zs = points.map(p => p[2]);
        const near = stemPoints.filter(p => Math.hypot(p[0] - pivot[0], p[2] - pivot[2]) <= FLOWER_STEM_TIP_RADIUS);
        const stemTip = near.length ? r3(Math.max(...near.map(p => p[1]))) : null;
        const stemGap = Math.ceil(Math.min(...stemPoints.map(p => Math.hypot(p[0] - pivot[0], p[1] - pivot[1], p[2] - pivot[2]))) * 1000) / 1000;
        const bounds: FlowerHeadBounds = {
            name,
            pivot,
            x: [Math.floor(Math.min(...xs) * 1000) / 1000, Math.ceil(Math.max(...xs) * 1000) / 1000],
            yz: roundOutward(hull(points.map(p => [p[1], p[2]] as [number, number]))),
            xy: roundOutward(hull(points.map(p => [p[0], p[1]] as [number, number]))),
            stemTip,
            stemGap,
        };

        // The file's own faults: the pivot away from the base (or, hanging, the top) of its petals,
        // and stem vertices standing inside the head, which stay put when it poses.
        const hangs = headHangs(bounds);
        const offBase = hangs ? Math.max(...ys) : Math.min(...ys);
        if (Math.abs(offBase) > 0.02) {
            fileFaults.push(`${name}: pivot ${r3(Math.abs(offBase))} ${offBase > 0 ? 'below' : 'above'} the ${hangs ? 'top' : 'base'} of its petals`);
        }
        const middle = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
        const across = Math.hypot(middle[0], middle[1]);
        if (across > 0.1) fileFaults.push(`${name}: pivot ${r3(across)} across the ground from the middle of its petals`);
        const height = Math.max(...ys) - Math.min(...ys);
        const reach = Math.max(Math.abs(Math.min(...xs)), Math.abs(Math.max(...xs)), Math.abs(Math.min(...zs)), Math.abs(Math.max(...zs)));
        const inside = stemPoints.filter(p =>
            Math.hypot(p[0] - pivot[0], p[2] - pivot[2]) <= reach * 0.6 &&
            p[1] - pivot[1] > (hangs ? -height * 0.75 : height * 0.25) && p[1] - pivot[1] < (hangs ? height * 0.25 : height));
        if (inside.length > 8) {
            fileFaults.push(`${name}: ${inside.length} of the stem's ${stemPoints.length} vertices stand inside the head ` +
                `(up to y = ${r3(Math.max(...inside.map(p => p[1])))}, pivot at ${pivot[1]}), so they stay put when it poses`);
        }
        if (hangs && stemGap > FLOWER_HANG_REACH * 0.8) fileFaults.push(`${name}: the bell hangs ${stemGap} from the nearest stem vertex`);
        if (!hangs && stemTip === null) fileFaults.push(`${name}: no stem vertex within ${FLOWER_STEM_TIP_RADIUS} of the pivot`);
        return bounds;
    });
    return { bounds: { file, bytes: bytes.byteLength, heads }, fileFaults, tree };
}

/** The sprout measured whole: every vertex under its root. */
function measurePlant(file: string, bytes: Uint8Array): FlowerPlantBounds {
    const { json, bin } = readGlb(bytes);
    const roots = json.scenes[json.scene ?? 0].nodes;
    const parts: { node: string; material: string; points: Vec3[] }[] = [];
    for (const root of roots) collect(json, bin, root, identity(), parts);
    const points = parts.flatMap(part => part.points);
    const zs = points.map(p => p[2]);
    return {
        file,
        bytes: bytes.byteLength,
        xy: roundOutward(hull(points.map(p => [p[0], p[1]] as [number, number]))),
        z: [Math.floor(Math.min(...zs) * 1000) / 1000, Math.ceil(Math.max(...zs) * 1000) / 1000],
    };
}

/** The pose this file needs: the species' default, the wilt eased and the bud lifted until it fits. */
function suggest(species: FlowerSpecies, bounds: FlowerModelBounds): FlowerPose {
    const base = FLOWER_CLUSTER_SPECIES.includes(species) ? FLOWER_POSE_CLUSTER : FLOWER_POSE_DEFAULT;
    let wiltDegrees = base.wiltDegrees;
    const wiltFaults = (degrees: number) => flowerPoseFaults(bounds, { ...base, wiltDegrees: degrees }).filter(f => f.includes('wilt'));
    while (wiltDegrees > 0 && wiltFaults(wiltDegrees).length) wiltDegrees -= 1;

    // The lifts each head allows (see `flowerPoseFaults`), each the one nearest 0 in its range.
    // One lift for the species where every head agrees, else one a head.
    const scale = base.budScale;
    const lifts: Record<string, number> = {};
    for (const head of bounds.heads) {
        const ys = head.yz.map(([y]) => y);
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys);
        const py = head.pivot[1];
        let low = 0;
        let high = 0;
        if (headHangs(head)) {
            const slack = Math.max(0, FLOWER_HANG_REACH - head.stemGap);
            low = -slack;
            high = slack;
        } else if (head.stemTip !== null) {
            low = head.stemTip - FLOWER_FIT_TOLERANCE - py - scale * (minY + maxY) / 2;
            high = head.stemTip + FLOWER_FIT_TOLERANCE - py - scale * minY;
        }
        let lift = 0;
        if (low > 0) lift = Math.min(Math.ceil(low * 100) / 100, high);
        else if (high < 0) lift = Math.max(Math.floor(high * 100) / 100, low);
        lifts[head.name] = r3(lift);
    }
    const values = [...new Set(Object.values(lifts))];
    if (values.length <= 1) return { wiltDegrees, budScale: scale, budLift: values[0] ?? 0 };
    return { wiltDegrees, budScale: scale, budLift: 0, budLiftByHead: Object.fromEntries(Object.entries(lifts).filter(([, v]) => v !== 0)) };
}

async function fetchBytes(url: string): Promise<Uint8Array> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
}

function render(rows: Record<string, FlowerModelBounds>, sprout: FlowerPlantBounds, measured: string): string {
    const lines: string[] = [];
    lines.push('// AUTO-GENERATED by scripts/measure-flower-models.ts from the CDN\'s phone-tier flower models.');
    lines.push('// Do not edit: run `pnpm run measure:flower-models -- --write` after a re-export.');
    lines.push('import type { FlowerSpecies } from \'../../../shared/config/flower-genetics\';');
    lines.push('import type { FlowerModelBounds, FlowerPlantBounds } from \'../lib/flower-pose-fit\';');
    lines.push('');
    lines.push('/** When the files below were measured. */');
    lines.push(`export const FLOWER_MODEL_BOUNDS_MEASURED = '${measured}';`);
    lines.push('');
    lines.push('/** Each species\' bloom model, measured (`FlowerModelBounds`, file units). */');
    lines.push('export const FLOWER_MODEL_BOUNDS: Readonly<Record<FlowerSpecies, FlowerModelBounds>> = {');
    for (const [species, row] of Object.entries(rows)) {
        lines.push(`    ${species}: {`);
        lines.push(`        file: '${row.file}',`);
        lines.push(`        bytes: ${row.bytes},`);
        lines.push('        heads: [');
        for (const head of row.heads) {
            lines.push('            {');
            lines.push(`                name: '${head.name}',`);
            lines.push(`                pivot: [${head.pivot.join(', ')}],`);
            lines.push(`                x: [${head.x.join(', ')}],`);
            lines.push(`                stemTip: ${head.stemTip},`);
            lines.push(`                stemGap: ${head.stemGap},`);
            lines.push('                yz: [');
            for (let i = 0; i < head.yz.length; i += 6) {
                lines.push(`                    ${head.yz.slice(i, i + 6).map(([y, z]) => `[${y}, ${z}]`).join(', ')},`);
            }
            lines.push('                ],');
            lines.push('                xy: [');
            for (let i = 0; i < head.xy.length; i += 6) {
                lines.push(`                    ${head.xy.slice(i, i + 6).map(([x, y]) => `[${x}, ${y}]`).join(', ')},`);
            }
            lines.push('                ],');
            lines.push('            },');
        }
        lines.push('        ],');
        lines.push('    },');
    }
    lines.push('};');
    lines.push('');
    lines.push('/** The shared sprout, measured whole (`FlowerPlantBounds`, file units): it has no head and leans as one. */');
    lines.push('export const FLOWER_SPROUT_BOUNDS: FlowerPlantBounds = {');
    lines.push(`    file: '${sprout.file}',`);
    lines.push(`    bytes: ${sprout.bytes},`);
    lines.push(`    z: [${sprout.z.join(', ')}],`);
    lines.push('    xy: [');
    for (let i = 0; i < sprout.xy.length; i += 6) {
        lines.push(`        ${sprout.xy.slice(i, i + 6).map(([x, y]) => `[${x}, ${y}]`).join(', ')},`);
    }
    lines.push('    ],');
    lines.push('};');
    return `${lines.join('\n')}\n`;
}

/** The pack flowers' table: the same shape under its own names, with no row for the retired Gracidea. */
function packed(text: string): string {
    return text
        .replaceAll('export const FLOWER_', 'export const PACK_FLOWER_')
        .replace('Readonly<Record<FlowerSpecies, FlowerModelBounds>>', "Readonly<Record<Exclude<FlowerSpecies, 'gracidea'>, FlowerModelBounds>>")
        .replace('from the CDN\'s phone-tier flower models', 'from the pack flowers\' phone-tier files')
        .replace('-- --write`', '-- --pack --dir <dir> --write`');
}

async function main(): Promise<void> {
    const args = process.argv.slice(2);
    const write = args.includes('--write');
    const pack = args.includes('--pack');
    const dirIndex = args.indexOf('--dir');
    const dir = dirIndex >= 0 ? args[dirIndex + 1] : null;
    // The asset tree (`ASSET_BASE_URL`), named only by a run that reads it.
    const base = dir ? '' : assetBase({ script: 'measure-flower-models' });
    const bust = Date.now().toString(36);
    const manifest = dir
        ? null
        : ((await (await fetch(`${base}/models/manifest.json?v=${bust}`)).json()) as { models: Record<string, { phone?: number }> });

    const rows: Record<string, FlowerModelBounds> = {};
    let faulty = 0;
    for (const species of FLOWER_SPECIES) {
        if (pack && species === 'gracidea') continue;
        // The pack's files are not on the CDN yet, so the note names the file, not a CDN key (`audit:asset-refs`).
        const file = `${pack ? 'plant' : 'models/flower'}_${species}_bloom.phone.glb`;
        if (manifest && !manifest.models[`flower_${species}_bloom`]?.phone) {
            console.log(`${species}: no phone tier in the manifest`);
            continue;
        }
        const bytes = dir ? new Uint8Array(readFileSync(join(dir, `flower_${species}_bloom.phone.glb`))) : await fetchBytes(`${base}/${file}?v=${bust}`);
        const { bounds, fileFaults, tree } = measure(species, file, bytes);
        rows[species] = bounds;
        const current = flowerPoseFor(species, pack);
        const poseFaults = flowerPoseFaults(bounds, current);
        const suggested = suggest(species, bounds);
        const suggestedFaults = flowerPoseFaults(bounds, suggested);
        console.log(`\n${species} (${bytes.byteLength} bytes): ${tree}`);
        for (const head of bounds.heads) {
            const ys = head.yz.map(([y]) => y);
            const zs = head.yz.map(([, z]) => z);
            console.log(`  ${head.name}: pivot ${head.pivot.join(', ')}; x ${head.x.join('..')}, y ${r3(Math.min(...ys))}..${r3(Math.max(...ys))}, ` +
                `z ${r3(Math.min(...zs))}..${r3(Math.max(...zs))} head-local; stem tip ${head.stemTip}, gap ${head.stemGap}`);
        }
        console.log(`  pose now ${JSON.stringify(current)}: ${poseFaults.length ? poseFaults.join('; ') : 'fits'}`);
        console.log(`  suggested ${JSON.stringify(suggested)}${suggestedFaults.length ? `: STILL ${suggestedFaults.join('; ')}` : ''}`);
        const swayFaults = flowerSwayFaults(bounds, current, head => flowerLeanRange(species, head, pack));
        const lean: Record<string, readonly [number, number]> = {};
        for (const head of bounds.heads) {
            const widest = widestLeanRange(bounds, current, head.name);
            if (widest[0] !== FLOWER_LEAN_DEFAULT[0] || widest[1] !== FLOWER_LEAN_DEFAULT[1]) lean[head.name] = widest;
        }
        const leanNow = JSON.stringify((pack ? PACK_LEAN_ROWS : FLOWER_LEAN_ROWS)[species] ?? {});
        const leanWidest = JSON.stringify(lean);
        console.log(`  sway now ${leanNow}: ${swayFaults.length ? swayFaults.join('; ') : 'fits'}${leanNow === leanWidest ? '' : `; widest ${leanWidest}`}`);
        if (swayFaults.length) faulty++;
        for (const fault of fileFaults) console.log(`  file: ${fault}`);
        if (poseFaults.length) faulty++;
    }
    const sproutFile = `${pack ? 'plant' : 'models/flower'}_sprout.phone.glb`;
    const sproutBytes = dir ? new Uint8Array(readFileSync(join(dir, 'flower_sprout.phone.glb'))) : await fetchBytes(`${base}/${sproutFile}?v=${bust}`);
    const sprout = measurePlant(sproutFile, sproutBytes);
    const sproutFaults = sproutSwayFaults(sprout, FLOWER_LEAN_DEFAULT);
    console.log(`\nsprout (${sproutBytes.byteLength} bytes): x ${Math.min(...sprout.xy.map(p => p[0]))}..${Math.max(...sprout.xy.map(p => p[0]))}, ` +
        `top ${Math.max(...sprout.xy.map(p => p[1]))}, z ${sprout.z.join('..')}; sway ${sproutFaults.length ? sproutFaults.join('; ') : 'fits'}`);
    if (sproutFaults.length) faulty++;
    console.log(`\n${faulty} species' pose or sway rows do not fit their file.`);
    if (write) {
        const text = render(rows, sprout, new Date().toISOString().slice(0, 10));
        const out = pack ? OUT.replace('flower-model-bounds', 'pack-flower-bounds') : OUT;
        writeFileSync(out, pack ? packed(text) : text);
        console.log(`wrote ${out}`);
    }
}

await main();
