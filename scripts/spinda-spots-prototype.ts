/**
 * Spinda's spots, prototyped (#7054, doc 94). Owner, 2026-12-19: "Ideally its
 * a programmable feature as we can't have this many sprites loaded. Maybe we
 * can load in the patterns overtop base spinda?" This script is the evidence
 * the doc's comparison rests on. It changes nothing the game ships.
 *
 * Since 2026-12-21 its pictures come from the shipping painter,
 * `src/app/shared/lib/sprites/spinda-spots/` (doc 94 §10.1): the spot model,
 * the ramps, the head table and the per-frame table that
 * `scripts/emit-spinda-spot-map.ts` generates. What is left here is the
 * evidence around it.
 *
 * It reads Spinda's (0327) normal and shiny sheets for the town player set
 * (`HUB_PLAYER_ANIMATIONS`) and the dungeon floor (`DUNGEON_ACTOR_ANIMATIONS`),
 * with each animation's `offset_data`, and:
 *
 * - finds the coat ramps by diffing the two coats pixel for pixel (the sheets
 *   share one layout, so a color that changes between them is the coat's);
 * - reports what `readBody` (`cosmetic-fit-analysis.ts`) makes of Spinda and
 *   what the draft heading classifier makes of each animation, against the
 *   shipped per-frame headings;
 * - erases SpriteCollab's painted spots and paints seeded patterns with
 *   `paintSpotFrames` and `paintSpotPortrait`, the painter Phaser, three.js
 *   and the DOM share;
 * - writes contact sheets into `docs/design/spinda-spots/`: stock, the mask,
 *   erased and six seeds, eight facings, over Idle, Walk and Attack, in both
 *   coats; one seed over every Walk frame of every facing; and the portraits;
 * - prints the bytes each approach holds per Spinda, and with `--bench` the
 *   shipping kernel's paint time in a real Chromium canvas, unthrottled and
 *   with the CPU throttled 4x over CDP (`Emulation.setCPUThrottlingRate`).
 *
 *   node --experimental-transform-types --import ./scripts/ts-extension-resolver.mjs \
 *       scripts/spinda-spots-prototype.ts [--out <dir>] [--bench] [--json <file>]
 *
 * Doc 94's numbers are `--bench --json docs/design/spinda-spots/numbers.json`.
 * Reads the CDN through a disk cache (`PMD_SPINDA_SPOTS_CACHE`, default
 * `~/.cache/pmd-online-spinda-spots`), so a second run reads no network.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pngjs from 'pngjs';
import { hashString } from '@singularity/pmd-contracts';
import { assetBase } from './assets/asset-base.ts';
import { readBody } from './cosmetic-fit-analysis.ts';
import type { FitFrame, FrameParts } from './cosmetic-fit-analysis.ts';
import { accessoryFrame } from '../src/app/shared/lib/sprites/accessory-pose.ts';
import type { OffsetData, OffsetFrame } from '../src/app/shared/lib/sprites/accessory-pose.ts';
import { DUNGEON_ACTOR_ANIMATIONS, HUB_NPC_ANIMATIONS, HUB_PLAYER_ANIMATIONS } from '../src/app/shared/config/sprite-animation-sets.ts';
import {
    PORTRAIT_SIZE, SPINDA_COATS, SPINDA_HEAD, SPINDA_PORTRAIT_RAMPS, SPINDA_SPRITE_RAMPS, SPRITE_PITCH,
    eraseSpotFrames, paintSpotFrames, paintSpotPortrait, spotsOf, spriteHeadOf,
} from '../src/app/shared/lib/sprites/spinda-spots/spinda-spots.ts';
import type { HeadEllipse, PaintCell, SpindaCoat, SpotFrame, SpotPaintStats } from '../src/app/shared/lib/sprites/spinda-spots/spinda-spots.ts';
import { paintSpotCells } from '../src/app/shared/lib/sprites/spinda-spots/paint-spots.ts';
import { SPOT_EDGE_MAX } from '../src/app/shared/lib/sprites/spinda-spots/spot-pattern.ts';
import { SPINDA_FRAME_HEADS } from '../src/app/shared/lib/sprites/spinda-spots/spinda-spot-map.generated.ts';

const { PNG } = pngjs;
const HERE = dirname(fileURLToPath(import.meta.url));
const DEX = '0327';
/** The animations the sheets show: the two every body plays, and one attack. */
const SHEET_ANIMATIONS = ['Idle', 'Walk', 'Attack'] as const;
/** The seeds the sheets show: both ends of every nibble, the middle, and three hashes. */
export const SHEET_SEEDS: readonly number[] = [
    0x00000001,
    0xffffffff,
    0x77777777,
    hashString('spinda-a'),
    hashString('spinda-b'),
    hashString('spinda-c'),
];

// ── Assets ──────────────────────────────────────────────────────────────────

export interface AnimFiles { Anim?: { image?: string; json?: string }; offset_data?: string }
export interface ManifestVariant {
    metadata?: { path?: string; is_shiny?: boolean; is_altcolor?: boolean; name?: string };
    animations?: Record<string, { files?: AnimFiles }>;
}
export interface Manifest { default_variant?: string; variants?: Record<string, ManifestVariant> }
export interface AtlasCell { frame: { x: number; y: number; w: number; h: number }; spriteSourceSize: { x: number; y: number }; sourceSize: { w: number; h: number } }
export interface Atlas { frames: Record<string, AtlasCell> }

export class AssetCache {
    constructor(private readonly base: string, private readonly dir: string) {}

    async bytes(rel: string): Promise<Buffer | null> {
        const file = join(this.dir, rel);
        if (existsSync(file)) return readFileSync(file);
        if (existsSync(file + '.404')) return null;
        for (let attempt = 0; attempt < 4; attempt++) {
            try {
                const res = await fetch(`${this.base}/${rel}`);
                if (res.status === 404) {
                    mkdirSync(dirname(file), { recursive: true });
                    writeFileSync(file + '.404', '');
                    return null;
                }
                if (res.ok) {
                    const body = Buffer.from(await res.arrayBuffer());
                    mkdirSync(dirname(file), { recursive: true });
                    writeFileSync(file, body);
                    return body;
                }
            } catch {
                /* a hiccup: retry */
            }
            await new Promise(r => setTimeout(r, 600 * (attempt + 1)));
        }
        return null;
    }

    async json<T>(rel: string): Promise<T | null> {
        const body = await this.bytes(rel);
        return body ? JSON.parse(body.toString('utf8')) as T : null;
    }
}

/** One animation's sheet as the game loads it: the atlas PNG, its frames and its dots. */
export interface Sheet {
    animation: string;
    png: Buffer;
    width: number;
    height: number;
    rgba: Uint8Array;
    atlas: Atlas;
    offsets: OffsetData;
}

export async function sheetOf(cache: AssetCache, variant: ManifestVariant, animation: string): Promise<Sheet | null> {
    const files = variant.animations?.[animation]?.files;
    if (!files?.Anim) return null;
    const root = `sprites/${DEX}/${variant.metadata?.path ?? ''}`;
    const [png, atlas, offsets] = await Promise.all([
        cache.bytes(`${root}/${files.Anim.image ?? `${animation}-Anim.png`}`),
        cache.json<Atlas>(`${root}/${files.Anim.json ?? `${animation}-Anim.json`}`),
        files.offset_data ? cache.json<OffsetData>(`${root}/${files.offset_data}`) : Promise.resolve(null),
    ]);
    if (!png || !atlas) return null;
    const image = PNG.sync.read(png);
    return { animation, png, width: image.width, height: image.height, rgba: new Uint8Array(image.data), atlas, offsets: offsets ?? [] };
}

/** One frame of a sheet: where it is in the atlas, its untrimmed box, its facing and its dots. */
export interface SheetFrame {
    animation: string;
    facing: number;
    index: number;
    cell: AtlasCell;
    dots: OffsetFrame | undefined;
}

export function framesOf(sheet: Sheet): SheetFrame[] {
    const out: SheetFrame[] = [];
    for (const [name, cell] of Object.entries(sheet.atlas.frames)) {
        const frame = accessoryFrame(name);
        if (!frame || frame.animation !== sheet.animation) continue;
        const dots = sheet.offsets.find(row => row.direction === frame.directionIndex)?.frames[frame.index];
        out.push({ animation: sheet.animation, facing: frame.directionIndex, index: frame.index, cell, dots });
    }
    return out.sort((a, b) => a.facing - b.facing || a.index - b.index);
}

/** A frame put back in its untrimmed box (what `readBody` and the sheets read). */
/** A frame's id in the heading table: `Walk/2/3` (animation, facing row, index). */
export const frameId = (frame: Pick<SheetFrame, 'animation' | 'facing' | 'index'>) => `${frame.animation}/${frame.facing}/${frame.index}`;

export function untrimmed(rgba: Uint8Array, atlasWidth: number, frame: SheetFrame): FitFrame {
    const { cell } = frame;
    const { w: width, h: height } = cell.sourceSize;
    const out = new Uint8Array(width * height * 4);
    for (let y = 0; y < cell.frame.h; y++) {
        for (let x = 0; x < cell.frame.w; x++) {
            const from = ((cell.frame.y + y) * atlasWidth + cell.frame.x + x) * 4;
            const to = ((cell.spriteSourceSize.y + y) * width + cell.spriteSourceSize.x + x) * 4;
            if (to >= 0 && to + 3 < out.length) out.set(rgba.subarray(from, from + 4), to);
        }
    }
    return { width, height, rgba: out, dots: frame.dots };
}

// ── Ramps ───────────────────────────────────────────────────────────────────

const hex = (rgb: number) => `#${rgb.toString(16).padStart(6, '0')}`;
const rgbAt = (rgba: Uint8Array | Uint8ClampedArray, i: number) => (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
const luma = (rgb: number) => 0.299 * (rgb >> 16) + 0.587 * ((rgb >> 8) & 255) + 0.114 * (rgb & 255);

/** The two coats' ramps, from a pixel-for-pixel diff of the same sheet in both. */
export interface CoatRamps {
    /** Opaque colors the coats share (outline, fur and its shades, the odd detail): color → pixel count. */
    shared: Map<number, number>;
    /** Colors that change between the coats: normal → shiny, with the pixel count. */
    swapped: Map<number, { shiny: number; count: number }>;
    /** The fur ramp, light to dark: shared colors that are neither outline nor a one-off. */
    fur: number[];
    /** The spot ramp, light to dark, in each coat. */
    spot: { normal: number[]; shiny: number[] };
}

export function coatRamps(normal: readonly Sheet[], shiny: readonly Sheet[]): CoatRamps {
    const shared = new Map<number, number>();
    const swapped = new Map<number, { shiny: number; count: number }>();
    for (const sheet of normal) {
        const twin = shiny.find(s => s.animation === sheet.animation);
        if (!twin || twin.width !== sheet.width || twin.height !== sheet.height) continue;
        for (let i = 0; i < sheet.rgba.length; i += 4) {
            if (!sheet.rgba[i + 3]) continue;
            const a = rgbAt(sheet.rgba, i);
            const b = rgbAt(twin.rgba, i);
            if (a === b) shared.set(a, (shared.get(a) ?? 0) + 1);
            else {
                const row = swapped.get(a) ?? { shiny: b, count: 0 };
                row.count++;
                swapped.set(a, row);
            }
        }
    }
    const total = [...shared.values()].reduce((a, b) => a + b, 0);
    // The fur is the shared colors that are neither the outline (black) nor under 1% of the pixels.
    const fur = [...shared].filter(([c, n]) => c !== 0 && n >= total * 0.01).map(([c]) => c).sort((a, b) => luma(b) - luma(a));
    const spotNormal = [...swapped].filter(([, r]) => r.count >= total * 0.01).map(([c]) => c).sort((a, b) => luma(b) - luma(a));
    return { shared, swapped, fur, spot: { normal: spotNormal, shiny: spotNormal.map(c => swapped.get(c)!.shiny) } };
}

// ── The head, as the reports read it ────────────────────────────────────

const median = (values: readonly number[]) => {
    const s = values.filter(Number.isFinite).sort((a, b) => a - b);
    if (!s.length) return NaN;
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * What `readBody` (`cosmetic-fit-analysis.ts`, the hat and glasses reader)
 * makes of Spinda, per facing: its crown and head middle relative to the
 * head dot, its width, and on how many frames it found the eyes. Reported,
 * not used: on Spinda its crown lands on an ear wherever an ear rises over
 * the head's middle, and the eyes never read, because a swirl is a ring of
 * dark pixels wider than `MAX_EYE_CLUSTER_PX` that touches the outline.
 */
export function readBodyHead(framesByFacing: readonly (readonly FitFrame[])[]): { crown: number; hx: number; width: number; eyes: number; frames: number }[] {
    const reading = readBody(framesByFacing);
    return reading.parts.map(all => {
        const list = all.filter((p): p is FrameParts => !!p);
        return {
            crown: median(list.map(p => p.crown - p.head.y)),
            hx: median(list.map(p => p.hx - p.head.x)),
            width: median(list.map(p => p.headWidth)),
            eyes: list.filter(p => p.eye).length,
            frames: all.length,
        };
    });
}


/**
 * Which way a frame's head actually points. Spinda's sheets do not keep to
 * their row: its Walk totters and spins, so a frame in the RIGHT row can
 * show the face straight on. Whole-window matching fails on Spinda (its
 * Idle wobble tilts the head further than a heading changes it), so a frame
 * is described by its INTERIOR dark pixels round the head dot (outline
 * colored, every neighbor opaque: eye swirls, the mouth, the ears' folds):
 * how many, and how far across the silhouette they sit. A back view has
 * none, a profile has them all to one side. The headings' centroids come
 * from every Idle frame of each facing (Idle keeps to its rows), and each
 * frame takes the nearest. The build would ship the result as a generated
 * (animation, facing, frame) → heading table for 0327.
 */
export interface HeadingFeature { dark: number; across: number }

export function headingFeature(frame: FitFrame, outline: number): HeadingFeature | null {
    const at = frame.dots?.black?.[0];
    if (!at) return null;
    const opaque = (x: number, y: number) => x >= 0 && y >= 0 && x < frame.width && y < frame.height && frame.rgba[(y * frame.width + x) * 4 + 3] > 0;
    let dark = 0;
    let darkX = 0;
    let all = 0;
    let allX = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    for (let y = at.y - 14; y <= at.y + 4; y++) {
        for (let x = at.x - 12; x <= at.x + 12; x++) {
            if (!opaque(x, y)) continue;
            all++;
            allX += x;
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            if (rgbAt(frame.rgba, (y * frame.width + x) * 4) !== outline) continue;
            let inner = true;
            for (let dy = -1; dy <= 1 && inner; dy++) for (let dx = -1; dx <= 1; dx++) if (!opaque(x + dx, y + dy)) inner = false;
            if (!inner) continue;
            dark++;
            darkX += x;
        }
    }
    if (!all) return null;
    const half = Math.max(1, (maxX - minX) / 2);
    return { dark, across: dark ? (darkX / dark - allX / all) / half : 0 };
}

/**
 * The frame's heading: its own row unless an ADJACENT heading (±45°, the
 * furthest a totter swings Spinda's head) describes it better by a clear
 * margin. Back views have too few interior pixels to tell apart and keep
 * their row.
 */
export function headingOf(feature: HeadingFeature, row: number, centroids: readonly (HeadingFeature | null)[]): number {
    if (row >= 3 && row <= 5) return row;
    const dist = (heading: number) => {
        const c = centroids[heading];
        return c ? Math.abs(feature.dark - c.dark) / 10 + Math.abs(feature.across - c.across) / 0.1 : Infinity;
    };
    let best = row;
    let bestD = dist(row) - HEADING_MARGIN;
    for (const heading of [(row + 7) % 8, (row + 1) % 8]) {
        const d = dist(heading);
        if (d < bestD) {
            bestD = d;
            best = heading;
        }
    }
    return best;
}
/** How much closer a neighbor must be before a frame leaves its row. */
export const HEADING_MARGIN = 0.5;

/** A sheet frame as the shipping painter takes it (`SpotFrame`, `spinda-spots.ts`). */
export function spotFrameOf(frame: SheetFrame): SpotFrame {
    const { cell } = frame;
    return {
        x: cell.frame.x, y: cell.frame.y, w: cell.frame.w, h: cell.frame.h,
        row: frame.facing, offsets: frame.dots,
        sourceX: cell.spriteSourceSize.x, sourceY: cell.spriteSourceSize.y,
        animation: frame.animation, index: frame.index,
    };
}

/** A copy of a sheet's pixels, painted by the shipping painter: a seed's spots, or (seed 0) the stock spots erased and none painted. */
export function painted(sheet: Sheet, coat: SpindaCoat, seed: number): { rgba: Uint8Array; stats: SpotPaintStats } {
    const rgba = new Uint8Array(sheet.rgba);
    const frames = framesOf(sheet).map(spotFrameOf);
    const stats = seed ? paintSpotFrames(rgba, sheet.width, frames, seed, coat) : eraseSpotFrames(rgba, sheet.width, frames, coat);
    return { rgba, stats };
}

/** Each frame's rectangle and head (`spriteHeadOf`, the shipping table), in the atlas. */
export function cellsOf(sheet: Sheet): PaintCell[] {
    return framesOf(sheet).map(spotFrameOf).map(f => ({ x: f.x, y: f.y, w: f.w, h: f.h, head: spriteHeadOf(f) }));
}


// ── Contact sheets ──────────────────────────────────────────────────────────

/** One cell of a contact sheet: an atlas's pixels and the frame in it to draw, centered on its head dot. */
export interface DrawCell { rgba: Uint8Array; width: number; frame: SheetFrame; ring?: HeadEllipse }

const INK = [60, 52, 40] as const;
/** A 3x5 pixel font for the row and column labels (digits, capitals, a few marks). */
const GLYPHS: Readonly<Record<string, string>> = {
    '0': '111101101101111', '1': '010110010010111', '2': '111001111100111', '3': '111001111001111', '4': '101101111001001',
    '5': '111100111001111', '6': '111100111101111', '7': '111001001001001', '8': '111101111101111', '9': '111101111001111',
    A: '010101111101101', B: '110101110101110', C: '111100100100111', D: '110101101101110', E: '111100110100111',
    F: '111100110100100', G: '111100101101111', H: '101101111101101', I: '111010010010111', K: '101110100110101',
    L: '100100100100111', M: '101111111101101', N: '110101101101101', O: '111101101101111', P: '111101111100100',
    R: '110101110101101', S: '111100111001111', T: '111010010010010', U: '101101101101111', W: '101101111111101',
    X: '101101010101101', Y: '101101010010010', ' ': '000000000000000', '-': '000000111000000', ':': '000010000010000',
};

function label(png: InstanceType<typeof PNG>, text: string, x0: number, y0: number, scale: number): void {
    let x = x0;
    for (const ch of text.toUpperCase()) {
        const glyph = GLYPHS[ch] ?? GLYPHS[' '];
        for (let gy = 0; gy < 5; gy++) {
            for (let gx = 0; gx < 3; gx++) {
                if (glyph[gy * 3 + gx] !== '1') continue;
                for (let dy = 0; dy < scale; dy++) {
                    for (let dx = 0; dx < scale; dx++) {
                        const px = x + gx * scale + dx;
                        const py = y0 + gy * scale + dy;
                        if (px < 0 || py < 0 || px >= png.width || py >= png.height) continue;
                        const i = (py * png.width + px) * 4;
                        png.data[i] = INK[0];
                        png.data[i + 1] = INK[1];
                        png.data[i + 2] = INK[2];
                        png.data[i + 3] = 255;
                    }
                }
            }
        }
        x += 4 * scale;
    }
}

/**
 * Rows of cells at `scale`, each centered on its frame's head dot, with a
 * label column on the left and a header row of column labels.
 */
export function contactSheet(rows: readonly { name: string; cells: readonly (DrawCell | null)[] }[], columns: readonly string[], opts: { scale?: number; cell?: number } = {}): Buffer {
    const scale = opts.scale ?? 3;
    const size = opts.cell ?? 48;
    const labelW = 36 * 2;
    const headerH = 9 * 2;
    const cols = Math.max(columns.length, ...rows.map(r => r.cells.length));
    const width = labelW + cols * size * scale;
    const height = headerH + rows.length * size * scale;
    const png = new PNG({ width, height });
    png.data.fill(255);
    const put = (x: number, y: number, c: readonly number[], a = 255) => {
        if (x < 0 || y < 0 || x >= width || y >= height) return;
        const i = (y * width + x) * 4;
        const t = a / 255;
        for (let k = 0; k < 3; k++) png.data[i + k] = Math.round(png.data[i + k] * (1 - t) + c[k] * t);
        png.data[i + 3] = 255;
    };
    columns.forEach((name, c) => label(png, name, labelW + c * size * scale + 4, 4, 2));
    rows.forEach((row, r) => {
        const y0 = headerH + r * size * scale;
        label(png, row.name, 2, y0 + (size * scale) / 2 - 5, 2);
        row.cells.forEach((cell, c) => {
            const x0 = labelW + c * size * scale;
            const ground = (r + c) % 2 ? [226, 218, 190] : [236, 229, 204];
            for (let y = 0; y < size * scale; y++) for (let x = 0; x < size * scale; x++) put(x0 + x, y0 + y, ground);
            if (!cell) return;
            const { frame } = cell;
            const f = frame.cell;
            const head = frame.dots?.black?.[0] ?? { x: f.sourceSize.w / 2, y: f.sourceSize.h / 2 };
            const ox = Math.round(size / 2 - head.x) + f.spriteSourceSize.x;
            const oy = Math.round(size * 0.5 - head.y) + f.spriteSourceSize.y;
            const dot = (fx: number, fy: number, color: readonly number[], a = 255) => {
                if (fx < 0 || fy < 0 || fx >= size || fy >= size) return;
                for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) put(x0 + fx * scale + dx, y0 + fy * scale + dy, color, a);
            };
            for (let y = 0; y < f.frame.h; y++) {
                for (let x = 0; x < f.frame.w; x++) {
                    const i = ((f.frame.y + y) * cell.width + f.frame.x + x) * 4;
                    if (cell.rgba[i + 3]) dot(ox + x, oy + y, [cell.rgba[i], cell.rgba[i + 1], cell.rgba[i + 2]], cell.rgba[i + 3]);
                }
            }
            if (cell.ring) {
                // The head ellipse, drawn at the sheet's own resolution so it reads over the pixels.
                const ring = cell.ring;
                const cx = (ring.cx - f.frame.x + ox) * scale;
                const cyy = (ring.cy - f.frame.y + oy) * scale;
                for (let t = 0; t < 360; t += 1) {
                    const a = (t * Math.PI) / 180;
                    put(Math.round(x0 + cx + Math.cos(a) * ring.rx * scale), Math.round(y0 + cyy + Math.sin(a) * ring.ry * scale), [0, 110, 255]);
                }
            }
        });
    });
    return PNG.sync.write(png);
}

/** Region classes for the mask sheet: what the painter erases, what it keeps, what it may paint. */
function regionSheet(sheet: Sheet, coat: SpindaCoat): Uint8Array {
    const ramps = SPINDA_SPRITE_RAMPS[coat];
    const before = sheet.rgba;
    const after = painted(sheet, coat, 0).rgba;
    const out = new Uint8Array(before.length);
    const furSet = new Set(ramps.fur);
    const spotSet = new Set(ramps.spot);
    for (let i = 0; i < before.length; i += 4) {
        if (!before[i + 3]) continue;
        const a = rgbAt(before, i);
        const b = rgbAt(after, i);
        let c: number;
        if (a !== b) c = 0x1e90ff; // erased: a stock spot
        else if (spotSet.has(a)) c = 0xe0402a; // spot ramp kept: ears, hands, feet
        else if (furSet.has(a)) c = 0xf4eed8; // fur: may be painted
        else if (a === ramps.outline) c = 0x222222;
        else c = 0x9a9a9a; // anything else (eyes, details)
        out[i] = c >> 16;
        out[i + 1] = (c >> 8) & 255;
        out[i + 2] = c & 255;
        out[i + 3] = 255;
    }
    return out;
}

// ── Numbers ─────────────────────────────────────────────────────────────────

export interface SetBytes {
    set: string;
    animations: string[];
    missing: string[];
    frames: number;
    /** Decoded RGBA of every Anim atlas in the set: what a painted copy holds. */
    rgbaBytes: number;
    /** The atlases' PNG bytes on the wire (for scale; a copy is never downloaded). */
    pngBytes: number;
    /** Head boxes only, packed: what a per-Spinda overlay atlas (approach C) holds. */
    overlayBytes: number;
    /** Each frame's opaque box only, packed (packing waste left out): approach A with its copy repacked. */
    trimmedBytes: number;
}

function setBytes(name: string, set: readonly string[], sheets: ReadonlyMap<string, Sheet>): SetBytes {
    const present = set.filter(a => sheets.has(a));
    let rgbaBytes = 0;
    let pngBytes = 0;
    let overlayBytes = 0;
    let trimmedBytes = 0;
    let frames = 0;
    for (const animation of present) {
        const sheet = sheets.get(animation)!;
        rgbaBytes += sheet.width * sheet.height * 4;
        pngBytes += sheet.png.length;
        for (const cell of cellsOf(sheet)) {
            frames++;
            if (cell.head) overlayBytes += Math.ceil(cell.head.rx * 2 + 1) * Math.ceil(cell.head.ry * 2 + 1) * 4;
            let x0 = Infinity;
            let y0 = Infinity;
            let x1 = -1;
            let y1 = -1;
            for (let y = cell.y; y < cell.y + cell.h; y++) {
                for (let x = cell.x; x < cell.x + cell.w; x++) {
                    if (!sheet.rgba[(y * sheet.width + x) * 4 + 3]) continue;
                    x0 = Math.min(x0, x);
                    y0 = Math.min(y0, y);
                    x1 = Math.max(x1, x);
                    y1 = Math.max(y1, y);
                }
            }
            if (x1 >= 0) trimmedBytes += (x1 - x0 + 1) * (y1 - y0 + 1) * 4;
        }
    }
    return { set: name, animations: present, missing: set.filter(a => !sheets.has(a)), frames, rgbaBytes, pngBytes, overlayBytes, trimmedBytes };
}

export interface BenchRow { animation: string; atlas: string; throttle: number; decodeMs: number; readMs: number; paintMs: number; writeMs: number }

/**
 * Paint time in a real browser canvas: decode the atlas PNG, draw it, read it
 * back, paint, put it back. Median of `runs` per atlas, at each throttle.
 */
/**
 * The shipping kernel (`paint-spots.ts`) as a classic browser script: its own
 * source with the types stripped (node's `stripTypeScriptTypes`), its one
 * value import inlined and its exports made plain. The cells and spots it
 * paints are worked out here, by the shipping head table and spot model.
 */
function kernelScript(): string {
    const file = join(HERE, '../src/app/shared/lib/sprites/spinda-spots/paint-spots.ts');
    const js = stripTypeScriptTypes(readFileSync(file, 'utf8'))
        .replace(/^import .*$/gm, '')
        .replace(/^export /gm, '');
    return `const SPOT_EDGE_MAX = ${SPOT_EDGE_MAX};\n${js}\nwindow.paintSpotCells = paintSpotCells;`;
}

async function bench(sheets: readonly Sheet[], coat: SpindaCoat, seed: number, runs = 9): Promise<BenchRow[]> {
    const { chromium } = await import('playwright');
    const browser = await chromium.launch();
    const rows: BenchRow[] = [];
    try {
        const page = await browser.newPage();
        await page.setContent('<!doctype html><title>spinda bench</title>');
        await page.addScriptTag({ content: kernelScript() });
        const cdp = await page.context().newCDPSession(page);
        // A first pass at 1x warms the JIT and is thrown away.
        for (const [throttle, keep] of [[1, false], [1, true], [4, true]] as const) {
            await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
            for (const sheet of sheets) {
                const result = await page.evaluate(async ({ b64, cells, ramps, spots, pitch, runs }) => {
                    const paint = (window as unknown as { paintSpotCells: typeof paintSpotCells }).paintSpotCells;
                    const bytes = Uint8Array.from(atob(b64), ch => ch.charCodeAt(0));
                    const times: { decode: number; read: number; paint: number; write: number }[] = [];
                    for (let run = 0; run < runs; run++) {
                        const t0 = performance.now();
                        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
                        const t1 = performance.now();
                        const canvas = document.createElement('canvas');
                        canvas.width = bitmap.width;
                        canvas.height = bitmap.height;
                        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
                        ctx.drawImage(bitmap, 0, 0);
                        const image = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
                        const t2 = performance.now();
                        paint(image.data, bitmap.width, cells, ramps, spots, { pitch });
                        const t3 = performance.now();
                        ctx.putImageData(image, 0, 0);
                        // Force the write to land (a texture upload would read the canvas the same way).
                        ctx.getImageData(0, 0, 1, 1);
                        const t4 = performance.now();
                        bitmap.close();
                        times.push({ decode: t1 - t0, read: t2 - t1, paint: t3 - t2, write: t4 - t3 });
                    }
                    const med = (k: 'decode' | 'read' | 'paint' | 'write') => {
                        const s = times.map(t => t[k]).sort((a, b) => a - b);
                        return s[s.length >> 1];
                    };
                    return { decode: med('decode'), read: med('read'), paint: med('paint'), write: med('write') };
                }, { b64: sheet.png.toString('base64'), cells: cellsOf(sheet), ramps: SPINDA_SPRITE_RAMPS[coat], spots: spotsOf(seed), pitch: SPRITE_PITCH, runs });
                if (keep) rows.push({
                    animation: sheet.animation, atlas: `${sheet.width}x${sheet.height}`, throttle,
                    decodeMs: result.decode, readMs: result.read, paintMs: result.paint, writeMs: result.write,
                });
            }
        }
    } finally {
        await browser.close();
    }
    return rows;
}

// ── Portraits ───────────────────────────────────────────────────────────────

/** The emotions the portrait sheet shows (every emotion has a face row, `SPINDA_PORTRAIT_FACES`). */
const PORTRAIT_SHEET_EMOTIONS = ['Normal', 'Happy', 'Angry', 'Shouting'] as const;

// ── Main ────────────────────────────────────────────────────────────────────

function argValue(flag: string): string | undefined {
    const at = process.argv.indexOf(flag);
    return at >= 0 ? process.argv[at + 1] : undefined;
}

const facingNames = ['DOWN', 'DOWN-R', 'RIGHT', 'UP-R', 'UP', 'UP-L', 'LEFT', 'DOWN-L'];
const seedName = (seed: number) => seed.toString(16).toUpperCase().padStart(8, '0');

async function main(): Promise<void> {
    const out = resolve(argValue('--out') ?? join(HERE, '../docs/design/spinda-spots'));
    const cache = new AssetCache(assetBase({ script: 'spinda-spots-prototype' }),
        process.env['PMD_SPINDA_SPOTS_CACHE'] ?? join(homedir(), '.cache/pmd-online-spinda-spots'));
    const manifest = await cache.json<Manifest>(`sprites/${DEX}/manifest.json`);
    if (!manifest?.variants) throw new Error(`no manifest for ${DEX}`);
    const variants = manifest.variants;
    const normalId = manifest.default_variant && variants[manifest.default_variant] ? manifest.default_variant : Object.keys(variants)[0];
    const shinyId = Object.keys(variants).find(id => id.startsWith(`${normalId}/`) && variants[id].metadata?.is_shiny);
    if (!shinyId) throw new Error('no shiny coat');

    // Offset coverage over every variant and animation the manifest lists.
    const coverage = Object.entries(variants).map(([id, v]) => {
        const names = Object.keys(v.animations ?? {});
        return { id, name: v.metadata?.name ?? id, animations: names.length, withOffsets: names.filter(n => v.animations![n].files?.offset_data).length };
    });

    const wanted = [...new Set([...HUB_PLAYER_ANIMATIONS, ...DUNGEON_ACTOR_ANIMATIONS, ...HUB_NPC_ANIMATIONS])];
    const load = async (variant: ManifestVariant) => {
        const map = new Map<string, Sheet>();
        for (const animation of wanted) {
            const sheet = await sheetOf(cache, variant, animation);
            if (sheet) map.set(animation, sheet);
        }
        return map;
    };
    const normal = await load(variants[normalId]);
    const shiny = await load(variants[shinyId]);

    const ramps = coatRamps([...normal.values()], [...shiny.values()]);
    // The altcolor look (Chansey, v16 `look`): its ramps against the normal coat's, Idle only.
    const altId = Object.keys(variants).find(id => variants[id].metadata?.is_altcolor && !variants[id].metadata?.is_shiny && !/cutscene/i.test(variants[id].metadata?.name ?? ''));
    const altIdle = altId ? await sheetOf(cache, variants[altId], 'Idle') : null;
    const altRamps = altIdle ? coatRamps([normal.get('Idle')!], [{ ...altIdle }]) : null;
    const outline = 0x000000;

    // What `readBody` reads off Idle and Walk (the frames it was built on), against the authored table.
    const byFacing: FitFrame[][] = Array.from({ length: 8 }, () => []);
    for (const animation of ['Idle', 'Walk']) {
        const sheet = normal.get(animation)!;
        for (const frame of framesOf(sheet)) byFacing[frame.facing].push(untrimmed(sheet.rgba, sheet.width, frame));
    }
    const readBodyRows = readBodyHead(byFacing);

    // The draft classifier's heading for every frame, reported beside the shipped table's (`SPINDA_FRAME_HEADS`).
    const idle = normal.get('Idle')!;
    const centroids = Array.from({ length: 8 }, (_, facing): HeadingFeature | null => {
        const list = framesOf(idle).filter(f => f.facing === facing)
            .map(f => headingFeature(untrimmed(idle.rgba, idle.width, f), outline)).filter((f): f is HeadingFeature => !!f);
        return list.length ? { dark: median(list.map(f => f.dark)), across: median(list.map(f => f.across)) } : null;
    });
    const shipped = (frame: SheetFrame) => SPINDA_FRAME_HEADS[frame.animation]?.[frame.facing]?.[frame.index]?.[0] ?? frame.facing;
    const drafted: Record<string, { frames: number; offRow: number; list: string[]; agrees: number; misses: string[] }> = {};
    for (const [animation, sheet] of normal) {
        const row = { frames: 0, offRow: 0, list: [] as string[], agrees: 0, misses: [] as string[] };
        for (const frame of framesOf(sheet)) {
            const feature = headingFeature(untrimmed(sheet.rgba, sheet.width, frame), outline);
            const heading = feature ? headingOf(feature, frame.facing, centroids) : -1;
            if (heading < 0) continue;
            row.frames++;
            if (heading !== frame.facing) {
                row.offRow++;
                row.list.push(`${facingNames[frame.facing]}#${frame.index}→${facingNames[heading]}`);
            }
            if (heading === shipped(frame)) row.agrees++;
            else row.misses.push(`${frameId(frame)}: draft ${facingNames[heading]}, shipped ${facingNames[shipped(frame)]}`);
        }
        drafted[animation] = row;
    }

    mkdirSync(out, { recursive: true });
    const written: string[] = [];
    const write = (name: string, png: Buffer) => {
        writeFileSync(join(out, name), png);
        written.push(name);
    };
    const statsByCoat: Record<string, SpotPaintStats> = {};

    // Sheets: per animation and coat, stock, erased and six seeds over the eight facings.
    for (const animation of SHEET_ANIMATIONS) {
        for (const coat of ['normal', 'shiny'] as const) {
            const sheet = (coat === 'normal' ? normal : shiny).get(animation)!;
            const cells = cellsOf(sheet);
            const frames = framesOf(sheet);
            // Idle: its first frame; Walk: frame 1 (frames 2, 3 and 6 turn, `walk-frames.png` shows them); the attack: its reach.
            const pick = animation === 'Attack' ? 4 : animation === 'Walk' ? 1 : 0;
            const facingFrame = (facing: number) => frames.find(f => f.facing === facing && f.index === pick) ?? frames.find(f => f.facing === facing)!;
            const row = (name: string, rgba: Uint8Array, ring = false) => ({
                name,
                cells: Array.from({ length: 8 }, (_, facing): DrawCell => {
                    const f = facingFrame(facing);
                    const head = cells[frames.indexOf(f)].head;
                    return { rgba, width: sheet.width, frame: f, ...(ring && head ? { ring: head } : {}) };
                }),
            });
            const erased = painted(sheet, coat, 0);
            statsByCoat[`${animation}/${coat}`] = erased.stats;
            const rows = [
                row('STOCK', sheet.rgba),
                row('HEAD', regionSheet(sheet, coat), true),
                row('ERASED', erased.rgba),
                ...SHEET_SEEDS.map(seed => row(seedName(seed), painted(sheet, coat, seed).rgba)),
            ];
            const size = animation === 'Attack' ? 64 : 44;
            write(`${animation.toLowerCase()}-${coat}.png`, contactSheet(rows, facingNames, { scale: 3, cell: size }));
        }
    }

    // Anchoring: one seed over every Walk frame, each facing a row.
    {
        const sheet = normal.get('Walk')!;
        const rgba = painted(sheet, 'normal', SHEET_SEEDS[3]).rgba;
        const frames = framesOf(sheet);
        const count = Math.max(...frames.map(f => f.index)) + 1;
        const rows = Array.from({ length: 8 }, (_, facing) => ({
            name: facingNames[facing],
            cells: Array.from({ length: count }, (_, index) => {
                const f = frames.find(fr => fr.facing === facing && fr.index === index);
                return f ? { rgba, width: sheet.width, frame: f } : null;
            }),
        }));
        write('walk-frames.png', contactSheet(rows, Array.from({ length: count }, (_, i) => String(i)), { scale: 3, cell: 40 }));
    }

    // Portraits: the front face, four emotions, both coats, stock and three seeds, by `paintSpotPortrait`.
    {
        const portraitRows: { name: string; cells: (DrawCell | null)[] }[] = [];
        const columns: string[] = [];
        const seeds = [0, ...SHEET_SEEDS.slice(3)];
        const grid = seeds.map(seed => ({ name: seed ? seedName(seed) : 'STOCK', rgba: [] as Uint8Array[] }));
        for (const emotion of PORTRAIT_SHEET_EMOTIONS) {
            for (const [coat, variant] of [['normal', normalId], ['shiny', shinyId]] as const) {
                const bytes = await cache.bytes(`portraits/${DEX}/${variant.replace('/', '_')}/${emotion}.png`);
                if (!bytes) continue;
                const rgba = new Uint8Array(PNG.sync.read(bytes).data);
                columns.push(`${emotion} ${coat}`);
                seeds.forEach((seed, r) => {
                    const copy = new Uint8Array(rgba);
                    paintSpotPortrait(copy, PORTRAIT_SIZE, emotion, seed, coat);
                    grid[r].rgba.push(copy);
                });
            }
        }
        const frame = (): SheetFrame => ({
            animation: 'Portrait', facing: 0, index: 0,
            cell: { frame: { x: 0, y: 0, w: PORTRAIT_SIZE, h: PORTRAIT_SIZE }, spriteSourceSize: { x: 0, y: 0 }, sourceSize: { w: PORTRAIT_SIZE, h: PORTRAIT_SIZE } },
            dots: { black: [{ x: 20, y: 20 }] },
        });
        for (const row of grid) portraitRows.push({ name: row.name, cells: row.rgba.map(rgba => ({ rgba, width: PORTRAIT_SIZE, frame: frame() })) });
        write('portraits.png', contactSheet(portraitRows, columns, { scale: 4, cell: PORTRAIT_SIZE }));
    }

    const sets = [
        setBytes('town (HUB_PLAYER_ANIMATIONS)', HUB_PLAYER_ANIMATIONS, normal),
        setBytes('town ghost (HUB_NPC_ANIMATIONS)', HUB_NPC_ANIMATIONS, normal),
        setBytes('dungeon (DUNGEON_ACTOR_ANIMATIONS)', DUNGEON_ACTOR_ANIMATIONS, normal),
    ];

    const benchRows = process.argv.includes('--bench')
        ? await bench(DUNGEON_ACTOR_ANIMATIONS.filter(a => normal.has(a)).map(a => normal.get(a)!), 'normal', SHEET_SEEDS[3])
        : [];

    const report = {
        variants: { normal: normalId, shiny: shinyId },
        coverage,
        ramps: {
            fur: ramps.fur.map(hex),
            spotNormal: ramps.spot.normal.map(hex),
            spotShiny: ramps.spot.shiny.map(hex),
            swapped: [...ramps.swapped].map(([c, r]) => ({ normal: hex(c), shiny: hex(r.shiny), pixels: r.count })),
            shared: [...ramps.shared].sort((a, b) => b[1] - a[1]).map(([c, n]) => ({ color: hex(c), pixels: n })),
        },
        readBody: readBodyRows.map((row, facing) => ({ facing: facingNames[facing], ...Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Math.round(v * 10) / 10])) })),
        headingCentroids: centroids.map((c, facing) => ({ facing: facingNames[facing], dark: c?.dark, across: c ? Math.round(c.across * 100) / 100 : null })),
        headings: drafted,
        altcolor: altRamps && {
            variant: altId,
            swapped: [...altRamps.swapped].map(([c, r]) => ({ normal: hex(c), altcolor: hex(r.shiny), pixels: r.count })),
        },
        headTable: SPINDA_HEAD.map((row, facing) => ({ facing: facingNames[facing], ...row })),
        eraseStats: statsByCoat,
        sets,
        bench: benchRows,
        portraits: Object.fromEntries(SPINDA_COATS.map(coat => [coat, {
            fur: SPINDA_PORTRAIT_RAMPS[coat].fur.map(hex),
            spot: SPINDA_PORTRAIT_RAMPS[coat].spot.map(hex),
            outline: hex(SPINDA_PORTRAIT_RAMPS[coat].outline),
        }])),
        seeds: SHEET_SEEDS.map(seedName),
        written,
    };
    const json = argValue('--json');
    if (json) writeFileSync(json, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, (k, v) => (k === 'shared' ? undefined : v), 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
    main().catch(err => {
        console.error(err);
        process.exit(1);
    });
}
