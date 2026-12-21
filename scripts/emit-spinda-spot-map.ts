/**
 * Writes `src/app/shared/lib/sprites/spinda-spots/spinda-spot-map.generated.ts`:
 * for every frame of Spinda's (0327) town and dungeon sheets, the heading its
 * head shows and where its head is (doc 94 §4 and §10.1).
 *
 * - **Where the head is.** The head dot is the mouth, and it slides about
 *   inside the face as Spinda wobbles, so the dot alone drifts the head's
 *   ellipse off the head. Each frame's head is found by matching it against
 *   its heading's Idle frame 0, where `SPINDA_HEAD` was measured
 *   (`alignedHeadCenter`), and stored relative to the frame's own dot.
 * - **Which way it faces.** Spinda's Idle and Walk are a spin, so some frames
 *   show another heading than their row. A heading belongs to a drawing, and
 *   the sheets reuse 50 drawings, so the reviewed data is a short list of
 *   drawings (`REVIEWED_DRAWINGS`), checked by a person on the sheets
 *   `--review` writes: per animation, every frame of every facing with its
 *   head ellipse, erased and painted with one seed, and a headings-only
 *   sheet. An automatic classifier was tried (doc 94 §4.3) and flips whole
 *   rows where the arms cover the face, so this is reviewed data, not a
 *   reading.
 * It also checks the painter's ramps (`spot-ramps.ts`) against the CDN's
 * art in every coat, sprites and portraits, and fails when they disagree.
 *
 *   node --experimental-transform-types --import ./scripts/ts-extension-resolver.mjs \
 *       scripts/emit-spinda-spot-map.ts [--check] [--review <dir>]
 *
 * `--check` writes nothing and fails when the file on disk is not what it
 * would write. Reads the CDN through the prototype's disk cache
 * (`PMD_SPINDA_SPOTS_CACHE`, default `~/.cache/pmd-online-spinda-spots`).
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pngjs from 'pngjs';
import { assetBase } from './assets/asset-base.ts';
import { AssetCache, contactSheet, frameId, framesOf, sheetOf, spotFrameOf, untrimmed } from './spinda-spots-prototype.ts';
import type { DrawCell, Manifest, Sheet, SheetFrame } from './spinda-spots-prototype.ts';
import type { FitFrame } from './cosmetic-fit-analysis.ts';
import { DUNGEON_ACTOR_ANIMATIONS, HUB_NPC_ANIMATIONS, HUB_PLAYER_ANIMATIONS } from '../src/app/shared/config/sprite-animation-sets.ts';
import { anchorPoint } from '../src/app/shared/lib/sprites/accessory-pose.ts';
import {
    PORTRAIT_SIZE, SPINDA_COATS, SPINDA_HEAD, SPINDA_PORTRAIT_FACES, SPINDA_PORTRAIT_RAMPS, SPINDA_SPRITE_RAMPS,
    paintSpotPortrait, portraitFaceOf, spriteHeadOf,
} from '../src/app/shared/lib/sprites/spinda-spots/spinda-spots.ts';
import type { SpindaCoat, SpindaHeadRow, SpotRamps } from '../src/app/shared/lib/sprites/spinda-spots/spinda-spots.ts';
import { paintSpotCells } from '../src/app/shared/lib/sprites/spinda-spots/paint-spots.ts';
import { SPRITE_PITCH } from '../src/app/shared/lib/sprites/spinda-spots/spinda-head.ts';
import { spotsOf } from '../src/app/shared/lib/sprites/spinda-spots/spot-pattern.ts';
import type { SpindaFrameHead } from '../src/app/shared/lib/sprites/spinda-spots/spinda-spot-map.generated.ts';


const { PNG } = pngjs;
const HERE = dirname(fileURLToPath(import.meta.url));
const DEX = '0327';
const OUT = join(HERE, '../src/app/shared/lib/sprites/spinda-spots/spinda-spot-map.generated.ts');
/** The sets the table covers: the town player's, a ghost's and the dungeon's. */
export const SPOT_MAP_ANIMATIONS: readonly string[] = [...new Set([...HUB_PLAYER_ANIMATIONS, ...HUB_NPC_ANIMATIONS, ...DUNGEON_ACTOR_ANIMATIONS])];
/** The seed the review sheets paint. */
const REVIEW_SEED = 0x2c5e91a7;
/** The variant path per coat, on the sprites and the portraits. */
const COAT_PATH: Readonly<Record<SpindaCoat, string>> = { normal: '0000', shiny: '0000/0001', altcolor: '0002', 'altcolor-shiny': '0002/0001' };

/**
 * The drawings whose head faces off a row they appear in, each named by one
 * frame that shows it (`frameId` → heading), reviewed by eye on the stock
 * sheets and on `--review`'s `drawings.png`.
 *
 * Spinda's town and dungeon sheets are 50 drawings (`drawingKey`), reused
 * across animations and rows: Idle, Walk and Attack's wind-up share 24,
 * Shoot, Charge, Attack's lunge and Double 16, Hurt 8 and Sleep 2. A heading
 * belongs to a drawing, so every frame showing a listed drawing takes its
 * heading, whatever its row, and a drawing not listed keeps each frame's own
 * row. The emitter fails on a drawing that appears in two rows unlisted.
 *
 * Idle and Walk are a spin. The drawing that IS the down-left reference
 * (Idle frame 0 of row 7) also stands in the left row, and its mirror
 * counterpart stands in the right row as down-right; the right row's profile
 * stands in the down-right row and the left row's in the down-left row; and
 * each profile row ends on its back three-quarter view. Doc 94's prototype
 * marked the down-right and down-left rows' copies of those two drawings as
 * the front view; a drawing has one heading, and the reference's own is
 * down-left, so here they keep their rows.
 */
export const REVIEWED_DRAWINGS: Readonly<Record<string, number>> = {
    'Walk/2/2': 1,
    'Walk/1/7': 2,
    'Idle/2/8': 3,
    'Idle/6/8': 5,
    'Walk/7/7': 6,
    'Idle/7/0': 7,
};

/** A drawing's identity: a hash of its opaque box's pixels, so a drawing reused in another frame, row or animation is the same key. */
export function drawingKey(frame: FitFrame): string {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < frame.height; y++) {
        for (let x = 0; x < frame.width; x++) {
            if (!frame.rgba[(y * frame.width + x) * 4 + 3]) continue;
            x0 = Math.min(x0, x);
            y0 = Math.min(y0, y);
            x1 = Math.max(x1, x);
            y1 = Math.max(y1, y);
        }
    }
    const hash = createHash('sha1');
    hash.update(`${x1 - x0}x${y1 - y0}:`);
    for (let y = y0; y <= y1; y++) hash.update(frame.rgba.subarray((y * frame.width + x0) * 4, (y * frame.width + x1 + 1) * 4));
    return hash.digest('hex');
}

// ── Placing a turned frame's head ───────────────────────────────────────────

/** How far a frame's head is searched for round where its dot puts it, art px; a turned frame's dot is its row's, so further. */
const SEARCH_PX = 5;
const SEARCH_TURNED_PX = 8;

/** A pixel's class for matching heads: 0 transparent, 1 dark (outline, eyes, the darkest shade), 2 anything lighter. */
function pixelClass(f: FitFrame, x: number, y: number): number {
    if (x < 0 || y < 0 || x >= f.width || y >= f.height) return 0;
    const i = (y * f.width + x) * 4;
    if (!f.rgba[i + 3]) return 0;
    return 0.299 * f.rgba[i] + 0.587 * f.rgba[i + 1] + 0.114 * f.rgba[i + 2] < 90 ? 1 : 2;
}

/**
 * Where a frame's head is, in its untrimmed box. The head dot is the mouth,
 * and the mouth slides about inside the face as Spinda wobbles (Idle's DOWN
 * dot moves 4 px between frames 0 and 1 while the head hardly moves), so the
 * dot alone drifts the ellipse off the head. Instead the heading's Idle
 * frame 0, whose head `SPINDA_HEAD` was measured on, is matched against the
 * frame over the head's box (ears' base included), pixel class for pixel
 * class (transparent, dark, light), at every whole-pixel shift within
 * `radius` of `start`; the nearest of the best shifts wins.
 */
export function alignedHeadCenter(
    frame: FitFrame,
    ref: FitFrame,
    row: SpindaHeadRow,
    start: { x: number; y: number },
    radius: number,
): { x: number; y: number } | null {
    const rd = anchorPoint(ref.dots, 'head');
    if (!rd) return null;
    const rc = { x: rd.x + 0.5 + row.dx, y: rd.y + 0.5 + row.dy };
    const x0 = Math.floor(rc.x - row.rx - 2);
    const x1 = Math.ceil(rc.x + row.rx + 2);
    const y0 = Math.floor(rc.y - row.ry - 4);
    const y1 = Math.ceil(rc.y + row.ry + 2);
    const refClass: number[] = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) refClass.push(pixelClass(ref, x, y));
    const bx = Math.round(start.x - rc.x);
    const by = Math.round(start.y - rc.y);
    const shifts: { sx: number; sy: number }[] = [];
    for (let sy = by - radius; sy <= by + radius; sy++) for (let sx = bx - radius; sx <= bx + radius; sx++) shifts.push({ sx, sy });
    shifts.sort((a, b) => Math.hypot(a.sx - bx, a.sy - by) - Math.hypot(b.sx - bx, b.sy - by));
    let best = { sx: bx, sy: by, score: -Infinity };
    for (const { sx, sy } of shifts) {
        let score = 0;
        let k = 0;
        for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
                const a = refClass[k++];
                const b = pixelClass(frame, x + sx, y + sy);
                score += a === b ? (a ? 1 : 0) : -1;
            }
        }
        if (score > best.score) best = { sx, sy, score };
    }
    return { x: rc.x + best.sx, y: rc.y + best.sy };
}

/** Every frame of the sets with a head dot, untrimmed, with its drawing's key. */
interface KeyedFrame { frame: SheetFrame; pixels: FitFrame; key: string }

function keyedFrames(sheets: ReadonlyMap<string, Sheet>): KeyedFrame[] {
    const out: KeyedFrame[] = [];
    for (const animation of SPOT_MAP_ANIMATIONS) {
        const sheet = sheets.get(animation);
        if (!sheet) continue;
        for (const frame of framesOf(sheet)) {
            const pixels = untrimmed(sheet.rgba, sheet.width, frame);
            out.push({ frame, pixels, key: drawingKey(pixels) });
        }
    }
    return out;
}

/** Each drawing's heading: the reviewed ones, and every other drawing that appears in one row only (that row). */
export function drawingHeadings(frames: readonly KeyedFrame[]): Map<string, number> {
    const headings = new Map<string, number>();
    for (const [id, heading] of Object.entries(REVIEWED_DRAWINGS)) {
        const hit = frames.find(f => frameId(f.frame) === id);
        if (!hit) throw new Error(`reviewed drawing ${id} is not on the CDN`);
        headings.set(hit.key, heading);
    }
    const rows = new Map<string, Set<number>>();
    for (const f of frames) rows.set(f.key, (rows.get(f.key) ?? new Set()).add(f.frame.facing));
    const unreviewed: string[] = [];
    for (const [key, set] of rows) {
        if (headings.has(key)) continue;
        if (set.size > 1) unreviewed.push(frames.filter(f => f.key === key).map(f => frameId(f.frame)).join(' '));
        else headings.set(key, [...set][0]);
    }
    if (unreviewed.length) throw new Error(`drawings in more than one row with no reviewed heading (add one to REVIEWED_DRAWINGS):\n  ${unreviewed.join('\n  ')}`);
    return headings;
}

/** One frame's head as the emitter works it out (`SpindaFrameHead` once written). */
export interface FrameHead { heading: number; dx: number; dy: number }

/** Every frame's head over the sets: its drawing's heading, and its head center from its dot (`alignedHeadCenter`). */
export function frameHeads(sheets: ReadonlyMap<string, Sheet>): Record<string, FrameHead> {
    const idle = sheets.get('Idle');
    if (!idle) throw new Error('no Idle sheet');
    const refs = Array.from({ length: 8 }, (_, heading) => {
        const ref = framesOf(idle).find(f => f.facing === heading && f.index === 0);
        if (!ref) throw new Error(`no Idle frame 0 facing ${heading}`);
        return untrimmed(idle.rgba, idle.width, ref);
    });
    const frames = keyedFrames(sheets);
    const headings = drawingHeadings(frames);
    const out: Record<string, FrameHead> = {};
    for (const { frame, pixels, key } of frames) {
        const dot = anchorPoint(frame.dots, 'head');
        if (!dot) continue;
        const heading = headings.get(key) ?? frame.facing;
        const turned = heading !== frame.facing;
        const row = SPINDA_HEAD[heading];
        const start = { x: dot.x + 0.5 + row.dx, y: dot.y + 0.5 + row.dy };
        const at = alignedHeadCenter(pixels, refs[heading], row, start, turned ? SEARCH_TURNED_PX : SEARCH_PX);
        if (!at) continue;
        out[frameId(frame)] = { heading, dx: at.x - (dot.x + 0.5), dy: at.y - (dot.y + 0.5) };
    }
    return out;
}

// ── Checking the ramps ──────────────────────────────────────────────────────

const rgbAt = (rgba: Uint8Array, i: number) => (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
const hex = (rgb: number) => `#${rgb.toString(16).padStart(6, '0')}`;

/** Each ramp color that does not appear in the art at least `min` times. */
function missingRampColors(images: readonly Uint8Array[], ramps: SpotRamps, min: number): string[] {
    const counts = new Map<number, number>();
    for (const rgba of images) {
        for (let i = 0; i < rgba.length; i += 4) {
            if (!rgba[i + 3]) continue;
            const c = rgbAt(rgba, i);
            counts.set(c, (counts.get(c) ?? 0) + 1);
        }
    }
    return [...ramps.fur, ...ramps.spot, ramps.outline].filter(c => (counts.get(c) ?? 0) < min).map(hex);
}

// ── The file ────────────────────────────────────────────────────────────────

export function renderSpotMap(heads: Readonly<Record<string, FrameHead>>): string {
    const num = (n: number) => String(Math.round(n * 100) / 100);
    const byAnimation = new Map<string, FrameHead[][]>();
    for (const [id, head] of Object.entries(heads)) {
        const [animation, row, index] = id.split('/');
        const rows = byAnimation.get(animation) ?? [];
        (rows[Number(row)] ??= [])[Number(index)] = head;
        byAnimation.set(animation, rows);
    }
    const lines: string[] = [];
    for (const [animation, rows] of byAnimation) {
        lines.push(`    ${animation}: [`);
        for (let r = 0; r < rows.length; r++) {
            const row = rows[r] ?? [];
            const cells = Array.from({ length: row.length }, (_, i) => (row[i] ? `[${row[i].heading}, ${num(row[i].dx)}, ${num(row[i].dy)}]` : 'null'));
            lines.push(`        [${cells.join(', ')}],`);
        }
        lines.push('    ],');
    }
    return [
        '// GENERATED by scripts/emit-spinda-spot-map.ts: do not edit by hand. Re-run it after',
        '// changing its REVIEWED_DRAWINGS or SPINDA_HEAD (spinda-head.ts):',
        '//   node --experimental-transform-types --import ./scripts/ts-extension-resolver.mjs scripts/emit-spinda-spot-map.ts',
        '',
        '/**',
        ' * One frame\'s head: the heading its face shows (0 down, then clockwise; its',
        ' * sheet row unless the frame turns off it) and the head center from the',
        ' * frame\'s head dot\'s pixel center, art px.',
        ' */',
        'export type SpindaFrameHead = readonly [heading: number, dx: number, dy: number];',
        '',
        '/**',
        ` * Every frame's head on Spinda's (${DEX}) town and dungeon sheets, by animation,`,
        ' * then sheet row, then frame index (null: no head dot). An animation not',
        ' * listed is placed from its dots and `SPINDA_HEAD` alone.',
        ' */',
        'export const SPINDA_FRAME_HEADS: Readonly<Record<string, readonly (readonly (SpindaFrameHead | null)[])[]>> = {',
        ...lines,
        '};',
        '',
    ].join('\n');
}

// ── Review sheets ───────────────────────────────────────────────────────────

const FACING_NAMES = ['DOWN', 'DOWN-R', 'RIGHT', 'UP-R', 'UP', 'UP-L', 'LEFT', 'DOWN-L'];

/** The emitter's heads in the generated table's shape, so the review shows what the painter will do with them. */
function asTable(heads: Readonly<Record<string, FrameHead>>): Record<string, (SpindaFrameHead | null)[][]> {
    const table: Record<string, (SpindaFrameHead | null)[][]> = {};
    for (const [id, head] of Object.entries(heads)) {
        const [animation, row, index] = id.split('/');
        ((table[animation] ??= [])[Number(row)] ??= [])[Number(index)] = [head.heading, head.dx, head.dy];
    }
    return table;
}

/**
 * One animation's review sheet: per facing, the stock art with the head
 * ellipse drawn, then erased, then painted (`headingsOnly`: the first row
 * alone, to check each frame's heading at a glance).
 */
function reviewSheet(sheet: Sheet, heads: Readonly<Record<string, FrameHead>>, coat: SpindaCoat, headingsOnly = false): Buffer {
    const frames = framesOf(sheet);
    const table = asTable(heads);
    const cells = frames.map(spotFrameOf).map(f => ({ x: f.x, y: f.y, w: f.w, h: f.h, head: spriteHeadOf(f, table) }));
    const erased = new Uint8Array(sheet.rgba);
    paintSpotCells(erased, sheet.width, cells, SPINDA_SPRITE_RAMPS[coat], [], { pitch: SPRITE_PITCH });
    const rgba = new Uint8Array(sheet.rgba);
    paintSpotCells(rgba, sheet.width, cells, SPINDA_SPRITE_RAMPS[coat], spotsOf(REVIEW_SEED), { pitch: SPRITE_PITCH });
    const count = Math.max(...frames.map(f => f.index)) + 1;
    const facings = [...new Set(frames.map(f => f.facing))].sort((a, b) => a - b);
    const rows = facings.flatMap(facing => {
        const row = (name: string, pixels: Uint8Array, ring: boolean) => ({
            name,
            cells: Array.from({ length: count }, (_, index): DrawCell | null => {
                const at = frames.findIndex(fr => fr.facing === facing && fr.index === index);
                if (at < 0) return null;
                return { rgba: pixels, width: sheet.width, frame: frames[at], ...(ring && cells[at].head ? { ring: cells[at].head } : {}) };
            }),
        });
        const stock = row(FACING_NAMES[facing], sheet.rgba, true);
        return headingsOnly ? [stock] : [stock, row('', erased, false), row('', rgba, false)];
    });
    const size = Math.max(40, Math.min(64, Math.max(...frames.map(f => f.cell.sourceSize.w))));
    return contactSheet(rows, Array.from({ length: count }, (_, i) => String(i)), { scale: headingsOnly ? 2 : 3, cell: size });
}

/** Every distinct drawing once, eight to a row, in the order the emitter meets them, with its first frame's id printed. */
function drawingsSheet(frames: readonly KeyedFrame[]): Buffer {
    const seen = new Map<string, KeyedFrame>();
    for (const f of frames) if (!seen.has(f.key)) seen.set(f.key, f);
    const list = [...seen.values()];
    list.forEach((f, k) => console.log(`drawing ${k}: ${frames.filter(g => g.key === f.key).map(g => frameId(g.frame)).join(' ')}`));
    const size = Math.max(...list.map(f => Math.max(f.pixels.width, f.pixels.height)));
    const rows = Array.from({ length: Math.ceil(list.length / 8) }, (_, r) => ({
        name: String(r * 8),
        cells: list.slice(r * 8, r * 8 + 8).map((f): DrawCell => ({
            rgba: f.pixels.rgba as Uint8Array,
            width: f.pixels.width,
            frame: { ...f.frame, cell: { frame: { x: 0, y: 0, w: f.pixels.width, h: f.pixels.height }, spriteSourceSize: { x: 0, y: 0 }, sourceSize: { w: f.pixels.width, h: f.pixels.height } } },
        })),
    }));
    return contactSheet(rows, ['0', '1', '2', '3', '4', '5', '6', '7'], { scale: 3, cell: size });
}

async function portraitReview(cache: AssetCache, emotions: readonly string[]): Promise<Buffer> {
    const S = 4;
    const seeds = [0, REVIEW_SEED, 0x00000001, 0xffffffff];
    const cols = emotions.length;
    const rowsPerCoat = seeds.length;
    const width = cols * PORTRAIT_SIZE * S;
    const height = SPINDA_COATS.length * rowsPerCoat * PORTRAIT_SIZE * S;
    const png = new PNG({ width, height });
    for (const [ci, coat] of SPINDA_COATS.entries()) {
        for (const [ei, emotion] of emotions.entries()) {
            const bytes = await cache.bytes(`portraits/${DEX}/${COAT_PATH[coat].replace('/', '_')}/${emotion}.png`);
            if (!bytes) continue;
            const base = new Uint8Array(PNG.sync.read(bytes).data);
            for (const [si, seed] of seeds.entries()) {
                const rgba = new Uint8Array(base);
                if (seed) paintSpotPortrait(rgba, PORTRAIT_SIZE, emotion, seed, coat);
                const face = portraitFaceOf(emotion);
                const ox = ei * PORTRAIT_SIZE * S;
                const oy = (ci * rowsPerCoat + si) * PORTRAIT_SIZE * S;
                for (let y = 0; y < PORTRAIT_SIZE * S; y++) {
                    for (let x = 0; x < PORTRAIT_SIZE * S; x++) {
                        const i = (Math.floor(y / S) * PORTRAIT_SIZE + Math.floor(x / S)) * 4;
                        png.data.set(rgba.subarray(i, i + 4), ((oy + y) * width + ox + x) * 4);
                    }
                }
                if (face && !seed) {
                    for (let t = 0; t < 360; t++) {
                        const a = (t * Math.PI) / 180;
                        const px = Math.round(ox + (face.cx + Math.cos(a) * face.rx) * S);
                        const py = Math.round(oy + (face.cy + Math.sin(a) * face.ry) * S);
                        if (px < ox || py < oy || px >= ox + PORTRAIT_SIZE * S || py >= oy + PORTRAIT_SIZE * S) continue;
                        png.data.set([0, 110, 255, 255], (py * width + px) * 4);
                    }
                }
            }
        }
    }
    return PNG.sync.write(png);
}

// ── Main ────────────────────────────────────────────────────────────────────

function argValue(flag: string): string | undefined {
    const at = process.argv.indexOf(flag);
    return at >= 0 ? process.argv[at + 1] : undefined;
}

async function main(): Promise<void> {
    const cache = new AssetCache(assetBase({ script: 'emit-spinda-spot-map' }),
        process.env['PMD_SPINDA_SPOTS_CACHE'] ?? join(homedir(), '.cache/pmd-online-spinda-spots'));
    const manifest = await cache.json<Manifest>(`sprites/${DEX}/manifest.json`);
    if (!manifest?.variants) throw new Error(`no manifest for ${DEX}`);
    const variants = manifest.variants;
    const load = async (coat: SpindaCoat, animations: readonly string[]) => {
        const variant = variants[COAT_PATH[coat]];
        if (!variant) throw new Error(`no ${coat} variant (${COAT_PATH[coat]})`);
        const map = new Map<string, Sheet>();
        for (const animation of animations) {
            const sheet = await sheetOf(cache, variant, animation);
            if (sheet) map.set(animation, sheet);
        }
        return map;
    };
    const normal = await load('normal', SPOT_MAP_ANIMATIONS);

    // The ramps, against every coat's art.
    const problems: string[] = [];
    const portraitEmotions = Object.keys(SPINDA_PORTRAIT_FACES);
    for (const coat of SPINDA_COATS) {
        const sheets = coat === 'normal' ? normal : await load(coat, ['Idle', 'Walk']);
        const missing = missingRampColors([...sheets.values()].map(s => s.rgba), SPINDA_SPRITE_RAMPS[coat], 20);
        if (missing.length) problems.push(`sprite ramps (${coat}): ${missing.join(', ')} not in the art`);
        const portraits: Uint8Array[] = [];
        for (const emotion of portraitEmotions) {
            const bytes = await cache.bytes(`portraits/${DEX}/${COAT_PATH[coat].replace('/', '_')}/${emotion}.png`);
            if (bytes) portraits.push(new Uint8Array(PNG.sync.read(bytes).data));
        }
        const missingPortrait = missingRampColors(portraits, SPINDA_PORTRAIT_RAMPS[coat], 20);
        if (!portraits.length) problems.push(`portraits (${coat}): none on the CDN`);
        else if (missingPortrait.length) problems.push(`portrait ramps (${coat}): ${missingPortrait.join(', ')} not in the art`);
    }
    if (problems.length) throw new Error(`the ramps do not match the art:\n  ${problems.join('\n  ')}`);

    const heads = frameHeads(normal);
    const text = renderSpotMap(heads);
    const review = argValue('--review');
    if (review) {
        const dir = resolve(review);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'drawings.png'), drawingsSheet(keyedFrames(normal)));
        for (const [animation, sheet] of normal) {
            writeFileSync(join(dir, `${animation.toLowerCase()}.png`), reviewSheet(sheet, heads, 'normal'));
            writeFileSync(join(dir, `${animation.toLowerCase()}-headings.png`), reviewSheet(sheet, heads, 'normal', true));
        }
        writeFileSync(join(dir, 'portraits.png'), await portraitReview(cache, portraitEmotions));
        console.log(`review sheets in ${dir}`);
    }
    if (process.argv.includes('--check')) {
        let onDisk = '';
        try {
            onDisk = readFileSync(OUT, 'utf8');
        } catch {
            /* missing: a difference */
        }
        if (onDisk !== text) {
            console.error(`${OUT} is stale: re-run scripts/emit-spinda-spot-map.ts`);
            process.exit(1);
        }
        console.log('spinda spot map is current');
        return;
    }
    writeFileSync(OUT, text);
    console.log(`wrote ${Object.keys(heads).length} frame heads to ${OUT}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
    main().catch(err => {
        console.error(err);
        process.exit(1);
    });
}
