/**
 * Spinda's spots, prototyped (#7054, doc 94). Owner, 2026-12-19: "Ideally its
 * a programmable feature as we can't have this many sprites loaded. Maybe we
 * can load in the patterns overtop base spinda?" This script is the evidence
 * the doc's comparison rests on. It changes nothing the game ships.
 *
 * It reads Spinda's (0327) normal and shiny sheets for the town player set
 * (`HUB_PLAYER_ANIMATIONS`) and the dungeon floor (`DUNGEON_ACTOR_ANIMATIONS`),
 * with each animation's `offset_data`, and:
 *
 * - finds the coat ramps by diffing the two coats pixel for pixel (the sheets
 *   share one layout, so a color that changes between them is the coat's);
 * - places the head on every frame: `SPINDA_HEAD`, eight rows measured
 *   relative to the head dot that `offset_data` moves frame by frame, and for
 *   the Walk frames whose head faces off their row (`REVIEWED_HEADINGS`) a
 *   head found by matching the frame against that heading's Idle frame. It
 *   reports what `readBody` (`cosmetic-fit-analysis.ts`) makes of Spinda and
 *   what the draft heading classifier makes of each animation, beside them;
 * - erases SpriteCollab's painted spots (a region mask: the spot ramp inside
 *   the head, in components not shut in by the rim) and paints a seeded
 *   pattern with `paintAtlas`, the one pure kernel a Phaser, three.js or DOM
 *   caller would share;
 * - writes contact sheets into `docs/design/spinda-spots/`: stock, the mask,
 *   erased and six seeds, eight facings, over Idle, Walk and Attack, in both
 *   coats; one seed over every Walk frame of every facing; and the portraits;
 * - prints the bytes each approach holds per Spinda, and with `--bench` the
 *   paint time in a real Chromium canvas, unthrottled and with the CPU
 *   throttled 4x over CDP (`Emulation.setCPUThrottlingRate`).
 *
 *   node --experimental-transform-types --import ./scripts/ts-extension-resolver.mjs \
 *       scripts/spinda-spots-prototype.ts [--out <dir>] [--bench] [--json <file>]
 *
 * Doc 94's numbers are `--bench --json docs/design/spinda-spots/numbers.json`.
 * Reads the CDN through a disk cache (`PMD_SPINDA_SPOTS_CACHE`, default
 * `~/.cache/pmd-online-spinda-spots`), so a second run reads no network.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pngjs from 'pngjs';
import { hashString, mulberry32 } from '@singularity/pmd-contracts';
import { assetBase } from './assets/asset-base.ts';
import { readBody } from './cosmetic-fit-analysis.ts';
import type { FitFrame, FrameParts } from './cosmetic-fit-analysis.ts';
import { accessoryFrame } from '../src/app/shared/lib/sprites/accessory-pose.ts';
import type { OffsetData, OffsetFrame } from '../src/app/shared/lib/sprites/accessory-pose.ts';
import { DUNGEON_ACTOR_ANIMATIONS, HUB_NPC_ANIMATIONS, HUB_PLAYER_ANIMATIONS } from '../src/app/shared/config/sprite-animation-sets.ts';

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

interface AnimFiles { Anim?: { image?: string; json?: string }; offset_data?: string }
interface ManifestVariant {
    metadata?: { path?: string; is_shiny?: boolean; is_altcolor?: boolean; name?: string };
    animations?: Record<string, { files?: AnimFiles }>;
}
interface Manifest { default_variant?: string; variants?: Record<string, ManifestVariant> }
interface AtlasCell { frame: { x: number; y: number; w: number; h: number }; spriteSourceSize: { x: number; y: number }; sourceSize: { w: number; h: number } }
interface Atlas { frames: Record<string, AtlasCell> }

class AssetCache {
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

async function sheetOf(cache: AssetCache, variant: ManifestVariant, animation: string): Promise<Sheet | null> {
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

// ── The head, per facing ────────────────────────────────────────────────────

/** The head as an ellipse relative to the head dot (art px), per facing: the table a build would generate for 0327. */
export interface HeadRow { dx: number; dy: number; rx: number; ry: number }

/** Each facing's yaw (radians): how far the face has turned from the camera, positive toward screen right. */
export const FACING_YAW: readonly number[] = [0, 45, 90, 135, 180, -135, -90, -45].map(d => (d * Math.PI) / 180);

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
 * Spinda's head per facing, relative to the head dot's pixel center (art px):
 * measured off frame 0 of Idle in each facing (the opaque extent of the head
 * below the ears and above the neck line), and checked on every frame of the
 * sets by the HEAD row and `walk-frames.png`. The facings are not mirrors of
 * each other (the dot is the mouth, and the mouth sits 5 px off the head's
 * middle facing down-right but 3 px off it facing down-left), so each row is
 * its own. This is the table a build would ship for 0327: eight rows.
 */
export const SPINDA_HEAD: readonly HeadRow[] = [
    { dx: 1.5, dy: -4.5, rx: 8, ry: 6 },
    { dx: -5, dy: -3, rx: 7.5, ry: 5.5 },
    { dx: -4.5, dy: -4, rx: 7, ry: 5.5 },
    { dx: -2, dy: -1.5, rx: 7.5, ry: 5 },
    { dx: 0.5, dy: 0, rx: 8, ry: 5.5 },
    { dx: 2, dy: -1.5, rx: 7.5, ry: 5 },
    { dx: 5.5, dy: -3, rx: 7, ry: 5.5 },
    { dx: 3, dy: -4.5, rx: 7.5, ry: 5 },
];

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

/**
 * Walk's frames whose head is not on their row, reviewed by eye on the stock
 * sheet (`frameId` → heading). Spinda's walk is a spin: in both diagonal rows
 * frames 2, 3 and 6 are the front view and 7 and 8 the profile; in both
 * profile rows frames 2 and 3 turn toward the camera. 14 of Walk's 88
 * frames. This is what the painter uses; `headingOf` is reported beside it.
 */
export const REVIEWED_HEADINGS: Readonly<Record<string, number>> = {
    'Walk/1/2': 0, 'Walk/1/3': 0, 'Walk/1/6': 0, 'Walk/1/7': 2, 'Walk/1/8': 2,
    'Walk/2/2': 1, 'Walk/2/3': 1,
    'Walk/6/2': 7, 'Walk/6/3': 7,
    'Walk/7/2': 0, 'Walk/7/3': 0, 'Walk/7/6': 0, 'Walk/7/7': 6, 'Walk/7/8': 6,
};

/**
 * Where a turned frame's head is. Its dot keeps its ROW's convention (the
 * mouth of a down-right face, say) while the art is another heading's, so
 * the head is placed by matching the frame's silhouette against that
 * heading's Idle reference instead: the shift (±8 px) that puts the most
 * opaque pixels on opaque pixels. Returns the head center in the frame's
 * untrimmed box.
 */
export function alignedHeadCenter(frame: FitFrame, ref: FitFrame, row: HeadRow): { x: number; y: number } | null {
    const rd = ref.dots?.black?.[0];
    if (!rd) return null;
    const opaque = (f: FitFrame, x: number, y: number) => x >= 0 && y >= 0 && x < f.width && y < f.height && f.rgba[(y * f.width + x) * 4 + 3] > 0;
    let best = { sx: 0, sy: 0, score: -Infinity };
    for (let sy = -8; sy <= 8; sy++) {
        for (let sx = -8; sx <= 8; sx++) {
            let score = 0;
            for (let y = 0; y < ref.height; y++) {
                for (let x = 0; x < ref.width; x++) {
                    const a = opaque(ref, x, y);
                    const b = opaque(frame, x + sx, y + sy);
                    score += a === b ? (a ? 1 : 0) : -1;
                }
            }
            if (score > best.score) best = { sx, sy, score };
        }
    }
    return { x: rd.x + 0.5 + row.dx + best.sx, y: rd.y + 0.5 + row.dy + best.sy };
}

// ── The spot model ──────────────────────────────────────────────────────────

/** One spot on the head's sphere: its center, the tangent frame there, its radius and edge wobble. */
export interface Spot {
    c: [number, number, number];
    e1: [number, number, number];
    e2: [number, number, number];
    r: number;
    wobble: number[];
}

/**
 * Where each of the four spots sits with every nibble at 7.5 (head-local
 * longitude and latitude, radians: longitude positive toward Spinda's left,
 * which is screen right from the front; latitude positive up), and its
 * angular radius. Gen III's four spots in the same order: two on the crown,
 * two round the eyes.
 */
export const SPOT_BASES: readonly { lon: number; lat: number; r: number }[] = [
    { lon: -0.45, lat: 0.75, r: 0.5 },
    { lon: 0.5, lat: 0.7, r: 0.46 },
    { lon: -0.8, lat: 0.1, r: 0.42 },
    { lon: 0.8, lat: 0.05, r: 0.42 },
];
/** How far one nibble step moves a spot (radians): ±0.45 across, ±0.38 up and down. */
export const SPOT_STEP = { lon: 0.06, lat: 0.05 } as const;

const vec = (lon: number, lat: number): [number, number, number] =>
    [Math.sin(lon) * Math.cos(lat), Math.sin(lat), Math.cos(lon) * Math.cos(lat)];

/** The fifth spot, on the back of the head: SpriteCollab draws one there, and Gen III never showed a back. */
export const NAPE_SPOT = { lon: Math.PI, lat: 0.3, r: 0.5, spreadLon: 0.9, spreadLat: 0.5 } as const;

function spotAt(lon: number, lat: number, r: number, rng: () => number): Spot {
    const c = vec(lon, lat);
    // East and north at the spot's center.
    const e1: [number, number, number] = [Math.cos(lon), 0, -Math.sin(lon)];
    const e2: [number, number, number] = [-Math.sin(lon) * Math.sin(lat), Math.cos(lat), -Math.cos(lon) * Math.sin(lat)];
    const wobble = [1, 2, 3].flatMap(k => [(0.16 / k) * rng(), rng() * Math.PI * 2]);
    return { c, e1, e2, r, wobble };
}

/**
 * A seed's five spots. The four on the face are Gen III's rule, on a sphere:
 * byte i of the seed places spot i, its low nibble across and its high
 * nibble down, sixteen steps each, so every one of the 2^32 seeds is a
 * distinct placement. The fifth, on the nape, and every spot's size and
 * edge wobble come from `mulberry32(seed)`: no further state to save.
 */
export function spotsOf(seed: number): Spot[] {
    const rng = mulberry32(seed >>> 0);
    const face = SPOT_BASES.map((base, i) => {
        const byte = (seed >>> (8 * i)) & 0xff;
        const lon = base.lon + ((byte & 15) - 7.5) * SPOT_STEP.lon;
        const lat = base.lat - ((byte >> 4) - 7.5) * SPOT_STEP.lat;
        return spotAt(lon, lat, base.r * (0.85 + 0.3 * rng()), rng);
    });
    const lon = NAPE_SPOT.lon + (rng() - 0.5) * NAPE_SPOT.spreadLon;
    const lat = NAPE_SPOT.lat + (rng() - 0.5) * NAPE_SPOT.spreadLat;
    return [...face, spotAt(lon, lat, NAPE_SPOT.r * (0.85 + 0.3 * rng()), rng)];
}

// ── The painter ─────────────────────────────────────────────────────────────

/** One frame to paint: its rect in the atlas and the head there (atlas px), or no head (left as it is). */
export interface PaintCell {
    x: number;
    y: number;
    w: number;
    h: number;
    head: { cx: number; cy: number; rx: number; ry: number; yaw: number } | null;
}

/** What to paint: the coat's ramps (RGB ints, light to dark) and the spots, or none (erase only). */
export interface PaintSpec {
    fur: number[];
    spot: number[];
    /** Outline color; a spot-ramp component mostly shut in by it is a part (an ear, a hand), not a spot. */
    outline: number;
    spots: Spot[];
    /** The camera's pitch over the head, radians (PMD looks down a little). */
    pitch: number;
    /** 1 = erase SpriteCollab's spots before painting. */
    erase: number;
    /**
     * Per spot-ramp rank, the fur rank an erased pixel goes back to, or -1
     * for a shade that is never erased (Spinda's darkest spot shade is also
     * its eye swirls and the ears' inner edge).
     */
    eraseMap: readonly number[];
    /** Per fur rank, the spot rank a painted pixel takes, or -1 to leave it. */
    paintMap: readonly number[];
}

/** What the painter did, pixel counts. */
export interface PaintStats { erased: number; painted: number; kept: number }

/**
 * Erase the stock spots and paint a pattern into one atlas, in place.
 *
 * SELF-CONTAINED on purpose: no closure over this module, so the same
 * function runs in Node over pngjs bytes and in a browser over a canvas's
 * `ImageData` (`--bench` ships its source to Chromium). It is the shape of
 * the one painter a build would share between `PokemonSpriteManager`,
 * `PmdSpriteSheets` and the DOM.
 *
 * Per frame, for each opaque pixel inside the head ellipse: unproject it onto
 * the head's sphere (the ellipse is the sphere's outline), undo the camera's
 * pitch and the facing's yaw to get a head-local point, and test it against
 * each spot's wobbled radius. A spot on the far side of the head has no
 * pixel to land on, so it is hidden by construction, and a left and a right
 * facing show the two sides of one head, never a mirror image.
 *
 * Erase: a spot-ramp component (4-connected, over the erasable shades) is a
 * painted spot when 85% of it lies inside the head ellipse (a spot that runs
 * to the head's edge in profile), or when most of it does and it touches the
 * silhouette's rim (transparent pixels, or outline pixels beside them) on
 * under 40% of its border. It goes back to the fur shade by `eraseMap`. Ears, hands
 * and feet are drawn against the rim and stay. An eye's outline is not the
 * rim, so a spot that wraps round an eye is still a spot.
 *
 * Paint: a fur pixel inside a spot takes the spot shade of its rank, so the
 * sprite's own shading carries through. Nothing else is touched.
 */
export function paintAtlas(rgba: Uint8Array | Uint8ClampedArray, width: number, cells: readonly PaintCell[], spec: PaintSpec): PaintStats {
    const stats: PaintStats = { erased: 0, painted: 0, kept: 0 };
    const key = (i: number) => (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
    const furRank = new Map<number, number>();
    spec.fur.forEach((c, i) => furRank.set(c, i));
    const spotRank = new Map<number, number>();
    spec.spot.forEach((c, i) => {
        if ((spec.eraseMap[i] ?? -1) >= 0) spotRank.set(c, i);
    });
    const set = (i: number, c: number) => {
        rgba[i] = (c >> 16) & 255;
        rgba[i + 1] = (c >> 8) & 255;
        rgba[i + 2] = c & 255;
    };
    const cp = Math.cos(spec.pitch);
    const sp = Math.sin(spec.pitch);
    for (const cell of cells) {
        const head = cell.head;
        if (!head) continue;
        const inside = (x: number, y: number) => {
            const nx = (x + 0.5 - head.cx) / head.rx;
            const ny = (y + 0.5 - head.cy) / head.ry;
            return nx * nx + ny * ny <= 1;
        };
        // An outline pixel on the silhouette's rim (a transparent pixel beside it), not an eye's or a fold's.
        const rim = (x: number, y: number) => {
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const qx = x + dx;
                    const qy = y + dy;
                    if (qx < cell.x || qy < cell.y || qx >= cell.x + cell.w || qy >= cell.y + cell.h) return true;
                    if (!rgba[(qy * width + qx) * 4 + 3]) return true;
                }
            }
            return false;
        };
        if (spec.erase) {
            const seen = new Uint8Array(cell.w * cell.h);
            for (let y0 = 0; y0 < cell.h; y0++) {
                for (let x0 = 0; x0 < cell.w; x0++) {
                    const at = y0 * cell.w + x0;
                    if (seen[at]) continue;
                    const i0 = ((cell.y + y0) * width + cell.x + x0) * 4;
                    if (!rgba[i0 + 3] || !spotRank.has(key(i0))) continue;
                    const members: number[] = [];
                    const stack = [at];
                    seen[at] = 1;
                    let border = 0;
                    let shut = 0;
                    let inHead = 0;
                    while (stack.length) {
                        const p = stack.pop()!;
                        members.push(p);
                        const px = p % cell.w;
                        const py = (p - px) / cell.w;
                        if (inside(cell.x + px, cell.y + py)) inHead++;
                        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                            const qx = px + dx;
                            const qy = py + dy;
                            if (qx < 0 || qy < 0 || qx >= cell.w || qy >= cell.h) {
                                border++;
                                shut++;
                                continue;
                            }
                            const q = qy * cell.w + qx;
                            const iq = ((cell.y + qy) * width + cell.x + qx) * 4;
                            const opaque = rgba[iq + 3] > 0;
                            if (opaque && spotRank.has(key(iq))) {
                                if (!seen[q]) {
                                    seen[q] = 1;
                                    stack.push(q);
                                }
                                continue;
                            }
                            border++;
                            if (!opaque || (key(iq) === spec.outline && rim(cell.x + qx, cell.y + qy))) shut++;
                        }
                    }
                    // Wholly inside the head (a spot on the head's edge in profile), or mostly inside and off the rim.
                    const isSpot = inHead >= members.length * 0.85 || (inHead * 2 > members.length && shut < border * 0.4);
                    for (const p of members) {
                        const px = p % cell.w;
                        const py = (p - px) / cell.w;
                        const i = ((cell.y + py) * width + cell.x + px) * 4;
                        if (isSpot) {
                            set(i, spec.fur[spec.eraseMap[spotRank.get(key(i))!]]);
                            stats.erased++;
                        } else stats.kept++;
                    }
                }
            }
        }
        if (!spec.spots.length) continue;
        const cy = Math.cos(head.yaw);
        const sy = Math.sin(head.yaw);
        const x0 = Math.max(cell.x, Math.floor(head.cx - head.rx));
        const x1 = Math.min(cell.x + cell.w - 1, Math.ceil(head.cx + head.rx));
        const y0 = Math.max(cell.y, Math.floor(head.cy - head.ry));
        const y1 = Math.min(cell.y + cell.h - 1, Math.ceil(head.cy + head.ry));
        for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
                const i = (y * width + x) * 4;
                if (!rgba[i + 3]) continue;
                const fur = furRank.get(key(i));
                const rank = fur === undefined ? -1 : spec.paintMap[fur] ?? -1;
                if (rank < 0) continue;
                const nx = (x + 0.5 - head.cx) / head.rx;
                const ny = (y + 0.5 - head.cy) / head.ry;
                const d2 = nx * nx + ny * ny;
                if (d2 > 1) continue;
                // View space: x right, y up, z toward the camera.
                const vx = nx;
                const vy = -ny;
                const vz = Math.sqrt(1 - d2);
                // Undo the pitch (the camera looks down, so the crown leans toward it)...
                const py = vy * cp - vz * sp;
                const pz = vy * sp + vz * cp;
                // ...then the yaw: local = R_y(-yaw) · view.
                const lx = vx * cy - pz * sy;
                const lz = vx * sy + pz * cy;
                for (const spot of spec.spots) {
                    const dot = lx * spot.c[0] + py * spot.c[1] + lz * spot.c[2];
                    if (dot <= 0) continue;
                    const angle = Math.acos(Math.min(1, dot));
                    if (angle > spot.r * 1.6) continue;
                    const u = lx * spot.e1[0] + py * spot.e1[1] + lz * spot.e1[2];
                    const v = lx * spot.e2[0] + py * spot.e2[1] + lz * spot.e2[2];
                    const theta = Math.atan2(v, u);
                    let edge = 1;
                    for (let k = 0; k < spot.wobble.length; k += 2) edge += spot.wobble[k] * Math.cos((k / 2 + 1) * theta + spot.wobble[k + 1]);
                    if (angle <= spot.r * edge) {
                        set(i, spec.spot[rank]);
                        stats.painted++;
                        break;
                    }
                }
            }
        }
    }
    return stats;
}

/** The camera's pitch over the head: PMD's sprites are drawn from a little above. */
export const PITCH = 0.3;
/**
 * Spinda's sprite ramps, light to dark: fur ffe79f / dfaf67 / bf7727, spots
 * ff875f / d73f00 / 773f00 (shiny b4c65c / 6d7738 / 2e3317). An erased spot
 * pixel goes back a shade for a shade; the darkest spot shade is never
 * erased (it is the eye swirls too).
 */
export const SPRITE_ERASE_MAP: readonly number[] = [0, 1, -1];
/** A painted pixel: light and mid fur take the light spot shade, the fur's rim shade the mid one (as SpriteCollab's own spots do). */
export const SPRITE_PAINT_MAP: readonly number[] = [0, 0, 1];

/** The paint cells of a sheet, each frame's head placed by its own head dot and the facing's table row. */
export function cellsOf(
    sheet: Sheet,
    table: readonly HeadRow[],
    headings?: ReadonlyMap<string, number>,
    centers?: ReadonlyMap<string, { x: number; y: number }>,
): PaintCell[] {
    return framesOf(sheet).map(frame => {
        const dot = frame.dots?.black?.[0];
        const facing = headings?.get(frameId(frame)) ?? frame.facing;
        const row = table[facing];
        const { cell } = frame;
        const ox = cell.frame.x - cell.spriteSourceSize.x;
        const oy = cell.frame.y - cell.spriteSourceSize.y;
        return {
            x: cell.frame.x, y: cell.frame.y, w: cell.frame.w, h: cell.frame.h,
            head: dot && row && Number.isFinite(row.rx) && Number.isFinite(row.ry)
                ? {
                cx: ox + (centers?.get(frameId(frame))?.x ?? dot.x + 0.5 + row.dx),
                cy: oy + (centers?.get(frameId(frame))?.y ?? dot.y + 0.5 + row.dy),
                rx: row.rx, ry: row.ry, yaw: FACING_YAW[facing],
            }
                : null,
        };
    });
}

export function painted(sheet: Sheet, cells: readonly PaintCell[], spec: PaintSpec): { rgba: Uint8Array; stats: PaintStats } {
    const rgba = new Uint8Array(sheet.rgba);
    return { rgba, stats: paintAtlas(rgba, sheet.width, cells, spec) };
}

// ── Contact sheets ──────────────────────────────────────────────────────────

/** One cell of a contact sheet: an atlas's pixels and the frame in it to draw, centered on its head dot. */
interface DrawCell { rgba: Uint8Array; width: number; frame: SheetFrame; ring?: PaintCell['head'] }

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
function contactSheet(rows: readonly { name: string; cells: readonly (DrawCell | null)[] }[], columns: readonly string[], opts: { scale?: number; cell?: number } = {}): Buffer {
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
function regionSheet(sheet: Sheet, cells: readonly PaintCell[], spec: PaintSpec): Uint8Array {
    const before = sheet.rgba;
    const after = painted(sheet, cells, { ...spec, spots: [] }).rgba;
    const out = new Uint8Array(before.length);
    const furSet = new Set(spec.fur);
    const spotSet = new Set(spec.spot);
    for (let i = 0; i < before.length; i += 4) {
        if (!before[i + 3]) continue;
        const a = rgbAt(before, i);
        const b = rgbAt(after, i);
        let c: number;
        if (a !== b) c = 0x1e90ff; // erased: a stock spot
        else if (spotSet.has(a)) c = 0xe0402a; // spot ramp kept: ears, hands, feet
        else if (furSet.has(a)) c = 0xf4eed8; // fur: may be painted
        else if (a === spec.outline) c = 0x222222;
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

function setBytes(
    name: string,
    set: readonly string[],
    sheets: ReadonlyMap<string, Sheet>,
    table: readonly HeadRow[],
    headings: ReadonlyMap<string, number>,
    centers: ReadonlyMap<string, { x: number; y: number }>,
): SetBytes {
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
        for (const cell of cellsOf(sheet, table, headings, centers)) {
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
async function bench(
    sheets: readonly Sheet[],
    table: readonly HeadRow[],
    headings: ReadonlyMap<string, number>,
    centers: ReadonlyMap<string, { x: number; y: number }>,
    spec: PaintSpec,
    runs = 9,
): Promise<BenchRow[]> {
    const { chromium } = await import('playwright');
    const browser = await chromium.launch();
    const rows: BenchRow[] = [];
    try {
        const page = await browser.newPage();
        await page.setContent('<!doctype html><title>spinda bench</title>');
        await page.addScriptTag({ content: `window.paintAtlas = ${paintAtlas.toString()};` });
        const cdp = await page.context().newCDPSession(page);
        // A first pass at 1x warms the JIT and is thrown away.
        for (const [throttle, keep] of [[1, false], [1, true], [4, true]] as const) {
            await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
            for (const sheet of sheets) {
                const result = await page.evaluate(async ({ b64, cells, spec, runs }) => {
                    const paint = (window as unknown as { paintAtlas: typeof paintAtlas }).paintAtlas;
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
                        paint(image.data, bitmap.width, cells, spec);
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
                }, { b64: sheet.png.toString('base64'), cells: cellsOf(sheet, table, headings, centers), spec, runs });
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

/**
 * A portrait's face, per emotion: the head ellipse in the 40x40 portrait (px),
 * read by eye off `Normal` (owner's prototype only; a build would measure
 * each emotion, since `Angry` tilts and `Shouting` opens the mouth).
 */
const PORTRAIT_HEAD: Readonly<Record<string, { cx: number; cy: number; rx: number; ry: number; yaw: number }>> = {
    Normal: { cx: 20, cy: 22, rx: 16, ry: 12, yaw: 0 },
    Happy: { cx: 20, cy: 22, rx: 16, ry: 12, yaw: 0 },
};

function portraitRamps(rgba: Uint8Array, twin: Uint8Array): { fur: number[]; spot: number[]; spotShiny: number[]; outline: number } {
    const shared = new Map<number, number>();
    const swapped = new Map<number, Map<number, number>>();
    for (let i = 0; i < rgba.length; i += 4) {
        if (rgba[i + 3] < 255) continue;
        const a = rgbAt(rgba, i);
        const b = rgbAt(twin, i);
        if (a === b) shared.set(a, (shared.get(a) ?? 0) + 1);
        else {
            const row = swapped.get(a) ?? new Map<number, number>();
            row.set(b, (row.get(b) ?? 0) + 1);
            swapped.set(a, row);
        }
    }
    // The portrait's own palette, read off this pair: SpriteCollab's portrait fur ramp is ffe79f / e7c78f / dfaf7f,
    // its spot ramp ff875f / cf672f; the backdrop is shared too but lies outside the face.
    const fur = [0xffe79f, 0xe7c78f, 0xdfaf7f].filter(c => shared.has(c) || swapped.has(c));
    const spot = [0xff875f, 0xcf672f].filter(c => swapped.has(c));
    const spotShiny = spot.map(c => [...swapped.get(c)!].sort((x, y) => y[1] - x[1])[0][0]);
    const outline = [...shared].filter(([c]) => luma(c) < 70).sort((x, y) => y[1] - x[1])[0]?.[0] ?? 0;
    return { fur, spot, spotShiny, outline };
}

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
    const table = SPINDA_HEAD;

    // The draft classifier's heading for every frame (reported only; the painter uses REVIEWED_HEADINGS).
    const idle = normal.get('Idle')!;
    const centroids = Array.from({ length: 8 }, (_, facing): HeadingFeature | null => {
        const list = framesOf(idle).filter(f => f.facing === facing)
            .map(f => headingFeature(untrimmed(idle.rgba, idle.width, f), outline)).filter((f): f is HeadingFeature => !!f);
        return list.length ? { dark: median(list.map(f => f.dark)), across: median(list.map(f => f.across)) } : null;
    });
    const headings = new Map<string, number>(Object.entries(REVIEWED_HEADINGS));
    const drafted = new Map<string, number>();
    // The reviewed turned frames' heads, placed by alignment against their heading's Idle frame 0.
    const centers = new Map<string, { x: number; y: number }>();
    for (const [id, heading] of headings) {
        const [animation, facing, index] = id.split('/');
        const sheet = normal.get(animation);
        const frame = sheet && framesOf(sheet).find(f => f.facing === Number(facing) && f.index === Number(index));
        const ref = framesOf(idle).find(f => f.facing === heading && f.index === 0);
        if (!sheet || !frame || !ref) continue;
        const at = alignedHeadCenter(untrimmed(sheet.rgba, sheet.width, frame), untrimmed(idle.rgba, idle.width, ref), table[heading]);
        if (at) centers.set(id, at);
    }
    const turned: Record<string, { frames: number; offRow: number; list: string[] }> = {};
    for (const [animation, sheet] of normal) {
        const row = { frames: 0, offRow: 0, list: [] as string[] };
        for (const frame of framesOf(sheet)) {
            const feature = headingFeature(untrimmed(sheet.rgba, sheet.width, frame), outline);
            const heading = feature ? headingOf(feature, frame.facing, centroids) : -1;
            if (heading < 0) continue;
            drafted.set(frameId(frame), heading);
            row.frames++;
            if (heading !== frame.facing) {
                row.offRow++;
                row.list.push(`${facingNames[frame.facing]}#${frame.index}→${facingNames[heading]}`);
            }
        }
        turned[animation] = row;
    }

    const specOf = (coat: 'normal' | 'shiny', seed: number): PaintSpec => ({
        fur: ramps.fur, spot: ramps.spot[coat], outline, spots: seed ? spotsOf(seed) : [], pitch: PITCH, erase: 1,
        eraseMap: SPRITE_ERASE_MAP, paintMap: SPRITE_PAINT_MAP,
    });

    mkdirSync(out, { recursive: true });
    const written: string[] = [];
    const write = (name: string, png: Buffer) => {
        writeFileSync(join(out, name), png);
        written.push(name);
    };
    const statsByCoat: Record<string, PaintStats> = {};

    // Sheets: per animation and coat, stock, erased and six seeds over the eight facings.
    for (const animation of SHEET_ANIMATIONS) {
        for (const coat of ['normal', 'shiny'] as const) {
            const sheet = (coat === 'normal' ? normal : shiny).get(animation)!;
            const cells = cellsOf(sheet, table, headings, centers);
            const frames = framesOf(sheet);
            // Idle: its first frame; Walk: frame 1 (frames 2, 3 and 6 turn, `walk-frames.png` shows them); the attack: its reach.
            const pick = animation === 'Attack' ? 4 : animation === 'Walk' ? 1 : 0;
            const facingFrame = (facing: number) => frames.find(f => f.facing === facing && f.index === pick) ?? frames.find(f => f.facing === facing)!;
            const cellIndex = (f: SheetFrame) => frames.indexOf(f);
            const row = (name: string, rgba: Uint8Array, ring = false) => ({
                name,
                cells: Array.from({ length: 8 }, (_, facing) => {
                    const f = facingFrame(facing);
                    return { rgba, width: sheet.width, frame: f, ...(ring ? { ring: cells[cellIndex(f)].head } : {}) };
                }),
            });
            const erased = painted(sheet, cells, specOf(coat, 0));
            statsByCoat[`${animation}/${coat}`] = erased.stats;
            const rows = [
                row('STOCK', sheet.rgba),
                row('HEAD', regionSheet(sheet, cells, specOf(coat, 0)), true),
                row('ERASED', erased.rgba),
                ...SHEET_SEEDS.map(seed => row(seedName(seed), painted(sheet, cells, specOf(coat, seed)).rgba)),
            ];
            const size = animation === 'Attack' ? 64 : 44;
            write(`${animation.toLowerCase()}-${coat}.png`, contactSheet(rows, facingNames, { scale: 3, cell: size }));
        }
    }

    // Anchoring: one seed over every Walk frame, each facing a row.
    {
        const sheet = normal.get('Walk')!;
        const cells = cellsOf(sheet, table, headings, centers);
        const rgba = painted(sheet, cells, specOf('normal', SHEET_SEEDS[3])).rgba;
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

    // Portraits: the front face, two emotions, both coats, stock and three seeds.
    const portraitRows: { name: string; cells: (DrawCell | null)[] }[] = [];
    const portraitNotes: Record<string, unknown> = {};
    {
        const columns: string[] = [];
        const grid: { name: string; rgba: Uint8Array[] }[] = [];
        const seeds = [0, ...SHEET_SEEDS.slice(3)];
        for (const seed of seeds) grid.push({ name: seed ? seedName(seed) : 'STOCK', rgba: [] });
        for (const emotion of Object.keys(PORTRAIT_HEAD)) {
            const [n, s] = await Promise.all([
                cache.bytes(`portraits/${DEX}/${normalId}/${emotion}.png`),
                cache.bytes(`portraits/${DEX}/${variants[shinyId].metadata?.path ?? '0000_0001'}/${emotion}.png`),
            ]);
            if (!n || !s) continue;
            const pn = new Uint8Array(PNG.sync.read(n).data);
            const ps = new Uint8Array(PNG.sync.read(s).data);
            const pr = portraitRamps(pn, ps);
            portraitNotes[emotion] = { fur: pr.fur.map(hex), spot: pr.spot.map(hex), spotShiny: pr.spotShiny.map(hex), outline: hex(pr.outline) };
            const head = PORTRAIT_HEAD[emotion];
            const cell: PaintCell = { x: 0, y: 0, w: 40, h: 40, head };
            for (const [coat, rgba, spot] of [['normal', pn, pr.spot], ['shiny', ps, pr.spotShiny]] as const) {
                columns.push(`${emotion} ${coat}`);
                seeds.forEach((seed, r) => {
                    const copy = new Uint8Array(rgba);
                    if (seed) paintAtlas(copy, 40, [cell], { fur: pr.fur, spot: [...spot], outline: pr.outline, spots: spotsOf(seed), pitch: 0, erase: 1, eraseMap: [0, 1], paintMap: [0, 0, 1] });
                    grid[r].rgba.push(copy);
                });
            }
        }
        const frame = (): SheetFrame => ({
            animation: 'Portrait', facing: 0, index: 0,
            cell: { frame: { x: 0, y: 0, w: 40, h: 40 }, spriteSourceSize: { x: 0, y: 0 }, sourceSize: { w: 40, h: 40 } },
            dots: { black: [{ x: 20, y: 20 }] },
        });
        for (const row of grid) portraitRows.push({ name: row.name, cells: row.rgba.map(rgba => ({ rgba, width: 40, frame: frame() })) });
        write('portraits.png', contactSheet(portraitRows, columns, { scale: 4, cell: 40 }));
    }

    const sets = [
        setBytes('town (HUB_PLAYER_ANIMATIONS)', HUB_PLAYER_ANIMATIONS, normal, table, headings, centers),
        setBytes('town ghost (HUB_NPC_ANIMATIONS)', HUB_NPC_ANIMATIONS, normal, table, headings, centers),
        setBytes('dungeon (DUNGEON_ACTOR_ANIMATIONS)', DUNGEON_ACTOR_ANIMATIONS, normal, table, headings, centers),
    ];

    const benchRows = process.argv.includes('--bench')
        ? await bench(DUNGEON_ACTOR_ANIMATIONS.filter(a => normal.has(a)).map(a => normal.get(a)!), table, headings, centers, specOf('normal', SHEET_SEEDS[3]))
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
        headings: turned,
        reviewedAgainstDraft: (() => {
            const walk = [...drafted].filter(([id]) => id.startsWith('Walk/'));
            const want = (id: string) => REVIEWED_HEADINGS[id] ?? Number(id.split('/')[1]);
            return {
                walkFrames: walk.length,
                reviewedOffRow: Object.keys(REVIEWED_HEADINGS).length,
                draftAgrees: walk.filter(([id, h]) => h === want(id)).length,
                draftMisses: walk.filter(([id, h]) => h !== want(id)).map(([id, h]) => `${id}: draft ${facingNames[h]}, reviewed ${facingNames[want(id)]}`),
            };
        })(),
        altcolor: altRamps && {
            variant: altId,
            swapped: [...altRamps.swapped].map(([c, r]) => ({ normal: hex(c), altcolor: hex(r.shiny), pixels: r.count })),
        },
        headTable: table.map((row, facing) => ({ facing: facingNames[facing], ...Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Math.round(v * 10) / 10])) })),
        eraseStats: statsByCoat,
        sets,
        bench: benchRows,
        portraits: portraitNotes,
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
