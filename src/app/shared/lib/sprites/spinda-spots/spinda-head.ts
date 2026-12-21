import { anchorPoint } from '../accessory-pose';
import type { OffsetFrame } from '../accessory-pose';
import type { HeadEllipse } from './paint-spots';
import { SPINDA_FRAME_HEADS } from './spinda-spot-map.generated';
import type { SpindaFrameHead } from './spinda-spot-map.generated';

/**
 * Where Spinda's head is on a frame (doc 94 §4 and §8): the sprites' head
 * table, ridden frame by frame on SpriteCollab's head dot and placed per
 * frame by the generated table (which also turns the frames whose head faces
 * off their row), and the portraits' faces.
 */

/** Each sheet row's turn (radians), down first and clockwise: how far the face has turned from the camera, positive toward screen right. */
export const FACING_YAW: readonly number[] = [0, 45, 90, 135, 180, -135, -90, -45].map(d => (d * Math.PI) / 180);

/** The camera's pitch over a sprite's head, radians: PMD's sprites are drawn from a little above. A portrait is straight on. */
export const SPRITE_PITCH = 0.3;

/** A head as an ellipse placed from the head dot's pixel center, in art px. */
export interface SpindaHeadRow {
    dx: number;
    dy: number;
    rx: number;
    ry: number;
}

/**
 * Spinda's head per heading (doc 94 §4.2), down first and clockwise,
 * relative to the head dot's pixel center. Measured off frame 0 of Idle in
 * each facing (the head below the ears and above the neck line) and checked
 * on every frame of the town and dungeon sets. The left facings are not
 * mirrors of the right ones (the dot is the mouth, 5 px off the head's
 * middle facing down-right and 3 px facing down-left), so each row is its
 * own. `readBody` cannot read Spinda (its crown lands on an ear and the
 * swirl eyes never read), which is why this is a table.
 */
export const SPINDA_HEAD: readonly SpindaHeadRow[] = [
    { dx: 1.5, dy: -4.5, rx: 8, ry: 6 },
    { dx: -5, dy: -3, rx: 7.5, ry: 5.5 },
    { dx: -4.5, dy: -4, rx: 7, ry: 5.5 },
    { dx: -2, dy: -1.5, rx: 7.5, ry: 5 },
    { dx: 0.5, dy: 0, rx: 8, ry: 5.5 },
    { dx: 2, dy: -1.5, rx: 7.5, ry: 5 },
    { dx: 5.5, dy: -3, rx: 7, ry: 5.5 },
    { dx: 3, dy: -4.5, rx: 7.5, ry: 5 },
];

/** One frame of a sheet, as the painter's callers hold it. */
export interface SpotFrame {
    /** The frame's rectangle in the atlas pixels. */
    x: number;
    y: number;
    w: number;
    h: number;
    /** The sheet row it is in: 0 down, then clockwise (`PMD_DIRECTIONS`). */
    row: number;
    /** This frame's `offset_data` dots, in its untrimmed box. No head dot: the frame is left as the stock art. */
    offsets: OffsetFrame | undefined;
    /** Where the rectangle sits in the untrimmed box (an atlas's `spriteSourceSize`); 0 for Spinda's untrimmed atlases. */
    sourceX?: number;
    sourceY?: number;
    /**
     * The animation and the frame's index in its row, to find the frame in
     * the generated table (`SPINDA_FRAME_HEADS`): where its head is, and which
     * way it faces when it turns off its row. Without them, or for a frame
     * the table does not list, the head is placed from the dot and its row's
     * `SPINDA_HEAD` alone.
     */
    animation?: string;
    index?: number;
}

/** The generated per-frame table's shape. */
export type SpindaFrameHeads = Readonly<Record<string, readonly (readonly (SpindaFrameHead | null)[])[]>>;

/**
 * A frame's head in the atlas pixels, or null when it has no head dot (left
 * as the stock art) or its row is not one of the eight. `heads` is the
 * generated table; only its generator passes another (a draft it shows for
 * review).
 */
export function spriteHeadOf(frame: SpotFrame, heads: SpindaFrameHeads = SPINDA_FRAME_HEADS): HeadEllipse | null {
    const dot = anchorPoint(frame.offsets, 'head');
    if (!dot) return null;
    const listed = frame.animation !== undefined && frame.index !== undefined
        ? heads[frame.animation]?.[frame.row]?.[frame.index] ?? undefined
        : undefined;
    const heading = listed ? listed[0] : frame.row;
    const row = SPINDA_HEAD[heading];
    if (!row) return null;
    const ox = frame.x - (frame.sourceX ?? 0);
    const oy = frame.y - (frame.sourceY ?? 0);
    return {
        cx: ox + dot.x + 0.5 + (listed ? listed[1] : row.dx),
        cy: oy + dot.y + 0.5 + (listed ? listed[2] : row.dy),
        rx: row.rx,
        ry: row.ry,
        yaw: FACING_YAW[heading],
    };
}

/** A SpriteCollab portrait's side, px. */
export const PORTRAIT_SIZE = 40;

/** A portrait's face: its ellipse in the 40x40 portrait, px from the top-left corner. Always straight on. */
export interface PortraitFace {
    cx: number;
    cy: number;
    rx: number;
    ry: number;
}

/**
 * Spinda's face per portrait emotion (doc 94 §8), measured by eye on the
 * normal coat's portraits: the head below the ears, inside the outline.
 * `Angry` and `Crying` tilt the head and `Shouting` and `Surprised` open
 * the mouth, so each emotion has its own row. A `^` portrait is
 * SpriteCollab's mirror of its base and reuses that row with x flipped.
 */
export const SPINDA_PORTRAIT_FACES: Readonly<Record<string, PortraitFace>> = {
    Angry: { cx: 20, cy: 23, rx: 16, ry: 12 },
    Crying: { cx: 19, cy: 21, rx: 16, ry: 12 },
    Determined: { cx: 20, cy: 22, rx: 16, ry: 12 },
    Dizzy: { cx: 19.5, cy: 22, rx: 16, ry: 12 },
    Happy: { cx: 21, cy: 22, rx: 16, ry: 12 },
    Inspired: { cx: 21, cy: 22, rx: 16, ry: 12 },
    Joyous: { cx: 20, cy: 22, rx: 16, ry: 12 },
    Normal: { cx: 20, cy: 22, rx: 16, ry: 12 },
    Pain: { cx: 19, cy: 22, rx: 16, ry: 12 },
    Sad: { cx: 19.5, cy: 22, rx: 16, ry: 12 },
    Shouting: { cx: 20, cy: 22.5, rx: 16, ry: 13 },
    Sigh: { cx: 19, cy: 22, rx: 16, ry: 12 },
    Stunned: { cx: 20, cy: 22, rx: 16, ry: 12 },
    Surprised: { cx: 20, cy: 22, rx: 16, ry: 12 },
    'Teary-Eyed': { cx: 21, cy: 22, rx: 16, ry: 12 },
    Worried: { cx: 20, cy: 22, rx: 16, ry: 12 },
};

/**
 * A portrait's face in the pixels, for an emotion (`Normal`, or `Normal^`
 * for SpriteCollab's mirrored twin) whose portrait's top-left corner is at
 * (`x`, `y`), or null for an emotion with no row (left as the stock art).
 */
export function portraitFaceOf(emotion: string, x = 0, y = 0): HeadEllipse | null {
    const mirrored = emotion.endsWith('^');
    const face = SPINDA_PORTRAIT_FACES[mirrored ? emotion.slice(0, -1) : emotion];
    if (!face) return null;
    return { cx: x + (mirrored ? PORTRAIT_SIZE - face.cx : face.cx), cy: y + face.cy, rx: face.rx, ry: face.ry, yaw: 0 };
}
