/**
 * Manifest shapes for the flat sheet categories (design doc 30 §3).
 *
 * `~/pokemon-assets/scripts/sheet/sheet.py` emits one `manifest.json` per
 * category under the category prefix on the CDN, plus one atlas JSON per
 * sheet. Frame keys inside the atlas always follow
 * `<key>_<row:03d>_<col:03d>.png`, which is the same scheme `particle/`
 * uses — that shared scheme is why one loader can serve all of them.
 *
 * A category's key carries its own suffix: `.None`/`.Flip`/`.Dir8` for
 * `icon`/`objects`, and for `bg` the FRAME COUNT (`Snow.16`, `Fog.1`) —
 * which is why nothing in the game types a bg frame count next to a name.
 *
 * `frame_ms` is null everywhere: the dump carries no timing for these, so
 * the game picks a rate per use (doc 30 §3.1).
 */

/** The categories `SheetLoaderService` knows how to fetch. */
export const SHEET_CATEGORIES = ['icon', 'objects', 'bg', 'beam'] as const;
export type SheetCategory = (typeof SHEET_CATEGORIES)[number];

/**
 * Texture key for a sheet. Namespaced on purpose: `objects/` keys like
 * `Stairs_Down.None` are ALREADY in the texture registry as plain images
 * queued by the dungeon scene, and loading an atlas over one of them would
 * swap a working texture for a frame-addressed one.
 *
 * Pure, and here rather than on the service, so a caller that only wants to
 * NAME the texture (a spec assertion, an e2e probe, the weather config) does
 * not have to reach for an injectable to spell it the same way.
 */
export function sheetTextureKey(category: SheetCategory, key: string): string {
    return `sheet:${category}:${key}`;
}

/** The `<key>_<row:03d>_<col:03d>.png` frame name the generators emit. */
export function sheetFrameName(key: string, row: number, col: number): string {
    return `${key}_${row.toString().padStart(3, '0')}_${col.toString().padStart(3, '0')}.png`;
}

/** One strip/sheet: geometry enough to build its animations. */
export interface SheetEntry {
    /** Manifest key, e.g. "Sleep.None" — also the atlas frame-name stem. */
    key: string;
    /** Base name without the suffix, e.g. "Sleep". */
    name: string;
    suffix?: string;
    image: string;
    json: string;
    width: number;
    height: number;
    rows: number;
    frames_per_row: number;
    frame_width: number;
    frame_height: number;
    row_directions: string[];
    flip_hint: boolean;
    notes?: string[];
}

export interface SheetManifest {
    version: string;
    /** "icon" | "object" | "bg" — informational; the loader keys off the prefix. */
    category: string;
    count: number;
    frame_ms: number | null;
    sheets: SheetEntry[];
}

/** Which of the three beam layers a sheet is. */
export const BEAM_LAYERS = ['Tail', 'Body', 'Head'] as const;
export type BeamLayerName = (typeof BEAM_LAYERS)[number];

export interface BeamLayer {
    image: string;
    json: string;
    width: number;
    height: number;
    frames: number;
    frame_width: number;
    frame_height: number;
    /** e.g. "Lightning.Head.None_000_" — the atlas stem plus the row. */
    frame_prefix: string;
    /** True for the 1px-tall bodies that are stretched, not tiled. */
    stretch: boolean;
}

export interface BeamEntry {
    key: string;
    name: string;
    total_frames: number;
    frame_ms: number | null;
    layers: Partial<Record<BeamLayerName, BeamLayer>>;
    notes?: string[];
}

export interface BeamManifest {
    version: string;
    category: string;
    count: number;
    frame_ms: number | null;
    beams: BeamEntry[];
}

/**
 * A 1×1 layer means "absent" — the dump writes a 1px placeholder rather
 * than omitting the file (`Column_*` has no tail, `Lightning_RSE` no head),
 * so "is there a file" is NOT the test for whether a layer should be drawn.
 *
 * BOTH dimensions have to be 1. A stretch body is `<tile>×1` — 32 across,
 * one pixel along — and is very much present; testing height alone would
 * silently delete the body of every beam except Lightning.
 */
export function beamLayerPresent(layer: BeamLayer | undefined): layer is BeamLayer {
    return !!layer && !(layer.frame_width <= 1 && layer.frame_height <= 1);
}

/**
 * Adapt a beam layer to the flat `SheetEntry` the loader loads and animates.
 * The frame prefix is `<key>_000_`, so the layer's atlas stem IS its key —
 * one row, `frames` columns, exactly the flat scheme.
 */
export function beamLayerToSheet(
    beamKey: string,
    layerName: BeamLayerName,
    layer: BeamLayer,
): SheetEntry {
    const key = layer.frame_prefix.replace(/_\d{3}_$/, '');
    return {
        key,
        name: `${beamKey}.${layerName}`,
        image: layer.image,
        json: layer.json,
        width: layer.width,
        height: layer.height,
        rows: 1,
        frames_per_row: layer.frames,
        frame_width: layer.frame_width,
        frame_height: layer.frame_height,
        row_directions: ['down'],
        flip_hint: false,
    };
}

/** Narrow an unknown JSON blob to a flat manifest (a 404 gives undefined). */
export function isSheetManifest(value: unknown): value is SheetManifest {
    return Array.isArray((value as SheetManifest | undefined)?.sheets);
}

export function isBeamManifest(value: unknown): value is BeamManifest {
    return Array.isArray((value as BeamManifest | undefined)?.beams);
}
