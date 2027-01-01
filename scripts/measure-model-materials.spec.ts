import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import { furniture3dFit } from '../src/app/features/home/lib/furniture-3d-fit.ts';
import { MODEL_REGISTRY, type ModelRow } from '../src/app/shared/config/model-registry.ts';
import {
    BAKED, NEAR_BLACK_LUMA, SURFACE_DENSITY, TABLE_BEGIN, TABLE_END, bakedLightTell, baseColorImages, fileDensity,
    imageBytes, imagesToDecode, materialCell, measureGlb, mergeModels, metalRoughStats, parseGlb, readAccessor, referenceDensity, renderReport, sampleLuma,
    renderJson, spliceReport, srgbLuma, standScaleFor, texelDensity, textureStats, uvCoverage, type DecodedImage, type Gltf,
    type ModelMeasure,
} from './measure-model-materials.ts';

/** A GLB from a glTF JSON and its binary chunk, each padded to 4 bytes as the format asks. */
function buildGlb(json: Gltf, bin: Uint8Array): Uint8Array {
    const pad = (bytes: Uint8Array, fill: number): Uint8Array => {
        const out = new Uint8Array(Math.ceil(bytes.byteLength / 4) * 4).fill(fill);
        out.set(bytes);
        return out;
    };
    const jsonChunk = pad(new TextEncoder().encode(JSON.stringify(json)), 0x20);
    const binChunk = pad(bin, 0);
    const out = new Uint8Array(12 + 8 + jsonChunk.byteLength + 8 + binChunk.byteLength);
    const view = new DataView(out.buffer);
    view.setUint32(0, 0x46546c67, true);
    view.setUint32(4, 2, true);
    view.setUint32(8, out.byteLength, true);
    view.setUint32(12, jsonChunk.byteLength, true);
    view.setUint32(16, 0x4e4f534a, true);
    out.set(jsonChunk, 20);
    const at = 20 + jsonChunk.byteLength;
    view.setUint32(at, binChunk.byteLength, true);
    view.setUint32(at + 4, 0x004e4942, true);
    out.set(binChunk, at + 8);
    return out;
}

/** Concatenates typed arrays into one binary chunk, each view's offset recorded. */
function packBin(parts: readonly ArrayBufferView[]): { bin: Uint8Array; offsets: number[] } {
    const offsets: number[] = [];
    let length = 0;
    for (const part of parts) {
        offsets.push(length);
        length += Math.ceil(part.byteLength / 4) * 4;
    }
    const bin = new Uint8Array(length);
    parts.forEach((part, i) => bin.set(new Uint8Array(part.buffer, part.byteOffset, part.byteLength), offsets[i]));
    return { bin, offsets };
}

/**
 * The test model: one 1×1 quad facing up and one facing down (material 0,
 * one indexed primitive), and a triangle under a child node lifted and
 * doubled (material 1, unlit, no texture). Material 0's base color is an
 * 8×2 texture, its left half light (200) and its right half dark (20): the
 * up quad's UVs run over the left half's texel centers, the down quad's over
 * the right half's, so a vertex samples exactly one half.
 */
function testModel(): { glb: Uint8Array; texture: DecodedImage } {
    const positions = new Float32Array([
        // Up quad at y = 0, wound so its face is +Y.
        0, 0, 0, 0, 0, 1, 1, 0, 1, 1, 0, 0,
        // Down quad at y = -1.
        0, -1, 0, 1, -1, 0, 1, -1, 1, 0, -1, 1,
    ]);
    const normals = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0]);
    const lo = 0.5 / 8, hi = 3.5 / 8;
    const uvs = new Float32Array([
        lo, 0, lo, 1, hi, 1, hi, 0,
        0.5 + lo, 0, 0.5 + hi, 0, 0.5 + hi, 1, 0.5 + lo, 1,
    ]);
    const indices = new Uint16Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    const triangle = new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const image = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4]);
    const { bin, offsets } = packBin([positions, normals, uvs, indices, triangle, image]);
    const view = (i: number, length: number): { buffer: number; byteOffset: number; byteLength: number } => ({ buffer: 0, byteOffset: offsets[i], byteLength: length });
    const json: Gltf = {
        asset: { version: '2.0' },
        extensionsUsed: ['EXT_texture_webp', 'KHR_materials_unlit'],
        scene: 0,
        scenes: [{ nodes: [0] }],
        nodes: [{ mesh: 0, children: [1] }, { mesh: 1, translation: [0, 2, 0], scale: [2, 2, 2] }],
        meshes: [
            { primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] },
            { primitives: [{ attributes: { POSITION: 4 }, material: 1 }] },
        ],
        accessors: [
            { bufferView: 0, componentType: 5126, count: 8, type: 'VEC3' },
            { bufferView: 1, componentType: 5126, count: 8, type: 'VEC3' },
            { bufferView: 2, componentType: 5126, count: 8, type: 'VEC2' },
            { bufferView: 3, componentType: 5123, count: 12, type: 'SCALAR' },
            { bufferView: 4, componentType: 5126, count: 3, type: 'VEC3' },
        ],
        bufferViews: [
            view(0, positions.byteLength), view(1, normals.byteLength), view(2, uvs.byteLength),
            view(3, indices.byteLength), view(4, triangle.byteLength), view(5, image.byteLength),
        ],
        buffers: [{ byteLength: bin.byteLength }],
        materials: [
            { name: 'paint', pbrMetallicRoughness: { roughnessFactor: 0.5, baseColorTexture: { index: 0 } }, normalTexture: { index: 0 } },
            { name: 'flat', extensions: { KHR_materials_unlit: {} }, pbrMetallicRoughness: { metallicFactor: 0, baseColorFactor: [0.5, 0.5, 0.5, 1] } },
        ],
        textures: [{ extensions: { EXT_texture_webp: { source: 0 } } }],
        images: [{ bufferView: 5, mimeType: 'image/webp' }],
    };
    const data = new Uint8Array(8 * 2 * 4);
    for (let y = 0; y < 2; y++) {
        for (let x = 0; x < 8; x++) {
            const v = x < 4 ? 200 : 20;
            data.set([v, v, v, 255], (y * 8 + x) * 4);
        }
    }
    return { glb: buildGlb(json, bin), texture: { width: 8, height: 2, data } };
}

test('a GLB\'s chunks parse, and anything else is refused', () => {
    const { glb } = testModel();
    const parsed = parseGlb(glb);
    assert.equal(parsed.gltf.materials?.length, 2);
    assert.ok(parsed.bin);
    assert.throws(() => parseGlb(new Uint8Array(32)), /not a GLB/);
    const image = imageBytes(parsed, 0);
    assert.equal(image.mimeType, 'image/webp');
    assert.deepEqual([...image.bytes], [0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4]);
    // The base color image is named through EXT_texture_webp's source.
    assert.deepEqual([...baseColorImages(parsed)], [[0, 0]]);
    assert.deepEqual([...imagesToDecode(parsed)], [0]);
});

test('an accessor reads through a stride, and a normalized one comes back as 0..1', () => {
    // Interleaved: four normalized bytes then a float, eight bytes a vertex.
    const bytes = new Uint8Array(16);
    const dv = new DataView(bytes.buffer);
    bytes.set([255, 0, 51, 255], 0);
    dv.setFloat32(4, 1.5, true);
    bytes.set([0, 255, 102, 255], 8);
    dv.setFloat32(12, -2, true);
    const glb = parseGlb(buildGlb({
        accessors: [
            { bufferView: 0, componentType: 5121, normalized: true, count: 2, type: 'VEC4' },
            { bufferView: 0, byteOffset: 4, componentType: 5126, count: 2, type: 'SCALAR' },
        ],
        bufferViews: [{ buffer: 0, byteLength: 16, byteStride: 8 }],
        buffers: [{ byteLength: 16 }],
    }, bytes));
    assert.deepEqual([...readAccessor(glb, 0).values].map(v => Math.round(v * 100) / 100), [1, 0, 0.2, 1, 0, 1, 0.4, 1]);
    assert.deepEqual([...readAccessor(glb, 1).values], [1.5, -2]);
});

test('the test model measures as built: material facts, albedo, the baked-light tell and texel density', () => {
    const { glb, texture } = testModel();
    const file = measureGlb(parseGlb(glb), new Map([[0, texture]]), () => 2);
    assert.equal(file.triangles, 5);
    assert.equal(file.standScale, 2);
    assert.deepEqual(file.extensionsUsed, ['EXT_texture_webp', 'KHR_materials_unlit']);
    // The box runs from the down quad (y = -1) to the lifted triangle (y = 2), x and z over 0..2.
    assert.deepEqual(file.size, [2, 3, 2]);
    const [paint, flat] = file.materials;

    // glTF's default metalness is 1 when a file leaves it out.
    assert.equal(paint.type, 'metal-rough');
    assert.equal(paint.metallic, 1);
    assert.equal(paint.roughness, 0.5);
    assert.deepEqual(paint.maps, { baseColor: true, metallicRoughness: false, normal: true, emissive: false, occlusion: false });
    assert.equal(materialCell(paint), 'm1 r0.5 +N');

    const tex = paint.texture;
    assert.ok(tex);
    assert.equal(tex.coverage, 1);
    assert.ok(Math.abs(tex.meanLuma - (200 + 20) / 2 / 255) < 1e-9);
    assert.equal(tex.meanSaturation, 0);
    assert.equal(tex.nearBlack, 0.5);
    assert.equal(tex.nearWhite, 0);

    // Light paint faces up, dark faces down: a perfect tell.
    const baked = paint.baked;
    assert.ok(baked);
    assert.ok(Math.abs(baked.r - 1) < 1e-9);
    assert.ok(Math.abs((baked.upLuma ?? 0) - 200 / 255) < 1e-9);
    assert.ok(Math.abs((baked.downLuma ?? 0) - 20 / 255) < 1e-9);
    assert.ok(Math.abs(baked.upShare - 0.5) < 1e-9);
    assert.ok(Math.abs(baked.downShare - 0.5) < 1e-9);
    assert.equal(baked.verdict, 'baked');

    // Each quad: 3 × 2 texture px over 1 × 1 file units at scale 2 (4 world units²).
    assert.equal(paint.worldArea, 8);
    assert.ok(Math.abs((paint.density ?? 0) - Math.sqrt(12 / 8)) < 1e-9);

    // The child node doubles its triangle (0.5 file units²) before the stand's scale of 2.
    assert.equal(flat.type, 'unlit');
    assert.equal(flat.metallic, 0);
    assert.equal(flat.texture, null);
    assert.equal(flat.density, null);
    assert.equal(flat.baked, null);
    assert.equal(flat.worldArea, 0.5 * 4 * 4);
    assert.equal(materialCell(flat), 'unlit m0 r1 ×(0.50,0.50,0.50)');
    assert.ok(Math.abs((fileDensity(file) ?? 0) - Math.sqrt(12 / 8)) < 1e-9);
});

test('coverage marks the texels under a triangle, and a sliver still marks the one under it', () => {
    const uv = new Float64Array([0, 0, 1, 0, 0, 1]);
    const mask = uvCoverage(4, 4, uv, new Uint32Array([0, 1, 2]));
    // The lower-left triangle of the square: centers with x + y ≤ 4 px.
    assert.equal(mask.reduce((a, b) => a + b, 0), 10);
    const sliver = uvCoverage(4, 4, new Float64Array([0.3, 0.3, 0.31, 0.3, 0.3, 0.31]), new Uint32Array([0, 1, 2]));
    assert.deepEqual([...sliver.keys()].filter(i => sliver[i]), [5]);
    // UVs past 1 wrap, as the repeat sampler does.
    const wrapped = uvCoverage(4, 4, new Float64Array([1.3, 0.3, 1.31, 0.3, 1.3, 0.31]), new Uint32Array([0, 1, 2]));
    assert.deepEqual([...wrapped.keys()].filter(i => wrapped[i]), [5]);
});

test('albedo statistics: luminance, saturation and the near-black and near-white shares, over the covered texels', () => {
    const data = new Uint8Array([
        255, 0, 0, 255, /* red */ 255, 255, 255, 255, /* white */ 0, 0, 0, 255, /* black */ 128, 128, 128, 255, /* gray */
    ]);
    const image = { width: 4, height: 1, data };
    const all = textureStats(image, null);
    assert.equal(all.coverage, 1);
    assert.equal(all.nearBlack, 0.25);
    assert.equal(all.nearWhite, 0.25);
    assert.ok(Math.abs(all.meanSaturation - 0.25) < 1e-9);
    assert.ok(Math.abs(all.meanLuma - (srgbLuma(255, 0, 0) + 1 + 0 + 128 / 255) / 4) < 1e-9);
    const red = textureStats(image, new Uint8Array([1, 0, 0, 0]));
    assert.equal(red.coverage, 0.25);
    assert.ok(Math.abs(red.meanLuma - 0.2126) < 1e-9);
    assert.equal(red.meanSaturation, 1);
    assert.ok(NEAR_BLACK_LUMA > 0.1 && NEAR_BLACK_LUMA < 0.12);
    // A bilinear sample halfway between two texel centers is their mean.
    assert.ok(Math.abs(sampleLuma(image, 3 / 4, 0.5) - (srgbLuma(0, 0, 0) + srgbLuma(128, 128, 128)) / 2) < 1e-9);
});

test('the baked-light tell: no correlation reads none, a darker top is not baked, and a top lit only a little is possible at most', () => {
    const flat = bakedLightTell([
        { normalY: 1, luma: 0.5, weight: 1 }, { normalY: -1, luma: 0.5, weight: 1 }, { normalY: 0, luma: 0.5, weight: 1 },
    ]);
    assert.equal(flat?.verdict, 'none');
    assert.equal(flat?.r, 0);
    const roof = bakedLightTell([{ normalY: 1, luma: 0.2, weight: 1 }, { normalY: -1, luma: 0.6, weight: 1 }]);
    assert.ok((roof?.r ?? 0) < 0);
    assert.equal(roof?.verdict, 'none');
    // Correlated, but the top is only 1.1× the bottom: not past `BAKED.upOverDown`.
    const faint = bakedLightTell([
        { normalY: 1, luma: 0.55, weight: 1 }, { normalY: -1, luma: 0.5, weight: 1 }, { normalY: 0, luma: 0.52, weight: 1 },
    ]);
    assert.ok((faint?.r ?? 0) > BAKED.r);
    assert.equal(faint?.verdict, 'possible');
    assert.equal(bakedLightTell([]), null);
});

test('texel density is px per world unit, and nothing with no area', () => {
    assert.equal(texelDensity(64 * 64, 4), 32);
    assert.equal(texelDensity(0, 4), null);
    assert.equal(texelDensity(64, 0), null);
});

test('the surfaces the models are read against', () => {
    assert.deepEqual(SURFACE_DENSITY, { roomArt: 32, roomOcclusion: 16, billboardHome: 32, billboardLake: 24, campGround: 4 });
    assert.equal(referenceDensity('lake_jetty'), 24);
    assert.equal(referenceDensity('bed'), 32);
});

test('a row stands at its own scale, and a fitted room row at the room\'s fit to its piece', () => {
    const registry = MODEL_REGISTRY as Readonly<Record<string, ModelRow>>;
    const boulder = standScaleFor('scenery_boulder', registry['scenery_boulder']);
    assert.equal(boulder.source, 'row');
    assert.equal(boulder.scale([1, 1, 1]), registry['scenery_boulder'].scale);
    const bed = standScaleFor('bed', registry['bed']);
    assert.equal(bed.source, 'fit');
    // The bed is 2 × 3 cells with a 36 px picture; a unit cube fits its narrower side.
    assert.equal(bed.scale([1, 1, 1]), furniture3dFit({ x: 1, y: 1, z: 1 }, { w: 1, d: 1.5, maxH: 36 / 32 }).scale);
    assert.equal(standScaleFor('candle', registry['candle']).source, 'fit (surface)');
});

test('the report lists every row, and splicing it keeps the hand-written reading round it', () => {
    const { glb, texture } = testModel();
    const file = { ...measureGlb(parseGlb(glb), new Map([[0, texture]]), () => 2), bytes: glb.byteLength };
    const models: ModelMeasure[] = [
        { id: 'test_model', scaleSource: 'row', tiers: { phone: file, desktop: file, high: file }, errors: [] },
        { id: 'missing_model', scaleSource: 'row', tiers: {}, errors: ['no tier in the manifest'] },
    ];
    const report = renderReport(models, '2026-11-24');
    assert.match(report, /\| `test_model` \| 2\.00 \| 5 \| `m1 r0\.5 \+N` \(\+1\) \|/);
    assert.match(report, /\*\*baked\*\*.*`test_model`/);
    assert.match(report, /`missing_model`: no tier in the manifest/);
    const doc = `# Title\n\nReading.\n\n${TABLE_BEGIN}\nold\n${TABLE_END}\n\nAfter.\n`;
    const spliced = spliceReport(doc, 'NEW');
    assert.equal(spliced, `# Title\n\nReading.\n\n${TABLE_BEGIN}\n\nNEW\n\n${TABLE_END}\n\nAfter.\n`);
    assert.equal(spliceReport(spliced, 'NEW'), spliced);
    assert.throws(() => spliceReport('# no markers', 'x'), /no <!-- measure/);
});

test('a metallic-roughness map reads as its green and blue channels times the factors, over the covered texels', () => {
    // Two texels: one bare metal (blue 255, green 51), one rough paint (blue 0, green 255).
    const image = { width: 2, height: 1, data: new Uint8Array([0, 51, 255, 255, 0, 255, 0, 255]) };
    const both = metalRoughStats(image, null, { metallic: 1, roughness: 1 });
    assert.ok(Math.abs(both.metallic - 0.5) < 1e-9);
    assert.ok(Math.abs(both.roughness - 0.6) < 1e-9);
    assert.equal(both.metalShare, 0.5);
    const halved = metalRoughStats(image, new Uint8Array([1, 0]), { metallic: 0.5, roughness: 1 });
    assert.equal(halved.metallic, 0.5);
    assert.equal(halved.metalShare, 1);
    assert.equal(
        materialCell({ ...measureGlb(parseGlb(testModel().glb), new Map([[0, testModel().texture]]), () => 1).materials[0], metalRough: both }),
        'm1 r0.5 +N (map: m0.5 r0.6, 50% metal)',
    );
});

test('a few rows re-measured replace theirs in the last run, and the JSON reads back', () => {
    const row = (id: string, errors: string[]): ModelMeasure => ({ id, scaleSource: 'row', tiers: {}, errors });
    const merged = mergeModels([row('bed', ['old']), row('anvil', [])], [row('bed', []), row('candle', [])]);
    assert.deepEqual(merged.map(m => [m.id, m.errors.length]), [['anvil', 0], ['bed', 0], ['candle', 0]]);
    const json = JSON.parse(renderJson(merged, '2026-11-24')) as { measured: string; models: ModelMeasure[] };
    assert.equal(json.measured, '2026-11-24');
    assert.deepEqual(json.models, merged);
});
