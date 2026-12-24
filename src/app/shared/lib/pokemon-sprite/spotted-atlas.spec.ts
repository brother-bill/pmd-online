import type Phaser from 'phaser';
import type { Scene } from 'phaser';
import BOXES from '../../../../testing/fixtures/spinda-frame-boxes.json';
import type { OffsetData } from '../sprites/accessory-pose';
import { paintSpotFrames } from '../sprites/spinda-spots/spinda-spots';
import type { SpotFrame } from '../sprites/spinda-spots/spinda-spots';
import { FIXTURE_DOT, FIXTURE_H, FIXTURE_W, fixturePixels } from '../sprites/spinda-spots/spinda-spots.fixture';
import { REPACK_GUTTER, opaqueBox } from './atlas-repack';
import { fakeFrame, installCanvasTextures } from './canvas-textures.fixture';
import type { CanvasTextures, FakeAtlas, FakeCanvasTexture, FakeFrame } from './canvas-textures.fixture';
import { paintSpottedAtlas, paintSpottedStills, spottedAtlasKey } from './spotted-atlas';

/**
 * A spotted Spinda's painted atlas is repacked to its frames' opaque boxes
 * (doc 94 §6.1): an ordinary trimmed atlas that draws every frame exactly as
 * an unrepacked painted copy (#7212's) drew it, at a fraction of the bytes.
 */

const STOCK = 'Walk_Anim_0327_0000';
const SEED = 0x2c5e91a7;
/** The untrimmed box every synthetic frame sits in: the fixture Spinda plus room to move. */
const BOX_W = FIXTURE_W + 12;
const BOX_H = FIXTURE_H + 10;
const COLUMNS = 4;
const ROWS = 8;

/** The fixture Spinda's own opaque box in its 32×40. */
const SPINDA_BOX = opaqueBox(fixturePixels('normal'), FIXTURE_W, { x: 0, y: 0, w: FIXTURE_W, h: FIXTURE_H })!;

/** Where the fixture Spinda sits in frame (row, index)'s untrimmed box: every frame a little apart. */
const shift = (row: number, index: number) => ({ dx: (index * 3 + row) % 9 + 1, dy: (row * 2 + index) % 7 + 1 });
const nameOf = (row: number, index: number) => `Walk-Anim_${String(row).padStart(3, '0')}_${String(index).padStart(3, '0')}.png`;
/** The one frame that draws nothing. */
const isBlank = (row: number, index: number) => row === 7 && index === 3;

/**
 * A synthetic Walk atlas, 8 rows of 4 frames, each the fixture Spinda at its
 * own `shift`. Untrimmed: each cell is the frame's whole box. Trimmed: each
 * cell is only the drawing plus a 1 px margin, and the frame's trim says
 * where that sat in the box (as a packer's atlas would).
 */
function walkAtlas(trimmed: boolean): FakeAtlas {
    const spinda = fixturePixels('normal');
    const cellW = trimmed ? FIXTURE_W + 2 : BOX_W;
    const cellH = trimmed ? FIXTURE_H + 2 : BOX_H;
    const width = cellW * COLUMNS;
    const height = cellH * ROWS;
    const pixels = new Uint8ClampedArray(width * height * 4);
    const frames: FakeFrame[] = [];
    for (let row = 0; row < ROWS; row++) {
        for (let index = 0; index < COLUMNS; index++) {
            const { dx, dy } = shift(row, index);
            const cutX = index * cellW;
            const cutY = row * cellH;
            const frame = fakeFrame(nameOf(row, index), cutX, cutY, cellW, cellH);
            // Where the drawing's top-left lands in the atlas.
            const ax = trimmed ? cutX + 1 : cutX + dx;
            const ay = trimmed ? cutY + 1 : cutY + dy;
            if (trimmed) frame.setTrim(BOX_W, BOX_H, dx - 1, dy - 1, cellW, cellH);
            if (row === 2) Object.assign(frame, { customPivot: true, pivotX: 0.25, pivotY: 0.75 });
            frames.push(frame);
            if (isBlank(row, index)) continue;
            for (let y = 0; y < FIXTURE_H; y++) {
                const from = y * FIXTURE_W * 4;
                pixels.set(spinda.subarray(from, from + FIXTURE_W * 4), ((ay + y) * width + ax) * 4);
            }
        }
    }
    return { width, height, pixels, frames };
}

/** `offset_data` with the fixture's head dot on every frame, in its untrimmed box. */
function walkOffsets(): OffsetData {
    return Array.from({ length: ROWS }, (_, direction) => ({
        direction,
        frames: Array.from({ length: COLUMNS }, (_, index) => {
            const { dx, dy } = shift(direction, index);
            return { black: [{ x: FIXTURE_DOT.x + dx, y: FIXTURE_DOT.y + dy }] };
        }),
    }));
}

/** A texture registry holding `atlases` as loaded stock atlases, with canvas textures. */
function registry(atlases: Record<string, FakeAtlas>): { textures: Phaser.Textures.TextureManager; canvas: CanvasTextures } {
    const removed = new Set<string>();
    const scene = {
        textures: {
            exists: (key: string) => key in atlases && !removed.has(key),
            remove: (key: string) => (key in atlases ? (removed.add(key), true) : false),
            getFrame: () => undefined,
        },
    };
    const canvas = installCanvasTextures(scene as unknown as Scene, { atlas: key => atlases[key] });
    return { textures: scene.textures as unknown as Phaser.Textures.TextureManager, canvas };
}

/** A frame drawn into its untrimmed box: the cut placed at its trim offset, every transparent pixel (0, 0, 0, 0). */
function drawn(pixels: Uint8ClampedArray, width: number, frame: FakeFrame): Uint8ClampedArray {
    const out = new Uint8ClampedArray(frame.realWidth * frame.realHeight * 4);
    const ox = frame.trimmed ? frame.x : 0;
    const oy = frame.trimmed ? frame.y : 0;
    for (let y = 0; y < frame.cutHeight; y++) {
        for (let x = 0; x < frame.cutWidth; x++) {
            const from = ((frame.cutY + y) * width + frame.cutX + x) * 4;
            if (!pixels[from + 3]) continue;
            out.set(pixels.subarray(from, from + 4), ((oy + y) * frame.realWidth + ox + x) * 4);
        }
    }
    return out;
}

/** What #7212 painted: the stock atlas's pixels, painted in place over the stock layout. */
function unrepackedCopy(atlas: FakeAtlas, offsets: OffsetData): Uint8ClampedArray {
    const pixels = new Uint8ClampedArray(atlas.pixels);
    const frames: SpotFrame[] = atlas.frames.map(frame => {
        const [, row, index] = /_(\d{3})_(\d{3})\.png$/.exec(frame.name)!.map(Number);
        return {
            x: frame.cutX, y: frame.cutY, w: frame.cutWidth, h: frame.cutHeight, row,
            offsets: offsets.find(r => r.direction === row)?.frames[index],
            sourceX: frame.trimmed ? frame.x : 0, sourceY: frame.trimmed ? frame.y : 0,
            animation: 'Walk', index,
        };
    });
    paintSpotFrames(pixels, atlas.width, frames, SEED, 'normal');
    return pixels;
}

function paintWalk(atlas: FakeAtlas, offsets: OffsetData | null = walkOffsets()): FakeCanvasTexture {
    const { textures, canvas } = registry({ [STOCK]: atlas });
    const to = spottedAtlasKey(STOCK, SEED);
    expect(paintSpottedAtlas(textures, STOCK, to, { animation: 'Walk', seed: SEED, coat: 'normal', offsets: offsets ?? undefined })).toBe(true);
    return canvas.canvases.get(to)!;
}

describe('paintSpottedAtlas: the painted copy is repacked to its frames\' opaque boxes', () => {
    for (const trimmed of [false, true]) {
        it(`draws every frame pixel for pixel as the unrepacked copy did (${trimmed ? 'a trimmed' : 'an untrimmed'} stock atlas)`, () => {
            const atlas = walkAtlas(trimmed);
            const stockPixels = new Uint8ClampedArray(atlas.pixels);
            const copy = paintWalk(atlas);
            const reference = unrepackedCopy(atlas, walkOffsets());

            expect(copy.frames.size).toBe(ROWS * COLUMNS);
            let paintedFrames = 0;
            for (const stock of atlas.frames) {
                const frame = copy.frames.get(stock.name)!;
                const want = drawn(reference, atlas.width, stock);
                expect(drawn(copy.pixels, copy.width, frame), stock.name).toEqual(want);
                if (!want.every((v, i) => v === drawn(stockPixels, atlas.width, stock)[i])) paintedFrames++;
            }
            // The spots really were painted (most frames), and the stock atlas is untouched.
            expect(paintedFrames).toBeGreaterThan(ROWS * COLUMNS / 2);
            expect(atlas.pixels).toEqual(stockPixels);
            // Each drawing is packed to its box: the fixture Spinda's, the blank frame 1×1.
            expect(SPINDA_BOX.w * SPINDA_BOX.h).toBeLessThan(FIXTURE_W * FIXTURE_H);
            for (const frame of copy.frames.values()) {
                const blank = frame.name === nameOf(7, 3);
                expect([frame.cutWidth, frame.cutHeight], frame.name).toEqual(blank ? [1, 1] : [SPINDA_BOX.w, SPINDA_BOX.h]);
            }
            expect(copy.width * copy.height).toBeLessThan(atlas.width * atlas.height);
        // Every pixel of a whole atlas, twice: about 4 seconds on a free machine.
        }, 20_000);
    }

    it('keeps what the accessory rig and a sprite read: frame names, source size, pivot and where the drawing sits', () => {
        const atlas = walkAtlas(false);
        const copy = paintWalk(atlas);
        for (const stock of atlas.frames) {
            const frame = copy.frames.get(stock.name)!;
            // A sprite's size (and so its display origin, which the rig places from) is the source size.
            expect([frame.realWidth, frame.realHeight]).toEqual([stock.realWidth, stock.realHeight]);
            expect([frame.customPivot, frame.pivotX, frame.pivotY]).toEqual([stock.customPivot, stock.pivotX, stock.pivotY]);
            if (frame.name === nameOf(7, 3)) continue;
            // The drawing sits where it sat: at its shift in the box, so `offset_data`'s dots still land on it.
            const { dx, dy } = shift(...(/_(\d{3})_(\d{3})\.png$/.exec(stock.name)!.slice(1).map(Number) as [number, number]));
            expect(frame.trimmed).toBe(true);
            expect([frame.x, frame.y]).toEqual([dx + SPINDA_BOX.x, dy + SPINDA_BOX.y]);
        }
        expect(copy.frames.get(nameOf(2, 1))!.customPivot).toBe(true);
    });

    it('packs the boxes a gutter apart, never overlapping', () => {
        const copy = paintWalk(walkAtlas(false));
        const rects = [...copy.frames.values()].map(f => ({ x: f.cutX, y: f.cutY, w: f.cutWidth, h: f.cutHeight }));
        for (const [i, a] of rects.entries()) {
            expect(a.x + a.w).toBeLessThanOrEqual(copy.width);
            expect(a.y + a.h).toBeLessThanOrEqual(copy.height);
            for (const b of rects.slice(i + 1)) {
                const apart = a.x + a.w + REPACK_GUTTER <= b.x || b.x + b.w + REPACK_GUTTER <= a.x ||
                    a.y + a.h + REPACK_GUTTER <= b.y || b.y + b.h + REPACK_GUTTER <= a.y;
                expect(apart).toBe(true);
            }
        }
    });

    it('repacks the stock art when there are no offsets: never blank, never painted', () => {
        const atlas = walkAtlas(false);
        const copy = paintWalk(atlas, null);
        for (const stock of atlas.frames) {
            expect(drawn(copy.pixels, copy.width, copy.frames.get(stock.name)!)).toEqual(drawn(atlas.pixels, atlas.width, stock));
        }
    });

    it('copies the sheet whole at the stock size, unpainted, when its pixels cannot be read back', () => {
        const atlas = walkAtlas(false);
        const { textures, canvas } = registry({ [STOCK]: atlas });
        const createCanvas = textures.createCanvas.bind(textures);
        textures.createCanvas = ((key: string, w: number, h: number) => {
            const made = createCanvas(key, w, h)!;
            (made.getContext() as unknown as { getImageData: () => never }).getImageData = () => { throw new Error('tainted'); };
            return made;
        }) as typeof textures.createCanvas;
        const to = spottedAtlasKey(STOCK, SEED);
        expect(paintSpottedAtlas(textures, STOCK, to, { animation: 'Walk', seed: SEED, coat: 'normal', offsets: walkOffsets() })).toBe(true);
        const copy = canvas.canvases.get(to)!;
        expect([copy.width, copy.height]).toEqual([atlas.width, atlas.height]);
        expect(copy.painted).toBeNull();
        for (const stock of atlas.frames) {
            const frame = copy.frames.get(stock.name)!;
            expect([frame.cutX, frame.cutY, frame.cutWidth, frame.cutHeight, frame.trimmed]).toEqual([stock.cutX, stock.cutY, stock.cutWidth, stock.cutHeight, false]);
        }
        expect(copy.pixels).toEqual(atlas.pixels);
    });

    it('holds a dungeon Spinda\'s eight painted atlases within 20% of doc 94 §6.1\'s 1.09 MB', () => {
        // The real sheets' layout: each frame opaque over exactly its measured box (`emit-spinda-frame-boxes.ts`).
        const sheets: Record<string, FakeAtlas> = {};
        let stockBytes = 0;
        for (const sheet of BOXES.sheets) {
            const [cellW, cellH] = sheet.cell;
            const columns = Math.max(...sheet.rows.map(row => row.length));
            const width = cellW * columns;
            const height = cellH * sheet.rows.length;
            stockBytes += width * height * 4;
            const pixels = new Uint8ClampedArray(width * height * 4);
            const frames: FakeFrame[] = [];
            sheet.rows.forEach((row, r) => row.forEach(([bx, by, bw, bh], i) => {
                frames.push(fakeFrame(`${sheet.animation}-Anim_${String(r).padStart(3, '0')}_${String(i).padStart(3, '0')}.png`, i * cellW, r * cellH, cellW, cellH));
                for (let y = 0; y < bh; y++) {
                    for (let x = 0; x < bw; x++) pixels.fill(255, ((r * cellH + by + y) * width + i * cellW + bx + x) * 4, ((r * cellH + by + y) * width + i * cellW + bx + x) * 4 + 4);
                }
            }));
            sheets[`${sheet.animation}_Anim_0327_0000`] = { width, height, pixels, frames };
        }
        // The fixture is the sheets §6.1 measured: 6.54 MB as stock-size copies, 1.09 MB of opaque boxes.
        expect(BOXES.sheets).toHaveLength(8);
        expect(stockBytes).toBe(6_543_360);
        expect(BOXES.trimmedBytes).toBe(1_087_504);

        const { textures, canvas } = registry(sheets);
        let bytes = 0;
        for (const sheet of BOXES.sheets) {
            const stock = `${sheet.animation}_Anim_0327_0000`;
            const to = spottedAtlasKey(stock, SEED);
            paintSpottedAtlas(textures, stock, to, { animation: sheet.animation, seed: SEED, coat: 'normal', offsets: undefined });
            const copy = canvas.canvases.get(to)!;
            bytes += copy.width * copy.height * 4;
        }
        expect(bytes).toBeGreaterThanOrEqual(BOXES.trimmedBytes);
        expect(bytes).toBeLessThanOrEqual(BOXES.trimmedBytes * 1.2);
    });
});

describe('paintSpottedStills: one frame per seed, for the sprite viewer gallery', () => {
    const paint = { animation: 'Walk', coat: 'normal' as const, offsets: walkOffsets() };

    it.each([false, true])('paints the frame as the painted atlas draws it, and leaves no texture (trimmed %s)', trimmed => {
        const atlas = walkAtlas(trimmed);
        const { textures } = registry({ [STOCK]: atlas });
        const stills = paintSpottedStills(textures, STOCK, nameOf(0, 0), paint, [SEED, 9]);
        expect(stills.map(s => s.seed)).toEqual([SEED, 9]);
        expect(stills[0].pixels).not.toEqual(stills[1].pixels);

        // The same frame painted on the whole sheet, cut out.
        const frame = atlas.frames[0];
        const sheet = new Uint8ClampedArray(atlas.pixels);
        paintSpotFrames(sheet, atlas.width, [{
            x: 0, y: 0, w: frame.cutWidth, h: frame.cutHeight, row: 0, index: 0, animation: 'Walk',
            offsets: paint.offsets[0].frames[0], sourceX: trimmed ? frame.x : 0, sourceY: trimmed ? frame.y : 0,
        }], SEED, 'normal');
        const cut = new Uint8ClampedArray(frame.cutWidth * frame.cutHeight * 4);
        for (let y = 0; y < frame.cutHeight; y++) {
            const from = y * atlas.width * 4;
            cut.set(sheet.subarray(from, from + frame.cutWidth * 4), y * frame.cutWidth * 4);
        }
        expect(stills[0].pixels).toEqual(cut);
        expect(textures.exists(`${STOCK}:still`)).toBe(false);
    });

    it('is empty for an atlas or a frame that is not there', () => {
        const { textures } = registry({ [STOCK]: walkAtlas(false) });
        expect(paintSpottedStills(textures, 'nope', nameOf(0, 0), paint, [1])).toEqual([]);
        expect(paintSpottedStills(textures, STOCK, 'nope.png', paint, [1])).toEqual([]);
    });
});
