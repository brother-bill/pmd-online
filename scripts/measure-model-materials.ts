/**
 * Audit every shipped 3D model's material response, albedo and texel
 * density against the room and camp surfaces around it (#4819's look
 * review, `docs/implementation/3d-look/model-materials.md`).
 *
 * For every `status: 'shipped'` row of `MODEL_REGISTRY`, at each tier the
 * CDN's `models/manifest.json` lists for it, it reads:
 *
 *  - each material's type, `metallicFactor` and `roughnessFactor` (glTF's
 *    defaults, 1 and 1, when the file leaves them out), and whether it has
 *    a metallic-roughness, normal, emissive or occlusion map;
 *  - its base color texture's mean sRGB luminance (Rec. 709 weights on the
 *    encoded values) and HSV saturation, and the share of near-black and
 *    near-white texels, over the texels the mesh's UVs actually cover (an
 *    atlas's unused gutter is not albedo anyone sees);
 *  - a baked-light tell: albedo luminance, sampled at each vertex's UV,
 *    against that vertex's world normal Y. Paint lit from above reads
 *    brighter on what faces up; real albedo has no reason to;
 *  - texel density: texture px per world unit at the size the model stands
 *    at, `sqrt(UV area in px² / world area)`. The size is the row's
 *    `scale`, or for a `fitted` row the room's fit to its piece's footprint
 *    (`furniture3dFit`, the piece at rot 0).
 *
 * The workspace has no sharp or glTF tooling: the GLB's JSON and binary
 * chunks are parsed here, and the images are decoded by Chromium
 * (Playwright, as the probes do) from a loopback server this script runs.
 * Everything past the decode is a pure function `measure-model-materials.spec.ts`
 * runs on a tiny GLB it builds itself. No spec fetches the CDN.
 *
 * Run (from apps/pmd-online):
 *   pnpm run measure:model-materials             # report only
 *   pnpm run measure:model-materials -- --write  # and rewrite the review file's table and its JSON
 *   pnpm run measure:model-materials -- --dir /tmp/glbs   # local files instead (named as on the CDN)
 *   pnpm run measure:model-materials -- --only bed,anvil  # a few rows
 *   pnpm run measure:model-materials -- --only bed --write  # re-measure a few rows into the last full run
 *
 * The manifest and the files are asked for with a fresh `?v=`: a bare URL
 * can come back as the CDN's copy from before the last upload.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { FISHING_3D } from '../src/app/features/fishing/config/fishing-3d.config.ts';
import { CAMP_3D } from '../src/app/features/home/config/camp-3d.config.ts';
import { furniture3dFitRow } from '../src/app/features/home/config/furniture-3d-fit.config.ts';
import { furniture3dTopWorld } from '../src/app/features/home/config/furniture-3d-heights.config.ts';
import { FURNITURE_3D_FIT, furniture3dFit } from '../src/app/features/home/lib/furniture-3d-fit.ts';
import { getFurnitureDef } from '../src/app/shared/config/furniture-registry.ts';
import { HOME_3D } from '../src/app/shared/config/home-3d.config.ts';
import { MODEL_REGISTRY, modelFilePath, type ModelRow, type ModelTier } from '../src/app/shared/config/model-registry.ts';
import { MODEL_MANIFEST_PATH, MODEL_TIER_ORDER, parseModelManifest } from '../src/app/shared/lib/graphics/model-tiers.ts';
import { CELL_PX } from '../src/app/shared/lib/home-draw/furniture-draw.ts';

const CDN = 'https://assets.tahatime.com';
const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));
export const REVIEW_FILE = join(APP_ROOT, 'docs/implementation/3d-look/model-materials.md');
export const REVIEW_JSON = join(APP_ROOT, 'docs/implementation/3d-look/model-materials.json');
/** The review file's generated section sits between these two lines; the reading around it is hand-written. */
export const TABLE_BEGIN = '<!-- measure:model-materials:begin -->';
export const TABLE_END = '<!-- measure:model-materials:end -->';

// ---------------------------------------------------------------------------
// Thresholds. Each is a reading rule, written down here so the table and the
// review file say the same thing.
// ---------------------------------------------------------------------------

/**
 * The usual PBR albedo range is sRGB 30..240: darker than charcoal or
 * brighter than fresh snow is light (or shadow) painted into the color.
 */
export const NEAR_BLACK_LUMA = 30 / 255;
export const NEAR_WHITE_LUMA = 240 / 255;
/** A vertex faces up (or down) when its world normal's Y is past this. */
export const FACING_Y = 0.5;
/**
 * The baked-light tell: luminance correlates with normal Y at r ≥ `r`, and
 * what faces up is at least `upOverDown` as bright as what faces down,
 * with at least `minDownShare` of the area facing down so the ratio means
 * something. `likelyR` alone, without the ratio, is "possible".
 */
export const BAKED = { r: 0.3, upOverDown: 1.3, minDownShare: 0.03, possibleR: 0.15 } as const;
/** Texel density out of step: below `low` or above `high` times the median model's at the same tier. */
export const DENSITY_SPREAD = { low: 0.5, high: 2 } as const;

/** The surfaces the models stand among, in texture px (or color samples) per world unit. */
export const SURFACE_DENSITY = {
    /** A room's floor and walls: the style's pictures at `CELL_PX` art px a `cellWorld` cell. */
    roomArt: CELL_PX / HOME_3D.cellWorld,
    /** The room's corner-occlusion map, `texelsPerCell` to a cell. */
    roomOcclusion: HOME_3D.surfaces.occlusion.texelsPerCell / HOME_3D.cellWorld,
    /** The residents' billboards in the room and the camp. */
    billboardHome: 1 / HOME_3D.worldPerTexel,
    /** The lake's billboards (and its scenery's unit). */
    billboardLake: 1 / FISHING_3D.worldPerTexel,
    /** The camp ground: one vertex color every `texelPx` painting px. */
    campGround: 1 / (CAMP_3D.texelPx * CAMP_3D.worldPerPx),
} as const;

/** A row's reference: the lake's models are sized in lake units, every other in the home's. */
export function referenceDensity(id: string): number {
    return id.startsWith('lake_') ? SURFACE_DENSITY.billboardLake : SURFACE_DENSITY.billboardHome;
}

// ---------------------------------------------------------------------------
// GLB parsing
// ---------------------------------------------------------------------------

type Vec3 = [number, number, number];
type Mat4 = number[];

export interface GltfTextureInfo {
    index: number;
    texCoord?: number;
    extensions?: Record<string, unknown>;
}

export interface GltfMaterial {
    name?: string;
    pbrMetallicRoughness?: {
        baseColorFactor?: number[];
        baseColorTexture?: GltfTextureInfo;
        metallicFactor?: number;
        roughnessFactor?: number;
        metallicRoughnessTexture?: GltfTextureInfo;
    };
    normalTexture?: GltfTextureInfo;
    occlusionTexture?: GltfTextureInfo;
    emissiveTexture?: GltfTextureInfo;
    emissiveFactor?: number[];
    alphaMode?: string;
    doubleSided?: boolean;
    extensions?: Record<string, unknown>;
}

export interface GltfNode {
    children?: number[];
    mesh?: number;
    translation?: Vec3;
    rotation?: [number, number, number, number];
    scale?: Vec3;
    matrix?: Mat4;
}

export interface GltfPrimitive {
    attributes: Record<string, number>;
    indices?: number;
    material?: number;
    mode?: number;
    extensions?: Record<string, unknown>;
}

export interface GltfAccessor {
    bufferView?: number;
    byteOffset?: number;
    componentType: number;
    normalized?: boolean;
    count: number;
    type: string;
    sparse?: unknown;
}

export interface Gltf {
    asset?: { version?: string; generator?: string };
    extensionsUsed?: string[];
    scene?: number;
    scenes?: { nodes?: number[] }[];
    nodes?: GltfNode[];
    meshes?: { primitives: GltfPrimitive[] }[];
    accessors?: GltfAccessor[];
    bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[];
    buffers?: { byteLength: number; uri?: string }[];
    materials?: GltfMaterial[];
    textures?: { source?: number; sampler?: number; extensions?: Record<string, { source?: number }> }[];
    images?: { bufferView?: number; mimeType?: string; uri?: string }[];
}

export interface Glb {
    readonly gltf: Gltf;
    readonly bin: Uint8Array | null;
}

const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

/** A GLB's two chunks: its JSON, parsed, and its binary chunk (null when it has none). */
export function parseGlb(bytes: Uint8Array): Glb {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.byteLength < 20 || view.getUint32(0, true) !== GLB_MAGIC) throw new Error('not a GLB');
    if (view.getUint32(4, true) !== 2) throw new Error(`GLB version ${view.getUint32(4, true)}, not 2`);
    const length = Math.min(view.getUint32(8, true), bytes.byteLength);
    let gltf: Gltf | null = null;
    let bin: Uint8Array | null = null;
    for (let at = 12; at + 8 <= length;) {
        const chunkLength = view.getUint32(at, true);
        const type = view.getUint32(at + 4, true);
        const body = bytes.subarray(at + 8, at + 8 + chunkLength);
        if (type === CHUNK_JSON) gltf = JSON.parse(new TextDecoder().decode(body)) as Gltf;
        else if (type === CHUNK_BIN && !bin) bin = body;
        at += 8 + chunkLength;
    }
    if (!gltf) throw new Error('a GLB without a JSON chunk');
    return { gltf, bin };
}

function bufferViewBytes(glb: Glb, index: number): { bytes: Uint8Array; stride: number | undefined } {
    const view = glb.gltf.bufferViews?.[index];
    if (!view) throw new Error(`no bufferView ${index}`);
    const buffer = glb.gltf.buffers?.[view.buffer];
    if (view.buffer !== 0 || !glb.bin || buffer?.uri !== undefined) throw new Error('only the GLB\'s own binary chunk is read');
    const start = view.byteOffset ?? 0;
    return { bytes: glb.bin.subarray(start, start + view.byteLength), stride: view.byteStride };
}

const COMPONENTS: Readonly<Record<string, number>> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const COMPONENT_BYTES: Readonly<Record<number, number>> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };

/** An accessor's values as floats, `size` a row: strides, every component type and `normalized` honored. */
export function readAccessor(glb: Glb, index: number): { size: number; count: number; values: Float64Array } {
    const accessor = glb.gltf.accessors?.[index];
    if (!accessor) throw new Error(`no accessor ${index}`);
    if (accessor.sparse) throw new Error('sparse accessors are not read');
    const size = COMPONENTS[accessor.type];
    const width = COMPONENT_BYTES[accessor.componentType];
    if (!size || !width) throw new Error(`accessor ${index}: ${accessor.type} of ${accessor.componentType}`);
    const values = new Float64Array(accessor.count * size);
    if (accessor.bufferView === undefined) return { size, count: accessor.count, values };
    const { bytes, stride } = bufferViewBytes(glb, accessor.bufferView);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const step = stride ?? size * width;
    const base = accessor.byteOffset ?? 0;
    const normalized = accessor.normalized === true;
    for (let i = 0; i < accessor.count; i++) {
        for (let k = 0; k < size; k++) {
            const at = base + i * step + k * width;
            let value: number;
            switch (accessor.componentType) {
                case 5120: value = view.getInt8(at); if (normalized) value = Math.max(value / 127, -1); break;
                case 5121: value = view.getUint8(at); if (normalized) value /= 255; break;
                case 5122: value = view.getInt16(at, true); if (normalized) value = Math.max(value / 32767, -1); break;
                case 5123: value = view.getUint16(at, true); if (normalized) value /= 65535; break;
                case 5125: value = view.getUint32(at, true); break;
                default: value = view.getFloat32(at, true);
            }
            values[i * size + k] = value;
        }
    }
    return { size, count: accessor.count, values };
}

/** A texture's image index: its `source`, or the one an image-format extension names. */
export function textureSource(gltf: Gltf, textureIndex: number): number | null {
    const texture = gltf.textures?.[textureIndex];
    if (!texture) return null;
    if (texture.source !== undefined) return texture.source;
    for (const ext of ['EXT_texture_webp', 'KHR_texture_basisu', 'EXT_texture_avif']) {
        const source = texture.extensions?.[ext]?.source;
        if (source !== undefined) return source;
    }
    return null;
}

/** An embedded image's bytes and type. */
export function imageBytes(glb: Glb, imageIndex: number): { bytes: Uint8Array; mimeType: string } {
    const image = glb.gltf.images?.[imageIndex];
    if (!image || image.bufferView === undefined) throw new Error(`image ${imageIndex} is not embedded`);
    return { bytes: bufferViewBytes(glb, image.bufferView).bytes, mimeType: image.mimeType ?? 'application/octet-stream' };
}

// ---------------------------------------------------------------------------
// Scene geometry
// ---------------------------------------------------------------------------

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

/** The inverse transpose of a matrix's upper 3×3, row-major: what carries a normal. */
function normalMatrix(m: Mat4): number[] {
    const a = m[0], b = m[4], c = m[8];
    const d = m[1], e = m[5], f = m[9];
    const g = m[2], h = m[6], i = m[10];
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    const det = a * A + b * B + c * C;
    if (Math.abs(det) < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
    // The cofactor matrix over the determinant is the inverse's transpose.
    return [
        A / det, B / det, C / det,
        -(b * i - c * h) / det, (a * i - c * g) / det, -(a * h - b * g) / det,
        (b * f - c * e) / det, -(a * f - c * d) / det, (a * e - b * d) / det,
    ];
}

/** One triangle primitive, its positions and normals in the scene's units (file units, node transforms applied). */
export interface ScenePrimitive {
    readonly material: number | null;
    readonly positions: Float64Array;
    readonly normals: Float64Array | null;
    /** Keyed by `TEXCOORD_<n>`'s n. */
    readonly uvs: ReadonlyMap<number, Float64Array>;
    readonly triangles: Uint32Array;
}

/** Every triangle primitive in the default scene, through its node's world matrix. Points, lines and strips are counted and skipped. */
export function scenePrimitives(glb: Glb): { primitives: ScenePrimitive[]; skipped: number } {
    const { gltf } = glb;
    const primitives: ScenePrimitive[] = [];
    let skipped = 0;
    const visit = (index: number, parent: Mat4): void => {
        const node = gltf.nodes?.[index];
        if (!node) return;
        const m = multiply(parent, localMatrix(node));
        if (node.mesh !== undefined) {
            const n = normalMatrix(m);
            for (const primitive of gltf.meshes?.[node.mesh]?.primitives ?? []) {
                if ((primitive.mode ?? 4) !== 4 || primitive.extensions?.['KHR_draco_mesh_compression']) {
                    skipped++;
                    continue;
                }
                const position = readAccessor(glb, primitive.attributes['POSITION']);
                const positions = new Float64Array(position.count * 3);
                for (let v = 0; v < position.count; v++) {
                    const x = position.values[v * 3], y = position.values[v * 3 + 1], z = position.values[v * 3 + 2];
                    positions[v * 3] = m[0] * x + m[4] * y + m[8] * z + m[12];
                    positions[v * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
                    positions[v * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
                }
                let normals: Float64Array | null = null;
                if (primitive.attributes['NORMAL'] !== undefined) {
                    const normal = readAccessor(glb, primitive.attributes['NORMAL']);
                    normals = new Float64Array(normal.count * 3);
                    for (let v = 0; v < normal.count; v++) {
                        const x = normal.values[v * 3], y = normal.values[v * 3 + 1], z = normal.values[v * 3 + 2];
                        const nx = n[0] * x + n[1] * y + n[2] * z;
                        const ny = n[3] * x + n[4] * y + n[5] * z;
                        const nz = n[6] * x + n[7] * y + n[8] * z;
                        const len = Math.hypot(nx, ny, nz) || 1;
                        normals[v * 3] = nx / len;
                        normals[v * 3 + 1] = ny / len;
                        normals[v * 3 + 2] = nz / len;
                    }
                }
                const uvs = new Map<number, Float64Array>();
                for (const [name, accessor] of Object.entries(primitive.attributes)) {
                    const set = /^TEXCOORD_(\d+)$/.exec(name);
                    if (set) uvs.set(Number(set[1]), readAccessor(glb, accessor).values);
                }
                let triangles: Uint32Array;
                if (primitive.indices !== undefined) {
                    const indices = readAccessor(glb, primitive.indices).values;
                    triangles = Uint32Array.from(indices.subarray(0, indices.length - (indices.length % 3)));
                } else {
                    triangles = new Uint32Array(position.count - (position.count % 3)).map((_, i) => i);
                }
                primitives.push({ material: primitive.material ?? null, positions, normals, uvs, triangles });
            }
        }
        for (const child of node.children ?? []) visit(child, m);
    };
    const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const scene = gltf.scenes?.[gltf.scene ?? 0];
    const roots = scene?.nodes ?? (gltf.nodes ?? []).map((_, i) => i);
    for (const root of roots) visit(root, identity);
    return { primitives, skipped };
}

/** The box round every primitive, in scene units. */
export function sceneBounds(primitives: readonly ScenePrimitive[]): { min: Vec3; max: Vec3 } {
    const min: Vec3 = [Infinity, Infinity, Infinity];
    const max: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (const primitive of primitives) {
        for (let v = 0; v < primitive.positions.length; v += 3) {
            for (let k = 0; k < 3; k++) {
                min[k] = Math.min(min[k], primitive.positions[v + k]);
                max[k] = Math.max(max[k], primitive.positions[v + k]);
            }
        }
    }
    return { min, max };
}

// ---------------------------------------------------------------------------
// Statistics (pure: a decoded image is width, height and RGBA bytes)
// ---------------------------------------------------------------------------

export interface DecodedImage {
    readonly width: number;
    readonly height: number;
    /** RGBA, 8 bits a channel, row 0 at the top (glTF's v = 0), straight alpha. */
    readonly data: Uint8Array | Uint8ClampedArray;
}

/** Rec. 709 weights on the sRGB-encoded values, 0..1: the luminance a picture reads as. */
export function srgbLuma(r: number, g: number, b: number): number {
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** HSV saturation, 0..1. */
export function saturation(r: number, g: number, b: number): number {
    const max = Math.max(r, g, b);
    return max === 0 ? 0 : (max - Math.min(r, g, b)) / max;
}

const wrap = (value: number, size: number): number => ((value % size) + size) % size;

/**
 * The texels a set of UV triangles covers, one byte a texel (1 covered):
 * every texel whose center falls inside a triangle, and for a triangle
 * too thin to hold a center, the texel under its centroid. UVs past 0..1
 * wrap, as a repeat sampler does.
 */
export function uvCoverage(width: number, height: number, uv: Float64Array, triangles: Uint32Array, into?: Uint8Array): Uint8Array {
    const mask = into ?? new Uint8Array(width * height);
    for (let t = 0; t < triangles.length; t += 3) {
        const a = triangles[t], b = triangles[t + 1], c = triangles[t + 2];
        const ax = uv[a * 2] * width, ay = uv[a * 2 + 1] * height;
        const bx = uv[b * 2] * width, by = uv[b * 2 + 1] * height;
        const cx = uv[c * 2] * width, cy = uv[c * 2 + 1] * height;
        const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        const x0 = Math.floor(Math.min(ax, bx, cx)), x1 = Math.ceil(Math.max(ax, bx, cx));
        const y0 = Math.floor(Math.min(ay, by, cy)), y1 = Math.ceil(Math.max(ay, by, cy));
        let hit = false;
        if (area !== 0 && (x1 - x0) * (y1 - y0) <= width * height) {
            const sign = area > 0 ? 1 : -1;
            for (let y = y0; y < y1; y++) {
                const py = y + 0.5;
                for (let x = x0; x < x1; x++) {
                    const px = x + 0.5;
                    const w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) * sign;
                    const w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) * sign;
                    const w2 = ((ax - px) * (by - py) - (ay - py) * (bx - px)) * sign;
                    if (w0 >= 0 && w1 >= 0 && w2 >= 0) {
                        mask[wrap(y, height) * width + wrap(x, width)] = 1;
                        hit = true;
                    }
                }
            }
        }
        if (!hit) {
            const x = Math.floor((ax + bx + cx) / 3), y = Math.floor((ay + by + cy) / 3);
            mask[wrap(y, height) * width + wrap(x, width)] = 1;
        }
    }
    return mask;
}

export interface TextureStats {
    readonly width: number;
    readonly height: number;
    /** The share of the texture's texels the UVs cover. */
    readonly coverage: number;
    readonly meanLuma: number;
    readonly meanSaturation: number;
    readonly nearBlack: number;
    readonly nearWhite: number;
}

/** Albedo statistics over the texels `mask` marks (every texel with no mask, or an empty one). */
export function textureStats(image: DecodedImage, mask: Uint8Array | null): TextureStats {
    const total = image.width * image.height;
    let covered = 0;
    if (mask) for (let i = 0; i < total; i++) covered += mask[i];
    const useMask = mask !== null && covered > 0;
    let count = 0, luma = 0, sat = 0, black = 0, white = 0;
    for (let i = 0; i < total; i++) {
        if (useMask && !mask[i]) continue;
        const r = image.data[i * 4], g = image.data[i * 4 + 1], b = image.data[i * 4 + 2];
        const y = srgbLuma(r, g, b);
        luma += y;
        sat += saturation(r, g, b);
        if (y < NEAR_BLACK_LUMA) black++;
        if (y > NEAR_WHITE_LUMA) white++;
        count++;
    }
    const per = count || 1;
    return {
        width: image.width,
        height: image.height,
        coverage: useMask ? covered / total : mask ? 0 : 1,
        meanLuma: luma / per,
        meanSaturation: sat / per,
        nearBlack: black / per,
        nearWhite: white / per,
    };
}

/** The image's luminance at (u, v), bilinear, repeat-wrapped, texel centers at half-integers as a GPU samples. */
export function sampleLuma(image: DecodedImage, u: number, v: number): number {
    const x = u * image.width - 0.5, y = v * image.height - 0.5;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const at = (tx: number, ty: number): number => {
        const i = (wrap(ty, image.height) * image.width + wrap(tx, image.width)) * 4;
        return srgbLuma(image.data[i], image.data[i + 1], image.data[i + 2]);
    };
    const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
    const bottom = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
    return top * (1 - fy) + bottom * fy;
}

/** One vertex's say in the baked-light tell: its normal's Y, the albedo under its UV, and its share of the surface. */
export interface LightSample {
    readonly normalY: number;
    readonly luma: number;
    readonly weight: number;
}

export interface BakedLightTell {
    /** Area-weighted Pearson correlation of luminance against normal Y. */
    readonly r: number;
    /** Least-squares slope, luminance per unit of normal Y. */
    readonly slope: number;
    readonly upLuma: number | null;
    readonly sideLuma: number | null;
    readonly downLuma: number | null;
    /** The share of the area facing up and facing down. */
    readonly upShare: number;
    readonly downShare: number;
    readonly verdict: 'baked' | 'possible' | 'none';
}

/** The baked-light tell over a model's vertex samples (`BAKED` decides the verdict). */
export function bakedLightTell(samples: readonly LightSample[]): BakedLightTell | null {
    let sw = 0, sx = 0, sy = 0;
    for (const s of samples) {
        sw += s.weight;
        sx += s.weight * s.normalY;
        sy += s.weight * s.luma;
    }
    if (!(sw > 0)) return null;
    const mx = sx / sw, my = sy / sw;
    let cxx = 0, cyy = 0, cxy = 0;
    const bands = { up: [0, 0], side: [0, 0], down: [0, 0] };
    for (const s of samples) {
        const dx = s.normalY - mx, dy = s.luma - my;
        cxx += s.weight * dx * dx;
        cyy += s.weight * dy * dy;
        cxy += s.weight * dx * dy;
        const band = s.normalY > FACING_Y ? bands.up : s.normalY < -FACING_Y ? bands.down : bands.side;
        band[0] += s.weight * s.luma;
        band[1] += s.weight;
    }
    const r = cxx > 0 && cyy > 0 ? cxy / Math.sqrt(cxx * cyy) : 0;
    const slope = cxx > 0 ? cxy / cxx : 0;
    const mean = (band: number[]): number | null => (band[1] > 0 ? band[0] / band[1] : null);
    const upLuma = mean(bands.up), downLuma = mean(bands.down);
    const downShare = bands.down[1] / sw;
    const ratioHolds = upLuma !== null && downLuma !== null && downShare >= BAKED.minDownShare
        && upLuma >= downLuma * BAKED.upOverDown;
    const verdict = r >= BAKED.r && ratioHolds ? 'baked' : r >= BAKED.possibleR ? 'possible' : 'none';
    return { r, slope, upLuma, sideLuma: mean(bands.side), downLuma, upShare: bands.up[1] / sw, downShare, verdict };
}

/** Texture px per world unit: the UV area in px² over the world area, square-rooted. */
export function texelDensity(uvPxArea: number, worldArea: number): number | null {
    return worldArea > 0 && uvPxArea > 0 ? Math.sqrt(uvPxArea / worldArea) : null;
}

// ---------------------------------------------------------------------------
// One file
// ---------------------------------------------------------------------------

export type MaterialType = 'metal-rough' | 'unlit' | 'spec-gloss';

export interface MaterialFacts {
    readonly name: string;
    readonly type: MaterialType;
    /** As the file has it, or glTF's default (1) when it leaves it out. */
    readonly metallic: number;
    readonly roughness: number;
    readonly baseColorFactor: readonly number[];
    readonly maps: { readonly baseColor: boolean; readonly metallicRoughness: boolean; readonly normal: boolean; readonly emissive: boolean; readonly occlusion: boolean };
    readonly emissiveFactor: readonly number[];
    readonly alphaMode: string;
    readonly extensions: readonly string[];
}

export function materialFacts(material: GltfMaterial | undefined, index: number): MaterialFacts {
    const pbr = material?.pbrMetallicRoughness;
    const extensions = Object.keys(material?.extensions ?? {});
    const type: MaterialType = extensions.includes('KHR_materials_unlit') ? 'unlit'
        : extensions.includes('KHR_materials_pbrSpecularGlossiness') ? 'spec-gloss' : 'metal-rough';
    return {
        name: material?.name ?? (material ? `material ${index}` : 'glTF default'),
        type,
        metallic: pbr?.metallicFactor ?? 1,
        roughness: pbr?.roughnessFactor ?? 1,
        baseColorFactor: pbr?.baseColorFactor ?? [1, 1, 1, 1],
        maps: {
            baseColor: pbr?.baseColorTexture !== undefined,
            metallicRoughness: pbr?.metallicRoughnessTexture !== undefined,
            normal: material?.normalTexture !== undefined,
            emissive: material?.emissiveTexture !== undefined,
            occlusion: material?.occlusionTexture !== undefined,
        },
        emissiveFactor: material?.emissiveFactor ?? [0, 0, 0],
        alphaMode: material?.alphaMode ?? 'OPAQUE',
        extensions,
    };
}

/**
 * What a metallic-roughness map does, over the texels the UVs cover: its
 * green (roughness) and blue (metalness) channels' means, 0..1, times the
 * material's factors, so `metallic` is the metalness the renderer applies.
 */
export interface MetalRoughStats {
    readonly roughness: number;
    readonly metallic: number;
    /** The share of covered texels the renderer treats as metal (effective metalness ≥ 0.5). */
    readonly metalShare: number;
}

/** A metallic-roughness map's effect, its channels scaled by the material's factors. */
export function metalRoughStats(image: DecodedImage, mask: Uint8Array | null, factors: { readonly metallic: number; readonly roughness: number }): MetalRoughStats {
    const total = image.width * image.height;
    let covered = 0;
    if (mask) for (let i = 0; i < total; i++) covered += mask[i];
    const useMask = mask !== null && covered > 0;
    let count = 0, rough = 0, metal = 0, metalTexels = 0;
    for (let i = 0; i < total; i++) {
        if (useMask && !mask[i]) continue;
        const r = (image.data[i * 4 + 1] / 255) * factors.roughness;
        const m = (image.data[i * 4 + 2] / 255) * factors.metallic;
        rough += r;
        metal += m;
        if (m >= 0.5) metalTexels++;
        count++;
    }
    const per = count || 1;
    return { roughness: rough / per, metallic: metal / per, metalShare: metalTexels / per };
}

export interface MaterialMeasure extends MaterialFacts {
    readonly triangles: number;
    readonly texture: (TextureStats & { readonly mimeType: string }) | null;
    /** Its metallic-roughness map's effect; null (or absent, in a file measured before it was read) with no map. */
    readonly metalRough?: MetalRoughStats | null;
    readonly baked: BakedLightTell | null;
    /** Texture px per world unit at the model's standing scale; null with no base color texture. */
    readonly density: number | null;
    readonly worldArea: number;
}

export interface FileMeasure {
    readonly triangles: number;
    readonly skippedPrimitives: number;
    readonly extensionsUsed: readonly string[];
    /** The model's box size in file units. */
    readonly size: Vec3;
    /** World units per file unit, as it stands. */
    readonly standScale: number;
    readonly materials: readonly MaterialMeasure[];
}

/** The base color image of each material that has one, by material. */
export function baseColorImages(glb: Glb): Map<number, number> {
    const out = new Map<number, number>();
    (glb.gltf.materials ?? []).forEach((material, index) => {
        const info = material.pbrMetallicRoughness?.baseColorTexture;
        const image = info ? textureSource(glb.gltf, info.index) : null;
        if (image !== null) out.set(index, image);
    });
    return out;
}

/** Every image `measureGlb` reads: each material's base color and metallic-roughness maps. */
export function imagesToDecode(glb: Glb): Set<number> {
    const out = new Set(baseColorImages(glb).values());
    for (const material of glb.gltf.materials ?? []) {
        const info = material.pbrMetallicRoughness?.metallicRoughnessTexture;
        const image = info ? textureSource(glb.gltf, info.index) : null;
        if (image !== null) out.add(image);
    }
    return out;
}

/**
 * Measure a parsed GLB: `images` holds every image `imagesToDecode` names,
 * decoded, and `standScale` turns the file's units into
 * the world units it stands at, given its box (a row's `scale`, or a fit).
 */
export function measureGlb(glb: Glb, images: ReadonlyMap<number, DecodedImage>, standScale: (size: Vec3) => number): FileMeasure {
    const { primitives, skipped } = scenePrimitives(glb);
    const box = sceneBounds(primitives);
    const size: Vec3 = primitives.length ? [box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]] : [0, 0, 0];
    const scale = standScale(size);
    const materialIds = [...new Set(primitives.map(p => p.material ?? -1))].sort((a, b) => a - b);
    const materials = materialIds.map(id => {
        const material = id >= 0 ? glb.gltf.materials?.[id] : undefined;
        const facts = materialFacts(material, id);
        const info = material?.pbrMetallicRoughness?.baseColorTexture;
        const imageIndex = info ? textureSource(glb.gltf, info.index) : null;
        const image = imageIndex !== null ? images.get(imageIndex) ?? null : null;
        const set = info?.texCoord ?? 0;
        const mask = image ? new Uint8Array(image.width * image.height) : null;
        const samples: LightSample[] = [];
        let uvPxArea = 0, worldArea = 0, triangles = 0;
        for (const primitive of primitives.filter(p => (p.material ?? -1) === id)) {
            const { positions, normals, triangles: tris } = primitive;
            const uv = primitive.uvs.get(set) ?? null;
            const vertexWeight = new Float64Array(positions.length / 3);
            for (let t = 0; t < tris.length; t += 3) {
                const a = tris[t] * 3, b = tris[t + 1] * 3, c = tris[t + 2] * 3;
                const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
                const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
                const area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2 * scale * scale;
                worldArea += area;
                for (const v of [tris[t], tris[t + 1], tris[t + 2]]) vertexWeight[v] += area / 3;
                if (uv && image) {
                    const ia = tris[t] * 2, ib = tris[t + 1] * 2, ic = tris[t + 2] * 2;
                    const du1 = (uv[ib] - uv[ia]) * image.width, dv1 = (uv[ib + 1] - uv[ia + 1]) * image.height;
                    const du2 = (uv[ic] - uv[ia]) * image.width, dv2 = (uv[ic + 1] - uv[ia + 1]) * image.height;
                    uvPxArea += Math.abs(du1 * dv2 - dv1 * du2) / 2;
                }
            }
            triangles += tris.length / 3;
            if (uv && image && mask) uvCoverage(image.width, image.height, uv, tris, mask);
            if (uv && image && normals) {
                for (let v = 0; v < vertexWeight.length; v++) {
                    if (vertexWeight[v] > 0) samples.push({ normalY: normals[v * 3 + 1], luma: sampleLuma(image, uv[v * 2], uv[v * 2 + 1]), weight: vertexWeight[v] });
                }
            }
        }
        const texture = image && mask ? { ...textureStats(image, mask), mimeType: imageIndex !== null ? glb.gltf.images?.[imageIndex]?.mimeType ?? '' : '' } : null;
        const mrInfo = material?.pbrMetallicRoughness?.metallicRoughnessTexture;
        const mrIndex = mrInfo ? textureSource(glb.gltf, mrInfo.index) : null;
        const mrImage = mrIndex !== null ? images.get(mrIndex) ?? null : null;
        let metalRough: MetalRoughStats | null = null;
        if (mrInfo && mrImage) {
            const mrMask = new Uint8Array(mrImage.width * mrImage.height);
            for (const primitive of primitives.filter(p => (p.material ?? -1) === id)) {
                const uv = primitive.uvs.get(mrInfo.texCoord ?? 0);
                if (uv) uvCoverage(mrImage.width, mrImage.height, uv, primitive.triangles, mrMask);
            }
            metalRough = metalRoughStats(mrImage, mrMask, facts);
        }
        return {
            ...facts,
            triangles,
            texture,
            metalRough,
            baked: samples.length ? bakedLightTell(samples) : null,
            density: image ? texelDensity(uvPxArea, worldArea) : null,
            worldArea,
        };
    });
    return {
        triangles: materials.reduce((sum, m) => sum + m.triangles, 0),
        skippedPrimitives: skipped,
        extensionsUsed: glb.gltf.extensionsUsed ?? [],
        size,
        standScale: scale,
        materials,
    };
}

// ---------------------------------------------------------------------------
// Standing scale
// ---------------------------------------------------------------------------

export type ScaleSource = 'row' | 'fit' | 'fit (surface)' | 'row (no piece)';

/**
 * How big a row's model stands: a row's own `scale`, or for a `fitted` row
 * the room's fit (`furniture3dFit`, with its fit row's `scale` and
 * `heightCells`) to its piece at rot 0. The piece's
 * picture height is its `art` box (or its footprint), as `home3dPiece`
 * reads a card's; a surface piece fills `surfaceFill` of one cell.
 */
export function standScaleFor(id: string, row: ModelRow): { source: ScaleSource; scale: (size: Vec3) => number } {
    if (!row.fitted) return { source: 'row', scale: () => row.scale };
    const def = getFurnitureDef(id);
    if (!def) return { source: 'row (no piece)', scale: () => row.scale };
    const perPx = HOME_3D.cellWorld / CELL_PX;
    const surface = def.layer === 'surface';
    const side = HOME_3D.cellWorld * (FURNITURE_3D_FIT.surfaceFill / FURNITURE_3D_FIT.footprintFill);
    const topH = surface ? undefined : furniture3dTopWorld(def);
    const spot = {
        w: surface ? side : def.footprint.w * HOME_3D.cellWorld,
        d: surface ? side : def.footprint.h * HOME_3D.cellWorld,
        maxH: (def.art?.h ?? def.footprint.h * CELL_PX) * perPx,
        ...(topH !== undefined ? { topH } : {}),
    };
    return {
        source: surface ? 'fit (surface)' : 'fit',
        scale: size => (size[0] > 0 && size[2] > 0 ? furniture3dFit({ x: size[0], y: size[1], z: size[2] }, spot, furniture3dFitRow(id)).scale : row.scale),
    };
}

// ---------------------------------------------------------------------------
// The report
// ---------------------------------------------------------------------------

export interface ModelMeasure {
    readonly id: string;
    readonly scaleSource: ScaleSource;
    readonly tiers: Partial<Record<ModelTier, FileMeasure & { readonly bytes: number }>>;
    readonly errors: readonly string[];
}

const pct = (value: number): string => `${(value * 100).toFixed(value < 0.1 && value > 0 ? 1 : 0)}%`;
const num = (value: number | null | undefined, digits = 2): string => (value === null || value === undefined ? '—' : value.toFixed(digits));

/** A material's one-cell summary: type, metal and roughness, and its maps past the base color. */
export function materialCell(m: MaterialFacts & { readonly metalRough?: MetalRoughStats | null }): string {
    const maps = [m.maps.metallicRoughness && 'MR', m.maps.normal && 'N', m.maps.emissive && 'E', m.maps.occlusion && 'AO'].filter(Boolean);
    const type = m.type === 'metal-rough' ? '' : `${m.type} `;
    const factor = m.baseColorFactor.slice(0, 3).some(c => c !== 1) ? ` ×(${m.baseColorFactor.slice(0, 3).map(c => c.toFixed(2)).join(',')})` : '';
    const emissive = !m.maps.emissive && m.emissiveFactor.some(c => c > 0) ? ' e' : '';
    const short = (value: number): string => value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
    const mr = m.metalRough ? ` (map: m${short(m.metalRough.metallic)} r${short(m.metalRough.roughness)}, ${pct(m.metalRough.metalShare)} metal)` : '';
    return `${type}m${short(m.metallic)} r${short(m.roughness)}${maps.length ? ` +${maps.join('+')}` : ''}${mr}${factor}${emissive}`;
}

function median(values: readonly number[]): number | null {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** The area-weighted density of a file's textured materials. */
export function fileDensity(file: FileMeasure): number | null {
    let area = 0, weighted = 0;
    for (const m of file.materials) {
        if (m.density === null) continue;
        weighted += m.density * m.density * m.worldArea;
        area += m.worldArea;
    }
    return area > 0 ? Math.sqrt(weighted / area) : null;
}

/** The tier a row's stats are read off: desktop, else the largest there is. */
function readTier(model: ModelMeasure): ModelTier | null {
    if (model.tiers.desktop) return 'desktop';
    return [...MODEL_TIER_ORDER].reverse().find(tier => model.tiers[tier]) ?? null;
}

/** The generated section of the review file: the census, the outliers and the full table. */
export function renderReport(models: readonly ModelMeasure[], measured: string): string {
    const lines: string[] = [];
    const medians: Partial<Record<ModelTier, number>> = {};
    for (const tier of MODEL_TIER_ORDER) {
        const value = median(models.flatMap(m => {
            const file = m.tiers[tier];
            const d = file ? fileDensity(file) : null;
            return d !== null ? [d / referenceDensity(m.id)] : [];
        }));
        if (value !== null) medians[tier] = value;
    }
    const files = models.flatMap(m => Object.values(m.tiers));
    const allMaterials = files.flatMap(f => f.materials);
    const census = new Map<string, number>();
    for (const m of allMaterials) census.set(materialCell(m), (census.get(materialCell(m)) ?? 0) + 1);
    const extensions = new Map<string, number>();
    for (const f of files) for (const ext of f.extensionsUsed) extensions.set(ext, (extensions.get(ext) ?? 0) + 1);

    lines.push(`Measured ${measured} by \`pnpm run measure:model-materials\`: ${models.length} shipped rows, ${files.length} files. Do not edit this section by hand; \`-- --write\` rewrites it.`);
    lines.push('');
    lines.push('### Census');
    lines.push('');
    lines.push('| material | materials, every tier of every file |');
    lines.push('|---|---|');
    for (const [cell, count] of [...census].sort((a, b) => b[1] - a[1])) lines.push(`| \`${cell}\` | ${count} |`);
    lines.push('');
    lines.push(`Extensions used: ${[...extensions].map(([ext, count]) => `\`${ext}\` (${count})`).join(', ') || 'none'}.`);
    lines.push('');
    lines.push('Surfaces around the models, texture px (or color samples) per world unit:');
    lines.push('');
    lines.push('| surface | per world unit |');
    lines.push('|---|---|');
    lines.push(`| room floor and walls (\`CELL_PX\` art px a \`HOME_3D.cellWorld\` cell) | ${SURFACE_DENSITY.roomArt} |`);
    lines.push(`| room corner occlusion map (\`surfaces.occlusion.texelsPerCell\`) | ${SURFACE_DENSITY.roomOcclusion} |`);
    lines.push(`| billboards, room and camp (\`1 / HOME_3D.worldPerTexel\`) | ${SURFACE_DENSITY.billboardHome} |`);
    lines.push(`| billboards, lake (\`1 / FISHING_3D.worldPerTexel\`) | ${SURFACE_DENSITY.billboardLake} |`);
    lines.push(`| camp ground, vertex colored (\`1 / (CAMP_3D.texelPx × worldPerPx)\`) | ${SURFACE_DENSITY.campGround} |`);
    lines.push('');
    lines.push('Model density over its reference (32, or 24 for a `lake_` row), median of every row: '
        + MODEL_TIER_ORDER.map(tier => `${tier} ${num(medians[tier] ?? null, 1)}×`).join(', ') + '.');
    lines.push('');

    const bakedRows = models.filter(m => {
        const tier = readTier(m);
        return tier && m.tiers[tier]?.materials.some(x => x.baked?.verdict === 'baked');
    });
    const possibleRows = models.filter(m => {
        const tier = readTier(m);
        return tier && !bakedRows.includes(m) && m.tiers[tier]?.materials.some(x => x.baked?.verdict === 'possible');
    });
    lines.push(`### Baked light (read off the desktop tier)`);
    lines.push('');
    lines.push(`- **baked** (r ≥ ${BAKED.r}, up ≥ ${BAKED.upOverDown}× down, ≥ ${pct(BAKED.minDownShare)} of the area facing down), ${bakedRows.length}: ${bakedRows.map(m => `\`${m.id}\``).join(', ') || 'none'}.`);
    lines.push(`- **possible** (r ≥ ${BAKED.possibleR}), ${possibleRows.length}: ${possibleRows.map(m => `\`${m.id}\``).join(', ') || 'none'}.`);
    lines.push('');

    lines.push('### Texel density out of step');
    lines.push('');
    lines.push(`Under ${DENSITY_SPREAD.low}× or over ${DENSITY_SPREAD.high}× the median model's density (over its reference) at any tier, or under its reference (32 px a unit, 24 for a lake row) at any tier, sparsest first:`);
    lines.push('');
    const outliers: { id: string; rel: number; line: string }[] = [];
    for (const m of models) {
        const rels: number[] = [];
        const under: string[] = [];
        const cells: string[] = [];
        for (const tier of MODEL_TIER_ORDER) {
            const file = m.tiers[tier];
            const d = file ? fileDensity(file) : null;
            const mid = medians[tier];
            cells.push(d === null ? '—' : d.toFixed(0));
            if (d === null || !mid) continue;
            rels.push(d / referenceDensity(m.id) / mid);
            if (d < referenceDensity(m.id)) under.push(tier);
        }
        if (!rels.length) continue;
        const out = rels.some(rel => rel < DENSITY_SPREAD.low || rel > DENSITY_SPREAD.high) || under.length > 0;
        if (!out) continue;
        const tier = readTier(m);
        const rel = rels[Math.min(rels.length - 1, 1)];
        const scale = tier ? m.tiers[tier]?.standScale ?? null : null;
        outliers.push({ id: m.id, rel, line: `| \`${m.id}\` | ${num(scale)} | ${cells.join(' | ')} | ${rels.map(r => r.toFixed(2)).join(' / ')} | ${under.join(', ') || '—'} |` });
    }
    if (outliers.length) {
        lines.push('| model | scale | px/u phone | desktop | high | ×median phone / desktop / high | under its reference |');
        lines.push('|---|---|---|---|---|---|---|');
        lines.push(...outliers.sort((a, b) => a.rel - b.rel || a.id.localeCompare(b.id)).map(o => o.line));
    } else {
        lines.push('- none');
    }
    lines.push('');

    const errors = models.filter(m => m.errors.length);
    if (errors.length) {
        lines.push('### Not measured');
        lines.push('');
        for (const m of errors) lines.push(`- \`${m.id}\`: ${m.errors.join('; ')}`);
        lines.push('');
    }

    lines.push('### Every row');
    lines.push('');
    lines.push('Albedo, light and material off the desktop tier; density (texture px per world unit at the standing scale) at all three. '
        + '`cover`: the share of the texture the UVs use. `luma`/`sat`: mean sRGB luminance and saturation over those texels; `black`/`white`: '
        + `the share under sRGB ${Math.round(NEAR_BLACK_LUMA * 255)} or over ${Math.round(NEAR_WHITE_LUMA * 255)}. \`r\`: luminance against normal Y; \`up/down\`: `
        + 'mean luminance facing up over facing down. `scale`: world units per file unit (`fit` for a fitted room row).');
    lines.push('');
    lines.push('| model | scale | tris | material | tex | cover | luma | sat | black | white | r | up/down | light | px/u phone | desktop | high | ×median |');
    lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const m of [...models].sort((a, b) => a.id.localeCompare(b.id))) {
        const tier = readTier(m);
        const file = tier ? m.tiers[tier] : undefined;
        if (!file) {
            lines.push(`| \`${m.id}\` | — | — | not measured | | | | | | | | | | | | | |`);
            continue;
        }
        const main = [...file.materials].sort((a, b) => b.worldArea - a.worldArea)[0];
        const tex = main?.texture;
        const baked = main?.baked;
        const ratio = baked && baked.upLuma !== null && baked.downLuma !== null && baked.downLuma > 0 ? baked.upLuma / baked.downLuma : null;
        const density = (t: ModelTier): string => {
            const f = m.tiers[t];
            const d = f ? fileDensity(f) : null;
            return d === null ? '—' : d.toFixed(0);
        };
        const d = fileDensity(file);
        const rel = d !== null && tier && medians[tier] ? d / referenceDensity(m.id) / medians[tier] : null;
        const more = file.materials.length > 1 ? ` (+${file.materials.length - 1})` : '';
        lines.push([
            `\`${m.id}\``,
            `${m.scaleSource.startsWith('fit') ? 'fit ' : ''}${num(file.standScale, 2)}`,
            String(file.triangles),
            main ? `\`${materialCell(main)}\`${more}` : '—',
            tex ? `${tex.width}` : '—',
            tex ? pct(tex.coverage) : '—',
            tex ? num(tex.meanLuma) : '—',
            tex ? num(tex.meanSaturation) : '—',
            tex ? pct(tex.nearBlack) : '—',
            tex ? pct(tex.nearWhite) : '—',
            num(baked?.r ?? null),
            num(ratio),
            baked?.verdict === 'none' ? '' : baked?.verdict ?? '',
            density('phone'), density('desktop'), density('high'),
            num(rel, 2),
        ].join(' | ').replace(/^/, '| ').replace(/$/, ' |'));
    }
    return lines.join('\n');
}

/** The review file with its generated section replaced; the hand-written reading around it is kept. */
export function spliceReport(doc: string, report: string): string {
    const begin = doc.indexOf(TABLE_BEGIN);
    const end = doc.indexOf(TABLE_END);
    if (begin < 0 || end < begin) throw new Error(`the review file has no ${TABLE_BEGIN} … ${TABLE_END} section`);
    return `${doc.slice(0, begin + TABLE_BEGIN.length)}\n\n${report}\n\n${doc.slice(end)}`;
}

// ---------------------------------------------------------------------------
// The run: fetch, decode in Chromium, measure
// ---------------------------------------------------------------------------

/** Chromium as an image decoder: a loopback server hands it the bytes and takes back the RGBA. */
async function startDecoder(): Promise<{ decode(bytes: Uint8Array, mimeType: string): Promise<DecodedImage>; close(): Promise<void> }> {
    const { chromium } = await import('@playwright/test');
    const inputs = new Map<string, Uint8Array>();
    const outputs = new Map<string, (pixels: Uint8Array) => void>();
    const server: Server = createServer((request, response) => {
        const url = request.url ?? '/';
        if (request.method === 'GET' && url.startsWith('/img/')) {
            const bytes = inputs.get(url.slice(5));
            response.writeHead(bytes ? 200 : 404, { 'content-type': 'application/octet-stream' });
            response.end(bytes ? Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) : undefined);
            return;
        }
        if (request.method === 'POST' && url.startsWith('/px/')) {
            const chunks: Buffer[] = [];
            request.on('data', (chunk: Buffer) => chunks.push(chunk));
            request.on('end', () => {
                outputs.get(url.slice(4))?.(new Uint8Array(Buffer.concat(chunks)));
                response.writeHead(204);
                response.end();
            });
            return;
        }
        response.writeHead(200, { 'content-type': 'text/html' });
        response.end('<!doctype html><title>decode</title>');
    });
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    const browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}/`);
    let next = 0;
    return {
        async decode(bytes, mimeType) {
            const key = String(next++);
            inputs.set(key, bytes);
            const pixels = new Promise<Uint8Array>(done => outputs.set(key, done));
            try {
                const size = await page.evaluate(async ({ key, mimeType }) => {
                    const blob = new Blob([await (await fetch(`/img/${key}`)).arrayBuffer()], { type: mimeType });
                    const bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
                    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
                    const context = canvas.getContext('2d', { willReadFrequently: true });
                    if (!context) throw new Error('no 2d context');
                    context.drawImage(bitmap, 0, 0);
                    const data = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
                    await fetch(`/px/${key}`, { method: 'POST', body: data });
                    return { width: bitmap.width, height: bitmap.height };
                }, { key, mimeType });
                const data = await pixels;
                if (data.byteLength !== size.width * size.height * 4) throw new Error(`decoded ${data.byteLength} bytes for ${size.width}×${size.height}`);
                return { ...size, data };
            } finally {
                inputs.delete(key);
                outputs.delete(key);
            }
        },
        async close() {
            await browser.close();
            await new Promise<void>(done => server.close(() => done()));
        },
    };
}

/** The JSON beside the review file: one model a line, numbers to four significant figures. */
export function renderJson(models: readonly ModelMeasure[], measured: string): string {
    const round = (_key: string, value: unknown): unknown => (typeof value === 'number' && !Number.isInteger(value) ? Number(value.toPrecision(4)) : value);
    const rows = models.map(m => `  ${JSON.stringify(m, round)}`);
    return `{\n "measured": ${JSON.stringify(measured)},\n "surfaces": ${JSON.stringify(SURFACE_DENSITY)},\n "models": [\n${rows.join(',\n')}\n ]\n}\n`;
}

function readReviewJson(): ModelMeasure[] {
    return (JSON.parse(readFileSync(REVIEW_JSON, 'utf8')) as { models: ModelMeasure[] }).models;
}

/** `fresh` in place of the rows of `base` with the same id, new ids added, in the registry's order. */
export function mergeModels(base: readonly ModelMeasure[], fresh: readonly ModelMeasure[]): ModelMeasure[] {
    const byId = new Map(base.map(m => [m.id, m]));
    for (const m of fresh) byId.set(m.id, m);
    const order = Object.keys(MODEL_REGISTRY);
    return [...byId.values()].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}

async function fileBytes(dir: string | null, path: string, bust: string): Promise<Uint8Array> {
    if (dir) return new Uint8Array(readFileSync(join(dir, path.slice(path.lastIndexOf('/') + 1))));
    for (let attempt = 1; ; attempt++) {
        try {
            const response = await fetch(`${CDN}/${path}?v=${bust}`);
            if (!response.ok) throw new Error(`${path}: ${response.status}`);
            return new Uint8Array(await response.arrayBuffer());
        } catch (error) {
            if (attempt >= 3) throw error;
        }
    }
}

/** Run `work` over `items`, `limit` at a time, in order of the results. */
async function pool<T, R>(items: readonly T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
    const out = new Array<R>(items.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (next < items.length) {
            const at = next++;
            out[at] = await work(items[at]);
        }
    }));
    return out;
}

function printModel(model: ModelMeasure): void {
    for (const tier of MODEL_TIER_ORDER) {
        const file = model.tiers[tier];
        if (!file) continue;
        const parts = file.materials.map(m => {
            const t = m.texture;
            return `${materialCell(m)} tex ${t ? `${t.width} cover ${pct(t.coverage)} luma ${num(t.meanLuma)} sat ${num(t.meanSaturation)} black ${pct(t.nearBlack)} white ${pct(t.nearWhite)}` : '—'}`
                + ` r ${num(m.baked?.r ?? null)} ${m.baked?.verdict ?? ''} ${num(m.density, 0)} px/u`;
        });
        console.log(`${model.id}.${tier}: ${file.triangles} tris, scale ${num(file.standScale, 3)} (${model.scaleSource}) — ${parts.join(' | ')}`);
    }
    for (const error of model.errors) console.log(`${model.id}: ${error}`);
}

async function main(): Promise<void> {
    const args = process.argv.slice(2);
    const write = args.includes('--write');
    const dirIndex = args.indexOf('--dir');
    const dir = dirIndex >= 0 ? resolve(args[dirIndex + 1]) : null;
    const onlyIndex = args.indexOf('--only');
    const only = onlyIndex >= 0 ? new Set(args[onlyIndex + 1].split(',')) : null;
    const bust = Date.now().toString(36);
    const manifestText = dir
        ? readFileSync(join(dir, 'manifest.json'), 'utf8')
        : await (await fetch(`${CDN}/${MODEL_MANIFEST_PATH}?v=${bust}`)).text();
    const manifest = parseModelManifest(JSON.parse(manifestText));
    if (!manifest) throw new Error('the model manifest did not parse');
    const registry = MODEL_REGISTRY as Readonly<Record<string, ModelRow>>;
    const ids = Object.keys(registry).filter(id => registry[id].status === 'shipped' && (!only || only.has(id)));
    const decoder = await startDecoder();
    try {
        const models = await pool(ids, 4, async (id): Promise<ModelMeasure> => {
            const row = registry[id];
            const stand = standScaleFor(id, row);
            const listed = manifest.models[id];
            const tiers: ModelMeasure['tiers'] = {};
            const errors: string[] = [];
            const wanted = row.tiered ? MODEL_TIER_ORDER.filter(tier => listed?.[tier]) : (['desktop'] as const);
            if (row.tiered && !wanted.length) errors.push('no tier in the manifest');
            for (const tier of wanted) {
                const path = modelFilePath(row, tier);
                try {
                    const bytes = await fileBytes(dir, path, bust);
                    const glb = parseGlb(bytes);
                    const images = new Map<number, DecodedImage>();
                    for (const image of imagesToDecode(glb)) {
                        const { bytes: imageData, mimeType } = imageBytes(glb, image);
                        images.set(image, await decoder.decode(imageData, mimeType));
                    }
                    tiers[tier] = { ...measureGlb(glb, images, stand.scale), bytes: bytes.byteLength };
                } catch (error) {
                    errors.push(`${tier}: ${error instanceof Error ? error.message : String(error)}`);
                }
            }
            const model = { id, scaleSource: stand.source, tiers, errors };
            printModel(model);
            return model;
        });
        const measured = new Date().toISOString().slice(0, 10);
        if (write) {
            // A run over a few rows (`--only`) replaces those rows in the last full run's JSON.
            const all = only ? mergeModels(readReviewJson(), models) : models;
            writeFileSync(REVIEW_FILE, spliceReport(readFileSync(REVIEW_FILE, 'utf8'), renderReport(all, measured)));
            writeFileSync(REVIEW_JSON, renderJson(all, measured));
            console.log(`wrote ${REVIEW_FILE} and ${REVIEW_JSON}`);
        }
    } finally {
        await decoder.close();
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    main().catch((error: unknown) => {
        console.error(error instanceof Error ? error.stack ?? error.message : error);
        process.exit(1);
    });
}
