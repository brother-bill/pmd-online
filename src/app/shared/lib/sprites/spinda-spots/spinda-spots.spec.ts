import { paintSpotCells } from './paint-spots';
import type { HeadEllipse, PaintCell } from './paint-spots';
import { FACING_YAW, SPINDA_HEAD, SPRITE_PITCH, spriteHeadOf } from './spinda-head';
import type { SpotFrame } from './spinda-head';
import { SPINDA_FRAME_HEADS } from './spinda-spot-map.generated';
import { eraseSpotFrames, paintSpotFrames, paintSpotPortrait, PORTRAIT_SIZE, portraitFaceOf } from './spinda-spots';
import {
    FIXTURE_DOT, FIXTURE_EYES, FIXTURE_H, FIXTURE_OFFSETS, FIXTURE_W, fixtureParts, fixturePixels, pixelHash, recolor, rgbAtPixel,
} from './spinda-spots.fixture';
import { mirrorSpots, spotsOf } from './spot-pattern';
import type { Spot } from './spot-pattern';
import { SPINDA_COATS, SPINDA_PORTRAIT_RAMPS, SPINDA_SPRITE_RAMPS } from './spot-ramps';
import type { SpindaCoat } from './spot-ramps';

const SEED = 0x2c5e91a7;

/** The fixture as one DOWN frame, `count` copies wide; frame k at x = 32k. */
function frames(count = 1, row = 0): SpotFrame[] {
    return Array.from({ length: count }, (_, k) => ({ x: k * FIXTURE_W, y: 0, w: FIXTURE_W, h: FIXTURE_H, row, offsets: FIXTURE_OFFSETS }));
}

function painted(coat: SpindaCoat, seed: number, stockSpots = true): Uint8ClampedArray {
    const px = fixturePixels(coat, 1, stockSpots);
    paintSpotFrames(px, FIXTURE_W, frames(), seed, coat);
    return px;
}

/** The pixels that differ between two copies, as `x,y`. */
function changed(a: Uint8ClampedArray, b: Uint8ClampedArray, width = FIXTURE_W): string[] {
    const out: string[] = [];
    for (let i = 0; i < a.length; i += 4) {
        if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) out.push(`${(i / 4) % width},${Math.floor(i / 4 / width)}`);
    }
    return out;
}

/** Flip an atlas `width` wide left to right. */
function flipX(px: Uint8ClampedArray, width: number): Uint8ClampedArray {
    const out = new Uint8ClampedArray(px.length);
    const height = px.length / 4 / width;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) out.set(px.subarray((y * width + x) * 4, (y * width + x) * 4 + 4), (y * width + width - 1 - x) * 4);
    }
    return out;
}

describe('paintSpotFrames', () => {
    it('paints the same pixels for the same seed (pinned)', () => {
        const a = painted('normal', SEED);
        expect(changed(a, painted('normal', SEED))).toEqual([]);
        // A change here is a change to every Spinda's pattern in the game: the spot model, the
        // projection, the ramps or the head table moved. Re-pin only on purpose.
        expect(pixelHash(a)).toBe('715df322');
    });

    it('paints different patterns for different seeds', () => {
        const seeds = [1, 0xffffffff, 0x77777777, SEED, 0x13572468];
        const hashes = new Set(seeds.map(seed => pixelHash(painted('normal', seed))));
        expect(hashes.size).toBe(seeds.length);
        for (const seed of seeds) expect(paintSpotFrames(fixturePixels('normal'), FIXTURE_W, frames(), seed, 'normal').painted).toBeGreaterThan(0);
    });

    it('changes only fur and stock-spot pixels: never the outline, the eyes, the ear insides or the hands', () => {
        const parts = fixtureParts();
        const before = fixturePixels('normal');
        const ramps = SPINDA_SPRITE_RAMPS.normal;
        for (const seed of [1, 0xffffffff, SEED, 0x77777777]) {
            const after = painted('normal', seed);
            for (const at of changed(before, after)) {
                const [x, y] = at.split(',').map(Number);
                expect(['fur', 'spot-light', 'spot-mid']).toContain(parts[y * FIXTURE_W + x]);
                const was = rgbAtPixel(before, FIXTURE_W, x, y)!;
                const now = rgbAtPixel(after, FIXTURE_W, x, y)!;
                // Fur becomes a spot shade; a stock spot becomes fur or a spot shade.
                expect([...ramps.fur, ramps.spot[0], ramps.spot[1]]).toContain(was);
                expect([...ramps.fur, ...ramps.spot]).toContain(now);
            }
            parts.forEach((part, i) => {
                if (part === 'fur' || part === 'spot-light' || part === 'spot-mid') return;
                const x = i % FIXTURE_W;
                const y = Math.floor(i / FIXTURE_W);
                expect(rgbAtPixel(after, FIXTURE_W, x, y)).toBe(rgbAtPixel(before, FIXTURE_W, x, y));
            });
        }
    });

    it('keeps the shading: a painted pixel takes the spot shade of its fur shade', () => {
        const before = fixturePixels('normal', 1, false);
        const after = painted('normal', SEED, false);
        const { fur, spot, paintMap } = SPINDA_SPRITE_RAMPS.normal;
        for (const at of changed(before, after)) {
            const [x, y] = at.split(',').map(Number);
            const shade = fur.indexOf(rgbAtPixel(before, FIXTURE_W, x, y)!);
            expect(rgbAtPixel(after, FIXTURE_W, x, y)).toBe(spot[paintMap[shade]]);
        }
    });

    it('leaves every pixel alone for seed 0 (the stock art) and any seed that is not one', () => {
        for (const seed of [0, -1, 2.5, 2 ** 32]) {
            const px = fixturePixels('normal');
            expect(paintSpotFrames(px, FIXTURE_W, frames(), seed, 'normal')).toEqual({ erased: 0, painted: 0, kept: 0 });
            expect(changed(px, fixturePixels('normal'))).toEqual([]);
        }
    });

    it('leaves a frame with no head dot as the stock art, and paints the one beside it', () => {
        const px = fixturePixels('normal', 2);
        const two = frames(2);
        two[0] = { ...two[0], offsets: undefined };
        paintSpotFrames(px, FIXTURE_W * 2, two, SEED, 'normal');
        const stock = fixturePixels('normal', 2);
        const diff = changed(px, stock, FIXTURE_W * 2).map(at => Number(at.split(',')[0]));
        expect(diff.length).toBeGreaterThan(0);
        expect(diff.every(x => x >= FIXTURE_W)).toBe(true);
        // A dots record with no head (`black`) dot is no head too.
        const other = fixturePixels('normal');
        paintSpotFrames(other, FIXTURE_W, [{ ...frames()[0], offsets: { green: [{ x: 10, y: 30 }] } }], SEED, 'normal');
        expect(changed(other, fixturePixels('normal'))).toEqual([]);
    });

    it('paints every frame of an atlas alike', () => {
        const px = fixturePixels('normal', 3);
        paintSpotFrames(px, FIXTURE_W * 3, frames(3), SEED, 'normal');
        const one = painted('normal', SEED);
        for (let k = 0; k < 3; k++) {
            for (let y = 0; y < FIXTURE_H; y++) {
                for (let x = 0; x < FIXTURE_W; x++) expect(rgbAtPixel(px, FIXTURE_W * 3, k * FIXTURE_W + x, y)).toBe(rgbAtPixel(one, FIXTURE_W, x, y));
            }
        }
    });
});

describe('eraseSpotFrames', () => {
    it('erases the stock spots shade for shade and paints none', () => {
        const px = fixturePixels('normal');
        const stats = eraseSpotFrames(px, FIXTURE_W, frames(), 'normal');
        expect(stats.painted).toBe(0);
        expect(stats.erased).toBe(15);
        const parts = fixtureParts();
        const { fur, spot } = SPINDA_SPRITE_RAMPS.normal;
        parts.forEach((part, i) => {
            const c = rgbAtPixel(px, FIXTURE_W, i % FIXTURE_W, Math.floor(i / FIXTURE_W));
            if (part === 'spot-light') expect(c).toBe(fur[0]);
            if (part === 'spot-mid') expect(c).toBe(fur[1]);
            if (part === 'ear' || part === 'hand') expect(c).toBe(spot[0]);
            if (part === 'eye') expect(c).toBe(spot[2]);
        });
        // What is left is the fixture drawn with no stock spots, fur for fur.
        const plain = fixturePixels('normal', 1, false);
        for (const at of changed(px, plain)) {
            const [x, y] = at.split(',').map(Number);
            expect(['spot-light', 'spot-mid']).toContain(parts[y * FIXTURE_W + x]);
            expect(fur).toContain(rgbAtPixel(px, FIXTURE_W, x, y));
        }
    });

    it('takes the same frames as the painter: a frame with no head dot keeps its stock spots', () => {
        const px = fixturePixels('normal');
        expect(eraseSpotFrames(px, FIXTURE_W, [{ ...frames()[0], offsets: {} }], 'normal').erased).toBe(0);
        expect(changed(px, fixturePixels('normal'))).toEqual([]);
    });
});

describe('the coats', () => {
    it('has a ramp row of the same shape for every coat', () => {
        for (const table of [SPINDA_SPRITE_RAMPS, SPINDA_PORTRAIT_RAMPS]) {
            for (const coat of SPINDA_COATS) {
                const r = table[coat];
                expect(r.fur).toHaveLength(3);
                expect(r.eraseMap).toHaveLength(r.spot.length);
                for (const k of r.eraseMap) expect(k === -1 || (k >= 0 && k < r.fur.length)).toBe(true);
                for (const k of r.paintMap) expect(k >= 0 && k < r.spot.length).toBe(true);
                expect(new Set([...r.fur, ...r.spot, r.outline]).size).toBe(r.fur.length + r.spot.length + 1);
            }
        }
    });

    it('paints the shiny and altcolor coats in their own ramps, pixel for pixel the same pattern', () => {
        const normal = painted('normal', SEED);
        for (const coat of ['shiny', 'altcolor', 'altcolor-shiny'] as const) {
            const px = painted(coat, SEED);
            expect(changed(px, recolor(normal, 'normal', coat))).toEqual([]);
            const colors = new Set<number>();
            for (let y = 0; y < FIXTURE_H; y++) for (let x = 0; x < FIXTURE_W; x++) colors.add(rgbAtPixel(px, FIXTURE_W, x, y) ?? -1);
            expect(colors.has(SPINDA_SPRITE_RAMPS[coat].spot[0])).toBe(true);
            expect(colors.has(SPINDA_SPRITE_RAMPS.normal.spot[0])).toBe(false);
        }
    });

    it('erases the shiny coat back to its own fur', () => {
        const px = fixturePixels('shiny');
        eraseSpotFrames(px, FIXTURE_W, frames(), 'shiny');
        const plain = fixturePixels('shiny', 1, false);
        for (const at of changed(px, plain)) {
            const [x, y] = at.split(',').map(Number);
            expect(SPINDA_SPRITE_RAMPS.shiny.fur).toContain(rgbAtPixel(px, FIXTURE_W, x, y));
        }
        const normal = fixturePixels('normal');
        eraseSpotFrames(normal, FIXTURE_W, frames(), 'normal');
        expect(changed(px, recolor(normal, 'normal', 'shiny'))).toEqual([]);
    });
});

describe('facings', () => {
    /** The fixture with no stock spots, with `spots` painted on a head turned `yaw`, centered on x = 16. */
    function turned(yaw: number, spots: readonly Spot[]): Uint8ClampedArray {
        const px = fixturePixels('normal', 1, false);
        const head: HeadEllipse = { cx: 16, cy: 17, rx: 8, ry: 6, yaw };
        const cell: PaintCell = { x: 0, y: 0, w: FIXTURE_W, h: FIXTURE_H, head };
        paintSpotCells(px, FIXTURE_W, [cell], SPINDA_SPRITE_RAMPS.normal, spots, { pitch: SPRITE_PITCH });
        return px;
    }

    it('agrees across a mirror: LEFT is RIGHT flipped, with the pattern mirrored', () => {
        for (const seed of [SEED, 1, 0xffffffff, 0x0badf00d]) {
            const spots = spotsOf(seed);
            for (const [right, left] of [[1, 7], [2, 6], [3, 5]]) {
                const a = turned(FACING_YAW[right], spots);
                const b = turned(FACING_YAW[left], mirrorSpots(spots));
                expect(changed(flipX(b, FIXTURE_W), a)).toEqual([]);
            }
        }
    });

    it("shows Spinda's left side facing LEFT and its right side facing RIGHT, never a mirror image", () => {
        // One spot on Spinda's left cheek (head-local +x).
        const cheek: Spot = { c: [1, 0, 0], e1: [0, 0, -1], e2: [0, 1, 0], r: 0.5, wobble: [0, 0, 0, 0, 0, 0] };
        const count = (px: Uint8ClampedArray) => changed(px, fixturePixels('normal', 1, false)).length;
        expect(count(turned(FACING_YAW[6], [cheek]))).toBeGreaterThan(0);
        expect(count(turned(FACING_YAW[2], [cheek]))).toBe(0);
        // From the front it sits on screen right, Spinda's left.
        const front = changed(turned(FACING_YAW[0], [cheek]), fixturePixels('normal', 1, false)).map(at => Number(at.split(',')[0]));
        expect(front.length).toBeGreaterThan(0);
        expect(front.every(x => x >= 16)).toBe(true);
    });
});

describe('spriteHeadOf', () => {
    const frame: SpotFrame = { x: 64, y: 48, w: 32, h: 40, row: 2, offsets: FIXTURE_OFFSETS };

    it("places the head from the dot's pixel center and its row's table row", () => {
        const head = spriteHeadOf(frame)!;
        const row = SPINDA_HEAD[2];
        expect(head).toEqual({ cx: 64 + FIXTURE_DOT.x + 0.5 + row.dx, cy: 48 + FIXTURE_DOT.y + 0.5 + row.dy, rx: row.rx, ry: row.ry, yaw: FACING_YAW[2] });
    });

    it('takes a trimmed frame back to its untrimmed box', () => {
        const head = spriteHeadOf({ ...frame, sourceX: 5, sourceY: 3 })!;
        expect(head.cx).toBe(spriteHeadOf(frame)!.cx - 5);
        expect(head.cy).toBe(spriteHeadOf(frame)!.cy - 3);
    });

    it('reads the generated table for a listed frame: its heading and its head center', () => {
        // Idle's right row, frame 1, is the drawing that stands as down-right (`REVIEWED_DRAWINGS`).
        const listed = SPINDA_FRAME_HEADS['Idle'][2][1]!;
        expect(listed[0]).toBe(1);
        const head = spriteHeadOf({ ...frame, animation: 'Idle', index: 1 })!;
        expect(head.yaw).toBe(FACING_YAW[1]);
        expect(head.cx).toBe(64 + FIXTURE_DOT.x + 0.5 + listed[1]);
        expect(head.cy).toBe(48 + FIXTURE_DOT.y + 0.5 + listed[2]);
        expect(head.rx).toBe(SPINDA_HEAD[1].rx);
    });

    it('is null with no head dot or a row that is not one of the eight', () => {
        expect(spriteHeadOf({ ...frame, offsets: undefined })).toBeNull();
        expect(spriteHeadOf({ ...frame, row: 8 })).toBeNull();
    });
});

describe('the generated table', () => {
    it('covers the town and dungeon sets, every frame near its dot and facing one of the eight', () => {
        expect(Object.keys(SPINDA_FRAME_HEADS).sort()).toEqual(['Attack', 'Charge', 'Double', 'Hurt', 'Idle', 'Shoot', 'Sleep', 'Walk']);
        let count = 0;
        for (const rows of Object.values(SPINDA_FRAME_HEADS)) {
            for (const row of rows) {
                for (const head of row) {
                    if (!head) continue;
                    count++;
                    expect(Number.isInteger(head[0]) && head[0] >= 0 && head[0] < 8).toBe(true);
                    expect(Math.abs(head[1])).toBeLessThan(14);
                    expect(Math.abs(head[2])).toBeLessThan(14);
                }
            }
        }
        expect(count).toBe(562);
    });
});

describe('paintSpotPortrait', () => {
    /** A 40x40 portrait: an opaque backdrop, a fur face with a stock spot, an outline and two eyes. */
    function portrait(coat: SpindaCoat): Uint8ClampedArray {
        const r = SPINDA_PORTRAIT_RAMPS[coat];
        const px = new Uint8ClampedArray(PORTRAIT_SIZE * PORTRAIT_SIZE * 4);
        const face = portraitFaceOf('Normal')!;
        for (let y = 0; y < PORTRAIT_SIZE; y++) {
            for (let x = 0; x < PORTRAIT_SIZE; x++) {
                const nx = (x + 0.5 - face.cx) / (face.rx + 1);
                const ny = (y + 0.5 - face.cy) / (face.ry + 1);
                const d = nx * nx + ny * ny;
                let c = 0x7fc7d7;
                if (d <= 1) c = d > 0.85 ? r.outline : y > 27 ? r.fur[1] : r.fur[0];
                if (x >= 10 && x <= 14 && y >= 12 && y <= 15) c = r.spot[0];
                if ((x === 14 || x === 25) && y === 20) c = r.outline;
                const i = (y * PORTRAIT_SIZE + x) * 4;
                px.set([(c >> 16) & 255, (c >> 8) & 255, c & 255, 255], i);
            }
        }
        return px;
    }

    it('erases the stock spot and paints the pattern in the portrait ramps', () => {
        const px = portrait('normal');
        const stats = paintSpotPortrait(px, PORTRAIT_SIZE, 'Normal', SEED, 'normal');
        expect(stats.erased).toBe(20);
        expect(stats.painted).toBeGreaterThan(0);
        const { fur, spot } = SPINDA_PORTRAIT_RAMPS.normal;
        for (const at of changed(px, portrait('normal'), PORTRAIT_SIZE)) {
            const [x, y] = at.split(',').map(Number);
            expect([...fur, ...spot]).toContain(rgbAtPixel(px, PORTRAIT_SIZE, x, y));
        }
        const again = portrait('normal');
        paintSpotPortrait(again, PORTRAIT_SIZE, 'Normal', SEED, 'normal');
        expect(pixelHash(again)).toBe(pixelHash(px));
    });

    it('paints the shiny portrait in its own ramps, fur included', () => {
        const normal = portrait('normal');
        paintSpotPortrait(normal, PORTRAIT_SIZE, 'Normal', SEED, 'normal');
        const shiny = portrait('shiny');
        paintSpotPortrait(shiny, PORTRAIT_SIZE, 'Normal', SEED, 'shiny');
        expect(changed(shiny, recolor(normal, 'normal', 'shiny', 'portrait'), PORTRAIT_SIZE)).toEqual([]);
    });

    it("mirrors a `^` portrait's face, and paints a portrait at its place in a larger sheet", () => {
        const base = portraitFaceOf('Happy')!;
        expect(portraitFaceOf('Happy^')).toEqual({ ...base, cx: PORTRAIT_SIZE - base.cx });
        expect(portraitFaceOf('Happy', 40, 80)).toEqual({ ...base, cx: base.cx + 40, cy: base.cy + 80 });
    });

    it('takes the stock spot\'s soft edge with it, in every coat, and leaves the shading beside line work', () => {
        for (const coat of SPINDA_COATS) {
            const r = SPINDA_PORTRAIT_RAMPS[coat];
            const px = portrait(coat);
            const put = (x: number, y: number, c: number) => px.set([(c >> 16) & 255, (c >> 8) & 255, c & 255, 255], (y * PORTRAIT_SIZE + x) * 4);
            for (let y = 12; y <= 15; y++) {
                put(9, y, r.rim![0]);
                put(15, y, r.fur[2]);
            }
            // The same rim color softening an eye, against the spot's lower edge.
            put(11, 17, r.outline);
            put(11, 16, r.rim![0]);
            paintSpotPortrait(px, PORTRAIT_SIZE, 'Normal', SEED, coat);
            for (let y = 12; y <= 15; y++) {
                for (const x of [9, 15]) expect([r.fur[0], r.fur[1], r.spot[0]], `${coat} ${x},${y}`).toContain(rgbAtPixel(px, PORTRAIT_SIZE, x, y));
            }
            expect(rgbAtPixel(px, PORTRAIT_SIZE, 11, 16)).toBe(r.rim![0]);
        }
    });

    it('gives the painted spots a soft edge of their own', () => {
        const { fur, spot } = SPINDA_PORTRAIT_RAMPS.normal;
        const px = portrait('normal');
        paintSpotPortrait(px, PORTRAIT_SIZE, 'Normal', SEED, 'normal');
        for (let y = 12; y < 27; y++) {
            for (let x = 8; x < 32; x++) {
                if (rgbAtPixel(px, PORTRAIT_SIZE, x, y) !== fur[0]) continue;
                const beside = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => rgbAtPixel(px, PORTRAIT_SIZE, x + dx, y + dy));
                expect(beside, `${x},${y}`).not.toContain(spot[0]);
            }
        }
    });

    it('covers the highlight as it covers fur', () => {
        const r = SPINDA_PORTRAIT_RAMPS.normal;
        const plain = portrait('normal');
        const lit = portrait('normal');
        for (let i = 0; i < lit.length; i += 4) {
            if (((lit[i] << 16) | (lit[i + 1] << 8) | lit[i + 2]) === r.fur[0]) lit.set([(r.highlight! >> 16) & 255, (r.highlight! >> 8) & 255, r.highlight! & 255], i);
        }
        expect(paintSpotPortrait(lit, PORTRAIT_SIZE, 'Normal', SEED, 'normal').painted).toBe(paintSpotPortrait(plain, PORTRAIT_SIZE, 'Normal', SEED, 'normal').painted);
    });

    it('keeps an open mouth, drawn in the spots\' own color', () => {
        const r = SPINDA_PORTRAIT_RAMPS.normal;
        // Low and to one side (Dizzy), and high between the eyes (Crying).
        for (const [mx, my] of [[22, 29], [21, 24]]) {
            const px = portrait('normal');
            for (let y = my - 2; y <= my + 2; y++) {
                for (let x = mx - 3; x <= mx + 3; x++) {
                    const wall = y === my - 2 || y === my + 2 || x === mx - 3 || x === mx + 3;
                    const c = wall ? r.outline : r.spot[0];
                    px.set([(c >> 16) & 255, (c >> 8) & 255, c & 255, 255], (y * PORTRAIT_SIZE + x) * 4);
                }
            }
            expect(paintSpotPortrait(px, PORTRAIT_SIZE, 'Normal', SEED, 'normal').kept).toBe(15);
            expect(rgbAtPixel(px, PORTRAIT_SIZE, mx, my)).toBe(r.spot[0]);
        }
    });

    it('leaves an emotion with no face row, or seed 0, as the stock art', () => {
        for (const [emotion, seed] of [['Bored', SEED], ['Normal', 0]] as const) {
            const px = portrait('normal');
            expect(paintSpotPortrait(px, PORTRAIT_SIZE, emotion, seed, 'normal')).toEqual({ erased: 0, painted: 0, kept: 0 });
            expect(changed(px, portrait('normal'), PORTRAIT_SIZE)).toEqual([]);
        }
    });
});

describe('the eyes', () => {
    it('are never touched, in any coat or seed', () => {
        for (const coat of SPINDA_COATS) {
            for (const seed of [1, SEED, 0xffffffff]) {
                const px = painted(coat, seed);
                for (const eye of FIXTURE_EYES) expect(rgbAtPixel(px, FIXTURE_W, eye.x, eye.y)).toBe(SPINDA_SPRITE_RAMPS[coat].spot[2]);
            }
        }
    });
});
