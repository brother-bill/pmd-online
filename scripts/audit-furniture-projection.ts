/**
 * Furniture projection audit (design doc 56 §1, ticket #1583).
 *
 * Every furniture row, at every rotation it allows, against doc 56's
 * projection: PMD's fixed 3/4 top-down, 16 display px floor cells, upright
 * faces front-on, feet on the bottom edge of the last footprint row. The
 * rules and the verdict live in `src/app/features/home/lib/projection-audit.ts`
 * (pure, spec'd); this script only gathers what they read — the registry
 * rows, the manifest's frames and each PNG's silhouette — and writes two
 * things:
 *
 *   - `docs/art/furniture-projection-audit.json` (committed): one verdict per
 *     row, `ok` / `fix-anchor` / `new-art`, with the findings behind it. The
 *     `new-art` rows are the art list the redraw ticket works from. Each row
 *     also carries `kind3d`, what the home's 3D view draws it as
 *     (`furniture3dKind`, doc 58 §2.4); that column needs no pixels. A box
 *     candidate (`isBoxCandidate`) also carries `boxTopProposed`, the cut
 *     `proposeBoxTop` measures on its picture (doc 58 §2.3), or null.
 *   - `node_modules/.cache/projection-contact/projection-contact.png`
 *     (gitignored): every piece at every rotation on a 16 px floor grid with
 *     its footprint outlined, placed by the game's own `propDrawBox` and
 *     blown up 4× nearest-neighbour, `new-art` rows first. The JSON says
 *     what is wrong; the sheet is how a human checks it said it right. It
 *     opens with the box-cut panel, which is also written alone as
 *     `box-cuts.png` beside it: each candidate's picture with the cut
 *     marked, its top strip laid over its floor, its front strip, and the
 *     stretch. That panel is where a cut is confirmed (`boxTop` on the row)
 *     or rejected (`BOX_CUT_REJECTED`), and the run prints every `boxTop`
 *     with its stretch, flagging one that is not the measured cut.
 *
 * WHY THIS IMPORTS APP SOURCE, like `generate-market-items.ts`: the registry
 * is built by functions, not a literal (`prop()` / `animatedProp()` fill in
 * the texture and the defaults), so the row set has to EVALUATE. That needs
 * `scripts/ts-extension-resolver.mjs`; its header says why it lives there.
 *
 * WHERE THE PIXELS COME FROM.
 *   - default: the live CDN. The live `objects/manifest.json` is read first
 *     and a PNG is fetched only for a key it lists, so a row naming a sheet
 *     the CDN does not carry is reported (`frame: null`) and never probed.
 *   - `--from <dir>`: the operator's staging directory, read as
 *     `<dir>/<Key>.png`. Its own `manifest.json` gives the frames when it has
 *     one, else the committed `src/testing/fixtures/objects-manifest.json`;
 *     the same never-probe rule holds against whichever was read, and a
 *     listed key with no PNG in the directory is judged without pixels
 *     (`unstaged` in the JSON) — staging usually holds a batch, not all.
 *
 * PNG in and out is `node:zlib` (inflate, deflate, crc32) with the decoder
 * `wardrobe-art.ts` already pins; no image dependency is added.
 *
 * A still row is drawn from its WHOLE image (`load.image`, however many
 * frames the manifest thinks it has — `Fireplace.None` is a 2-frame strip
 * drawn as one picture today); an `animated` row from its strip's first
 * frame, which is what `SheetLoaderService` puts on screen; and a bed on a
 * flower stage strip (`FLOWER_STAGE_STRIP_SHEETS`) from its bloom frame,
 * the stage the garden draws it at when it is grown. A row with a
 * `rotatedTexture` has that PNG read by the same rules, judged as its rot-1
 * view and drawn on the sheet at rot 1 and 3.
 *
 * It is a report, not a gate: it exits 0 whatever the verdicts are, and 1
 * only when it could not run (a manifest it could not read, an undecodable
 * PNG).
 *
 * Run: pnpm run audit:furniture-projection [--from <dir>] [--no-sheet] [--only <id,id…>]
 *      `--only` limits the contact SHEET to those rows (checking one piece
 *      after a re-export); the JSON always covers every row.
 * Env: ASSET_BASE_URL (default https://assets.tahatime.com).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { FURNITURE_REGISTRY, allowedRotations } from '../src/app/shared/config/furniture-registry.ts';
import type { FurnitureDef } from '../src/app/shared/config/furniture-registry.ts';
import { FLOWER_STAGE_STRIP_SHEETS } from '../src/app/shared/config/flower-genetics.ts';
import { FLOWER_STRIP_FRAMES } from '../src/app/shared/config/flower-species.config.ts';
import { composeBoxView, composeFloorTop, floorTopExtension } from '../src/app/shared/lib/home-draw/box-views.ts';
import { CELL_PX, floorTopDrawBox, propDrawBox } from '../src/app/shared/lib/home-draw/furniture-draw.ts';
import { furniture3dKind } from '../src/app/shared/lib/home-layout/furniture-3d-kind.ts';
import type { Furniture3dKind } from '../src/app/shared/lib/home-layout/furniture-3d-kind.ts';
import {
    BOX_CUT_REJECTED,
    PROJECTION_RULE_LETTERS,
    auditRow,
    boxStretch,
    feetGap,
    isBoxCandidate,
    measureSilhouette,
    proposeBoxTop,
    rotatedFootprintOf,
    summarise,
} from '../src/app/features/home/lib/projection-audit.ts';
import type { BoxCut, ProjectionAudit, Silhouette } from '../src/app/features/home/lib/projection-audit.ts';
import { decodePng } from '../src/app/shared/lib/wardrobe/wardrobe-art.ts';
import type { RgbaImage } from '../src/app/shared/lib/wardrobe/wardrobe-art.ts';
import type { PlacedItem } from '../src/app/shared/lib/home-layout/placement.ts';

type Rot = PlacedItem['rot'];

const APP = join(import.meta.dirname, '..');
const OUT_JSON = join(APP, 'docs/art/furniture-projection-audit.json');
const SHEET_DIR = join(APP, 'node_modules/.cache/projection-contact');
const MANIFEST_FIXTURE = join(APP, 'src/testing/fixtures/objects-manifest.json');
const ASSET_BASE = (process.env['ASSET_BASE_URL'] ?? 'https://assets.tahatime.com').replace(/\/+$/, '');

const args = process.argv.slice(2);
const fromIndex = args.indexOf('--from');
const FROM = fromIndex >= 0 ? args[fromIndex + 1] : null;
if (fromIndex >= 0 && !FROM) fail('--from needs a directory');
const WRITE_SHEET = !args.includes('--no-sheet');
const onlyIndex = args.indexOf('--only');
const ONLY = onlyIndex >= 0 ? new Set((args[onlyIndex + 1] ?? '').split(',').filter(Boolean)) : null;
if (ONLY && ONLY.size === 0) fail('--only needs a comma-separated list of furniture ids');

/** Sheet scale: 4× nearest-neighbour, as the ticket asks. */
const SCALE = 4;

function fail(message: string): never {
    console.error(`✗ ${message}`);
    process.exit(1);
}

// ─── the manifest ───

interface ManifestSheet {
    key: string;
    image: string;
    width: number;
    height: number;
    frame_width: number;
    frame_height: number;
    frames_per_row: number;
}

async function readManifest(): Promise<{ source: string; sheets: Map<string, ManifestSheet> }> {
    let parsed: { sheets?: ManifestSheet[] };
    let source: string;
    if (FROM) {
        const staged = join(FROM, 'manifest.json');
        const path = existsSync(staged) ? staged : MANIFEST_FIXTURE;
        parsed = JSON.parse(readFileSync(path, 'utf-8'));
        source = existsSync(staged) ? 'staging manifest' : 'committed objects-manifest fixture';
    } else {
        // The edge can serve a stale manifest for hours after a publish
        // (2026-11-18: 438 sheets against the origin's 474), so ask past it.
        const response = await fetch(`${ASSET_BASE}/objects/manifest.json?fresh=${Date.now()}`, { cache: 'no-store' });
        if (!response.ok) fail(`objects/manifest.json: HTTP ${response.status}`);
        parsed = (await response.json()) as { sheets?: ManifestSheet[] };
        source = 'live CDN manifest';
    }
    if (!Array.isArray(parsed.sheets) || parsed.sheets.length === 0) fail(`no sheets in the ${source}`);
    return { source, sheets: new Map(parsed.sheets.map(sheet => [sheet.key, sheet])) };
}

const pngHashes = new Map<string, string>();

/** Null only in `--from` mode, for a listed key the staging directory has no PNG for. */
async function readPng(sheet: ManifestSheet): Promise<RgbaImage | null> {
    let bytes: Uint8Array;
    if (FROM) {
        const path = join(FROM, sheet.image);
        if (!existsSync(path)) return null;
        bytes = new Uint8Array(readFileSync(path));
    } else {
        const response = await fetch(`${ASSET_BASE}/objects/${sheet.image}`);
        if (!response.ok) fail(`objects/${sheet.image}: HTTP ${response.status}`);
        bytes = new Uint8Array(await response.arrayBuffer());
    }
    pngHashes.set(sheet.key, createHash('sha256').update(bytes).digest('hex'));
    try {
        return decodePng(bytes, data => new Uint8Array(inflateSync(data)));
    } catch (error) {
        fail(`${sheet.image}: ${(error as Error).message}`);
    }
}

/** The part of the PNG the game draws for this row (see the header). */
function drawnFrame(def: FurnitureDef, sheet: ManifestSheet, image: RgbaImage) {
    if (FLOWER_STAGE_STRIP_SHEETS.has(sheet.key)) {
        // A flower's stage strip is judged as its bloom: one frame a stage.
        const x = FLOWER_STRIP_FRAMES.indexOf('bloom') * sheet.frame_width;
        return { x, y: 0, w: sheet.frame_width, h: Math.min(sheet.frame_height, image.height) };
    }
    return def.animated
        ? { x: 0, y: 0, w: Math.min(sheet.frame_width, image.width), h: Math.min(sheet.frame_height, image.height) }
        : { x: 0, y: 0, w: image.width, h: image.height };
}

// ─── PNG out ───

function encodePng(image: RgbaImage): Uint8Array {
    const chunk = (type: string, body: Uint8Array) => {
        const out = new Uint8Array(12 + body.length);
        const view = new DataView(out.buffer);
        view.setUint32(0, body.length);
        out.set(Buffer.from(type, 'ascii'), 4);
        out.set(body, 8);
        view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
        return out;
    };
    const header = new Uint8Array(13);
    const view = new DataView(header.buffer);
    view.setUint32(0, image.width);
    view.setUint32(4, image.height);
    header.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA, no interlace
    const stride = image.width * 4;
    const raw = new Uint8Array(image.height * (stride + 1));
    for (let y = 0; y < image.height; y++) {
        raw.set(image.data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1); // filter 0
    }
    const parts = [
        new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk('IHDR', header),
        chunk('IDAT', new Uint8Array(deflateSync(raw, { level: 9 }))),
        chunk('IEND', new Uint8Array(0)),
    ];
    return Buffer.concat(parts);
}

// ─── the contact sheet ───

type Rgba = readonly [number, number, number, number];

const FLOOR_A: Rgba = [222, 206, 170, 255];
const FLOOR_B: Rgba = [208, 190, 152, 255];
const GRID: Rgba = [170, 150, 116, 255];
const FOOTPRINT_FILL: Rgba = [80, 140, 230, 70];
const FOOTPRINT_LINE: Rgba = [40, 90, 220, 255];
const PAPER: Rgba = [248, 246, 240, 255];
const INK: Rgba = [40, 36, 44, 255];
const VERDICT_COLOUR: Record<ProjectionAudit['verdict']['kind'], Rgba> = {
    ok: [70, 160, 90, 255],
    'fix-anchor': [225, 160, 40, 255],
    'new-art': [210, 60, 60, 255],
};

class Canvas {
    readonly data: Uint8Array;
    constructor(
        readonly width: number,
        readonly height: number,
    ) {
        this.data = new Uint8Array(width * height * 4);
    }
    blend(x: number, y: number, [r, g, b, a]: Rgba): void {
        x = Math.floor(x);
        y = Math.floor(y);
        if (x < 0 || y < 0 || x >= this.width || y >= this.height || a === 0) return;
        const at = (y * this.width + x) * 4;
        const k = a / 255;
        this.data[at] = Math.round(r * k + this.data[at] * (1 - k));
        this.data[at + 1] = Math.round(g * k + this.data[at + 1] * (1 - k));
        this.data[at + 2] = Math.round(b * k + this.data[at + 2] * (1 - k));
        this.data[at + 3] = Math.max(this.data[at + 3], a);
    }
    rect(x: number, y: number, w: number, h: number, colour: Rgba): void {
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.blend(x + i, y + j, colour);
    }
    outline(x: number, y: number, w: number, h: number, colour: Rgba): void {
        this.rect(x, y, w, 1, colour);
        this.rect(x, y + h - 1, w, 1, colour);
        this.rect(x, y, 1, h, colour);
        this.rect(x + w - 1, y, 1, h, colour);
    }
}

/**
 * A 3×5 pixel font for the tile labels — ids, rotations, sizes. Rows top to
 * bottom, three bits each, most significant bit on the left.
 */
const GLYPHS: Record<string, readonly number[]> = {
    a: [2, 5, 7, 5, 5], b: [6, 5, 6, 5, 6], c: [3, 4, 4, 4, 3], d: [6, 5, 5, 5, 6],
    e: [7, 4, 6, 4, 7], f: [7, 4, 6, 4, 4], g: [3, 4, 5, 5, 3], h: [5, 5, 7, 5, 5],
    i: [7, 2, 2, 2, 7], j: [1, 1, 1, 5, 2], k: [5, 5, 6, 5, 5], l: [4, 4, 4, 4, 7],
    m: [5, 7, 7, 5, 5], n: [6, 5, 5, 5, 5], o: [2, 5, 5, 5, 2], p: [6, 5, 6, 4, 4],
    q: [2, 5, 5, 6, 3], r: [6, 5, 6, 5, 5], s: [3, 4, 2, 1, 6], t: [7, 2, 2, 2, 2],
    u: [5, 5, 5, 5, 7], v: [5, 5, 5, 5, 2], w: [5, 5, 7, 7, 5], x: [5, 5, 2, 5, 5],
    y: [5, 5, 2, 2, 2], z: [7, 1, 2, 4, 7],
    '0': [7, 5, 5, 5, 7], '1': [2, 6, 2, 2, 7], '2': [6, 1, 2, 4, 7], '3': [6, 1, 2, 1, 6],
    '4': [5, 5, 7, 1, 1], '5': [7, 4, 6, 1, 6], '6': [3, 4, 7, 5, 7], '7': [7, 1, 2, 2, 2],
    '8': [7, 5, 7, 5, 7], '9': [7, 5, 7, 1, 6],
    _: [0, 0, 0, 0, 7], '-': [0, 0, 7, 0, 0], '.': [0, 0, 0, 0, 2], ' ': [0, 0, 0, 0, 0],
    '×': [0, 5, 2, 5, 0], '/': [1, 1, 2, 4, 4],
};
const GLYPH_W = 4;

function text(canvas: Canvas, x: number, y: number, value: string, colour: Rgba): void {
    for (const [index, char] of [...value.toLowerCase()].entries()) {
        const rows = GLYPHS[char] ?? GLYPHS['.'];
        rows.forEach((bits, row) => {
            for (let col = 0; col < 3; col++) {
                if (bits & (4 >> col)) canvas.blend(x + index * GLYPH_W + col, y + row, colour);
            }
        });
    }
}

interface Art {
    image: RgbaImage;
    frame: { x: number; y: number; w: number; h: number };
}

interface Piece {
    def: FurnitureDef;
    audit: ProjectionAudit;
    art: Art | null;
    /** The `rotatedTexture` drawing, which rot 1 and 3 draw instead. */
    rotated: Art | null;
    turnaround: Art | null;
    /** A box candidate's measured cut (null: none found, or no pixels); absent for any other row. */
    cut?: BoxCut | null;
}

interface Tile {
    piece: Piece;
    rot: Rot;
    w: number;
    h: number;
    /** Where cell (0, 0) of the footprint sits inside the tile. */
    origin: { x: number; y: number };
}

const MARGIN = 4;
const LABEL_H = 14;

function layoutTile(piece: Piece, rot: Rot): Tile {
    const footprint = rotatedFootprintOf(piece.def, rot);
    const box = propDrawBox(piece.def, { x: 0, y: 0, rot }, { x: 0, y: 0 });
    // The union of the footprint and the art, rounded out to whole cells so
    // the floor grid under it is whole.
    const left = Math.floor(Math.min(0, box.x - box.w / 2) / CELL_PX) * CELL_PX;
    const right = Math.ceil(Math.max(footprint.w * CELL_PX, box.x + box.w / 2) / CELL_PX) * CELL_PX;
    const extension = rot === 0 && piece.art && piece.def.floorTop ? floorTopExtension(piece.def, piece.art.image.height) : 0;
    const top = Math.floor(Math.min(0, box.y - box.h - extension) / CELL_PX) * CELL_PX;
    const bottom = Math.max(footprint.h * CELL_PX, box.y);
    const label = Math.max(piece.def.id.length, 12) * GLYPH_W;
    const w = Math.max(right - left, label) + MARGIN * 2;
    const h = bottom - top + LABEL_H + MARGIN * 2;
    const gridW = right - left;
    return { piece, rot, w, h, origin: { x: (w - gridW) / 2 - left, y: LABEL_H + MARGIN - top } };
}

function drawTile(canvas: Canvas, tile: Tile, x0: number, y0: number): void {
    const { piece, rot } = tile;
    const footprint = rotatedFootprintOf(piece.def, rot);
    const ox = x0 + tile.origin.x;
    const oy = y0 + tile.origin.y;
    canvas.rect(x0, y0, tile.w, tile.h, PAPER);
    canvas.rect(x0, y0, tile.w, 3, VERDICT_COLOUR[piece.audit.verdict.kind]);
    text(canvas, x0 + 2, y0 + 4, piece.def.id, INK);
    const size = `${footprint.w}×${footprint.h}${piece.def.rotations > 1 ? ` r${rot}` : ''}`;
    text(canvas, x0 + 2, y0 + 4 + 6, size, INK);

    // The floor: whole cells from the tile's grid edge, a checker with lines.
    const gridLeft = ox - Math.ceil((ox - x0 - MARGIN) / CELL_PX) * CELL_PX;
    const gridTop = oy - Math.ceil((oy - y0 - LABEL_H - MARGIN) / CELL_PX) * CELL_PX;
    // Clipped to the tile's inside, so a grid never runs into its neighbour.
    const [innerLeft, innerTop] = [x0 + MARGIN, y0 + LABEL_H + MARGIN];
    const [innerRight, innerBottom] = [x0 + tile.w - MARGIN, y0 + tile.h - MARGIN];
    for (let cy = gridTop; cy < innerBottom; cy += CELL_PX) {
        for (let cx = gridLeft; cx < innerRight; cx += CELL_PX) {
            const parity = (Math.round((cx - ox) / CELL_PX) + Math.round((cy - oy) / CELL_PX)) & 1;
            const [left, top] = [Math.max(cx, innerLeft), Math.max(cy, innerTop)];
            const w = Math.min(cx + CELL_PX, innerRight) - left;
            const h = Math.min(cy + CELL_PX, innerBottom) - top;
            if (w <= 0 || h <= 0) continue;
            canvas.rect(left, top, w, h, parity ? FLOOR_B : FLOOR_A);
            if (cy >= innerTop) canvas.rect(left, cy, w, 1, GRID);
            if (cx >= innerLeft) canvas.rect(cx, top, 1, h, GRID);
        }
    }
    canvas.rect(ox, oy, footprint.w * CELL_PX, footprint.h * CELL_PX, FOOTPRINT_FILL);

    // The art, exactly where the game puts it: origin (0.5, 1) at the box's x/y.
    const box = propDrawBox(piece.def, { x: 0, y: 0, rot }, { x: ox, y: oy });
    const art = box.sheet === piece.def.baseTexture ? piece.art
        : box.sheet === piece.def.turnaround?.sheet ? piece.turnaround : piece.rotated;
    if (art) {
        let { image, frame } = art;
        if (box.frame) {
            const index = Number(box.frame.slice('turnaround-'.length));
            frame = { ...frame, x: index * frame.w };
        }
        if (piece.def.boxTop !== undefined && rot > 0 && !box.frame) {
            // Box rows are stills: their cut is into the whole source picture.
            image = composeBoxView(piece.def, image, rot);
            frame = { x: 0, y: 0, w: image.width, h: image.height };
        }
        const floor = floorTopDrawBox(piece.def, { x: 0, y: 0, rot }, { x: ox, y: oy });
        if (floor) {
            const extension = floorTopExtension(piece.def, image.height);
            image = composeFloorTop(piece.def, image);
            frame = { x: 0, y: 0, w: image.width, h: image.height };
            box.h += extension;
        }
        const left = Math.round(box.x - box.w / 2);
        const top = Math.round(box.y - box.h);
        for (let j = 0; j < box.h; j++) {
            for (let i = 0; i < box.w; i++) {
                const u = Math.floor(((box.flipX ? box.w - 1 - i : i) + 0.5) * (frame.w / box.w));
                const v = Math.floor((j + 0.5) * (frame.h / box.h));
                const at = ((frame.y + v) * image.width + frame.x + u) * 4;
                const d = image.data;
                canvas.blend(left + i, top + j, [d[at], d[at + 1], d[at + 2], d[at + 3]]);
            }
        }
    } else {
        text(canvas, ox + 2, oy + 2, 'no art', INK);
    }
    canvas.outline(ox, oy, footprint.w * CELL_PX, footprint.h * CELL_PX, FOOTPRINT_LINE);
}

const VERDICT_ORDER = { 'new-art': 0, 'fix-anchor': 1, ok: 2 } as const;

// ─── the box-cut panel (doc 58 §2.3–2.4) ───

/** Anything the sheet lays out: a size in display px and how to paint it there. */
interface Block {
    w: number;
    h: number;
    paint(canvas: Canvas, x: number, y: number): void;
}

const CUT_MARK: Rgba = [230, 30, 40, 255];
const STRETCH_WARN: Rgba = [200, 110, 0, 255];
const BOX_STATE_COLOUR = {
    written: [70, 160, 90, 255],
    proposed: [225, 160, 40, 255],
    rejected: [210, 60, 60, 255],
    'no cut': [150, 150, 150, 255],
} as const satisfies Record<string, Rgba>;
/** Over this the top strip is visibly blocky (doc 58 §2.3): the human's call. */
const STRETCH_FLAG = 2;
const STRIP_GAP = 6;

/** Paint rows `[v0, v1)` of a frame into a `w × h` box, nearest-neighbour. */
function paintStrip(canvas: Canvas, art: Art, v0: number, v1: number, x: number, y: number, w: number, h: number): void {
    const { image, frame } = art;
    for (let j = 0; j < h; j++) {
        const v = Math.min(frame.h - 1, Math.floor(v0 + ((j + 0.5) * (v1 - v0)) / h));
        for (let i = 0; i < w; i++) {
            const u = Math.floor(((i + 0.5) * frame.w) / w);
            const at = ((frame.y + v) * image.width + frame.x + u) * 4;
            const d = image.data;
            canvas.blend(x + i, y + j, [d[at], d[at + 1], d[at + 2], d[at + 3]]);
        }
    }
}

function boxState(piece: Piece): keyof typeof BOX_STATE_COLOUR {
    if (piece.def.boxTop !== undefined) return 'written';
    if (piece.def.id in BOX_CUT_REJECTED) return 'rejected';
    return piece.cut ? 'proposed' : 'no cut';
}

/**
 * One tile per box candidate: the picture with the cut marked in red on
 * both sides, then the top strip laid over its `footprint.h × 16` px of
 * floor as the 3D top would sample it, then the front strip down to the
 * feet. The bar says where the row stands — green written, amber proposed,
 * red rejected, grey no cut found — and the second label line gives the
 * cut and the stretch, amber over 2×.
 */
function boxCutBlocks(pieces: readonly Piece[]): Block[] {
    return pieces
        .filter(piece => piece.cut !== undefined && piece.art)
        .map(piece => {
            const art = piece.art!;
            const { w, h } = piece.audit.art;
            const cut = piece.cut;
            const depth = piece.def.footprint.h * CELL_PX;
            const front = cut ? Math.max(1, Math.round(h - cut.boxTop - (piece.def.feet ?? 0))) : 0;
            const stripsW = cut ? w * 2 + STRIP_GAP * 2 : 0;
            const tileW = Math.max(w + 4 + stripsW, piece.def.id.length * GLYPH_W, 12 * GLYPH_W) + MARGIN * 2;
            const tileH = Math.max(h, depth, front) + LABEL_H + MARGIN * 2;
            return {
                w: tileW,
                h: tileH,
                paint(canvas: Canvas, x0: number, y0: number) {
                    const state = boxState(piece);
                    canvas.rect(x0, y0, tileW, tileH, PAPER);
                    canvas.rect(x0, y0, tileW, 3, BOX_STATE_COLOUR[state]);
                    text(canvas, x0 + 2, y0 + 4, piece.def.id, INK);
                    const stretch = cut ? boxStretch(cut.boxTop, piece.def.footprint) : 0;
                    const info = cut ? `top ${cut.boxTop} ×${stretch.toFixed(1)}` : 'no cut';
                    text(canvas, x0 + 2, y0 + 10, info, stretch > STRETCH_FLAG ? STRETCH_WARN : INK);
                    const px = x0 + MARGIN + 2;
                    const py = y0 + LABEL_H + MARGIN;
                    paintStrip(canvas, art, 0, art.frame.h, px, py, w, h);
                    if (!cut) return;
                    const mark = py + Math.round(cut.boxTop);
                    canvas.rect(px - 2, mark, 2, 1, CUT_MARK);
                    canvas.rect(px + w, mark, 2, 1, CUT_MARK);
                    const topRows = (cut.boxTop * art.frame.h) / h;
                    const frontRows = ((h - (piece.def.feet ?? 0)) * art.frame.h) / h;
                    const sx = px + w + STRIP_GAP;
                    paintStrip(canvas, art, 0, topRows, sx, py, w, depth);
                    canvas.outline(sx - 1, py - 1, w + 2, depth + 2, FOOTPRINT_LINE);
                    paintStrip(canvas, art, topRows, frontRows, sx + w + STRIP_GAP, py, w, front);
                },
            };
        });
}

// ─── the sheet ───

/**
 * Shelf-pack each section left to right, a new shelf when the next block
 * will not fit and at every section, and blow the lot up 4×.
 */
function sheetImage(sections: readonly (readonly Block[])[]): RgbaImage {
    const SHEET_W = 640;
    const placed: { block: Block; x: number; y: number }[] = [];
    let [x, y, shelf] = [0, 0, 0];
    for (const section of sections.filter(blocks => blocks.length > 0)) {
        if (placed.length > 0) [x, y, shelf] = [0, y + shelf + 8, 0];
        for (const block of section) {
            if (x > 0 && x + block.w > SHEET_W) {
                [x, y, shelf] = [0, y + shelf + 2, 0];
            }
            placed.push({ block, x, y });
            x += block.w + 2;
            shelf = Math.max(shelf, block.h);
        }
    }
    const height = Math.max(1, y + shelf);
    const canvas = new Canvas(SHEET_W, height);
    canvas.rect(0, 0, SHEET_W, height, [255, 255, 255, 255]);
    for (const { block, x: bx, y: by } of placed) block.paint(canvas, bx, by);

    // 4× nearest-neighbour.
    const out = new Uint8Array(SHEET_W * SCALE * height * SCALE * 4);
    for (let j = 0; j < height * SCALE; j++) {
        for (let i = 0; i < SHEET_W * SCALE; i++) {
            const from = (Math.floor(j / SCALE) * SHEET_W + Math.floor(i / SCALE)) * 4;
            out.set(canvas.data.subarray(from, from + 4), (j * SHEET_W * SCALE + i) * 4);
        }
    }
    return { width: SHEET_W * SCALE, height: height * SCALE, data: out };
}

/** The box-cut panel, then every piece at every rotation, `new-art` rows first. */
function contactSheet(pieces: readonly Piece[]): RgbaImage {
    const ordered = [...pieces].sort(
        (a, b) => VERDICT_ORDER[a.audit.verdict.kind] - VERDICT_ORDER[b.audit.verdict.kind],
    );
    const tiles = ordered.flatMap(piece =>
        allowedRotations(piece.def).map(rot => {
            const tile = layoutTile(piece, rot as Rot);
            return { w: tile.w, h: tile.h, paint: (canvas: Canvas, x: number, y: number) => drawTile(canvas, tile, x, y) };
        }),
    );
    return sheetImage([boxCutBlocks(pieces), tiles]);
}

// ─── main ───

async function main(): Promise<void> {
    const { source, sheets } = await readManifest();
    const defs = Object.values(FURNITURE_REGISTRY);
    if (defs.length < 200) fail(`only ${defs.length} furniture rows — the registry did not evaluate`);

    const unlisted: string[] = [];
    const unstaged: string[] = [];
    const pieces: Piece[] = [];
    // Eight requests at a time — enough to be quick, few enough to be polite.
    const queue = [...defs];
    const work = async () => {
        for (let def = queue.shift(); def; def = queue.shift()) {
            const read = async (key: string | undefined): Promise<Art | null> => {
                const sheet = key ? sheets.get(key) : undefined;
                if (key && !sheet) unlisted.push(`${def.id} (${key})`);
                const image = sheet ? await readPng(sheet) : null;
                if (sheet && !image) unstaged.push(def.id);
                return sheet && image ? { image, frame: drawnFrame(def, sheet, image) } : null;
            };
            const art = await read(def.baseTexture);
            if (art && def.floorTop) {
                const crop = def.floorTop;
                if (crop.x < 0 || crop.y < 0 || crop.w <= 0 || crop.h <= 0
                    || crop.x + crop.w > art.frame.w || crop.y + crop.h > art.frame.h) {
                    fail(`${def.id}: floor top crop outside its source frame`);
                }
                for (let y = crop.y; y < crop.y + crop.h; y++) {
                    for (let x = crop.x; x < crop.x + crop.w; x++) {
                        if (art.image.data[((art.frame.y + y) * art.image.width + art.frame.x + x) * 4 + 3] < 128) {
                            fail(`${def.id}: floor top crop contains transparent pixels`);
                        }
                    }
                }
            }
            const rotated = await read(def.rotatedTexture);
            const turnaround = await read(def.turnaround?.sheet);
            if (turnaround && def.turnaround) {
                const sheet = sheets.get(def.turnaround.sheet)!;
                if (turnaround.image.width !== sheet.width || turnaround.image.height !== sheet.height
                    || sheet.width !== sheet.frame_width * sheet.frames_per_row || sheet.height !== sheet.frame_height) {
                    fail(`${sheet.key}: turnaround PNG dimensions disagree with the manifest's single-row strip`);
                }
                turnaround.frame = { x: 0, y: 0, w: sheet.frame_width, h: sheet.frame_height };
            }
            const silhouette = (of: Art | null): Silhouette | null => of && measureSilhouette(of.image, of.frame);
            const audit = auditRow(def, silhouette(art), silhouette(rotated));
            // Doc 58 §2.4: a box candidate's cut, measured on the picture rot 0 draws.
            const cut = isBoxCandidate(def) ? art && proposeBoxTop(art.image, audit.art, art.frame) : undefined;
            pieces.push({ def, audit, art, rotated, turnaround, ...(cut === undefined ? {} : { cut }) });
        }
    };
    await Promise.all(Array.from({ length: FROM ? 1 : 8 }, work));
    // Back into registry order: the fetches finish in any order.
    const order = new Map(defs.map((def, i) => [def.id, i]));
    pieces.sort((a, b) => order.get(a.def.id)! - order.get(b.def.id)!);

    const audits = pieces.map(piece => piece.audit);
    const summary = summarise(audits);
    const rows = pieces.map(piece => ({
        ...piece.audit,
        kind3d: furniture3dKind(piece.def),
        ...(piece.def.floorTop ? { floorTop: {
            crop: piece.def.floorTop,
            sourceSha256: pngHashes.get(piece.def.baseTexture) ?? null,
            opaquePixels: piece.art ? piece.def.floorTop.w * piece.def.floorTop.h : null,
            draw: floorTopDrawBox(piece.def, { x: 0, y: 0, rot: 0 }, { x: 0, y: 0 }),
        } } : {}),
        ...(piece.def.turnaround ? { turnaround: {
            manifest: sheets.get(piece.def.turnaround.sheet) ?? null,
            sha256: pngHashes.get(piece.def.turnaround.sheet) ?? null,
            frames: piece.turnaround ? Array.from(
                { length: sheets.get(piece.def.turnaround.sheet)!.frames_per_row },
                (_, index) => {
                    const art = piece.turnaround!;
                    const silhouette = measureSilhouette(art.image, { ...art.frame, x: index * art.frame.w });
                    const spans = silhouette.spans.filter((span): span is readonly [number, number] => span !== null);
                    const top = silhouette.spans.findIndex(span => span !== null);
                    const bottom = silhouette.h - 1 - feetGap(silhouette);
                    const left = Math.min(...spans.map(span => span[0]));
                    const right = Math.max(...spans.map(span => span[1]));
                    return { index, opaque: { x: left, y: top, w: right - left + 1, h: bottom - top + 1 }, feetEmptyPx: feetGap(silhouette) };
                },
            ) : [],
        } } : {}),
        ...(piece.cut === undefined ? {} : { boxTopProposed: piece.cut?.boxTop ?? null }),
    }));
    const kinds3d: Record<Furniture3dKind, number> = { 'floor-decal': 0, 'wall-decal': 0, card: 0, box: 0, turnaround: 0 };
    for (const row of rows) kinds3d[row.kind3d]++;
    const report = {
        $comment:
            'Generated by `pnpm run audit:furniture-projection` (scripts/audit-furniture-projection.ts). ' +
            'Rules and verdicts: design doc 56 §1, src/app/features/home/lib/projection-audit.ts. ' +
            '`kind3d`: design doc 58 §2.4, src/app/shared/lib/home-layout/furniture-3d-kind.ts. ' +
            '`boxTopProposed` (box candidates only, null when no cut was found): doc 58 §2.3, `proposeBoxTop`. ' +
            '`turnaround`: the manifest entry, PNG SHA-256 and each view\'s opaque box/empty feet, read in this audit. ' +
            'Do not edit by hand.',
        source,
        rules: Object.fromEntries(
            Object.entries(PROJECTION_RULE_LETTERS).map(([rule, letter]) => [letter, rule]),
        ),
        summary,
        kinds3d,
        unlisted,
        ...(unstaged.length > 0 ? { unstaged } : {}),
        rows,
    };
    // One row per line, so a re-run's diff is one line per piece that moved.
    const head = JSON.stringify({ ...report, rows: [] }, null, 2).replace(/\n {2}"rows": \[\]\n\}$/, '');
    const body = rows.map(row => `    ${JSON.stringify(row)}`).join(',\n');
    writeFileSync(OUT_JSON, `${head}\n  "rows": [\n${body}\n  ]\n}\n`);

    console.log(`Furniture projection audit — ${summary.rows} rows, pixels from the ${source}`);
    console.log(`  ok ${summary.ok}   fix-anchor ${summary.fixAnchor}   new-art ${summary.newArt}`);
    console.log(
        `  rows per rule: ${Object.entries(summary.byRule)
            .map(([rule, n]) => `(${PROJECTION_RULE_LETTERS[rule as keyof typeof PROJECTION_RULE_LETTERS]}) ${rule} ${n}`)
            .join(', ')}`,
    );
    console.log(
        `  3D kinds: ${Object.entries(kinds3d)
            .map(([kind, n]) => `${kind} ${n}`)
            .join(', ')}`,
    );
    const candidates = pieces.filter(piece => piece.cut !== undefined);
    const states = Object.fromEntries(Object.keys(BOX_STATE_COLOUR).map(state => [state, 0])) as Record<
        keyof typeof BOX_STATE_COLOUR,
        number
    >;
    for (const piece of candidates) states[boxState(piece)]++;
    console.log(
        `  box candidates ${candidates.length}: ` +
            Object.entries(states)
                .map(([state, n]) => `${state} ${n}`)
                .join(', '),
    );
    for (const piece of candidates) {
        const { boxTop } = piece.def;
        if (boxTop === undefined) continue;
        const stretch = boxStretch(boxTop, piece.def.footprint).toFixed(2);
        const proposed = piece.cut?.boxTop ?? null;
        const note = proposed === boxTop ? '' : `   ✗ the audit proposes ${proposed}`;
        console.log(`    ${piece.def.id.padEnd(24)} boxTop ${String(boxTop).padStart(4)}  stretch ×${stretch}${note}`);
    }
    if (unlisted.length > 0) console.log(`  not in the manifest, not probed: ${unlisted.join(', ')}`);
    if (unstaged.length > 0) console.log(`  listed but not in ${FROM}, judged without pixels: ${unstaged.length} rows`);
    console.log(`  wrote ${OUT_JSON.slice(APP.length + 1)}`);

    if (WRITE_SHEET) {
        mkdirSync(SHEET_DIR, { recursive: true });
        const sheetPath = join(SHEET_DIR, 'projection-contact.png');
        const shown = ONLY ? pieces.filter(piece => ONLY.has(piece.def.id)) : pieces;
        const sheet = contactSheet(shown);
        writeFileSync(sheetPath, encodePng(sheet));
        console.log(`  wrote ${sheetPath.slice(APP.length + 1)} (${sheet.width}×${sheet.height})`);
        // The panel alone as well: the whole sheet is too tall to read the cuts on.
        const panelPath = join(SHEET_DIR, 'box-cuts.png');
        const panel = sheetImage([boxCutBlocks(shown)]);
        writeFileSync(panelPath, encodePng(panel));
        console.log(`  wrote ${panelPath.slice(APP.length + 1)} (${panel.width}×${panel.height})`);
    }
}

await main();
