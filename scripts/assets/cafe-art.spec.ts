import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CAFE_ART_VERSION, RUG_E, RUG_N, RUG_S, RUG_W, buildCafeArt, offPalette, rugJoins } from './cafe-art.ts';
import { decodePng, hexAt } from './png.ts';

const app = join(dirname(fileURLToPath(import.meta.url)), '../..');
const source = (name: string) => readFileSync(join(app, 'docs/design/cafe-art/assets', `${name}.png`));
const files = buildCafeArt(source);

test('the committed CDN files are exactly what the build writes (pnpm run build:cafe-art)', () => {
    for (const [path, bytes] of files) {
        const committed = readFileSync(join(app, 'docs/design/cafe-art/cdn', path));
        assert.ok(committed.equals(Buffer.from(bytes)), `${path} is out of date: run pnpm run build:cafe-art`);
    }
});

test('writes everything under its version folder, so a redraw is a new key and never a cache purge', () => {
    for (const path of files.keys()) assert.match(path, new RegExp(`^feature/cafe/${CAFE_ART_VERSION}/`));
    assert.ok(files.has(`feature/cafe/${CAFE_ART_VERSION}/cafe-art.png`));
    assert.ok(files.has(`feature/cafe/${CAFE_ART_VERSION}/facade.png`));
});

test('keeps every pixel of the atlas on the style guide’s 29-colour palette, with binary alpha', () => {
    const atlas = decodePng(files.get(`feature/cafe/${CAFE_ART_VERSION}/cafe-art.png`)!);
    assert.deepEqual(offPalette('atlas', atlas), []);
});

test('lists every frame inside the atlas image, extruded so no frame touches another', () => {
    const json = JSON.parse(new TextDecoder().decode(files.get(`feature/cafe/${CAFE_ART_VERSION}/cafe-art.json`)!));
    const rects = Object.values(json.frames).map((f: unknown) => (f as { frame: { x: number; y: number; w: number; h: number } }).frame);
    for (const r of rects) {
        assert.ok(r.x >= 1 && r.y >= 1 && r.x + r.w + 1 <= json.meta.size.w && r.y + r.h + 1 <= json.meta.size.h);
    }
    for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
            const a = rects[i];
            const b = rects[j];
            const apart = a.x + a.w + 1 < b.x || b.x + b.w + 1 < a.x || a.y + a.h + 1 < b.y || b.y + b.h + 1 < a.y;
            assert.ok(apart, `frames ${i} and ${j} touch`);
        }
    }
});

test('joins the runner: a straight piece is the approved one, and a lone piece has a border all round', () => {
    const mid = decodePng(source('rug_mid'));
    const joins = rugJoins(mid, decodePng(source('rug_left')));
    const straight = joins[RUG_E | RUG_W];
    for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) assert.equal(hexAt(straight, x, y), hexAt(mid, x, y), `straight piece at ${x},${y}`);
    }
    const lone = joins[0];
    const edge = hexAt(mid, 0, 0);
    for (let i = 0; i < 16; i++) {
        assert.equal(hexAt(lone, i, 0), edge);
        assert.equal(hexAt(lone, i, 15), edge);
        assert.equal(hexAt(lone, 0, i), edge);
        assert.equal(hexAt(lone, 15, i), edge);
    }
    // A run north to south has its borders on the sides only.
    const vertical = joins[RUG_N | RUG_S];
    assert.equal(hexAt(vertical, 0, 8), edge);
    assert.notEqual(hexAt(vertical, 8, 0), edge);
});
