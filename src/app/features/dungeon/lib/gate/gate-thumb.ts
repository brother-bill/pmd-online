/**
 * Dungeon thumbnails for the gate's list rows and detail banner (doc 69 §4
 * [O], §10.2 D3, ticket G7).
 *
 * **The art.** One 128x96 PNG per tileset, `feature/gate/thumb/<tileset>.png`
 * on the asset CDN, cut OFFLINE from the tileset's own atlas by
 * `scripts/gate-thumbs.ts` (`composeGateThumb` below is the cut, so the
 * script and its spec share it). Nothing is drawn by hand: a thumbnail is
 * the dungeon's floor, walls and secondary terrain as a small room, which is
 * what the player will walk on.
 *
 * **Uncleared places only** (owner, 2026-12-22): a cleared place keeps its
 * boss's portrait. A picture is shown only once its file has loaded
 * (`GateThumbArtService`), so a file the CDN does not carry leaves the row
 * exactly as it was, on its region's icon. That is why no flag guards the
 * art: the code ships before or after the upload. The files wait in
 * `docs/reference/gate-thumbs/` (its README has the upload).
 *
 * Pure: no Angular, no DOM, so the node script can import it.
 */

import { solidMiddleTileIndex } from '../dungeon-renderer/dungeon-tile-selector';

const SOLID_MIDDLE = solidMiddleTileIndex();

export const GATE_THUMB = {
    /** Output size (doc 69 D3). The row draws it at 64x48, the banner larger. */
    w: 128,
    h: 96,
    /** PMD dungeon tiles are 24 px. */
    tile: 24,
} as const;

/** The CDN key of one tileset's thumbnail. */
export function gateThumbPath(tileset: string): string {
    return `feature/gate/thumb/${tileset}.png`;
}

/**
 * What a row's 64x48 slot shows, best first (doc 69 §4 [O]):
 * 1. a cleared place: its boss's portrait (no spoiler before);
 * 2. an open place not cleared yet: its tileset thumbnail, once loaded;
 * 3. the region's icon;
 * 4. the row's own glyph (a lock, the Pit's ∞).
 */
export type GateThumbSource =
    | { readonly kind: 'thumb'; readonly path: string }
    | { readonly kind: 'boss'; readonly species: string }
    | { readonly kind: 'region'; readonly regionId: string }
    | { readonly kind: 'glyph'; readonly glyph: string };

export interface GateThumbInput {
    readonly tileset: string | null;
    readonly bossSpecies: string | null;
    readonly cleared: boolean;
    readonly unlocked: boolean;
    readonly regionId: string | null;
    readonly glyph: string;
    /** The thumbnail's file has loaded. False while it loads, and for good when it is missing. */
    readonly thumbReady?: boolean;
    /** The boss portrait is known to be missing. */
    readonly bossMissing?: boolean;
}

/**
 * The thumbnail a row wants, or null when it wants none: a shut door shows no
 * art of the place (the lock or the region says it), and a cleared one shows
 * its boss.
 */
export function gateThumbWanted(input: Pick<GateThumbInput, 'tileset' | 'cleared' | 'unlocked'>): string | null {
    return input.tileset && input.unlocked && !input.cleared ? gateThumbPath(input.tileset) : null;
}

export function gateThumbSource(input: GateThumbInput): GateThumbSource {
    const path = gateThumbWanted(input);
    if (path && input.thumbReady) return { kind: 'thumb', path };
    if (input.unlocked && input.cleared && input.bossSpecies && !input.bossMissing) {
        return { kind: 'boss', species: input.bossSpecies };
    }
    if (input.regionId) return { kind: 'region', regionId: input.regionId };
    return { kind: 'glyph', glyph: input.glyph };
}

// ─── The offline cut (scripts/gate-thumbs.ts) ───

/** An RGBA image, row-major, 4 bytes a pixel. */
export interface ThumbImage {
    readonly width: number;
    readonly height: number;
    readonly data: Uint8Array;
}

/** A frame rectangle in the atlas (TexturePacker's `frame`). */
export interface ThumbFrame {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

/** The atlas JSON as far as the cut reads it: frame name → rectangle. */
export type ThumbAtlasFrames = Readonly<Record<string, ThumbFrame>>;

/**
 * The little room every thumbnail draws, in tiles (6 x 4 = 144 x 96, cut to
 * 128 x 96 from the left): a wall band on top, floor below, a strip of the
 * secondary terrain (water, lava, chasm) through the middle-right.
 * `W` wall, `F` floor, `S` secondary.
 */
export const GATE_THUMB_LAYOUT: readonly string[] = ['WWWWWW', 'FFFFWW', 'FFSSFF', 'FFSSFF'];

const SECTION: Readonly<Record<string, string>> = { W: 'wall', F: 'floor', S: 'secondary' };

/**
 * The atlas frame for a section: the first variant's solid middle tile,
 * `tileset_<variant>_<section>_<solidMiddleTileIndex()>` (index 7 by the
 * 47-rule table; index 0 is a mass's top-left corner, #4727 T1's survey).
 * Secondary falls back to floor for a tileset that has none.
 */
export function thumbFrameFor(frames: ThumbAtlasFrames, section: string): ThumbFrame | null {
    const [first] = solidMiddles(frames, section);
    if (first) return first;
    return section === 'secondary' ? thumbFrameFor(frames, 'floor') : null;
}

/** A section's solid middle tile in every variant, in variant order. */
function solidMiddles(frames: ThumbAtlasFrames, section: string): ThumbFrame[] {
    const pattern = new RegExp(`^tileset_([a-zA-Z0-9_]+)_${section}_${SOLID_MIDDLE}$`);
    return Object.keys(frames)
        .filter(name => pattern.test(name))
        .sort()
        .map(name => frames[name]);
}

/** Whether every pixel of a frame is the same color: a tile with nothing drawn on it. */
function isOneColor(atlas: ThumbImage, frame: ThumbFrame): boolean {
    const at = (x: number, y: number): number => ((frame.y + y) * atlas.width + frame.x + x) * 4;
    const first = at(0, 0);
    for (let y = 0; y < frame.h; y++) {
        for (let x = 0; x < frame.w; x++) {
            for (let c = 0; c < 4; c++) if (atlas.data[at(x, y) + c] !== atlas.data[first + c]) return false;
        }
    }
    return true;
}

/**
 * The wall tile: the first variant that has something drawn on it. In 37 of
 * the 104 tilesets variant 0's solid middle is one flat color, which cut as a
 * plain block, while variants 1 and 2 carry the rock (2026-12-22). An atlas
 * with only flat walls keeps its first.
 */
function wallFrameFor(atlas: ThumbImage, frames: ThumbAtlasFrames): ThumbFrame | null {
    const walls = solidMiddles(frames, 'wall');
    return walls.find(frame => !isOneColor(atlas, frame)) ?? walls[0] ?? null;
}

/**
 * Cut one thumbnail from an atlas: nearest-pixel copies of the three section
 * tiles into `GATE_THUMB_LAYOUT`, fully opaque (a transparent atlas pixel
 * becomes the backing colour), cropped to `GATE_THUMB.w` x `GATE_THUMB.h`.
 * Throws when the atlas has no wall or floor tile: a thumbnail of nothing is
 * not shipped.
 */
export function composeGateThumb(atlas: ThumbImage, frames: ThumbAtlasFrames): ThumbImage {
    const { w, h, tile } = GATE_THUMB;
    const out = new Uint8Array(w * h * 4);
    const pick = (letter: string): ThumbFrame => {
        const frame = letter === 'W' ? wallFrameFor(atlas, frames) : thumbFrameFor(frames, SECTION[letter]);
        if (!frame) throw new Error(`atlas has no ${SECTION[letter]} tile`);
        return frame;
    };
    const tiles = { W: pick('W'), F: pick('F'), S: pick('S') } as Record<string, ThumbFrame>;
    for (let y = 0; y < h; y++) {
        const row = GATE_THUMB_LAYOUT[Math.floor(y / tile)] ?? GATE_THUMB_LAYOUT[GATE_THUMB_LAYOUT.length - 1];
        for (let x = 0; x < w; x++) {
            const frame = tiles[row[Math.floor(x / tile)] ?? 'F'];
            const sx = frame.x + Math.floor(((x % tile) * frame.w) / tile);
            const sy = frame.y + Math.floor(((y % tile) * frame.h) / tile);
            const src = (sy * atlas.width + sx) * 4;
            const dst = (y * w + x) * 4;
            const alpha = atlas.data[src + 3] / 255;
            // Composite over the panel's near-black so a cut-out edge reads.
            out[dst] = Math.round(atlas.data[src] * alpha + 16 * (1 - alpha));
            out[dst + 1] = Math.round(atlas.data[src + 1] * alpha + 16 * (1 - alpha));
            out[dst + 2] = Math.round(atlas.data[src + 2] * alpha + 24 * (1 - alpha));
            out[dst + 3] = 255;
        }
    }
    return { width: w, height: h, data: out };
}

/** Every distinct tileset in a registry, in order: the script's work list and the upload list. */
export function gateThumbTilesets(defs: readonly { readonly tileset: string }[]): string[] {
    return [...new Set(defs.map(def => def.tileset))];
}
