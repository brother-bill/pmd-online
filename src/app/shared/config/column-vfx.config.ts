/**
 * Columns of light (design doc 30 §3.3, ticket A5).
 *
 * `beam/manifest.json` ships ten `Column_<Color>` beams — 14 frames, a 32²
 * Head, a 32×1 stretch Body and no Tail. Composed straight DOWN onto a tile
 * they read as PMD's arrival/departure pillar: the Body is the shaft, the
 * Head lands on the tile the party materialises on (or vanishes from).
 *
 * This table is the whole vocabulary, in one place, because the colour is
 * the meaning: white is the ordinary way in and out of a floor, purple is a
 * warp you did not choose, blue is the orb you did, yellow says a rescuer
 * arrived, pink says someone joined the team. A site that wants a column
 * names its EVENT here and never a `Column_*` key — that way the eight call
 * sites cannot drift into eight different greens.
 *
 * Every key was checked against the live manifest
 * (`https://assets.tahatime.com/beam/manifest.json`, 2026-09-14, 15 beams).
 */

/** Where the column points — the sprite fades the matching way. */
export type ColumnDirection = 'arrival' | 'departure';

export interface ColumnVfxSpec {
    /** `beam/manifest.json` key. */
    key: string;
    direction: ColumnDirection;
}

/** Every site that plays a column, per doc 30 §3.3. */
export type ColumnEvent =
    | 'dungeon-entry'
    | 'stairs-departure'
    | 'warp-departure'
    | 'warp-arrival'
    | 'escape-orb'
    | 'rescue-arrival'
    | 'evolution-start'
    | 'evolution-finish'
    | 'recruit-joined'
    | 'cutscene-lugia'
    | 'cutscene-mewtwo'
    | 'hub-plot-portal'
    | 'hub-north-portal'
    | 'hub-south-portal'
    | 'district-hub-portal'
    | 'hub-dungeon-return';

export const COLUMN_VFX: Readonly<Record<ColumnEvent, ColumnVfxSpec>> = {
    // The leader and the allies materialise on the new floor.
    'dungeon-entry': { key: 'Column_White', direction: 'arrival' },
    // …and leave the same way they came.
    'stairs-departure': { key: 'Column_White', direction: 'departure' },
    // A Warp Trap or a Warp Orb — the exit nobody chose.
    'warp-departure': { key: 'Column_Purple', direction: 'departure' },
    'warp-arrival': { key: 'Column_Purple', direction: 'arrival' },
    'escape-orb': { key: 'Column_Blue', direction: 'departure' },
    'rescue-arrival': { key: 'Column_Yellow', direction: 'arrival' },
    // The spring flares green, then the evolved form rises out of white.
    'evolution-start': { key: 'Column_Green', direction: 'departure' },
    'evolution-finish': { key: 'Column_White', direction: 'arrival' },
    'recruit-joined': { key: 'Column_Pink', direction: 'arrival' },
    // Doc 15 A1-9 / A1-7 — the two Keepers who arrive in their own light.
    'cutscene-lugia': { key: 'Column_Tan', direction: 'arrival' },
    'cutscene-mewtwo': { key: 'Column_Purple', direction: 'arrival' },
    'hub-plot-portal': { key: 'Column_White', direction: 'departure' },
    // The town's roads (doc 32 §4): the square's north and south roads out,
    // and the walk back into it from a district.
    'hub-north-portal': { key: 'Column_White', direction: 'departure' },
    'hub-south-portal': { key: 'Column_White', direction: 'departure' },
    'district-hub-portal': { key: 'Column_White', direction: 'departure' },
    'hub-dungeon-return': { key: 'Column_White', direction: 'arrival' },
};

/**
 * How far above the tile the shaft starts, in tiles. Four tiles is tall
 * enough to leave the camera's top edge on a standard zoom without the
 * stretched Body going soft.
 */
export const COLUMN_LIFT_TILES = 4;

/** The columns are 14 frames; this rate spends them in a bit under a second. */
export const COLUMN_FPS = 16;

/** How long the shaft is held before it is torn down. */
export const COLUMN_HOLD_MS = 900;

/** The sprite's own 0→1 / 1→0 fade, run under the column. */
export const COLUMN_FADE_MS = 450;

/**
 * Reduced motion (WCAG 2.2 SC 2.3.3): the column does not rise, travel or
 * cycle — one frame is shown still, briefly, and removed. Same decision the
 * screen shake makes (screen-shake.ts): "less motion" is answered by not
 * moving, never by moving more slowly.
 */
export const COLUMN_FLASH_FRAME = 6;
export const COLUMN_FLASH_MS = 180;
