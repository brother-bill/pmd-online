import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { inflateSync } from 'node:zlib';
import { authorCampHeightmap, distanceFromLevel, edgeBand, encodeGrayPng, reflattenCampYard, run } from './author-camp-heightmap.ts';
import { campYardSquare, decodeCampHeightfield } from '../src/app/features/home/view-3d/camp/camp-heightfield.ts';
import type { TiledMapJson } from '../src/app/core/scenes/district-kit/district-map.ts';
import { CAMP_3D } from '../src/app/features/home/config/camp-3d.config.ts';
import { decodePng } from '../src/app/shared/lib/wardrobe/wardrobe-art.ts';
import { readGrayPng } from '../src/testing/gray-png.ts';
import { YARD_PLOTS, campYardLimit } from '../src/app/shared/config/home/yard-plots.config.ts';

const inflate = (data: Uint8Array) => new Uint8Array(inflateSync(data));

/** A 400×400 camp: a tree band on the north edge, one prop in the clearing's corner, a house. */
function camp(): TiledMapJson {
    const rect = (id: number, x: number, y: number, width: number, height: number) =>
        ({ id, name: '', x, y, width, height, rotation: 0, visible: true });
    return {
        width: 50, height: 50, tilewidth: 8, tileheight: 8,
        layers: [
            { id: 1, type: 'imagelayer', name: 'Below Player', image: 'feature/district/test.png', x: 0, y: 0 },
            { id: 2, type: 'objectgroup', name: 'obstacles', objects: [rect(1, 0, 0, 400, 64), rect(2, 8, 344, 24, 24)] },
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
    const authored = authorCampHeightmap(camp(), 'forest');
    const { image } = authored;
    assert.equal(image.w, 50);
    assert.equal(image.h, 50);
    const at = (i: number, j: number) => image.data[j * image.w + i];
    // The bank's back row stands well above the clearing just south of it.
    assert.ok(at(45, 0) - at(45, 12) > CAMP_3D.author.bankRise / 2, `bank ${at(45, 0)} over ground ${at(45, 12)}`);
    // The band's first texel in stays level with the ground beside it: no step at the walkable edge.
    assert.ok(Math.abs(at(45, 7) - at(45, 8)) <= 2, `edge ${at(45, 7)} vs ${at(45, 8)}`);
    // The prop at (8..32, 344..368) is not a hill: the ground under it is the ground with no prop there.
    const bare = camp();
    const obstacles = bare.layers.find(layer => layer.name === 'obstacles')!;
    obstacles.objects = obstacles.objects!.filter(object => object.x !== 8);
    const unpropped = authorCampHeightmap(bare, 'forest').image;
    for (const [i, j] of [[2, 44], [3, 45], [1, 43]]) {
        assert.equal(at(i, j), unpropped.data[j * unpropped.w + i], `prop texel (${i},${j})`);
    }
    // The whole largest yard square is the door's value.
    assert.notEqual(authored.doorValue, null);
    const square = campYardSquare({ x: 200, y: 200 }, 'forest');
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
    assert.deepEqual(authorCampHeightmap(camp(), 'forest').image.data, image.data);
});

test('a map with no house point has no flat yard and still authors', () => {
    const map = camp();
    map.layers = map.layers.filter(layer => layer.name !== 'Stations');
    const authored = authorCampHeightmap(map, 'forest');
    assert.equal(authored.yard, null);
    assert.equal(authored.doorValue, null);
    assert.equal(authored.image.data.length, 50 * 50);
});

test('the CLI writes a new PNG, refuses to overwrite one without --force, and honours --out', () => {
    const root = mkdtempSync(join(tmpdir(), 'camp-heightmap-'));
    try {
        mkdirSync(join(root, 'public/maps'), { recursive: true });
        writeFileSync(join(root, 'public/maps/forest.json'), JSON.stringify(camp()));
        const lines: string[] = [];
        const log = (line: string) => lines.push(line);
        const target = join(root, 'public/maps/heightmaps/forest.png');

        assert.equal(run(['forest'], { root, log }), 0);
        const first = readFileSync(target);
        assert.equal(decodePng(new Uint8Array(first), inflate).width, 50);

        // A hand edit survives a plain re-run.
        const edited = Buffer.from(encodeGrayPng({ w: 1, h: 1, data: Uint8Array.of(9) }));
        writeFileSync(target, edited);
        assert.equal(run(['forest'], { root, log }), 1);
        assert.match(lines.at(-1)!, /--force/);
        assert.match(lines.at(-1)!, /--reflatten-yard/);
        assert.deepEqual(readFileSync(target), edited);

        assert.equal(run(['forest', '--force'], { root, log }), 0);
        assert.deepEqual(readFileSync(target), first);

        assert.equal(run(['forest', '--out', 'elsewhere/out.png'], { root, log }), 0);
        assert.deepEqual(readFileSync(join(root, 'elsewhere/out.png')), first);

        assert.equal(run([], { root, log }), 2);
        assert.equal(run(['forest', '--out'], { root, log }), 2);
        assert.equal(run(['a', 'b'], { root, log }), 2);
        assert.equal(run(['missing'], { root, log }), 2);
        assert.match(lines.at(-1)!, /missing is not a camp a base stands on/);
        assert.equal(run(['cliff'], { root, log }), 2);
        assert.match(lines.at(-1)!, /no map at/);
        assert.equal(run(['forest', '--reflatten-yard', '--force'], { root, log }), 2);
        assert.equal(run(['forest', '--flatten'], { root, log }), 2);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('the forest first pass is 63×69 with its yard flat at the door', () => {
    const map = JSON.parse(readFileSync(new URL('../public/maps/forest.json', import.meta.url), 'utf-8')) as TiledMapJson;
    const authored = authorCampHeightmap(map, 'forest');
    assert.equal(authored.image.w, 63);
    assert.equal(authored.image.h, 69);
    assert.deepEqual(authored.yard, campYardSquare({ x: 228, y: 204 }, 'forest'));
});

/** The 400×400 camp's first pass, with hand edits: a mound inside the square, a dip in its blend ring, a ridge far off. */
function handEdited() {
    const authored = authorCampHeightmap(camp(), 'spring');
    const { w } = authored.image;
    const data = new Uint8Array(authored.image.data);
    const square = authored.yard!;
    const texel = (px: number, py: number) => Math.floor(py / 8) * w + Math.floor(px / 8);
    const mound = texel(square.x + 40, square.y + 40);
    const ring = texel(square.x + square.w + 24, square.y + square.h / 2);
    const far = texel(40, 380);
    data[mound] = 200;
    data[ring] = 10;
    data[far] = 3;
    return { image: { w, h: authored.image.h, data }, doorValue: authored.doorValue!, square, mound, ring, far };
}

test('--reflatten-yard flattens only the yard square and its blend, and keeps every other texel', () => {
    const edited = handEdited();
    const done = reflattenCampYard(edited.image, camp(), 'spring');
    assert.deepEqual(done.yard, edited.square);
    assert.equal(done.doorValue, edited.doorValue);
    const field = decodeCampHeightfield(done.image);
    const door = field.heightAt(200, 200);
    const { square } = edited;
    for (let y = square.y; y <= square.y + square.h; y += 2) {
        for (let x = square.x; x <= square.x + square.w; x += 2) {
            assert.equal(field.heightAt(x, y), door, `(${x},${y})`);
        }
    }
    assert.equal(done.image.data[edited.mound], edited.doorValue, 'the mound is gone');
    // The dip in the ring is pulled towards the yard, not replaced by the first pass's clearing.
    const ringAfter = done.image.data[edited.ring];
    assert.ok(ringAfter > 10 && ringAfter < edited.doorValue, `ring ${ringAfter}`);
    // Past the blend, nothing moves: the far ridge and every texel the blend cannot reach.
    assert.equal(done.image.data[edited.far], 3);
    const { w } = done.image;
    const reach = square.x - CAMP_3D.author.yardBlendPx;
    let kept = 0;
    for (let index = 0; index < done.image.data.length; index++) {
        const cx = (index % w) * 8 + 4;
        const cy = Math.floor(index / w) * 8 + 4;
        const dx = Math.max(square.x - cx, 0, cx - (square.x + square.w));
        const dy = Math.max(square.y - cy, 0, cy - (square.y + square.h));
        if (Math.hypot(dx, dy) < CAMP_3D.author.yardBlendPx) continue;
        assert.equal(done.image.data[index], edited.image.data[index], `texel ${index}`);
        kept++;
    }
    // The 17×17 square and its blend cover most of this small camp; over a tenth of it is past their reach.
    assert.ok(kept > done.image.data.length / 10, `kept ${kept}, blend reaches x ${reach}`);
    assert.ok(done.changedTexels >= 2);
    // A second run keeps the square flat at the same height and every texel
    // past the blend; only the blend ring softens again, towards the yard.
    const again = reflattenCampYard(done.image, camp(), 'spring');
    assert.equal(again.doorValue, done.doorValue);
    for (let index = 0; index < done.image.data.length; index++) {
        const before = done.image.data[index], after = again.image.data[index];
        if (after === before) continue;
        assert.ok(Math.abs(after - done.doorValue) < Math.abs(before - done.doorValue), `texel ${index}: ${before} -> ${after}`);
    }
    // The input is left alone.
    assert.equal(edited.image.data[edited.mound], 200);
});

test('--reflatten-yard grows a smaller flat yard to the largest one, round the same door height', () => {
    // A first pass whose square is only the tier's 13×13: what every committed PNG was before #4606.
    const authored = authorCampHeightmap(camp(), 'spring');
    assert.deepEqual([campYardLimit('spring').w, campYardLimit('spring').h], [17, 17]);
    const data = new Uint8Array(authored.image.data);
    const { w } = authored.image;
    const square = authored.yard!;
    // Lift the outer cell ring of the square off the door's value, as a 15×15 yard's blend left it.
    for (let index = 0; index < data.length; index++) {
        const cx = (index % w) * 8 + 4;
        const cy = Math.floor(index / w) * 8 + 4;
        const inner = cx >= square.x + 16 && cx <= square.x + square.w - 16 && cy >= square.y + 16 && cy <= square.y + square.h - 16;
        const inSquare = cx >= square.x - 8 && cx <= square.x + square.w + 8 && cy >= square.y - 8 && cy <= square.y + square.h + 8;
        if (inSquare && !inner) data[index] = Math.min(255, data[index] + 6);
    }
    const done = reflattenCampYard({ w, h: authored.image.h, data }, camp(), 'spring');
    const field = decodeCampHeightfield(done.image);
    for (let y = square.y; y <= square.y + square.h; y += 2) {
        for (let x = square.x; x <= square.x + square.w; x += 2) {
            assert.equal(field.heightAt(x, y), field.heightAt(200, 200), `(${x},${y})`);
            assert.equal(field.slopeAt(x, y), 0, `(${x},${y})`);
        }
    }
});

test('--reflatten-yard refuses a map with no house and a PNG of the wrong size', () => {
    const authored = authorCampHeightmap(camp(), 'forest');
    const noHouse = camp();
    noHouse.layers = noHouse.layers.filter(layer => layer.name !== 'Stations');
    assert.throws(() => reflattenCampYard(authored.image, noHouse, 'forest'), /no house point/);
    assert.throws(() => reflattenCampYard({ w: 2, h: 2, data: new Uint8Array(4) }, camp(), 'forest'), /2×2 texels, but the map needs 50×50/);
});

test('the CLI re-flattens the committed PNG in place, or to --out, and refuses a camp with no PNG', () => {
    const root = mkdtempSync(join(tmpdir(), 'camp-heightmap-'));
    try {
        mkdirSync(join(root, 'public/maps/heightmaps'), { recursive: true });
        writeFileSync(join(root, 'public/maps/forest.json'), JSON.stringify(camp()));
        const lines: string[] = [];
        const log = (line: string) => lines.push(line);
        const target = join(root, 'public/maps/heightmaps/forest.png');

        assert.equal(run(['forest', '--reflatten-yard'], { root, log }), 1);
        assert.match(lines.at(-1)!, /no heightmap at .* author it first/);

        const edited = handEdited();
        writeFileSync(target, encodeGrayPng(edited.image));
        const before = readFileSync(target);
        assert.equal(run(['forest', '--reflatten-yard', '--out', 'elsewhere/out.png'], { root, log }), 0);
        assert.deepEqual(readFileSync(target), before, '--out leaves the committed PNG alone');
        const out = readGrayPng(join(root, 'elsewhere/out.png'));
        assert.deepEqual(out.data, reflattenCampYard(edited.image, camp(), 'forest').image.data);

        assert.equal(run(['forest', '--reflatten-yard'], { root, log }), 0);
        assert.match(lines.at(-1)!, /flat at \d+; \d+ texels changed, \d+ under colliders or behind walls kept, the rest kept/);
        assert.deepEqual(readGrayPng(target).data, out.data);

        // An RGB PNG is not a heightmap.
        writeFileSync(target, Buffer.from(encodeGrayPng({ w: 50, h: 50, data: new Uint8Array(2500) })).fill(2, 25, 26));
        assert.equal(run(['forest', '--reflatten-yard'], { root, log }), 1);
        assert.match(lines.at(-1)!, /8-bit greyscale/);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('the largest yard square holds every yard size the camp sells, centred on the same door cell', () => {
    const door = { x: 228, y: 204 };
    const square = campYardSquare(door, 'cliff');
    assert.equal(square.w, 19 * 16);
    assert.equal(square.h, 19 * 16);
    assert.equal(campYardSquare(door, 'spring').w, 17 * 16);
    for (const plot of YARD_PLOTS) {
        const x = door.x - Math.floor(plot.w / 2) * 16 - 8;
        const y = door.y - Math.floor(plot.h / 2) * 16 - 8;
        assert.ok(x >= square.x && y >= square.y && x + plot.w * 16 <= square.x + square.w && y + plot.h * 16 <= square.y + square.h, plot.id);
    }
});

test('--reflatten-yard grows the square to the camp\'s own limit and keeps the texels under its colliders, save those a free cell reads (#6142)', () => {
    // The 400×400 camp's first pass at the Spring's 17×17, re-flattened as the Cliff's 19×19: the square
    // (48..352 on both axes) now reaches into the tree band on the north edge (y 0..64).
    const authored = authorCampHeightmap(camp(), 'spring');
    const done = reflattenCampYard(authored.image, camp(), 'cliff');
    const square = done.yard;
    assert.deepEqual(square, { x: 48, y: 48, w: 19 * 16, h: 19 * 16 });
    assert.equal(done.doorValue, authored.doorValue);
    const { w } = done.image;
    const at = (data: Uint8Array | Uint8ClampedArray, i: number, j: number) => data[j * w + i];
    // The bank under the square's first row keeps its byte: texel centres at y 44 and 52 are in the band and no free cell reads them.
    for (let i = 8; i < 42; i++) {
        for (const j of [5, 6]) assert.equal(at(done.image.data, i, j), at(authored.image.data, i, j), `bank texel (${i},${j})`);
    }
    assert.ok(done.keptTexels > 0, `kept ${done.keptTexels}`);
    // Every px of every cell the yard does not refuse is level at the door height, its edges too.
    const field = decodeCampHeightfield(done.image);
    const door = field.heightAt(200, 200);
    const colliders = [{ x: 0, y: 0, w: 400, h: 64 }, { x: 8, y: 344, w: 24, h: 24 }];
    let free = 0;
    for (let row = 0; row < 19; row++) {
        for (let col = 0; col < 19; col++) {
            const x0 = square.x + col * 16, y0 = square.y + row * 16;
            if (colliders.some(c => x0 < c.x + c.w && x0 + 16 > c.x && y0 < c.y + c.h && y0 + 16 > c.y)) continue;
            free++;
            for (let y = y0; y <= y0 + 16; y += 2) {
                for (let x = x0; x <= x0 + 16; x += 2) {
                    assert.equal(field.heightAt(x, y), door, `cell (${col},${row}) at (${x},${y})`);
                    assert.equal(field.slopeAt(x, y), 0, `cell (${col},${row}) at (${x},${y})`);
                }
            }
        }
    }
    // The first row (y 48..64) is in the band; the other eighteen rows are free.
    assert.equal(free, 19 * 18);
    // The band texel the second row's top edge reads (centre y 60) is flattened.
    assert.equal(at(done.image.data, 25, 7), done.doorValue);
});

test('--reflatten-yard keeps the ground behind a wall no walker crosses, and still blends the ground in front of it (#6142, the Spring)', () => {
    // A 400×400 camp with a wall across it at y 96..104 and a dug pool behind
    // it with no collider of its own, the Spring's pool behind its ledge. The
    // Spring's 17×17 round a door at (200,256) is y 120..392, and its blend
    // reaches 48 px past it: up to y 72, over the wall and into the pool.
    const rect = (id: number, x: number, y: number, width: number, height: number) =>
        ({ id, name: '', x, y, width, height, rotation: 0, visible: true });
    const walled = (wall: boolean): TiledMapJson => ({
        width: 50, height: 50, tilewidth: 8, tileheight: 8,
        layers: [
            { id: 1, type: 'imagelayer', name: 'Below Player', image: 'feature/district/test.png', x: 0, y: 0 },
            { id: 2, type: 'objectgroup', name: 'obstacles', objects: wall ? [rect(1, 0, 96, 400, 8)] : [] },
            { id: 3, type: 'objectgroup', name: 'Stations', objects: [
                { id: 3, name: 'house', x: 200, y: 256, point: true },
                { id: 4, name: 'spawn', x: 200, y: 360, point: true },
            ] },
        ],
    } as unknown as TiledMapJson);
    const w = 50;
    const data = new Uint8Array(w * w).fill(100);
    // The pool's bottom (texel centres y 76..92) and the wall's own row (y 100), off the door's 100.
    for (let j = 9; j <= 11; j++) for (let i = 0; i < w; i++) data[j * w + i] = 30;
    for (let i = 0; i < w; i++) data[12 * w + i] = 140;
    // The strip in front of the wall (y 108, 116), rising to it.
    for (let i = 0; i < w; i++) data[13 * w + i] = 120;
    for (let i = 0; i < w; i++) data[14 * w + i] = 110;
    const image = { w, h: w, data };

    const done = reflattenCampYard(image, walled(true), 'spring');
    assert.deepEqual(done.yard, { x: 64, y: 120, w: 17 * 16, h: 17 * 16 });
    for (let j = 9; j <= 12; j++) {
        for (let i = 0; i < w; i++) assert.equal(done.image.data[j * w + i], data[j * w + i], `texel (${i},${j}) behind or under the wall`);
    }
    // In front of the wall, the walked strip: flat at the door's value one texel off the square, blended past it.
    for (let i = 10; i < 40; i++) {
        assert.equal(done.image.data[14 * w + i], 100, `strip texel (${i},14)`);
        assert.ok(done.image.data[13 * w + i] < 120, `strip texel (${i},13) blended`);
    }
    // Without the wall the same pool is walked ground, and its rim blends towards the yard.
    const open = reflattenCampYard(image, walled(false), 'spring');
    assert.ok(open.image.data[11 * w + 25] > 30, 'the open pool\'s rim blends');
    assert.ok(done.keptTexels > open.keptTexels);
});
