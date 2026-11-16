import { strict as assert } from 'node:assert';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { authorMap, mergeObstacles, run, walkablePixels } from './author-zone-collision.ts';
import { readDistrictMap, type TiledMapJson } from '../src/app/features/town/scenes/district/district-map.ts';

function pixels(rows: string[]): Uint8Array {
    const width = rows[0].length * 8;
    return Uint8Array.from({ length: width * rows.length * 8 }, (_, p) =>
        Number(rows[Math.floor(p / width / 8)][Math.floor((p % width) / 8)] === '.'));
}

test('merges identical blocked runs vertically without covering walkable holes', () => {
    const rows = ['##..#', '##..#', '#...#', '.##..'];
    const walkable = pixels(rows);
    const rects = mergeObstacles(40, 32, walkable);
    assert.deepEqual(rects, [
        { x: 0, y: 0, w: 16, h: 16 }, { x: 32, y: 0, w: 8, h: 24 },
        { x: 0, y: 16, w: 8, h: 8 }, { x: 8, y: 24, w: 16, h: 8 },
    ]);
    for (let y = 0; y < 32; y++) for (let x = 0; x < 40; x++) {
        const covers = rects.filter(r => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h).length;
        assert.equal(covers, walkable[y * 40 + x] ? 0 : 1);
    }
});

test('a single blocked pixel blocks its cell; invalid dimensions fail', () => {
    const mask = new Uint8Array(16 * 8).fill(1);
    mask[7] = 0;
    assert.deepEqual(mergeObstacles(16, 8, mask), [{ x: 0, y: 0, w: 8, h: 8 }]);
    assert.deepEqual(mergeObstacles(16, 8, mask.fill(1)), []);
    assert.throws(() => mergeObstacles(9, 8, new Uint8Array(71)), /match the mask/);
});

test('preserves native odd dimensions and clips edge cells without losing walkability', () => {
    const mask = new Uint8Array(9 * 11).fill(1);
    mask[10 * 9 + 8] = 0;
    const map = authorMap(9, 11, 'feature/zone/odd.png', mask);
    const parsed = readDistrictMap(map);
    assert.equal(parsed.widthPx, 9);
    assert.equal(parsed.heightPx, 11);
    assert.deepEqual(parsed.colliders, [{ kind: 'rect', x: 8, y: 8, w: 1, h: 3 }]);
    assert.deepEqual(authorMap(9, 11, '', mask, map), map);
    assert.deepEqual(mergeObstacles(9, 11, mask.fill(1)), []);
    assert.deepEqual(mergeObstacles(9, 11, mask.fill(0)), [{ x: 0, y: 0, w: 9, h: 11 }]);
});

test('authors Beau Plains at its actual 480x311 native size', () => {
    const width = 480, height = 311;
    const mask = new Uint8Array(width * height).fill(1);
    mask.fill(0, width * 304);
    const map = authorMap(width, height, 'feature/zone/beau-plains.png', mask);
    const parsed = readDistrictMap(map);
    assert.equal(parsed.widthPx, width);
    assert.equal(parsed.heightPx, height);
    assert.deepEqual(parsed.colliders, [{ kind: 'rect', x: 0, y: 304, w: 480, h: 7 }]);
});

test('rerun preserves hand-authored layers, image and map properties; IDs remain unique', () => {
    const original = authorMap(16, 16, 'feature/zone/demo.png', pixels(['#.', '..']));
    original.properties = [{ name: 'music', value: 'Town.ogg' }];
    const spawn = { id: 45, name: 'spawn', point: true, x: 12, y: 12 };
    original.layers.find(l => l.name === 'Stations')!.objects = [spawn];
    original.layers.find(l => l.name === 'Exits')!.objects = [{ name: 'road', x: 8, y: 8, width: 8, height: 8 }];
    original.layers.push({ name: 'NPCs', type: 'objectgroup', objects: [{ name: 'keeper', x: 10, y: 10, properties: [{ name: 'species', value: 'Pikachu' }] }] });
    const before = structuredClone(original);
    const result = authorMap(16, 16, 'different.png', pixels(['.#', '.#']), original);
    assert.deepEqual(original, before);
    assert.deepEqual(result.layers.filter(l => l.name !== 'obstacles'), original.layers.filter(l => l.name !== 'obstacles'));
    assert.deepEqual(result.properties, original.properties);
    const data = readDistrictMap(result);
    assert.deepEqual(data.colliders, [{ kind: 'rect', x: 8, y: 0, w: 8, h: 16 }]);
    assert.equal(data.widthPx, 16);
    assert.equal(data.belowImage, 'feature/zone/demo.png');
    assert.equal(data.anchors.get('spawn')!.x, 12);
    assert.equal(data.exits.get('road')!.w, 8);
    assert.equal(data.npcs[0].props['species'], 'Pikachu');
    assert.equal((result.layers.find(l => l.name === 'obstacles')!.objects![0] as { id: number }).id, 46);
    assert.deepEqual(authorMap(16, 16, '', pixels(['.#', '.#']), result), result);
    assert.throws(() => authorMap(24, 16, '', new Uint8Array(384), result), /dimensions changed/);
});

test('mask polarity, transparency and HSL seed share the same walkable contract', () => {
    const image = { width: 4, height: 1, data: Uint8Array.from([255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 0, 0, 255, 0, 255]) };
    assert.deepEqual([...walkablePixels(image)], [1, 0, 0, 0]);
    assert.deepEqual([...walkablePixels(image, { hue: [100, 140], minSaturation: 0.5, minLightness: 0.4, maxLightness: 0.6, erode: 0, minRegionPx: 1 })], [0, 0, 0, 1]);
});

/** Real PNG bytes, including packed 1-bit grayscale and CRCs. */
function png(white: boolean): Buffer {
    const chunk = (name: string, data: Buffer) => {
        const body = Buffer.concat([Buffer.from(name), data]);
        let crc = 0xffffffff;
        for (const byte of body) {
            crc ^= byte;
            for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
        }
        const header = Buffer.alloc(4); header.writeUInt32BE(data.length);
        const checksum = Buffer.alloc(4); checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
        return Buffer.concat([header, body, checksum]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(8, 0); ihdr.writeUInt32BE(8, 4); ihdr[8] = 1;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
        chunk('IDAT', deflateSync(Buffer.from(Array.from({ length: 16 }, (_, i) => i % 2 ? (white ? 255 : 0) : 0)))), chunk('IEND', Buffer.alloc(0))]);
}

test('CLI decodes a 1-bit PNG, writes readable map and overlay, and reruns safely', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zone-collision-'));
    try {
        const painting = join(dir, 'painting.png'); const mask = join(dir, 'mask.png');
        const output = join(dir, 'zone-demo.json'); const overlay = join(dir, 'overlay.svg');
        writeFileSync(painting, png(true)); writeFileSync(mask, png(false));
        const args = ['demo', '--painting', painting, '--mask', mask, '--output', output, '--overlay', overlay];
        run(args);
        const map = JSON.parse(readFileSync(output, 'utf8')) as TiledMapJson;
        assert.deepEqual(readDistrictMap(map).colliders, [{ kind: 'rect', x: 0, y: 0, w: 8, h: 8 }]);
        assert.deepEqual(readDistrictMap(map).stations, []);
        assert.equal(readDistrictMap(map).exits.size, 0);
        map.layers.find(l => l.name === 'Stations')!.objects = [{ name: 'spawn', x: 4, y: 4 }];
        writeFileSync(output, JSON.stringify(map)); writeFileSync(mask, png(true));
        run(args);
        const result = readDistrictMap(JSON.parse(readFileSync(output, 'utf8')) as TiledMapJson);
        assert.deepEqual(result.colliders, []);
        assert.equal(result.stations[0].name, 'spawn');
        assert.match(readFileSync(overlay, 'utf8'), /Before.*After/);
        assert.throws(() => run(['../escape']), /slug/);
        assert.throws(() => run(['demo', '--mask', mask, '--hsl', '0,360,0,0,1']), /exactly one/);
        assert.throws(() => run(['demo', '--painting', painting, '--hsl', '0,360,2,0,1']), /HSL needs/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
});
