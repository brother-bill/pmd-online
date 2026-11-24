import { strict as assert } from 'node:assert';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import type { ModelRow } from '../src/app/shared/config/model-registry.ts';
import { floor3, glbBounds, readGltf, reportTable, unionBoxes, type Box3, type Gltf } from './lib/glb-bounds.ts';
import { furnitureModelIds, pivotNote, renderFurnitureBounds, roundOut, tierFiles } from './measure-furniture-models.ts';

/**
 * A GLB holding only a JSON chunk: the bounds reader reads the node tree and
 * each POSITION accessor's own min / max, never a vertex, so no binary chunk
 * is needed.
 */
function buildGlb(json: Gltf): Uint8Array {
    const text = new TextEncoder().encode(JSON.stringify(json));
    const jsonChunk = new Uint8Array(Math.ceil(text.byteLength / 4) * 4).fill(0x20);
    jsonChunk.set(text);
    const out = new Uint8Array(12 + 8 + jsonChunk.byteLength);
    const view = new DataView(out.buffer);
    view.setUint32(0, 0x46546c67, true);
    view.setUint32(4, 2, true);
    view.setUint32(8, out.byteLength, true);
    view.setUint32(12, jsonChunk.byteLength, true);
    view.setUint32(16, 0x4e4f534a, true);
    out.set(jsonChunk, 20);
    return out;
}

/** One mesh, a unit cube from (0, 0, 0) to (1, 1, 1), placed by whatever nodes the test gives. */
function cubeModel(nodes: Gltf['nodes'], roots: number[]): Gltf {
    return {
        nodes,
        meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
        accessors: [{ min: [0, 0, 0], max: [1, 1, 1] }],
        scenes: [{ nodes: roots }],
    };
}

const close = (actual: readonly number[], expected: readonly number[]): void => {
    assert.equal(actual.length, expected.length);
    actual.forEach((value, k) => assert.ok(Math.abs(value - expected[k]) < 1e-9, `${actual} ≉ ${expected}`));
};

test('readGltf reads the JSON chunk back and refuses a file that is not a GLB', () => {
    const json = cubeModel([{ mesh: 0 }], [0]);
    assert.deepEqual(readGltf(buildGlb(json)), json);
    assert.throws(() => readGltf(new Uint8Array(24)), /not a GLB/);
});

test('a mesh at the root is its accessor box', () => {
    const box = glbBounds(buildGlb(cubeModel([{ mesh: 0 }], [0])));
    close(box.min, [0, 0, 0]);
    close(box.max, [1, 1, 1]);
});

test('the box goes through every node on the way down: translation, scale, rotation', () => {
    // Root moved by (-0.5, 0, -0.5); its child doubled in y and turned a quarter about +Y,
    // which takes (x, z) to (z, -x): the cube's x 0..1 becomes z -1..0.
    const q = Math.SQRT1_2;
    const box = glbBounds(buildGlb(cubeModel([
        { translation: [-0.5, 0, -0.5], children: [1] },
        { mesh: 0, scale: [1, 2, 1], rotation: [0, q, 0, q] },
    ], [0])));
    close(box.min, [-0.5, 0, -1.5]);
    close(box.max, [0.5, 2, -0.5]);
});

test('a node matrix is used as written, column-major', () => {
    const matrix = [2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, -0.25, 0, 1];
    const box = glbBounds(buildGlb(cubeModel([{ mesh: 0, matrix }], [0])));
    close(box.min, [1, -0.25, 0]);
    close(box.max, [3, 0.75, 1]);
});

test('two roots are one box, and only the scene\'s own roots count', () => {
    const json = cubeModel([{ mesh: 0, translation: [-2, 0, 0] }, { mesh: 0, translation: [0, 0, 3] }, { mesh: 0, translation: [50, 50, 50] }], [0, 1]);
    const box = glbBounds(buildGlb(json));
    close(box.min, [-2, 0, 0]);
    close(box.max, [1, 1, 4]);
});

test('a POSITION accessor without min / max is an error, not a silent zero box', () => {
    const json = cubeModel([{ mesh: 0 }], [0]);
    json.accessors = [{}];
    assert.throws(() => glbBounds(buildGlb(json)), /without min\/max/);
});

test('the tiers\' union holds each tier, so a pivot offset in any one shows', () => {
    const phone: Box3 = { min: [-0.5, -0.4, -0.3], max: [0.5, 0.4, 0.3] };
    const desktop: Box3 = { min: [-0.49, -0.41, -0.31], max: [0.51, 0.39, 0.29] };
    const high: Box3 = { min: [-0.5, -0.4, -0.3], max: [0.5, 0.42, 0.3] };
    assert.deepEqual(unionBoxes([phone, desktop, high]), { min: [-0.5, -0.41, -0.31], max: [0.51, 0.42, 0.3] });
});

test('a stored box rounds outward to thousandths and never writes -0', () => {
    assert.deepEqual(roundOut({ min: [-0.4991, 0.0004, -0.0001], max: [0.4991, 0.5, 0.0000001] }), {
        min: [-0.5, 0, -0.001],
        max: [0.5, 0.5, 0.001],
    });
    assert.ok(!Object.is(floor3(0.0004), -0));
    // A value already on a thousandth stays put: float noise is not a vertex past it.
    assert.deepEqual(roundOut({ min: [-0.5000000001, 0, 0], max: [0.4999999999, 0, 0] }), { min: [-0.5, 0, 0], max: [0.5, 0, 0] });
});

test('the furniture models are the fitted rows and the yard slots, shipped ones in registry order', () => {
    const row = (status: ModelRow['status'], extra: Partial<ModelRow> = {}): ModelRow => ({ path: 'models/x.glb', scale: 1, yOffset: 0, status, ...extra });
    const registry: Record<string, ModelRow> = {
        house_tent: row('shipped', { tiered: true }),
        bench: row('shipped', { tiered: true }),
        bed: row('shipped', { tiered: true, fitted: true }),
        lamp_post: row('placeholder'),
        flower_daisy_bloom: row('shipped', { tiered: true }),
        campfire: row('shipped', { tiered: true }),
    };
    const furniture = {
        campfire: { id: 'campfire', layer: 'object', outdoors: true },
        bench: { id: 'bench', layer: 'object', yardOnly: true },
        lamp_post: { id: 'lamp_post', layer: 'object', outdoors: true },
        rug: { id: 'rug', layer: 'floor', outdoors: true },
        bed: { id: 'bed', layer: 'object' },
        well: { id: 'well', layer: 'object', outdoors: true },
    } as const;
    assert.deepEqual(furnitureModelIds(registry, furniture), {
        shipped: ['bench', 'bed', 'campfire'],
        unshipped: ['lamp_post', 'well'],
    });
});

test('a tiered row is measured on all three files, an untiered one on its one file', () => {
    assert.deepEqual(tierFiles({ path: 'models/bed.glb', scale: 1, yOffset: 0, status: 'shipped', tiered: true }), [
        'models/bed.phone.glb', 'models/bed.desktop.glb', 'models/bed.high.glb',
    ]);
    assert.deepEqual(tierFiles({ path: 'models/bed.glb', scale: 1, yOffset: 0, status: 'shipped' }), ['models/bed.glb']);
});

test('the report calls out a box off its pivot or past the unit cube, and nothing else', () => {
    assert.equal(pivotNote({ min: [-0.5, -0.3, -0.45], max: [0.5, 0.3, 0.45] }), null);
    assert.match(pivotNote({ min: [-0.4, -0.3, -0.45], max: [0.6, 0.3, 0.45] }) ?? '', /center at \[0\.100, 0\.000, 0\.000\]/);
    assert.match(pivotNote({ min: [-1, -0.5, -0.5], max: [1, 0.5, 0.5] }) ?? '', /size \[2\.000, 1\.000, 1\.000\]/);
});

test('the table renders min and max per model under its header and date', () => {
    const text = renderFurnitureBounds({ bed: { min: [-0.5, -0.25, -0.4], max: [0.5, 0.25, 0.4] } }, '2026-11-24');
    assert.match(text, /^\/\/ AUTO-GENERATED by scripts\/measure-furniture-models\.ts/);
    assert.match(text, /export const FURNITURE_MODEL_BOUNDS_MEASURED = '2026-11-24';/);
    assert.match(text, /\n {4}bed: \{ min: \[-0\.5, -0\.25, -0\.4\], max: \[0\.5, 0\.25, 0\.4\] \},\n\};\n$/);
});

test('a re-run with the same numbers leaves the table byte for byte, its date too', t => {
    const dir = mkdtempSync(join(tmpdir(), 'furniture-bounds-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    t.mock.method(console, 'log', () => undefined);
    const out = join(dir, 'table.ts');
    const pattern = /FURNITURE_MODEL_BOUNDS_MEASURED = '([^']+)'/;
    const rows = { bed: { min: [-0.5, -0.25, -0.4], max: [0.5, 0.25, 0.4] } } satisfies Record<string, Box3>;
    writeFileSync(out, renderFurnitureBounds(rows, '2026-01-01'));

    assert.equal(reportTable(out, date => renderFurnitureBounds(rows, date), pattern, true, '2026-11-24'), 'unchanged');
    assert.equal(readFileSync(out, 'utf8'), renderFurnitureBounds(rows, '2026-01-01'));

    const moved = { bed: { min: [-0.5, -0.25, -0.4], max: [0.5, 0.3, 0.4] } } satisfies Record<string, Box3>;
    assert.equal(reportTable(out, date => renderFurnitureBounds(moved, date), pattern, false, '2026-11-24'), 'changed');
    assert.equal(readFileSync(out, 'utf8'), renderFurnitureBounds(rows, '2026-01-01'), 'without --write nothing is written');
    assert.equal(reportTable(out, date => renderFurnitureBounds(moved, date), pattern, true, '2026-11-24'), 'changed');
    assert.equal(readFileSync(out, 'utf8'), renderFurnitureBounds(moved, '2026-11-24'));
});
