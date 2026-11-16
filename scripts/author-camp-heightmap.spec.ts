import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { inflateSync } from 'node:zlib';
import { authorCampHeightmap, distanceFromLevel, edgeBand, encodeGrayPng, run } from './author-camp-heightmap.ts';
import { campYardSquare, decodeCampHeightfield } from '../src/app/features/home/view-3d/camp/camp-heightfield.ts';
import type { TiledMapJson } from '../src/app/features/town/scenes/district/district-map.ts';
import { CAMP_3D } from '../src/app/features/home/config/camp-3d.config.ts';
import { decodePng } from '../src/app/shared/lib/wardrobe/wardrobe-art.ts';

const inflate = (data: Uint8Array) => new Uint8Array(inflateSync(data));

/** A 400×400 camp: a tree band on the north edge, one prop mid-clearing, a house. */
function camp(): TiledMapJson {
    const rect = (id: number, x: number, y: number, width: number, height: number) =>
        ({ id, name: '', x, y, width, height, rotation: 0, visible: true });
    return {
        width: 50, height: 50, tilewidth: 8, tileheight: 8,
        layers: [
            { id: 1, type: 'imagelayer', name: 'Below Player', image: 'feature/district/test.png', x: 0, y: 0 },
            { id: 2, type: 'objectgroup', name: 'obstacles', objects: [rect(1, 0, 0, 400, 64), rect(2, 40, 320, 24, 24)] },
            { id: 3, type: 'objectgroup', name: 'Stations', objects: [
                { id: 3, name: 'house', x: 200, y: 200, point: true },
                { id: 4, name: 'spawn', x: 200, y: 360, point: true },
            ] },
        ],
    } as unknown as TiledMapJson;
}

test('the PNG writer writes 8-bit greyscale that decodes to the same bytes', () => {
    const data = Uint8Array.from({ length: 7 * 5 }, (_, i) => (i * 37) % 256);
    const png = encodeGrayPng({ w: 7, h: 5, data });
    assert.equal(png[24], 8, 'bit depth');
    assert.equal(png[25], 0, 'colour type: greyscale');
    const decoded = decodePng(png, inflate);
    assert.equal(decoded.width, 7);
    assert.equal(decoded.height, 5);
    for (let i = 0; i < data.length; i++) {
        assert.deepEqual([...decoded.data.subarray(i * 4, i * 4 + 4)], [data[i], data[i], data[i], 255]);
    }
    assert.throws(() => encodeGrayPng({ w: 2, h: 2, data: new Uint8Array(3) }), /needs 4 bytes/);
});

test('the edge band is the border-joined colliders only, and distance counts out from level ground', () => {
    // 5×3: a border-joined run on the top row, and one interior blocked texel.
    const blocked = Uint8Array.from([
        1, 1, 0, 0, 0,
        0, 1, 0, 1, 0,
        0, 0, 0, 0, 0,
    ]);
    assert.deepEqual([...edgeBand(blocked, 5, 3)], [
        1, 1, 0, 0, 0,
        0, 1, 0, 0, 0,
        0, 0, 0, 0, 0,
    ]);
    const level = Uint8Array.from([0, 0, 1, 1, 1]);
    assert.deepEqual([...distanceFromLevel(level, 5, 1)], [2, 1, 0, 0, 0]);
    assert.deepEqual([...distanceFromLevel(new Uint8Array(2), 2, 1)], [Infinity, Infinity]);
});

test('the first pass raises the edge band into a bank, leaves props at ground level, and keeps the yard flat', () => {
    const authored = authorCampHeightmap(camp());
    const { image } = authored;
    assert.equal(image.w, 50);
    assert.equal(image.h, 50);
    const at = (i: number, j: number) => image.data[j * image.w + i];
    // The bank's back row stands well above the clearing just south of it.
    assert.ok(at(45, 0) - at(45, 12) > CAMP_3D.author.bankRise / 2, `bank ${at(45, 0)} over ground ${at(45, 12)}`);
    // The band's first texel in stays level with the ground beside it: no step at the walkable edge.
    assert.ok(Math.abs(at(45, 7) - at(45, 8)) <= 2, `edge ${at(45, 7)} vs ${at(45, 8)}`);
    // The prop at (40..64, 320..344) is not a hill.
    assert.ok(Math.abs(at(6, 41) - at(6, 46)) <= 6, `prop ${at(6, 41)} vs ${at(6, 46)}`);
    // The whole largest yard square is the door's value.
    assert.notEqual(authored.doorValue, null);
    const square = campYardSquare({ x: 200, y: 200 });
    assert.deepEqual(authored.yard, square);
    const field = decodeCampHeightfield(image);
    const door = field.heightAt(200, 200);
    for (let y = square.y; y <= square.y + square.h; y += 4) {
        for (let x = square.x; x <= square.x + square.w; x += 4) {
            assert.equal(field.heightAt(x, y), door, `(${x},${y})`);
        }
    }
    assert.equal(door, authored.doorValue! * (CAMP_3D.heightWorld / 255));
    // Pure: the same map gives the same bytes.
    assert.deepEqual(authorCampHeightmap(camp()).image.data, image.data);
});

test('a map with no house point has no flat yard and still authors', () => {
    const map = camp();
    map.layers = map.layers.filter(layer => layer.name !== 'Stations');
    const authored = authorCampHeightmap(map);
    assert.equal(authored.yard, null);
    assert.equal(authored.doorValue, null);
    assert.equal(authored.image.data.length, 50 * 50);
});

test('the CLI writes a new PNG, refuses to overwrite one without --force, and honours --out', () => {
    const root = mkdtempSync(join(tmpdir(), 'camp-heightmap-'));
    try {
        mkdirSync(join(root, 'public/maps'), { recursive: true });
        writeFileSync(join(root, 'public/maps/test.json'), JSON.stringify(camp()));
        const lines: string[] = [];
        const log = (line: string) => lines.push(line);
        const target = join(root, 'public/maps/heightmaps/test.png');

        assert.equal(run(['test'], { root, log }), 0);
        const first = readFileSync(target);
        assert.equal(decodePng(new Uint8Array(first), inflate).width, 50);

        // A hand edit survives a plain re-run.
        const edited = Buffer.from(encodeGrayPng({ w: 1, h: 1, data: Uint8Array.of(9) }));
        writeFileSync(target, edited);
        assert.equal(run(['test'], { root, log }), 1);
        assert.match(lines.at(-1)!, /--force/);
        assert.deepEqual(readFileSync(target), edited);

        assert.equal(run(['test', '--force'], { root, log }), 0);
        assert.deepEqual(readFileSync(target), first);

        assert.equal(run(['test', '--out', 'elsewhere/out.png'], { root, log }), 0);
        assert.deepEqual(readFileSync(join(root, 'elsewhere/out.png')), first);

        assert.equal(run([], { root, log }), 2);
        assert.equal(run(['test', '--out'], { root, log }), 2);
        assert.equal(run(['a', 'b'], { root, log }), 2);
        assert.equal(run(['missing'], { root, log }), 2);
        assert.match(lines.at(-1)!, /no map at/);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('the forest first pass is 63×69 with its yard flat at the door', () => {
    const map = JSON.parse(readFileSync(new URL('../public/maps/forest.json', import.meta.url), 'utf-8')) as TiledMapJson;
    const authored = authorCampHeightmap(map);
    assert.equal(authored.image.w, 63);
    assert.equal(authored.image.h, 69);
    assert.deepEqual(authored.yard, campYardSquare({ x: 228, y: 204 }));
});
